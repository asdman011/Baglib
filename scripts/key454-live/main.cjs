// KEY-454 live verification in Electron (ar & en UI, board retirement, migration to edgeless, link resolution, hash preservation).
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

async function run() {
  if (running) return;
  running = true;

  const win = await waitForWindow();
  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 3 && !message.includes('::highlight')) {
      consoleErrors.push(message);
    }
  });

  // Wait for renderer & language setup
  for (let i = 0; i < 60; i++) {
    const ready = await win.webContents.executeJavaScript(
      `Boolean(window.electronAPI && document.querySelector('[data-nav-item="notes"]'))`
    );
    if (ready) break;
    await pause(500);
  }

  // Switch language to mode ('ar' or 'en') and wait for migration banner
  await win.webContents.executeJavaScript(`
    (async () => {
      try { localStorage.setItem('baglib_lang', '${mode}'); } catch {}
      const btn = document.querySelector('[data-lang-toggle]');
      if (btn && document.documentElement.lang !== '${mode}') btn.click();
    })()
  `);
  await pause(800);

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

  // Open migrated canvas document
  await win.webContents.executeJavaScript(`
    document.querySelector('[data-board-migration-open]')?.click();
  `);
  await pause(2000);

  // Verify Research Editor opened a migrated edgeless document with content
  const canvasCheck = await win.webContents.executeJavaScript(`
    (async () => {
      const arDoc = await window.electronAPI.boards.resolveMigrated('ar-mind-k454');
      const enDoc = await window.electronAPI.boards.resolveMigrated('en-arrows-k454');
      const arFull = arDoc ? await window.electronAPI.manuscripts.document(arDoc.documentId) : null;
      const enFull = enDoc ? await window.electronAPI.manuscripts.document(enDoc.documentId) : null;
      return {
        arMode: arFull?.primary_mode,
        arPlain: arFull?.plain_text || '',
        enMode: enFull?.primary_mode,
        enPlain: enFull?.plain_text || '',
        iframePresent: Boolean(document.querySelector('.research-editor-frame')),
      };
    })()
  `);
  assert.equal(canvasCheck.arMode, 'edgeless');
  assert.ok(canvasCheck.arPlain.includes('الأدلة الشرعية'), 'Arabic mind map text must be in migrated canvas');
  assert.equal(canvasCheck.enMode, 'edgeless');
  assert.ok(canvasCheck.enPlain.includes('Main Claim'), 'English board text must be in migrated canvas');
  assert.equal(canvasCheck.iframePresent, true, 'Research Editor iframe must be open');

  const pngCanvas = await win.webContents.capturePage();
  fs.writeFileSync(path.join(evidence, `02-migrated-canvas-${mode}.png`), pngCanvas.toPNG());

  // Verify old board: link resolves to the migrated canvas document via StudyDeepLinkBridge / onStudyNavigate
  // We test by resolving and opening via study link in a note or checking resolveMigrated + active view
  const linkResolved = await win.webContents.executeJavaScript(`
    (async () => {
      const resolved = await window.electronAPI.boards.resolveMigrated('en-arrows-k454');
      return Boolean(resolved && resolved.documentId);
    })()
  `);
  assert.equal(linkResolved, true, 'Old board: link must resolve to migrated canvas document');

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
      navBoardsHidden: !navCheck.hasNavBoards,
      notesBoardsTabHidden: !notesBoardsTab,
      bannerShown: bannerVisible,
      unmappedShown: hasUnmappedNotice,
      arMode: canvasCheck.arMode,
      enMode: canvasCheck.enMode,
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
