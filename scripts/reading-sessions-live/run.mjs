// KEY-499: reading sessions, with a start, an end and the pages really turned. Needs the dev server on port 3000.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';

const data = path.resolve('.baglib-data');
const directory = fs.mkdtempSync(path.join(data, 'KEY-499-live-'));
const real = path.resolve('tests/real-files');
const copy = (folder, part, name) => { const from = path.join(real, folder, fs.readdirSync(path.join(real, folder)).find(file => file.includes(part))); fs.copyFileSync(from, path.join(directory, name)); };
copy('pdf/en/text-layer', 'lyrics', 'book.pdf');
copy('epub/en', 'Feminists', 'book.epub');
const env = { ...process.env, BAGLIB_DATA_DIR: directory, BAGLIB_KEY499_DIR: directory };
delete env.ELECTRON_RUN_AS_NODE;
const code = await new Promise(resolve => {
  const child = spawn(electron, ['scripts/reading-sessions-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion'], { env, stdio: 'inherit', windowsHide: true });
  const timeout = setTimeout(() => child.kill(), 150000);
  child.once('exit', value => { clearTimeout(timeout); resolve(value ?? 1); });
});
const resolved = path.resolve(directory);
assert.equal(path.dirname(resolved), data);
assert.ok(path.basename(resolved).startsWith('KEY-499-live-'));
try { fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (error) { console.error(String(error)); }
console.log(JSON.stringify({ code, profileDeleted: !fs.existsSync(resolved) }));
process.exit(code);
