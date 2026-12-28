/**
 * KEY-384: the app-wide assistant chat. Source text is read here from BagLib's own data (notes, installed Quran and
 * Sunnah, book pages, the open note), never taken from the page; only the provider the user chose is called.
 */
import type Database from 'better-sqlite3';
import { errorMessage } from '../../../shared/errors';
import { aiOperationErrorCode, providerErrorDetail } from '../../../shared/ai-errors';
import { aiPrivacyError } from '../../../shared/ai-consent';
import { applyHintsPrompt, resolveLearningMode } from '../../../shared/ai-learning-mode';
import { markUnsourcedStatements } from '../../../shared/cited-answer';
import { buildChatPrompt, validateChatRequest, type ChatResponse } from '../../../shared/assistant-chat';
import { parseAnswerCitations, providerReady, type ResearchAiSource } from '../../../shared/research-ai';
import type { AISettings } from '../../../shared/types/ai';
import { studyLinks } from '../../../shared/study-notes';

export interface AssistantChatDeps {
  db: Database.Database;
  settings: AISettings;
  legacyMode?: unknown;
  /** Reads a source's text from BagLib's data; returns nothing when it cannot be found. */
  resolve(target: string, label: string): Promise<{ label: string; text: string }[]>;
  complete(request: { systemPrompt: string; userPrompt: string; temperature?: number; preventRedirect?: boolean }, settings: AISettings): Promise<string>;
}

/** The open note as it was last saved, and the sources it links to: these are read in full, so an answer can cite them. */
function openNote(db: Database.Database, id: string): { title: string; text: string; links: { target: string; label: string }[] } | null {
  const row = db.prepare('SELECT s.title, s.content FROM knowledge k JOIN study_note_detail s ON s.knowledge_id = k.id WHERE k.id = ? AND k.deleted_at IS NULL').get(id) as { title: string; content: string } | undefined;
  if (!row) return null;
  const links = [...new Map(studyLinks(row.content).filter(link => !link.target.startsWith('board:') && link.target !== `note:${id}`).map(link => [link.target, { target: link.target, label: link.label }])).values()];
  return { title: row.title, text: row.content, links: links.slice(0, 12) };
}

export async function runAssistantChat(input: unknown, deps: AssistantChatDeps): Promise<ChatResponse> {
  const request = validateChatRequest(input);
  if (typeof request === 'string') return { ok: false, error: request };
  if (deps.settings.enabled === false) return { ok: false, error: 'ai-disabled' };
  const learningMode = resolveLearningMode(
    deps.settings,
    request.module ?? (request.noteId ? 'notes' : undefined),
    { inRevisionOrTest: request.inRevisionOrTest, legacyMode: deps.legacyMode }
  );
  if (learningMode === 'off') return { ok: false, error: 'learning-mode-off' };
  if (!providerReady(deps.settings)) return { ok: false, error: 'not-configured' };
  if (aiPrivacyError(deps.settings, request.allowRemote)) return { ok: false, error: 'permission-denied' };

  const note = request.noteId ? openNote(deps.db, request.noteId) : null;
  const sources: ResearchAiSource[] = [];
  const add = (ref: string, label: string, text: string) => {
    if (!text.trim() || sources.some(source => source.ref === ref && source.text === text)) return;
    sources.push({ n: sources.length + 1, ref, label, text });
  };
  for (const ref of [...note?.links ?? [], ...request.sources]) {
    try {
      for (const found of await deps.resolve(ref.target, ref.label)) add(ref.target, found.label, found.text);
    } catch { /* a source that cannot be read is skipped; the answer says what it used */ }
  }
  const prompt = buildChatPrompt({ request, sources, note: note ? { title: note.title, text: note.text } : undefined });
  const systemPrompt = applyHintsPrompt(prompt.systemPrompt, learningMode, { revealFullAnswer: request.revealFullAnswer });
  const temperature = request.action === 'translate' || request.action === 'rewrite' ? 0.3 : 0.6;
  try {
    const answer = await deps.complete({ ...prompt, systemPrompt, temperature, preventRedirect: !request.allowRemote }, deps.settings);
    const parsed = parseAnswerCitations(answer, sources);
    if (!parsed.text) return { ok: false, error: 'provider-busy', detail: 'empty answer' };
    if (request.action === 'translate') {
      return { ok: true, text: parsed.text, citations: parsed.citations, sourceCount: sources.length, isTranslation: true };
    }
    const text = markUnsourcedStatements(parsed.text, new Set(parsed.citations.map(c => c.n)), request.lang);
    return { ok: true, text, citations: parsed.citations, sourceCount: sources.length };
  } catch (error) {
    const message = errorMessage(error);
    return { ok: false, error: aiOperationErrorCode(error), detail: providerErrorDetail(message) };
  }
}
