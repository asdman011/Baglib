// See run.mjs. Measures how long the main process is blocked at each Feed / Coursera step, with the user's real
// extensions loaded, and records a CPU profile of the main process so the code that blocks it can be named.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const inspector = require('node:inspector');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_LIVE_DIR), evidence = process.env.BAGLIB_LIVE_EVIDENCE, lang = process.env.BAGLIB_LIVE_LANG;
assert.equal(path.dirname(directory), fs.realpathSync('.baglib-data'));
app.setPath('userData', directory);
// HaramBlur turns on its own debug log when the browser is automated (navigator.webdriver).
if (process.env.BAGLIB_HB_DEBUG === '1') app.commandLine.appendSwitch('enable-automation');
app.setAppPath(path.resolve(__dirname, '../..'));
const stage = process.env.BAGLIB_STAGE || 'seed';
const webContentsAll = () => require('electron').webContents.getAllWebContents().filter(w => !w.isDestroyed());
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const gone = [];
app.on('render-process-gone', (_e, wc, d) => gone.push(`${d.reason} ${wc.getURL().slice(0, 80)}`));
// HaramBlur diagnostics: console lines from extension pages, its offscreen document and content scripts.
const extLog = [];
const keepLine = (where, msg) => { if (/HB|BagLib|haram|offscreen|tfjs|human|nsfw|model|backend|webgl|uncaught|error/i.test(msg)) { extLog.push(`${where} ${msg.slice(0, 300)}`); console.log('EXT-CONSOLE', where, msg.slice(0, 300)); } };
app.on('web-contents-created', (_e, wc) => wc.on('console-message', (event, level, message) => keepLine(`${wc.getType()} ${wc.getURL().slice(0, 70)}`, String(event?.message ?? message ?? ''))));
let lagMax = 0, lagSum = 0, lagLast = Date.now();
setInterval(() => { const now = Date.now(); const l = now - lagLast - 50; if (l > 30) lagSum += l; lagMax = Math.max(lagMax, l); lagLast = now; }, 50).unref();
const takeLag = () => { const v = { maxMs: lagMax, blockedMs: lagSum }; lagMax = 0; lagSum = 0; return v; };
const RAF_METER = "(() => { window.__gapMax = 0; let last = performance.now(); const tick = t => { window.__gapMax = Math.max(window.__gapMax, t - last); last = t; requestAnimationFrame(tick); }; requestAnimationFrame(tick); return true; })()";
const profiler = new inspector.Session();
profiler.connect();
const post = (method, params) => new Promise((resolve, reject) => profiler.post(method, params, (err, res) => (err ? reject(err) : resolve(res))));
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 160)); });
  const until = async (code, label = code, tries = 300) => { for (let i = 0; i < tries; i++) { try { if (await evaluate(code)) return true; } catch {} await pause(200); } throw Error('Timeout: ' + label); };
  const steps = {};
  const step = async (name, fn, settleMs = 4000) => {
    takeLag(); await evaluate('window.__gapMax = 0').catch(() => {});
    await post('Profiler.start');
    const t0 = Date.now();
    let note;
    try { note = await fn(); } catch (error) { note = 'ERR ' + error.message.slice(0, 200); }
    const callMs = Date.now() - t0;
    await pause(settleMs);
    const { profile: stepProfile } = await post('Profiler.stop');
    fs.writeFileSync(path.join(evidence, `step-${lang}-${name.replace(/[^a-z0-9]+/gi, '-')}.cpuprofile`), JSON.stringify(stepProfile));
    steps[name] = { callMs, ...takeLag(), windowFrameGapMs: Math.round(await evaluate('window.__gapMax').catch(() => -1)), note };
    console.log('STEP', lang, name, JSON.stringify(steps[name]));
  };
  (async () => {
    win.setContentSize(1300, 900); win.show();
    await until('!!window.electronAPI?.addBook && !!document.querySelector("[data-app-shell]")', 'boot');
    if (stage === 'seed') {
      await evaluate("window.electronAPI.settings.set('onboarding.v1', {seen: true})");
      await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
      for (const dir of process.env.BAGLIB_EXT_DIRS.split(';')) {
        const added = await evaluate(`window.electronAPI.browserExtensions.addPath(${JSON.stringify(dir)})`);
        console.log('EXT', JSON.stringify(added && (added.error || added.data?.name)));
      }
      await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`);
      for (const url of ['https://feeds.bbci.co.uk/news/world/rss.xml', 'https://www.aljazeera.net/feed/rss2'])
        await evaluate(`window.electronAPI.feed.addSource({ title: ${JSON.stringify(url.split('/')[2])}, url: ${JSON.stringify(url)}, feedUrl: ${JSON.stringify(url)}, sourceType: 'rss', domainPillar: 'dunya' })`);
      await evaluate("window.electronAPI.feed.refresh({ scope: 'all' })");
      await pause(5000);
      console.log('RESULT', lang, 'SEEDED');
      app.exit(0);
      return;
    }
    try { const { session } = require('electron'); session.fromPartition('persist:baglib-feed').serviceWorkers.on('console-message', (_e, d) => keepLine(`sw ${String(d.sourceUrl || '').slice(0, 70)}`, String(d.message || ''))); } catch {}
    await post('Profiler.enable'); await post('Profiler.setSamplingInterval', { interval: 500 });
    await win.loadURL('http://localhost:3000');
    await until(`!!document.querySelector('[data-app-shell]')`, 'app');
    await until("!document.querySelector('[data-splash-brand]')", 'splash'); await pause(800);
    await evaluate(RAF_METER);
    await step('open feed', async () => { await evaluate("document.querySelector('[data-nav-item=feed]').click()"); await until("!!document.querySelector('[data-feed-stream-pane] div.p-3.cursor-pointer')", 'feed items'); });
    await step('open article cold (extensions not started yet)', () => evaluate("document.querySelectorAll('[data-feed-stream-pane] div.p-3.cursor-pointer')[1].click()"), 6000);
    // KEY-613: the first click on an article (cold start) ends with the whole article, without pressing Refresh.
    const firstClick = await evaluate(`(async () => { const t0 = Date.now(); let len = 0; while (Date.now() - t0 < 30000) { len = (document.querySelector('[data-feed-reader-blur]')?.innerText || '').length; if (len > 1200) break; await new Promise(r => setTimeout(r, 300)); } return { ms: Date.now() - t0, len }; })()`);
    // KEY-613: with HaramBlur on, Clean Reader keeps pictures blurred until clicked.
    const readerBlur = await evaluate(`(async () => { const box = document.querySelector('[data-feed-reader-blur]'); const img = box?.querySelector('img'); const out = { mode: box?.dataset.feedReaderBlur, img: !!img, filter: img ? getComputedStyle(img).filter : null, title: img?.title }; if (img) { img.click(); await new Promise(r => setTimeout(r, 1200)); out.after = getComputedStyle(img).filter; } return out; })()`);
    await step('refresh feeds', () => evaluate("window.electronAPI.feed.refresh({ scope: 'all' }).then(r => JSON.stringify(r).slice(0, 120))"));
    await step('open article (clean reader)', () => evaluate("document.querySelector('[data-feed-stream-pane] div.p-3.cursor-pointer').click()"), 6000);
    // KEY-609: the per-article refresh button, labelled in BagLib's language, fetches the article again.
    const refreshUi = await evaluate(`(async () => { const b = document.querySelector('[data-feed-refresh-article]'); if (!b) return null; const label = b.getAttribute('aria-label'); b.click(); const t0 = Date.now(); await new Promise(r => setTimeout(r, 200)); while (b.disabled && Date.now() - t0 < 20000) await new Promise(r => setTimeout(r, 200)); return { label, dir: document.documentElement.dir, ms: Date.now() - t0, failed: !!b.parentElement.querySelector('[role=alert]'), article: (document.querySelector('article')?.innerText || '').length }; })()`);
    // KEY-617: the reader's Free copy button asks Unpaywall (a news article has no DOI, so it says so in BagLib's language);
    // the Discovery search knows the open-access paper provider.
    const oaUi = await evaluate(`(async () => { document.querySelector('[data-feed-article-more]')?.click(); await new Promise(x => setTimeout(x, 300)); const b = document.querySelector('[data-feed-open-access]'); if (!b) return null; const label = b.textContent.trim(); b.click(); let r = null; for (let i = 0; i < 150; i++) { r = document.querySelector('[data-feed-open-access-result]'); if (r && r.dataset.feedOpenAccessResult !== 'looking') break; await new Promise(x => setTimeout(x, 200)); } return { label, state: r?.dataset.feedOpenAccessResult, text: r?.textContent }; })()`).catch(e => ({ error: e.message }));
    const oaProviders = await evaluate(`window.electronAPI.search.getProviders().then(p => p.filter(x => x.id === 'unpaywall').map(x => ({ id: x.id, enabled: x.enabled })))`).catch(e => ({ error: e.message }));
    // KEY-618: a highlight saved in the Feed becomes a review card; doing it again adds nothing.
    const cardsUi = await evaluate(`(async () => { const tg = document.querySelector('[data-feed-knowledge-toggle]'); if (!tg) return { toggle: false }; if (tg.getAttribute('aria-expanded') !== 'true') tg.click(); await new Promise(r => setTimeout(r, 400)); const ta = document.querySelector('[data-feed-knowledge-quote]'); const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; setter.call(ta, 'Probe highlight for a review card: patience is the key to relief, and knowledge is gained step by step over time.'); ta.dispatchEvent(new Event('input', { bubbles: true })); await new Promise(r => setTimeout(r, 200)); document.querySelector('[data-feed-knowledge-save-highlight]').click(); for (let i = 0; i < 25 && !document.querySelector('[data-feed-make-flashcards]'); i++) await new Promise(r => setTimeout(r, 200)); const run = async () => { document.querySelector('[data-feed-make-flashcards]').click(); for (let i = 0; i < 50; i++) { await new Promise(r => setTimeout(r, 200)); const m = document.querySelector('[data-feed-flashcards-result]'); if (m && !document.querySelector('[data-feed-make-flashcards]').disabled) return m.textContent; } return null; }; const first = await run(); const second = await run(); const decks = await window.electronAPI.knowledgeCards?.decks?.().catch(() => null); const btn = document.querySelector('[data-feed-make-flashcards]'); const out = { toggle: true, label: btn?.innerText.trim(), first, second, decks: Array.isArray(decks) ? decks.map(d => d.name + ':' + d.cards) : decks }; tg.click(); return out; })()`).catch(e => ({ error: e.message }));
    const oaDoi = await evaluate(`window.electronAPI.feed.findOpenAccess('no-such-item')`).catch(e => ({ error: e.message }));
    const refreshCheck = refreshUi && refreshUi.label === (lang === 'ar' ? 'تحديث المقال' : 'Refresh article') && refreshUi.dir === (lang === 'ar' ? 'rtl' : 'ltr') && refreshUi.article > 200;
    const browserLabel = lang === 'ar' ? 'المتصفح المدمج' : 'Integrated Browser';
    await step('integrated browser', () => evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(browserLabel)}).click()`), 12000);
    const view = () => win.contentView.children.filter(v => v.webContents && /^https?:/.test(v.webContents.getURL())).sort((a, b) => b.getBounds().width - a.getBounds().width)[0];
    const v = view();
    const text = v ? await v.webContents.executeJavaScript('document.body ? document.body.innerText.length : -1').catch(e => 'err ' + e.message) : null;
    console.log('BROWSER-VIEW', JSON.stringify({ bounds: v?.getBounds(), url: v?.webContents.getURL(), text }));
    if (v) fs.writeFileSync(path.join(evidence, `browser-${stage}-${lang}.png`), (await v.webContents.capturePage()).toPNG());
    fs.writeFileSync(path.join(evidence, `window-${stage}-${lang}.png`), (await win.webContents.capturePage()).toPNG());
    const checks = [];
    const check = (name, value, more) => { checks.push(Boolean(value)); console.log('CHECK', lang, name, value ? 'ok' : 'FAULT', more === undefined ? '' : JSON.stringify(more)); };
    if (v) {
      await pause(8000);
      const hb = await v.webContents.executeJavaScript("({ sheet: !!document.getElementById('hb-stylesheet'), blurred: document.querySelectorAll('.hb-blur').length, processed: document.querySelectorAll('[data-hb-processed], [hb-processed], [data--h-bstatus]').length, results: [...document.querySelectorAll('[data--h-bresult]')].map(e => e.dataset.HBresult), imgs: document.images.length })").catch(e => ({ error: e.message }));
      const { session } = require('electron');
      const sws = (() => { try { return Object.values(session.fromPartition('persist:baglib-feed').serviceWorkers.getAllRunning()).map(w => w.scope); } catch (e) { return String(e); } })();
      const offscreens = webContentsAll().filter(w => /offscreen/.test(w.getURL())).map(w => w.getURL());
      const offProbe = [];
      for (const w of webContentsAll().filter(w => /offscreen/.test(w.getURL()))) offProbe.push(await w.executeJavaScript("({ chrome: typeof chrome, runtime: typeof chrome?.runtime?.sendMessage, storage: chrome?.storage ? Object.keys(chrome.storage) : null, local: typeof chrome?.storage?.local?.get, sync: typeof chrome?.storage?.sync?.get, shim: [...document.scripts].map(s => s.src.split('/').pop()) })").catch(e => 'err ' + e.message));
      console.log('HARAMBLUR', JSON.stringify({ hb, sws, offscreens, offProbe, logLines: extLog.length }));
      for (const [i, probeUrl] of (process.env.BAGLIB_HB_PROBE_URL || '').split('|').filter(Boolean).entries()) {
        await v.webContents.loadURL(probeUrl).catch(() => {});
        await pause(15000);
        const probe = await v.webContents.executeJavaScript("({ blurred: document.querySelectorAll('.hb-blur').length, results: [...document.querySelectorAll('[data--h-bresult]')].map(e => e.dataset.HBresult) })").catch(e => ({ error: e.message }));
        fs.writeFileSync(path.join(evidence, `haramblur-probe-${lang}-${i}.png`), (await v.webContents.capturePage()).toPNG());
        console.log('HARAMBLUR-PROBE', JSON.stringify(probe));
      }
      if (process.env.BAGLIB_HB_PROBE_URL) { await v.webContents.goBack(); await pause(3000); }
    }
    check('the first click on an article shows the whole article (no Refresh needed)', firstClick.len > 1200, firstClick);
    check('Clean Reader keeps pictures blurred until clicked while HaramBlur is on', readerBlur.mode === 'on' && (!readerBlur.img || (/blur/.test(readerBlur.filter) && readerBlur.after === 'none' && readerBlur.title === (lang === 'ar' ? 'انقر لإظهار الصورة' : 'Click to show the picture'))), readerBlur);
    check('the refresh-article button re-fetches the article, labelled in BagLib\'s language', refreshCheck, refreshUi);
    check('the reader looks for a free legal copy of a paper (Unpaywall) and Discovery lists open-access papers', !!oaUi && oaUi.label === (lang === 'ar' ? 'البحث عن نسخة مجانية' : 'Look for a free copy') && (oaUi.state === 'nodoi' || oaUi.state === 'none' || oaUi.state === 'found') && /DOI|مجانية|free/i.test(oaUi.text || '') && Array.isArray(oaProviders) && oaProviders.length === 1 && oaDoi && oaDoi.doi === null, { oaUi, oaProviders, oaDoi });
    check('Feed highlights become spaced-repetition review cards, once', cardsUi.toggle && cardsUi.label === (lang === 'ar' ? 'اصنع بطاقات مراجعة' : 'Make review cards') && /: 1/.test(cardsUi.first || '') && cardsUi.second === (lang === 'ar' ? 'كل تظليلات هذا المقال لها بطاقات بالفعل.' : 'Every highlight in this article already has a card.') && (!Array.isArray(cardsUi.decks) || cardsUi.decks.some(d => d === (lang === 'ar' ? 'الخلاصات:1' : 'Feed:1'))), cardsUi);
    check('the article shows in the built-in browser', v && typeof text === 'number' && text > 200, { text });
    const { webContents } = require('electron');
    const feedUbo = webContents.getAllWebContents().find(w => !w.isDestroyed() && w.getType() === 'backgroundPage' && w.getURL().includes('background.html') && w.session.getStoragePath()?.includes('baglib-feed'));
    const ubo = feedUbo && v ? await feedUbo.executeJavaScript(`new Promise(r => chrome.storage.local.get('cachedManagedStorage', it => { const ps = µBlock.pageStoreFromTabId(${v.webContents.id}); r({ cached: JSON.stringify(it.cachedManagedStorage ?? null).length, blocked: ps ? ps.counts.blocked.any : -1, unprocessed: vAPI.net.hasUnprocessedRequest(${v.webContents.id}) }); }))`).catch(e => ({ error: e.message })) : 'no uBlock';
    check('uBlock keeps no copy of its own storage (managed storage is empty)', ubo && ubo.cached <= 4, ubo);
    check('uBlock blocks on the article (the rule shim leaves it the request hook)', ubo && ubo.blocked > 0 && ubo.unprocessed === false, ubo);
    if (v) {
      await v.webContents.executeJavaScript("(async () => { const p = [...document.querySelectorAll('article p, main p, p')].find(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && e.innerText.trim().length > 40; }); if (!p) return false; p.scrollIntoView({ block: 'center' }); await new Promise(r => setTimeout(r, 150)); const r = document.createRange(); r.selectNodeContents(p); const s = getSelection(); s.removeAllRanges(); s.addRange(r); document.dispatchEvent(new MouseEvent('mouseup')); return true; })()").catch(() => false);
      await pause(300);
      const bar = await v.webContents.executeJavaScript("(() => { const h = document.getElementById('__baglib_selection_host'); const s = getSelection(); const r = s.rangeCount ? s.getRangeAt(0).getBoundingClientRect() : null; return h ? { shown: h.style.display, text: h.shadowRoot.textContent, url: location.href.slice(0, 80), sel: s.toString().trim().length, rect: r ? [Math.round(r.width), Math.round(r.height), Math.round(r.top)] : null, picker: !!window.__baglibPickerActive } : null; })()").catch(e => ({ error: e.message }));
      check('the selection bar speaks BagLib\'s language', bar && bar.text && bar.text.includes(lang === 'ar' ? 'ملاحظة' : 'Note') && bar.shown === 'block', bar);
    }
    if (v) await step('scroll article', async () => { await v.webContents.executeJavaScript(RAF_METER); for (let i = 0; i < 10; i++) { await v.webContents.executeJavaScript('window.scrollBy(0, 600)').catch(() => {}); await pause(500); } return { pageGap: Math.round(await v.webContents.executeJavaScript('window.__gapMax')) }; }, 1000);
    if (v) await step('reload browser page', () => v.webContents.reload(), 8000);
    await step('second article', async () => { await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(lang === 'ar' ? 'القارئ' : 'Reader')})?.click()`); const items = await evaluate("document.querySelectorAll('[data-feed-stream-pane] div.p-3.cursor-pointer').length"); await evaluate("document.querySelectorAll('[data-feed-stream-pane] div.p-3.cursor-pointer')[3]?.click()"); return items; }, 6000);
    await step('scroll feed list', async () => { for (let i = 0; i < 10; i++) { await evaluate("document.querySelector('[data-feed-stream-pane] .overflow-y-auto, [data-feed-stream-pane]')?.scrollBy(0, 500)"); await pause(300); } }, 1000);
    // KEY-608 UI: source health panel, rule editing, and the old-news cleanup setting, in this run's language.
    const w = lang === 'ar'
      ? { health: 'صحة المصادر', retry: 'إعادة المحاولة', rules: 'قواعد', edit: 'حفظ التعديل', cleanup: 'تنظيف الأخبار القديمة', days14: '١٤ يومًا' }
      : { health: 'Source health', retry: 'Retry', rules: 'Rules', edit: 'Save changes', cleanup: 'Clean up old news', days14: '14 days' };
    await evaluate("document.querySelector('[data-nav-item=feed]')?.click()"); await pause(1500);
    const health = await evaluate(`(async () => { const b = document.querySelector('[data-feed-health-open]'); if (!b) return { button: false }; b.click(); await new Promise(r => setTimeout(r, 600)); const m = document.querySelector('[data-feed-health]'); const out = { button: true, dir: m?.getAttribute('dir'), title: document.body.innerText.includes(${JSON.stringify(w.health)}), retry: m?.innerText.includes(${JSON.stringify(w.retry)}), sources: m?.querySelectorAll('[data-feed-health-source]').length }; document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return out; })()`);
    check('the source health panel lists failing sources in BagLib\'s language', health.button && health.title && health.retry && health.sources > 0 && health.dir === (lang === 'ar' ? 'rtl' : 'ltr'), health);
    await pause(400);
    const rule = await evaluate(`(async () => { await window.electronAPI.feed.saveRule({ id: '', name: 'probe', sourceId: null, matchField: 'title', pattern: 'zzz-probe', isRegex: false, action: 'star', targetListId: null, enabled: true }); const rules = await window.electronAPI.feed.listRules?.() ?? []; return rules.length; })()`).catch(e => 'err ' + e.message);
    await evaluate("document.querySelector('[data-nav-item=settings]')?.click()"); await pause(1500);
    const cleanup = await evaluate(`(async () => { const e = document.querySelector('[data-settings-entry=feedCleanup]'); if (!e) return { entry: false }; const label = e.innerText.includes(${JSON.stringify(w.cleanup)}); e.click(); await new Promise(r => setTimeout(r, 800)); const p = document.querySelector('[data-feed-cleanup-settings]'); const radios = p ? [...p.querySelectorAll('[data-feed-cleanup-days]')] : []; const checked = radios.find(r => r.getAttribute('aria-checked') === 'true'); const out = { entry: true, label, dir: p?.getAttribute('dir'), choices: radios.length, checked: checked?.textContent }; radios.find(r => r.getAttribute('data-feed-cleanup-days') === '7')?.click(); await new Promise(r => setTimeout(r, 600)); out.after = (await window.electronAPI.feed.getCleanup()).days; out.status = document.querySelector('[data-feed-cleanup-status]')?.textContent; radios.find(r => r.getAttribute('data-feed-cleanup-days') === '14')?.click(); await new Promise(r => setTimeout(r, 400)); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return out; })()`).catch(e => ({ error: e.message }));
    check('Settings offers old-news cleanup (5 choices, 14 days by default) and saves a choice', cleanup.entry && cleanup.label && cleanup.choices === 5 && cleanup.checked === w.days14 && cleanup.after === 7 && cleanup.dir === (lang === 'ar' ? 'rtl' : 'ltr'), cleanup);
    if (v) fs.writeFileSync(path.join(evidence, `settings-cleanup-${lang}.png`), (await win.webContents.capturePage()).toPNG());
    // KEY-614: Save to Library keeps the article's pictures inside the book and copies its notes onto it.
    const promote = await evaluate(`(async () => { const items = await window.electronAPI.feed.listItems({}); const item = items.find(i => /bbc/.test(i.url) && !/youtube/.test(i.url)) || items[0]; await window.electronAPI.feed.knowledgeSave({ feedItemId: item.id, feedItemUrl: item.url, feedItemTitle: item.title, knowledgeType: 'note', noteContent: 'probe note', anchorKind: 'overview' }); const res = await window.electronAPI.feed.promoteToLibrary({ itemId: item.id, preferPdf: false }); return res; })()`).catch(e => ({ error: e.message }));
    let promoteImages = -1;
    try { const { unzipSync } = require('fflate'); const files = Object.keys(unzipSync(fs.readFileSync(promote.filePath))); promoteImages = files.filter(f => f.startsWith('OEBPS/images/')).length; } catch {}
    check('Save to Library keeps pictures inside the book and copies the article notes', promote.success && promote.format === 'EPUB' && promote.notesCopied >= 1 && promoteImages > 0, { success: promote.success, format: promote.format, notesCopied: promote.notesCopied, images: promoteImages, error: promote.error });
    const blurSettings = await evaluate(`(async () => { const e = document.querySelector('[data-settings-entry=feedReaderBlur]'); if (!e) return { entry: false }; e.click(); await new Promise(r => setTimeout(r, 800)); const p = document.querySelector('[data-feed-reader-blur-settings]'); const modes = p ? [...p.querySelectorAll('[data-feed-reader-blur-mode]')] : []; const out = { entry: true, label: e.innerText.split('\\n')[0], dir: p?.getAttribute('dir'), modes: modes.length, checked: modes.find(m => m.getAttribute('aria-checked') === 'true')?.dataset.feedReaderBlurMode, status: p?.querySelector('[data-feed-reader-blur-status]')?.textContent }; document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return out; })()`);
    check('Settings offers the Clean Reader picture blur (auto with HaramBlur, on now)', blurSettings.entry && blurSettings.modes === 3 && blurSettings.checked === 'auto' && blurSettings.label === (lang === 'ar' ? 'صور القارئ النظيف' : 'Clean Reader pictures') && blurSettings.dir === (lang === 'ar' ? 'rtl' : 'ltr') && /مموّهة الآن|now blurred/.test(blurSettings.status || ''), blurSettings);
    await pause(400);
    // KEY-615: a site with no feed of its own gets a checked RSSHub feed; Settings lists the RSSHub servers.
    const hub = await evaluate(`window.electronAPI.feed.resolveUrl('https://t.me/s/telegram').then(r => r.candidates.map(c => ({ via: c.via, feedUrl: c.feedUrl })))`).catch(e => ({ error: e.message }));
    const hubPanel = await evaluate(`(async () => { const e = document.querySelector('[data-settings-entry=feedRssHub]'); if (!e) return { entry: false }; e.click(); for (let i = 0; i < 20 && !document.querySelector('[data-feed-rsshub-list] li'); i++) await new Promise(r => setTimeout(r, 200)); const p = document.querySelector('[data-feed-rsshub-settings]'); const out = { entry: true, label: e.innerText.split('\\n')[0], dir: p?.getAttribute('dir'), servers: p ? p.querySelectorAll('[data-feed-rsshub-list] li').length : 0 }; document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return out; })()`).catch(e => ({ error: e.message }));
    // KEY-616: the suggested-source list is checked online from Settings and shows its size and dates.
    const listPanel = await evaluate(`(async () => { const e = document.querySelector('[data-settings-entry=feedSourceList]'); if (!e) return { entry: false }; e.click(); for (let i = 0; i < 20 && !document.querySelector('[data-feed-source-list-check]'); i++) await new Promise(r => setTimeout(r, 200)); const p = document.querySelector('[data-feed-source-list-settings]'); p.querySelector('[data-feed-source-list-check]').click(); for (let i = 0; i < 100 && !p.querySelector('[data-feed-source-list-message]'); i++) await new Promise(r => setTimeout(r, 200)); const out = { entry: true, label: e.innerText.split('\\n')[0], dir: p.getAttribute('dir'), count: p.querySelector('[data-feed-source-list-count]')?.textContent, checked: p.querySelector('[data-feed-source-list-checked]')?.textContent, message: p.querySelector('[data-feed-source-list-message]')?.dataset.feedSourceListMessage, auto: p.querySelector('[data-feed-source-list-auto]')?.checked }; document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return out; })()`).catch(e => ({ error: e.message }));
    check('Settings checks the suggested-source list online and shows its size and dates', listPanel.entry && (listPanel.message === 'same' || listPanel.message === 'new') && listPanel.auto === true && !!listPanel.count && listPanel.checked !== (lang === 'ar' ? 'لم يحدث بعد' : 'Not yet') && listPanel.label === (lang === 'ar' ? 'قائمة المصادر المقترحة' : 'Suggested source list') && listPanel.dir === (lang === 'ar' ? 'rtl' : 'ltr'), listPanel);
    await pause(400);
    check('a site without a feed is offered a working RSSHub feed, and Settings lists the RSSHub servers', Array.isArray(hub) && hub.some(c => c.via === 'rsshub' && /\/telegram\/channel\/telegram$/.test(c.feedUrl)) && hubPanel.entry && hubPanel.servers >= 3 && hubPanel.label === (lang === 'ar' ? 'خوادم RSSHub' : 'RSSHub servers') && hubPanel.dir === (lang === 'ar' ? 'rtl' : 'ltr'), { hub, hubPanel });
    await pause(400);
    await evaluate("document.querySelector('[data-nav-item=feed]')?.click()"); await pause(2000);
    const ruleUi = await evaluate(`(async () => { document.querySelector('[data-feed-rules-open]')?.click(); for (let i = 0; i < 20 && !document.querySelector('[data-feed-rule]'); i++) await new Promise(r => setTimeout(r, 200)); const row = [...document.querySelectorAll('[data-feed-rule]')].find(r => r.innerText.includes('zzz-probe')); if (!row) return { row: false }; row.querySelector('[data-feed-rule-edit]').click(); await new Promise(r => setTimeout(r, 300)); const out = { row: true, text: row.innerText.replace(/\\s+/g, ' ').slice(0, 120), submit: document.querySelector('[data-feed-rule-submit]')?.textContent, toggle: !!row.querySelector('[data-feed-rule-enabled]') }; document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return out; })()`).catch(e => ({ error: e.message }));
    check('a rule can be opened for editing and switched off, described in BagLib\'s language', rule >= 1 && ruleUi.row && ruleUi.submit === w.edit && ruleUi.toggle && !/\[title\]|→ star/.test(ruleUi.text), { rule, ruleUi });
    // KEY-613: Coursera's first page starts drawing within a few seconds (its extensions were started at launch).
    const courseraT0 = Date.now();
    await evaluate("document.querySelector('[data-nav-item=coursera]')?.click()");
    let courseraFirst = null;
    while (Date.now() - courseraT0 < 20000) {
      const c = win.contentView.children.find(x => x.webContents && !x.webContents.isDestroyed() && x.webContents.session.getStoragePath()?.includes('coursera'));
      const len = c ? await c.webContents.executeJavaScript('document.body ? document.body.innerText.length : 0').catch(() => 0) : 0;
      if (len > 50) { courseraFirst = Date.now() - courseraT0; break; }
      await pause(100);
    }
    check('Coursera\'s first page shows content within 5 seconds', courseraFirst !== null && courseraFirst < 5000, { firstContentMs: courseraFirst });
    await step('open coursera', async () => {}, 12000);
    const cv = win.contentView.children.find(x => x.webContents && !x.webContents.isDestroyed() && x.webContents.session.getStoragePath()?.includes('coursera'));
    console.log('COURSERA-VIEW', JSON.stringify({ found: Boolean(cv), url: cv?.webContents.getURL(), bounds: cv?.getBounds() }));
    if (cv) await step('coursera page 2', () => evaluate("window.electronAPI.courses.viewOpen('https://www.coursera.org/browse')"), 10000);
    console.log('STEPS', JSON.stringify(steps));
    console.log('GONE', JSON.stringify(gone));
    check('nothing crashed', gone.length === 0, gone);
    console.log('RESULT', lang, checks.every(Boolean) ? 'PASS' : 'FAIL', `${checks.filter(Boolean).length}/${checks.length}`);
    app.exit(checks.every(Boolean) ? 0 : 1);
  })().catch(async error => { console.log('RESULT', lang, 'ERROR', error.message); try { fs.writeFileSync(path.join(evidence, `failure-${lang}.png`), (await win.webContents.capturePage()).toPNG()); } catch {} app.exit(2); });
});
require('../../dist/main/index.js');
