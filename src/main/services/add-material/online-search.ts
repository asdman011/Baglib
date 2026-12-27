import type { Database } from 'better-sqlite3';
import type { WebSaved } from '../../../shared/add-material';
import type { OnlineHit, OnlinePlaceId } from '../../../shared/online-search';
import { shamelaPage, shamelaTitle, type ShamelaBook, type ShamelaDownloadResult } from '../../../shared/shamela-books';
import { normalizeSearchString } from '../../../shared/utils/text-normalizer';
import type { WebMaterial } from './web-material';

type Hit = Omit<OnlineHit, 'known'>;
type Ask = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<Response>;
const WAIT_MS = 15_000, EACH = 6, KEPT = 300;
const ARABIC = /[\u0600-\u06ff]/u;
/** Tafsirs that are asked, the shortest and the best known first. */
const TAFSIRS = ['saadi', 'katheer', 'tabary'] as const;

const plain = (html: string) => html.replace(/<[^>]+>/gu, '').replace(/&quot;/gu, '"').replace(/&#0?39;/gu, "'").replace(/&lt;/gu, '<').replace(/&gt;/gu, '>').replace(/&amp;/gu, '&').replace(/\s+/gu, ' ').trim();
const safe = (text: string) => text.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;');
const short = (text: string, most = 160) => { const line = plain(text).replace(/^…\s*/u, ''); return line.length > most ? `${line.slice(0, most).replace(/\s\S*$/u, '')}…` : line; };
const one = (value: unknown): string => typeof value === 'string' ? value : Array.isArray(value) ? value.filter(item => typeof item === 'string').join('، ') : '';
const paragraphs = (text: string) => text.split(/\n+/u).filter(line => line.trim()).map(line => `<p>${safe(line)}</p>`).join('');
/** What only a search language would read as something else. */
const words = (text: string) => text.replace(/[^\p{L}\p{M}\p{N}\s]+/gu, ' ').replace(/\s+/gu, ' ').trim();

export interface OnlineSearchParts {
  ask: Ask;
  db: () => Database;
  web: () => WebMaterial;
  shamela: { books: () => ShamelaBook[]; download: (id: number, folder: string) => Promise<ShamelaDownloadResult> };
  /** Brings a file that is already in BagLib's own folder. */
  bring: (filePath: string, about: { title: string; author?: string; page: string; source: string }) => Promise<WebSaved>;
  folder: () => string;
  surah: (number: number) => string;
}

export class OnlineSearch {
  /** What was found last, so that "Add" brings exactly what was shown and nothing the window makes up. */
  private found = new Map<string, Hit & { file?: string; surah?: number; ayah?: number; tafsir?: string }>();
  constructor(private parts: OnlineSearchParts) {}

  private async json<T>(url: string, init: Parameters<Ask>[1] = {}): Promise<T> {
    const response = await this.parts.ask(url, { ...init, headers: { Accept: 'application/json', ...init.headers }, signal: AbortSignal.timeout(WAIT_MS) }).catch(() => null);
    if (!response?.ok) throw new Error('place-silent');
    try { return await response.json() as T; } catch { throw new Error('place-silent'); }
  }

  /** One question to a public service that speaks the Model Context Protocol. Its answer is text of books: shown, never obeyed. */
  private async tool(url: string, name: string, args: Record<string, unknown>): Promise<string[]> {
    const response = await this.parts.ask(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }), signal: AbortSignal.timeout(WAIT_MS),
    }).catch(() => null);
    if (!response?.ok) throw new Error('place-silent');
    const text = await response.text(), streamed = [...text.matchAll(/^data: ?(.*)$/gmu)].map(match => match[1]).join('');
    let answer: { result?: { content?: { type?: string; text?: string }[]; isError?: boolean } };
    try { answer = JSON.parse(streamed || text) as typeof answer; } catch { throw new Error('place-silent'); }
    if (!answer.result || answer.result.isError) throw new Error('place-silent');
    return (answer.result.content ?? []).flatMap(part => typeof part.text === 'string' ? [part.text] : []);
  }

  private known(page: string): string | null {
    return (this.parts.db().prepare("SELECT id FROM work WHERE deleted_at IS NULL AND json_extract(metadata_json,'$.sourceUrl')=? LIMIT 1").get(page) as { id: string } | undefined)?.id ?? null;
  }

  async ask(place: OnlinePlaceId, text: string): Promise<OnlineHit[]> {
    const asked = text.trim().slice(0, 200);
    if (!asked) return [];
    const hits = await this.places[place](asked);
    for (const hit of hits) { this.found.delete(hit.id); this.found.set(hit.id, hit); }
    for (const id of this.found.keys()) { if (this.found.size <= KEPT) break; this.found.delete(id); }
    return hits.map(({ id, title, author, excerpt, picture, page, act }) => ({ id, place, title, author, excerpt, picture, page, act, known: this.known(page) }));
  }

  private places: Record<OnlinePlaceId, (asked: string) => Promise<(Hit & { file?: string; surah?: number; ayah?: number; tafsir?: string })[]>> = {
    shamela: async asked => {
      const books = this.parts.shamela.books(), wanted = normalizeSearchString(asked).split(' ').filter(Boolean);
      const shape = (book: ShamelaBook, excerpt?: string): Hit => ({ id: `shamela:${book.id}`, place: 'shamela', title: shamelaTitle(book), author: book.author, excerpt, page: shamelaPage(book.id), act: book.pages ? 'add' : 'open' });
      const named = books.flatMap(book => {
        const title = normalizeSearchString(shamelaTitle(book)), all = `${title} ${normalizeSearchString(book.author)}`;
        return wanted.every(word => all.includes(word)) ? [{ book, rank: title === wanted.join(' ') ? 0 : wanted.every(word => title.includes(word)) ? 1 : 2, long: title.length }] : [];
      }).sort((a, b) => a.rank - b.rank || a.long - b.long).slice(0, EACH / 2).map(({ book }) => shape(book));
      if (!ARABIC.test(asked)) return named;
      type Found = { layers?: { results?: { book_id?: number; preview?: string }[] }[]; evidence?: { sources?: { book_id?: number; text?: string }[] } };
      let inside: Hit[] = [];
      try {
        const [answer] = await this.tool('https://mcp.shamela.ws', 'shamela_find', { keywords: [asked] });
        const said = JSON.parse(answer ?? '{}') as Found, byId = new Map(books.map(book => [book.id, book]));
        const opened = new Map((said.evidence?.sources ?? []).map(source => [source.book_id, source.text]));
        inside = (said.layers ?? []).flatMap(layer => layer.results ?? []).flatMap(result => {
          const book = byId.get(result.book_id ?? 0), around = result.preview ?? opened.get(result.book_id);
          return book ? [shape(book, around ? short(around) : undefined)] : [];
        });
      } catch (error) { if (!named.length) throw error; }
      return [...new Map([...named, ...inside].map(hit => [hit.id, hit])).values()].slice(0, EACH);
    },

    wikisource: async asked => {
      const host = ARABIC.test(asked) ? 'ar' : 'en';
      const said = await this.json<{ query?: { search?: { title: string; snippet?: string }[] } }>(`https://${host}.wikisource.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(asked)}&srnamespace=0&srlimit=${EACH - 2}&format=json&origin=*`);
      return (said.query?.search ?? []).map(({ title, snippet }): Hit => {
        const parts = title.split('/'), name = parts.length > 1 ? `${parts[0]}${host === 'ar' ? '،' : ','} ${parts.at(-1)}` : title;
        return { id: `wikisource:${host}:${title}`, place: 'wikisource', title: name, author: '', excerpt: short(snippet ?? ''), page: `https://${host}.wikisource.org/wiki/${encodeURIComponent(title.replace(/ /gu, '_'))}`, act: 'add' };
      });
    },

    archive: asked => this.archive(asked, false),
    'archive-audio': asked => this.archive(asked, true),

    gutenberg: async asked => {
      // It has no Arabic books.
      if (ARABIC.test(asked)) return [];
      const said = await this.json<{ results?: { id: number; title: string; authors?: { name?: string }[]; formats?: Record<string, string> }[] }>(`https://gutendex.com/books/?search=${encodeURIComponent(asked)}`);
      return (said.results ?? []).slice(0, EACH - 2).flatMap(book => {
        const file = book.formats?.['application/epub+zip'];
        return file ? [{ id: `gutenberg:${book.id}`, place: 'gutenberg' as const, title: book.title, author: (book.authors ?? []).map(author => (author.name ?? '').split(', ').reverse().join(' ')).filter(Boolean).join(', '), picture: book.formats?.['image/jpeg'], page: `https://www.gutenberg.org/ebooks/${book.id}`, act: 'add' as const, file }] : [];
      });
    },

    hadeethenc: async asked => {
      if (asked.length < 3) return [];
      const language = ARABIC.test(asked) ? 'ar' : 'en';
      const [answer] = await this.tool('https://hadeethenc.com/mcp/', 'search_hadeeths', { language, phrase: asked.slice(0, 60) });
      let list: unknown;
      try { list = JSON.parse(answer ?? '[]'); } catch { return []; }
      return (Array.isArray(list) ? list as { id?: string; title?: string; hadith_text?: string }[] : []).slice(0, EACH - 2).flatMap(hadith => hadith.id && hadith.title
        ? [{ id: `hadeethenc:${language}:${hadith.id}`, place: 'hadeethenc' as const, title: hadith.title, author: '', page: `https://hadeethenc.com/${language}/browse/hadith/${hadith.id}`, act: 'save' as const }] : []);
    },

    tafsir: async asked => {
      if (!ARABIC.test(asked)) return [];
      const answers = await Promise.allSettled(TAFSIRS.map(async tafsir => (await this.tool('https://mcp.tafsir.net/mcp', 'search_in_tafsir', { query: asked, source: tafsir, limit: 2 })).flatMap(text => {
        let found: { surah?: number; ayah?: number; tafsir_excerpt_clean?: string; source_attribution?: string };
        try { found = JSON.parse(text) as typeof found; } catch { return []; }
        const { surah, ayah } = found;
        return surah && ayah ? [{ id: `tafsir:${tafsir}:${surah}:${ayah}`, place: 'tafsir' as const, title: `سورة ${this.parts.surah(surah)}، الآية ${ayah.toLocaleString('ar-EG', { useGrouping: false })}`, author: found.source_attribution ?? '', excerpt: short(found.tafsir_excerpt_clean ?? ''), page: `https://read.tafsir.one/${tafsir}#${surah}_${ayah}`, act: 'save' as const, surah, ayah, tafsir }] : [];
      })));
      if (answers.every(answer => answer.status === 'rejected')) throw new Error('place-silent');
      return answers.flatMap(answer => answer.status === 'fulfilled' ? answer.value : []);
    },

    journals: async asked => {
      type Article = { id: string; bibjson?: { title?: string; author?: { name?: string }[]; journal?: { title?: string }; link?: { url?: string; content_type?: string }[] } };
      const said = await this.json<{ results?: Article[] }>(`https://doaj.org/api/search/articles/${encodeURIComponent(words(asked))}?pageSize=${EACH - 2}`);
      return (said.results ?? []).flatMap(({ id, bibjson }) => {
        const link = bibjson?.link?.find(item => /^https?:/u.test(item.url ?? ''));
        return bibjson?.title && link?.url ? [{ id: `journals:${id}`, place: 'journals' as const, title: plain(bibjson.title), author: (bibjson.author ?? []).map(author => author.name).filter(Boolean).slice(0, 3).join('، '), excerpt: bibjson.journal?.title, page: link.url, act: 'add' as const, ...(/pdf/iu.test(link.content_type ?? '') || /\.pdf$/iu.test(link.url) ? { file: link.url } : {}) }] : [];
      });
    },
  };

  private async archive(asked: string, audio: boolean) {
    const place = audio ? 'archive-audio' as const : 'archive' as const, phrase = words(asked);
    if (!phrase) return [];
    // Items that are only lent out hold no file for everyone, so they are left out.
    const query = `(title:(${phrase}) OR creator:(${phrase})) AND mediatype:${audio ? 'audio' : 'texts AND format:"Text PDF"'} AND NOT access-restricted-item:true`;
    const said = await this.json<{ response?: { docs?: { identifier?: string; title?: unknown; creator?: unknown }[] } }>(`https://archive.org/advancedsearch.php?q=${encodeURIComponent(query)}&fl[]=identifier&fl[]=title&fl[]=creator&sort[]=${encodeURIComponent('downloads desc')}&rows=${EACH - 2}&output=json`);
    return (said.response?.docs ?? []).flatMap((doc): Hit[] => doc.identifier && one(doc.title)
      ? [{ id: `${place}:${doc.identifier}`, place, title: one(doc.title), author: one(doc.creator), picture: `https://archive.org/services/img/${doc.identifier}`, page: `https://archive.org/details/${doc.identifier}`, act: audio ? 'open' : 'add' }] : []);
  }

  /** Brings one of the things that were found. */
  async add(id: string): Promise<WebSaved> {
    const hit = this.found.get(id);
    if (!hit) throw new Error('invalid-request');
    const here = this.known(hit.page), web = this.parts.web();
    if (here) return { workId: here, title: hit.title, fresh: false };
    switch (hit.place) {
      case 'shamela': {
        const made = await this.parts.shamela.download(Number(id.split(':')[1]), this.parts.folder());
        if (!made.success || !made.filePath) throw new Error(made.error === 'offline' ? 'web-unreachable' : 'web-refused');
        return this.parts.bring(made.filePath, { title: hit.title, author: hit.author, page: hit.page, source: 'Shamela' });
      }
      case 'wikisource': return web.saveText(hit.page, undefined, hit.title);
      case 'gutenberg': return web.saveFile(hit.file!, 'epub', { title: hit.title, author: hit.author, page: hit.page, source: 'Project Gutenberg', kind: 'book' });
      case 'archive': return web.saveFile(await this.archiveFile(id.slice('archive:'.length)), 'pdf', { title: hit.title, author: hit.author, page: hit.page, source: 'Internet Archive', kind: 'book' });
      case 'journals': {
        const file = hit.file ?? (await web.look(hit.page)).pdfUrl;
        return file ? web.saveFile(file, 'pdf', { title: hit.title, author: hit.author, page: hit.page, source: hit.excerpt ?? 'DOAJ' }) : web.saveText(hit.page, undefined, hit.title);
      }
      case 'hadeethenc': return this.hadith(hit);
      case 'tafsir': return this.tafsir(hit as Hit & { surah: number; ayah: number; tafsir: string });
      default: throw new Error('invalid-request');
    }
  }

  /** The PDF that holds the text: the whole book, not one of its extras. */
  private async archiveFile(item: string): Promise<string> {
    const said = await this.json<{ files?: { name?: string; format?: string; size?: string; private?: string }[] }>(`https://archive.org/metadata/${encodeURIComponent(item)}`);
    const files = (said.files ?? []).filter(file => file.name && /\.pdf$/iu.test(file.name) && file.private !== 'true');
    const best = files.find(file => /text pdf/iu.test(file.format ?? '')) ?? files[0];
    if (!best) throw new Error('web-not-a-file');
    return `https://archive.org/download/${encodeURIComponent(item)}/${best.name!.split('/').map(encodeURIComponent).join('/')}`;
  }

  private article(hit: Hit, language: string, inner: string): Promise<WebSaved> {
    const rtl = language === 'ar';
    return this.parts.web().saveText(hit.page, `<!DOCTYPE html><html lang="${language}" dir="${rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><title>${safe(hit.title)}</title></head><body><article>${inner}</article></body></html>`, hit.title);
  }

  private async hadith(hit: Hit): Promise<WebSaved> {
    const [, language, number] = hit.id.split(':'), ar = language === 'ar';
    type Hadith = { hadeeth?: string; attribution?: string; grade?: string; explanation?: string; hints?: string[]; words_meanings?: { word?: string; meaning?: string }[]; reference?: string };
    const said = await this.json<Hadith>(`https://hadeethenc.com/api/v1/hadeeths/one/?language=${language}&id=${encodeURIComponent(number)}`);
    if (!said.hadeeth) throw new Error('web-empty');
    const section = (title: string, inner: string) => inner ? `<h2>${title}</h2>${inner}` : '';
    // The text, its grade and its explanation are kept as they are, with where they come from, as the encyclopedia asks.
    return this.article(hit, language, `<blockquote>${paragraphs(said.hadeeth)}</blockquote><p>${[said.grade, said.attribution].filter(Boolean).map(text => safe(text!)).join(ar ? '، ' : ', ')}</p>`
      + section(ar ? 'الشرح' : 'Explanation', paragraphs(said.explanation ?? ''))
      + section(ar ? 'معاني الكلمات' : 'Meanings of the words', (said.words_meanings ?? []).map(item => `<p><b>${safe(item.word ?? '')}</b>: ${safe(item.meaning ?? '')}</p>`).join(''))
      + section(ar ? 'من فوائد الحديث' : 'Benefits', said.hints?.length ? `<ul>${said.hints.map(hint => `<li>${safe(hint)}</li>`).join('')}</ul>` : '')
      + `<p>${ar ? 'المصدر: موسوعة الأحاديث النبوية' : 'Source: Encyclopedia of Translated Prophetic Hadiths'}، <a href="${hit.page}">HadeethEnc.com</a></p>`);
  }

  private async tafsir(hit: Hit & { surah: number; ayah: number; tafsir: string }): Promise<WebSaved> {
    let text = '';
    for (let part = 1, more = true; more && part <= 40; part++) {
      const [answer] = await this.tool('https://mcp.tafsir.net/mcp', 'fetch_tafsir', { surah: hit.surah, ayah: hit.ayah, sources: [hit.tafsir], part });
      let said: { text?: string; has_more?: boolean } | undefined;
      try { said = (JSON.parse(answer ?? '{}') as { tafsirs?: { text?: string; has_more?: boolean }[] }).tafsirs?.[0]; } catch { /* an answer that cannot be read */ }
      if (!said?.text) { if (part === 1) throw new Error('web-empty'); throw new Error('web-unreachable'); }
      text += (text ? '\n' : '') + said.text;
      more = said.has_more === true;
    }
    return this.article(hit, 'ar', `${paragraphs(text)}<p>${safe(hit.author)}</p><p>المصدر: مركز تفسير للدراسات القرآنية (CC BY 4.0)، <a href="https://tafsir.net">tafsir.net</a></p>`);
  }
}
