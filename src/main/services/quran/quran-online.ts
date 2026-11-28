import { QURAN_ONLINE_KINDS, isQuranOnlineEdition, type QuranOnlineEdition, type QuranOnlineError, type QuranOnlineHit, type QuranOnlineKind, type QuranOnlineText } from '../../../shared/quran-online';

export const QURAN_AI_URL = 'https://mcp.quran.ai';
const PROTOCOL = '2025-06-18';
const TIMEOUT_MS = 20_000;
const MAX_BYTES = 3 * 1024 * 1024;
const MAX_CACHED = 100;
/** The only tools BagLib calls; each one reads. */
type Tool = 'list_editions' | 'fetch_tafsir' | 'fetch_translation' | 'search_quran' | 'fetch_grounding_rules';
type Fetcher = (url: string, init: RequestInit) => Promise<Response>;
type Json = Record<string, unknown>;

export class QuranOnlineFailure extends Error {
  constructor(readonly code: QuranOnlineError) { super(code); }
}
const fail = (code: QuranOnlineError): never => { throw new QuranOnlineFailure(code); };
const object = (value: unknown): Json => value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {};
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const string = (value: unknown): string => typeof value === 'string' ? value : '';
const integer = (value: unknown, max: number): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= max;
/** Citations only ever point at quran.com. */
const citation = (value: unknown): string | null => {
  try { const url = new URL(string(value)); return url.protocol === 'https:' && url.hostname === 'quran.com' ? url.href : null; } catch { return null; }
};

async function boundedText(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BYTES) { await reader.cancel(); fail('failed'); }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** The JSON-RPC answer, sent either as JSON or as the last message of an event stream. */
export function parseRpc(text: string, id: number): Json | null {
  const data = text.split(/\r?\n/u).filter(line => line.startsWith('data:')).map(line => line.slice(5).trim());
  for (const entry of data.length ? data.reverse() : [text]) {
    try { const value = object(JSON.parse(entry)); if (value.id === id) return value; } catch { /* not a message */ }
  }
  return null;
}

/** A small read-only client for quran.ai's public MCP server. Results are kept in memory only. */
export class QuranOnlineService {
  private session: string | null = null;
  private nonce: string | null = null;
  private opening: Promise<void> | null = null;
  private nextId = 1;
  private readonly cache = new Map<string, Json>();
  private readonly pending = new Map<string, Promise<Json>>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly fetcher: Fetcher, private readonly enabled: () => boolean, private readonly busyDelay = 2500) {}

  forget(): void {
    this.session = null;
    this.nonce = null;
    this.cache.clear();
  }

  private async post(body: Json, session: string | null): Promise<{ response: Response; text: string }> {
    if (!this.enabled()) fail('online-off');
    let response: Response;
    try {
      response = await this.fetcher(QURAN_AI_URL, {
        method: 'POST', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(TIMEOUT_MS), body: JSON.stringify(body),
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(session ? { 'mcp-session-id': session, 'mcp-protocol-version': PROTOCOL } : {}) },
      });
      return { response, text: await boundedText(response) };
    } catch (error) {
      if (error instanceof QuranOnlineFailure) throw error;
      return fail('offline');
    }
  }

  private async open(): Promise<void> {
    if (this.session) return;
    this.opening ??= (async () => {
      const id = this.nextId++;
      const { response, text } = await this.post({ jsonrpc: '2.0', id, method: 'initialize', params: { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'desktop-reader', version: '1' } } }, null);
      const session = response.headers.get('mcp-session-id');
      if (!response.ok || !parseRpc(text, id)?.result || !session) return fail(response.status === 429 ? 'busy' : 'failed');
      await this.post({ jsonrpc: '2.0', method: 'notifications/initialized' }, session);
      this.session = session;
      // The server sends its grounding rules with every answer until this acknowledgment is given. BagLib shows the
      // returned text word for word with its edition and reference, which is what the rules ask for.
      const rules = await this.request('fetch_grounding_rules', {}).catch(() => null);
      this.nonce = /GROUNDING_NONCE:\s*([\w-]{4,80})/u.exec(JSON.stringify(rules?.content ?? ''))?.[1] ?? null;
    })();
    try { await this.opening; } finally { this.opening = null; }
  }

  private async request(tool: Tool, args: Json): Promise<Json> {
    const id = this.nextId++;
    const { response, text } = await this.post({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: tool, arguments: args } }, this.session);
    if (response.status === 404 || response.status === 400) { this.session = null; return fail('failed'); }
    if (response.status === 429) return fail('busy');
    const result = object(parseRpc(text, id)?.result);
    if (!response.ok || !Object.keys(result).length) return fail('failed');
    if (result.isError) return fail(/rate_limited|server_busy/u.test(JSON.stringify(result.content)) ? 'busy' : /not_found/u.test(JSON.stringify(result.content)) ? 'not-found' : 'failed');
    return result;
  }

  private async call(tool: Tool, args: Json): Promise<Json> {
    if (!this.enabled()) fail('online-off');
    const key = JSON.stringify([tool, args]);
    const cached = this.cache.get(key);
    if (cached) return cached;
    const pending = this.pending.get(key);
    if (pending) return pending;
    const run = async () => {
      await this.open();
      return object((await this.request(tool, tool !== 'list_editions' && this.nonce ? { ...args, grounding_nonce: this.nonce } : args)).structuredContent);
    };
    const attempt = async (): Promise<Json> => {
      try { return await run(); } catch (error) {
        const code = error instanceof QuranOnlineFailure ? error.code : null;
        // Once more: after an expired session at once, after a busy answer a little later.
        if (code === 'busy') await new Promise(resolve => setTimeout(resolve, this.busyDelay));
        else if (code !== 'failed' || this.session) throw error;
        return run();
      }
    };
    // The service limits bursts, so requests go one at a time.
    const task = this.queue.then(attempt).then(value => {
      if (this.cache.size >= MAX_CACHED) this.cache.delete(this.cache.keys().next().value!);
      this.cache.set(key, value);
      return value;
    });
    this.pending.set(key, task);
    this.queue = task.catch(() => {});
    try { return await task; } finally { this.pending.delete(key); }
  }

  async editions(kind: QuranOnlineKind): Promise<QuranOnlineEdition[]> {
    if (!QURAN_ONLINE_KINDS.includes(kind)) fail('invalid-request');
    const value = await this.call('list_editions', { edition_type: [kind] });
    return list(value.editions).map(object).filter(item => item.edition_type === kind && isQuranOnlineEdition(item.edition_id))
      .map(item => ({ id: item.edition_id as string, name: string(item.name).slice(0, 300) || (item.edition_id as string), author: string(item.author).slice(0, 300), language: string(item.lang).slice(0, 8) }))
      .sort((a, b) => a.language.localeCompare(b.language) || a.name.localeCompare(b.name, a.language));
  }

  async text(query: { kind: QuranOnlineKind; edition: string; surah: number; from: number; to?: number }): Promise<QuranOnlineText> {
    const to = query?.to ?? query?.from;
    if (!query || !QURAN_ONLINE_KINDS.includes(query.kind) || !isQuranOnlineEdition(query.edition) || !integer(query.surah, 114) || !integer(query.from, 300) || !integer(to, 300) || to < query.from || to - query.from >= 50) return fail('invalid-request');
    const range = to === query.from ? `${query.surah}:${query.from}` : `${query.surah}:${query.from}-${to}`;
    const value = await this.call(query.kind === 'tafsir' ? 'fetch_tafsir' : 'fetch_translation', { ayahs: range, editions: query.edition });
    // Never show another edition than the one asked for.
    const items = list(object(value.results)[query.edition]).map(object).map(item => ({
      range: string(item.passage_ayah_range) || string(item.range) || string(item.ayah) || range,
      text: string(item.text).trim(),
      url: citation(item.citation_url),
    })).filter(item => item.text);
    if (!items.length) return fail('not-found');
    return { edition: query.edition, items };
  }

  async search(query: { text: string; language: 'ar' | 'en' }): Promise<QuranOnlineHit[]> {
    const text = typeof query?.text === 'string' ? query.text.trim() : '';
    if (text.length < 2 || text.length > 200 || (query.language !== 'ar' && query.language !== 'en')) return fail('invalid-request');
    const value = await this.call('search_quran', { query: text, ...(query.language === 'en' ? { translations: 'en' } : {}) });
    return list(value.results).map(object).filter(item => integer(item.surah, 114) && integer(item.ayah, 300) && string(item.text)).slice(0, 30).map(item => {
      const translation = object(list(item.translations)[0]);
      const edition = object(translation.edition);
      return {
        surah: item.surah as number, ayah: item.ayah as number, text: string(item.text),
        ...(string(translation.text) ? { translation: { text: string(translation.text), edition: string(edition.author) || string(edition.name), language: string(edition.lang) || 'en' } } : {}),
      };
    });
  }
}
