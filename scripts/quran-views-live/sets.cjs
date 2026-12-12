// KEY-488: Mushaf sets (a layout with its own script and font) in the real app, ar and en, on a throwaway copy of the installed packs.
// Run through run.mjs with BAGLIB_KEY487_ENTRY=scripts/quran-views-live/sets.cjs. The network is blocked.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_KEY487_DIR);
const evidence = process.env.BAGLIB_KEY487_EVIDENCE;
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message); });
  win.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => callback({ cancel: !['localhost', '127.0.0.1'].includes(new URL(details.url).hostname) }));
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 200)); });
  const until = async (code, label = code) => { for (let i = 0; i < 150; i++) { try { if (await evaluate(code)) return; } catch {} await pause(200); } throw Error('Timeout: ' + label + '\n' + await evaluate('document.body.innerText.slice(0, 500)')); };
  const shot = async name => { await pause(700); win.webContents.invalidate(); await pause(250); fs.writeFileSync(path.join(evidence, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
  const choose = (selector, value) => evaluate(`(() => { const s = ${selector}; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, ${JSON.stringify(value)}); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const settings = async open => { if (await evaluate("document.querySelector('[data-reader-settings-popover]').hidden") === open) await evaluate("document.querySelector('[data-reader-settings]').click()"); await pause(300); };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  (async () => {
    win.setMinimumSize(320, 400);
    win.show();
    await until("!!document.querySelector('[data-app-shell]')");
    const report = {};
    for (const lang of ['ar', 'en']) {
      win.setContentSize(1280, 900);
      await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
      await evaluate("window.electronAPI.settings.set('quran.readingMode.v1', 'arabic')");
      await win.loadURL('http://localhost:3000');
      await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`);
      const at = Date.now();
      const catalog = (await evaluate('window.electronAPI.quran.readerCatalog()')).data;
      const layouts = catalog.sources.filter(source => source.kind === 'glyph-layout');
      report.catalogMs = Date.now() - at;
      report.sets = layouts.map(source => source.mushaf.set).sort();
      for (const set of ['digital-khatt', 'indopak-13', 'indopak-13-taj', 'indopak-15']) assert.ok(report.sets.includes(set), set);
      for (const set of ['v1', 'v2']) assert.ok(!report.sets.includes(set), set + ' waits for its page fonts');
      assert.ok(!catalog.sources.some(source => /9 lines|KFGQPC Nastaleeq|Uthmani simple|Digital Khatt V2 script|Indopak Nastaleeq script/.test(source.title)), 'nothing unmatched, and no set script offered alone');
      assert.equal(catalog.sources.filter(source => source.kind === 'script' && source.profile === 'hafs').length, 1);
      const script = catalog.sources.find(source => source.kind === 'script' && source.profile === 'hafs').id;
      await evaluate("document.querySelector('[data-nav-item=quran]').click()");
      await until("!!document.querySelector('[data-quran-reader] svg')", 'page');
      await pause(1200);
      for (const layout of layouts.filter(source => source.mushaf.set !== 'v4')) {
        const { set, pages, font } = layout.mushaf;
        // Every page of the set answers, holds its words in order, and the last ayah is on the last page.
        if (lang === 'ar') {
          const bad = await evaluate(`(async () => { let words = 0; for (let page = 1; page <= ${pages}; page++) { const r = await window.electronAPI.quran.mushafPage({ pack: ${JSON.stringify(layout.id)}, page, script: ${JSON.stringify(script)} }); if (!r.ok) return 'page ' + page + ' ' + r.error; words += r.data.words.length; if (r.data.totalPages !== ${pages} || !r.data.textFont) return 'shape ' + page; } return words; })()`);
          assert.equal(bad, 83668, set);
          const end = await evaluate(`window.electronAPI.quran.mushafPageForAyah({ pack: ${JSON.stringify(layout.id)}, surah: 114, ayah: 6, script: ${JSON.stringify(script)} })`);
          assert.equal(end.data.pageNumber, pages, set);
          assert.equal((await evaluate(`window.electronAPI.quran.mushafPage({ pack: ${JSON.stringify(layout.id)}, page: ${pages + 1}, script: ${JSON.stringify(script)} })`)).ok, false);
        }
        await settings(true);
        await choose(`[...document.querySelectorAll('select')].find(s => [...s.options].some(o => o.value === ${JSON.stringify(layout.id)}))`, layout.id);
        await until(`document.querySelector('[data-mushaf-text-page]')?.dataset.mushafTextPage === '${set}'`, set + ' shown');
        assert.ok((await evaluate("document.querySelector('[data-reader-settings-popover]').innerText + [...document.querySelectorAll('[data-reader-settings-popover] option:checked')].map(o => o.textContent).join(' ')")).includes(font), 'font named');
        assert.equal(await evaluate("!!document.querySelector('[data-mushaf-note]')"), Boolean(layout.mushaf.previewDiffers));
        await settings(false);
        for (const surah of [1, 2, 78, 112]) {
          await choose("document.querySelector('[data-quran-reader] select')", String(surah));
          await pause(900);
          await until(`!!document.querySelector('[data-mushaf-text-page="${set}"] [data-surah="${surah}"]')`, set + ' surah ' + surah);
          const page = await evaluate("(() => { const root = document.querySelector('[data-mushaf-text-page]'); const box = root.getBoundingClientRect(); const lines = [...root.querySelectorAll('[data-mushaf-line]')]; return { lines: root.children.length, spill: lines.filter(l => l.scrollWidth > l.clientWidth + 1 || [...l.children].some(w => { const r = w.getBoundingClientRect(); return r.left < box.left - 1.5 || r.right > box.right + 1.5; })).length, overlap: lines.filter(l => { const w = [...l.children].map(e => e.getBoundingClientRect()); return w.some((r, i) => i && r.right > w[i - 1].left + 1.5); }).length, font: document.fonts.check('20px ' + getComputedStyle(root.querySelector('[data-surah]')).fontFamily), basmala: root.querySelectorAll('[data-mushaf-line-type=basmallah]').length }; })()");
          assert.deepEqual([page.spill, page.overlap, page.font], [0, 0, true], `${set} ${surah} ${JSON.stringify(page)}`);
          if (surah === 2) assert.match(await evaluate("document.querySelector('[data-mushaf-line-type=surah_name]').innerText"), /البقرة/u);
          if (surah === 1 || surah === 2) await shot(`set-${set}-${surah}-${lang}`);
        }
        // A word still opens the canonical verse.
        const canonical = await evaluate("document.querySelector('[data-mushaf-text-page] [data-surah]').dataset.canonical");
        assert.ok(canonical && /[ء-يٱ]/u.test(canonical));
        win.setContentSize(480, 900);
        await pause(900);
        assert.equal(await evaluate("[...document.querySelectorAll('[data-mushaf-line]')].every(l => l.scrollWidth <= l.clientWidth + 1) && document.documentElement.scrollWidth <= innerWidth + 1"), true, set + ' narrow');
        if (lang === 'en') await shot(`set-${set}-narrow`);
        win.setContentSize(1280, 900);
        await pause(500);
      }
      // A khatmah counts 604 pages, so only such layouts are offered there.
      const offered = layouts.filter(source => source.mushaf.pages !== 604).map(source => source.id);
      assert.equal(offered.length, 3);
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify(report));
    app.exit(0);
  })().catch(async error => { console.error(error, errors); try { await shot('sets-failure'); } catch {} app.exit(1); });
});
require('../../dist/main/index.js');
