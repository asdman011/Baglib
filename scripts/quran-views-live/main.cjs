// KEY-487 live acceptance (ar and en, 1280 and 480 px). Network is blocked; the profile is a throwaway.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_KEY487_DIR);
const evidence = process.env.BAGLIB_KEY487_EVIDENCE;
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
assert.ok(path.basename(directory).startsWith('KEY-487-live-'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message); });
  win.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    callback({ cancel: !['localhost', '127.0.0.1', '[::1]'].includes(new URL(details.url).hostname) });
  });
  const evaluate = code => win.webContents.executeJavaScript(code, true);
  const until = async (code, label = code) => {
    for (let i = 0; i < 150; i++) { try { if (await evaluate(code)) return; } catch {} await pause(200); }
    throw Error('Timeout: ' + label + '\n' + await evaluate('document.body.innerText.slice(-1500)'));
  };
  const has = selector => `!!document.querySelector(${JSON.stringify(selector)})`;
  const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const shot = async name => {
    await pause(500); win.webContents.invalidate(); await pause(250);
    fs.writeFileSync(path.join(evidence, name + '.png'), (await win.webContents.capturePage()).toPNG());
  };
  // Every visible control under `selector` lies inside the window, and no text box is cut off sideways.
  const fits = async (selector, label) => {
    const bad = await evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(selector)});
      if (!root) return ['missing root'];
      const out = [];
      const r = root.getBoundingClientRect();
      if (r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1) out.push('root ' + JSON.stringify(r));
      for (const e of root.querySelectorAll('button,select,p,h2,h3')) {
        const b = e.getBoundingClientRect();
        if (!b.width || !b.height) continue;
        if (b.left < -1 || b.right > innerWidth + 1) out.push('outside: ' + e.textContent.slice(0, 40));
        if (e.tagName !== 'SELECT' && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflowX !== 'visible') out.push('cut: ' + e.textContent.slice(0, 40));
      }
      return out;
    })()`);
    assert.deepEqual(bad, [], label);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), true, label + ' page width');
  };
  const hover = async expression => {
    const point = await evaluate(`(() => { const e = ${expression}; e.scrollIntoView({block:'center'}); const r = e.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
    await pause(350);
    const again = await evaluate(`(() => { const r = (${expression}).getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
    // Leave first: content scrolled under a still pointer gets :hover but no pointerenter until the pointer moves in.
    win.webContents.sendInputEvent({ type: 'mouseMove', x: again.x, y: Math.max(5, again.y - 160) });
    await pause(80);
    win.webContents.sendInputEvent({ type: 'mouseMove', x: again.x - 3, y: again.y });
    await pause(80);
    win.webContents.sendInputEvent({ type: 'mouseMove', x: again.x, y: again.y });
    return point;
  };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  (async () => {
    win.setMinimumSize(320, 400); win.show(); win.webContents.focus();
    const matrix = [];
    await until(has('[data-nav-item="quran"]'));
    for (const lang of ['ar', 'en']) for (const width of [1280, 480]) {
      const tag = lang + '-' + width;
      win.setContentSize(1280, 900);
      await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
      await evaluate("window.electronAPI.settings.set('quran.readingMode.v1', 'arabic')");
      await win.loadURL('http://localhost:3000');
      await until(`document.documentElement.lang === '${lang}' && ${has('[data-nav-item="quran"]')}`);
      await pause(600);
      await click('[data-nav-item="quran"]');
      await until(has('.mushaf-svg-surface [data-surah][data-aya]'), 'mushaf');
      await pause(2500); // the saved reading position is restored first
      await evaluate(`(() => { const e = document.querySelector('[data-reader-picker] select'); e.value = '1'; e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await until(`Number(document.querySelector('.mushaf-svg-surface [data-surah]')?.getAttribute('data-surah')) === 1`, 'Al-Fatihah');
      win.setContentSize(width, 900); await pause(700);
      assert.equal(await evaluate('document.documentElement.dir'), lang === 'ar' ? 'rtl' : 'ltr');
      await fits('[data-quran-reading-modes]', tag + ' mode switch');
      assert.ok(await evaluate("document.querySelector('[data-reader-picker] select').getBoundingClientRect().width") >= 100, 'surah picker is readable');

      // 1. Arabic page: hover a word → "…" with its meaning → quick menu → More.
      const wordOf = `[...document.querySelectorAll('.mushaf-svg-surface [data-surah][data-aya]')].find(e => Number(e.dataset.aya) === 2 && Number(e.getAttribute('data-word-index-in-ayah')) === 2)`;
      await pause(2500); // the page's word meanings load in the background
      await hover(wordOf);
      await until(has('[data-quran-word-actions="1:2:2"]'), 'word button');
      await until(has('[data-quran-word-meaning]'), 'word meaning');
      const meaning = await evaluate("document.querySelector('[data-quran-word-meaning]').textContent");
      await fits('[data-quran-word-actions]', tag + ' word button');
      await pause(1200);
      assert.equal(await evaluate(has('[data-knowledge-card]')), false, 'the card does not cover the page by itself');
      assert.equal(await evaluate(has('[data-quran-word-actions="1:2:2"]')), true, 'the button stays while the pointer rests');
      await shot(tag + '-1-hover');
      await click('[data-quran-word-menu]');
      await until(has('[data-menu-action="verse-more"]'), 'quick menu');
      assert.deepEqual(await evaluate("[...document.querySelectorAll('[data-menu-action^=verse-]')].map(e => e.dataset.menuAction)"), ['verse-more', 'verse-play', 'verse-save', 'verse-note', 'verse-repeat']);
      await fits('[data-baglib-menu]', tag + ' quick menu');
      await shot(tag + '-2-quick-menu');
      await click('[data-menu-action="word-card"]'); await until(has('[data-knowledge-card]'), 'word card from the menu');
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
      await until(`!${has('[data-knowledge-card]')}`, 'card closed');
      win.webContents.sendInputEvent({ type: 'mouseMove', x: 5, y: 850 }); await pause(600);
      await hover(wordOf); await until(has('[data-quran-word-actions="1:2:2"]'), 'word button again');
      await click('[data-quran-word-menu]'); await until(has('[data-menu-action="verse-more"]'));
      await click('[data-menu-action="verse-more"]');
      await until(has('[data-quran-verse-window="1:2"] [data-verse-window-word]'), 'verse window');
      assert.equal(await evaluate("document.querySelector('[data-verse-window-word][aria-pressed=true]').dataset.verseWindowWord"), '2');
      assert.ok((await evaluate("document.querySelector('[data-verse-word-strip]').textContent")).includes(meaning), 'same meaning in the window');

      // 2. Verse window: every tab shows content and nothing is clipped.
      const tabs = {};
      for (const tab of ['tafsir', 'translations', 'meanings', 'grammar', 'topics', 'similar', 'hadith', 'notes']) {
        await click(`[data-verse-window-tab="${tab}"]`);
        await until(`(() => { const p = document.querySelector('[data-verse-window-panel="${tab}"]'); return p && p.textContent.trim().length > 3 && ![...p.querySelectorAll('[role=status]')].some(e => /^(جارٍ|Loading)/.test(e.textContent)); })()`, 'tab ' + tab);
        tabs[tab] = await evaluate(`document.querySelector('[data-verse-window-panel="${tab}"]').textContent.length`);
        assert.equal(await evaluate(`!!document.querySelector('[data-verse-window-panel="${tab}"] [role=alert]')`), false, tab + ' error');
        if (tab === 'hadith') assert.ok(await evaluate(`document.querySelectorAll('[data-verse-window-panel="hadith"] li').length`) > 0, 'hadiths that quote the verse');
        await fits('[data-quran-verse-window]', tag + ' tab ' + tab);
        if (['tafsir', 'grammar', 'hadith'].includes(tab)) await shot(tag + '-3-window-' + tab);
      }
      await click('[data-verse-window-tab="tafsir"]');
      await until(`document.querySelectorAll('[data-verse-tafsir]').length >= 2`, 'tafsir choices');
      await click('[data-verse-next-word]');
      await until("document.querySelector('[data-verse-window-word][aria-pressed=true]').dataset.verseWindowWord === '3'", 'next word');
      await click('[data-verse-window-previous]'); await until(has('[data-quran-verse-window="1:1"]'));
      assert.equal(await evaluate("document.querySelector('[data-verse-window-previous]').disabled"), true);
      await evaluate(`(() => { const e = document.querySelector('[data-verse-window-ayah]'); e.value = '7'; e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await until(has('[data-quran-verse-window="1:7"] [data-verse-window-word]'));
      await click('[data-verse-window-next]'); await until(has('[data-quran-verse-window="2:1"]'), 'next verse crosses to Al-Baqarah');
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
      await until(`!${has('[data-quran-verse-window]')}`, 'Escape closes');

      // 3. Verse by verse.
      await click('[data-quran-mode="verse"]');
      await until(`document.querySelectorAll('[data-quran-verse-list="verse"] article[data-verse]').length === 7`, 'seven verses');
      assert.equal(await evaluate("document.querySelector('[data-reader-picker] select').value"), '1');
      await pause(400); await fits('[data-quran-verse-list]', tag + ' verse list');
      await shot(tag + '-4-verses');
      await hover(`document.querySelector('article[data-verse="3"] [data-quran-word="2"]')`);
      await until(has('[data-quran-word-actions="1:3:2"]'), 'verse word button');
      await fits('[data-quran-word-actions]', tag + ' verse word button');
      await shot(tag + '-5-verse-hover');
      win.webContents.sendInputEvent({ type: 'mouseMove', x: 5, y: 850 }); await pause(600);
      await click('[data-verse-words]');
      await until("document.querySelector('[data-verse-words]').getAttribute('aria-pressed') === 'true'");
      await pause(400); await fits('[data-quran-verse-list]', tag + ' word by word'); await shot(tag + '-6-word-by-word');
      await click('article[data-verse="2"] [data-verse-tab="topics"]');
      await until(has('[data-quran-verse-window="1:2"] [data-verse-window-panel="topics"]'), 'tab opens the window');
      await click('[data-verse-window-close]');
      if (!(await evaluate(`document.querySelector('[data-verse-save="5"]').disabled`))) {
        await click('[data-verse-save="5"]');
        await until(`document.querySelector('[data-verse-save="5"]').disabled`, 'saved verse');
      }
      await click('[data-verse-menu="1"]'); await until(has('[data-menu-action="verse-repeat"]')); await fits('[data-baglib-menu]', tag + ' verse menu');
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
      await until(`!${has('[data-baglib-menu]')}`);
      await click('[data-verse-next-surah]');
      await until(`document.querySelector('[data-reader-picker] select').value === '2' && document.querySelectorAll('article[data-verse]').length >= 20`, 'Al-Baqarah');
      await evaluate(`(() => { const l = document.querySelector('[data-quran-verse-list]'); l.scrollTop = l.scrollHeight; })()`);
      await until("document.querySelectorAll('article[data-verse]').length >= 40", 'more verses load while scrolling');
      const reached = await evaluate(`(() => { const l = document.querySelector('[data-quran-verse-list]'); const top = l.getBoundingClientRect().top + 24; return Number([...l.querySelectorAll('[data-verse]')].find(e => e.getBoundingClientRect().bottom > top).dataset.verse); })()`);
      await pause(2500);

      // 4. Translation view keeps the place and the choice is remembered after a reload.
      await click('[data-quran-mode="translation"]');
      await until(`document.querySelectorAll('[data-quran-verse-list="translation"] section[data-verse]').length >= 1`, 'translation view');
      await pause(500); await fits('[data-quran-verse-list]', tag + ' translation'); await shot(tag + '-7-translation');
      const firstShown = await evaluate(`(() => { const l = document.querySelector('[data-quran-verse-list]'); const top = l.getBoundingClientRect().top + 24; return Number([...l.querySelectorAll('[data-verse]')].find(e => e.getBoundingClientRect().bottom > top).dataset.verse); })()`);
      assert.ok(Math.abs(firstShown - reached) <= 2, `place kept: ${reached} → ${firstShown}`);
      assert.equal(await evaluate("window.electronAPI.settings.get('quran.readingMode.v1')"), 'translation');
      await click('[data-quran-mode="arabic"]');
      await until(has('.mushaf-svg-surface [data-surah][data-aya]'), 'back to the page');
      const onPage = await evaluate(`[...document.querySelectorAll('.mushaf-svg-surface [data-aya]')].some(e => Number(e.dataset.surah) === 2 && Math.abs(Number(e.dataset.aya) - ${reached}) <= 2)`);
      assert.equal(onPage, true, 'the page holds the verse that was being read');
      matrix.push({ tag, meaning, tabs, reached, firstShown, passed: true });
      console.log(JSON.stringify(matrix.at(-1)));
    }
    assert.deepEqual(errors, [], 'zero renderer errors');
    fs.writeFileSync(path.join(evidence, 'results.json'), JSON.stringify({ matrix, errors }, null, 2));
    console.log(JSON.stringify({ passed: matrix.length, errors: errors.length }));
    app.exit(0);
  })().catch(async error => { console.error(error); console.error(JSON.stringify({ errors })); try { await shot('failure'); } finally { app.exit(1); } });
});
require('../../dist/main/index.js');
