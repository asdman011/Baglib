// Live check (KEY-598): exercises "Export a copy first" confirm modals on turning off and
// removing researchEditor, verifies the generated ZIP contents (Arabic + English notes &
// documents, pictures, README counts, deleted items excluded), turns researchEditor off,
// verifies editing channels refuse while read-only channels answer, and exports a document
// from the read-only list in both Arabic (RTL) and English (LTR) on a throwaway profile.
const { app, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const assert = require('node:assert/strict');

const directory = path.resolve(process.env.BAGLIB_LIVE_DIR);
const evidence = process.env.BAGLIB_LIVE_EVIDENCE;
const lang = process.env.BAGLIB_LIVE_LANG || 'en';

assert.equal(path.dirname(directory), fs.realpathSync('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));

// Seed a removable research-editor probe inside the throwaway profile so the Remove
// button renders and exercises the Remove confirm modal with "Export a copy first".
const fakeEditorIndex = path.join(directory, 'features', 'research-editor', 'index.html');
fs.mkdirSync(path.dirname(fakeEditorIndex), { recursive: true });
fs.writeFileSync(fakeEditorIndex, '<!doctype html><title>probe</title>');

const exportDir = path.join(directory, 'live-exports');
fs.mkdirSync(exportDir, { recursive: true });

// Minimal ZIP central-directory reader matching src/main/services/sync/zip-file.ts
function readZipEntriesSync(zipFile) {
  const buf = fs.readFileSync(zipFile);
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd -= 1;
  assert.ok(eocd >= 0, 'ZIP EOCD signature missing');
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

// Intercept save dialogs so the live test exercises the real IPC + UI flow without blocking on OS UI.
let nextSavePath = path.join(exportDir, `writing-copy-${lang}.zip`);
const dialogCalls = [];
dialog.showSaveDialog = async (...args) => {
  const options = args.length > 1 ? args[1] : args[0];
  dialogCalls.push({ defaultPath: options?.defaultPath, target: nextSavePath });
  return { canceled: false, filePath: nextSavePath };
};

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

    await until('!!window.electronAPI?.addons?.list && !!window.electronAPI?.writingExport?.exportZip && !!window.electronAPI?.manuscripts?.create && !!document.querySelector("[data-app-shell]")', 'boot');

    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true })");
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);

    // Seed Arabic + English notes (with picture + custom folder + 1 deleted note)
    // and Arabic + English research documents (with picture + 1 trashed manuscript)
    await evaluate(`(async () => {
      const pngBytes = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAA='), c => c.charCodeAt(0));
      const hashBuf = await crypto.subtle.digest('SHA-256', pngBytes);
      const bin = String.fromCharCode(...new Uint8Array(hashBuf));
      const picId = btoa(bin).replace(/\\+/g, '-').replace(/\\//g, '_');
      await window.electronAPI.researchEditor.blobs.set(picId, { bytes: pngBytes, type: 'image/png' });

      const arNote = await window.electronAPI.studyNotes.save({
        title: 'فائدة علمية عربية',
        content: 'هذه ملاحظة عربية لاختبار التصدير.\\n\\n![صورة توضيحية](baglib-image:' + picId + ')',
        tags: ['فوائد'],
        aliases: [],
      });
      await window.electronAPI.settings.set('notes.folders.v1', {
        folders: [{ id: 'f-ar', name: 'فوائد الأصول', parent: null }],
        notes: { [arNote.id]: ['f-ar'] },
      });

      await window.electronAPI.studyNotes.save({
        title: 'English Research Note',
        content: 'An English note with [[quran:hafs:2:255|Al-Baqarah 255]] reference.',
        tags: ['study'],
        aliases: [],
      });

      const deletedNote = await window.electronAPI.studyNotes.save({
        title: 'Deleted Note Should Not Export',
        content: 'Hidden deleted note body.',
        tags: [],
        aliases: [],
      });
      await window.electronAPI.studyNotes.remove(deletedNote.id);

      const arMs = await window.electronAPI.manuscripts.create('دراسة بلاغية حية', 'book');
      const arDoc = await window.electronAPI.manuscripts.createDocument(arMs.id, 'الفصل الأول: البلاغة');
      const arSnap = JSON.parse(arDoc.snapshot);
      arSnap.blocks.children[1].children = [
        {
          type: 'block',
          id: 'p-live-ar',
          flavour: 'affine:paragraph',
          version: 1,
          props: { type: 'text', text: { '$blocksuite:internal:text$': true, delta: [{ insert: 'بسم الله الرحمن الرحيم — نص البحث العربي.' }] } },
          children: [],
        },
        {
          type: 'block',
          id: 'img-live-ar',
          flavour: 'affine:image',
          version: 1,
          props: { sourceId: picId, caption: 'صورة المخطوط' },
          children: [],
        },
      ];
      await window.electronAPI.manuscripts.save({ id: arDoc.id, snapshot: JSON.stringify(arSnap) });

      const enMs = await window.electronAPI.manuscripts.create('English Study Manuscript', 'research');
      const enDoc = await window.electronAPI.manuscripts.createDocument(enMs.id, 'Chapter One');
      const enSnap = JSON.parse(enDoc.snapshot);
      enSnap.blocks.children[1].children = [
        {
          type: 'block',
          id: 'p-live-en',
          flavour: 'affine:paragraph',
          version: 1,
          props: { type: 'text', text: { '$blocksuite:internal:text$': true, delta: [{ insert: 'English manuscript body text for export verification.' }] } },
          children: [],
        },
      ];
      await window.electronAPI.manuscripts.save({ id: enDoc.id, snapshot: JSON.stringify(enSnap) });

      const trashedMs = await window.electronAPI.manuscripts.create('Trashed Manuscript', 'book');
      await window.electronAPI.manuscripts.createDocument(trashedMs.id, 'Trashed Chapter');
      await window.electronAPI.manuscripts.trash(trashedMs.id);
    })()`);

    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-lang');
    await until("!document.querySelector('[data-splash-brand]')", 'splash-clear');
    await pause(500);

    // Spy on window.alert and window.confirm — neither should ever be called.
    await evaluate(`(() => {
      window.__key598Alerts = 0;
      window.__key598Confirms = 0;
      window.alert = () => { window.__key598Alerts += 1; };
      window.confirm = () => { window.__key598Confirms += 1; return true; };
    })()`);

    const expectedDir = lang === 'ar' ? 'rtl' : 'ltr';
    const actualDir = await evaluate('document.documentElement.dir');
    check('UI direction matches language', actualDir === expectedDir, { actualDir, expectedDir });

    // Open Settings -> Add-ons
    await evaluate("document.querySelector('[data-nav-item=\"settings\"]').click()");
    await until("!!document.querySelector('[data-settings-entry=\"features\"]')", 'settings-directory');
    await evaluate("document.querySelector('[data-settings-entry=\"features\"]').click()");
    await until("!!document.querySelector('[data-addons-settings]') && !!document.querySelector('[data-addon-card=\"researchEditor\"]')", 'addons-settings-open');
    await evaluate("document.querySelector('[data-addon-card=\"researchEditor\"]')?.scrollIntoView({ block: 'center' })");
    await pause(250);

    // 1. Click Turn off switch on researchEditor -> confirmation modal opens with "Export a copy first"
    await evaluate("document.querySelector('[data-addon-toggle=\"researchEditor\"]').click()");
    await until("!!document.querySelector('[data-addon-confirm-modal=\"disable\"][data-addon-confirm-target=\"researchEditor\"]')", 'turnoff-confirm-open');

    const turnOffModalInfo = await evaluate(`({
      message: document.querySelector('[data-addon-confirm-message]')?.textContent?.trim() || '',
      hasExportFirst: !!document.querySelector('[data-writing-export-first]'),
      hasCancel: !!document.querySelector('[data-addon-confirm-cancel]'),
      hasConfirm: !!document.querySelector('[data-addon-confirm-yes]'),
    })`);
    check(
      'turn-off confirm explains notes/docs stay and offers Export a copy first',
      turnOffModalInfo.hasExportFirst &&
        turnOffModalInfo.hasCancel &&
        turnOffModalInfo.hasConfirm &&
        (lang === 'ar'
          ? turnOffModalInfo.message.includes('ملاحظاتك') && turnOffModalInfo.message.includes('مستنداتك')
          : turnOffModalInfo.message.includes('notes') && turnOffModalInfo.message.includes('documents')),
      turnOffModalInfo,
    );
    await shot('turnoff-confirm');

    // 2. Click "Export a copy first" -> creates ZIP, shows saved path, does NOT turn editor off
    const zipTarget = path.join(exportDir, `baglib-copy-${lang}.zip`);
    nextSavePath = zipTarget;
    await evaluate("document.querySelector('[data-writing-export-first]').click()");
    await until("!!document.querySelector('[data-writing-export-done]')", 'writing-export-done');

    const afterExport = await evaluate(`({
      savedPath: document.querySelector('[data-writing-export-done]')?.getAttribute('data-writing-export-path') || '',
      doneText: document.querySelector('[data-writing-export-done]')?.textContent?.trim() || '',
      editorStillOn: document.querySelector('[data-addon-card=\"researchEditor\"]')?.getAttribute('data-addon-enabled'),
      modalStillOpen: !!document.querySelector('[data-addon-confirm-modal=\"disable\"]'),
    })`);
    check(
      'exporting shows saved path and does NOT turn researchEditor off',
      afterExport.savedPath === zipTarget &&
        afterExport.editorStillOn === 'true' &&
        afterExport.modalStillOpen,
      afterExport,
    );
    await shot('turnoff-exported');

    // 3. Open the real ZIP on disk and inspect all entries
    assert.ok(fs.existsSync(zipTarget), 'exported ZIP must exist on disk');
    const entries = readZipEntriesSync(zipTarget);
    const entryNames = entries.map(e => e.name);
    const readme = entries.find(e => e.name === 'README.md')?.content.toString('utf8') || '';
    const hasArNote = entryNames.some(n => n.startsWith('notes/') && n.includes('فائدة علمية عربية'));
    const hasEnNote = entryNames.some(n => n.startsWith('notes/') && n.includes('English Research Note'));
    const hasNoteImg = entryNames.some(n => n.startsWith('notes/images/') && n.endsWith('.png'));
    const hasArDoc = entryNames.some(n => n.startsWith('documents/دراسة بلاغية حية/') && n.includes('الفصل الأول'));
    const hasEnDoc = entryNames.some(n => n.startsWith('documents/English Study Manuscript/') && n.endsWith('/Chapter One.md'));
    const hasDocImg = entryNames.some(n => n.startsWith('documents/images/') && n.endsWith('.png'));
    const noDeleted = entryNames.every(n => !n.includes('Deleted Note') && !n.includes('Trashed'));
    check(
      'ZIP holds Arabic/English notes & docs, pictures, bilingual README counts, and excludes deleted items',
      hasArNote &&
        hasEnNote &&
        hasNoteImg &&
        hasArDoc &&
        hasEnDoc &&
        hasDocImg &&
        noDeleted &&
        readme.includes('نسخة من ملاحظاتك ومستنداتك') &&
        readme.includes('Copy of your BagLib notes and research documents') &&
        readme.includes('2 notes') &&
        readme.includes('2 manuscripts, 2 documents'),
      { entryCount: entryNames.length, entryNames },
    );

    // 4. Close turn-off confirm and verify Remove confirm also offers "Export a copy first"
    await evaluate("document.querySelector('[data-addon-confirm-cancel]').click()");
    await until("!document.querySelector('[data-addon-confirm-modal]')", 'turnoff-closed');
    await until("!!document.querySelector('[data-feature-controls=\"researchEditor\"] [data-feature-remove]')", 'remove-btn-visible');
    await evaluate("document.querySelector('[data-feature-controls=\"researchEditor\"] [data-feature-remove]').click()");
    await until("!!document.querySelector('[data-feature-remove-modal=\"researchEditor\"]')", 'remove-modal-open');
    const removeModalHasExport = await evaluate(`({
      hasExportFirst: !!document.querySelector('[data-feature-remove-modal=\"researchEditor\"] [data-writing-export-first]'),
      message: document.querySelector('[data-feature-remove-message]')?.textContent?.trim() || '',
    })`);
    check(
      'remove confirm for researchEditor also shows data-kept text and Export a copy first',
      removeModalHasExport.hasExportFirst &&
        (lang === 'ar'
          ? removeModalHasExport.message.includes('ملاحظاتك') && removeModalHasExport.message.includes('مستنداتك')
          : removeModalHasExport.message.includes('notes') && removeModalHasExport.message.includes('documents')),
      removeModalHasExport,
    );
    await shot('remove-confirm');
    await evaluate("document.querySelector('[data-feature-remove-cancel]').click()");
    await until("!document.querySelector('[data-feature-remove-modal]')", 'remove-closed');

    // 5. Turn researchEditor OFF via confirm modal
    await evaluate("document.querySelector('[data-addon-toggle=\"researchEditor\"]').click()");
    await until("!!document.querySelector('[data-addon-confirm-modal=\"disable\"]')", 'turnoff-reopen');
    await evaluate("document.querySelector('[data-addon-confirm-yes]').click()");
    await until("document.querySelector('[data-addon-card=\"researchEditor\"]')?.getAttribute('data-addon-enabled') === 'false'", 'editor-turned-off');

    // 6. Verify editing channels refuse with addon-disabled while read-only channels work
    const offChannelCheck = await evaluate(`(async () => {
      const list = await window.electronAPI.manuscripts.list(false);
      let createError = '';
      try {
        await window.electronAPI.manuscripts.create('Should Fail', 'book');
      } catch (err) {
        createError = String(err && err.message || err);
      }
      return { listCount: list.length, createError };
    })()`);
    check(
      'while researchEditor is off, manuscripts:list answers and manuscripts:create refuses with addon-disabled',
      offChannelCheck.listCount === 2 && offChannelCheck.createError.includes('addon-disabled'),
      offChannelCheck,
    );

    // 7. Export a document from the read-only list while researchEditor is OFF
    await until("!!document.querySelector('[data-research-export-docs-btn]')", 'export-docs-btn-visible');
    await evaluate("document.querySelector('[data-research-export-docs-btn]').click()");
    await until("!!document.querySelector('[data-research-readonly-list]') && !!document.querySelector('[data-research-readonly-export]')", 'readonly-list-open');
    await shot('readonly-list');

    // Select the Arabic document and open ResearchExportModal
    await evaluate(`(() => {
      const btn = [...document.querySelectorAll('[data-readonly-document]')].find(el => (el.textContent || '').includes('الفصل الأول'));
      btn?.click();
    })()`);
    await pause(250);

    const docExportTarget = path.join(exportDir, `single-doc-${lang}.md`);
    nextSavePath = docExportTarget;
    await evaluate("document.querySelector('[data-research-readonly-export]').click()");
    await until("!!document.querySelector('#export-modal-title')", 'export-modal-open');

    // Pick Markdown format and click Export
    await evaluate(`(() => {
      const buttons = [...document.querySelectorAll('[role="dialog"] button')];
      const mdBtn = buttons.find(b => (b.textContent || '').includes('.md'));
      mdBtn?.click();
    })()`);
    await pause(150);
    await evaluate(`(() => {
      const buttons = [...document.querySelectorAll('[role="dialog"] button')];
      const goBtn = buttons.find(b => (b.textContent || '').includes('تصدير وحفظ') || (b.textContent || '').includes('Export & Save'));
      goBtn?.click();
    })()`);
    await until(`(() => {
      const dialogEl = document.querySelector('#export-modal-title')?.closest('[role="dialog"]');
      const txt = dialogEl?.textContent || '';
      return txt.includes('.md') && (txt.includes('بنجاح') || txt.toLowerCase().includes('success'));
    })()`, 'single-doc-exported');
    await shot('readonly-exported');

    const exportedDocMd = fs.existsSync(docExportTarget) ? fs.readFileSync(docExportTarget, 'utf8') : '';
    check(
      'document exported from read-only list while researchEditor is off contains Arabic text',
      exportedDocMd.includes('الفصل الأول: البلاغة') && exportedDocMd.includes('نص البحث العربي'),
      { length: exportedDocMd.length },
    );

    // 8. Narrow 360px RTL/LTR check (no horizontal overflow on Add-ons confirm)
    await evaluate(`(() => {
      const closeBtns = [...document.querySelectorAll('[aria-label="Close"], [aria-label="إغلاق"]')];
      closeBtns.forEach(b => b.click());
    })()`);
    await pause(250);
    win.setContentSize(360, 760);
    await pause(350);
    const overflow = await evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth');
    check('no horizontal overflow at 360px', overflow <= 1, { overflow });

    const dialogsUsed = await evaluate('({ alerts: window.__key598Alerts, confirms: window.__key598Confirms })');
    check('zero window.alert / window.confirm calls', dialogsUsed.alerts === 0 && dialogsUsed.confirms === 0, dialogsUsed);
    check('zero renderer console errors', consoleErrors.length === 0, consoleErrors);

    const passed = results.filter(Boolean).length;
    const ok = results.every(Boolean);
    console.log(JSON.stringify({ lang, passed, total: results.length, dialogCallsCount: dialogCalls.length }));
    app.exit(ok ? 0 : 1);
    process.exit(ok ? 0 : 1);
  })().catch(async error => {
    console.error('LIVE-FAIL', lang, error && error.stack ? error.stack : String(error));
    try {
      fs.writeFileSync(path.join(evidence, `failure-${lang}.png`), (await win.webContents.capturePage()).toPNG());
    } catch {}
    app.exit(1);
    process.exit(1);
  });
});

require('../../dist/main/index.js');
