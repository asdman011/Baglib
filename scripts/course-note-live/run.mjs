// KEY-824 live run: the note box beside a course page, against a small local stand-in (no account, no network).
// Run: node scripts/course-note-live/run.mjs en   (or ar; add "dark", "narrow"). BAGLIB_COURSE_BEFORE=<older build> only takes a picture.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import electron from 'electron';

const data = path.resolve('.baglib-data'), evidence = path.join(data, 'course-note-evidence');
fs.mkdirSync(evidence, { recursive: true });
const directory = fs.mkdtempSync(path.join(data, 'course-note-live-'));
const env = { ...process.env, BAGLIB_DATA_DIR: directory, BAGLIB_COURSE_DIR: directory, BAGLIB_COURSE_EVIDENCE: evidence, BAGLIB_COURSE_ARGS: JSON.stringify({ lang: process.argv.includes('ar') ? 'ar' : 'en', dark: process.argv.includes('dark'), narrow: process.argv.includes('narrow') }), BAGLIB_RENDERER: 'export' };
delete env.ELECTRON_RUN_AS_NODE;
const code = await new Promise(resolve => {
  const child = spawn(electron, ['scripts/course-note-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion', '--mute-audio'], { env, stdio: 'inherit', windowsHide: true });
  const limit = setTimeout(() => { console.log('FAIL the run took too long'); spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); }, 80_000);
  child.once('exit', value => { clearTimeout(limit); resolve(value ?? 1); });
});
assert.equal(path.dirname(path.resolve(directory)), data);
try { fs.rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (error) { console.error(String(error)); }
process.exit(code);
