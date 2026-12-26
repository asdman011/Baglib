// KEY-749 live check: the reader's slim bar (Menu, Edit, Organize, Convert), the Menu panel, the floating tool dock,
// reading mode and Full view, on a real Arabic or English PDF.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.BAGLIB_K749_PROFILE;
const evidence = process.env.BAGLIB_K749_EVIDENCE;
const lang = process.env.BAGLIB_K749_LANG === 'en' ? 'en' : 'ar';
const theme = process.env.BAGLIB_K749_THEME === 'light' ? 'light' : 'dark';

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
    const book = lang === 'ar'
      ? { id: 'k749-ar-book', title: 'الدفاع عن أراضي المسلمين', author: 'عبد الله عزام', file: 'tests/real-files/pdf/ar/text-layer/الدفاع عن اراضي المسلمين اهم فروض الاعيان للشيخ عبدالله عزام.pdf' }
      : { id: 'k749-en-book', title: 'Why Lyrics Last', author: 'Brian Boyd', file: 'tests/real-files/pdf/en/text-layer/Why lyrics last_ evolution, cognition, and Shakesp.pdf' };
    await evaluate(`window.electronAPI.addBook(${JSON.stringify({
      id: book.id, title: book.title, author: book.author, bookType: 'digital', digitalFormat: 'PDF', filePath: path.join(repoRoot, book.file),
      readingStatus: 'unread', readingProgress: 0, categories: [], tags: [], lendingHistory: [],
    })})`);

    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-shell');
    await until("!document.querySelector('[data-splash-brand]')", 'splash-gone');
    await evaluate(`document.documentElement.classList.toggle('dark', ${theme === 'dark'});`);
    const directNav = await evaluate("!!document.querySelector('[data-nav-item=\"library\"]')");
    if (directNav) await evaluate("document.querySelector('[data-nav-item=\"library\"]').click()");
    else {
      await evaluate("document.querySelector('[data-app-launcher]')?.click()");
      await until("!!document.querySelector('[data-app-launcher-panel=\"open\"] [data-nav-item=\"library\"]')", 'launcher-library');
      await evaluate("document.querySelector('[data-app-launcher-panel=\"open\"] [data-nav-item=\"library\"]').click()");
    }
    await until("!!document.querySelector('[data-library-book-card] [data-card-read-button]')", 'library-card');
    await evaluate("document.querySelector('[data-library-book-card] [data-card-read-button]').click()");
    await until("!!document.querySelector('[data-reader-bar-section]') && !!document.querySelector('[data-reader-tool-dock]')", 'reader-bar-and-dock', 300);
    await until("[...document.querySelectorAll('canvas')].some(c => c.width > 200 && c.height > 200)", 'pdf-page-drawn', 300);
    await pause(800);
    const screenshots = [];
    const r = { dir: await evaluate('document.documentElement.dir') };

    // The bar: Back, then Menu, Edit, Organize, Convert on one row; no book title (it is on the app's tab).
    Object.assign(r, await evaluate(`(() => {
      const sections = [...document.querySelectorAll('[data-reader-bar-section]')];
      const header = sections[0].closest('header');
      const back = header.querySelector('button');
      const menu = sections[0].getBoundingClientRect(); const b = back.getBoundingClientRect();
      const rtl = document.documentElement.dir === 'rtl';
      return {
        titleInBar: header.textContent.includes(${JSON.stringify(book.title)}),
        barSections: sections.map(e => e.dataset.readerBarSection),
        barLabels: sections.map(e => e.textContent.trim()),
        barMirrored: rtl ? menu.right <= b.left + 1 : menu.left >= b.right - 1,
        oneRow: sections.every(e => Math.abs(e.getBoundingClientRect().top - menu.top) < 2),
        barHeight: Math.round(header.getBoundingClientRect().height),
      };
    })()`));
    screenshots.push(await shot('reader'));

    // Menu: file and save sections, then all the tools.
    await evaluate("document.querySelector('[data-reader-bar-section=\"menu\"]').click()");
    await until("!!document.querySelector('[data-reader-file-menu]')", 'menu-panel');
    await pause(400);
    r.menuHasFileSection = await evaluate("['[data-reader-recent]','[data-reader-create]','[data-reader-combine]','[data-reader-save-as-other]','[data-reader-protect]'].every(s => !!document.querySelector(s))");
    r.menuSections = await evaluate("[...document.querySelectorAll('[data-pdf-tool-directory] section[data-tool-section]')].map(e => e.dataset.toolSection)");
    r.menuHasAllTools = r.menuSections.length >= 4;
    Object.assign(r, await evaluate(`(() => {
      const panel = document.querySelector('[data-reader-chrome="tools"]').getBoundingClientRect();
      const dock = document.querySelector('[data-reader-tool-dock]').getBoundingClientRect();
      const rtl = document.documentElement.dir === 'rtl';
      return { menuPanelOnStartSide: rtl ? panel.right > window.innerWidth - 40 : panel.left < 40,
        dockClearOfPanel: rtl ? dock.right <= panel.left + 1 : dock.left >= panel.right - 1 };
    })()`));
    await evaluate("document.querySelector('[data-reader-recent]').click()"); await pause(300);
    screenshots.push(await shot('menu-panel'));

    // Edit: the same panel, only the Edit group.
    await evaluate("document.querySelector('[data-reader-bar-section=\"annotate\"]').click()");
    await until("!!document.querySelector('[data-pdf-tool-only=\"annotate\"]')", 'edit-panel');
    await pause(300);
    r.editSections = await evaluate("[...document.querySelectorAll('[data-pdf-tool-directory] section[data-tool-section]')].map(e => e.dataset.toolSection)");
    r.editShowsOnlyItsGroup = r.editSections.length === 1 && r.editSections[0] === 'annotate' && !(await evaluate("!!document.querySelector('[data-reader-file-menu]')"));
    screenshots.push(await shot('edit-panel'));
    await evaluate("document.querySelector('[data-reader-bar-section=\"annotate\"]').click()");
    await until("!document.querySelector('[data-pdf-tool-directory]')", 'edit-panel-closed');
    await pause(300);

    // The dock: at the window's edge on the start side (KEY-828); it moves, is saved, resets, hides and comes back.
    const dockBox = () => evaluate("(() => { const d = document.querySelector('[data-reader-tool-dock]'); if (!d) return null; const x = d.getBoundingClientRect(); return { left: x.left, right: x.right, top: x.top, width: x.width, height: x.height, placed: d.dataset.dockPlaced, tools: [...d.querySelectorAll('[data-dock-tool]')].map(e => e.dataset.dockTool) }; })()");
    const width = await evaluate('window.innerWidth');
    const before = await dockBox();
    r.dockShown = !!before;
    r.dockOnStartSide = r.dir === 'rtl' ? before.left > width / 2 : before.right < width / 2;
    const grip = await evaluate("(() => { const g = document.querySelector('[data-dock-grip]').getBoundingClientRect(); return { x: Math.round(g.left + g.width / 2), y: Math.round(g.top + g.height / 2) }; })()");
    const step = r.dir === 'rtl' ? -1 : 1;
    win.webContents.sendInputEvent({ type: 'mouseDown', x: grip.x, y: grip.y, button: 'left', clickCount: 1 });
    for (let i = 1; i <= 10; i += 1) { win.webContents.sendInputEvent({ type: 'mouseMove', x: grip.x + step * 30 * i, y: grip.y + 8 * i, button: 'left' }); await pause(30); }
    win.webContents.sendInputEvent({ type: 'mouseUp', x: grip.x + step * 300, y: grip.y + 80, button: 'left', clickCount: 1 });
    await pause(400);
    const moved = await dockBox();
    const saved = await evaluate("JSON.parse(localStorage.getItem('baglib.reader.toolDock.v1') || 'null')");
    r.dockMove = { before: [before.left, before.top], after: [moved.left, moved.top], saved: saved?.position };
    r.dockMovedAndSaved = moved.placed === 'moved' && !!saved?.position && Math.abs(moved.left - before.left) > 200;
    screenshots.push(await shot('dock-moved'));
    const dockMenu = async label => {
      await evaluate("document.querySelector('[data-dock-options]').click()");
      await until("!!document.querySelector('[data-baglib-menu]')", `dock-menu-${label}`);
      await evaluate(`document.querySelector('[data-baglib-menu] [data-menu-action="${label}"]').click()`);
      await pause(400);
    };
    await dockMenu('dock-reset-position');
    const reset = await dockBox();
    r.dockResetPosition = reset.placed === 'default' && Math.abs(reset.left - before.left) < 2 && Math.abs(reset.top - before.top) < 2;
    await dockMenu('dock-hide');
    r.dockHidden = !(await dockBox());
    await evaluate("document.querySelector('[data-pdf-header-more]').click()");
    await until("!!document.querySelector('[data-baglib-menu] [data-menu-action=\"reader-show-dock\"]')", 'show-dock-item');
    await evaluate("document.querySelector('[data-baglib-menu] [data-menu-action=\"reader-show-dock\"]').click()");
    await pause(400);
    r.dockShownAgain = !!(await dockBox());

    // Customize: remove one tool, add another.
    await dockMenu('dock-customize');
    await until("!!document.querySelector('[data-dock-customize]')", 'customize');
    await evaluate("document.querySelector('[data-dock-remove=\"strike\"]').click()"); await pause(200);
    await evaluate("document.querySelector('[data-dock-add=\"stamp\"]').click()"); await pause(300);
    screenshots.push(await shot('customize'));
    const customized = await dockBox();
    r.customizeRemoved = !customized.tools.includes('strike');
    r.customizeAdded = customized.tools.includes('stamp');
    r.dockTools = customized.tools;
    await evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await until("!document.querySelector('[data-dock-customize]')", 'customize-closed');
    await pause(300);

    // Reading mode: the top bar and the dock step aside for the small bar at the foot of the page; Esc brings them back.
    await evaluate("document.querySelector('[data-reader-reading-mode]').click()");
    await until("!!document.querySelector('[data-reader-reading-pill]')", 'reading-pill');
    await pause(500);
    r.readingPill = await evaluate("!!document.querySelector('[data-reader-reading-pill]') && !document.querySelector('[data-reader-bar-section]') && !document.querySelector('[data-reader-tool-dock]')");
    r.pillInside = await evaluate("(() => { const p = document.querySelector('[data-reader-reading-pill]').getBoundingClientRect(); return p.left >= 0 && p.right <= window.innerWidth && p.bottom <= window.innerHeight; })()");
    screenshots.push(await shot('reading-mode'));
    await evaluate("document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await pause(500);
    r.readingPillLeftWithEscape = await evaluate("!document.querySelector('[data-reader-reading-pill]') && !!document.querySelector('[data-reader-bar-section]') && !!document.querySelector('[data-reader-tool-dock]')");

    // Full view: the whole screen, over the app's tabs; leaving full screen brings the bars back.
    await evaluate("document.querySelector('[data-reader-focus-toggle]').click()");
    await until('!!document.fullscreenElement', 'full-screen-on', 50);
    await pause(900);
    r.fullViewOn = await evaluate("(() => { const root = document.querySelector('[data-reader-focus-mode]'); if (!root) return false; const x = root.getBoundingClientRect(); const top = document.elementFromPoint(Math.round(window.innerWidth / 2), 60); return x.top === 0 && Math.abs(x.height - window.innerHeight) < 2 && Math.abs(x.width - window.innerWidth) < 2 && !document.querySelector('[data-reader-tool-dock]') && root.contains(top); })()");
    screenshots.push(await shot('full-view'));
    await evaluate('document.exitFullscreen()');
    await until('!document.fullscreenElement', 'full-screen-off', 50);
    await pause(600);
    r.fullViewOff = await evaluate("!document.querySelector('[data-reader-focus-mode]') && !!document.querySelector('[data-reader-tool-dock]')");

    fs.writeFileSync(path.join(evidence, `result-${lang}-${theme}.json`), JSON.stringify({ ...r, screenshots, consoleErrors, pageErrors }, null, 2));
    app.exit(0);
  })().catch(async (err) => {
    try { fs.writeFileSync(path.join(evidence, `${lang}-${theme}-failure.png`), (await win.webContents.capturePage()).toPNG()); } catch { /* window gone */ }
    fs.writeFileSync(path.join(evidence, `error-${lang}-${theme}.txt`), String(err?.stack || err) + '\n' + consoleErrors.join('\n'));
    app.exit(1);
  });
});
