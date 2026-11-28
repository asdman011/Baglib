import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QURAN_AI_URL, QuranOnlineService, parseRpc } from '../../src/main/services/quran/quran-online';
import { validateAssistantRequest } from '../../src/shared/study-assistant';

type Call = { url: string; method: string; tool?: string; args?: Record<string, unknown>; session: string | null; init: RequestInit };
function server(answer: (tool: string, args: Record<string, unknown>, calls: Call[]) => unknown, options: { status?: (call: Call, calls: Call[]) => number | undefined } = {}) {
  const calls: Call[] = [];
  const fetcher = async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { id?: number; method: string; params?: { name?: string; arguments?: Record<string, unknown> } };
    const call: Call = { url, method: body.method, tool: body.params?.name, args: body.params?.arguments, session: new Headers(init.headers).get('mcp-session-id'), init };
    calls.push(call);
    const status = options.status?.(call, calls);
    if (status) return new Response('{}', { status });
    if (body.method === 'initialize') return new Response(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { serverInfo: {} } })}\n\n`, { headers: { 'mcp-session-id': `s${calls.length}` } });
    if (body.method !== 'tools/call') return new Response(null, { status: 202 });
    if (call.tool === 'fetch_grounding_rules') return new Response(`data: ${JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: 'GROUNDING_NONCE: gnd-abc123' }] } })}\n`);
    const value = answer(call.tool!, call.args!, calls);
    return new Response(`event: message\r\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: body.id, result: value })}\r\n\r\n`);
  };
  return { calls, fetcher };
}
const tafsir = (edition: string, text: string) => ({ isError: false, structuredContent: { results: { [edition]: [{ range: '112:1', text, citation_url: 'https://quran.com/112:1/tafsirs/16', passage_ayah_range: null }] } } });

test('KEY-489: nothing is sent while online lookups are off', async () => {
  const { calls, fetcher } = server(() => ({}));
  const service = new QuranOnlineService(fetcher, () => false);
  await assert.rejects(service.text({ kind: 'tafsir', edition: 'ar-muyassar', surah: 112, from: 1 }), /online-off/);
  await assert.rejects(service.editions('tafsir'), /online-off/);
  assert.equal(calls.length, 0);
});

test('KEY-489: a tafsir is returned word for word, from the edition asked for, with a quran.com citation, and cached in memory', async () => {
  const text = 'قل -أيها الرسول-: هو الله المتفرد <b>بالألوهية</b>\n\nسطر';
  const { calls, fetcher } = server(() => tafsir('ar-muyassar', text));
  let on = true;
  const service = new QuranOnlineService(fetcher, () => on);
  const query = { kind: 'tafsir' as const, edition: 'ar-muyassar', surah: 112, from: 1 };
  assert.deepEqual(await service.text(query), { edition: 'ar-muyassar', items: [{ range: '112:1', text, url: 'https://quran.com/112:1/tafsirs/16' }] });
  const sent = calls.filter(call => call.tool === 'fetch_tafsir');
  assert.deepEqual(sent.map(call => call.args), [{ ayahs: '112:1', editions: 'ar-muyassar', grounding_nonce: 'gnd-abc123' }]);
  assert.ok(calls.every(call => call.url === QURAN_AI_URL && call.init.redirect === 'error' && call.init.credentials === 'omit'));
  await service.text(query);
  assert.equal(calls.filter(call => call.tool === 'fetch_tafsir').length, 1, 'cached');
  on = false;
  await assert.rejects(service.text(query), /online-off/, 'the cache is not shown once switched off');
  service.forget();
  on = true;
  await service.text(query);
  assert.equal(calls.filter(call => call.tool === 'fetch_tafsir').length, 2, 'forgotten');
});

test('KEY-489: another edition is never substituted and foreign links are dropped', async () => {
  const other = server(() => tafsir('ar-tabari', 'x'));
  await assert.rejects(new QuranOnlineService(other.fetcher, () => true).text({ kind: 'tafsir', edition: 'ar-muyassar', surah: 112, from: 1 }), /not-found/);
  const foreign = server(() => ({ structuredContent: { results: { 'en-x': [{ ayah: '1:1', text: 'a', citation_url: 'https://evil.example/1:1' }] } } }));
  assert.equal((await new QuranOnlineService(foreign.fetcher, () => true).text({ kind: 'translation', edition: 'en-x', surah: 1, from: 1 })).items[0].url, null);
});

test('KEY-489: bad requests never reach the service', async () => {
  const { calls, fetcher } = server(() => ({}));
  const service = new QuranOnlineService(fetcher, () => true);
  for (const query of [{ kind: 'tafsir', edition: 'ar muyassar', surah: 1, from: 1 }, { kind: 'audio', edition: 'ar-x', surah: 1, from: 1 }, { kind: 'tafsir', edition: 'ar-x', surah: 115, from: 1 }, { kind: 'tafsir', edition: 'ar-x', surah: 2, from: 1, to: 60 }, { kind: 'tafsir', edition: 'ar-x', surah: 2, from: 5, to: 4 }]) {
    await assert.rejects(service.text(query as never), /invalid-request/);
  }
  await assert.rejects(service.search({ text: 'a', language: 'ar' }), /invalid-request/);
  await assert.rejects(service.editions('quran' as never), /invalid-request/);
  assert.equal(calls.length, 0);
});

test('KEY-489: an expired session is opened again once; busy and offline are told apart', async () => {
  let expired = false;
  const session = server(() => tafsir('ar-x', 'نص'), { status: call => { if (call.tool === 'fetch_tafsir' && !expired) { expired = true; return 404; } } });
  assert.equal((await new QuranOnlineService(session.fetcher, () => true).text({ kind: 'tafsir', edition: 'ar-x', surah: 1, from: 1 })).items[0].text, 'نص');
  assert.equal(session.calls.filter(call => call.method === 'initialize').length, 2);
  const busy = server(() => ({ isError: true, content: [{ type: 'text', text: '[rate_limited] wait' }] }));
  await assert.rejects(new QuranOnlineService(busy.fetcher, () => true, 1).text({ kind: 'tafsir', edition: 'ar-x', surah: 1, from: 1 }), /busy/);
  let once = false;
  const recovers = server(() => { if (!once) { once = true; return { isError: true, content: [{ type: 'text', text: '[server_busy]' }] }; } return tafsir('ar-x', 'نص'); });
  const shared = new QuranOnlineService(recovers.fetcher, () => true, 1);
  const query = { kind: 'tafsir' as const, edition: 'ar-x', surah: 1, from: 1 };
  assert.deepEqual((await Promise.all([shared.text(query), shared.text(query)])).map(value => value.items.length), [1, 1]);
  assert.equal(recovers.calls.filter(call => call.tool === 'fetch_tafsir').length, 2, 'two callers share one request and its retry');
  await assert.rejects(new QuranOnlineService(async () => { throw new TypeError('fetch failed'); }, () => true).editions('tafsir'), /offline/);
});

test('KEY-489: editions and search hits are checked before use', async () => {
  const { fetcher } = server(tool => tool === 'list_editions'
    ? { structuredContent: { editions: [{ edition_id: 'en-b', edition_type: 'tafsir', lang: 'en', name: 'B', author: 'b' }, { edition_id: '../x', edition_type: 'tafsir' }, { edition_id: 'ar-a', edition_type: 'tafsir', lang: 'ar', name: 'أ', author: null }, { edition_id: 'ar-q', edition_type: 'quran' }] } }
    : { structuredContent: { results: [{ surah: 2, ayah: 155, text: 'نص', translations: [{ text: 't', edition: { author: 'A', lang: 'en' } }] }, { surah: 900, ayah: 1, text: 'x' }, { surah: 1, ayah: 1, text: '' }] } });
  const service = new QuranOnlineService(fetcher, () => true);
  assert.deepEqual((await service.editions('tafsir')).map(item => item.id), ['ar-a', 'en-b']);
  assert.deepEqual(await service.search({ text: 'patience', language: 'en' }), [{ surah: 2, ayah: 155, text: 'نص', translation: { text: 't', edition: 'A', language: 'en' } }]);
});

test('KEY-489: RPC answers are matched by id', () => {
  assert.deepEqual(parseRpc('data: {"id":1,"result":{}}\n\ndata: {"method":"notifications/x"}\n', 1), { id: 1, result: {} });
  assert.equal(parseRpc('{"id":2}', 1), null);
  assert.equal(parseRpc('not json', 1), null);
});

test('KEY-489: the assistant accepts a quran.ai tafsir for Hafs verses only', () => {
  const request = (passage: Record<string, unknown>) => validateAssistantRequest({ task: 'qa', question: 'q', language: 'ar', allowRemote: false, notes: [], books: [], passages: [{ label: 'x', ...passage }] });
  assert.equal(request({ target: 'quran:hafs:112:1', online: 'ar-muyassar' }).passages[0].online, 'ar-muyassar');
  assert.throws(() => request({ target: 'quran:warsh:112:1', online: 'ar-muyassar' }), /invalid-request/);
  assert.throws(() => request({ target: 'quran:hafs:112:1', online: 'https://x' }), /invalid-request/);
});
