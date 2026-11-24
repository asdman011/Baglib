// KEY-454 live verification in Electron (ar & en UI, board retirement, migration to edgeless, link resolution, iframe BlockSuite assertions, hash preservation).
const { app } = require('electron');

process.on('uncaughtException', error => {
  console.error(error);
  app.exit(1);
});
process.on('unhandledRejection', error => {
  console.error(error);
  app.exit(1);
});

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');

const mode = process.env.BAGLIB_KEY454_MODE || 'ar';
const expectedDir = mode === 'ar' ? 'rtl' : 'ltr';
const profile = process.env.BAGLIB_KEY454_PROFILE;
const evidence = process.env.BAGLIB_KEY454_EVIDENCE;
assert.equal(path.dirname(profile), fs.realpathSync('.baglib-data'));

app.setPath('userData', profile);
app.setAppPath(process.cwd());

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
setTimeout(() => {
  console.error(`KEY-454 hard timeout (mode=${mode})`);
  app.exit(1);
}, 180_000).unref();

function sha256File(filePath) {
  return createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

// Seed 2 generated boards in <profile>/boards/ before app boot
const boardsDir = path.join(profile, 'boards');
fs.mkdirSync(boardsDir, { recursive: true });

const arBoard = {
  id: 'ar-mind-k454',
  title: 'أصول الفقه',
  preset: 'mind',
  items: [
    { id: 'ar-root', kind: 'card', x: 0, y: 0, w: 220, h: 100, text: 'الأدلة الشرعية', color: 'amber' },
    { id: 'ar-b1', kind: 'card', x: -320, y: -120, w: 200, h: 90, text: 'القرآن الكريم', color: 'sky' },
    { id: 'ar-b2', kind: 'card', x: -320, y: 120, w: 200, h: 90, text: 'السنة النبوية', color: 'emerald' },
  ],
  edges: [
    { id: 'ar-e1', from: 'ar-root', to: 'ar-b1', label: '' },
    { id: 'ar-e2', from: 'ar-root', to: 'ar-b2', label: '' },
  ],
  createdAt: '2026-11-24T10:00:00.000Z',
  updatedAt: '2026-11-24T10:00:00.000Z',
  revision: 1,
};

const enBoard = {
  id: 'en-arrows-k454',
  title: 'Argument Board',
  preset: 'argument',
  items: [
    { id: 'en-c1', kind: 'card', x: 40, y: 40, w: 220, h: 100, text: 'Main Claim', color: 'amber', target: 'quran:hafs:2:255' },
    { id: 'en-c2', kind: 'sticky', x: 340, y: 180, w: 200, h: 90, text: 'Supporting Evidence', color: 'emerald' },
  ],
  edges: [
    { id: 'en-e1', from: 'en-c2', to: 'en-c1', label: 'supports' },
  ],
  createdAt: '2026-11-24T10:05:00.000Z',
  updatedAt: '2026-11-24T10:05:00.000Z',
  revision: 1,
};

const arBoardPath = path.join(boardsDir, 'ar-mind-k454.json');
const enBoardPath = path.join(boardsDir, 'en-arrows-k454.json');
fs.writeFileSync(arBoardPath, JSON.stringify(arBoard, null, 2), 'utf8');
fs.writeFileSync(enBoardPath, JSON.stringify(enBoard, null, 2), 'utf8');
const hashArBefore = sha256File(arBoardPath);
const hashEnBefore = sha256File(enBoardPath);

const consoleErrors = [];
let running = false;

require('../../dist/main/index.js');

async function waitForWindow() {
  const { BrowserWindow } = require('electron');
  for (let i = 0; i < 60; i++) {
    const win = BrowserWindow.getAllWindows().find(w => !w.isDestroyed());
    if (win) return win;
    await pause(500);
  }
  throw new Error('Main window never appeared');
}

async function waitForReady(win) {
  for (let i = 0; i < 60; i++) {
    const ready = await win.webContents.executeJavaScript(
      `Boolean(window.electronAPI && document.querySelector('[data-nav-item="notes"]'))`
    );
    if (ready) return;
    await pause(500);
  }
  throw new Error('Renderer UI did not become ready');
}

async function inspectEditorIframe(win, expectedTitle) {
  for (let i = 0; i < 40; i++) {
    const state = await win.webContents.executeJavaScript(`
      (() => {
        const iframe = document.querySelector('.research-editor-frame');
        const cw = iframe?.contentWindow;
        const re = cw?.__baglibResearchEditor;
        const ed = re?.editor;
        const doc = ed?.doc;
        if (!re?.ready || !ed || !doc) return null;
        if (!cw.__k454ErrorHooked) {
          cw.__k454ErrorHooked = true;
          cw.__k454Errors = [];
          const origErr = cw.console.error.bind(cw.console);
          cw.console.error = (...args) => {
            cw.__k454Errors.push(args.map(a => String(a)).join(' '));
            origErr(...args);
          };
          cw.addEventListener('error', e => cw.__k454Errors.push(String(e.message || e)));
        }
        const surface = doc.getModelsByFlavour('affine:surface')[0];
        if (!surface) return null;
        const title = String(doc.meta?.title || '');
        if (${JSON.stringify(expectedTitle)} && !title.includes(${JSON.stringify(expectedTitle)})) return null;
        try { re.fitToScreen?.(); } catch {}
        const els = surface.elementModels || [];
        const shapes = els.filter(e => e.type === 'shape');
        const connectors = els.filter(e => e.type === 'connector');
        const mindmaps = els.filter(e => e.type === 'mindmap');
        const shapeTexts = shapes.map(s => String(s.text?.toString?.() ?? s.text ?? ''));
        const connectorTexts = connectors.map(c => String(c.text?.toString?.() ?? c.text ?? ''));
        const mindmapNodeCount = mindmaps.reduce((sum, m) => sum + (m.children?.size ?? 0), 0);
        return {
          title,
          mode: ed.mode,
          shapesCount: shapes.length,
          connectorsCount: connectors.length,
          mindmapsCount: mindmaps.length,
          mindmapNodeCount,
          shapeTexts,
          connectorTexts,
          iframeErrors: cw.__k454Errors || [],
        };
      })()
    `);
    if (state) return state;
    await pause(300);
  }
  throw new Error(`Timed out waiting for Research Editor iframe to load "${expectedTitle}"`);
}

async function run() {
  if (running) return;
  running = true;

  const win = await waitForWindow();
  win.webContents.on('did-finish-load', () => {
    void win.webContents
      .executeJavaScript("window.electronAPI?.settings.set('onboarding.v1',{seen:true})")
      .catch(() => {});
  });
  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 3 && !message.includes('::highlight')) {
      consoleErrors.push(message);
    }
  });

  await waitForReady(win);

  // Skip onboarding & set exact language ('ar' or 'en') then reload so UI starts cleanly without welcome modal
  await win.webContents.executeJavaScript(`
    (async () => {
      await window.electronAPI.settings.set('onboarding.v1', { seen: true });
      await window.electronAPI.settings.set('baglib-lang', '${mode}');
      localStorage.setItem('baglib-lang', '${mode}');
    })()
  `);
  win.webContents.reload();
  await waitForReady(win);

  // Wait for StartupSplash to complete and dismiss any FirstRunGuide dialog if it opened
  for (let i = 0; i < 20; i++) {
    const dialogGone = await win.webContents.executeJavaScript(`
      (() => {
        const dialog = document.querySelector('[role="dialog"]');
        if (!dialog) return true;
        const btn = Array.from(dialog.querySelectorAll('button')).find(b => /Skip|تخطي/i.test(b.textContent || ''))
          || dialog.querySelector('button[aria-label]');
        if (btn) btn.click();
        return false;
      })()
    `);
    if (dialogGone) break;
    await pause(350);
  }
  await pause(300);
  const finalUi = await win.webContents.executeJavaScript(`
    ({
      dir: document.documentElement.dir,
      lang: document.documentElement.lang,
      hasDialog: Boolean(document.querySelector('[role="dialog"]')),
    })
  `);
  assert.equal(finalUi.dir, expectedDir, `Expected dir=${expectedDir}, got ${finalUi.dir}`);
  assert.equal(finalUi.lang, mode, `Expected lang=${mode}, got ${finalUi.lang}`);
  assert.equal(finalUi.hasDialog, false, 'Welcome/onboarding dialog must be dismissed before screenshots');

  // Verify Research Editor is available & boards are hidden from nav and notes tabs
  const navCheck = await win.webContents.executeJavaScript(`
    (async () => {
      const editorAvail = await window.electronAPI.researchEditor.available();
      const navBoards = document.querySelector('[data-nav-item="notes-boards"]');
      const navEditor = document.querySelector('[data-nav-item="notes-editor"]');
      return { editorAvail, hasNavBoards: Boolean(navBoards), hasNavEditor: Boolean(navEditor) };
    })()
  `);
  assert.equal(navCheck.editorAvail, true, 'Research editor must be available');
  assert.equal(navCheck.hasNavBoards, false, 'notes-boards must be hidden from nav');
  assert.equal(navCheck.hasNavEditor, true, 'notes-editor must be visible in nav');

  // Open Notes view and confirm Boards tab is hidden
  await win.webContents.executeJavaScript(`
    document.querySelector('[data-nav-item="notes"]')?.click();
  `);
  await pause(800);
  const notesBoardsTab = await win.webContents.executeJavaScript(
    `Boolean(document.querySelector('[data-notes-tab="boards"]'))`
  );
  assert.equal(notesBoardsTab, false, 'Boards tab must be hidden in NotesOverviewView');

  // Wait for migration banner and click Migrate
  for (let i = 0; i < 30; i++) {
    const hasBanner = await win.webContents.executeJavaScript(
      `Boolean(document.querySelector('[data-board-migration-start]'))`
    );
    if (hasBanner) break;
    await pause(300);
  }
  const bannerVisible = await win.webContents.executeJavaScript(
    `Boolean(document.querySelector('[data-board-migration-start]'))`
  );
  assert.equal(bannerVisible, true, 'Migration banner must appear when boards exist');

  const pngBanner = await win.webContents.capturePage();
  fs.writeFileSync(path.join(evidence, `01-migration-banner-${mode}.png`), pngBanner.toPNG());

  await win.webContents.executeJavaScript(`
    document.querySelector('[data-board-migration-start]')?.click();
  `);
  for (let i = 0; i < 40; i++) {
    const done = await win.webContents.executeJavaScript(
      `Boolean(document.querySelector('[data-board-migration-open]'))`
    );
    if (done) break;
    await pause(300);
  }
  const hasUnmappedNotice = await win.webContents.executeJavaScript(
    `Boolean(document.querySelector('[data-board-migration-unmapped]'))`
  );
  assert.equal(hasUnmappedNotice, true, 'Unmapped report must be displayed for card target');

  // Open Research Editor and explicitly open the ARABIC mind map document first
  await win.webContents.executeJavaScript(`
    (async () => {
      document.querySelector('[data-board-migration-open]')?.click();
    })()
  `);
  await pause(1500);

  // Switch to the Arabic mind map in the Research Editor sidebar
  const arDoc = await win.webContents.executeJavaScript(`window.electronAPI.boards.resolveMigrated('ar-mind-k454')`);
  assert.ok(arDoc && arDoc.documentId, 'Arabic mind map must be resolved');
  await win.webContents.executeJavaScript(`
    (() => {
      const row = Array.from(document.querySelectorAll('.research-sidebar-tree-row')).find(el => (el.textContent || '').includes('أصول الفقه'));
      if (row) row.click();
    })()
  `);
  await pause(1200);

  const arCanvas = await inspectEditorIframe(win, 'أصول الفقه');
  assert.equal(arCanvas.mode, 'edgeless', 'Arabic mind map must open in edgeless mode');
  assert.equal(arCanvas.shapesCount, 3, 'Arabic mind map must render 3 shapes');
  assert.equal(arCanvas.mindmapsCount, 1, 'Arabic mind map must render 1 mindmap element');
  assert.equal(arCanvas.mindmapNodeCount, 3, 'Arabic mind map must have 3 nodes');
  assert.ok(arCanvas.shapeTexts.some(t => t.includes('الأدلة الشرعية')), 'Arabic root node text must render');
  assert.ok(arCanvas.shapeTexts.some(t => t.includes('القرآن الكريم')), 'Arabic branch 1 text must render');
  assert.ok(arCanvas.shapeTexts.some(t => t.includes('السنة النبوية')), 'Arabic branch 2 text must render');
  assert.deepEqual(arCanvas.iframeErrors, [], `Iframe errors in AR mindmap: ${arCanvas.iframeErrors.join(' | ')}`);

  await pause(400);
  const pngArMindmap = await win.webContents.capturePage();
  fs.writeFileSync(path.join(evidence, `02-migrated-ar-mindmap-${mode}.png`), pngArMindmap.toPNG());

  // Now open the ENGLISH board with arrows via its sidebar row and verify inside iframe
  const enDoc = await win.webContents.executeJavaScript(`window.electronAPI.boards.resolveMigrated('en-arrows-k454')`);
  assert.ok(enDoc && enDoc.documentId, 'English board must be resolved');
  await win.webContents.executeJavaScript(`
    (() => {
      const row = Array.from(document.querySelectorAll('.research-sidebar-tree-row')).find(el => (el.textContent || '').includes('Argument Board'));
      if (row) row.click();
    })()
  `);
  await pause(1200);

  const enCanvas = await inspectEditorIframe(win, 'Argument Board');
  assert.equal(enCanvas.mode, 'edgeless', 'English board must open in edgeless mode');
  assert.equal(enCanvas.shapesCount, 2, 'English board must render 2 shapes');
  assert.equal(enCanvas.connectorsCount, 1, 'English board must render 1 connector');
  assert.ok(enCanvas.shapeTexts.some(t => t.includes('Main Claim')), 'English claim text must render');
  assert.ok(enCanvas.shapeTexts.some(t => t.includes('Supporting Evidence')), 'English evidence text must render');
  assert.ok(enCanvas.connectorTexts.some(t => t.includes('supports')), 'English connector label must render');
  assert.deepEqual(enCanvas.iframeErrors, [], `Iframe errors in EN board: ${enCanvas.iframeErrors.join(' | ')}`);

  await pause(400);
  const pngEnArrows = await win.webContents.capturePage();
  fs.writeFileSync(path.join(evidence, `03-migrated-en-arrows-${mode}.png`), pngEnArrows.toPNG());

  // Verify original JSON files are byte-identical
  const hashArAfter = sha256File(arBoardPath);
  const hashEnAfter = sha256File(enBoardPath);
  assert.equal(hashArAfter, hashArBefore, 'Original Arabic board JSON must be untouched');
  assert.equal(hashEnAfter, hashEnBefore, 'Original English board JSON must be untouched');

  assert.deepEqual(consoleErrors, [], `Unexpected console errors: ${consoleErrors.join(' | ')}`);

  fs.writeFileSync(
    path.join(evidence, `result-${mode}.json`),
    JSON.stringify({
      mode,
      dir: finalUi.dir,
      lang: finalUi.lang,
      navBoardsHidden: !navCheck.hasNavBoards,
      notesBoardsTabHidden: !notesBoardsTab,
      bannerShown: bannerVisible,
      unmappedShown: hasUnmappedNotice,
      arCanvas,
      enCanvas,
      originalsUnchanged: true,
      consoleErrors,
    }, null, 2),
    'utf8'
  );

  app.exit(0);
}

app.whenReady().then(() => {
  run().catch(err => {
    console.error(err);
    fs.writeFileSync(path.join(evidence, `failure-${mode}.txt`), String(err?.stack || err), 'utf8');
    app.exit(1);
  });
});
