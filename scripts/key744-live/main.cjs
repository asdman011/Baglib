// KEY-744 live check: Book More menu, Edit metadata direct form, overview button, AI panel revision questions chip.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.BAGLIB_K744_PROFILE;
const evidence = process.env.BAGLIB_K744_EVIDENCE;
const lang = process.env.BAGLIB_K744_LANG === 'en' ? 'en' : 'ar';
const theme = process.env.BAGLIB_K744_THEME === 'light' ? 'light' : 'dark';

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let started = false;

require('../../dist/main/index.js');

app.on('browser-window-created', (_event, win) => {
  if (started) return;
  started = true;
  const consoleErrors = [];
  const pageErrors = [];

  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 3 && !/::highlight|Download the React DevTools|net::ERR_/u.test(message)) {
      consoleErrors.push(message.slice(0, 400));
    }
  });
  win.webContents.on('render-process-gone', (_e, details) => {
    pageErrors.push(`render-process-gone: ${JSON.stringify(details)}`);
  });

  const evaluate = (code) =>
    win.webContents.executeJavaScript(code, true).catch((err) => {
      throw new Error(`${err.message} :: ${code.slice(0, 180)}`);
    });

  const until = async (code, label, tries = 160, every = 200) => {
    for (let i = 0; i < tries; i += 1) {
      try {
        if (await evaluate(code)) return;
      } catch { /* still loading */ }
      await pause(every);
    }
    throw new Error(`timed out: ${label}`);
  };

  const shot = async (name) => {
    win.webContents.invalidate();
    await pause(300);
    const out = path.join(evidence, `${lang}-${theme}-${name}.png`);
    fs.writeFileSync(out, (await win.webContents.capturePage()).toPNG());
    return out;
  };

  (async () => {
    win.setContentSize(1400, 900);
    await until('!!window.electronAPI?.settings && !!window.electronAPI?.addBook', 'api');
    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true })");
    await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`).catch(() => undefined);
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}'); localStorage.setItem('baglib-theme', '${theme}');`);

    const repoRoot = path.resolve(__dirname, '../..');
    const arPdf = path.join(repoRoot, 'tests/real-files/pdf/ar/text-layer/الدفاع عن اراضي المسلمين اهم فروض الاعيان للشيخ عبدالله عزام.pdf');
    const enPdf = path.join(repoRoot, 'tests/real-files/pdf/en/text-layer/Why lyrics last_ evolution, cognition, and Shakesp.pdf');
    const arCover = path.join(repoRoot, 'tests/real-files/cover-photos/ar/ar-alrisala-shafii.jpg');
    const enCover = path.join(repoRoot, 'tests/real-files/cover-photos/en/en-guns-germs-steel.jpg');

    await evaluate(`window.electronAPI.addBook(${JSON.stringify({
      id: 'k744-ar-book',
      title: 'الدفاع عن أراضي المسلمين',
      author: 'عبد الله عزام',
      bookType: 'digital',
      digitalFormat: 'PDF',
      filePath: arPdf,
      coverImage: arCover,
      readingStatus: 'unread',
      readingProgress: 0,
      categories: [],
      tags: [],
      lendingHistory: [],
    })})`);
    await evaluate(`window.electronAPI.addBook(${JSON.stringify({
      id: 'k744-en-book',
      title: 'Why Lyrics Last',
      author: 'Brian Boyd',
      bookType: 'digital',
      digitalFormat: 'PDF',
      filePath: enPdf,
      coverImage: enCover,
      readingStatus: 'reading',
      readingProgress: 95,
      categories: [],
      tags: [],
      lendingHistory: [],
    })})`);

    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-shell');
    await until("!document.querySelector('[data-splash-brand]')", 'splash-gone');
    await evaluate(`document.documentElement.classList.toggle('dark', ${theme === 'dark'});`);

    // Navigate to Library
    const directNav = await evaluate("!!document.querySelector('[data-nav-item=\"library\"]')");
    if (directNav) {
      await evaluate("document.querySelector('[data-nav-item=\"library\"]').click()");
    } else {
      await evaluate("document.querySelector('[data-app-launcher]')?.click()");
      await until("!!document.querySelector('[data-app-launcher-panel=\"open\"] [data-nav-item=\"library\"]')", 'launcher-library');
      await evaluate("document.querySelector('[data-app-launcher-panel=\"open\"] [data-nav-item=\"library\"]').click()");
    }
    await until("document.querySelectorAll('[data-library-book-card]').length >= 2", 'library-cards');
    await pause(400);

    const screenshots = [];

    // 1. Open book More menu on the first card
    await evaluate("document.querySelector('[data-library-book-card] [data-card-menu-button]')?.click()");
    await until("!!document.querySelector('[data-baglib-menu]')", 'book-menu-open');
    await pause(250);

    const menuInfo = await evaluate(`(() => {
      const menu = document.querySelector('[data-baglib-menu]');
      const items = [...menu.querySelectorAll('[role="menuitem"]')].map(el => el.getAttribute('data-menu-action'));
      const separators = menu.querySelectorAll('[role="separator"]').length;
      return { items, separators, dir: document.documentElement.dir };
    })()`);
    screenshots.push(await shot('book-menu'));

    // 2. Click Book details -> check overview & Edit metadata button text
    await evaluate("document.querySelector('[data-baglib-menu] [data-menu-action=\"details\"]')?.click()");
    await until("!!document.querySelector('[data-book-detail-overview]')", 'book-overview-open');
    const overviewEditButtonText = await evaluate("document.querySelector('[data-detail-edit]')?.textContent?.trim() || ''");
    // Close overview via Escape
    await evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await until("!document.querySelector('[data-book-detail-overview]')", 'book-overview-closed');
    await pause(200);

    // 3. Re-open book More menu -> click Edit metadata -> must open edit form directly
    await evaluate("document.querySelector('[data-library-book-card] [data-card-menu-button]')?.click()");
    await until("!!document.querySelector('[data-baglib-menu]')", 'book-menu-open-2');
    await evaluate("document.querySelector('[data-baglib-menu] [data-menu-action=\"metadata\"]')?.click()");
    await until("!!document.querySelector('[role=\"dialog\"][aria-modal=\"true\"] input') && !document.querySelector('[data-book-detail-overview]')", 'edit-metadata-form-open');
    const editMetadataOpenedFormDirectly = await evaluate("!document.querySelector('[data-book-detail-overview]') && !!document.querySelector('[role=\"dialog\"][aria-modal=\"true\"] input')");
    await pause(250);
    screenshots.push(await shot('edit-metadata-form'));

    // Close edit form via its Cancel button
    await evaluate(`(() => {
      const dialogs = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')];
      const dialog = dialogs[dialogs.length - 1];
      const cancelBtn = [...(dialog?.querySelectorAll('button') ?? [])].find(b => /^(Cancel|إلغاء)$/i.test((b.textContent || '').trim()));
      cancelBtn?.click();
    })()`);
    await until("!document.querySelector('[role=\"dialog\"][aria-modal=\"true\"]')", 'edit-metadata-closed');
    await pause(200);

    // 4. Re-open book More menu -> click Add to AI -> check AI panel & revision questions chip
    await evaluate("document.querySelector('[data-library-book-card] [data-card-menu-button]')?.click()");
    await until("!!document.querySelector('[data-baglib-menu]')", 'book-menu-open-3');
    await evaluate("document.querySelector('[data-baglib-menu] [data-menu-action=\"add-to-ai\"]')?.click()");
    await until("!!document.querySelector('[data-assistant-panel]')", 'assistant-open');
    await until("!!document.querySelector('[data-assistant-book-revision-questions]')", 'revision-chip');
    const aiRevisionChipPresent = await evaluate("!!document.querySelector('[data-assistant-book-revision-questions]')");
    await pause(250);
    screenshots.push(await shot('ai-panel-book-questions'));

    fs.writeFileSync(
      path.join(evidence, `result-${lang}-${theme}.json`),
      JSON.stringify({
        dir: menuInfo.dir,
        menuIds: menuInfo.items,
        separatorCount: menuInfo.separators,
        overviewEditButtonText,
        editMetadataOpenedFormDirectly,
        aiRevisionChipPresent,
        screenshots,
        consoleErrors,
        pageErrors,
      }, null, 2)
    );
    app.exit(0);
  })().catch((err) => {
    fs.writeFileSync(path.join(evidence, `error-${lang}-${theme}.txt`), String(err?.stack || err));
    app.exit(1);
  });
});
