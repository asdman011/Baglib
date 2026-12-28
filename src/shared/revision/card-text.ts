/**
 * Baglib — Shared plain-text extraction for rendered card templates (KEY-393, KEY-919).
 *
 * Used by both the renderer (Browse table, screen-reader labels) and the main process
 * (RevisionBrowserService search) so markup such as `<div class="surah">...` never leaks
 * into card lists, assistive text, or search hits.
 */

const TEMPLATE_HTML_RE = /<(?:div|span|img|canvas|br|hr|script|style|p|details|input|button|svg|ul|ol|li|table|blockquote|h[1-6]|b|i|strong|em|u)\b/iu;
const HAS_IMAGE_RE = /<(?:img|canvas|svg)\b/iu;
const ARABIC_SCRIPT_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/u;

/** True when a card's stored front or back is HTML rendered from a note template. */
export function isTemplateHtml(value: string | null | undefined): boolean {
  return !!value && TEMPLATE_HTML_RE.test(value);
}

/** True when text contains Arabic script letters. */
export function hasArabicText(value: string | null | undefined): boolean {
  return !!value && ARABIC_SCRIPT_RE.test(value);
}

/** Removes `<div ... style="...display: none..." ...>...</div>` blocks, including nested `<div>` elements. */
function stripHiddenDivs(html: string): string {
  const openHiddenRe = /<div\b[^>]*style\s*=\s*["'][^"']*display\s*:\s*none[^"']*["'][^>]*>/giu;
  const tagRe = /<\/?div\b[^>]*>/giu;
  let result = '';
  let cursor = 0;

  while (cursor < html.length) {
    openHiddenRe.lastIndex = cursor;
    const match = openHiddenRe.exec(html);
    if (!match) {
      result += html.slice(cursor);
      break;
    }
    result += html.slice(cursor, match.index);
    let depth = 1;
    tagRe.lastIndex = match.index + match[0].length;
    let end = html.length;
    let nextTag: RegExpExecArray | null;
    while ((nextTag = tagRe.exec(html)) !== null) {
      if (nextTag[0].startsWith('</')) {
        depth--;
        if (depth === 0) {
          end = nextTag.index + nextTag[0].length;
          break;
        }
      } else {
        depth++;
      }
    }
    cursor = end;
  }

  return result;
}

/**
 * Readable plain text for a card's stored front or back, for lists, search, and screen readers.
 * Template HTML is reduced to plain words; on the back, the repeated front (everything before
 * `<hr id=answer>`) is dropped. Plain-text cards are returned unchanged.
 *
 * When a card contains only a picture (e.g. Image Occlusion without a header, or an `<img>`-only
 * card), returns `imageFallback` if supplied, otherwise an empty string.
 */
export function cardTextForList(
  value: string | null | undefined,
  side: 'front' | 'back',
  imageFallback?: string
): string {
  if (!value) return '';
  if (!isTemplateHtml(value)) return value;
  let html = value;
  if (side === 'back') {
    const answer = html.search(/<hr\s+id=["']?answer["']?\s*\/?>/iu);
    if (answer >= 0) html = html.slice(answer).replace(/^<hr[^>]*>/iu, '');
  }
  const hasImage = HAS_IMAGE_RE.test(html);
  const withoutBlocks = stripHiddenDivs(
    html
      .replace(/<(script|style|svg|button)\b[\s\S]*?<\/\1>/giu, '')
  );
  const cleaned = withoutBlocks
    .replace(/<br\s*\/?>/giu, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr|blockquote)>/giu, '\n')
    .replace(/<[^>]*>/gu, '')
    .replace(/&(?:nbsp|#160|#x0*a0);/giu, ' ')
    .replace(/&#39;|&#x0*27;|&apos;/giu, "'")
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&quot;/gu, '"')
    .replace(/&amp;/gu, '&')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();

  if (cleaned) return cleaned;
  if (hasImage && imageFallback) return imageFallback;
  return '';
}

/** Single-line plain text for compact table rows, joining distinct lines with ` · `. */
export function cardTextForSingleLine(
  value: string | null | undefined,
  side: 'front' | 'back',
  imageFallback?: string
): string {
  const text = cardTextForList(value, side, imageFallback);
  if (!text) return '';
  return text
    .split(/\r?\n/u)
    .map(line => line.replace(/\s+/gu, ' ').trim())
    .filter(Boolean)
    .join(' · ');
}
