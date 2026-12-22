// KEY-461 check of the packaged build against the real coursera.org (no sign-in): the Coursera tab opens the real site.
// The packaged app is driven over the DevTools protocol with a throwaway profile; its window is moved off-screen.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const exe = path.resolve(process.argv[2] || 'release/key591/win-unpacked/Baglib.exe');
const evidence = path.resolve('docs/agent-ops/reports/KEY-461');
fs.mkdirSync(evidence, { recursive: true });
const arBook = path.resolve('tests/real-files/pdf/ar/text-layer/مآلات الخطاب المدني _إبراهيم السكران.pdf');
const enBook = path.resolve('tests/real-files/pdf/en/text-layer/Why lyrics last_ evolution, cognition, and Shakesp.pdf');
const scanned = path.resolve('tests/real-files/pdf/ar/scanned-image-only/تهافت الفلاسفة.pdf');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function runOne(lang, port) {
  // port is also used to list the Coursera page's own target.
  const profile = fs.mkdtempSync(path.resolve('.baglib-data/key461-coursera-'));
  // Only Windows' own folders on PATH, so the app can use nothing but the tools it ships with.
  const env = { ...process.env, BAGLIB_REGISTER_PROTOCOL: '0', PATH: 'C:\\Windows\\System32;C:\\Windows' };
  delete env.Path;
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
    await evaluate('location.reload()').catch(() => undefined);
    await pause(1500);
    await until(`document.documentElement.lang === '${lang}' && !!window.electronAPI?.pdfEditor`, 'shell');
    result.checks.shell = true;
    // PDF tools the Hub offers in the installed app.
    const engine = await evaluate('window.electronAPI.pdfEditor.engineStatus().then(value => JSON.stringify(value))');
    const caps = await evaluate('window.electronAPI.pdfEditor.capabilities().then(value => JSON.stringify(value))');
    result.engine = JSON.parse(engine);
    result.capabilities = JSON.parse(caps);
    // Open the Coursera tab the way a user does: app launcher, then Coursera.
    await until("!!document.querySelector('[data-app-launcher]')", 'launcher');
    await evaluate("document.querySelector('[data-app-launcher]').click()");
    await until("!!document.querySelector('[data-nav-item=\"coursera\"]')", 'nav-item');
    await evaluate("document.querySelector('[data-nav-item=\"coursera\"]').click()");
    await until("!!document.querySelector('[data-coursera-view]')", 'coursera-view');
    result.checks.view = true;
    await until("/coursera\\.org/u.test(document.querySelector('[data-coursera-url]')?.textContent || '')", 'real-site-url', 120);
    await pause(4000);
    result.url = await evaluate("document.querySelector('[data-coursera-url]').textContent");
    result.title = await evaluate("document.querySelector('[data-coursera-title]').textContent");
    result.checks.realSiteLoads = /coursera\.org/u.test(result.url) && result.title.length > 3;
    const toolbar = await evaluate("[...document.querySelectorAll('[data-coursera-view] button')].map(b => b.getAttribute('title') || b.getAttribute('aria-label')).filter(Boolean)");
    result.toolbar = toolbar;
    result.checks.toolbarInLanguage = lang === 'ar' ? toolbar.some(label => /[\u0600-\u06FF]/u.test(label)) : toolbar.every(label => !/[\u0600-\u06FF]/u.test(label));
    // The Coursera page itself (its own web view): content drawn, nothing from BagLib injected.
    const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    const site = list.find(item => item.type === 'page' && /coursera\.org/u.test(item.url));
    result.checks.siteHasOwnView = !!site;
    if (site) {
      const sw = new WebSocket(site.webSocketDebuggerUrl);
      await new Promise((resolve, reject) => { sw.onopen = resolve; sw.onerror = reject; });
      let sid = 0; const sWait = new Map();
      sw.onmessage = event => { const m = JSON.parse(event.data); if (m.id && sWait.has(m.id)) { sWait.get(m.id)(m); sWait.delete(m.id); } };
      const sSend = (method, params = {}) => new Promise(resolve => { const n = ++sid; sWait.set(n, resolve); sw.send(JSON.stringify({ id: n, method, params })); });
      const sEval = async expression => (await sSend('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
      result.site = await sEval("({ text: document.body.innerText.replace(/\\s+/gu, ' ').length, links: document.links.length, baglib: typeof window.electronAPI, sandboxed: typeof window.require })");
      result.checks.siteContent = result.site.text > 500 && result.site.links > 20;
      result.checks.noBaglibInjected = result.site.baglib === 'undefined' && result.site.sandboxed === 'undefined';
      const shot = await sSend('Page.captureScreenshot', { format: 'png' });
      if (shot.result?.data) fs.writeFileSync(path.join(evidence, `${lang}-coursera.png`), Buffer.from(shot.result.data, 'base64'));
      sw.close();
    }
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
for (const [lang, port] of [['ar', 9371], ['en', 9372]]) {
  const result = await runOne(lang, port);
  fs.writeFileSync(path.join(evidence, `result-${lang}.json`), JSON.stringify(result, null, 2));
  console.log(`[key461-coursera] ${lang}:`, JSON.stringify(result.checks), result.url, result.title, JSON.stringify(result.site), result.error ? `ERROR ${result.error}` : '', 'errors', result.errors.length);
  if (result.error || Object.values(result.checks).some(ok => ok !== true)) failed = true;
}
process.exit(failed ? 1 : 0);
