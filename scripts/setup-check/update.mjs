// KEY-982: does a person's work stay when the setup is run over an installed copy? Run "write", install again, run "read".
// Usage: node scripts/setup-check/update.mjs <write|read> <Baglib.exe> <profile folder>
import path from 'node:path';
import { spawn } from 'node:child_process';

const [mode, exe, profile] = [process.argv[2], path.resolve(process.argv[3]), path.resolve(process.argv[4])];
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const env = { ...process.env, BAGLIB_REGISTER_PROTOCOL: '0' }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(exe, [`--user-data-dir=${profile}`, '--remote-debugging-port=9481'], { env, stdio: 'ignore', windowsHide: true });
let code = 1;
try {
  let target;
  for (let i = 0; i < 160 && !target; i++) { await pause(250); try { target = (await (await fetch('http://127.0.0.1:9481/json')).json()).find(item => item.type === 'page' && item.url.startsWith('app://')); } catch {} }
  const ws = new WebSocket(target.webSocketDebuggerUrl), waiting = new Map(); let n = 0; await new Promise(resolve => { ws.onopen = resolve; });
  ws.onmessage = event => { const m = JSON.parse(event.data); waiting.get(m.id)?.(m.result); };
  const ask = (method, params = {}) => new Promise(resolve => { waiting.set(++n, resolve); ws.send(JSON.stringify({ id: n, method, params })); });
  const ev = async expression => { const r = await ask('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; };
  const { windowId } = await ask('Browser.getWindowForTarget') ?? {}; if (windowId) await ask('Browser.setWindowBounds', { windowId, bounds: { left: -4000, top: 0 } });
  for (let i = 0; i < 80 && !await ev('!!window.electronAPI?.settings'); i++) await pause(250);
  if (mode === 'write') {
    await ev(`(async () => { const api = window.electronAPI;
      await api.addBook({ id: 'update-book', title: 'كتاب قبل التحديث', author: 'x', language: 'ar', bookType: 'physical', readingStatus: 'reading', readingProgress: 42 });
await api.studyNotes.save({ title: 'ملاحظة قبل التحديث', content: 'نصها', aliases: [], tags: [] });
      await api.settings.set('onboarding.v1', { seen: true, introDone: true, mark: 'update' }); })()`);
  }
  const library = await ev('window.electronAPI.getAllBooks().then(v => JSON.stringify(v))'), notes = await ev('window.electronAPI.studyNotes.list().then(v => JSON.stringify(v))');
  const said = { book: library.includes('كتاب قبل التحديث') && library.includes('42'), note: notes.includes('ملاحظة قبل التحديث'), setting: (await ev(`window.electronAPI.settings.get('onboarding.v1').then(v => JSON.stringify(v))`)).includes('update') };
  console.log(mode, await ev('window.electronAPI.getSystemInfo().then(v => v.version)'), JSON.stringify(said)); code = Object.values(said).every(Boolean) ? 0 : 1;
  void ask('Browser.close'); await Promise.race([new Promise(resolve => child.on('exit', resolve)), pause(8000)]);
} catch (error) { console.log(mode, String(error?.message || error)); } finally { child.kill(); }
process.exit(code);
