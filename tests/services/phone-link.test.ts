import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { PhoneLink, cleanPhoneOptions, lanAddresses, type PhoneLinkDeps } from '../../src/main/services/book-scanner/phone-link';
import { PHONE_PAGE_KEYS, phoneLanguage, phonePage } from '../../src/main/services/book-scanner/phone-page';
import { translations } from '../../src/renderer/translations';
import { encodeQr, qrPenalty, qrSvgPath } from '../../src/shared/qr-code';
import type { ScanItem } from '../../src/shared/book-scanner';

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);

function fakeDeps(overrides: Partial<PhoneLinkDeps> = {}) {
  const items = new Map<string, ScanItem>();
  const listeners = new Set<(item: ScanItem) => void>();
  const added: Array<{ bytes: number; options: unknown }> = [];
  let next = 0;
  const deps: PhoneLinkDeps = {
    page: nonce => `<html><script nonce="${nonce}"></script></html>`,
    sessionName: () => 'Shelf A',
    addPhoto: (bytes, options) => {
      added.push({ bytes: bytes.length, options });
      const item = { id: `scan-${++next}`, status: 'queued', fields: { seriesTitle: options.seriesTitle, volumeNumber: options.volumeNumber } } as unknown as ScanItem;
      items.set(item.id, item);
      return item;
    },
    addImprint: itemId => { const item = { ...(items.get(itemId) as ScanItem), imprint: { path: 'x' } } as ScanItem; items.set(itemId, item); return item; },
    getItem: itemId => items.get(itemId),
    onChange: listener => { listeners.add(listener); return () => listeners.delete(listener); },
    ...overrides,
  };
  return { deps, items, added, emit: (item: ScanItem) => listeners.forEach(listener => listener(item)), listeners };
}

interface Reply { status: number; headers: http.IncomingHttpHeaders; body: string }
function request(url: string, options: { method?: string; headers?: Record<string, string>; body?: Buffer } = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method: options.method ?? 'GET', headers: options.headers }, res => {
      const chunks: Buffer[] = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end(options.body);
  });
}
const upload = (url: string, id: string, extra: Record<string, string> = {}, body = JPEG) =>
  request(url, { method: 'POST', body, headers: { 'Content-Type': 'image/jpeg', 'X-Upload-Id': id, ...extra } });

test('the phone link answers only on its token path, with a strict page policy', async () => {
  const { deps } = fakeDeps();
  const link = new PhoneLink(deps);
  const url = await link.start('127.0.0.1');
  try {
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/p\/[A-Za-z0-9_-]{43}$/u);
    const origin = new URL(url).origin;
    assert.equal((await request(`${origin}/`)).status, 404);
    assert.equal((await request(`${origin}/p/wrong-token`)).status, 404);
    assert.equal((await request(`${url.slice(0, -1)}${url.endsWith("A") ? "E" : "A"}`)).status, 404);
    const page = await request(url);
    assert.equal(page.status, 200);
    const csp = String(page.headers['content-security-policy']);
    const nonce = /nonce-([^']+)'/u.exec(csp)?.[1];
    assert.ok(nonce && page.body.includes(`nonce="${nonce}"`));
    assert.match(csp, /default-src 'none'/u);
    assert.match(csp, /connect-src 'self'/u);
    assert.equal(page.headers['referrer-policy'], 'no-referrer');
    assert.equal(page.headers['cache-control'], 'no-store');
    const state = JSON.parse((await request(`${url}/state`)).body);
    assert.deepEqual(state, { session: 'Shelf A', items: [] });
  } finally {
    await link.stop();
  }
});

test('a photo with set options becomes one scan; a retry with the same upload id does not add a second', async () => {
  const { deps, added } = fakeDeps();
  const link = new PhoneLink(deps);
  const url = await link.start('127.0.0.1');
  try {
    const options = encodeURIComponent(JSON.stringify({ seriesTitle: 'فتح الباري', volumeNumber: '3', totalVolumes: 13, path: 'C:/x' }));
    const first = await upload(`${url}/photo`, 'upload-0001', { 'X-Scan-Options': options });
    assert.equal(first.status, 200);
    assert.equal(JSON.parse(first.body).id, 'scan-1');
    assert.deepEqual(added[0].options, { seriesTitle: 'فتح الباري', volumeNumber: '3', totalVolumes: 13 });
    const again = await upload(`${url}/photo`, 'upload-0001', { 'X-Scan-Options': options });
    assert.equal(JSON.parse(again.body).id, 'scan-1');
    assert.equal(added.length, 1);
    assert.deepEqual(link.sentItems, ['scan-1']);
    const state = JSON.parse((await request(`${url}/state`)).body);
    assert.equal(state.items[0].seriesTitle, 'فتح الباري');
    assert.equal(state.items[0].hasImprint, false);
  } finally {
    await link.stop();
  }
});

test('uploads are refused without JPEG bytes, from another origin, or past the size limit', async () => {
  const { deps, added } = fakeDeps();
  const link = new PhoneLink(deps);
  const url = await link.start('127.0.0.1');
  try {
    assert.equal((await request(`${url}/photo`, { method: 'POST', body: JPEG, headers: { 'Content-Type': 'text/plain', 'X-Upload-Id': 'upload-0002' } })).status, 415);
    assert.equal((await upload(`${url}/photo`, 'bad')).status, 400);
    assert.equal((await upload(`${url}/photo`, 'upload-0003', {}, Buffer.alloc(300, 1))).status, 400);
    assert.equal((await upload(`${url}/photo`, 'upload-0004', { Origin: 'http://evil.example' })).status, 403);
    // Past 15 MB the server answers 413 and closes the connection without reading the rest; the client may see either.
    const tooLarge = await upload(`${url}/photo`, 'upload-0005', {}, Buffer.concat([JPEG, Buffer.alloc(16 * 1024 * 1024)])).catch((error: Error) => error);
    assert.ok(tooLarge instanceof Error ? /hang up|ECONNRESET|EPIPE/u.test(tooLarge.message) : tooLarge.status === 413, String(tooLarge));
    assert.equal(added.length, 0);
    assert.equal((await upload(`${url}/photo`, 'upload-0006', { Origin: new URL(url).origin })).status, 200);
  } finally {
    await link.stop();
  }
});

test('a title page can be added only to scans this phone sent', async () => {
  const { deps, items } = fakeDeps();
  items.set('other-batch', { id: 'other-batch', status: 'ready', fields: {} } as unknown as ScanItem);
  const link = new PhoneLink(deps);
  const url = await link.start('127.0.0.1');
  try {
    assert.equal((await upload(`${url}/imprint/other-batch`, 'upload-0007')).status, 404);
    await upload(`${url}/photo`, 'upload-0008');
    const imprint = await upload(`${url}/imprint/scan-1`, 'upload-0009');
    assert.equal(imprint.status, 200);
    assert.equal(JSON.parse(imprint.body).hasImprint, true);
  } finally {
    await link.stop();
  }
});

test('status changes of the phone\'s own scans are pushed as server-sent events', async () => {
  const { deps, emit } = fakeDeps();
  const link = new PhoneLink(deps);
  const url = await link.start('127.0.0.1');
  try {
    await upload(`${url}/photo`, 'upload-0010');
    const received = await new Promise<string>((resolve, reject) => {
      const req = http.get(`${url}/events`, res => {
        assert.equal(res.headers['content-type'], 'text/event-stream; charset=utf-8');
        let text = '';
        res.on('data', chunk => {
          text += chunk;
          if (text.includes('retry:') && !text.includes('event: item')) {
            emit({ id: 'not-mine', status: 'ready', fields: {} } as unknown as ScanItem);
            emit({ id: 'scan-1', status: 'ready', fields: { title: 'الرسالة' } } as unknown as ScanItem);
          }
          if (text.includes('event: item')) { req.destroy(); resolve(text); }
        });
      });
      req.on('error', reject);
    });
    assert.ok(!received.includes('not-mine'));
    assert.match(received, /"id":"scan-1","status":"ready","title":"الرسالة"/u);
  } finally {
    await link.stop();
  }
});

test('stopping closes the port, and an idle link stops by itself', async () => {
  let stoppedByItself = false;
  const { deps, listeners } = fakeDeps({ onStopped: () => { stoppedByItself = true; } });
  const link = new PhoneLink(deps, 80);
  const url = await link.start('127.0.0.1');
  assert.equal(listeners.size, 1);
  await new Promise(resolve => setTimeout(resolve, 250));
  assert.equal(stoppedByItself, true);
  assert.equal(link.running, false);
  assert.equal(listeners.size, 0);
  await assert.rejects(request(url));
});

test('phone options are trimmed and bounded', () => {
  assert.deepEqual(cleanPhoneOptions({ seriesTitle: '  Fath   al-Bari ', volumeNumber: 4, totalVolumes: '13' }), { seriesTitle: 'Fath al-Bari', volumeNumber: '4', totalVolumes: 13 });
  assert.deepEqual(cleanPhoneOptions({ volumeNumber: '<script>', totalVolumes: 0 }), {});
  assert.deepEqual(cleanPhoneOptions('nope'), {});
});

test('the home Wi-Fi address comes before virtual and VPN adapters', () => {
  const entry = (address: string, internal = false) => ({ address, family: 'IPv4' as const, internal, netmask: '255.255.255.0', mac: '00:00:00:00:00:00', cidr: `${address}/24` });
  const found = lanAddresses({
    'vEthernet (WSL)': [entry('172.20.16.1')],
    'Loopback Pseudo-Interface 1': [entry('127.0.0.1', true)],
    Ethernet: [entry('169.254.10.2')],
    'Wi-Fi': [entry('192.168.1.23'), { ...entry('fe80::1'), family: 'IPv6' as const }],
    'Tailscale': [entry('100.64.0.5')],
  });
  assert.deepEqual(found.map(entry => entry.address), ['192.168.1.23', '172.20.16.1', '100.64.0.5']);
  assert.equal(found[0].preferred, true);
  assert.equal(found[1].preferred, false);
});

test('the phone page follows the phone\'s language and needs nothing from the internet', () => {
  assert.equal(phoneLanguage('ar-EG,ar;q=0.9,en;q=0.8'), 'ar');
  assert.equal(phoneLanguage('en-GB,ar;q=0.5'), 'en');
  assert.equal(phoneLanguage('fr-FR'), 'en');
  const arabic = phonePage({ nonce: 'abc', acceptLanguage: 'ar', sessionName: 'رف </script> 1' });
  assert.match(arabic, /<html lang="ar" dir="rtl">/u);
  assert.ok(!arabic.includes('رف </script>'), 'the batch name cannot end the script early');
  assert.ok(!/(?:src|href)="https?:/u.test(arabic), 'no outside files');
  assert.match(arabic, /capture="environment"/u);
  assert.match(phonePage({ nonce: 'abc', sessionName: 'x' }), /<html lang="en" dir="ltr">/u);
  for (const key of PHONE_PAGE_KEYS) {
    assert.ok(translations.ar[key] && translations.en[key], `${key} is translated`);
  }
});

test('the QR encoder picks the smallest version and draws the fixed patterns', () => {
  const small = encodeQr('HELLO');
  assert.equal(small.version, 1);
  assert.equal(small.size, 21);
  const url = encodeQr(`http://192.168.100.200:65535/p/${'x'.repeat(43)}`);
  assert.equal(url.version, 5);
  assert.equal(url.size, 37);
  for (const [x, y] of [[0, 0], [url.size - 7, 0], [0, url.size - 7]]) {
    assert.equal(url.modules[y][x], true);
    assert.equal(url.modules[y + 1][x + 1], false);
    assert.equal(url.modules[y + 3][x + 3], true);
  }
  assert.equal(url.modules[url.size - 8][8], true, 'the dark module');
  assert.ok(qrPenalty(url.modules) > 0);
  assert.match(qrSvgPath(small), /^M\d+ \d+h1v1h-1z/u);
  assert.equal(encodeQr('x'.repeat(213)).version, 10);
  assert.throws(() => encodeQr('x'.repeat(214)), /qr-too-long/u);
});
