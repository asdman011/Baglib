// See run.mjs.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const directory = path.resolve(process.env.BAGLIB_LIVE_DIR);
const evidence = process.env.BAGLIB_LIVE_EVIDENCE;
const lang = process.env.BAGLIB_LIVE_LANG || 'en';
const stage = process.env.BAGLIB_STAGE || 'stage1';

assert.equal(path.dirname(directory), fs.realpathSync('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const consoleErrors = [];
let started = false;

app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;

  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 3) consoleErrors.push(String(message).slice(0, 300));
  });

  const evaluate = code =>
    win.webContents.executeJavaScript(code, true).catch(error => {
      throw Error(error.message + ': ' + code.slice(0, 180));
    });

  const until = async (code, label = code, tries = 200) => {
    for (let i = 0; i < tries; i++) {
      try {
        if (await evaluate(code)) return true;
      } catch {}
      await pause(200);
    }
    throw Error('Timeout: ' + label);
  };

  const results = [];
  const check = (name, value, more) => {
    results.push(Boolean(value));
    console.log('CHECK', stage, lang, name, value ? 'ok' : 'FAULT', more === undefined ? '' : JSON.stringify(more));
  };

  const shot = async name => {
    await pause(350);
    const png = (await win.webContents.capturePage()).toPNG();
    fs.writeFileSync(path.join(evidence, `${name}-${lang}.png`), png);
  };

  (async () => {
    win.setContentSize(1300, 900);
    win.show();

    await until('!!window.electronAPI?.addons?.list && !!document.querySelector("[data-app-shell]")', 'boot');

    if (stage === 'stage1') {
      await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true })");
      await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
      await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`);

      // Import real AR and EN PDF books (read-only) to verify core stays intact.
      const inputs = JSON.parse(fs.readFileSync(path.join(directory, 'inputs.json'), 'utf8'));
      for (const item of inputs) {
        await evaluate(
          `window.electronAPI.addBook({ id: ${JSON.stringify(item.id)}, title: ${JSON.stringify(item.title)}, author: ${JSON.stringify(item.author)}, filePath: ${JSON.stringify(item.filename)}, format: 'pdf' })`
        );
      }

      await win.loadURL('http://localhost:3000');
      await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-lang');
      await until("!document.querySelector('[data-splash-brand]')", 'splash-clear');
      await pause(600);

      const expectedDir = lang === 'ar' ? 'rtl' : 'ltr';
      const actualDir = await evaluate('document.documentElement.dir');
      check('UI direction matches language', actualDir === expectedDir, { actualDir, expectedDir });

      // (e) Core cannot be turned off via IPC and core views/real books work.
      const beforeCoreAttempt = await evaluate('window.electronAPI.addons.list()');
      for (const coreId of ['library', 'reader', 'notes', 'search', 'settings', 'features', 'addons']) {
        await evaluate(`window.electronAPI.addons.setEnabled(${JSON.stringify(coreId)}, false)`);
      }
      const afterCoreAttempt = await evaluate('window.electronAPI.addons.list()');
      const hasCoreInList = afterCoreAttempt.some(a => ['library', 'reader', 'notes', 'search', 'settings', 'features', 'addons'].includes(a.id));
      check('core library/reader/notes/settings/addons cannot be turned off', !hasCoreInList && afterCoreAttempt.length === beforeCoreAttempt.length && afterCoreAttempt.every(a => a.enabled), {
        count: afterCoreAttempt.length,
        hasCoreInList,
      });

      // Open Library and verify both real AR and EN books load and open in Reader.
      await evaluate("document.querySelector('[data-nav-item=\"library\"]').click()");
      await until('document.body.innerText.includes("الدفاع عن أراضي المسلمين") && document.body.innerText.includes("Why lyrics last")', 'real-books-in-library');
      check('both real AR and EN books appear in core Library', true);

      // Open Arabic real book in Reader and verify PDF canvas renders
      await evaluate(`(() => {
        const el = [...document.querySelectorAll('h3, h4, button, [role="button"], article')].find(n => (n.textContent || '').includes('الدفاع عن أراضي المسلمين'));
        const card = el?.closest('article, [data-book-card], [role="button"]') || el;
        card?.click();
      })()`);
      await until("document.querySelectorAll('canvas').length > 0", 'ar-book-reader-canvas', 150);
      check('real Arabic PDF opens in core Reader', true);

      // Return to Library and open English real book in Reader
      await evaluate("document.querySelector('[data-nav-item=\"library\"]').click()");
      await until('document.body.innerText.includes("Why lyrics last")', 'library-again');
      await evaluate(`(() => {
        const el = [...document.querySelectorAll('h3, h4, button, [role="button"], article')].find(n => (n.textContent || '').includes('Why lyrics last'));
        const card = el?.closest('article, [data-book-card], [role="button"]') || el;
        card?.click();
      })()`);
      await until("document.querySelectorAll('canvas').length > 0", 'en-book-reader-canvas', 150);
      check('real English PDF opens in core Reader', true);

      // Open Notes to verify core Notes stays working
      await evaluate("document.querySelector('[data-nav-item=\"notes\"]').click()");
      await pause(400);
      const notesCardGone = await evaluate("!document.querySelector('[data-addon-required-card]')");
      check('core Notes screen opens normally', notesCardGone);

      // (a) Open Settings -> Add-ons page
      await evaluate("document.querySelector('[data-nav-item=\"settings\"]').click()");
      await until("!!document.querySelector('[data-settings-entry=\"features\"]')", 'settings-directory');
      await evaluate("document.querySelector('[data-settings-entry=\"features\"]').click()");
      await until("!!document.querySelector('[data-features-settings]') && !!document.querySelector('[data-addons-settings]')", 'addons-settings-page');

      const pageInfo = await evaluate(`(() => {
        const groups = [...document.querySelectorAll('[data-addon-group]')].map(el => el.getAttribute('data-addon-group'));
        const cards = [...document.querySelectorAll('[data-addon-card]')].map(el => el.getAttribute('data-addon-card'));
        const neededByPdfTools = document.querySelector('[data-addon-needed-by="pdfTools"]')?.textContent?.trim() || '';
        const hasSourceFeed = !!document.querySelector('[data-source-feed-status]') || !!document.querySelector('[data-features-settings]');
        return { groups, cards, neededByPdfTools, hasSourceFeed };
      })()`);
      check(
        '(a) Add-ons page lists all 18 add-ons grouped by all 4 kinds with Needed-by metadata',
        JSON.stringify(pageInfo.groups) === JSON.stringify(['data', 'engine', 'feature', 'builtin']) &&
          pageInfo.cards.length === 18 &&
          pageInfo.neededByPdfTools.length > 0 &&
          !pageInfo.cards.includes('library') &&
          !pageInfo.cards.includes('reader') &&
          !pageInfo.cards.includes('notes') &&
          !pageInfo.cards.includes('settings'),
        pageInfo
      );

      // Wide screenshot of Add-ons settings page
      await shot('addons-settings-wide');

      // 360px narrow screenshot & overflow check of Add-ons settings page
      win.setContentSize(360, 800);
      await pause(400);
      const addonsOverflow360 = await evaluate(`(() => {
        const modal = document.querySelector('[data-ui-dialog="modal"]');
        const content = document.querySelector('[data-addons-settings]');
        return {
          docOverflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
          modalOverflow: modal ? Math.max(0, modal.scrollWidth - modal.clientWidth) : -1,
          contentOverflow: content ? Math.max(0, content.scrollWidth - content.clientWidth) : -1,
        };
      })()`);
      check('Add-ons page has 0px horizontal overflow at 360px', addonsOverflow360.docOverflow === 0 && addonsOverflow360.contentOverflow === 0, addonsOverflow360);
      await shot('addons-settings-360');

      win.setContentSize(1300, 900);
      await pause(300);

      // (b) Turn off Feed using the switch on the Add-ons page
      await evaluate("document.querySelector('[data-addon-toggle=\"feed\"]').click()");
      await until("document.querySelector('[data-addon-toggle=\"feed\"]')?.getAttribute('aria-checked') === 'false'", 'feed-toggled-off');
      const feedCardState = await evaluate("document.querySelector('[data-addon-card=\"feed\"] [data-addon-state]')?.getAttribute('data-addon-state')");
      check('(b) Feed switch toggles to Off', feedCardState === 'off', feedCardState);

      // Close Add-ons modal
      await evaluate("document.querySelector('[data-ui-dialog=\"modal\"] button[aria-label]')?.click()");
      await until("!document.querySelector('[data-addons-settings]')", 'modal-closed');

      // Check Settings Directory: rss is hidden, features (Add-ons) remains visible
      const settingsCheck = await evaluate(`({
        hasRss: !!document.querySelector('[data-settings-entry="rss"]'),
        hasFeatures: !!document.querySelector('[data-settings-entry="features"]'),
      })`);
      check('(b) Feed setting (rss) leaves Settings Directory while Add-ons stays', !settingsCheck.hasRss && settingsCheck.hasFeatures, settingsCheck);

      // Check App Launcher / nav: feed is hidden, library/notes/settings stay
      const navCheck = await evaluate(`({
        hasFeed: !!document.querySelector('[data-nav-item="feed"]'),
        hasLibrary: !!document.querySelector('[data-nav-item="library"]'),
        hasNotes: !!document.querySelector('[data-nav-item="notes"]'),
        hasSettings: !!document.querySelector('[data-nav-item="settings"]'),
      })`);
      check('(b) Feed leaves App Launcher nav while core items stay', !navCheck.hasFeed && navCheck.hasLibrary && navCheck.hasNotes && navCheck.hasSettings, navCheck);

      // Check Command Palette (quick empty view AND typed search)
      await evaluate("document.querySelector('header button[aria-label]').closest('header').querySelector('[aria-label*=\"بحث\"], [aria-label*=\"Search\"]').click()");
      await until("!!document.querySelector('[data-global-search-modal]')", 'command-palette-open');
      const feedLabel = lang === 'ar' ? 'الرافد' : 'Feed';
      const quickHasFeed = await evaluate(`(() => {
        const modal = document.querySelector('[data-global-search-modal]');
        return [...modal.querySelectorAll('button')].some(b => {
          const first = b.querySelector('span span')?.textContent?.trim();
          return first === ${JSON.stringify(feedLabel)};
        });
      })()`);
      // Also type the Feed query into the command palette search input
      await evaluate(`(() => {
        const input = document.querySelector('[data-global-search-modal] input');
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(input, ${JSON.stringify(feedLabel)});
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      await pause(600);
      const searchHasFeedCommand = await evaluate(`(() => {
        const modal = document.querySelector('[data-global-search-modal]');
        const cmdGroup = modal.querySelector('[data-global-search-group="commands"]');
        if (!cmdGroup) return false;
        return [...cmdGroup.querySelectorAll('[data-global-search-title]')].some(el => el.textContent.trim() === ${JSON.stringify(feedLabel)});
      })()`);
      check('(b) Feed leaves Command Palette quick list and command search', !quickHasFeed && !searchHasFeedCommand, { quickHasFeed, searchHasFeedCommand });

      // Close command palette
      await evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
      await pause(200);

      // Save a Feed tab in workspace.tabs.v1 and restoreFocus:'last' so Stage 2 (real restart) restores it!
      await evaluate(`window.electronAPI.settings.set('workspace.prefs.v1', { restoreTabs: true, restoreFocus: 'last', linkTarget: 'new', shareSourceOnly: false })`);
      await evaluate(`window.electronAPI.settings.set('workspace.tabs.v1', {
        activeId: 'tab-feed',
        tabs: [
          { id: 'tab-feed', openedAt: Date.now(), lastActiveAt: Date.now(), history: [{ view: 'feed', title: '' }], index: 0 },
          { id: 'tab-lib', openedAt: Date.now() - 1000, lastActiveAt: Date.now() - 1000, history: [{ view: 'library', title: '' }], index: 0 },
        ],
      })`);

      check('zero renderer console errors in stage1', consoleErrors.length === 0, consoleErrors);
      console.log('RESULT', stage, lang, results.every(Boolean) ? 'PASS' : 'FAIL', `${results.filter(Boolean).length}/${results.length}`);
      app.exit(results.every(Boolean) ? 0 : 1);
      return;
    }

    // stage2: REAL APP RESTART on the same throwaway profile
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'restart-app');
    await until("!document.querySelector('[data-splash-brand]')", 'restart-splash');
    await pause(800);

    // (d) State survives app restart
    const persisted = await evaluate('window.electronAPI.addons.list()');
    const feedStatus = persisted.find(a => a.id === 'feed');
    const navStillHidesFeed = await evaluate("!document.querySelector('[data-nav-item=\"feed\"]')");
    check('(d) Feed disabled state survives app restart', feedStatus?.enabled === false && navStillHidesFeed, { feedStatus, navStillHidesFeed });

    // (c) Restored Feed tab shows the "Needs X" card (never a blank screen)
    await until("!!document.querySelector('[data-addon-required-card=\"feed\"]') && !!document.querySelector('[data-addon-turn-on=\"feed\"]')", 'needs-x-card');
    const cardText = await evaluate("document.querySelector('[data-addon-required-card=\"feed\"]')?.innerText?.trim() || ''");
    check('(c) restored turned-off Feed tab shows Needs X card with Turn on button', cardText.length > 20, { snippet: cardText.slice(0, 120) });

    // Wide screenshot of "Needs X" card
    await shot('addon-required-wide');

    // 360px narrow screenshot & overflow check of "Needs X" card
    win.setContentSize(360, 800);
    await pause(400);
    const cardOverflow360 = await evaluate(`({
      docOverflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
      cardOverflow: (() => {
        const c = document.querySelector('[data-addon-required-card="feed"]');
        return c ? Math.max(0, c.scrollWidth - c.clientWidth) : -1;
      })(),
    })`);
    check('Needs X card has 0px horizontal overflow at 360px', cardOverflow360.docOverflow === 0 && cardOverflow360.cardOverflow === 0, cardOverflow360);
    await shot('addon-required-360');

    win.setContentSize(1300, 900);
    await pause(300);

    // Click "Turn on" on the Needs X card -> Feed screen comes right back!
    await evaluate("document.querySelector('[data-addon-turn-on=\"feed\"]').click()");
    await until("!document.querySelector('[data-addon-required-card=\"feed\"]') && !!document.querySelector('[data-feed-stream-pane]')", 'feed-restored');
    const navFeedBack = await evaluate("!!document.querySelector('[data-nav-item=\"feed\"]')");
    const listAfterTurnOn = await evaluate('window.electronAPI.addons.list()');
    const feedReenabled = listAfterTurnOn.find(a => a.id === 'feed')?.enabled === true;
    check('(c) clicking Turn on brings the Feed screen and nav item back', navFeedBack && feedReenabled, { navFeedBack, feedReenabled });
    await shot('addon-restored-feed-wide');

    check('zero renderer console errors in stage2', consoleErrors.length === 0, consoleErrors);
    console.log('RESULT', stage, lang, results.every(Boolean) ? 'PASS' : 'FAIL', `${results.filter(Boolean).length}/${results.length}`);
    app.exit(results.every(Boolean) ? 0 : 1);
  })().catch(async error => {
    console.log('RESULT', stage, lang, 'ERROR', error.message);
    try {
      fs.writeFileSync(path.join(evidence, `failure-${stage}-${lang}.png`), (await win.webContents.capturePage()).toPNG());
    } catch {}
    app.exit(2);
  });
});

require('../../dist/main/index.js');
