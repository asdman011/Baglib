import type { PdfInspection } from '../../../shared/types/pdf-editor';
import { splitExtractedPdfPages } from '../../../shared/utils/pdf-page-split';
import { editionPageText, isSavedFromBrowser } from '../../../shared/utils/pdf-page-text';

const ARABIC = /[\u0600-\u06ff\ufb50-\ufdff\ufe70-\ufefc]/u;
type EditionPage = { page: number; text: string };
type Inspect = (filename: string, password: string | undefined, progress: () => void, pages: undefined, readText: (raw: string, content: { items: readonly unknown[] }, info: unknown) => string) => Promise<Pick<PdfInspection, 'pages'>>;
type Extract = (filename: string, options: { password?: string }) => Promise<{ text: string; numpages: number } | null>;

/**
 * The pages of one edition for Compare two editions (KEY-897). An Arabic PDF saved from a web browser names some letters
 * only beside the signs («تُعرض» came out as «عرض»), and only the library's own text reader takes them from there.
 */
export async function editionPages(filename: string, password: string | undefined, inspect: Inspect, extract: Extract): Promise<EditionPage[]> {
  let browser = false;
  const { pages } = await inspect(filename, password, () => {}, undefined, (raw, content, info) => { browser ||= isSavedFromBrowser(info); return editionPageText(raw, content); });
  if (browser && pages.some(page => ARABIC.test(page.text))) {
    const read = await extract(filename, password === undefined ? {} : { password }).catch(() => null);
    const texts = splitExtractedPdfPages(read?.text ?? '');
    if (texts.length === read?.numpages && texts.some(Boolean)) return pages.map(({ page }) => ({ page, text: texts[page - 1] ?? '' }));
  }
  return pages.map(({ page, text }) => ({ page, text }));
}
