/**
 * Shared Anthropic Claude model defaults, retired-model repair, and response helpers (KEY-941).
 */

export const CLAUDE_MODELS = [
  'claude-sonnet-5-6',
  'claude-haiku-5-5',
  'claude-opus-5-6',
] as const;

export const DEFAULT_CLAUDE_MODEL = CLAUDE_MODELS[0];

/**
 * Retired Anthropic Claude model names that return HTTP 404 from api.anthropic.com:
 * claude-1*, claude-2*, claude-instant*, claude-3*,
 * claude-sonnet-4-20250514, claude-sonnet-4-0, claude-sonnet-4-5*,
 * claude-opus-4-20250514, claude-opus-4-0, claude-opus-4-1*.
 */
const RETIRED_CLAUDE_MODEL_RE =
  /^(?:claude-(?:1|2|3)(?:$|[.-])|claude-instant|claude-sonnet-4-(?:20250514|0)$|claude-sonnet-4-5(?:$|[.-])|claude-opus-4-(?:20250514|0)$|claude-opus-4-1(?:$|[.-]))/i;

/**
 * Empty or retired Claude model names move to the current default; every other name stays unchanged.
 */
export function claudeModelName(saved?: string): string {
  const model = (saved || '').trim();
  return !model || RETIRED_CLAUDE_MODEL_RE.test(model) ? DEFAULT_CLAUDE_MODEL : model;
}

/**
 * Joins all `text` content blocks from an Anthropic Messages API response, ignoring
 * `thinking`, `redacted_thinking`, and other non-text blocks.
 */
export function extractClaudeText(
  content?: ReadonlyArray<{ type?: unknown; text?: unknown }>
): string {
  if (!Array.isArray(content)) return '';
  return content
    .filter(
      (block): block is { type: 'text'; text: string } =>
        Boolean(block) && block.type === 'text' && typeof block.text === 'string' && block.text.length > 0
    )
    .map((block) => block.text)
    .join('\n');
}

/** Plain-words message when Anthropic stops with `stop_reason: "refusal"`. */
export function claudeRefusalMessage(language: 'ar' | 'en' = 'en'): string {
  return language === 'ar'
    ? 'اعتذر المساعد عن الإجابة عن هذا الطلب.'
    : 'The assistant declined to answer this request.';
}
