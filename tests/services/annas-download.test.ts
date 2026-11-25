import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  AnnasDownloadService,
  extensionFromUrl,
  orderAnnasServers,
  parseAnnasDownloadOptions,
  parseAnnasSlowPage,
  type AnnasPageDriver,
  type AnnasTimings,
} from '../../src/main/services/digital/annas-download.service';
import { secondsLeft, type AnnasDownloadStatus } from '../../src/shared/annas-download';

// KEY-462: Anna's Archive downloads through the free partner servers. The markup below follows the live pages
// observed on 2026-11-25 (md5 page "downloads" panel and the "Download from partner website" page).

const BOOK = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(4000, 7)]);
const MD5 = crypto.createHash('md5').update(BOOK).digest('hex');

function md5Page(md5: string) {
  const li = (speed: string, n: number, label: string, note = '') =>
    `<li class="list-disc"><a href="/${speed}_download/${md5}/0/${n}" rel="noopener noreferrer nofollow" class="js-download-link">${label}</a> ${note}` +
    (speed === 'fast' ? ` <a href="/fast_download/${md5}/0/${n}?viewer=1">(open in viewer)</a> <a href="/fast_download/${md5}/0/${n}?ip=1">(ip)</a>` : '') + '</li>';
  return `<html><head><title>Book - Anna’s Archive</title></head><body><div id="md5-panel-downloads"><ul>
    ${li('fast', 0, 'Fast Partner Server #1 ⭐️')}
    ${li('fast', 1, 'Fast Partner Server #2')}
    <li>Recommended download managers: <a href="https://gopeed.com/">Gopeed</a></li>
    ${li('slow', 0, 'Slow Partner Server #1', '(slightly faster but with waitlist)')}
    ${li('slow', 1, 'Slow Partner Server #2', '(slightly faster but with waitlist)')}
    ${li('slow', 8, 'Slow Partner Server #9', '(no waitlist, but can be very slow)')}
    ${li('slow', 9, 'Slow Partner Server #10', '(no waitlist, but can be very slow)')}
    <li><a href="https://z-library.sk/md5/${md5}">Z-Library</a></li>
  </ul></div><script>var x = '<a href="/slow_download/${md5}/0/99">Slow Partner Server #99</a>';</script></body></html>`;
}

const readyPage = (file: string) => `<html><head><title>Download from partner website - Anna’s Archive</title></head><body><main>
  <p class="mb-4 text-sm italic">Slow Partner Server #9</p>
  <p class="mb-4 text-xl font-bold"><a href="${file}" target="_blank">📚 Download now</a></p>
  <p class="mb-4 text-xs"><a href="${file.replace(/[^/]+$/, 'annas-arch-short.pdf')}" target="_blank">Download with short filename</a></p>
  <a href="https://www.reddit.com/r/Annas_Archive">Reddit</a></main></body></html>`;

const waitPage = (seconds: number, file?: string) => `<html><head><title>Download from partner website - Anna’s Archive</title></head><body><main>
  <p>Please wait <span class="js-partner-countdown">${seconds}</span> seconds to download this file.</p>
  ${file ? `<p class="hidden"><a href="${file}">📚 Download now</a></p>` : ''}</main></body></html>`;

const FILE_URL = 'https://partner.example/d4/z/anon/s/1/20/g6/The%20Muqaddimah%20--%20Anna%E2%80%99s%20Archive.pdf';

test('the md5 page yields its free and fast servers, without viewer/ip variants, external sites or script text', () => {
  const options = parseAnnasDownloadOptions(md5Page(MD5), MD5);
  assert.deepEqual(options.map(o => [o.kind, o.label, o.path]), [
    ['fast', 'Fast Partner Server #1', `/fast_download/${MD5}/0/0`],
    ['fast', 'Fast Partner Server #2', `/fast_download/${MD5}/0/1`],
    ['slow-waitlist', 'Slow Partner Server #1', `/slow_download/${MD5}/0/0`],
    ['slow-waitlist', 'Slow Partner Server #2', `/slow_download/${MD5}/0/1`],
    ['slow-no-waitlist', 'Slow Partner Server #9', `/slow_download/${MD5}/0/8`],
    ['slow-no-waitlist', 'Slow Partner Server #10', `/slow_download/${MD5}/0/9`],
  ]);
  assert.deepEqual(parseAnnasDownloadOptions(md5Page(MD5), 'f'.repeat(32)), [], 'links for another file are ignored');
});

test('server order never includes the members-only fast servers and follows the chosen preference', () => {
  const options = parseAnnasDownloadOptions(md5Page(MD5), MD5);
  assert.deepEqual(orderAnnasServers(options, 'no-wait').map(o => o.label), ['Slow Partner Server #9', 'Slow Partner Server #10', 'Slow Partner Server #1', 'Slow Partner Server #2']);
  assert.deepEqual(orderAnnasServers(options, 'waitlist').map(o => o.label), ['Slow Partner Server #1', 'Slow Partner Server #2', 'Slow Partner Server #9', 'Slow Partner Server #10']);
});

test('a slow page is ready, waiting, a check page, or unavailable; a timer always wins over a hidden link', () => {
  assert.deepEqual(parseAnnasSlowPage(readyPage(FILE_URL)), { state: 'ready', url: FILE_URL, shortUrl: FILE_URL.replace(/[^/]+$/, 'annas-arch-short.pdf') });
  assert.deepEqual(parseAnnasSlowPage(waitPage(50)), { state: 'wait', seconds: 50 });
  assert.deepEqual(parseAnnasSlowPage(waitPage(12, FILE_URL)), { state: 'wait', seconds: 12 });
  assert.deepEqual(parseAnnasSlowPage('<html><body>Please wait 7 seconds</body></html>'), { state: 'wait', seconds: 7 });
  assert.deepEqual(parseAnnasSlowPage('<html><head><title>DDoS-Guard</title></head></html>', 'DDoS-Guard'), { state: 'challenge' });
  assert.deepEqual(parseAnnasSlowPage('<div class="cf-turnstile"></div>'), { state: 'challenge' });
  const none = parseAnnasSlowPage('<html><body><main>Too many downloads today.</main></body></html>');
  assert.equal(none.state, 'unavailable');
});

test('links back to the site are recognised by the mirrors in the source URL file, not a fixed domain', () => {
  // The site moved to a new domain: it is listed in the source URL file, so its own links are never taken as the file.
  const moved = `<main><p><a href="https://annas-new.example/md5/x">📚 Download now (site page)</a></p>
    <p><a href="https://www.annas-new.example/account">📚 Download now</a></p><p><a href="${FILE_URL}">📚 Download now</a></p></main>`;
  assert.deepEqual(parseAnnasSlowPage(moved, '', ['https://annas-new.example']), { state: 'ready', url: FILE_URL });
  // Without the mirror list the first matching link would win.
  assert.equal((parseAnnasSlowPage(moved) as { url: string }).url, 'https://annas-new.example/md5/x');
});

test('file extension comes from the decoded link name', () => {
  assert.equal(extensionFromUrl(FILE_URL), '.pdf');
  assert.equal(extensionFromUrl('https://x.example/a/Book%20--%20Anna%E2%80%99s%20Archive.azw3'), '.azw3');
  assert.equal(extensionFromUrl('https://x.example/a/noext'), '');
  assert.equal(extensionFromUrl('not a url'), '');
});

test('secondsLeft counts down in whole seconds and stops at zero', () => {
  assert.equal(secondsLeft(10_500, 0), 11);
  assert.equal(secondsLeft(10_000, 9_001), 1);
  assert.equal(secondsLeft(10_000, 12_000), 0);
});

/** A fake site: each slow page answers with the given sequence of pages (one per read). */
function fakeDriver(pages: Record<string, string[]>, file: Buffer, log: string[]): AnnasPageDriver {
  let current = '';
  const reads: Record<string, number> = {};
  return {
    async load(url) { current = url; log.push(`load ${url}`); },
    async read() {
      const list = pages[current] ?? ['<html><body>Not found</body></html>'];
      const n = reads[current] = (reads[current] ?? -1) + 1;
      return { html: list[Math.min(n, list.length - 1)]!, title: 'Anna’s Archive', url: current };
    },
    async download(url, savePath, onProgress) {
      log.push(`download ${url}`);
      onProgress(file.length / 2, file.length);
      fs.writeFileSync(savePath, file);
      onProgress(file.length, file.length);
      return { ok: true };
    },
    close() { log.push('close'); },
  };
}

const slept: number[] = [];
const timings: AnnasTimings = { pageTimeoutMs: 50, pollMs: 1, maxWaitSeconds: 120, maxServers: 6, sleep: async ms => { slept.push(ms); } };

test('a waitlist page is waited out in full, then the file is saved, verified and named', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'annas-dl-'));
  const origin = 'https://annas.example';
  const log: string[] = [];
  const statuses: AnnasDownloadStatus[] = [];
  slept.length = 0;
  const service = new AnnasDownloadService(() => fakeDriver({
    [`${origin}/md5/${MD5}`]: [md5Page(MD5)],
    [`${origin}/slow_download/${MD5}/0/0`]: [waitPage(50, FILE_URL), waitPage(50, FILE_URL), readyPage(FILE_URL)],
  }, BOOK, log), timings);
  const result = await service.download({ md5: MD5.toUpperCase(), filename: 'المقدمة.pdf', mirrors: [origin], preference: 'waitlist', targetDirectory: dir, onStatus: s => statuses.push(s) });
  assert.equal(result.success, true, result.error);
  assert.equal(result.md5, MD5);
  assert.equal(path.basename(result.filePath!), 'المقدمة.pdf');
  assert.equal(result.server, 'Slow Partner Server #1');
  assert.ok(slept.includes(50_000), 'the full 50 seconds were waited');
  const waiting = statuses.find(s => s.phase === 'waiting');
  assert.ok(waiting && waiting.phase === 'waiting' && waiting.seconds === 50);
  assert.ok(statuses.indexOf(waiting!) < statuses.findIndex(s => s.phase === 'downloading'), 'no download before the timer ended');
  assert.ok(!log.some(line => line.includes('fast_download')), 'members-only servers are never opened');
  assert.equal(log.at(-1), 'close');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('no-wait preference goes straight to a server without a waitlist; a wrong file is refused and the next server is tried', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'annas-dl-'));
  const origin = 'https://annas.example';
  const log: string[] = [];
  let first = true;
  const base = fakeDriver({
    [`${origin}/md5/${MD5}`]: [md5Page(MD5)],
    [`${origin}/slow_download/${MD5}/0/8`]: [readyPage(FILE_URL)],
    [`${origin}/slow_download/${MD5}/0/9`]: [readyPage(FILE_URL)],
  }, BOOK, log);
  const driver: AnnasPageDriver = {
    ...base,
    async download(url, savePath, onProgress, signal) {
      if (first) { first = false; fs.writeFileSync(savePath, Buffer.from('%PDF-1.7 something else entirely')); return { ok: true }; }
      return base.download(url, savePath, onProgress, signal);
    },
  };
  const statuses: AnnasDownloadStatus[] = [];
  const result = await new AnnasDownloadService(() => driver, timings).download({ md5: MD5, filename: 'book', mirrors: [origin], targetDirectory: dir, onStatus: s => statuses.push(s) });
  assert.equal(result.success, true, result.error);
  assert.equal(result.server, 'Slow Partner Server #10');
  assert.ok(statuses.some(s => s.phase === 'retrying' && s.reason === 'checksum-mismatch'));
  assert.ok(!statuses.some(s => s.phase === 'waiting'));
  assert.deepEqual(fs.readdirSync(dir).filter(name => name.startsWith('.tmp')), [], 'temporary files are removed');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a check page is reported, not solved; a cancel stops the wait', async () => {
  const origin = 'https://annas.example';
  const challenge = new AnnasDownloadService(() => fakeDriver({
    [`${origin}/md5/${MD5}`]: [md5Page(MD5)],
    [`${origin}/slow_download/${MD5}/0/8`]: ['<div class="cf-turnstile"></div>'],
    [`${origin}/slow_download/${MD5}/0/9`]: ['<div class="cf-turnstile"></div>'],
    [`${origin}/slow_download/${MD5}/0/0`]: ['<div class="cf-turnstile"></div>'],
    [`${origin}/slow_download/${MD5}/0/1`]: ['<div class="cf-turnstile"></div>'],
  }, BOOK, []), timings);
  assert.equal((await challenge.download({ md5: MD5, filename: 'b', mirrors: [origin] })).error, 'challenge');

  const controller = new AbortController();
  const cancelling: AnnasTimings = { ...timings, sleep: async ms => { if (ms >= 1000) { controller.abort(); throw new Error('cancelled'); } } };
  const cancelled = await new AnnasDownloadService(() => fakeDriver({
    [`${origin}/md5/${MD5}`]: [md5Page(MD5)],
    [`${origin}/slow_download/${MD5}/0/8`]: [waitPage(30)],
  }, BOOK, []), cancelling).download({ md5: MD5, filename: 'b', mirrors: [origin], signal: controller.signal });
  assert.equal(cancelled.error, 'cancelled');

  assert.equal((await challenge.download({ md5: 'nope', filename: 'b', mirrors: [origin] })).error, 'invalid-md5');
});
