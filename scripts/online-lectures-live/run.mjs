// KEY-835 live run: a real playlist of YouTube as lectures, from the page the installed app has (app://-/). It needs the internet. Off-screen, throwaway profile.
// Run: node scripts/online-lectures-live/run.mjs en   (or ar; add "dark", "narrow"; "served" takes the pages from http://localhost:3000, as in development)
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import electron from 'electron';

const data = path.resolve('.baglib-data'), evidence = path.join(data, 'online-lectures-evidence');
fs.mkdirSync(evidence, { recursive: true });
const lang = process.argv.includes('ar') ? 'ar' : 'en', ar = lang === 'ar';
const directory = fs.mkdtempSync(path.join(data, 'online-lectures-live-'));
const time = seconds => `00:0${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')},000`;
fs.writeFileSync(path.join(directory, 'said.srt'), Array.from({ length: 40 }, (_, n) => `${n + 1}\n${time(n * 5)} --> ${time(n * 5 + 5)}\n${ar ? 'الجملة' : 'Sentence'} ${n + 1}\n`).join('\n'));
const env = { ...process.env, BAGLIB_DATA_DIR: directory, BAGLIB_ONLINE_DIR: directory, BAGLIB_ONLINE_EVIDENCE: evidence, BAGLIB_ONLINE_ARGS: JSON.stringify({ lang, dark: process.argv.includes('dark'), narrow: process.argv.includes('narrow'), served: process.argv.includes('served') }), BAGLIB_RENDERER: 'export' };
delete env.ELECTRON_RUN_AS_NODE;
const code = await new Promise(resolve => {
  const child = spawn(electron, ['scripts/online-lectures-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion', '--mute-audio'], { env, stdio: 'inherit', windowsHide: true });
  const limit = setTimeout(() => { console.log('FAIL the run took too long'); spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); }, 140_000);
  child.once('exit', value => { clearTimeout(limit); resolve(value ?? 1); });
});
assert.equal(path.dirname(path.resolve(directory)), data);
try { fs.rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (error) { console.error(String(error)); }
process.exit(code);
