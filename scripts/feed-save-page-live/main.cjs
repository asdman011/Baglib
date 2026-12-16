// KEY-661 live check: opens the integrated browser in Arabic (RTL) and English (LTR) on a throwaway profile,
// verifies "Save page as article" blocks BBC homepage with a warning, saves a real BBC article into Read later,
// blocks duplicate saves with an info notice, and opens the saved article in the Feed Clean Reader.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const profile = path.resolve(process.env.BAGLIB_LIVE_DIR);
const evidence = path.resolve(process.env.BAGLIB_LIVE_EVIDENCE);
const lang = process.env.BAGLIB_LIVE_LANG === 'en' ? 'en' : 'ar';
const articleUrl = process.env.BAGLIB_LIVE_ARTICLE_URL;
assert.equal(path.dirname(profile), fs.realpathSync('.baglib-data'));
assert.ok(articleUrl, 'live BBC article URL is required');

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
let started = false;

require('../../dist/main/index.js');

app.on('browser-window-created', (_event, win) => {
  if (started) return;
  started = true;

  const evaluate = (code) =>
    win.webContents.executeJavaScript(code, true).catch((err) => {
      throw new Error(`${err.message} :: ${code.slice(0, 140)}`);
    });
  const until = async (code, label, tries = 240, every = 250) => {
    for (let i = 0; i < tries; i++) {
      try {
        if (await evaluate(code)) return true;
      } catch {
        // still loading
      }
      await pause(every);
    }
    throw new Error(`timed out: ${label}`);
  };
  const shot = async (name) => {
    await pause(400);
    fs.writeFileSync(path.join(evidence, `${name}-${lang}.png`), (await win.webContents.capturePage()).toPNG());
  };

  (async () => {
    const checks = [];
    const check = (name, ok, detail) => {
      checks.push({ name, ok: Boolean(ok), detail });
      console.log('CHECK', lang, name, ok ? 'PASS' : 'FAIL', detail === undefined ? '' : JSON.stringify(detail));
    };

    try {
      win.setContentSize(1360, 900);
      await until('!!window.electronAPI?.feed && !!document.querySelector("[data-app-shell]")', 'boot');
      await evaluate("window.electronAPI.settings.set('onboarding.v1', {seen: true})");
      await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
      await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`);
      await win.loadURL('http://localhost:3000');
      await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-lang');
      await until("!document.querySelector('[data-splash-brand]')", 'splash');
      await pause(500);

      // Navigate to Feed
      await evaluate("document.querySelector('[data-nav-item=feed]')?.click()");
      await until('!!document.querySelector("[data-feed-stream-pane]")', 'feed-view');

      // 1. Open BBC homepage in the integrated browser and verify Save page warns and does not save
      await evaluate(`window.dispatchEvent(new CustomEvent('baglib:feed-open-url', { detail: { url: 'https://www.bbc.com/news' } }))`);
      await until('!!document.querySelector("[data-feed-save-page-article]")', 'save-btn-home');
      await pause(1500);
      await evaluate('document.querySelector("[data-feed-save-page-article]").click()');
      await until('!!document.querySelector("[data-feed-save-page-status]")', 'home-warning', 120, 250);
      const homeTone = await evaluate('document.querySelector("[data-feed-save-page-status]")?.getAttribute("data-feed-save-page-status")');
      const homeText = await evaluate('document.querySelector("[data-feed-save-page-status]")?.textContent?.trim()');
      const savedAfterHome = await evaluate('window.electronAPI.feed.listItems({ smartView: "saved_later" })');
      check('homepage shows warning and is not saved', homeTone === 'warning' && savedAfterHome.length === 0, { homeTone, homeText, count: savedAfterHome.length });

      // 2. Open the real BBC article in the integrated browser and save it
      await evaluate(`window.dispatchEvent(new CustomEvent('baglib:feed-open-url', { detail: { url: ${JSON.stringify(articleUrl)} } }))`);
      await until('!!document.querySelector("[data-feed-save-page-article]")', 'save-btn-article');
      await until(`(document.querySelector("[data-feed-save-page-article]")?.disabled === false)`, 'save-btn-enabled');
      // Wait briefly for the page DOM to settle
      await pause(3500);
      await evaluate('document.querySelector("[data-feed-save-page-article]").click()');
      await until('!!document.querySelector("[data-feed-save-page-status]")', 'article-saved-status', 120, 250);
      const saveTone = await evaluate('document.querySelector("[data-feed-save-page-status]")?.getAttribute("data-feed-save-page-status")');
      const saveText = await evaluate('document.querySelector("[data-feed-save-page-status]")?.textContent?.trim()');
      const savedAfterFirst = await evaluate('window.electronAPI.feed.listItems({ smartView: "saved_later" })');
      check('real BBC article saves into Read later', saveTone === 'success' && savedAfterFirst.length === 1, {
        saveTone,
        saveText,
        count: savedAfterFirst.length,
        title: savedAfterFirst[0]?.title,
      });
      await shot('saved-browser');

      // 3. Click Save page a second time -> already saved info notice, still only 1 item
      await evaluate('document.querySelector("[data-feed-save-page-article]").click()');
      await until('document.querySelector("[data-feed-save-page-status]")?.getAttribute("data-feed-save-page-status") === "info"', 'already-saved-status', 120, 250);
      const dupTone = await evaluate('document.querySelector("[data-feed-save-page-status]")?.getAttribute("data-feed-save-page-status")');
      const dupText = await evaluate('document.querySelector("[data-feed-save-page-status]")?.textContent?.trim()');
      const savedAfterSecond = await evaluate('window.electronAPI.feed.listItems({ smartView: "saved_later" })');
      check('duplicate save reports already saved without duplicating', dupTone === 'info' && savedAfterSecond.length === 1, {
        dupTone,
        dupText,
        count: savedAfterSecond.length,
      });

      // 4. Switch to Read later in the sidebar and open the saved article in Clean Reader
      const readLaterLabel = lang === 'ar' ? 'القراءة لاحقاً' : 'Read Later';
      await evaluate(`(() => {
        const btns = [...document.querySelectorAll('button')];
        const closeBtn = btns.find(b => b.getAttribute('aria-label') === ${JSON.stringify(lang === 'ar' ? 'إغلاق' : 'Close')});
        if (closeBtn) closeBtn.click();
      })()`);
      await pause(300);
      await evaluate(`(() => {
        const btns = [...document.querySelectorAll('button')];
        const target = btns.find(b => b.textContent && b.textContent.includes(${JSON.stringify(readLaterLabel)}));
        if (target) target.click();
      })()`);
      await until('!!document.querySelector("[data-feed-stream-pane] div.p-3.cursor-pointer")', 'read-later-item');
      await evaluate('document.querySelector("[data-feed-stream-pane] div.p-3.cursor-pointer").click()');
      await until('!!document.querySelector("article") && (document.querySelector("article")?.textContent?.trim()?.length || 0) > 150', 'reader-content', 80, 250);
      const readerLen = await evaluate('document.querySelector("article")?.textContent?.trim()?.length || 0');
      check('saved article opens cleanly in Feed reader', readerLen > 150, { readerLen });
      await shot('read-later-reader');

      const passed = checks.every((c) => c.ok);
      fs.writeFileSync(path.join(evidence, `report-${lang}.json`), JSON.stringify({ lang, articleUrl, passed, checks }, null, 2));
      console.log('RESULT', lang, passed ? 'PASS' : 'FAIL');
      app.exit(passed ? 0 : 1);
    } catch (err) {
      console.error('KEY-661-LIVE-ERROR', lang, err);
      app.exit(2);
    }
  })();
});
