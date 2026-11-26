// KEY-477 live check of the BlockSuite quick-note scratchpad & side note:
// Word-like editing with zero visible markup marks (*, _, #), Ctrl+B/I, toolbar, slash menu,
// mixed Arabic & Latin text, old markdown note loading, markdown round-trip save, and open speed.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app } = require('electron');

const language = process.env.BAGLIB_QNOTE_MODE || 'en';
const profile = process.env.BAGLIB_QNOTE_PROFILE;
const evidence = process.env.BAGLIB_QNOTE_EVIDENCE;
const probeOnly = process.env.BAGLIB_QNOTE_PROBE === '1';
if (!profile || !evidence) { console.error('Missing BAGLIB_QNOTE_PROFILE or BAGLIB_QNOTE_EVIDENCE'); process.exit(1); }

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));
process.env.BAGLIB_LIVE_OFFSCREEN = '1';
const hardTimeout = setTimeout(() => { console.error(`quick-note hard timeout (${language})`); process.exit(1); }, 170_000);

let started = false;
app.on('browser-window-created', (_event, win) => {
  if (started) return;
  started = true;
  (async () => {
    const result = { language };
    try {
      const errors = [];
      win.webContents.on('console-message', (_e, level, message) => { if (level >= 3 && /uncaught|hydration/iu.test(message)) errors.push(message); });
      const evalPage = js => win.webContents.executeJavaScript(js, true);
      const until = async (expr, ms = 25_000) => {
        const start = Date.now();
        while (Date.now() - start < ms) { try { const v = await evalPage(expr); if (v) return v; } catch {} await new Promise(r => setTimeout(r, 200)); }
        throw new Error(`Timeout waiting for: ${expr}`);
      };
      const pause = ms => new Promise(r => setTimeout(r, ms));
      const type = async text => { for (const ch of text) { win.webContents.sendInputEvent({ type: 'char', keyCode: ch }); await pause(18); } };
      const key = async (keyCode, modifiers = []) => { win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers }); await pause(80); };
      const shot = async name => { win.webContents.invalidate(); await pause(250); fs.writeFileSync(path.join(evidence, `${language}-${name}.png`), (await win.webContents.capturePage()).toPNG()); };
      const pad = '[data-dashboard-module="quick-note-scratchpad"]';

      await until('!!window.electronAPI && !!document.querySelector("footer")');
      win.setContentSize(1280, 900);
      await evalPage(`localStorage.setItem('baglib-lang', ${JSON.stringify(language)}); window.electronAPI?.settings?.set?.('onboarding.v1', { seen: true }).catch(() => {}); true`);
      await evalPage("window.electronAPI.settings.set('dashboard.layout.v1', { version: 1, modules: ['scratchpad','today','calendar','athan','readingGoals','activeReads','studyProgress','studyInsights','khatmah','studyRhythm'].map(id => ({ id, visible: ['scratchpad','today','calendar','athan'].includes(id) })) })");
      await win.loadURL('http://localhost:3000');
      await until('!!window.electronAPI?.personalLists');
      const listName = language === 'ar' ? 'فوائد' : 'benefits';
      await evalPage(`window.electronAPI.personalLists.invoke('create', ${JSON.stringify(listName)})`);

      // Seed an old markdown note to verify formatted loading in the side note.
      const oldTitle = language === 'ar' ? 'ملاحظة قديمة' : 'Legacy Markdown Note';
      const oldContent = language === 'ar'
        ? `## ${oldTitle}\n\nنص **عريض** و*مائل* مع Latin word\n\n- عنصر قديم`
        : `## ${oldTitle}\n\nText with **bold** and *italic* and كلمة عربية\n\n- Legacy item`;
      const oldNote = await evalPage(`window.electronAPI.studyNotes.save(${JSON.stringify({ id: `old-${language}`, title: oldTitle, content: oldContent, aliases: [], tags: [], expectedRevision: 0 })})`);

      await until(`document.documentElement.lang === ${JSON.stringify(language)} && !!document.querySelector('[data-nav-item="dashboard"]')`);
      await pause(1500);
      await evalPage("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true");
      await evalPage(`document.querySelector('[data-nav-item="dashboard"]').click(); true`);
      await until(`!!document.querySelector('${pad} [data-quicknote-editor-slot]')`, 30_000);
      await until(`(() => { const f = document.querySelector('[data-quicknote-frame]'); return !!f && getComputedStyle(f).visibility === 'visible' && f.contentDocument?.documentElement?.dataset?.researchEditorReady === 'true' && !!f.contentDocument.querySelector('.inline-editor'); })()`, 30_000);
      await evalPage(`document.querySelector('${pad}').scrollIntoView({ block: 'center' }); true`);
      await pause(250);

      // Focus BlockSuite inside the iframe using real click coordinates.
      const clickSlot = async () => {
        const pt = await evalPage(`(() => { const r = document.querySelector('[data-quicknote-frame]').getBoundingClientRect(); return { x: Math.round(r.left + 40), y: Math.round(r.top + 28) }; })()`);
        win.webContents.sendInputEvent({ type: 'mouseDown', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
        win.webContents.sendInputEvent({ type: 'mouseUp', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
        await pause(150);
      };
      await clickSlot();

      const heading = language === 'ar' ? 'فوائد من باب بدء الوحي' : 'Notes on the start of revelation';
      await type(heading);
      await key('Enter');

      // Mixed Arabic + Latin, with Ctrl+B and Ctrl+I (Word-like shortcuts, no visible * or _).
      if (language === 'ar') {
        await type('النية ');
        await key('B', ['control']);
        await type('أساس');
        await key('B', ['control']);
        await type(' ');
        await key('I', ['control']);
        await type('Method');
        await key('I', ['control']);
        await type(' ');
      } else {
        await type('Intention is ');
        await key('B', ['control']);
        await type('essential');
        await key('B', ['control']);
        await type(' ');
        await key('I', ['control']);
        await type('النية');
        await key('I', ['control']);
        await type(' ');
      }

      // # opens suggestions from the user's lists/tags.
      await type('#');
      await until(`!!document.querySelector('${pad} [data-note-hash-menu] [data-note-hash-option]')`, 10_000);
      result.hashMenu = await evalPage(`[...document.querySelectorAll('${pad} [data-note-hash-option]')].map(el => el.textContent.trim())`);
      await evalPage(`document.querySelector('${pad} [data-note-hash-option]').click(); true`);
      await pause(250);

      // Add a list item via the slash menu (/bullet).
      await key('Enter');
      await type('/bullet');
      await pause(350);
      await shot('2-slash');
      result.slashMenuOpen = await evalPage(`(() => { const doc = document.querySelector('[data-quicknote-frame]').contentDocument; return !!doc.querySelector('baglib-slash-menu'); })()`);
      await key('Enter');
      await pause(200);
      await type(language === 'ar' ? 'نقطة أولى' : 'First bullet point');
      await pause(250);
      await shot('1-typing');

      // Inspect BlockSuite DOM: no doc-title, no visible *, _, # in rich text, bold/italic/list elements exist.
      result.probe = await evalPage(`(() => {
        const root = document.querySelector('${pad}');
        const box = root.querySelector('[data-note-box]');
        const frame = document.querySelector('[data-quicknote-frame]');
        const doc = frame.contentDocument;
        const paragraphs = [...doc.querySelectorAll('affine-paragraph, affine-list')];
        const visibleText = paragraphs.map(el => el.textContent).join('\\n');
        const titleEl = doc.querySelector('doc-title');
        const titleVisible = !!titleEl && getComputedStyle(titleEl).display !== 'none';
        const boldCount = doc.querySelectorAll('strong, b, [style*="font-weight: 600"], [style*="font-weight: bold"], [style*="font-weight:700"]').length + [...doc.querySelectorAll('v-text, span')].filter(s => Number(getComputedStyle(s).fontWeight) >= 600).length;
        const italicCount = [...doc.querySelectorAll('v-text, span, em, i')].filter(s => getComputedStyle(s).fontStyle === 'italic').length;
        const listCount = doc.querySelectorAll('affine-list').length;
        return {
          frameVisible: getComputedStyle(frame).visibility === 'visible',
          titleVisible,
          visibleText,
          hasAsterisk: visibleText.includes('*'),
          hasUnderscore: visibleText.includes('_'),
          boldCount,
          italicCount,
          listCount,
          toolbarInBox: !!box && !!box.querySelector('[data-note-toolbar]') && !!box.querySelector('[data-scratchpad-source]'),
          titleInput: !!root.querySelector('input[aria-label]:not([data-scratchpad-tags])'),
          tagsInput: !!root.querySelector('[data-scratchpad-tags]'),
          previewButton: [...root.querySelectorAll('button')].some(b => /Preview|معاينة/.test(b.textContent)),
          hintAlways: (() => { const copy = root.cloneNode(true); copy.querySelectorAll('[data-note-hint-popup]').forEach(n => n.remove()); return /first line is the note|السطر الأول عنوان/.test(copy.textContent); })(),
        };
      })()`);

      // Test hint popup.
      await evalPage(`document.querySelector('${pad} [data-note-hint]').click(); true`);
      await pause(150);
      result.hintPopup = await evalPage(`document.querySelector('[data-note-hint-popup]')?.textContent || ''`);
      await shot('1b-hint');

      // Test extended toolbar toggle.
      await evalPage(`document.querySelector('${pad} [data-note-more]').click(); true`);
      await until(`!!document.querySelector('${pad} [data-note-toolbar-choice="extended"]')`);
      await evalPage(`document.querySelector('${pad} [data-note-toolbar-choice="extended"]').click(); true`);
      await until(`document.querySelector('${pad} [data-note-toolbar]').dataset.noteToolbar === 'extended'`);
      result.extendedTools = await evalPage(`document.querySelectorAll('${pad} [data-note-tool]').length`);
      await shot('4-extended');

      // Save note and verify markdown round-trip + title + hashtag filing.
      await evalPage(`document.querySelector('${pad} [data-scratchpad-save]').click(); true`);
      const saved = await until(`window.electronAPI.studyNotes.list().then(list => list.find(n => n.title === ${JSON.stringify(heading)}) || null)`, 15_000);
      result.saved = { id: saved.id, title: saved.title, tags: saved.tags, content: saved.content };
      const lists = (await evalPage("window.electronAPI.personalLists.invoke('all')")).data;
      const list = lists.find(item => item.name === listName);
      const items = (await evalPage(`window.electronAPI.personalLists.invoke('items', ${JSON.stringify(list.id)})`)).data;
      result.listItems = items.map(item => item.itemRef);

      // Navigate away so the scratchpad unmounts, then measure warm-open speed of the side note!
      await evalPage(`document.querySelector('[data-nav-item="sunnah"]').click(); true`);
      await pause(600);
      const t0 = Date.now();
      await evalPage("window.dispatchEvent(new Event('baglib:companion-open')); true");
      await until("(() => { const f = document.querySelector('[data-quicknote-frame]'); return !!document.querySelector('[data-companion-pane] [data-quicknote-editor-slot]') && !!f && getComputedStyle(f).visibility === 'visible'; })()", 15_000);
      result.openMs = Date.now() - t0;

      // Also open the seeded old markdown note inside the companion pane to prove old notes load formatted without # or *.
      await evalPage(`(() => {
        const s = document.querySelector('[data-companion-pane] select[data-companion-note]');
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, ${JSON.stringify(oldNote.id)});
        s.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      await until(`(() => { const f = document.querySelector('[data-quicknote-frame]'); return !!f?.contentDocument?.querySelector('affine-list') && f.contentDocument.body.textContent.includes(${JSON.stringify(oldTitle)}); })()`, 10_000);
      await pause(200);
      result.oldNoteProbe = await evalPage(`(() => {
        const frame = document.querySelector('[data-quicknote-frame]');
        const doc = frame.contentDocument;
        const blocks = [...doc.querySelectorAll('affine-paragraph, affine-list')].map(el => el.textContent);
        const joined = blocks.join('\\n');
        return { blocks, hasHash: joined.includes('#'), hasAsterisk: joined.includes('*'), listCount: doc.querySelectorAll('affine-list').length };
      })()`);
      await shot('5-side-note');

      if (!probeOnly) {
        assert.equal(result.oldNoteProbe.hasHash, false, 'old note heading has no visible #');
        assert.equal(result.oldNoteProbe.hasAsterisk, false, 'old note bold/italic has no visible *');
        assert.ok(result.oldNoteProbe.listCount >= 1, 'old note list rendered');
        assert.equal(result.probe.frameVisible, true, 'BlockSuite quicknote frame is visible');
        assert.equal(result.probe.titleVisible, false, 'doc-title is hidden in quicknote mode');
        assert.equal(result.probe.hasAsterisk, false, 'no * in visible text');
        assert.equal(result.probe.hasUnderscore, false, 'no _ in visible text');
        assert.ok(result.probe.boldCount > 0, 'bold text rendered');
        assert.ok(result.probe.italicCount > 0, 'italic text rendered');
        assert.ok(result.probe.listCount >= 1, 'bullet list rendered');
        assert.equal(result.probe.toolbarInBox, true);
        assert.equal(result.probe.titleInput, false);
        assert.equal(result.probe.tagsInput, false);
        assert.equal(result.probe.previewButton, false);
        assert.equal(result.probe.hintAlways, false);
        assert.ok(result.hintPopup.length > 20, 'hint opens as popup');
        assert.equal(result.slashMenuOpen, true, 'slash menu opened');
        assert.ok(result.hashMenu.some(t => t.includes(listName)), '# menu offers list');
        assert.ok(result.extendedTools >= 12);
        assert.ok(result.saved.tags.includes(listName), 'hashtag saved as tag');
        assert.ok(result.saved.content.includes('**') && result.saved.content.includes('*'), 'saved markdown keeps formatting');
        assert.ok(result.listItems.includes(`note:${saved.id}`), 'note filed in list');
        assert.ok(result.openMs < 1500, `warm openMs ${result.openMs}ms`);
      }

      assert.deepEqual(errors, []);
      result.ok = true;
      fs.writeFileSync(path.join(evidence, `result-${language}.json`), JSON.stringify(result, null, 2));
      clearTimeout(hardTimeout);
      app.exit(0);
    } catch (error) {
      console.error(error);
      try { win.webContents.invalidate(); fs.writeFileSync(path.join(evidence, `${language}-failure.png`), (await win.webContents.capturePage()).toPNG()); } catch {}
      fs.writeFileSync(path.join(evidence, `failure-${language}.txt`), `${String(error?.stack || error)}\n${JSON.stringify(result, null, 2)}`);
      clearTimeout(hardTimeout);
      app.exit(1);
    }
  })();
});

require(path.resolve('dist/main/index.js'));
