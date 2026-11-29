// KEY-155: read aloud in the reader, with Pocket TTS, on copies of real PDF and EPUB books. Needs the dev server on port 3000.
// The window is muted and off-screen. Pocket TTS runs from its cached model; nothing is downloaded (HF_HUB_OFFLINE).
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import electron from 'electron';

const data = path.resolve('.baglib-data');
const directory = fs.mkdtempSync(path.join(data, 'KEY-155-live-'));
const evidence = path.join(data, 'KEY-155-evidence');
fs.mkdirSync(evidence, { recursive: true });
const real = path.resolve('tests/real-files');
const find = (folder, part) => path.join(real, folder, fs.readdirSync(path.join(real, folder)).find(name => name.includes(part)));
const books = [
  { id: 'en-pdf', title: 'KEY155 lyrics', format: 'PDF', language: 'en', from: find('pdf/en/text-layer', 'lyrics') },
  { id: 'en-epub', title: 'KEY155 police', format: 'EPUB', language: 'en', from: find('epub/en', 'Feminists') },
  { id: 'ar-pdf', title: 'KEY155 عزام', format: 'PDF', language: 'ar', from: find('pdf/ar/text-layer', 'الدفاع') },
  { id: 'scan', title: 'KEY155 مصور', format: 'PDF', language: 'ar', from: find('pdf/ar/scanned-image-only', 'تهافت') },
  { id: 'big-pdf', title: 'KEY155 magazine', format: 'PDF', language: 'en', from: find('pdf/en/text-layer', 'New Scientist') },
];
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
for (const book of books) {
  book.sha = hash(book.from);
  book.file = path.join(directory, book.id + path.extname(book.from));
  fs.copyFileSync(book.from, book.file);
}
fs.writeFileSync(path.join(directory, 'books.json'), JSON.stringify(books));
const engines = () => execFileSync('powershell', ['-NoProfile', '-Command', "@(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'pocket_tts|pocket-tts' -and $_.Name -ne 'powershell.exe' }).Count"], { windowsHide: true }).toString().trim();
const before = engines();
const env = { ...process.env, BAGLIB_DATA_DIR: directory, BAGLIB_KEY155_DIR: directory, BAGLIB_KEY155_EVIDENCE: evidence, HF_HUB_OFFLINE: '1' };
delete env.ELECTRON_RUN_AS_NODE;
let code = await new Promise(resolve => {
  const child = spawn(electron, ['scripts/read-aloud-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion', '--autoplay-policy=no-user-gesture-required'], { env, stdio: 'inherit', windowsHide: true });
  const timeout = setTimeout(() => child.kill(), 540000);
  child.once('exit', value => { clearTimeout(timeout); resolve(value ?? 1); });
});
await new Promise(resolve => setTimeout(resolve, 2500));
const after = engines();
for (const book of books) if (hash(book.from) !== book.sha) { console.error('changed', book.from); code = 1; }
if (after !== before) { console.error(`engine processes left: ${before} before, ${after} after`); code = 1; }
const resolved = path.resolve(directory);
assert.equal(path.dirname(resolved), data);
assert.ok(path.basename(resolved).startsWith('KEY-155-live-'));
try { fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (error) { console.error(String(error)); }
console.log(JSON.stringify({ code, enginesBefore: before, enginesAfter: after, profileDeleted: !fs.existsSync(resolved) }));
process.exit(code);
