/**
 * Answers that cite numbered sources (KEY-373): the citation markers in an answer, and whether a provider can be called.
 * The provider call lives in the main process.
 */
import { isLocalAddress, normaliseBaseUrl } from './ai-providers';

export interface ResearchAiSource { n: number; ref: string; label: string; text: string }
export interface ResearchAiCitation { n: number; ref: string; label: string }

const toAscii = (value: string) => value.replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06f0));

/**
 * Normalise citation markers ([١] → [1]), drop markers that point to no listed source, and return the
 * citations in order of first use.
 */
export function parseAnswerCitations(answer: string, sources: ResearchAiSource[]): { text: string; citations: ResearchAiCitation[] } {
  const byN = new Map(sources.map(source => [source.n, source]));
  const used = new Map<number, ResearchAiCitation>();
  const text = answer.replace(/\s?\[([0-9٠-٩۰-۹]{1,3})\]/g, (match, digits: string) => {
    const n = Number(toAscii(digits));
    const source = byN.get(n);
    if (!source) return '';
    if (!used.has(n)) used.set(n, { n, ref: source.ref, label: source.label });
    return match.startsWith(' ') ? ` [${n}]` : `[${n}]`;
  }).trim();
  return { text, citations: [...used.values()] };
}

/** Text to insert into a note: markers become the source label in parentheses. */
export function answerForInsert(text: string, citations: ResearchAiCitation[]): string {
  const byN = new Map(citations.map(citation => [citation.n, citation.label]));
  return text.replace(/\s?\[(\d{1,3})\]/g, (match, digits: string) => {
    const label = byN.get(Number(digits));
    return label ? ` (${label})` : '';
  });
}

/** Whether the saved settings can call a provider at all (Ollama needs no key). */
export function providerReady(settings: { enabled?: boolean; provider?: string; apiKey?: string; geminiApiKey?: string; claudeApiKey?: string; baseUrl?: string; customBaseUrl?: string; customApiKey?: string }): boolean {
  if (settings.enabled === false) return false;
  switch (settings.provider ?? 'ollama') {
    case 'ollama': return true;
    case 'gemini': return Boolean(settings.geminiApiKey || settings.apiKey);
    case 'claude': return Boolean(settings.claudeApiKey || settings.apiKey);
    // KEY-385: an address is required; a key too, unless the server runs on this computer.
    case 'custom': return Boolean(normaliseBaseUrl(settings.customBaseUrl)) && (Boolean(settings.customApiKey) || isLocalAddress(settings.customBaseUrl));
    default: return Boolean(settings.apiKey);
  }
}
