import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { WebFault, WebPageLook, WebSaved } from '../../../shared/add-material';
import type { DigitalImportOptions, DigitalImportResult } from '../../../shared/types/digital-file';
import type { ClipOptions, ClipResult } from '../../../shared/types/web-clipper';
import { parseHTML } from '../../lazy-libs';

const WAIT_MS = 20_000, FILE_WAIT_MS = 180_000, KEPT_MS = 10 * 60_000, MAX_FILE = 600 * 1024 * 1024;
export type WebFetch = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;

const fault = (what: WebFault) => new Error(`web-${what}`);
const siteOf = (url: string) => new URL(url).hostname.replace(/^www\./u, '');
export const isPdf = (bytes: Uint8Array) => Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(1024, bytes.byteLength)).includes('%PDF-');

export function fileNameFor(title: string): string {
  // eslint-disable-next-line no-control-regex
  return title.replace(/[\\/:*?"<>|\u0000-\u001f]+/gu, ' ').replace(/\s+/gu, ' ').trim().slice(0, 90).replace(/[. ]+$/u, '') || 'article';
}

/** The PDF a page offers: the one it names for itself, or the only one it links to. Several links are not guessed at. */
export function pdfOfPage(html: string, pageUrl: string): string | null {
  const { document } = parseHTML(html);
  const at = (value: string | null | undefined) => {
    if (!value) return null;
    try { const url = new URL(value.trim(), pageUrl); return /^https?:$/u.test(url.protocol) ? url.href : null; } catch { return null; }
  };
  const named = at(document.querySelector('meta[name="citation_pdf_url" i]')?.getAttribute('content')) ?? at(document.querySelector('link[type="application/pdf"]')?.getAttribute('href'));
  if (named) return named;
  const links = new Set<string>();
  for (const link of document.querySelectorAll('a[href]')) {
    const url = at(link.getAttribute('href'));
    if (url && /\.pdf$/iu.test(new URL(url).pathname)) links.add(url);
  }
  return links.size === 1 ? [...links][0] : null;
}

export interface WebMaterialParts {
  fetch: WebFetch;
  /** Where BagLib keeps the files it makes itself. */ folder: () => string;
  clip: (options: ClipOptions) => Promise<ClipResult & { filePath?: string }>;
  bring: (options: DigitalImportOptions) => Promise<DigitalImportResult>;
  readFile: (file: string) => Buffer;
}

/** KEY-843: a web page becomes an article of the library, as clean text or as the file the site offers. */
export class WebMaterial {
  private pages = new Map<string, { html: string; finalUrl: string; at: number }>();
  constructor(private parts: WebMaterialParts) {}

  private async get(url: string, accept: string, wait: number): Promise<Response> {
    const headers = { Accept: accept, 'Accept-Language': 'ar,en;q=0.8' };
    const response = await this.parts.fetch(url, { headers, signal: AbortSignal.timeout(wait) }).catch(() => null);
    if (!response) throw fault('unreachable');
    if (!response.ok) throw fault('refused');
    return response;
  }

  private title(html: string, url: string): string {
    const { document } = parseHTML(html);
    const said =
      document.querySelector('meta[property="og:title"]')?.getAttribute('content') ||
      document.querySelector('title')?.textContent ||
      document.querySelector('h1')?.textContent ||
      document.querySelector('h2')?.textContent ||
      siteOf(url);
    return said.replace(/\s+/gu, ' ').trim().slice(0, 300) || siteOf(url);
  }

  private hasReadableText(html: string): boolean {
    const { document } = parseHTML(html);
    for (const el of Array.from(document.querySelectorAll('script,style,noscript'))) el.remove();
    const text = (document.body?.textContent ?? document.documentElement?.textContent ?? '').replace(/\s+/gu, ' ').trim();
    return text.length >= 20;
  }

  async look(address: string): Promise<WebPageLook> {
    const response = await this.get(address, 'text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.8', WAIT_MS);
    const finalUrl = /^https?:/u.test(response.url) ? response.url : address, type = (response.headers.get('content-type') ?? '').toLowerCase();
    if (type.includes('application/pdf') || (!type.includes('html') && /\.pdf$/iu.test(new URL(finalUrl).pathname))) {
      await response.body?.cancel().catch(() => {});
      let name = new URL(finalUrl).pathname.split('/').pop() ?? '';
      try { name = decodeURIComponent(name); } catch { /* left as it is written */ }
      return { kind: 'pdf', url: finalUrl, title: name.replace(/\.pdf$/iu, '').replace(/[_+]+/gu, ' ').trim() || siteOf(finalUrl), site: siteOf(finalUrl), pdfUrl: finalUrl };
    }
    if (type && !/html|xml|text\/plain/u.test(type)) { await response.body?.cancel().catch(() => {}); throw fault('empty'); }
    const html = await response.text();
    for (const [url, page] of this.pages) if (Date.now() - page.at > KEPT_MS || this.pages.size > 8) this.pages.delete(url);
    this.pages.set(address, { html, finalUrl, at: Date.now() });
    return { kind: 'article', url: address, title: this.title(html, finalUrl), site: siteOf(finalUrl), pdfUrl: pdfOfPage(html, finalUrl) };
  }

  private place(title: string, extension: string): string {
    const folder = this.parts.folder();
    mkdirSync(folder, { recursive: true });
    return path.join(folder, `${fileNameFor(title)}-${Date.now().toString(36)}.${extension}`);
  }

  private async keep(bytes: Buffer, title: string, extension: string, about: Partial<DigitalImportOptions>): Promise<WebSaved> {
    const filePath = this.place(title, extension);
    try {
      writeFileSync(filePath, bytes);
    } catch {
      throw fault('save-failed');
    }
    const result = await this.parts.bring({ filePath, customTitle: title, workType: 'article', duplicateAction: 'skip', skipExactDuplicatesOnly: true, addFolderTags: false, ...about });
    if (!result.success || !result.workId) throw fault('save-failed');
    return { workId: result.workId, title, fresh: !result.skipped };
  }

  /** The page as clean text with its pictures. `html` is what an open page holds now; without it the page is fetched. */
  async saveText(address: string, html?: string, given?: string): Promise<WebSaved> {
    let page = html ? { html, finalUrl: address } : this.pages.get(address);
    if (!page) { await this.look(address); page = this.pages.get(address); }
    if (!page) throw fault('empty');
    const clipped = await this.parts.clip({ url: page.finalUrl, html: page.html, targetFormat: 'epub', downloadImages: true, importToLibrary: false, ...(given ? { customTitle: given } : {}) });
    if (!clipped.success || !clipped.filePath) {
      throw fault(this.hasReadableText(page.html) ? 'save-failed' : 'empty');
    }
    const rawClipTitle = clipped.title?.trim();
    const title = (rawClipTitle && rawClipTitle !== 'Untitled Article' ? rawClipTitle : '') || this.title(page.html, page.finalUrl) || siteOf(page.finalUrl);
    let bytes: Buffer;
    try {
      bytes = this.parts.readFile(clipped.filePath);
    } catch {
      throw fault('save-failed');
    }
    return this.keep(bytes, title, 'epub', { customAuthor: clipped.author || undefined, sourceUrl: page.finalUrl, onlineSource: siteOf(page.finalUrl) });
  }

  savePdf(address: string, pageUrl?: string, given?: string): Promise<WebSaved> {
    const page = pageUrl ?? address;
    return this.saveFile(address, 'pdf', { title: given?.trim() || siteOf(address), page, source: siteOf(page) });
  }

  /** A file of the web, kept as it was made. What only claims to be one, such as a sign-in page, is refused. */
  async saveFile(address: string, extension: 'pdf' | 'epub', about: { title: string; author?: string; page: string; source: string; kind?: 'book' }): Promise<WebSaved> {
    const response = await this.get(address, extension === 'pdf' ? 'application/pdf,application/octet-stream;q=0.9,*/*;q=0.8' : 'application/epub+zip,*/*;q=0.8', FILE_WAIT_MS);
    if (Number(response.headers.get('content-length') ?? 0) > MAX_FILE) { await response.body?.cancel().catch(() => {}); throw fault('refused'); }
    const bytes = Buffer.from(await response.arrayBuffer().catch(() => { throw fault('unreachable'); }));
    if (extension === 'pdf' ? !isPdf(bytes) : bytes.subarray(0, 2).toString('latin1') !== 'PK') throw fault('not-a-file');
    return this.keep(bytes, about.title, extension, { customAuthor: about.author || undefined, sourceUrl: about.page, onlineSource: about.source, ...(about.kind === 'book' ? { workType: undefined } : {}) });
  }

  /** A PDF that is already here as bytes, such as a printed page. */
  keepPdf(bytes: Buffer, title: string, pageUrl: string): Promise<WebSaved> {
    return this.keep(bytes, title, 'pdf', { sourceUrl: pageUrl, onlineSource: siteOf(pageUrl) });
  }
}
