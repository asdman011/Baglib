import { aiPrivacyError, isLocalAi } from '../../../shared/ai-consent';
import { AiOperationError, aiOperationErrorCode, connectionRefused, type AiOperationErrorCode } from '../../../shared/ai-errors';
import { AI_SCHOLARLY_POLICY } from '../../../shared/ai-principles';
import { claudeModelName, claudeRefusalMessage, extractClaudeText } from '../../../shared/claude-models';
import { errorMessage } from '../../../shared/errors';
import { chatModelIds, customProviderSettings, normaliseBaseUrl } from '../../../shared/ai-providers';
/**
 * Baglib — Unified BYOK (Bring Your Own Key / Local LLM) Provider Service (KEY-143)
 *
 * Supports OpenAI-compatible, Google Gemini, Anthropic Claude, and local Ollama
 * endpoints with timeouts, health checks, and error diagnostics.
 */

import type { AISettings, AIProviderId } from '../../../shared/types/ai';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatCompletionRequest {
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  preventRedirect?: boolean;
  /** The caller parses the answer as JSON (Gemini then uses JSON mode). */
  json?: boolean;
  /** A JSON schema the provider should enforce when it can (Gemini responseSchema). */
  schema?: Record<string, unknown>;
  /** KEY-629: pictures sent with the prompt (JPEG/PNG, base64). Only Gemini accepts them today. */
  images?: Array<{ mimeType: string; data: string }>;
}

/** Fast Gemini models used when the chosen one is overloaded, rate limited, retired or too slow (free tier). */
export const GEMINI_FALLBACK_MODELS = ['gemini-flash-lite-latest', 'gemini-3.1-flash-lite'];
class GeminiRetryableError extends Error {}
const GEMINI_COOLDOWN_MS = 5 * 60_000;
const geminiCooldown = new Map<string, number>();
/** Gemini 1.0/1.5 models are retired; settings saved with an old default move to the current lite alias. */
export function geminiModelName(saved?: string): string {
  const model = (saved || '').trim().replace(/^models\//, '');
  return !model || /^gemini-1\.[05]/.test(model) ? 'gemini-flash-lite-latest' : model;
}
function geminiErrorMessage(body: string): string {
  try { return String((JSON.parse(body) as { error?: { message?: string } }).error?.message ?? '').slice(0, 200); } catch { return body.slice(0, 200); }
}

export interface HealthCheckResult {
  success: boolean;
  message?: string;
  modelsFound?: string[];
  /** Why it failed, when that is known for certain; else the reason is read from `message`. */
  code?: AiOperationErrorCode;
}

/** KEY-877: the AI is chosen to run on this computer, and no program answers there. */
export function localAiMissing(error: unknown, settings: AISettings): boolean {
  return isLocalAi(settings) && connectionRefused(error);
}

export class AIProviderService {
  private static instance: AIProviderService | null = null;

  public static getInstance(): AIProviderService {
    if (!AIProviderService.instance) {
      AIProviderService.instance = new AIProviderService();
    }
    return AIProviderService.instance;
  }

  /**
   * Health-check connectivity to the configured AI provider.
   */
  public async healthCheck(settings: AISettings): Promise<HealthCheckResult> {
    const provider = settings.provider || 'ollama';

    try {
      switch (provider) {
        case 'ollama':
          return await this.healthCheckOllama(settings);
        case 'gemini':
          return await this.healthCheckGemini(settings);
        case 'claude':
          return await this.healthCheckClaude(settings);
        case 'custom':
          return await this.healthCheckOpenAI(customProviderSettings(settings));
        case 'openai':
        default:
          return await this.healthCheckOpenAI(settings);
      }
    } catch (err: unknown) {
      return {
        success: false,
        message: errorMessage(err) || 'Connection failed or timed out',
      };
    }
  }

  /**
   * Dispatches a chat completion prompt to the configured provider.
   */
  public async generateChatCompletion(
    request: ChatCompletionRequest,
    settings: AISettings
  ): Promise<string> {
    const provider = settings.provider || 'ollama';
    const privacyError = aiPrivacyError(settings);
    if (privacyError) throw new AiOperationError(privacyError);
    if (request.images?.length && provider !== 'gemini') throw new AiOperationError('invalid-request');
    request = { ...request, preventRedirect: true, systemPrompt: request.systemPrompt + '\n\n' + AI_SCHOLARLY_POLICY };

    try {
    switch (provider) {
      case 'ollama':
        return await this.callOllama(request, settings);
      case 'gemini':
        return await this.callGemini(request, settings);
      case 'claude':
        return await this.callClaude(request, settings);
      case 'custom':
        return await this.callOpenAI(request, customProviderSettings(settings));
      case 'openai':
      default:
        return await this.callOpenAI(request, settings);
    }
    } catch (error) { throw new AiOperationError(localAiMissing(error, settings) ? 'not-configured' : aiOperationErrorCode(error)); }
  }

  /**
   * KEY-385: the chat models an OpenAI-compatible service offers (GET {base}/models), for the settings model list.
   */
  public async listModels(settings: AISettings): Promise<{ ok: true; models: string[] } | { ok: false; message: string }> {
    const effective = settings.provider === 'custom' ? customProviderSettings(settings) : settings;
    const baseUrl = normaliseBaseUrl(effective.baseUrl || 'https://api.openai.com/v1');
    if (!baseUrl) return { ok: false, message: 'invalid address' };
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetch(`${baseUrl}/models`, { signal: controller.signal, headers: { Accept: 'application/json', ...(effective.apiKey ? { Authorization: `Bearer ${effective.apiKey}` } : {}) } });
      if (!res.ok) return { ok: false, message: `HTTP ${res.status}` };
      const data = await res.json() as { data?: { id?: string }[]; models?: { id?: string; name?: string }[] };
      const ids = (data.data ?? data.models ?? []).map(item => ('id' in item && item.id) || ('name' in item && item.name) || '').filter((id): id is string => Boolean(id));
      return { ok: true, models: chatModelIds(ids).slice(0, 300) };
    } catch (err: unknown) {
      return { ok: false, message: (err as Error).name === 'AbortError' ? 'timeout' : errorMessage(err).slice(0, 160) };
    } finally {
      clearTimeout(timeout);
    }
  }

  // ==========================================
  // Ollama (Local LLM)
  // ==========================================

  private async healthCheckOllama(settings: AISettings): Promise<HealthCheckResult> {
    const endpoint = (settings.ollamaEndpoint || 'http://127.0.0.1:11434').replace(/\/+$/, '');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);

    try {
      const res = await fetch(`${endpoint}/api/tags`, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      clearTimeout(timeout);

      if (!res.ok) {
        return {
          success: false,
          message: `Ollama responded with HTTP ${res.status}: ${res.statusText}`,
        };
      }

      const data = await res.json() as { models?: Array<{ name: string }> };
      const modelNames = data.models?.map((m) => m.name) || [];
      const targetModel = settings.ollamaModel || 'llama3.2';

      const found = modelNames.some((name) =>
        name.toLowerCase().includes(targetModel.toLowerCase())
      );

      return {
        success: true,
        message: found
          ? `Connected to Ollama. Model "${targetModel}" is ready.`
          : `Connected to Ollama (${modelNames.length} models installed), but "${targetModel}" was not found. Please run "ollama pull ${targetModel}".`,
        modelsFound: modelNames,
      };
    } catch (err: unknown) {
      clearTimeout(timeout);
      return {
        success: false,
        message: `Could not reach Ollama at ${endpoint}. Make sure the Ollama server is running. (${errorMessage(err)})`,
        code: localAiMissing(err, settings) ? 'not-configured' : undefined,
      };
    }
  }

  private async callOllama(
    request: ChatCompletionRequest,
    settings: AISettings
  ): Promise<string> {
    const endpoint = (settings.ollamaEndpoint || 'http://127.0.0.1:11434').replace(/\/+$/, '');
    const model = settings.ollamaModel || 'llama3.2';
    const temp = request.temperature ?? settings.temperature ?? 0.7;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 90000); // 90s for local generation

    try {
      const res = await fetch(`${endpoint}/api/chat`, {
        method: 'POST',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: request.systemPrompt },
            { role: 'user', content: request.userPrompt },
          ],
          stream: false,
          options: {
            temperature: temp,
          },
        }),
      });
      clearTimeout(timeout);

      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`Ollama error (${res.status}): ${text || res.statusText}`);
      }

      const data = await res.json() as { message?: { content?: string } };
      return data.message?.content || '';
    } catch (err: unknown) {
      clearTimeout(timeout);
      throw new Error(`Ollama request failed: ${errorMessage(err)}`, { cause: err });
    }
  }

  // ==========================================
  // OpenAI / Compatible / Custom
  // ==========================================

  private async healthCheckOpenAI(settings: AISettings): Promise<HealthCheckResult> {
    const baseUrl = (settings.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const apiKey = settings.apiKey || '';

    if (!apiKey && !settings.baseUrl) {
      return {
        success: false,
        message: 'API Key is missing for OpenAI-compatible provider.',
      };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    try {
      const res = await fetch(`${baseUrl}/models`, {
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: 'application/json',
        },
      });
      clearTimeout(timeout);

      if (!res.ok) {
        return {
          success: false,
          message: `Endpoint returned HTTP ${res.status}: ${res.statusText}`,
        };
      }

      return {
        success: true,
        message: 'Successfully connected to OpenAI-compatible API endpoint.',
      };
    } catch (err: unknown) {
      clearTimeout(timeout);
      return {
        success: false,
        message: `Failed to connect to ${baseUrl}: ${errorMessage(err)}`,
        code: localAiMissing(err, settings) ? 'not-configured' : undefined,
      };
    }
  }

  private async callOpenAI(
    request: ChatCompletionRequest,
    settings: AISettings
  ): Promise<string> {
    const baseUrl = (settings.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const apiKey = settings.apiKey || '';
    const model = settings.model || 'gpt-4o-mini';
    const temp = request.temperature ?? settings.temperature ?? 0.7;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60000);

    try {
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: request.systemPrompt },
            { role: 'user', content: request.userPrompt },
          ],
          temperature: temp,
        }),
      });
      clearTimeout(timeout);

      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`OpenAI API error (${res.status}): ${text || res.statusText}`);
      }

      const data = await res.json() as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      return data.choices?.[0]?.message?.content || '';
    } catch (err: unknown) {
      clearTimeout(timeout);
      throw new Error(`OpenAI request failed: ${errorMessage(err)}`, { cause: err });
    }
  }

  // ==========================================
  // Google Gemini
  // ==========================================

  private async healthCheckGemini(settings: AISettings): Promise<HealthCheckResult> {
    const apiKey = settings.geminiApiKey || settings.apiKey || '';
    if (!apiKey) {
      return {
        success: false,
        message: 'Google Gemini API key is missing.',
      };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    try {
      const res = await fetch(
        // KEY-373: the key goes in the x-goog-api-key header, never in the URL (URLs end up in logs).
        'https://generativelanguage.googleapis.com/v1beta/models',
        {
          signal: controller.signal,
          headers: { Accept: 'application/json', 'x-goog-api-key': apiKey },
        }
      );
      clearTimeout(timeout);

      if (!res.ok) {
        return {
          success: false,
          message: `Gemini API returned HTTP ${res.status}: ${res.statusText}`,
        };
      }

      return {
        success: true,
        message: 'Successfully authenticated with Google Gemini API.',
      };
    } catch (err: unknown) {
      clearTimeout(timeout);
      return {
        success: false,
        message: `Gemini connection failed: ${errorMessage(err)}`,
      };
    }
  }

  private async callGemini(
    request: ChatCompletionRequest,
    settings: AISettings
  ): Promise<string> {
    const apiKey = settings.geminiApiKey || settings.apiKey || '';
    if (!apiKey) throw new Error('Google Gemini API key is missing.');
    // The chosen model first; when it is overloaded, rate limited, retired or too slow, the fast lite models.
    const chosen = geminiModelName(settings.geminiModel);
    // A model that just failed (overloaded, out of quota, too slow) is skipped for a few minutes, so every request
    // does not wait for it again before falling back.
    const cooling = (geminiCooldown.get(chosen) ?? 0) > Date.now();
    const models = [...(cooling ? [] : [chosen]), ...GEMINI_FALLBACK_MODELS.filter(model => model !== chosen)];
    const failures: string[] = [];
    for (const [index, model] of models.entries()) {
      try {
        return await this.geminiOnce(model, request, settings, apiKey, index === 0 && !cooling ? 50_000 : 30_000);
      } catch (err: unknown) {
        failures.push(`${model}: ${errorMessage(err)}`);
        if (!(err instanceof GeminiRetryableError)) break;
        geminiCooldown.set(model, Date.now() + GEMINI_COOLDOWN_MS);
      }
    }
    throw new Error(`Gemini request failed: ${failures.join(' | ')}`);
  }

  private async geminiOnce(
    model: string,
    request: ChatCompletionRequest,
    settings: AISettings,
    apiKey: string,
    timeoutMs: number
  ): Promise<string> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          redirect: 'error',
          // KEY-373: the key goes in the x-goog-api-key header, never in the URL (URLs end up in logs).
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: request.systemPrompt }] },
            contents: [{ role: 'user', parts: [
              { text: request.userPrompt },
              ...(request.images ?? []).map(image => ({ inlineData: { mimeType: image.mimeType, data: image.data } })),
            ] }],
            generationConfig: {
              temperature: request.temperature ?? settings.temperature ?? 0.7,
              ...(request.json || request.schema ? { responseMimeType: 'application/json' } : {}),
              ...(request.schema ? { responseSchema: request.schema } : {}),
            },
          }),
        }
      );
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        const message = geminiErrorMessage(text) || res.statusText || 'error';
        const error = `HTTP ${res.status}: ${message}`;
        throw [404, 429, 500, 503].includes(res.status) ? new GeminiRetryableError(error) : new Error(error);
      }
      const data = await res.json() as {
        candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
        promptFeedback?: { blockReason?: string };
      };
      if (data.promptFeedback?.blockReason) throw new Error(`blocked: ${data.promptFeedback.blockReason}`);
      // Thinking models may return thought parts; only the answer parts count.
      const text = (data.candidates?.[0]?.content?.parts ?? []).filter(part => !part.thought).map(part => part.text ?? '').join('');
      if (!text.trim()) throw new GeminiRetryableError(`empty answer (${data.candidates?.[0]?.finishReason ?? 'no candidate'})`);
      return text;
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') throw new GeminiRetryableError(`no answer within ${Math.round(timeoutMs / 1000)} s`);
      throw err;
    } finally {
      clearTimeout(timeout);
    }
  }

  // ==========================================
  // Anthropic Claude
  // ==========================================

  private claudeErrorType(body: string): string {
    try {
      const parsed = JSON.parse(body) as { error?: { type?: unknown } };
      return typeof parsed.error?.type === 'string' ? parsed.error.type : '';
    } catch {
      return '';
    }
  }

  private inferClaudeLanguage(request: ChatCompletionRequest): 'ar' | 'en' {
    if (/\b(?:reply|respond|answer|write)\s+in\s+arabic\b/i.test(request.systemPrompt)) return 'ar';
    if (/\b(?:reply|respond|answer|write)\s+in\s+english\b/i.test(request.systemPrompt)) return 'en';
    if (/[\u0600-\u06FF]/.test(request.userPrompt)) return 'ar';
    return 'en';
  }

  private async healthCheckClaude(settings: AISettings): Promise<HealthCheckResult> {
    const apiKey = settings.claudeApiKey || settings.apiKey || '';
    if (!apiKey) {
      return {
        success: false,
        code: 'provider-auth',
        message: 'Anthropic Claude API key is missing.',
      };
    }

    const model = claudeModelName(settings.claudeModel);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    try {
      // Light healthcheck ping
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        redirect: 'error',
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
        },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          max_tokens: 1000,
          messages: [{ role: 'user', content: 'ping' }],
        }),
      });
      clearTimeout(timeout);

      if (!res.ok) {
        const body = await res.text().catch(() => '');
        const errorType = this.claudeErrorType(body);
        if (res.status === 401 || res.status === 403 || errorType === 'authentication_error' || errorType === 'permission_error') {
          return {
            success: false,
            code: 'provider-auth',
            message: 'API key was not accepted',
          };
        }
        if (res.status === 404 && (errorType === 'not_found_error' || /\bnot_found_error\b/i.test(body))) {
          return {
            success: false,
            code: 'provider-model',
            message: 'unknown model',
          };
        }
        if (res.status === 429 || errorType === 'rate_limit_error') {
          return {
            success: false,
            code: 'provider-quota',
            message: 'rate limit',
          };
        }
        if (res.status >= 500 || errorType === 'overloaded_error' || errorType === 'api_error') {
          return {
            success: false,
            code: 'provider-busy',
            message: 'overloaded',
          };
        }
        return {
          success: false,
          code: aiOperationErrorCode(new Error(body)),
          message: `Anthropic API request failed (${res.status})`,
        };
      }

      return {
        success: true,
        message: 'Successfully authenticated with Anthropic Claude API.',
      };
    } catch (err: unknown) {
      clearTimeout(timeout);
      return {
        success: false,
        code: aiOperationErrorCode(err),
        message: `Claude connection failed: ${errorMessage(err)}`,
      };
    }
  }

  private async callClaude(
    request: ChatCompletionRequest,
    settings: AISettings
  ): Promise<string> {
    const apiKey = settings.claudeApiKey || settings.apiKey || '';
    if (!apiKey) throw new AiOperationError('provider-auth');
    const model = claudeModelName(settings.claudeModel);

    const controller = new AbortController();
    // Current Claude models think before they answer, and answers may be longer than before (KEY-941).
    const timeout = setTimeout(() => controller.abort(), 180000);

    try {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        redirect: 'error',
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
        },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          max_tokens: 16000,
          system: request.systemPrompt,
          messages: [{ role: 'user', content: request.userPrompt }],
        }),
      });
      clearTimeout(timeout);

      if (!res.ok) {
        const text = await res.text().catch(() => '');
        const errorType = this.claudeErrorType(text);
        if (res.status === 401 || res.status === 403 || errorType === 'authentication_error' || errorType === 'permission_error') {
          throw new AiOperationError('provider-auth');
        }
        if (res.status === 404 && (errorType === 'not_found_error' || /\bnot_found_error\b/i.test(text))) {
          throw new AiOperationError('provider-model');
        }
        if (res.status === 429 || errorType === 'rate_limit_error') {
          throw new AiOperationError('provider-quota');
        }
        if (res.status >= 500 || errorType === 'overloaded_error' || errorType === 'api_error') {
          throw new AiOperationError('provider-busy');
        }
        throw new Error(`Claude API error (${res.status}): ${text || res.statusText}`);
      }

      const data = await res.json() as {
        content?: Array<{ type?: unknown; text?: unknown }>;
        stop_reason?: unknown;
      };

      if (data.stop_reason === 'refusal') {
        return claudeRefusalMessage(this.inferClaudeLanguage(request));
      }

      return extractClaudeText(data.content);
    } catch (err: unknown) {
      clearTimeout(timeout);
      if (err instanceof AiOperationError) throw err;
      throw new Error(`Claude request failed: ${errorMessage(err)}`, { cause: err });
    }
  }
}
