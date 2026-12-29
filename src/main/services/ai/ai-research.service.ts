import { validateAiResearchInput } from '../../../shared/ai-research-input';
import { translationDestination } from '../../../shared/translation-privacy';
import { hasRemoteConsent } from '../../../shared/ai-consent';
import { applyHintsPrompt, normalizeLearningModes, resolveLearningMode } from '../../../shared/ai-learning-mode';
import { DEFAULT_CLAUDE_MODEL, claudeModelName } from '../../../shared/claude-models';
import { markUnsourcedStatements } from '../../../shared/cited-answer';
import { parseAnswerCitations, type ResearchAiSource } from '../../../shared/research-ai';
/**
 * Baglib — AI Research Assistant Coordinator & Anti-Spoiler RAG Service (KEY-143)
 *
 * Enforces Readest's anti-spoiler context ceiling (`<BOOK_PASSAGES page_limit="${currentPage}">`),
 * coordinates local/remote BYOK LLMs, executes academic tools (Lexicon, Summaries, Tarajim, Translation),
 * and links structured notes into the reader annotations system.
 */

import type Database from 'better-sqlite3';
import { getDatabase } from '../../database/connection';
import { SqliteSettingsRepository } from '../../database/repositories/settings.repository';
import type {
  AISettings,
  AIResearchQueryPayload,
  AIResearchResult,
  BookPassage,
} from '../../../shared/types/ai';
import {
  buildAntiSpoilerSystemPrompt,
  buildContextualDictionaryPrompt,
  buildStructuredSummaryPrompt,
  buildBiographicalTarajimPrompt,
} from '../../../shared/utils/ai-prompts';
import { AIProviderService, HealthCheckResult } from './ai-provider.service';
import { electronCipher, hasPlainSecrets, openSecrets, sealSecrets, type SecretCipher } from './ai-secret-store';
import { TranslationService } from './translation.service';

export const DEFAULT_AI_SETTINGS: AISettings = {
  enabled: true,
  provider: 'ollama',
  model: 'llama3.2',
  temperature: 0.7,
  antiSpoilerCeiling: true,
  ollamaEndpoint: 'http://127.0.0.1:11434',
  ollamaModel: 'llama3.2',
  geminiModel: 'gemini-flash-lite-latest',
  claudeModel: DEFAULT_CLAUDE_MODEL,
  translationProvider: 'llm',
  targetLanguage: 'ar',
  googlePublicTranslation: false,
};

const SETTINGS_KEY = 'ai_settings';

export class AIResearchService {
  private static instance: AIResearchService | null = null;
  private db: Database.Database;
  private settingsRepo: SqliteSettingsRepository;
  private aiProvider: AIProviderService;
  private translationService: TranslationService;

  private cipher: SecretCipher | null;

  constructor(db?: Database.Database, cipher: SecretCipher | null = electronCipher()) {
    this.db = db ?? getDatabase();
    this.cipher = cipher;
    this.settingsRepo = new SqliteSettingsRepository(this.db);
    this.aiProvider = AIProviderService.getInstance();
    this.translationService = TranslationService.getInstance();
  }

  public static getInstance(db?: Database.Database): AIResearchService {
    if (!AIResearchService.instance) {
      AIResearchService.instance = new AIResearchService(db);
    }
    return AIResearchService.instance;
  }

  /**
   * Retrieves active AI and BYOK settings, merging with defaults.
   */
  public getSettings(): AISettings {
    try {
      const raw = this.settingsRepo.get<Partial<AISettings>>(SETTINGS_KEY);
      // KEY-634: a row saved before keys were encrypted is encrypted the first time it is read.
      if (raw && hasPlainSecrets(raw) && this.cipher?.available()) this.settingsRepo.set(SETTINGS_KEY, sealSecrets(raw, this.cipher));
      const stored = raw ? openSecrets(raw, this.cipher) : raw;
      return {
        ...DEFAULT_AI_SETTINGS,
        ...(stored || {}),
        claudeModel: claudeModelName(stored?.claudeModel),
        learningModes: normalizeLearningModes(stored?.learningModes),
      };
    } catch (err) {
      console.warn('[baglib:ai] Could not load AI settings from database:', err);
      return { ...DEFAULT_AI_SETTINGS };
    }
  }

  /**
   * Persists updated AI settings into app_settings.
   */
  public saveSettings(newSettings: Partial<AISettings>): AISettings {
    const current = this.getSettings();
    const merged: AISettings = {
      ...current,
      ...newSettings,
      learningModes: {
        ...normalizeLearningModes(current.learningModes),
        ...(newSettings.learningModes ?? {}),
      },
    };
    if (translationDestination(current)?.key !== translationDestination(merged)?.key) merged.translationConsent = undefined;
    this.settingsRepo.set(SETTINGS_KEY, sealSecrets(merged, this.cipher));
    return merged;
  }

  /**
   * Tests connection to the configured or provided AI endpoint.
   */
  public async testConnection(customSettings?: AISettings): Promise<HealthCheckResult> {
    const settings = customSettings || this.getSettings();
    return await this.aiProvider.healthCheck(settings);
  }

  /**
   * Executes an academic reading tool or chat query under the Anti-Spoiler RAG ceiling.
   */
  public async executeTool(payload: AIResearchQueryPayload): Promise<AIResearchResult> {
    payload = validateAiResearchInput(payload);
    const startTime = Date.now();
    const settings = this.getSettings();

    if (settings.enabled === false) throw new Error('ai-disabled');
    if (payload.tool !== 'inline_translation' && !hasRemoteConsent(settings)) throw new Error('permission-denied');

    // 1. Handle Inline Translation Tool directly
    if (payload.tool === 'inline_translation') {
      const transResult = await this.translationService.translate(
        {
          text: payload.selectedText || payload.surroundingContext || '',
          targetLang: payload.targetLang || settings.targetLanguage || 'ar',
          bookTitle: payload.bookTitle,
        },
        settings
      );

      return {
        content: transResult.translatedText,
        tool: 'inline_translation',
        spoilerPrevented: false,
        providerUsed: transResult.providerUsed,
        durationMs: Date.now() - startTime,
        isTranslation: true,
      };
    }

    const legacyMode = this.settingsRepo.get<unknown>('ai.learningMode');
    const learningMode = resolveLearningMode(settings, payload.module ?? 'reader', {
      inRevisionOrTest: payload.inRevisionOrTest,
      legacyMode,
    });
    if (learningMode === 'off') throw new Error('learning-mode-off');

    // 2. Anti-Spoiler Passage Extraction from FTS5
    const passages = this.extractBookPassagesUpToPage(
      payload.bookId,
      payload.currentPage,
      payload.surroundingContext
    );

    // 3. Build Tool-Specific Prompts
    const systemPrompt = buildAntiSpoilerSystemPrompt({
      bookTitle: payload.bookTitle,
      authorName: payload.authorName,
      currentPage: payload.currentPage,
      passages,
      antiSpoilerCeiling: settings.antiSpoilerCeiling !== false,
    });

    let userPrompt = '';
    switch (payload.tool) {
      case 'contextual_dictionary':
        userPrompt = buildContextualDictionaryPrompt(
          payload.selectedText || payload.userQuery || '',
          payload.surroundingContext,
          payload.bookTitle
        );
        break;

      case 'structured_summary':
        userPrompt = buildStructuredSummaryPrompt(
          payload.surroundingContext || payload.selectedText || '',
          payload.bookTitle,
          payload.currentPage
        );
        break;

      case 'biographical_tarajim':
        userPrompt = buildBiographicalTarajimPrompt(
          payload.selectedText || payload.userQuery || '',
          payload.surroundingContext
        );
        break;

      case 'chat':
      default:
        userPrompt =
          payload.userQuery ||
          (payload.selectedText
            ? `Regarding this passage on page ${payload.currentPage}: "${payload.selectedText}"\nWhat are the scholarly reflections on it?`
            : `Please summarize the key scholarly discourse on page ${payload.currentPage}.`);
        break;
    }

    const effectiveUserPrompt = payload.attempt?.trim()
      ? `${userPrompt}\n\n(Learner's attempt: "${payload.attempt.trim()}")`
      : userPrompt;

    // 4. Generate Completion via BYOK Provider
    const generatedContent = await this.aiProvider.generateChatCompletion(
      {
        systemPrompt: applyHintsPrompt(systemPrompt, learningMode, { revealFullAnswer: payload.revealFullAnswer }),
        userPrompt: effectiveUserPrompt,
        temperature: settings.temperature ?? 0.7,
      },
      settings
    );

    // Generation only: the user reviews the returned text before explicitly saving it.
    const validPassages = settings.antiSpoilerCeiling !== false
      ? passages.filter((p) => p.pageNumber <= payload.currentPage)
      : passages;
    const sources: ResearchAiSource[] = validPassages.map((p, index) => ({
      n: index + 1,
      ref: payload.bookId ? `book:${payload.bookId}#p=${p.pageNumber}` : `page:${p.pageNumber}`,
      label: p.chapterTitle ? `${p.chapterTitle} (${p.pageNumber})` : `${payload.bookTitle} (${p.pageNumber})`,
      text: p.text,
    }));
    const parsed = parseAnswerCitations(generatedContent.trim(), sources);
    const uiLang: 'ar' | 'en' = payload.targetLang === 'ar'
      ? 'ar'
      : payload.targetLang === 'en'
        ? 'en'
        : /[\u0600-\u06FF]/u.test(payload.userQuery || payload.selectedText || payload.bookTitle)
          ? 'ar'
          : settings.targetLanguage === 'ar'
            ? 'ar'
            : 'en';
    const content = markUnsourcedStatements(parsed.text, new Set(parsed.citations.map((c) => c.n)), uiLang);
    return {
      content,
      tool: payload.tool,
      spoilerPrevented: settings.antiSpoilerCeiling !== false,
      providerUsed: settings.provider || 'ollama',
      durationMs: Date.now() - startTime,
      citations: parsed.citations,
    };
  }

  /**
   * Retrieves passages from the SQLite FTS5 index for this book, strictly up to `currentPage`.
   */
  private extractBookPassagesUpToPage(
    bookId?: string,
    currentPage: number = 1,
    fallbackText?: string
  ): BookPassage[] {
    const results: BookPassage[] = [];

    if (bookId) {
      try {
        const rows = this.db
          .prepare(
            `
            SELECT page_number, chapter_title, content
            FROM book_content_fts
            WHERE book_id = ? AND page_number <= ?
            ORDER BY page_number ASC
            LIMIT 30
          `
          )
          .all(bookId, currentPage) as Array<{
          page_number: number;
          chapter_title: string;
          content: string;
        }>;

        for (const row of rows) {
          if (row.content && row.content.trim()) {
            results.push({
              pageNumber: Number(row.page_number) || 1,
              chapterTitle: row.chapter_title || undefined,
              text: row.content.trim(),
            });
          }
        }
      } catch {
        // Book may not be indexed in FTS table yet
      }
    }

    // If no indexed passages were found, use the active surrounding context as page passage
    if (results.length === 0 && fallbackText && fallbackText.trim()) {
      results.push({
        pageNumber: currentPage,
        text: fallbackText.trim(),
      });
    }

    return results;
  }
}
