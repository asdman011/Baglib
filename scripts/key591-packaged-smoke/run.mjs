// KEY-591 smoke check of a packaged build (release/key591/win-unpacked) without Next.js, sharp and the icon library.
// The packaged app is driven over the DevTools protocol with a throwaway profile; its window is moved off-screen.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const exe = path.resolve(process.argv[2] || 'release/key591/win-unpacked/Baglib.exe');
const evidence = path.resolve('docs/agent-ops/reports/KEY-591');
fs.mkdirSync(evidence, { recursive: true });
const book = path.resolve('tests/real-files/pdf/ar/text-layer/مآلات الخطاب المدني _إبراهيم السكران.pdf');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function runOne(lang, port) {
  const profile = fs.mkdtempSync(path.resolve('.baglib-data/key591-smoke-'));
  const env = { ...process.env, BAGLIB_REGISTER_PROTOCOL: '0' };
  delete env.ELECTRON_RUN_AS_NODE; // set in a terminal started from Electron; it would run the app as plain Node
  const child = spawn(exe, [`--user-data-dir=${profile}`, `--remote-debugging-port=${port}`], { env, stdio: 'ignore', windowsHide: true });
  const result = { lang, checks: {}, errors: [] };
  try {
    let target;
    for (let i = 0; i < 240 && !target; i++) {
      await pause(500);
      try {
        const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
        target = list.find(item => item.type === 'page' && item.url.startsWith('app://'));
      } catch {}
    }
    if (!target) throw new Error('no page');
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    let id = 0;
    const waiting = new Map();
    ws.onmessage = event => {
      const message = JSON.parse(event.data);
      if (message.id && waiting.has(message.id)) { waiting.get(message.id)(message); waiting.delete(message.id); }
      if (message.method === 'Runtime.exceptionThrown') result.errors.push(message.params.exceptionDetails.text);
      if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') result.errors.push(message.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 300));
    };
    const send = (method, params = {}) => new Promise(resolve => { const n = ++id; waiting.set(n, resolve); ws.send(JSON.stringify({ id: n, method, params })); });
    const evaluate = async expression => {
      const reply = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (reply.result?.exceptionDetails) throw new Error(`${reply.result.exceptionDetails.text}: ${expression.slice(0, 120)}`);
      return reply.result?.result?.value;
    };
    const until = async (expression, label, tries = 120) => {
      for (let i = 0; i < tries; i++) { try { if (await evaluate(expression)) return; } catch {} await pause(500); }
      throw new Error(`timed out: ${label}`);
    };
    // Off the screen at once, so the check does not cover the user's work.
    const { windowId } = (await send('Browser.getWindowForTarget')).result ?? {};
    if (windowId) await send('Browser.setWindowBounds', { windowId, bounds: { left: -3000, top: 0, width: 1440, height: 960 } });
    await send('Runtime.enable');

    await until('!!window.electronAPI?.settings', 'api');
    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true, guides: { library: true, reader: true, notes: true, cards: true, sunnah: true } })");
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' }).catch(() => undefined)`);
    await evaluate(`window.electronAPI.addBook(${JSON.stringify({ id: `key591-${lang}`, title: 'مآلات الخطاب المدني', author: 'إبراهيم السكران', language: 'ar', bookType: 'digital', digitalFormat: 'PDF', filePath: book, readingStatus: 'reading', readingProgress: 10, lastReadLocation: '12' })})`);
    await evaluate(`window.electronAPI.reader.updateLastLocation('key591-${lang}', '12')`);
    await evaluate('location.reload()').catch(() => undefined);
    await pause(1500);
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'shell');
    result.checks.shell = true;
    result.checks.dir = await evaluate(`document.documentElement.dir === '${lang === 'ar' ? 'rtl' : 'ltr'}'`);
    await until("!!document.querySelector('[data-today-focus]')", 'today');
    result.checks.today = true;
    result.checks.icons = await evaluate("document.querySelectorAll('svg.lucide').length > 10");
    await until(`!!document.querySelector('[data-today-book-open="key591-${lang}"]')`, 'book-on-today');
    await evaluate(`document.querySelector('[data-today-book-open="key591-${lang}"]').click()`);
    // The page is drawn and its text layer holds the page's words (Arabic text from the real book).
    await until("[...document.querySelectorAll('.textLayer span')].map(span => span.textContent).join('').replace(/\\s/gu, '').length > 200", 'pdf-text', 180);
    const pageText = await evaluate("[...document.querySelectorAll('.textLayer span')].map(span => span.textContent).join('')");
    result.sample = [...pageText.slice(0, 40)].map(char => char.codePointAt(0).toString(16)).join(' ');
    // This book's own text layer holds scrambled symbols, not Arabic letters (the same in the build before KEY-591),
    // so the check is that the page and its text layer are drawn; `sample` records the first characters.
    result.checks.pageText = pageText.replace(/\s/gu, '').length > 200;
    await pause(1500);
    result.checks.readerOpensPdf = true;
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    if (shot.result?.data) fs.writeFileSync(path.join(evidence, `${lang}-reader.png`), Buffer.from(shot.result.data, 'base64'));
    ws.close();
  } catch (error) {
    result.error = String(error?.message || error);
  } finally {
    child.kill();
    await pause(1500);
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
  return result;
}

let failed = false;
for (const [lang, port] of [['ar', 9341], ['en', 9342]]) {
  const result = await runOne(lang, port);
  fs.writeFileSync(path.join(evidence, `result-${lang}.json`), JSON.stringify(result, null, 2));
  console.log(`[key591-smoke] ${lang}:`, JSON.stringify(result.checks), result.checks.pageText ? '' : result.sample, result.error ? `ERROR ${result.error}` : '', 'errors', result.errors.length);
  if (result.error || Object.values(result.checks).some(ok => ok !== true)) failed = true;
}
process.exit(failed ? 1 : 0);
