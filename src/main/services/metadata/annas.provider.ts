import * as electron from 'electron';
import { sourceUrls } from '../source-urls';
import { errorMessage } from '../../../shared/errors';
import { ANNAS_PARTITION } from '../../../shared/annas-download';
/**
 * Anna's Archive Provider for Baglib
 *
 * Reverse-engineered & ported from annas-mcp-main (internal/anna/anna.go, internal/mirror/resolver.go):
 * - Multi-mirror support with health fallbacks; the mirrors come from the updatable source URL file (sources.annas)
 * - HTML card extraction: covers, formats (PDF, EPUB, MOBI), sizes, publisher, authors, year
 * - Uses Electron net.fetch / standard fetch for resilient network requests
 */

// Safe fetch resolver that uses Electron net.fetch in Electron and global fetch in Node
const getFetch = () => {
  try {
    if (typeof process !== 'undefined' && (process.versions)?.electron) {

      if (electron?.net?.fetch) return electron.net.fetch;
    }
  } catch {
    // Fallback to standard fetch
  }
  return fetch;
};

export interface AnnasSearchResult {
  id: string;
  title: string;
  author: string;
  publisher?: string;
  year?: number;
  language?: string;
  fileSize?: string;
  format: string;
  coverUrl?: string;
  detailUrl: string;
  downloadUrl?: string;
  md5?: string;
}


const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

export class AnnasProvider {
  private activeMirror: string = sourceUrls.mirrors('annas')[0]!;
  private lastMirrorCheck: number = 0;
  private readonly CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
  private cookiesInitialized: boolean = false;
  private cookieString: string = '';

  /**
   * Loads the search page in a hidden browser window, like a visitor's browser: the site's own check page runs its
   * script and redirects. The page is read once results (or the end of loading) appear; nothing is solved for the user.
   * KEY-462: the old version took the first "finished loading" event, which could be the check page itself, and gave up
   * after 14 s. It shares the download engine's session (persist:annas), so the check usually runs once.
   */
  async solveChallengeWithWindow(targetUrl: string, mirror: string): Promise<string> {
    if (typeof process === 'undefined' || !process.versions?.electron || !electron.BrowserWindow) return '';
    let win: Electron.BrowserWindow | null = null;
    try {
      win = new electron.BrowserWindow({
        show: false,
        webPreferences: { partition: ANNAS_PARTITION, backgroundThrottling: false, sandbox: true, contextIsolation: true, nodeIntegration: false },
      });
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      win.loadURL(targetUrl).catch(() => { /* the check page redirects mid-load */ });
      const started = Date.now();
      let html = '';
      while (Date.now() - started < 35_000 && !win.isDestroyed()) {
        await new Promise(resolve => setTimeout(resolve, 800));
        if (/ddos-guard/i.test(win.webContents.getTitle())) continue;
        html = String(await win.webContents.executeJavaScript('document.documentElement ? document.documentElement.outerHTML : ""', true).catch(() => ''));
        if (html.includes('/md5/')) break;
        // A real "no results" page: loaded, past the check, and given a moment for late content.
        if (!win.webContents.isLoading() && Date.now() - started > 8_000 && /Anna/.test(win.webContents.getTitle())) break;
      }
      try {
        const cookies = await win.webContents.session.cookies.get({ domain: new URL(mirror).hostname });
        if (cookies.length) {
          this.cookieString = cookies.map(c => `${c.name}=${c.value}`).join('; ');
          this.cookiesInitialized = cookies.some(c => /ddg|aa_/i.test(c.name));
        }
      } catch (e) {
        console.warn('[AnnasProvider] Cookie save error:', e);
      }
      return html;
    } catch (err) {
      console.warn('[AnnasProvider] Error loading the search page:', err);
      return '';
    } finally {
      if (win && !win.isDestroyed()) win.destroy();
    }
  }

  /**
   * Resolves the fastest reachable Anna's Archive mirror.
   */
  async getActiveMirror(): Promise<string> {
    // KEY-462 live checks point search at a local stand-in.
    if (process.env.BAGLIB_ANNAS_TEST_ORIGIN) return process.env.BAGLIB_ANNAS_TEST_ORIGIN;
    const now = Date.now();
    if (this.activeMirror && now - this.lastMirrorCheck < this.CACHE_TTL_MS) {
      return this.activeMirror;
    }

    for (const mirror of sourceUrls.mirrors('annas')) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 3500);

        const fetchFn = getFetch();
        const res = await fetchFn(mirror, {
          method: 'HEAD',
          signal: controller.signal,
          headers: { 'User-Agent': USER_AGENT },
        });
        clearTimeout(timeout);

        if (res.ok || res.status < 400 || res.status === 403) {
          this.activeMirror = mirror;
          this.lastMirrorCheck = now;
          return mirror;
        }
      } catch {
        // Fallback to next mirror
      }
    }

    this.activeMirror = sourceUrls.mirrors('annas')[0]!;
    return this.activeMirror;
  }

  /**
   * Searches Anna's Archive for books and papers.
   */
  async search(query: string, maxResults = 25): Promise<AnnasSearchResult[]> {
    if (!query || !query.trim()) return [];

    const mirror = await this.getActiveMirror();
    const encodedQuery = encodeURIComponent(query.trim());
    const searchUrl = `${mirror}/search?q=${encodedQuery}&content=book_any`;

    // 1. If session is ready and verified, attempt fast net.fetch first
    if (this.cookiesInitialized && this.cookieString) {
      try {
        const fetchFn = getFetch();
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 6000);

        const res = await fetchFn(searchUrl, {
          method: 'GET',
          signal: controller.signal,
          headers: {
            'User-Agent': USER_AGENT,
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
            Cookie: this.cookieString,
          },
        });
        clearTimeout(timeout);

        if (res.ok) {
          const html = await res.text();
          const items = this.parseHtml(html, mirror, maxResults);
          if (items.length > 0) return items;
        } else {
          console.warn(`[AnnasProvider] Fast fetch returned ${res.status}, falling back to background window`);
        }
      } catch (err: unknown) {
        console.warn('[AnnasProvider] Fast fetch error, falling back to window:', errorMessage(err) || err);
      }
    }

    // 2. Solve challenge and extract search page directly via background BrowserWindow
    this.cookiesInitialized = false;
    const windowHtml = await this.solveChallengeWithWindow(searchUrl, mirror);
    if (windowHtml && windowHtml.includes('/md5/')) {
      return this.parseHtml(windowHtml, mirror, maxResults);
    }

    // 3. Fallback net.fetch if cookies were captured
    if (this.cookieString) {
      try {
        const fetchFn = getFetch();
        const res = await fetchFn(searchUrl, {
          method: 'GET',
          headers: {
            'User-Agent': USER_AGENT,
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
            Cookie: this.cookieString,
          },
        });
        if (res.ok) {
          const html = await res.text();
          return this.parseHtml(html, mirror, maxResults);
        }
      } catch {}
    }

    return [];
  }

  /**
   * Parses Anna's Archive search results. Each result card links to its md5 page twice (cover, then title), so the
   * card is everything from its first md5 link to the next card's first link (KEY-462: the old split gave the cover's
   * markup as the title on the live site).
   */
  parseHtml(html: string, baseUrl: string, maxResults = 25): AnnasSearchResult[] {
    const decode = (text: string) => text
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    const textOf = (fragment: string) => decode(fragment.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    const clean = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/gi, '');

    const starts: Array<{ md5: string; index: number }> = [];
    const seen = new Set<string>();
    for (const match of clean.matchAll(/<a\b[^>]*href="\/md5\/([a-fA-F0-9]{32})"/gi)) {
      const md5 = match[1]!.toLowerCase();
      if (seen.has(md5)) continue;
      seen.add(md5);
      starts.push({ md5, index: match.index ?? 0 });
    }

    const results: AnnasSearchResult[] = [];
    for (let n = 0; n < starts.length && results.length < maxResults; n++) {
      const { md5, index } = starts[n]!;
      const card = clean.slice(index, starts[n + 1]?.index ?? clean.length);

      // Title: a heading, else the text of an md5 link (the cover link has none), else the cover's fallback text.
      const md5Links = [...card.matchAll(new RegExp(String.raw`<a\b[^>]*href="/md5/${md5}"[^>]*>([\s\S]*?)</a>`, 'gi'))].map(m => textOf(m[1] ?? ''));
      const contents = [...card.matchAll(/data-content="([^"]*)"/gi)].map(m => decode(m[1] ?? '').trim()).filter(Boolean);
      const heading = textOf(card.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i)?.[1] ?? '');
      const title = heading || md5Links.find(text => text.length > 1 && !/^(view|download)$/i.test(text)) || contents[0] || '';
      if (title.length < 2) continue;

      const author = textOf(card.match(/<a\b[^>]*>\s*<span[^>]*icon-\[mdi--user-edit\][^>]*><\/span>([\s\S]*?)<\/a>/i)?.[1] ?? '')
        || textOf(card.match(/<span[^>]*class="[^"]*italic[^"]*"[^>]*>([\s\S]*?)<\/span>/i)?.[1] ?? '')
        || contents[1]
        || 'Unknown Author';
      const publisherLine = textOf(card.match(/<a\b[^>]*>\s*<span[^>]*icon-\[mdi--company\][^>]*><\/span>([\s\S]*?)<\/a>/i)?.[1] ?? '');

      // The metadata line: "English [en] · PDF · 18.6MB · 2020 · 📗 Book (unknown) · …"
      const text = textOf(card);
      const meta = text.split('·').map(part => part.trim());
      const format = meta.map(part => part.match(/^(PDF|EPUB|MOBI|AZW3|DJVU|CBR|CBZ|TXT|FB2|DOCX?)$/i)?.[1]).find(Boolean)?.toUpperCase()
        ?? text.match(/\b(PDF|EPUB|MOBI|AZW3|DJVU|CBR|CBZ|TXT)\b/i)?.[1]?.toUpperCase() ?? 'PDF';
      const fileSize = text.match(/(\d+(?:\.\d+)?\s*(?:KB|MB|GB))/i)?.[1]?.toUpperCase();
      const yearPart = meta.find(part => /^(1[5-9]\d\d|20\d\d)$/.test(part)) ?? publisherLine.match(/\b(1[5-9]\d\d|20\d\d)\b/)?.[1] ?? text.match(/\b(19\d\d|20\d\d)\b/)?.[1];
      // Language comes only from the metadata line ("English [en]" or "Arabic [ar], English [en]"), not from the description.
      const languagePart = meta.find(part => /\[[a-z]{2,3}\]/.test(part) && part.length < 80) ?? '';
      const languageCode = languagePart.match(/\[([a-z]{2,3})\]/)?.[1];
      const language = languageCode === 'ar' ? 'Arabic' : languageCode && languageCode !== 'en' ? languagePart.replace(/\s*\[[a-z]+\].*$/, '') || 'English' : 'English';
      const publisher = publisherLine.replace(/,\s*(1[5-9]\d\d|20\d\d)\s*$/, '').trim() || undefined;

      const src = card.match(/<img[^>]+src="([^"]+)"/i)?.[1];
      const coverUrl = src ? (src.startsWith('http') ? src : `${baseUrl}${src}`) : undefined;
      const detailUrl = `${baseUrl}/md5/${md5}`;
      results.push({
        id: `annas-${md5}`,
        title,
        author,
        ...(publisher ? { publisher } : {}),
        year: yearPart ? parseInt(yearPart, 10) : undefined,
        language,
        fileSize,
        format,
        coverUrl,
        detailUrl,
        downloadUrl: detailUrl,
        md5,
      });
    }
    return results;
  }
}

export const annasProvider = new AnnasProvider();
