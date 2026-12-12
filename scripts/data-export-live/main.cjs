// Live check (KEY-600): exercises "Export my data" in Settings in both Arabic (RTL) and
// English (LTR) on a throwaway profile under .baglib-data/ (window kept off-screen).
// Imports one real Arabic PDF and one real English PDF from tests/real-files/ (read-only),
// seeds settings (with secret & path values), notes, a research document, and highlights,
// then runs:
//   1. Text-only export to ZIP
//   2. Full export (with book copies; Folder auto-recommended) to Folder
//   3. Full export (with book copies) to multi-part ZIP with a small test-only part cap
// Verifies every output file, BOM, Arabic round-trip, secret stripping, SHA-256 manifest,
// independent ZIP parts, narrow 360px layout, and 0 console errors.
const { app, dialog } = require('electron');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const assert = require('node:assert/strict');

const directory = path.resolve(process.env.BAGLIB_LIVE_DIR);
const evidence = process.env.BAGLIB_LIVE_EVIDENCE;
const lang = process.env.BAGLIB_LIVE_LANG || 'en';
const realFiles = JSON.parse(process.env.BAGLIB_LIVE_FILES || '[]');

assert.equal(path.dirname(directory), fs.realpathSync('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));

const exportDir = path.join(directory, 'live-exports');
fs.mkdirSync(exportDir, { recursive: true });

function sha256Buf(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function readZipEntriesSync(zipFile) {
  const buf = fs.readFileSync(zipFile);
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd -= 1;
  assert.ok(eocd >= 0, `ZIP EOCD missing in ${zipFile}`);
  const count = buf.readUInt16LE(eocd + 10);
  const dirSize = buf.readUInt32LE(eocd + 12);
  const dirOffset = buf.readUInt32LE(eocd + 16);
  const entries = [];
  let pos = dirOffset;
  for (let i = 0; i < count; i += 1) {
    assert.equal(buf.readUInt32LE(pos), 0x02014b50);
    const method = buf.readUInt16LE(pos + 10);
    const compressed = buf.readUInt32LE(pos + 20);
    const uncompressed = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    const name = buf.toString('utf8', pos + 46, pos + 46 + nameLen);
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const slice = buf.subarray(dataStart, dataStart + compressed);
    const content = method === 8 ? zlib.inflateRawSync(slice) : slice;
    assert.equal(content.length, uncompressed);
    entries.push({ name, method, bytes: uncompressed, content });
    pos += 46 + nameLen + extraLen + commentLen;
  }
  assert.equal(pos - dirOffset, dirSize);
  return entries;
}

function walkFolderSync(rootDir, prefix = '') {
  const map = new Map();
  for (const item of fs.readdirSync(rootDir, { withFileTypes: true })) {
    const full = path.join(rootDir, item.name);
    const rel = prefix ? `${prefix}/${item.name}` : item.name;
    if (item.isDirectory()) {
      for (const [k, v] of walkFolderSync(full, rel)) map.set(k, v);
    } else if (item.isFile()) {
      map.set(rel, fs.readFileSync(full));
    }
  }
  return map;
}

let nextSavePath = path.join(exportDir, `text-only-${lang}.zip`);
let nextOpenDir = path.join(exportDir, `folder-parent-${lang}`);
fs.mkdirSync(nextOpenDir, { recursive: true });

dialog.showSaveDialog = async () => ({ canceled: false, filePath: nextSavePath });
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [nextOpenDir] });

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

  const until = async (code, label = code, tries = 240) => {
    for (let i = 0; i < tries; i += 1) {
      try {
        if (await evaluate(code)) return true;
      } catch {}
      await pause(150);
    }
    throw Error('Timeout: ' + label);
  };

  const results = [];
  const check = (name, value, more) => {
    results.push(Boolean(value));
    console.log('CHECK', lang, name, value ? 'ok' : 'FAULT', more === undefined ? '' : JSON.stringify(more));
  };

  const shot = async name => {
    await pause(350);
    const png = (await win.webContents.capturePage()).toPNG();
    fs.writeFileSync(path.join(evidence, `${name}-${lang}.png`), png);
  };

  (async () => {
    win.setContentSize(1300, 900);
    win.show();

    await until(
      '!!window.electronAPI?.dataExport?.run && !!window.electronAPI?.addBook && !!window.electronAPI?.saveAnnotation && !!document.querySelector("[data-app-shell]")',
      'boot',
    );

    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true, libraryFolder: 'D:\\\\Private\\\\Books' })");
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);

    // Seed portable + secret settings, both real AR & EN PDFs, study note, research doc, and highlights
    await evaluate(`(async () => {
      await window.electronAPI.settings.set('baglib-theme', 'light');
      await window.electronAPI.settings.set('srs.rolloverHour', 4);
      await window.electronAPI.settings.set('private.live.token', 'live-secret-token-xyz');
      await window.electronAPI.settings.set('ai_settings', { provider: 'openai', model: 'gpt-4o', apiKey: 'sk-live-do-not-export' });
      await window.electronAPI.settings.set('save.backupFolder.v1', 'C:\\\\Users\\\\Secret\\\\Backups');

      const files = ${JSON.stringify(realFiles)};
      const addedIds = {};
      for (const item of files) {
        const saved = await window.electronAPI.addBook({
          id: item.id,
          title: item.title,
          author: item.author,
          filePath: item.filename,
          format: 'pdf',
        });
        addedIds[item.lang] = saved?.id || item.id;
      }

      const pngBytes = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAA='), c => c.charCodeAt(0));
      const hashBuf = await crypto.subtle.digest('SHA-256', pngBytes);
      const bin = String.fromCharCode(...new Uint8Array(hashBuf));
      const picId = btoa(bin).replace(/\\+/g, '-').replace(/\\//g, '_');
      await window.electronAPI.researchEditor.blobs.set(picId, { bytes: pngBytes, type: 'image/png' });

      await window.electronAPI.studyNotes.save({
        title: 'ملاحظة اختبار التصدير',
        content: 'نص عربي مشكول في ملاحظة دراسية.\\n\\n![صورة](baglib-image:' + picId + ')',
        tags: ['فوائد'],
        aliases: [],
      });

      const ms = await window.electronAPI.manuscripts.create('بحث تجريبي', 'research');
      const doc = await window.electronAPI.manuscripts.createDocument(ms.id, 'الفصل الأول');
      const snap = JSON.parse(doc.snapshot);
      snap.blocks.children[1].children = [{
        type: 'block', id: 'p-live-1', flavour: 'affine:paragraph', version: 1,
        props: { type: 'text', text: { '$blocksuite:internal:text$': true, delta: [{ insert: 'فقرة بحثية للتصدير.' }] } },
        children: [],
      }];
      await window.electronAPI.manuscripts.save({ id: doc.id, snapshot: JSON.stringify(snap) });

      await window.electronAPI.saveAnnotation({
        id: 'hl-live-ar',
        bookId: addedIds.ar,
        type: 'highlight',
        locationCfiOrPage: '3',
        selectedText: 'الدفاع عن أراضي المسلمين من أهم الفروض.',
        noteContent: 'تعليق على التظليل العربي.',
        color: 'amber',
        tags: ['فقه'],
      });
      await window.electronAPI.saveAnnotation({
        id: 'hl-live-en',
        bookId: addedIds.en,
        type: 'highlight',
        locationCfiOrPage: '14',
        selectedText: 'Lyrics persist because pattern and rhythm aid memory.',
        noteContent: 'Key thesis statement.',
        color: 'emerald',
        tags: ['cognition'],
      });
    })()`);

    // Reload so the chosen UI language and seeded data apply cleanly
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-lang');
    await until("!document.querySelector('[data-splash-brand]')", 'splash-clear');
    await pause(500);

    // Open Settings -> Export my data
    await until('!!document.querySelector("[data-nav-item=\\"settings\\"]")', 'settings nav button');
    await evaluate('document.querySelector("[data-nav-item=\\"settings\\"]").click()');
    await until('!!document.querySelector("[data-settings-entry=\\"dataExport\\"]")', 'dataExport entry in settings');
    await evaluate('document.querySelector("[data-settings-entry=\\"dataExport\\"]").click()');
    await until('!!document.querySelector("[data-export-data-panel]") && !document.querySelector("[data-export-refresh-estimate]")?.disabled', 'export panel estimate loaded');

    // 1. Verify default state & RTL/LTR direction
    const defaultState = await evaluate(`(() => {
      const panel = document.querySelector('[data-export-data-panel]');
      const bookFiles = document.querySelector('[data-export-part="bookFiles"]');
      const zipBtn = document.querySelector('[data-export-format="zip"]');
      const privacy = document.querySelector('[data-export-settings-privacy-note]');
      const total = document.querySelector('[data-export-estimated-total]')?.textContent || '';
      return {
        dir: panel?.getAttribute('dir') || document.documentElement.dir,
        bookFilesChecked: Boolean(bookFiles?.checked),
        zipChecked: zipBtn?.getAttribute('aria-checked') === 'true',
        hasPrivacyNote: Boolean(privacy && privacy.textContent.trim().length > 10),
        total,
      };
    })()`);
    check('default-ui-and-direction',
      defaultState.dir === (lang === 'ar' ? 'rtl' : 'ltr') &&
      defaultState.bookFilesChecked === false &&
      defaultState.zipChecked === true &&
      defaultState.hasPrivacyNote === true,
      defaultState,
    );
    await shot('01-default');

    // 2. Export 1: Text-only to ZIP
    delete process.env.BAGLIB_DATA_EXPORT_TEST_PART_CAP;
    nextSavePath = path.join(exportDir, `text-only-${lang}.zip`);
    await evaluate('document.querySelector("[data-export-start-btn]").click()');
    await until('!!document.querySelector("[data-export-saved]")', 'text-only zip saved');

    const textZipEntries = readZipEntriesSync(nextSavePath);
    const textZipMap = new Map(textZipEntries.map(e => [e.name, e.content]));
    const textManifest = JSON.parse(textZipMap.get('manifest.json').toString('utf8'));
    const csvBuf = textZipMap.get('library/books.csv');
    const settingsText = textZipMap.get('settings/settings.json').toString('utf8');
    const textAllShaOk = textManifest.files.every(f => {
      const c = textZipMap.get(f.path);
      return c && c.length === f.bytes && sha256Buf(c) === f.sha256;
    });
    check('export-1-text-only-zip',
      textZipMap.has('README.md') &&
      textZipMap.has('manifest.json') &&
      textAllShaOk &&
      csvBuf[0] === 0xef && csvBuf[1] === 0xbb && csvBuf[2] === 0xbf &&
      csvBuf.toString('utf8').includes('الدفاع عن أراضي المسلمين') &&
      csvBuf.toString('utf8').includes('Why lyrics last') &&
      textZipMap.has('library/books.json') &&
      textZipMap.has('library/books.bib') &&
      textZipMap.has('highlights/highlights.json') &&
      [...textZipMap.keys()].some(k => k.startsWith('highlights/by-book/')) &&
      [...textZipMap.keys()].some(k => k.startsWith('notes/')) &&
      [...textZipMap.keys()].some(k => k.startsWith('documents/')) &&
      ![...textZipMap.keys()].some(k => k.startsWith('files/')) &&
      !settingsText.includes('sk-live-do-not-export') &&
      !settingsText.includes('live-secret-token-xyz') &&
      !settingsText.includes('D:\\\\Private'),
      { entries: textZipEntries.length, warnings: textManifest.warnings.length },
    );

    // 3. Tick Digital book copies -> verify Folder is pre-selected & Recommended
    await evaluate('document.querySelector("[data-export-part=\\"bookFiles\\"]").click()');
    await pause(200);
    const folderRecState = await evaluate(`(() => ({
      bookFilesChecked: Boolean(document.querySelector('[data-export-part="bookFiles"]')?.checked),
      folderChecked: document.querySelector('[data-export-format="folder"]')?.getAttribute('aria-checked') === 'true',
      hasRecommendedBadge: Boolean(document.querySelector('[data-export-folder-recommended]')),
    }))()`);
    check('folder-recommended-when-book-files-ticked',
      folderRecState.bookFilesChecked && folderRecState.folderChecked && folderRecState.hasRecommendedBadge,
      folderRecState,
    );
    await shot('02-books-folder-recommended');

    // 4. Export 2: Everything (with real AR & EN book copies) to Folder
    nextOpenDir = path.join(exportDir, `folder-parent-${lang}`);
    fs.mkdirSync(nextOpenDir, { recursive: true });
    await evaluate('document.querySelector("[data-export-start-btn]").click()');
    await until(`(() => {
      const saved = document.querySelector('[data-export-saved]');
      return saved && saved.textContent.includes(${JSON.stringify(nextOpenDir)});
    })()`, 'folder export saved');

    const createdFolders = fs.readdirSync(nextOpenDir).filter(name =>
      fs.statSync(path.join(nextOpenDir, name)).isDirectory(),
    );
    assert.equal(createdFolders.length, 1, 'Expected 1 dated export folder');
    const exportedFolder = path.join(nextOpenDir, createdFolders[0]);
    const folderMap = walkFolderSync(exportedFolder);
    const folderManifest = JSON.parse(folderMap.get('manifest.json').toString('utf8'));
    const folderShaOk = folderManifest.files.every(f => {
      const c = folderMap.get(f.path);
      return c && c.length === f.bytes && sha256Buf(c) === f.sha256;
    });
    const folderBookFileHashes = [...folderMap.entries()]
      .filter(([k]) => k.startsWith('files/'))
      .map(([, v]) => sha256Buf(v))
      .sort();
    const expectedBookHashes = realFiles.map(f => f.beforeHash).sort();
    check('export-2-everything-to-folder',
      folderShaOk &&
      folderManifest.counts.bookFiles === 2 &&
      JSON.stringify(folderBookFileHashes) === JSON.stringify(expectedBookHashes),
      { folder: createdFolders[0], files: folderMap.size, bookFiles: folderBookFileHashes.length },
    );

    // 5. Export 3: Everything (with real AR & EN book copies) to multi-part ZIP with small test-only part cap
    const testCapBytes = 1_250_000; // > 1.09 MB single PDF, < 1.44 MB combined -> forces split!
    process.env.BAGLIB_DATA_EXPORT_TEST_PART_CAP = String(testCapBytes);
    nextSavePath = path.join(exportDir, `multipart-${lang}.zip`);
    await evaluate('document.querySelector("[data-export-format=\\"zip\\"]").click()');
    await pause(150);
    await evaluate('document.querySelector("[data-export-start-btn]").click()');
    await until(`(() => {
      const saved = document.querySelector('[data-export-saved]');
      return saved && saved.textContent.includes('multipart-${lang}-001.zip');
    })()`, 'multipart zip saved');
    delete process.env.BAGLIB_DATA_EXPORT_TEST_PART_CAP;

    await evaluate('document.querySelector("[data-export-saved]")?.scrollIntoView({ block: "end" })');
    await shot('03-multipart-saved');

    const partFiles = fs
      .readdirSync(exportDir)
      .filter(name => name.startsWith(`multipart-${lang}-`) && name.endsWith('.zip'))
      .sort();
    const allPartContents = new Map();
    let allPartsUnderCap = partFiles.length >= 2;
    for (const partName of partFiles) {
      const fullPart = path.join(exportDir, partName);
      const sz = fs.statSync(fullPart).size;
      if (sz > testCapBytes) allPartsUnderCap = false;
      const entries = readZipEntriesSync(fullPart);
      for (const e of entries) {
        allPartContents.set(e.name, { part: partName, content: e.content });
      }
    }
    const part1Names = readZipEntriesSync(path.join(exportDir, partFiles[0])).map(e => e.name);
    const mpManifest = JSON.parse(allPartContents.get('manifest.json').content.toString('utf8'));
    const mpShaOk = mpManifest.files.every(f => {
      const found = allPartContents.get(f.path);
      return found && found.part === f.part && found.content.length === f.bytes && sha256Buf(found.content) === f.sha256;
    });
    const mpBookHashes = [...allPartContents.entries()]
      .filter(([k]) => k.startsWith('files/'))
      .map(([, v]) => sha256Buf(v.content))
      .sort();
    check('export-3-multipart-zip-under-cap',
      allPartsUnderCap &&
      part1Names.includes('README.md') &&
      part1Names.includes('manifest.json') &&
      part1Names.includes('library/books.csv') &&
      !part1Names.some(n => n.startsWith('files/')) &&
      mpShaOk &&
      JSON.stringify(mpBookHashes) === JSON.stringify(expectedBookHashes),
      { partFiles, totalEntries: allPartContents.size },
    );

    // 6. Narrow 360px layout check
    win.setContentSize(360, 800);
    await pause(300);
    const overflow = await evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth');
    check('narrow-360-no-overflow', overflow <= 1, { overflow });
    await shot('04-narrow-360');

    // 7. Zero console errors
    check('zero-console-errors', consoleErrors.length === 0, { consoleErrors });

    const passed = results.every(Boolean);
    console.log('SUMMARY', lang, { passed, count: results.length, failed: results.filter(x => !x).length });
    process.exit(passed ? 0 : 1);
  })().catch(error => {
    console.error('FATAL', lang, error);
    process.exit(1);
  });
});

app.on('window-all-closed', () => {});
require('../../dist/main/index.js');
