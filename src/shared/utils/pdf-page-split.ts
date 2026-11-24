/**
 * Splits `pdf-text-worker` (`pdf-parse`) output into a 0-indexed array of per-page strings
 * where `result[i]` always corresponds to 1-based PDF page `i + 1` (preserving empty image-only pages).
 */
export function splitExtractedPdfPages(fullText: string): string[] {
  if (!fullText) return [];
  if (fullText.includes('---PAGE_SPLIT_MARKER---')) {
    const parts = fullText.split(/---PAGE_SPLIT_MARKER---/g);
    const pages = parts[0].trim() === '' ? parts.slice(1) : parts;
    return pages.map(page => page.trim());
  }
  return fullText.split(/\f/g).map(page => page.trim());
}
