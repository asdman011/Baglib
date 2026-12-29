import crypto from 'node:crypto';
import { aiConsentEndpoint, hasRemoteConsent, isLocalAi, remoteConsentKey } from '../../../shared/ai-consent';
import { aiOperationErrorCode } from '../../../shared/ai-errors';
import { customProviderName } from '../../../shared/ai-providers';
import { claudeModelName } from '../../../shared/claude-models';
import { providerReady } from '../../../shared/research-ai';
import type { AISettings } from '../../../shared/types/ai';
import { isValidVoiceId, type VoiceNoteRecord, type VoiceTranscriptCue } from '../../../shared/voice-notes';
import {
  buildTranscriptCleanupPrompts,
  chunkCuesForCleanup,
  formatCleanupSegmentsText,
  isValidCleanupLevel,
  parseAndValidateCleanupResponse,
  type VoiceCleanupProgress,
  type VoiceCleanupProviderInfo,
  type VoiceCleanupResult,
  type VoiceCleanupRunRequest,
  type VoiceCleanupSegment,
} from '../../../shared/voice-transcript-cleanup';
import { AIProviderService, geminiModelName, type ChatCompletionRequest } from './ai-provider.service';
import { AIResearchService } from './ai-research.service';

export interface VoiceTranscriptCleanupDeps {
  getSettings(): AISettings;
  saveSettings(partial: Partial<AISettings>): AISettings;
  getVoiceNote(voiceId: string): Promise<VoiceNoteRecord | null>;
  complete(request: ChatCompletionRequest, settings: AISettings): Promise<string>;
}

function resolveModelName(settings: AISettings): string {
  switch (settings.provider || 'ollama') {
    case 'ollama':
      return settings.ollamaModel || 'llama3.2';
    case 'gemini':
      return geminiModelName(settings.geminiModel);
    case 'claude':
      return claudeModelName(settings.claudeModel);
    case 'custom':
      return settings.customModel || settings.model || '';
    case 'openai':
    default:
      return settings.model || 'gpt-4o-mini';
  }
}

function resolveProviderDisplay(settings: AISettings): string {
  const provider = settings.provider || 'ollama';
  if (provider === 'custom') return customProviderName(settings);
  return provider;
}

export class VoiceTranscriptCleanupService {
  private readonly activeJobs = new Map<string, AbortController>();

  constructor(private readonly deps: VoiceTranscriptCleanupDeps) {}

  static createDefault(getVoiceNote: (voiceId: string) => Promise<VoiceNoteRecord | null>): VoiceTranscriptCleanupService {
    const research = AIResearchService.getInstance();
    const provider = AIProviderService.getInstance();
    return new VoiceTranscriptCleanupService({
      getSettings: () => research.getSettings(),
      saveSettings: partial => research.saveSettings(partial),
      getVoiceNote,
      complete: (req, settings) => provider.generateChatCompletion(req, settings),
    });
  }

  getProviderInfo(): VoiceCleanupProviderInfo {
    const settings = this.deps.getSettings();
    const isLocal = isLocalAi(settings);
    return {
      configured: providerReady(settings),
      enabled: settings.enabled === true,
      provider: resolveProviderDisplay(settings),
      model: resolveModelName(settings),
      isLocal,
      endpoint: aiConsentEndpoint(settings),
      needsConsent: !isLocal && !hasRemoteConsent(settings),
    };
  }

  cancel(jobId?: string): boolean {
    if (jobId) {
      const controller = this.activeJobs.get(jobId);
      if (!controller) return false;
      controller.abort();
      this.activeJobs.delete(jobId);
      return true;
    }
    let cancelled = false;
    for (const [id, controller] of this.activeJobs.entries()) {
      controller.abort();
      this.activeJobs.delete(id);
      cancelled = true;
    }
    return cancelled;
  }

  async runCleanup(
    request: VoiceCleanupRunRequest,
    onProgress?: (progress: VoiceCleanupProgress) => void
  ): Promise<VoiceCleanupResult> {
    if (!request || !isValidVoiceId(request.voiceId) || !isValidCleanupLevel(request.level)) {
      return { ok: false, error: 'invalid-request' };
    }

    let settings = this.deps.getSettings();
    if (settings.enabled !== true) {
      return { ok: false, error: 'ai-disabled' };
    }
    if (!providerReady(settings)) {
      return { ok: false, error: 'not-configured' };
    }

    if (!isLocalAi(settings) && !hasRemoteConsent(settings)) {
      if (request.allowRemoteConsent === true) {
        const key = remoteConsentKey(settings);
        if (key) {
          settings = this.deps.saveSettings({ remoteConsent: key });
        }
      } else {
        return { ok: false, error: 'permission-denied' };
      }
    }

    const record = await this.deps.getVoiceNote(request.voiceId);
    const sourceCues = Array.isArray(request.cues) && request.cues.length > 0
      ? request.cues
      : (record?.cues ?? []);
    const chunks = chunkCuesForCleanup(sourceCues);
    if (chunks.length === 0) {
      return { ok: false, error: 'empty-transcript' };
    }

    const jobId = typeof request.jobId === 'string' && request.jobId.trim()
      ? request.jobId.trim().slice(0, 80)
      : crypto.randomUUID();
    const controller = new AbortController();
    this.activeJobs.set(jobId, controller);

    const providerLabel = resolveProviderDisplay(settings);
    const modelLabel = resolveModelName(settings);
    const isLocal = isLocalAi(settings);
    const language = request.language ?? record?.language ?? 'auto';
    const target = request.target ?? 'voice-note';

    const allSegments: VoiceCleanupSegment[] = [];
    const allCues: VoiceTranscriptCue[] = [];

    try {
      for (let i = 0; i < chunks.length; i++) {
        if (controller.signal.aborted) {
          return { ok: false, error: 'cancelled' };
        }

        const chunk = chunks[i];
        const prompts = buildTranscriptCleanupPrompts({
          level: request.level,
          language,
          cues: chunk,
          target,
        });

        const rawOutput = await this.deps.complete(
          {
            systemPrompt: prompts.systemPrompt,
            userPrompt: prompts.userPrompt,
            temperature: request.level === 'punctuation' ? 0.1 : 0.3,
            json: true,
            schema: prompts.schema,
          },
          settings
        );

        if (controller.signal.aborted) {
          return { ok: false, error: 'cancelled' };
        }

        const parsed = parseAndValidateCleanupResponse(
          rawOutput,
          request.level,
          chunk,
          `clean-${i}`
        );
        if (!parsed.ok) {
          return { ok: false, error: 'bad-ai-output', detail: parsed.reason };
        }

        allSegments.push(...parsed.data.segments);
        allCues.push(...parsed.data.cues);

        const percent = Math.round(((i + 1) / chunks.length) * 100);
        onProgress?.({
          jobId,
          voiceId: request.voiceId,
          chunkIndex: i + 1,
          totalChunks: chunks.length,
          percent,
        });
      }

      const text = formatCleanupSegmentsText(allSegments, request.level);
      return {
        ok: true,
        proposal: {
          voiceId: request.voiceId,
          level: request.level,
          provider: providerLabel,
          model: modelLabel,
          isLocal,
          cues: allCues,
          text,
          segments: allSegments,
        },
      };
    } catch (error) {
      if (controller.signal.aborted) {
        return { ok: false, error: 'cancelled' };
      }
      return {
        ok: false,
        error: aiOperationErrorCode(error),
      };
    } finally {
      this.activeJobs.delete(jobId);
    }
  }
}
