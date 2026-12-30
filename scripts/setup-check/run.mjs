// KEY-981: opens an installed copy (or win-unpacked) in Arabic and English with a throwaway profile and looks at every
// part: every place of the launcher, the books of this version, what says "Coming soon", and the tools that came with it.
// Usage: node scripts/setup-check/run.mjs <Baglib.exe> <folder for the pictures>
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const exe = path.resolve(process.argv[2]), out = path.resolve(process.argv[3] || '.baglib-data/setup-evidence');
fs.mkdirSync(out, { recursive: true });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const real = folder => path.resolve('tests/real-files', folder);
const first = (folder, type) => { const found = fs.existsSync(real(folder)) ? fs.readdirSync(real(folder)).find(name => type.test(name)) : null; return found ? path.join(real(folder), found) : null; };

async function open(lang, port, profile) {
  const env = { ...process.env, BAGLIB_REGISTER_PROTOCOL: '0', PATH: 'C:\\Windows\\System32;C:\\Windows' };
  delete env.Path; delete env.ELECTRON_RUN_AS_NODE; delete env.BAGLIB_EDITION;
  const child = spawn(exe, [`--user-data-dir=${profile}`, `--remote-debugging-port=${port}`], { env, stdio: 'ignore', windowsHide: true });
  let target;
  for (let i = 0; i < 240 && !target; i++) { await pause(250); try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(item => item.type === 'page' && item.url.startsWith('app://')); } catch {} }
  if (!target) { child.kill(); throw new Error('no page'); }
  const ws = new WebSocket(target.webSocketDebuggerUrl), waiting = new Map(), errors = [];
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0;
  ws.onmessage = event => {
    const message = JSON.parse(event.data);
    if (waiting.has(message.id)) { waiting.get(message.id)(message); waiting.delete(message.id); }
    if (message.method === 'Runtime.exceptionThrown') errors.push((message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text).slice(0, 300));
  };
  const send = (method, params = {}, ms = 240000) => new Promise(resolve => { const n = ++id; waiting.set(n, resolve); ws.send(JSON.stringify({ id: n, method, params })); setTimeout(() => { if (waiting.delete(n)) resolve({ timedOut: true }); }, ms); });
  const ev = async expression => {
    const reply = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (reply.timedOut) throw new Error(`no answer: ${expression.slice(0, 100)}`);
    if (reply.result?.exceptionDetails) throw new Error((reply.result.exceptionDetails.exception?.description || reply.result.exceptionDetails.text).slice(0, 300));
    return reply.result?.result?.value;
  };
  const until = async (expression, label, seconds = 40) => { for (let i = 0; i < seconds * 4; i++) { try { if (await ev(expression)) return true; } catch {} await pause(250); } throw new Error(`waited in vain: ${label}`); };
  const { windowId } = (await send('Browser.getWindowForTarget')).result ?? {};
  if (windowId) await send('Browser.setWindowBounds', { windowId, bounds: { left: -4000, top: 0, width: 1440, height: 900 } });
  await send('Runtime.enable');
  const shot = async name => { const made = await send('Page.captureScreenshot', { format: 'png' }, 30000); if (made.result?.data) fs.writeFileSync(path.join(out, `${lang}-${name}.png`), Buffer.from(made.result.data, 'base64')); };
  return { child, ws, ev, until, shot, errors, send };
}

async function run(lang, port) {
  const profile = path.resolve(`.baglib-data/setup-check-${lang}`), result = { lang, ok: {}, bad: {}, notes: {} };
  fs.rmSync(profile, { recursive: true, force: true });
  let app;
  const check = async (name, work) => { if (process.env.ONLY && !name.includes(process.env.ONLY)) return; const began = Date.now(); try { const said = await work(); if (said === false) result.bad[name] = 'no'; else result.ok[name] = `${typeof said === 'string' || typeof said === 'number' ? said : 'yes'} (${((Date.now() - began) / 1000).toFixed(1)}s)`; } catch (error) { result.bad[name] = String(error?.message || error).slice(0, 300); } };
  try {
    app = await open(lang, port, profile);
    const { ev, until, shot } = app;
    await until('!!window.electronAPI?.settings && !!document.querySelector("[data-app-shell], [data-welcome]")', 'the app');
    await check('welcome', async () => { await until('!!document.querySelector("[data-welcome]")', 'the first start', 15); await shot('00-welcome'); });
    await ev(`localStorage.setItem('baglib-lang','${lang}'); localStorage.setItem('baglib-theme','${lang === 'ar' ? 'dark' : 'light'}'); window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true, guides: { library: true, reader: true, notes: true, cards: true, sunnah: true } })`);
    await ev(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' }).catch(() => undefined)`);
    await ev('location.reload()').catch(() => undefined); await pause(1500);
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-launcher]')`, 'the window');
    await check('direction', () => ev(`document.documentElement.dir === '${lang === 'ar' ? 'rtl' : 'ltr'}'`));
    const go = async place => { await ev(`(() => { const b = document.querySelector('[data-nav-item="${place}"]'); if (b) return b.click(); document.querySelector('[data-app-launcher]').click(); setTimeout(() => document.querySelector('[data-app-launcher-panel] [data-nav-item="${place}"]')?.click(), 250); })()`); await pause(900); };

    await check('parts', async () => {
      const parts = JSON.parse(await ev(`window.electronAPI.features.list('${lang}').then(list => JSON.stringify(list))`));
      result.notes.parts = parts.map(part => `${part.id}:${part.soon ? 'soon' : part.phase ?? (part.installed ? 'installed' : part.state ?? '?')}`).join(' ');
      return parts.filter(part => part.soon).map(part => part.id).join() === 'transcription' ? result.notes.parts : false;
    });
    await check('speech to text stays off', () => ev(`window.electronAPI.addons.setEnabled('transcription', true).catch(() => 0).then(() => window.electronAPI.addons.list()).then(list => !JSON.stringify(list).match(/"id":"transcription"[^}]*"enabled":true/))`));

    // Quran
    await check('Quran books', async () => {
      await until(`window.electronAPI.quran.library({ view: 'installed' }).then(r => r.ok && r.data.installed.length > 0 && !r.data.jobs.some(job => ['queued','downloading','installing','awaiting-download'].includes(job.state)))`, 'the Quran books', 240);
      const library = JSON.parse(await ev(`window.electronAPI.quran.library({ view: 'installed' }).then(r => JSON.stringify({ installed: r.data.installed.map(p => p.resource.id), failed: r.data.jobs.filter(j => j.state === 'failed').map(j => j.resourceId + ' ' + j.error) }))`));
      const extra = JSON.parse(fs.readFileSync(path.join(path.dirname(exe), 'resources/quran/extra/packs/packs.json'), 'utf8')).map(item => item.id), missing = extra.filter(item => !library.installed.includes(item));
      result.notes.quran = { installed: library.installed.length, failed: library.failed, missing };
      return missing.length || library.failed.length ? false : `${library.installed.length} books`;
    });
    await check('Quran page', async () => { await go('quran'); await until(`document.querySelectorAll('[data-aya]').length > 20`, 'the ayat', 60); await pause(1500); await shot('01-quran'); });

    // Sunnah
    await check('Sunnah books', async () => {
      await go('sunnah'); await until(`!!document.querySelector('.sunnah-bar-name select option')`, 'the books', 60); await pause(1500); await shot('02-sunnah');
      const list = JSON.parse(await ev(`JSON.stringify([...document.querySelectorAll('.sunnah-bar-name select option')].map(o => [o.value, o.disabled]))`));
      result.notes.sunnah = list.map(([name, off]) => name + (off ? ' (soon)' : '')).join(', ');
      return list.filter(([, off]) => !off).map(([name]) => name).join() === 'Bukhari,Muslim' && list.filter(([, off]) => off).length === 11 ? result.notes.sunnah : false;
    });
    await check('Sunnah search and commentary', async () => {
      const said = JSON.parse(await ev(`(async () => { const api = window.electronAPI.sunnah; const found = await api.search({ text: 'إنما الأعمال بالنيات' }); const list = found.ok ? (Array.isArray(found.data) ? found.data : found.data.hits || found.data.hadiths || []) : []; const chapters = await Promise.all([api.chapter('Bukhari', 1), api.chapter('Muslim', 1)]); const id = chapters[0].data?.hadiths?.find(h => h.researchId !== undefined)?.researchId; const research = await api.research(id); return JSON.stringify({ hits: list.length, first: chapters.map(c => c.ok ? c.data.hadiths.length : c.error), research: research.ok || research.error }); })()`));
      return said.hits > 0 && said.first.every(n => n > 0) && said.research === true ? JSON.stringify(said) : Promise.reject(new Error(JSON.stringify(said)));
    });

    // Poetry
    await check('Poetry unpacks', async () => {
      await go('bayan'); await until('!!document.querySelector("[data-bayan-import-bundled]")', 'the button', 30); await shot('03-poetry-before');
      await ev(`document.querySelector('[data-bayan-import-bundled]').click()`);
      await until(`window.electronAPI.poetry.status().then(r => r.ok && r.data.phase === 'ready')`, 'the poems', 120); await until(`document.querySelectorAll('[data-bayan-view] article').length > 0`, 'the list', 40); await pause(800); await shot('04-poetry');
    });
    await check('Poetry eras', async () => {
      const facets = JSON.parse(await ev(`window.electronAPI.poetry.facets('ar').then(r => JSON.stringify(r.data.eras))`)); result.notes.eras = facets;
      const found = JSON.parse(await ev(`Promise.all(['قفا نبك', 'الخيل والليل', 'أمن أم أوفى'].map(text => window.electronAPI.poetry.search({ text, language: 'ar' }).then(r => r.ok ? (r.data.items ?? r.data.poems ?? r.data).length ?? 0 : r.error))).then(list => JSON.stringify(list))`));
      return facets.length === 4 ? `${facets.join(', ')}; ${JSON.stringify(found)}` : false;
    });
    await check('Poetry says coming soon', async () => {
      await ev(`document.querySelector('[data-bayan-filter-open]').click()`);
      await until(`document.querySelectorAll('select option[disabled]').length > 0`, 'the eras', 8); await shot('05-poetry-eras');
      return ev(`[...document.querySelectorAll('select option[disabled]')].map(o => o.textContent).join(', ')`);
    });

    // The rest of the places
    const places = JSON.parse(await ev(`(async () => { if (!document.querySelector('[data-app-launcher-panel="open"]')) document.querySelector('[data-app-launcher]').click(); await new Promise(r => setTimeout(r, 400)); const list = [...document.querySelectorAll('[data-app-launcher-panel] [data-nav-item]')].map(b => b.dataset.navItem); document.querySelector('[data-app-launcher]').click(); return JSON.stringify([...new Set(list)]); })()`));
    result.notes.places = places.join(' ');
    let n = 6;
    if (!process.env.ONLY) for (const place of places) await check(`place ${place}`, async () => {
      const before = app.errors.length; await go(place); await pause(1200); await shot(`${String(n++).padStart(2, '0')}-${place}`);
      const text = await ev('document.body.innerText'); if (/Something went wrong|حدث خطأ غير متوقع/u.test(text)) throw new Error('the screen says that something went wrong');
      if (app.errors.length > before) throw new Error(app.errors.slice(before).join(' | ')); await ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    });

    // A lecture, an EPUB book and the first book, from the real files
    await check('a lecture, and speech to text coming soon', async () => {
      const video = first(`video/${lang}`, /mp4$/u); await ev(`window.electronAPI.lectures.addPaths(${JSON.stringify([video])})`);
      await ev('location.reload()').catch(() => undefined); await pause(1500); await until(`!!document.querySelector('[data-app-launcher]')`, 'the window'); await go('lectures');
      await until(`!!document.querySelector('[data-lecture-select]')`, 'its card', 15); await ev(`document.querySelector('[data-lecture-select]').click()`); await pause(2500); await shot('30-lecture');
      return ev(`[...document.querySelectorAll('button[disabled]')].map(b => b.textContent.trim()).filter(text => /Coming soon|\u0642\u0631\u064a\u0628\u064b\u0627/.test(text)).join(' | ') || false`);
    });
    await check('an EPUB book', async () => {
      const file = first('epub/en', /epub$/u); await ev(`window.electronAPI.addBook(${JSON.stringify({ id: `epub-${lang}`, title: 'EPUB check', author: 'x', language: 'en', bookType: 'digital', digitalFormat: 'EPUB', filePath: file, readingStatus: 'reading', readingProgress: 5 })})`);
      await ev('location.reload()').catch(() => undefined); await pause(1500); await until(`!!document.querySelector('[data-app-launcher]')`, 'the window'); await go('dashboard');
      await until(`!!document.querySelector('[data-today-book-open="epub-${lang}"]')`, 'the book on Home', 15); await ev(`document.querySelector('[data-today-book-open="epub-${lang}"]').click()`); await pause(6000); await shot('31-epub');
      return ev(`document.body.innerText.length > 150 || !!document.querySelector('iframe, foliate-view')`);
    });

    // What came with it: PDF tools and OCR, with nothing else on the computer to help
    await check('PDF tools', async () => JSON.stringify(JSON.parse(await ev('window.electronAPI.pdfEditor.engineStatus().then(v => JSON.stringify(v))'))).slice(0, 200));
    await check('OCR engines', async () => { const list = JSON.parse(await ev('window.electronAPI.ocrGetEngines().then(v => JSON.stringify(v))')); return list.map(e => `${e.id}:${e.runtimeReady && e.isDownloaded}`).join(' '); });
    await check('modesty blur', async () => JSON.stringify(JSON.parse(await ev('window.electronAPI.modesty.status().then(v => JSON.stringify(v))'))).slice(0, 200));
    await check('Add-ons in the settings', async () => {
      await ev(`window.electronAPI.settingsWindow.open({ section: 'features', panel: 'features' })`); await pause(2500);
      const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(item => item.url.includes('widget=settings')); if (!page) return false;
      const ws = new WebSocket(page.webSocketDebuggerUrl), waiting = new Map(); let n = 0; await new Promise(resolve => { ws.onopen = resolve; });
      ws.onmessage = event => { const m = JSON.parse(event.data); waiting.get(m.id)?.(m.result); };
      const ask = (method, params = {}) => new Promise(resolve => { waiting.set(++n, resolve); ws.send(JSON.stringify({ id: n, method, params })); });
      const say = async expression => (await ask('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }))?.result?.value;
      const { windowId } = await ask('Browser.getWindowForTarget') ?? {}; if (windowId) await ask('Browser.setWindowBounds', { windowId, bounds: { left: -4000, top: 0 } });
      for (let i = 0; i < 40 && !await say(`!!document.querySelector('[data-addon-card]')`); i++) await pause(250);
      await say(`document.querySelector('[data-addon-state="soon"]')?.scrollIntoView({ block: 'center' })`); await pause(500);
      const picture = await ask('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(out, `${lang}-32-addons.png`), Buffer.from(picture.data, 'base64'));
      if (fs.existsSync('docs/design/tools/controls.js')) fs.writeFileSync(path.join(out, `${lang}-32-addons.controls.json`), await say(fs.readFileSync('docs/design/tools/controls.js', 'utf8')));
      const said = await say(`[...document.querySelectorAll('[data-addon-card]')].map(c => c.dataset.addonCard + ':' + (c.querySelector('[data-addon-state]') ?? c).dataset.addonState).join(' ')`); ws.close(); return said || false;
    });
    result.errors = [...new Set(app.errors)];
  } catch (error) { result.bad.run = String(error?.message || error); }
  finally {
    app?.ws.close(); app?.child.kill(); await pause(2000);
    if (!process.env.KEEP) fs.rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 500 });
  }
  fs.writeFileSync(path.join(out, `${lang}.json`), JSON.stringify(result, null, 2));
  return result;
}

const results = await Promise.all([['ar', 9471], ['en', 9472]].map(([lang, port]) => run(lang, port)));
for (const { lang, ok, bad, errors } of results) { console.log(`== ${lang}: ${Object.keys(ok).length} fine, ${Object.keys(bad).length} not`); console.log(JSON.stringify(bad, null, 1), 'errors', JSON.stringify(errors)); }
process.exit(results.every(result => !Object.keys(result.bad).length) ? 0 : 1);
