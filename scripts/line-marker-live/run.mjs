// KEY-822 live run: the drawn highlighter on real scans and on a book with text. Off-screen, throwaway profile, copies of
// real files, the built page. Run: node scripts/line-marker-live/run.mjs en   (or ar; add "dark", "narrow")
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import electron from 'electron';

const data = path.resolve('.baglib-data'), evidence = path.join(data, 'line-marker-evidence');
fs.mkdirSync(evidence, { recursive: true });
const find = (folder, part) => { const at = path.resolve('tests/real-files', folder); return path.join(at, fs.readdirSync(at).find(name => name.endsWith('.pdf') && name.includes(part))); };
const lang = process.argv.includes('ar') ? 'ar' : 'en';
const directory = fs.mkdtempSync(path.join(data, 'line-marker-live-'));
const files = { scan: find('pdf/ar/scanned-image-only', 'تهافت'), text: lang === 'ar' ? find('pdf/ar/text-layer', 'مآلات') : find('pdf/en/text-layer', 'lyrics') };
for (const [key, file] of Object.entries(files)) { files[key] = path.join(directory, key + '.pdf'); fs.copyFileSync(file, files[key]); }
fs.writeFileSync(path.join(directory, 'files.json'), JSON.stringify(files));
const env = { ...process.env, BAGLIB_DATA_DIR: directory, BAGLIB_MARKER_DIR: directory, BAGLIB_MARKER_EVIDENCE: evidence, BAGLIB_MARKER_ARGS: JSON.stringify({ lang, dark: process.argv.includes('dark'), narrow: process.argv.includes('narrow') }), BAGLIB_REGISTER_PROTOCOL: '0', BAGLIB_RENDERER: 'export' };
delete env.ELECTRON_RUN_AS_NODE;
const code = await new Promise(resolve => {
  const child = spawn(electron, ['scripts/line-marker-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion'], { env, stdio: 'inherit', windowsHide: true });
  const limit = setTimeout(() => { console.log('FAIL the run took too long'); spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); }, 110_000);
  child.once('exit', value => { clearTimeout(limit); resolve(value ?? 1); });
});
assert.equal(path.dirname(path.resolve(directory)), data);
try { fs.rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (error) { console.error(String(error)); }
process.exit(code);
