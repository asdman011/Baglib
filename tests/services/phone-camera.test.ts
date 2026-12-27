import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { X509Certificate } from 'node:crypto';
import type { TLSSocket } from 'node:tls';
import { certificateFits, homeCertificate, makeCertificate } from '../../src/main/services/phone-camera/certificate';
import { CameraLink, cleanAbout, cleanShotChange, type CameraLinkDeps, type PhotoAbout, type ShotChange } from '../../src/main/services/phone-camera/camera-link';
import { CAMERA_PAGE_KEYS, cameraPage } from '../../src/main/services/phone-camera/camera-page';
import { translations } from '../../src/renderer/translations';

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
const doors = { plain: 0, secure: 0 };
const home = makeCertificate('127.0.0.1');

function setup() {
  const changes: ShotChange[] = [], added: { bytes: number; about: PhotoAbout }[] = [], listeners = new Set<() => void>(), connected: boolean[] = [];
  const state = { count: 0, again: null as { id: string; number: number } | null };
  const deps: CameraLinkDeps = {
    page: (which, nonce, language, addresses) => cameraPage(which, { nonce, acceptLanguage: language, mode: 'pages', ...addresses }),
    state: () => state, addPhoto: (bytes, about) => { added.push({ bytes: bytes.length, about }); state.count++; listeners.forEach(tell => tell()); return { id: `page-${added.length}` }; },
    picture: async (id, which) => { if (id !== 'page-0001') throw new Error('page-not-found'); return Buffer.concat([JPEG, Buffer.from(which)]); }, alter: change => { changes.push(change); },
    onChange: listener => { listeners.add(listener); return () => listeners.delete(listener); }, onConnected: value => connected.push(value),
  };
  return { link: new CameraLink(deps, { doors }), added, changes, connected, state };
}
interface Reply { status: number; headers: http.IncomingHttpHeaders; body: string }
/** Like a phone, this client does not know who made the certificate; that it is exactly BagLib's own is checked by its fingerprint. */
const mine = new X509Certificate(home.cert).fingerprint256;
const same = (res: http.IncomingMessage) => { if ('getPeerCertificate' in res.socket) assert.equal((res.socket as TLSSocket).getPeerCertificate().fingerprint256, mine); };
const ask = (url: string, options: { method?: string; headers?: Record<string, string>; body?: Buffer } = {}): Promise<Reply> => new Promise((resolve, reject) => {
  const done = (res: http.IncomingMessage) => { same(res); const chunks: Buffer[] = []; res.on('data', chunk => chunks.push(chunk)); res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') })); };
  const req = url.startsWith('https') ? https.request(url, { method: options.method, headers: options.headers, rejectUnauthorized: false }, done) : http.request(url, { method: options.method, headers: options.headers }, done);
  req.on('error', reject);
  req.end(options.body);
});
const send = (url: string, id: string, about: unknown = {}, extra: Record<string, string> = {}, body = JPEG) => ask(`${url}/photo`, { method: 'POST', body, headers: { 'Content-Type': 'image/jpeg', 'X-Upload-Id': id, 'X-Photo': encodeURIComponent(JSON.stringify(about)), ...extra } });

test('the certificate stands for one home address, is accepted by a strict client and is used again', () => {
  const cert = new X509Certificate(home.cert);
  assert.equal(cert.checkIP('127.0.0.1'), '127.0.0.1');
  assert.equal(cert.checkIP('192.168.1.9'), undefined);
  assert.equal(cert.ca, false);
  assert.ok(cert.verify(cert.publicKey));
  assert.ok((new Date(cert.validTo).getTime() - new Date(cert.validFrom).getTime()) / 86_400_000 < 398);
  assert.throws(() => makeCertificate('example.com'));
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cert-'));
  try {
    const first = homeCertificate(folder, '192.168.1.9');
    assert.deepEqual(homeCertificate(folder, '192.168.1.9'), first);
    assert.notEqual(homeCertificate(folder, '192.168.1.10').cert, first.cert);
    assert.equal(certificateFits(first, '192.168.1.9', new Date(Date.now() + 392 * 86_400_000)), false);
    fs.writeFileSync(path.join(folder, 'phone-192.168.1.9.json'), '{"cert":"x"');
    assert.ok(certificateFits(homeCertificate(folder, '192.168.1.9'), '192.168.1.9'));
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
});

test('both pages answer only to the token, and only the secure one is the camera', async () => {
  const { link } = setup();
  const url = await link.start('127.0.0.1', home);
  try {
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/p\/[\w-]{43}$/u);
    assert.match(link.cameraUrl, /^https:\/\/127\.0\.0\.1:\d+\/p\/[\w-]{43}$/u);
    for (const origin of [new URL(url).origin, new URL(link.cameraUrl).origin]) for (const wrong of ['/', '/p/nothing', '/p/nothing/photo']) assert.equal((await ask(origin + wrong)).status, 404);
    const plain = await ask(url), camera = await ask(link.cameraUrl, { headers: { 'Accept-Language': 'ar-EG,ar;q=0.9' } });
    assert.match(plain.body, /id="steps"/u);
    assert.doesNotMatch(plain.body, /<video/u);
    assert.match(camera.body, /<video/u);
    assert.match(camera.body, /dir="rtl"/u);
    for (const page of [plain, camera]) {
      const nonce = /script-src 'nonce-([^']+)'/u.exec(String(page.headers['content-security-policy']))![1];
      assert.equal(page.body.split(`nonce="${nonce}"`).length, 3);
      assert.match(String(page.headers['content-security-policy']), /default-src 'none'/u);
      assert.equal(page.headers['cache-control'], 'no-store');
      assert.equal(page.headers['referrer-policy'], 'no-referrer');
    }
    assert.equal((await ask(`${link.cameraUrl}/known.svg`)).status, 200);
    assert.equal((await ask(`${url}/known.svg`)).status, 404);
  } finally { await link.stop(); }
  assert.equal(link.url, '');
});

test('a photo arrives once, whatever the network does, and nothing but a photo is taken', async () => {
  const { link, added } = setup();
  await link.start('127.0.0.1', home);
  try {
    const url = link.cameraUrl, about = { batch: 'batch-0001', of: 3, index: 1, name: 'IMG_1.jpg', modified: 1000, quad: [0, 0, 1, 0, 1, 1, 0, 1], path: '../../x' };
    assert.deepEqual(JSON.parse((await send(url, 'upload-0001', about)).body), { id: 'page-1' });
    assert.deepEqual(JSON.parse((await send(url, 'upload-0001', about)).body), { id: 'page-1' });
    assert.equal(added.length, 1);
    const kept: Partial<typeof about> = { ...about };
    delete kept.path;
    assert.deepEqual(added[0].about, kept);
    assert.equal((await send(link.url, 'upload-0002')).status, 200);
    assert.equal((await send(url, 'upload-0003', {}, { 'Content-Type': 'text/plain' })).status, 415);
    assert.equal((await send(url, 'x')).status, 400);
    assert.equal((await send(url, 'upload-0004', {}, {}, Buffer.alloc(300, 1))).status, 400);
    assert.equal((await send(url, 'upload-0005', {}, { Origin: 'https://example.com' })).status, 403);
    assert.equal((await send(url, 'upload-0006', {}, { Origin: new URL(url).origin })).status, 200);
    assert.equal(added.length, 3);
  } finally { await link.stop(); }
});

test('the phone is told how many there are and which page to take again, and the computer whether a phone is there', async () => {
  const { link, connected, state } = setup();
  await link.start('127.0.0.1', home);
  let news = '';
  const closed = new Promise<void>((resolve, reject) => {
    https.get(`${link.cameraUrl}/events`, { rejectUnauthorized: false }, res => { same(res); res.on('data', chunk => { news += chunk; }); res.on('end', resolve); res.on('error', () => resolve()); }).on('error', reject);
  });
  const until = async (test_: () => boolean) => { for (let i = 0; i < 100 && !test_(); i++) await new Promise(resolve => setTimeout(resolve, 20)); assert.ok(test_()); };
  await until(() => connected[0] === true && news.includes('"count":0'));
  state.again = { id: 'page-7', number: 7 };
  await send(link.cameraUrl, 'upload-0001');
  await until(() => news.includes('"count":1,"again":{"id":"page-7","number":7}'));
  await link.stop();
  await closed;
  assert.match(news, /event: stopped/u);
});

test('the pictures so far can be seen and changed from the phone, and only as it is offered there', async () => {
  const { link, changes } = setup();
  await link.start('127.0.0.1', home);
  try {
    const url = link.cameraUrl, shot = (body: unknown, extra: Record<string, string> = {}) => ask(`${url}/shot`, { method: 'POST', body: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)), headers: { 'Content-Type': 'application/json', ...extra } });
    const picture = await ask(`${url}/shot/page-0001/thumb?v=1`);
    assert.equal(picture.status, 200);
    assert.equal(picture.headers['content-type'], 'image/jpeg');
    assert.equal(picture.headers['cache-control'], 'no-store');
    assert.match(picture.body, /thumb$/u);
    assert.equal((await ask(`${url}/shot/page-0002/thumb`)).status, 404);
    assert.equal((await ask(`${url}/shot/page-0001/scan.json`)).status, 400);
    assert.equal((await ask(`${url}/shot/..%2F..%2Fx/thumb`)).status, 400);
    assert.equal((await ask(`${new URL(url).origin}/p/nothing/shot/page-0001/thumb`)).status, 404);
    assert.equal((await shot({ id: 'page-0001', do: 'turn', extra: 1 })).status, 200);
    assert.equal((await shot({ id: 'page-0001', do: 'trim', quad: [0, 0, 1, 0, 1, 1, 0, 1] })).status, 200);
    assert.deepEqual(changes, [{ id: 'page-0001', do: 'turn' }, { id: 'page-0001', do: 'trim', quad: [0, 0, 1, 0, 1, 1, 0, 1] }]);
    assert.equal((await shot('not json')).status, 400);
    assert.equal((await shot({ id: 'page-0001', do: 'turn' }, { Origin: 'https://example.com' })).status, 403);
    assert.equal((await shot({ id: 'page-0001', do: 'turn' }, { 'Content-Type': 'text/plain' })).status, 415);
    assert.equal(changes.length, 2);
  } finally { await link.stop(); }
  assert.equal(cleanShotChange({ id: 'page-0001', do: 'trim', quad: [0, 0, 2, 0, 1, 1, 0, 1] }), null);
  assert.equal(cleanShotChange({ id: '../x', do: 'turn' }), null);
  assert.equal(cleanShotChange({ id: 'page-0001', do: 'burn' }), null);
  assert.deepEqual(cleanShotChange({ id: 'page-0001', do: 'remove', title: 'yes' }), { id: 'page-0001', do: 'remove', title: false });
});

test('the phone speaks the language of BagLib, whatever its own is, and says the first step first', () => {
  const page = (lang: 'ar' | 'en', acceptLanguage: string) => cameraPage('welcome', { nonce: 'abc', lang, acceptLanguage, mode: 'covers', camera: 'https://127.0.0.1:1/p/x', plain: 'http://127.0.0.1:2/p/x' });
  assert.match(page('ar', 'en-US'), /<html lang="ar" dir="rtl">/u);
  assert.match(page('en', 'ar-EG'), /<html lang="en" dir="ltr">/u);
  assert.match(page('en', 'ar-EG'), /\[W\.phoneCamOpenBelow\]\.concat\(steps/u);
});

test('what the phone says about a photo is checked', () => {
  assert.deepEqual(cleanAbout({ quad: [0, 0, 2, 0, 1, 1, 0, 1], again: '../x', title: 'yes', index: 2 }), { name: undefined, modified: undefined });
  assert.equal(cleanAbout({ name: `a\n${'b'.repeat(500)}` }).name?.length, 200);
  assert.deepEqual(cleanAbout(null), { name: undefined, modified: undefined });
});

test('the pages of the phone are whole: every word in both languages, every script readable by an older phone', () => {
  for (const mode of ['pages', 'covers'] as const) for (const which of ['welcome', 'camera'] as const) for (const language of ['ar', 'en']) {
    const page = cameraPage(which, { nonce: 'abc', acceptLanguage: language, mode, camera: 'https://127.0.0.1:1/p/x', plain: 'http://127.0.0.1:2/p/x' });
    const script = /<script nonce="abc">([\s\S]*)<\/script>/u.exec(page)![1];
    assert.doesNotThrow(() => new vm.Script(script));
    assert.doesNotMatch(script, /\?\?=|\|\|=|\.at\(|replaceAll|structuredClone/u);
    assert.doesNotMatch(page.replace(/<script[\s\S]*$/u, ''), /undefined/u);
  }
  for (const key of CAMERA_PAGE_KEYS) { assert.ok(translations.en[key]); assert.ok(translations.ar[key]); }
});
