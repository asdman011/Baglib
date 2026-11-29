// KEY-202: redaction outside the pages, words and expressions, signed files, mixed stamps, on copies of real files.
// Needs the dev server on port 3000 and the local PDF engine.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import electron from 'electron';

const data = path.resolve('.baglib-data');
const directory = fs.mkdtempSync(path.join(data, 'KEY-202-live-'));
const evidence = path.join(data, 'KEY-202-evidence');
fs.mkdirSync(evidence, { recursive: true });
const real = path.resolve('tests/real-files');
const find = (folder, part) => path.join(real, folder, fs.readdirSync(path.join(real, folder)).find(name => name.includes(part)));
const books = [
  { id: 'lyrics', title: 'KEY202 lyrics', from: find('pdf/en/text-layer', 'lyrics') },
  { id: 'azzam', title: 'KEY202 عزام', from: find('pdf/ar/text-layer', 'الدفاع') },
  { id: 'magazine', title: 'KEY202 magazine', from: find('pdf/en/text-layer', 'New Scientist') },
  { id: 'signed', title: 'KEY202 signed موقع', from: find('pdf/ar/text-layer', 'الدفاع') },
];
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
for (const book of books) { book.sha = hash(book.from); book.file = path.join(directory, book.id + '.pdf'); fs.copyFileSync(book.from, book.file); }
fs.writeFileSync(path.join(directory, 'books.json'), JSON.stringify(books));
const env = { ...process.env, BAGLIB_DATA_DIR: directory, BAGLIB_KEY202_DIR: directory, BAGLIB_KEY202_EVIDENCE: evidence };
delete env.ELECTRON_RUN_AS_NODE;
let code = await new Promise(resolve => {
  const child = spawn(electron, ['scripts/pdf-redact-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion'], { env, stdio: 'inherit', windowsHide: true });
  const timeout = setTimeout(() => spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }), 540000);
  child.once('exit', value => { clearTimeout(timeout); resolve(value ?? 1); });
});
for (const book of books) if (hash(book.from) !== book.sha) { console.error('changed', book.from); code = 1; }
const resolved = path.resolve(directory);
assert.equal(path.dirname(resolved), data);
assert.ok(path.basename(resolved).startsWith('KEY-202-live-'));
try { fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (error) { console.error(String(error)); }
console.log(JSON.stringify({ code, profileDeleted: !fs.existsSync(resolved) }));
process.exit(code);
