// KEY-914 live verification in both English and Arabic:
// - Verifies every linked-doc entry point is gone in a note (?mode=quicknote):
//   selection bar, block bar, canvas More menu, "/" menu, [[ / @ / [[selected]], Mod-Shift-l on block selection.
// - Verifies [[, @, [[selected]] stay as typed text; Mod-Shift-l on text selection still sets LTR;
//   /, # tags, and BagLib's own sources keep working.
// - Uses EVERY remaining button on the selection/block bar, waits for Saved, switches to another note,
//   reopens the first note, and asserts survival.
// - Verifies an older note with an existing broken link still opens safely.
// - Verifies the full research editor (without ?mode=quicknote) keeps its commands untouched.
const { app } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const lang = process.argv.includes('ar') ? 'ar' : 'en';
const profile = path.join(root, '.baglib-data', `key914-live-${lang}-${process.pid}`);
fs.mkdirSync(profile, { recursive: true });
require('../lib/live-cleanup.cjs')(profile);
app.setPath('userData', profile);
app.setAppPath(root);
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
Object.assign(process.env, { BAGLIB_RENDERER: 'export', BAGLIB_REGISTER_PROTOCOL: '0', BAGLIB_DATA_DIR: profile });

const pause = ms => new Promise(r => setTimeout(r, ms));
const finish = code => {
  spawnSync('taskkill', ['/PID', String(process.pid), '/T', '/F'], { windowsHide: true });
  app.exit(code);
};
setTimeout(() => { console.log('VERIFY TIMEOUT', lang); finish(2); }, 300_000).unref();

app.on('browser-window-created', (_e, win) => {
  if (app._key914Started) return;
  app._key914Started = true;
  win.webContents.setAudioMuted(true);
  win.webContents.once('did-finish-load', () => {
    run(win).then(() => {
      console.log(`ALL PASSED ${lang}`);
      finish(0);
    }).catch(err => {
      console.error(`VERIFY FAILED ${lang}:`, err);
      finish(1);
    });
  });
});

async function run(win) {
  const errors = [];
  win.webContents.on('console-message', (_e, level, msg) => {
    if (level >= 3 && !/ERR_BLOCKED_BY/i.test(msg)) errors.push(msg.slice(0, 300));
  });

  const js = code => win.webContents.executeJavaScript(code, true).catch(err => { throw new Error(`${err.message}: ${code.slice(0, 220)}`); });
  const until = async (code, label, ms = 30_000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const v = await js(code).catch(() => false);
      if (v) return v;
      await pause(100);
    }
    throw new Error('Timeout: ' + label);
  };
  const inFrame = code => js(`(async () => {
    const f = document.querySelector('[data-quicknote-frame]');
    if (!f || !f.contentWindow || !f.contentDocument) throw new Error('no frame');
    const w = f.contentWindow, d = f.contentDocument;
    const wait = ms => new Promise(r => setTimeout(r, ms));
    ${code}
  })()`);

  const clickPt = async (x, y) => {
    win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(x), y: Math.round(y) });
    await pause(30);
    win.webContents.sendInputEvent({ type: 'mouseDown', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 });
    win.webContents.sendInputEvent({ type: 'mouseUp', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 });
    await pause(110);
  };
  const key = async (keyCode, modifiers = []) => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
    await pause(60);
  };
  const typeText = async text => {
    for (const ch of text) {
      win.webContents.sendInputEvent({ type: 'char', keyCode: ch });
      await pause(18);
    }
    await pause(90);
  };

  const frameReady = () => until(`(() => {
    const f = document.querySelector('[data-quicknote-frame]');
    return f && getComputedStyle(f).visibility === 'visible' && !!f.contentDocument?.querySelector('.inline-editor');
  })()`, 'frame ready', 20_000);

  const focusEditor = async () => {
    win.webContents.focus();
    const p = await js(`(() => {
      const f = document.querySelector('[data-quicknote-frame]');
      const fr = f.getBoundingClientRect();
      const line = f.contentDocument.querySelector('affine-note .inline-editor');
      const lr = line ? line.getBoundingClientRect() : { left: 60, top: 30, width: 200, height: 24 };
      return { x: fr.left + Math.min(lr.left + 80, fr.width - 40), y: fr.top + Math.min(lr.top + lr.height / 2, fr.height - 20) };
    })()`);
    await clickPt(p.x, p.y);
    await key('End');
    await pause(90);
  };

  const openNote = async (id, title) => {
    await until(`!!document.querySelector('[data-study-note="${id}"]')`, 'note row ' + id, 10_000);
    await js(`document.querySelector('[data-study-note="${id}"]').click()`);
    await until(`document.querySelector('[data-note-editor-title]')?.value === ${JSON.stringify(title)}`, 'open ' + id, 15_000);
    await frameReady();
    await pause(450);
  };

  const waitSaved = async () => {
    await pause(1100);
    await until(`(() => {
      const s = document.querySelector('[data-note-save-state]')?.dataset.noteSaveState;
      return s === 'saved' || !s;
    })()`, 'saved', 10_000);
    await pause(300);
  };

  const readState = () => inFrame(`
    const editor = w.__baglibResearchEditor.editor;
    const snap = await w.__baglibResearchEditor.snapshot();
    const note = snap?.blocks?.children?.find(c => c.flavour === 'affine:note');
    return {
      mode: editor.mode,
      docCount: editor.doc.workspace.meta.docMetas.length,
      bodyText: d.querySelector('affine-note')?.innerText?.trim() || '',
      blocks: (note?.children || []).map(b => ({
        flavour: b.flavour,
        type: b.props?.type,
        textAlign: b.props?.textAlign,
        textDirection: b.props?.textDirection,
        latex: b.props?.latex,
        views: b.props?.views?.map(v => v.mode),
        delta: b.props?.text?.delta,
      })),
    };
  `);

  const sampleLine = lang === 'ar' ? 'الصبر ضياء للعبد' : 'Hello world sample text';
  const otherLine = lang === 'ar' ? 'ملاحظة أخرى للتبديل' : 'Other note content';

  win.setContentSize(1280, 900);
  await until('!!window.electronAPI?.studyNotes && !!document.querySelector("[data-app-shell]")', 'app shell');
  await js(`window.electronAPI.settings.set('onboarding.v1', { seen: true })`);
  await js(`localStorage.setItem('baglib-lang', ${JSON.stringify(lang)})`);
  await js(`location.reload()`);
  await until(`document.documentElement.lang === ${JSON.stringify(lang)} && !!document.querySelector('[data-app-shell]')`, 'lang reload');
  await pause(700);

  await js(`window.electronAPI.studyNotes.save({ id: 'v-other', title: 'Other', content: ${JSON.stringify(otherLine)}, aliases: [], tags: ['study'] })`);
  await js(`window.electronAPI.studyNotes.save({ id: 'v-main', title: 'Main', content: ${JSON.stringify(sampleLine)}, aliases: [], tags: [] })`);
  await js(`document.querySelector('[data-nav-item="notes"]').click()`);
  await until(`!!document.querySelector('[data-study-note="v-main"]')`, 'notes list');
  await openNote('v-main', 'Main');

  // 1. Verify "/" menu has NO New Doc / Linked Doc, and KEEPS all BagLib sources!
  await focusEditor();
  await typeText(' /');
  await pause(350);
  const slashCheck = await inFrame(`
    const menu = d.querySelector('baglib-slash-menu');
    const items = menu ? menu.items.map(it => ({ name: it.name, group: it.group || '' })) : [];
    return { count: items.length, items };
  `);
  await key('Escape');
  await key('Backspace');
  await key('Backspace');

  const forbiddenSlash = slashCheck.items.filter(it => /^3_Page/i.test(it.group) || /new doc|linked doc/i.test(it.name));
  assert.deepEqual(forbiddenSlash, [], `forbidden slash items still present: ${JSON.stringify(forbiddenSlash)}`);

  const expectedSources = lang === 'ar'
    ? ['آية قرآنية', 'حديث نبوي', 'أبيات شعرية', 'اقتباس كتاب', 'المعجم', 'الأعلام والرواة', 'ويكيبيديا', 'ملاحظة سريعة', 'تسجيل صوتي', 'Image']
    : ['Quran ayah', 'Hadith', 'Poetry passage', 'Book quote', 'Dictionary', 'People', 'Wikipedia', 'Quick note', 'Voice recording', 'Image'];
  for (const name of expectedSources) {
    assert.ok(slashCheck.items.some(it => it.name === name), `missing expected slash item "${name}" in ${lang}`);
  }
  console.log(`[${lang}] 1. Slash menu OK (${slashCheck.count} items, 0 linked-doc items, all BagLib sources present)`);

  // 2. Verify [[, @, and [[selected]] stay as plain typed text (NO linked-doc widget or popover)!
  await focusEditor();
  const hasLinkedWidget = await inFrame(`return !!d.querySelector('affine-linked-doc-widget')`);
  assert.equal(hasLinkedWidget, false, 'affine-linked-doc-widget must NOT be mounted in quickNoteMode');

  await typeText(' @ [[test');
  await pause(350);
  const afterTriggers = await inFrame(`
    return {
      popover: !!d.querySelector('affine-linked-doc-popover'),
      text: d.querySelector('affine-note .inline-editor')?.innerText || '',
      docCount: w.__baglibResearchEditor.editor.doc.workspace.meta.docMetas.length,
    };
  `);
  assert.equal(afterTriggers.popover, false, 'linked-doc popover must not open on @ or [[');
  assert.ok(afterTriggers.text.includes('@') && afterTriggers.text.includes('[[test'), `expected @ and [[test in "${afterTriggers.text}"`);
  assert.equal(afterTriggers.docCount, 1, 'no second doc created');

  // Test [[selected]] bracket wrapping does NOT convert to LinkedPage
  await js(`window.electronAPI.studyNotes.save({ id: 'v-bracket', title: 'Bracket', content: 'Alpha beta', aliases: [], tags: [] })`);
  await openNote('v-bracket', 'Bracket');
  await focusEditor();
  await key('Home');
  for (let i = 0; i < 5; i++) await key('Right', ['shift']);
  await key('[');
  await pause(120);
  await key('[');
  await pause(250);
  const bracketRes = await readState();
  assert.equal(bracketRes.docCount, 1, '[[selected]] must not create a second doc');
  assert.ok(bracketRes.bodyText.includes('[[Alpha]]'), `expected [[Alpha]] as plain text, got "${bracketRes.bodyText}"`);
  await openNote('v-other', 'Other');
  await js(`window.electronAPI.studyNotes.remove('v-bracket')`);
  console.log(`[${lang}] 2. @, [[, and [[selected]] stay plain text OK`);

  // 3. Verify # tag trigger still works
  await js(`window.electronAPI.studyNotes.save({ id: 'v-hash', title: 'Hash', content: 'Tag test ', aliases: [], tags: [] })`);
  await openNote('v-hash', 'Hash');
  await focusEditor();
  await typeText('#stu');
  await pause(350);
  const hashText = await inFrame(`return d.querySelector('affine-note .inline-editor')?.innerText || ''`);
  assert.ok(hashText.includes('#stu'), `expected #stu in "${hashText}"`);
  await openNote('v-other', 'Other');
  await js(`window.electronAPI.studyNotes.remove('v-hash')`);
  console.log(`[${lang}] 3. # tag input OK`);

  // 4. Verify Mod-Shift-l on block selection does NOTHING, while Mod-Shift-l on text selection sets LTR!
  await js(`window.electronAPI.studyNotes.save({ id: 'v-key', title: 'KeyTest', content: ${JSON.stringify(sampleLine)}, aliases: [], tags: [] })`);
  await openNote('v-key', 'KeyTest');
  await focusEditor();
  await inFrame(`
    const editor = w.__baglibResearchEditor.editor;
    const host = editor.querySelector('editor-host');
    const p = editor.doc.root.children.find(c => c.flavour === 'affine:note').children[0];
    host.std.selection.fromJSON([{ type: 'block', blockId: p.id }]);
  `);
  await pause(250);
  // Check block toolbar has NO convert-to-linked-doc!
  const blockBarIds = await inFrame(`
    const tb = d.querySelector('affine-toolbar-widget')?.shadowRoot?.querySelector('editor-toolbar');
    return tb ? [...tb.querySelectorAll('[data-testid]')].map(e => e.getAttribute('data-testid')) : [];
  `);
  assert.ok(!blockBarIds.includes('convert-to-linked-doc'), `block bar still has convert-to-linked-doc: ${JSON.stringify(blockBarIds)}`);

  // Press Ctrl+Shift+L while block is selected
  await key('L', ['control', 'shift']);
  await pause(350);
  const afterBlockShortcut = await readState();
  assert.equal(afterBlockShortcut.docCount, 1, 'Mod-Shift-l on block selection must not create a second doc');
  assert.equal(afterBlockShortcut.blocks[0]?.flavour, 'affine:paragraph', 'block must remain paragraph');

  // Now focus text selection and press Ctrl+Shift+L -> must set textDirection = 'ltr'!
  await focusEditor();
  await key('L', ['control', 'shift']);
  await pause(250);
  const afterTextShortcut = await readState();
  assert.equal(afterTextShortcut.docCount, 1, 'Mod-Shift-l on text selection must not create a second doc');
  assert.equal(afterTextShortcut.blocks[0]?.textDirection, 'ltr', 'Mod-Shift-l on text selection must still set LTR');
  await openNote('v-other', 'Other');
  await js(`window.electronAPI.studyNotes.remove('v-key')`);
  console.log(`[${lang}] 4. Block bar & Mod-Shift-l (blocked on block, LTR on text) OK`);

  // 5. Verify Canvas (edgeless) More menu in a note has NO Turn into linked doc / Create linked doc
  await js(`window.electronAPI.studyNotes.save({ id: 'v-canvas', title: 'CanvasNote', content: ${JSON.stringify(sampleLine)}, aliases: [], tags: [] })`);
  await openNote('v-canvas', 'CanvasNote');
  const canvasMore = await inFrame(`
    const re = w.__baglibResearchEditor;
    await re.setMode('edgeless');
    await wait(500);
    const reg = d.querySelector('affine-toolbar-widget')?.toolbarRegistry;
    const customSurface = reg?.modules?.get('custom:affine:surface:*')?.config?.actions || [];
    await re.setMode('page');
    await wait(300);
    return { customSurface };
  `);
  const convOverride = canvasMore.customSurface.find(a => a.id === 'd.conversions');
  assert.ok(convOverride && convOverride.actions?.some(a => a.id === 'a.turn-into-linked-doc' && a.when === false), 'turn-into-linked-doc must be disabled in quickNote canvas');
  assert.ok(convOverride && convOverride.actions?.some(a => a.id === 'b.create-linked-doc' && a.when === false), 'create-linked-doc must be disabled in quickNote canvas');
  await openNote('v-other', 'Other');
  await js(`window.electronAPI.studyNotes.remove('v-canvas')`);
  console.log(`[${lang}] 5. Note canvas More menu linked-doc overrides OK`);

  // 6. Select words -> inspect selection bar -> use EVERY remaining button -> Save -> switch note -> reopen -> compare!
  const barChecks = [];
  let barIdx = 0;
  // `quick` leaves the fourteen buttons out (about four minutes); the full run is the check before a commit.
  const quick = process.argv.includes('quick');
  const testRemainingBarButton = async (label, useBtn, verifyAfter, selectFn) => {
    if (quick) return;
    barIdx++;
    const id = `vb-${barIdx}`;
    const title = `VB${barIdx}`;
    await js(`window.electronAPI.studyNotes.save({ id: ${JSON.stringify(id)}, title: ${JSON.stringify(title)}, content: ${JSON.stringify(sampleLine)}, aliases: [], tags: [] })`);
    await openNote(id, title);
    await focusEditor();
    if (selectFn) {
      await selectFn();
    } else {
      await key('Home');
      const dirKey = lang === 'ar' ? 'Left' : 'Right';
      for (let i = 0; i < 5; i++) await key(dirKey, ['shift']);
    }
    await pause(400);

    // On first check, assert the bar has NO convert-to-linked-doc!
    if (barIdx === 1) {
      const barIds = await inFrame(`
        const tb = d.querySelector('affine-toolbar-widget')?.shadowRoot?.querySelector('editor-toolbar');
        return tb ? [...tb.querySelectorAll('[data-testid]')].map(e => e.getAttribute('data-testid')) : [];
      `);
      assert.ok(!barIds.includes('convert-to-linked-doc'), `selection bar still has convert-to-linked-doc: ${JSON.stringify(barIds)}`);
    }

    await useBtn();
    await pause(350);
    await key('Escape');
    await waitSaved();
    await openNote('v-other', 'Other');
    await openNote(id, title);
    const after = await readState();
    verifyAfter(after);
    barChecks.push({ label, ok: true });
    await openNote('v-other', 'Other');
    await js(`window.electronAPI.studyNotes.remove(${JSON.stringify(id)})`);
  };

  for (const [label, testid, attr] of [
    ['Bold', 'bold', 'bold'],
    ['Italic', 'italic', 'italic'],
    ['Underline', 'underline', 'underline'],
    ['Strikethrough', 'strike', 'strike'],
    ['Code', 'code', 'code'],
  ]) {
    await testRemainingBarButton(
      label,
      () => inFrame(`d.querySelector('affine-toolbar-widget')?.shadowRoot?.querySelector('[data-testid="${testid}"]')?.click()`),
      after => assert.ok(after.blocks[0]?.delta?.some(op => op.attributes?.[attr]), `${label} did not survive reopen: ${JSON.stringify(after.blocks)}`)
    );
  }

  await testRemainingBarButton(
    'Inline Equation',
    () => inFrame(`d.querySelector('affine-toolbar-widget')?.shadowRoot?.querySelector('[data-testid="inline-latex"]')?.click()`),
    after => assert.ok(after.blocks[0]?.delta?.some(op => typeof op.attributes?.latex === 'string' && op.attributes.latex.length > 0), `Inline Equation did not survive reopen: ${JSON.stringify(after.blocks)}`)
  );

  await testRemainingBarButton(
    'Link',
    async () => {
      await inFrame(`d.querySelector('affine-toolbar-widget')?.shadowRoot?.querySelector('[data-testid="link"]')?.click()`);
      await pause(300);
      await typeText('https://example.com');
      await key('Enter');
    },
    after => assert.ok(after.blocks[0]?.delta?.some(op => op.attributes?.link === 'https://example.com'), `Link did not survive reopen: ${JSON.stringify(after.blocks)}`)
  );

  await testRemainingBarButton(
    'Highlight color',
    () => inFrame(`
      const hl = d.querySelector('affine-toolbar-widget')?.shadowRoot?.querySelector('affine-highlight-dropdown-menu');
      hl?.updateHighlight?.({ background: 'var(--affine-text-highlight-yellow)' });
    `),
    after => assert.ok(after.blocks[0]?.delta?.some(op => Boolean(op.attributes?.background)), `Highlight color did not survive reopen: ${JSON.stringify(after.blocks)}`)
  );

  await testRemainingBarButton(
    'Text color',
    () => inFrame(`
      const hl = d.querySelector('affine-toolbar-widget')?.shadowRoot?.querySelector('affine-highlight-dropdown-menu');
      hl?.updateHighlight?.({ color: 'var(--affine-text-highlight-foreground-red)' });
    `),
    after => assert.ok(after.blocks[0]?.delta?.some(op => Boolean(op.attributes?.color)), `Text color did not survive reopen: ${JSON.stringify(after.blocks)}`)
  );

  await testRemainingBarButton(
    'Turn into Heading 2',
    () => inFrame(`
      const tb = d.querySelector('affine-toolbar-widget')?.shadowRoot?.querySelector('editor-toolbar');
      [...tb.querySelectorAll('editor-menu-action')].find(a => a.getAttribute('aria-label') === 'Heading 2')?.click();
    `),
    after => assert.equal(after.blocks[0]?.type, 'h2', `Turn into Heading 2 did not survive reopen: ${JSON.stringify(after.blocks)}`)
  );

  await testRemainingBarButton(
    'Align center',
    () => inFrame(`
      const tb = d.querySelector('affine-toolbar-widget')?.shadowRoot?.querySelector('editor-toolbar');
      [...tb.querySelectorAll('editor-menu-action')].find(a => a.getAttribute('aria-label') === 'Align center')?.click();
    `),
    after => assert.equal(after.blocks[0]?.textAlign, 'center', `Align center did not survive reopen: ${JSON.stringify(after.blocks)}`)
  );

  await testRemainingBarButton(
    'Create Table (block bar)',
    () => inFrame(`d.querySelector('affine-toolbar-widget')?.shadowRoot?.querySelector('[data-testid="convert-to-database"]')?.click()`),
    after => assert.equal(after.blocks[0]?.flavour, 'affine:database', `Create Table did not survive reopen: ${JSON.stringify(after.blocks)}`),
    () => inFrame(`
      const editor = w.__baglibResearchEditor.editor;
      const p = editor.doc.root.children.find(c => c.flavour === 'affine:note').children[0];
      editor.querySelector('editor-host').std.selection.fromJSON([{ type: 'block', blockId: p.id }]);
    `)
  );

  await testRemainingBarButton(
    'Duplicate (More)',
    () => inFrame(`d.querySelector('affine-toolbar-widget')?.shadowRoot?.querySelector('[data-testid="duplicate"]')?.click()`),
    after => assert.equal(after.blocks.length, 2, `Duplicate did not survive reopen: ${JSON.stringify(after.blocks)}`)
  );

  await testRemainingBarButton(
    'Delete (More)',
    () => inFrame(`d.querySelector('affine-toolbar-widget')?.shadowRoot?.querySelector('[data-testid="delete"]')?.click()`),
    after => assert.ok(after.bodyText.length < sampleLine.length && after.bodyText.length > 0, `Delete did not survive reopen: "${after.bodyText}"`)
  );

  console.log(quick ? `[${lang}] 6. left out (quick)` : `[${lang}] 6. Every remaining bar button verified across Save -> switch -> reopen (${barChecks.length}/${barChecks.length})`);

  // 7. Verify an existing note with a broken linked-doc block still opens cleanly without crashing (Req 4)
  await js(`window.electronAPI.studyNotes.save({ id: 'v-legacy', title: 'Legacy', content: 'Legacy text', aliases: [], tags: [] })`);
  await openNote('v-legacy', 'Legacy');
  await inFrame(`
    const editor = w.__baglibResearchEditor.editor;
    const note = editor.doc.root.children.find(c => c.flavour === 'affine:note');
    editor.doc.addBlock('affine:embed-linked-doc', { pageId: 'missing-doc-id', style: 'horizontal' }, note);
  `);
  await waitSaved();
  await openNote('v-other', 'Other');
  await openNote('v-legacy', 'Legacy');
  const legacyOk = await readState();
  assert.ok(legacyOk.bodyText.includes('Legacy text'), 'legacy note with broken link must still open cleanly');
  assert.ok(legacyOk.blocks.some(b => b.flavour === 'affine:embed-linked-doc'), 'existing broken link left as-is (no migration)');
  await openNote('v-other', 'Other');
  await js(`window.electronAPI.studyNotes.remove('v-legacy')`);
  console.log(`[${lang}] 7. Legacy broken link note opens cleanly OK`);

  // 7b. The details of a table row must not offer "Click to create a linked doc" (it replaced the row's name)
  await js(`window.electronAPI.studyNotes.save({ id: 'v-row', title: 'RowNote', content: ${JSON.stringify(sampleLine)}, aliases: [], tags: [] })`);
  await openNote('v-row', 'RowNote');
  await focusEditor();
  await inFrame(`
    const editor = w.__baglibResearchEditor.editor;
    const p = editor.doc.root.children.find(c => c.flavour === 'affine:note').children[0];
    editor.querySelector('editor-host').std.selection.fromJSON([{ type: 'block', blockId: p.id }]);
  `);
  await pause(400);
  await inFrame(`d.querySelector('affine-toolbar-widget')?.shadowRoot?.querySelector('[data-testid="convert-to-database"]')?.click()`);
  await pause(900);
  const row = await inFrame(`
    const op = d.querySelector('.row-ops .row-op');
    op?.click();
    await wait(900);
    const offer = d.querySelector('database-datasource-note-renderer');
    return { opened: !!op, offer: !!offer, shown: offer ? offer.getClientRects().length > 0 : false, details: !!offer?.parentElement?.innerText?.trim() };
  `);
  if (process.env.KEY914_SHOT) fs.writeFileSync(process.env.KEY914_SHOT, (await win.webContents.capturePage()).toPNG());
  assert.ok(row.opened && row.offer, `details of the row did not open: ${JSON.stringify(row)}`);
  assert.equal(row.shown, false, 'the details of a row still offer a linked doc');
  await key('Escape');
  await openNote('v-other', 'Other');
  await js(`window.electronAPI.studyNotes.remove('v-row')`);
  console.log(`[${lang}] 7b. Details of a table row offer no linked doc OK`, JSON.stringify(row));

  // 8. Verify full research editor (WITHOUT ?mode=quicknote) keeps its commands intact (Req 3)!
  const fullEditorCheck = await js(`(async () => {
    const iframe = document.createElement('iframe');
    iframe.src = '/research-editor/index.html?lang=${lang}';
    iframe.style.cssText = 'position:fixed;left:0;top:0;width:800px;height:600px;opacity:0.01;pointer-events:none;';
    document.body.appendChild(iframe);
    const wait = ms => new Promise(r => setTimeout(r, ms));
    try {
      for (let i = 0; i < 150; i++) {
        if (iframe.contentDocument?.documentElement?.dataset?.researchEditorReady === 'true') break;
        await wait(100);
      }
      await wait(400);
      const d = iframe.contentDocument;
      const hasLinkedWidget = !!d.querySelector('affine-linked-doc-widget');
      const reg = d.querySelector('affine-toolbar-widget')?.toolbarRegistry;
      const hasCustomNoteOverride = !!reg?.modules?.has('custom:affine:note');
      const hasCustomSurfaceOverride = !!reg?.modules?.has('custom:affine:surface:*');
      return { ready: d.documentElement.dataset.researchEditorReady, hasLinkedWidget, hasCustomNoteOverride, hasCustomSurfaceOverride };
    } finally {
      iframe.remove();
    }
  })()`);
  assert.equal(fullEditorCheck.ready, 'true', 'full research editor must load');
  assert.equal(fullEditorCheck.hasLinkedWidget, true, 'full research editor must KEEP affine-linked-doc-widget');
  assert.equal(fullEditorCheck.hasCustomNoteOverride, false, 'full research editor must NOT have quickNote toolbar override');
  assert.equal(fullEditorCheck.hasCustomSurfaceOverride, false, 'full research editor must NOT have quickNote surface override');
  console.log(`[${lang}] 8. Full research editor (non-quicknote) untouched OK:`, JSON.stringify(fullEditorCheck));

  assert.deepEqual(errors, [], `unexpected console errors: ${JSON.stringify(errors)}`);
}

require('../../dist/main/index.js');
