import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { load } from 'js-yaml';
import { parseEdition } from '../../src/shared/edition';
import { FEATURES, FEATURE_IDS, featureSpec } from '../../src/shared/features';
import { parseFeedEnvelope, validFeedPayload } from '../../src/shared/source-feed';
import { DEFAULT_SOURCE_URLS } from '../../src/shared/source-urls';
import { FeatureService, unpackZip, type FeatureHooks } from '../../src/main/services/features';
import { SourceFeed } from '../../src/main/services/source-feed';
import { SourceUrlStore } from '../../src/main/services/source-urls';
import { addedResource, isLinkedPart, mergeEngineParts, setAddedResources } from '../../src/main/services/added-resources';
import { translations } from '../../src/renderer/translations';
import { FEATURE_HINTS, FEATURE_NAMES } from '../../src/renderer/components/features/FeatureControls';

const memory = () => { const values = new Map<string, unknown>(); return { get: (key: string) => values.get(key), set: (key: string, value: unknown) => { values.set(key, value); return true; }, delete: (key: string) => values.delete(key), values } as never as ConstructorParameters<typeof SourceFeed>[0] & { values: Map<string, unknown> }; };
const keys = () => { const { publicKey, privateKey } = generateKeyPairSync('ed25519'); return { privateKey, publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64') }; };
const envelope = (payload: unknown, key: KeyObject) => { const bytes = Buffer.from(JSON.stringify(payload)); return JSON.stringify({ payload: bytes.toString('base64'), signature: sign(null, bytes, key).toString('base64') }); };
const links = (serial: number, extra: object = {}) => ({ version: 1, serial, updated: '2027-01-01', sources: { libgen: ['https://new.example'], annas: ['https://annas.example'], downloads: ['https://files.example'] }, ...extra });
const json = (text: string, status = 200) => new Response(text, { status, headers: { 'Content-Type': 'application/json' } });

test('KEY-260: the installer, electron-builder and the feature list describe the same parts', () => {
  const script = fs.readFileSync('assets/installer/installer.nsh', 'utf8');
  const shipped = (load(fs.readFileSync('electron-builder.yml', 'utf8')) as { extraResources: { to: string }[] }).extraResources.map(entry => entry.to);
  // KEY-981: what is only coming soon is neither packed nor asked about.
  const soon = parseEdition(fs.readFileSync('assets/installer/edition.json', 'utf8')).featuresSoon;
  assert.deepEqual(soon, ['transcription']);
  assert.equal(shipped.includes('whisper'), false);
  assert.doesNotMatch(script, /SkipTranscription|whisper/u);
  const packed = FEATURES.filter(feature => !soon.includes(feature.id));
  for (const feature of packed) {
    for (const part of feature.parts) {
      assert.ok(script.includes(`RMDir /r "$INSTDIR\\resources\\${part.replaceAll('/', '\\')}"`), `${part} can be left out`);
      assert.ok(shipped.some(to => to === part || to.startsWith(`${part}/`)), `${part} is shipped`);
    }
    for (const line of [`ReadRegStr`, `WriteRegStr`, `DeleteRegValue`]) assert.match(script, new RegExp(`${line}[^\\n]*"${feature.skipKey}"`, 'u'));
    assert.ok(feature.parts.some(part => feature.probe === part || feature.probe.startsWith(`${part}/`)));
    for (const language of ['ar', 'en'] as const) { assert.ok(translations[language][FEATURE_NAMES[feature.id]]); assert.ok(translations[language][FEATURE_HINTS[feature.id]]); }
  }
  // Every part is ticked to begin with, has a box on the page, and keeps an earlier choice.
  const page = script.slice(script.indexOf('Function baglibPartsShow'), script.indexOf('Function baglibPartsLeave'));
  assert.equal(page.match(/NSD_CreateCheckbox/gu)?.length, packed.length);
  assert.equal(page.match(/StrCpy \$baglib\w+ \$\{BST_CHECKED\}/gu)?.length, packed.length);
  assert.equal(page.match(/StrCpy \$baglib\w+ \$\{BST_UNCHECKED\}/gu)?.length, packed.length);
  // Nothing on the page goes below the 140 unit high dialog.
  for (const [, y] of page.matchAll(/NSD_CreateCheckbox\} 0 (\d+)u/gu)) assert.ok(Number(y) + 14 <= 140, y);
  assert.match(script, /Page custom baglibPartsShow baglibPartsLeave/u);
});

test('KEY-260: only a newer file with the right signature is taken', async () => {
  const { publicKey, privateKey } = keys();
  const settings = memory();
  let body = envelope(links(5), privateKey);
  const asked: string[] = [];
  const feed = new SourceFeed(settings, (async (url: string) => { asked.push(url); return url.includes('dead') ? json('', 500) : json(body); }) as never, { publicKey, addresses: ['https://dead.example/feed.json', 'https://host.example/feed.json'] });
  assert.equal(feed.payload(), null);
  assert.equal(await feed.check(), true);
  assert.deepEqual(asked, ['https://dead.example/feed.json', 'https://host.example/feed.json']);
  assert.equal(feed.payload()?.serial, 5);
  // The same or an older file changes nothing.
  assert.equal(await feed.check(), false);
  body = envelope(links(4), privateKey);
  assert.equal(await feed.check(), false);
  assert.equal(feed.payload()?.serial, 5);
  // Another key, or a changed byte, is refused, and the good file stays.
  body = envelope(links(9), keys().privateKey);
  assert.equal(await feed.check(), false);
  assert.equal(feed.state().failed, true);
  const good = JSON.parse(envelope(links(9), privateKey)) as { payload: string; signature: string };
  body = JSON.stringify({ ...good, payload: Buffer.from(JSON.stringify(links(99))).toString('base64') });
  assert.equal(await feed.check(), false);
  assert.equal(feed.payload()?.serial, 5);
  // A copy edited on disk is ignored after a restart.
  settings.values.set('sources.feed.v1', { ...good, payload: Buffer.from(JSON.stringify(links(99))).toString('base64') });
  assert.equal(new SourceFeed(settings, fetch, { publicKey }).payload(), null);
  // The file can name its next address.
  const moved = new SourceFeed(memory(), (async (url: string) => { asked.push(url); return json(envelope(links(1, { addresses: ['https://moved.example/f.json'] }), privateKey)); }) as never, { publicKey, addresses: ['https://host.example/feed.json'] });
  await moved.check(); asked.length = 0; await moved.check();
  assert.equal(asked[0], 'https://moved.example/f.json');
  // Without a key nothing is ever fetched.
  const none = new SourceFeed(memory(), (async () => { throw new Error('asked'); }) as never, { publicKey: '', addresses: ['https://host.example/f.json'] });
  assert.equal(await none.check(), false);
  assert.equal(none.state().configured, false);
});

test('KEY-260: a malformed links file is refused', () => {
  assert.doesNotThrow(() => validFeedPayload(links(1, { features: { ocr: { urls: ['https://a.example/x.zip'], bytes: 5, sha256: 'a'.repeat(64) } }, videos: { ocr: { en: 'dQw4w9WgXcQ' } } })));
  for (const bad of [links(0), links(1.5), links(1, { addresses: ['http://plain.example'] }), links(1, { features: { ocr: { urls: ['http://a.example/x.zip'], bytes: 5, sha256: 'a'.repeat(64) } } }), links(1, { features: { ocr: { urls: ['https://user:pass@a.example'], bytes: 5, sha256: 'a'.repeat(64) } } }), links(1, { features: { ocr: { urls: ['https://a.example'], bytes: 0, sha256: 'a'.repeat(64) } } }), links(1, { features: { ocr: { urls: ['https://a.example'], bytes: 5, sha256: 'zz' } } }), links(1, { videos: { ocr: { en: '"><script>' } } })]) assert.throws(() => validFeedPayload(bad));
  assert.throws(() => parseFeedEnvelope('{}'));
  assert.throws(() => parseFeedEnvelope('x'.repeat(300 * 1024)));
  // An unknown part is simply not offered.
  assert.deepEqual(validFeedPayload(links(1, { features: { other: { urls: ['file:///c:/x'] } } })).features, {});
});

test('KEY-260: the maintainer\'s links replace the built-in ones, and an older file of the user\'s does not block them', () => {
  const settings = memory();
  const store = new SourceUrlStore(settings as never);
  assert.deepEqual(store.mirrors('libgen'), DEFAULT_SOURCE_URLS.sources.libgen);
  store.useFeed(() => validFeedPayload(links(1)));
  assert.deepEqual(store.mirrors('libgen'), ['https://new.example']);
  store.apply(JSON.stringify({ ...links(1), updated: '2026-12-01', sources: { libgen: ['https://mine.example'], annas: ['https://a.example'] } }));
  assert.deepEqual(store.mirrors('libgen'), ['https://new.example']);
  store.apply(JSON.stringify({ ...links(1), updated: '2027-02-01', sources: { libgen: ['https://mine.example'], annas: ['https://a.example'] } }));
  assert.deepEqual(store.mirrors('libgen'), ['https://mine.example']);
});

test('KEY-260: the maintainer tool makes a key once, signs, and raises the serial', { timeout: 60000 }, () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-feed-tool-'));
  try {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const file = path.join(directory, 'key.pem');
    fs.writeFileSync(file, privateKey.export({ type: 'pkcs8', format: 'pem' }));
    fs.writeFileSync(path.join(directory, 'links.json'), JSON.stringify({ ...links(3), features: { ocr: { urls: [], bytes: 5, sha256: 'a'.repeat(64) } } }));
    const output = path.join(directory, 'feed.json');
    const run = () => spawnSync('node', ['scripts/source-feed/feed.mjs', 'sign'], { encoding: 'utf8', windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, BAGLIB_FEED_PRIVATE_KEY: file, BAGLIB_FEED_LINKS: path.join(directory, 'links.json'), BAGLIB_FEED_OUTPUT: output } });
    const made = run();
    assert.equal(made.status, 0, made.stderr);
    const feed = new SourceFeed(memory(), fetch, { publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64') });
    assert.equal(feed.accept(fs.readFileSync(output, 'utf8')), true);
    assert.equal(feed.payload()?.serial, 4);
    // A part without an address yet is not offered, but stays in the maintainer's list.
    assert.deepEqual(feed.payload()?.features, {});
    const kept = JSON.parse(fs.readFileSync(path.join(directory, 'links.json'), 'utf8'));
    assert.deepEqual([kept.serial, kept.features.ocr.bytes], [4, 5]);
    run();
    assert.equal(feed.accept(fs.readFileSync(output, 'utf8')), true);
    assert.equal(feed.payload()?.serial, 5);
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});

const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : '/usr/bin/tar';

async function withPart(run: (context: { root: string; zip: Buffer; sha256: string; url: string; requests: string[]; server: { cut: number; broken: boolean; slow: boolean } }) => Promise<void>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-features-'));
  const source = path.join(root, 'source');
  fs.mkdirSync(path.join(source, 'whisper', 'bin'), { recursive: true });
  fs.writeFileSync(path.join(source, 'whisper', 'bin', 'whisper-cli.exe'), Buffer.alloc(200_000, 7));
  fs.mkdirSync(path.join(source, 'whisper', 'models'));
  fs.writeFileSync(path.join(source, 'whisper', 'models', 'نموذج.bin'), 'model');
  fs.mkdirSync(path.join(source, 'elsewhere'));
  fs.writeFileSync(path.join(source, 'elsewhere', 'not-wanted.txt'), 'x');
  assert.equal(spawnSync(tar, ['-a', '--options', 'zip:hdrcharset=UTF-8', '-cf', path.join(root, 'part.zip'), '-C', source, 'whisper', 'elsewhere']).status, 0);
  const zip = fs.readFileSync(path.join(root, 'part.zip'));
  const requests: string[] = [];
  const server = { cut: 0, broken: false, slow: false };
  const web = http.createServer((request, response) => {
    requests.push(`${request.url} ${request.headers.range ?? ''}`.trim());
    if (request.url === '/dead.zip') { response.writeHead(404); response.end(); return; }
    const from = Number(request.headers.range?.match(/bytes=(\d+)-/u)?.[1] ?? 0);
    const body = server.broken ? Buffer.alloc(zip.length, 1) : zip;
    response.writeHead(from ? 206 : 200, { 'Content-Type': 'application/zip' });
    if (server.cut) { response.write(body.subarray(from, server.cut), () => setTimeout(() => response.destroy(), 50)); server.cut = 0; return; }
    if (server.slow) { response.write(body.subarray(from, from + 10)); return; }
    response.end(body.subarray(from));
  });
  await new Promise<void>(resolve => web.listen(0, '127.0.0.1', resolve));
  try { await run({ root, zip, sha256: createHash('sha256').update(zip).digest('hex'), url: `http://127.0.0.1:${(web.address() as { port: number }).port}`, requests, server }); }
  finally { web.closeAllConnections(); await new Promise(resolve => web.close(resolve)); fs.rmSync(root, { recursive: true, force: true }); }
}

const service = (root: string, offer: FeatureHooks['offer'], extra: Partial<FeatureHooks> = {}) => new FeatureService({ packaged: true, resourcesPath: path.join(root, 'resources'), userData: path.join(root, 'profile'), appPath: root }, { offer, video: () => null, inUse: () => false, fetch, changed: () => {}, unpack: unpackZip, freeBytes: async () => 1e12, ...extra });

test('KEY-470: a part is downloaded, continued after a cut, checked, unpacked and can be removed', { timeout: 60000 }, () => withPart(async ({ root, zip, sha256, url, requests, server }) => {
  const features = service(root, id => id === 'transcription' ? { urls: [`${url}/dead.zip`, `${url}/part.zip`], bytes: zip.length, sha256 } : undefined);
  const state = () => features.list('en').find(feature => feature.id === 'transcription')!;
  assert.deepEqual([state().installed, state().offered, state().removable], [false, true, false]);
  server.cut = 1000;
  await assert.rejects(features.install('transcription'), /network/);
  assert.deepEqual([state().phase, state().error], ['failed', 'network']);
  await features.install('transcription');
  assert.equal(requests.at(-1), '/part.zip bytes=1000-');
  assert.deepEqual([state().installed, state().removable, state().restart, state().error], [true, true, true, null]);
  const installed = path.join(root, 'profile', 'features');
  assert.equal(fs.statSync(path.join(installed, 'whisper', 'bin', 'whisper-cli.exe')).size, 200_000);
  assert.equal(fs.readFileSync(path.join(installed, 'whisper', 'models', 'نموذج.bin'), 'utf8'), 'model');
  // Only the part's own folders arrive, and nothing is left behind.
  assert.deepEqual(fs.readdirSync(installed).sort(), ['.downloads', '.staging', 'whisper']);
  assert.deepEqual(fs.readdirSync(path.join(installed, '.downloads')), []);
  await features.remove('transcription');
  assert.equal(state().installed, false);
  // A part in use goes at the next start.
  await features.install('transcription');
  fs.writeFileSync(path.join(installed, '.remove.json'), JSON.stringify(['transcription', 'nonsense']));
  assert.equal(state().removing, true);
  const next = service(root, () => undefined).list('en').find(feature => feature.id === 'transcription')!;
  assert.deepEqual([next.installed, next.removing, fs.existsSync(path.join(installed, '.remove.json'))], [false, false, false]);
  await assert.rejects(features.install('ocr'), /not-offered/);
}));

test('KEY-470: a wrong file, a full disk, a stop and a foreign file are told apart, and install nothing', { timeout: 60000 }, () => withPart(async ({ root, zip, sha256, url, server }) => {
  const offer = { urls: [`${url}/part.zip`], bytes: zip.length, sha256 };
  const features = service(root, () => offer);
  const state = () => features.list('ar').find(feature => feature.id === 'transcription')!;
  server.broken = true;
  await assert.rejects(features.install('transcription'), /integrity/);
  assert.deepEqual([state().installed, state().error], [false, 'integrity']);
  server.broken = false;
  await assert.rejects(service(root, () => offer, { freeBytes: async () => 1000 }).install('transcription'), /space/);
  server.slow = true;
  const running = features.install('transcription');
  await new Promise(resolve => setTimeout(resolve, 300));
  await assert.rejects(features.install('transcription'), /busy/);
  features.cancel('transcription');
  await assert.rejects(running, /cancelled/);
  assert.deepEqual([state().phase, state().error, state().installed], ['idle', 'cancelled', false]);
  server.slow = false;
  // From a file: exactly the described one, or nothing.
  const other = path.join(root, 'other.zip');
  fs.writeFileSync(other, Buffer.alloc(zip.length, 3));
  await assert.rejects(features.installFile('transcription', other), /wrong-file/);
  assert.ok(fs.existsSync(other), 'the user\'s file is never deleted');
  await features.installFile('transcription', path.join(root, 'part.zip'));
  assert.equal(state().installed, true);
  // A correct file that is not this part.
  await assert.rejects(features.installFile('sunnah', path.join(root, 'part.zip')), /unpack/);
}));

test('KEY-470: an archive that reaches outside its folder is refused', { timeout: 30000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-zip-slip-'));
  try {
    const { zipSync, strToU8 } = await import('fflate');
    fs.writeFileSync(path.join(root, 'bad.zip'), zipSync({ '../outside.txt': strToU8('x'), 'whisper/a': strToU8('y') }));
    fs.mkdirSync(path.join(root, 'in'));
    await assert.rejects(unpackZip(path.join(root, 'bad.zip'), path.join(root, 'in'), new AbortController().signal));
    assert.equal(fs.existsSync(path.join(root, 'outside.txt')), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('KEY-470: text recognition added later finds the installed PDF tools beside it', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-engine-merge-'));
  try {
    for (const name of ['python', 'poppler']) fs.mkdirSync(path.join(root, 'resources', 'pdf-engine', name), { recursive: true });
    fs.writeFileSync(path.join(root, 'resources', 'pdf-engine', 'python', 'python.exe'), 'p');
    const added = path.join(root, 'features');
    fs.mkdirSync(path.join(added, 'pdf-engine', 'tesseract'), { recursive: true });
    setAddedResources(added);
    mergeEngineParts(path.join(root, 'resources', 'pdf-engine'), addedResource('pdf-engine')!);
    mergeEngineParts(path.join(root, 'resources', 'pdf-engine'), addedResource('pdf-engine')!);
    assert.equal(fs.readFileSync(path.join(added, 'pdf-engine', 'python', 'python.exe'), 'utf8'), 'p');
    assert.equal(isLinkedPart(path.join(added, 'pdf-engine', 'python')), true);
    assert.equal(isLinkedPart(path.join(added, 'pdf-engine', 'tesseract')), false);
    const features = new FeatureService({ packaged: true, resourcesPath: path.join(root, 'resources'), userData: root, appPath: root }, { offer: () => undefined, video: () => null, inUse: () => false, fetch, changed: () => {}, unpack: unpackZip, freeBytes: async () => 0 });
    const list = features.list('en');
    assert.deepEqual(list.filter(feature => feature.installed).map(feature => [feature.id, feature.removable]), [['pdfTools', false], ['ocr', true]]);
  } finally { setAddedResources(null); fs.rmSync(root, { recursive: true, force: true }); }
});

test('KEY-470: the samples are whole: Al-Fatiha, the first book of Bukhari and one Mu\'allaqa', () => {
  const previews = JSON.parse(fs.readFileSync('src/renderer/data/feature-previews.json', 'utf8'));
  assert.equal(previews.quran.ayahs.length, 7);
  for (const ayah of previews.quran.ayahs) { assert.ok(ayah.text && ayah.translation && ayah.transliteration && ayah.tafsir && ayah.words.length >= 2); assert.ok(ayah.words.every((word: { root: string | null; meaning: string; sound: string }) => word.meaning && word.sound)); }
  assert.ok(previews.quran.themes.length && previews.quran.topics.length && previews.quran.similar.length && previews.quran.info && previews.quran.kathir);
  assert.deepEqual(previews.sunnah.hadiths.map((hadith: { number: string }) => hadith.number), ['1', '2', '3', '4', '5', '6', '7']);
  assert.ok(previews.sunnah.hadiths.every((hadith: { matn: string; english: string }) => hadith.matn.length > 20 && hadith.english.length > 20));
  assert.equal(previews.poetry.poet, 'امرؤ القيس');
  assert.ok(previews.poetry.verses.length > 100);
  const text = JSON.stringify(previews);
  assert.ok(!/"nan"|<[a-z]+>|\[\[/iu.test(text));
  assert.deepEqual([...FEATURE_IDS].filter(id => featureSpec(id)!.kind === 'data'), ['quran', 'sunnah', 'poetry']);
});
