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

      await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")');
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

      // KEY-479: the slash menu inside the small frame is compact (about 3 rows), opens above the caret when it fits,
      // and is never cut off by the frame.
      const slashProbe = () => evalPage(`(() => {
        const frame = document.querySelector('[data-quicknote-frame]');
        const doc = frame.contentDocument, win = frame.contentWindow;
        const menu = doc.querySelector('baglib-slash-menu');
        if (!menu) return null;
        const r = menu.getBoundingClientRect();
        const list = menu.shadowRoot.querySelector('ul').getBoundingClientRect();
        const rows = [...menu.shadowRoot.querySelectorAll('li')];
        const visible = rows.filter(li => { const b = li.getBoundingClientRect(); return b.top >= list.top - 1 && b.bottom <= list.bottom + 1; }).length;
        const sel = win.getSelection(); const caret = sel.rangeCount ? sel.getRangeAt(0).getBoundingClientRect() : null;
        return { compact: menu.hasAttribute('compact'), placement: menu.dataset.placement, top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height,
          frameW: win.innerWidth, frameH: win.innerHeight, rows: rows.length, visible, descriptionsShown: rows.some(li => { const s = li.shadowRoot ? null : li.querySelector('small'); return !!s && getComputedStyle(s).display !== 'none'; }),
          caretTop: caret && caret.top, caretBottom: caret && caret.bottom };
      })()`);
      const checkSlash = (probe, label) => {
        assert.ok(probe, `${label}: slash menu opened`);
        assert.equal(probe.compact, true, `${label}: compact in quick notes`);
        assert.ok(probe.top >= 0 && probe.bottom <= probe.frameH + 0.5 && probe.left >= 0 && probe.right <= probe.frameW + 0.5, `${label}: inside the frame ${JSON.stringify(probe)}`);
        assert.ok(probe.visible >= 1 && probe.visible <= 4, `${label}: about 3 rows visible, got ${probe.visible}`);
        assert.equal(probe.descriptionsShown, false, `${label}: no descriptions`);
        assert.ok(probe.width <= 230, `${label}: small (${probe.width}px)`);
        if (probe.caretTop - 8 >= probe.height) assert.equal(probe.placement, 'top', `${label}: room above, so it opens above the caret`);
        if (probe.placement === 'top') assert.ok(probe.bottom <= probe.caretTop + 0.5, `${label}: above the caret`);
        else assert.ok(probe.top >= probe.caretBottom - 0.5, `${label}: below the caret`);
      };
      await type('/');
      await until(`!!document.querySelector('[data-quicknote-frame]').contentDocument.querySelector('baglib-slash-menu')`, 8_000);
      await pause(250);
      result.slashLine1 = await slashProbe();
      await shot('2a-slash-line1');
      checkSlash(result.slashLine1, 'line 1');
      await key('Escape');
      await key('Backspace');
      await pause(150);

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
      await type('/');
      await until(`!!document.querySelector('[data-quicknote-frame]').contentDocument.querySelector('baglib-slash-menu')`, 8_000);
      await pause(250);
      result.slashLine3 = await slashProbe();
      await shot('2b-slash-line3');
      checkSlash(result.slashLine3, 'line 3');
      // Two lines lower there is room above the caret, so the menu must open above it. Then remove the probe lines.
      await key('Escape');
      await key('Backspace');
      await key('Enter');
      await key('Enter');
      await type('/');
      await until(`!!document.querySelector('[data-quicknote-frame]').contentDocument.querySelector('baglib-slash-menu')`, 8_000);
      await pause(250);
      result.slashLower = await slashProbe();
      await shot('2c-slash-lower');
      checkSlash(result.slashLower, 'lower line');
      assert.equal(result.slashLower.placement, 'top', 'lower line: opens above the caret');
      await key('Escape');
      await key('Backspace');
      await key('Backspace');
      await key('Backspace');
      await pause(200);
      // KEY-481: after a slash item turns the line into another block, typing must go on inside that block right away.
      const caretBlock = () => evalPage(`(() => {
        const doc = document.querySelector('[data-quicknote-frame]').contentDocument;
        const node = doc.getSelection().anchorNode;
        const el = node && (node.nodeType === 1 ? node : node.parentElement);
        const block = el && el.closest('[data-block-id]');
        const model = block && block.model;
        return model ? { flavour: model.flavour, type: (model.props && model.props.type) ?? model.type ?? null, active: doc.activeElement && doc.activeElement.tagName, parent: model.parent ? model.parent.flavour : null } : null;
      })()`);
      const blockWithText = text => evalPage(`(() => {
        const doc = document.querySelector('[data-quicknote-frame]').contentDocument;
        const hits = [...doc.querySelectorAll('affine-paragraph, affine-list, affine-code')].filter(el => el.model && el.model.text && el.model.text.toString() === ${JSON.stringify(text)});
        return hits.map(el => ({ flavour: el.model.flavour, type: (el.model.props && el.model.props.type) ?? el.model.type ?? null, parent: el.model.parent ? el.model.parent.flavour : null }));
      })()`);
      const blockCases = [
        { query: 'bullet', flavour: 'affine:list', type: 'bulleted', text: language === 'ar' ? 'نقطة أولى' : 'First bullet point' },
        { query: 'numbered', flavour: 'affine:list', type: 'numbered', text: language === 'ar' ? 'بند مرقم' : 'Numbered item' },
        { query: 'heading', flavour: 'affine:paragraph', type: 'h1', text: language === 'ar' ? 'عنوان قصير' : 'Short heading' },
        { query: 'quote', flavour: 'affine:paragraph', type: 'quote', text: language === 'ar' ? 'اقتباس جميل' : 'A fine quote' },
      ];
      result.blockCases = [];
      for (const item of blockCases) {
        // Start each case from a plain paragraph line (Enter on an empty list item leaves the list).
        for (let tries = 0; tries < 3; tries++) {
          const at = await caretBlock();
          if (at && at.flavour === 'affine:paragraph' && at.type === 'text') break;
          await key('Enter');
          await pause(150);
        }
        await type('/' + item.query);
        await until(`!!document.querySelector('[data-quicknote-frame]').contentDocument.querySelector('baglib-slash-menu')`, 8_000);
        await pause(300);
        const first = await evalPage(`(() => { const menu = document.querySelector('[data-quicknote-frame]').contentDocument.querySelector('baglib-slash-menu'); const li = menu && menu.shadowRoot.querySelector('li[aria-selected=true]'); return li ? li.textContent.trim() : null; })()`);
        if (item.query === 'bullet') { result.slashMenuOpen = !!first; await shot('2-slash'); }
        await key('Enter');
        await type(item.text); // no pause: the very next keys must land in the new block
        await pause(250);
        const after = await caretBlock();
        const hits = await blockWithText(item.text);
        result.blockCases.push({ query: item.query, first, after, hits });
        assert.equal(hits.length, 1, `/${item.query} (${first}): typed text landed in one block ${JSON.stringify(hits)}`);
        assert.equal(hits[0].flavour, item.flavour, `/${item.query}: text is in a ${item.flavour} block`);
        assert.equal(hits[0].type, item.type, `/${item.query}: block type ${item.type}`);
        await key('Enter');
        await pause(150);
      }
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
      await until(`!!document.querySelector('[data-note-toolbar-choice="extended"]')`);
      await evalPage(`document.querySelector('[data-note-toolbar-choice="extended"]').click(); true`);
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

      // KEY-482: toolbar buttons act on the line the caret is in and keep the caret there (they used to jump it to the
      // end of the first line). Saving cleared the note; write three lines, then use the toolbar from line 3 on.
      await until(`(() => { const doc = document.querySelector('[data-quicknote-frame]').contentDocument; const blocks = [...doc.querySelectorAll('affine-paragraph, affine-list')]; return blocks.length === 1 && !blocks[0].model.text.toString(); })()`, 10_000);
      await evalPage(`document.querySelector('${pad}').scrollIntoView({ block: 'center' }); true`);
      await pause(200);
      await clickSlot();
      const lineOne = language === 'ar' ? 'السطر الأول' : 'Line one';
      await type(lineOne);
      await key('Enter');
      await type(language === 'ar' ? 'السطر الثاني' : 'Line two');
      await key('Enter');
      await pause(200);
      const realClick = async selector => {
        const pt = await evalPage(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; el.scrollIntoView({ block: 'nearest' }); const r = el.getBoundingClientRect(); const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2); const top = document.elementFromPoint(x, y); return { x, y, onTop: !!top && el.contains(top) }; })()`);
        assert.ok(pt, `toolbar control ${selector} exists`);
        assert.ok(pt.onTop, `toolbar control ${selector} is not covered by the note frame`);
        win.webContents.sendInputEvent({ type: 'mouseDown', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
        win.webContents.sendInputEvent({ type: 'mouseUp', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
        await pause(250);
      };
      const textStyle = text => evalPage(`(() => {
        const doc = document.querySelector('[data-quicknote-frame]').contentDocument;
        const el = [...doc.querySelectorAll('affine-paragraph, affine-list')].find(b => b.model && b.model.text && b.model.text.toString().includes(${JSON.stringify(text)}));
        if (!el) return null;
        const op = el.model.text.toDelta().find(d => typeof d.insert === 'string' && d.insert.includes(${JSON.stringify(text)}));
        return { blockText: el.model.text.toString(), attributes: op ? op.attributes || {} : null, ops: el.model.text.toDelta() };
      })()`);
      const firstLine = () => evalPage(`(() => { const doc = document.querySelector('[data-quicknote-frame]').contentDocument; const b = doc.querySelector('affine-paragraph, affine-list'); return b && b.model.text.toString(); })()`);
      // KEY-482: in the AFFINE editor every toolbar button runs an editor command: no markdown syntax is ever typed, and
      // buttons without an editor command (image, video, superscript, note embed) are not shown.
      result.toolbarHidden = await evalPage(`['noteImage', 'noteVideo', 'noteSuperscript', 'noteEmbed'].filter(label => document.querySelector('${pad} [data-note-tool="' + label + '"]'))`);
      assert.deepEqual(result.toolbarHidden, [], 'no syntax-only buttons in the AFFINE toolbar');
      const T = (arText, enText) => language === 'ar' ? arText : enText;
      const tool = label => `${pad} [data-note-tool="${label}"]`;
      const toolbarCases = [
        { click: [tool('studyList')], flavour: 'affine:list', type: 'bulleted', text: T('قائمة من الشريط', 'Toolbar bullet') },
        { click: [tool('noteNumbered')], flavour: 'affine:list', type: 'numbered', text: T('ترقيم من الشريط', 'Toolbar numbered') },
        { click: [tool('noteTodo')], flavour: 'affine:list', type: 'todo', text: T('مهمة من الشريط', 'Toolbar to-do') },
        { click: [tool('studyHeading')], flavour: 'affine:paragraph', type: 'h2', text: T('عنوان من الشريط', 'Toolbar heading') },
        // The format menu opens over the note frame: this case also checks that its items are on top and clickable.
        { click: [`${pad} [data-note-format-menu]`, '[data-note-format="noteFormatTitle"]'], flavour: 'affine:paragraph', type: 'h1', text: T('عنوان كبير', 'Menu title') },
        { click: [tool('studyBold')], style: 'bold', text: T('نص عريض', 'Bold words') },
        { click: [tool('studyItalic')], style: 'italic', text: T('نص مائل', 'Italic words') },
        { click: [tool('noteUnderline')], style: 'underline', text: T('نص مسطر', 'Underlined words') },
        { click: [tool('noteStrike')], style: 'strike', text: T('نص مشطوب', 'Struck words') },
        { click: [tool('studyCode')], style: 'code', text: T('شيفرة سطرية', 'inline code') },
        { click: [tool('noteCallout')], flavour: 'affine:paragraph', type: 'text', parent: 'affine:callout', text: T('تنبيه من الشريط', 'Toolbar callout') },
        // Enter does not leave a callout, so this line is still inside the one above: the divider must go after the callout.
        { before: T('قبل الفاصل', 'Above the divider'), click: [tool('noteDivider')], divider: true, flavour: 'affine:paragraph', type: 'text', text: T('بعد الفاصل', 'Below the divider') },
        // Last two: Enter in a quote or a code block adds a line inside it natively, which synthetic keys do not reproduce.
        { click: [tool('studyQuote')], flavour: 'affine:paragraph', type: 'quote', text: T('اقتباس من الشريط', 'Toolbar quote'), last: 'quote' },
        { click: [tool('noteCodeBlock')], flavour: 'affine:code', type: null, text: T('كتلة شيفرة', 'code block line'), last: 'code' },
      ];
      result.toolbarCases = [];
      const blockOrder = () => evalPage(`(() => { const doc = document.querySelector('[data-quicknote-frame]').contentDocument; return [...doc.querySelectorAll('affine-paragraph, affine-list, affine-code, affine-divider, affine-callout')].map(el => el.tagName === 'AFFINE-DIVIDER' ? 'divider' : el.tagName === 'AFFINE-CALLOUT' ? 'callout' : el.model.text.toString()); })()`);
      for (const item of toolbarCases) {
        if (item.last === 'code') {
          // Leave the quote through the format menu's plain text (an editor command too), then Enter starts a new line.
          await realClick(`${pad} [data-note-format-menu]`);
          await realClick('[data-note-format="noteFormatText"]');
          const quoteLine = await blockWithText(T('اقتباس من الشريط', 'Toolbar quote'));
          assert.equal(quoteLine[0] && quoteLine[0].type, 'text', 'format menu plain text turns the quote back into a plain line');
          await key('Enter');
          await pause(200);
        }
        for (let tries = 0; tries < 3; tries++) {
          const at = await caretBlock();
          if (at && at.flavour === 'affine:paragraph' && at.type === 'text') break;
          await key('Enter');
          await pause(150);
        }
        if (item.before) { await type(item.before); await pause(150); }
        for (const selector of item.click) await realClick(selector);
        await type(item.text);
        await pause(250);
        const hits = await blockWithText(item.text);
        const style = await textStyle(item.text);
        result.toolbarCases.push({ click: item.click.at(-1), hits, style });
        const label = `toolbar ${item.click.at(-1)}`;
        assert.equal(await firstLine(), lineOne, `${label}: the first line is untouched`);
        assert.equal(hits.length, 1, `${label}: typed text is a whole line of its own ${JSON.stringify({ hits, style })}`);
        if (item.flavour) {
          assert.equal(hits[0].flavour, item.flavour, `${label}: ${item.flavour}`);
          assert.equal(hits[0].type, item.type, `${label}: type ${item.type}`);
        } else {
          assert.equal(style && style.attributes && style.attributes[item.style], true, `${label}: typed text is ${item.style} ${JSON.stringify(style)}`);
        }
        if (item.click.length === 1 && !item.divider) {
          await pause(150);
          const pressed = await evalPage(`document.querySelector(${JSON.stringify(item.click[0])}).getAttribute('aria-pressed')`);
          assert.equal(pressed, 'true', `${label}: the button shows as active while the caret is in that text`);
        }
        if (item.parent) assert.equal(hits[0].parent, item.parent, `${label}: inside ${item.parent}`);
        if (item.divider) {
          const order = await blockOrder();
          const i = order.indexOf(item.before);
          assert.deepEqual(order.slice(i, i + 3), [item.before, 'divider', item.text], `${label}: divider between the two lines ${JSON.stringify(order)} ${JSON.stringify(await evalPage("(() => { const n = document.querySelector('[data-quicknote-frame]').contentDocument.querySelector('affine-note'); return n && n.model.children.map(c => c.flavour + ':' + (c.text ? c.text.toString() : '')).slice(-6); })()"))}`);
        }
        if (!item.last) { await key('Enter'); await pause(150); }
      }
      // No markdown syntax anywhere in what the note shows.
      result.visibleLines = await blockOrder();
      const syntax = /\*\*|~~|<u>|<\/u>|<sup>|\]\(|!\[|`|^#{1,6} |^> |^- |^\d+\. |^\[ ?x?\]/mu;
      const offending = result.visibleLines.filter(line => line !== 'divider' && line !== 'callout' && syntax.test(line));
      assert.deepEqual(offending, [], 'no markdown syntax in the visible note');
      await shot('6-toolbar');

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

      // KEY-484: the Notes log's New note opens the AFFINE block editor (the shared quick-note frame), not CodeMirror. A
      // note written there saves, and reopens in AFFINE with its text.
      await evalPage(`document.querySelector('[data-companion-pane] header button')?.click(); true`);
      await until(`!document.querySelector('[data-companion-pane]')`, 10_000);
      const notesLabel = language === 'ar' ? 'سجل الملاحظات' : 'Notes Log';
      await evalPage(`(document.querySelector('[data-nav-item="notes"]') || [...document.querySelectorAll('button')].find(b => b.title === ${JSON.stringify(notesLabel)})).click(); true`);
      await until(`!!document.querySelector('[data-new-note-button]')`, 20_000);
      await evalPage(`document.querySelector('[data-new-note-button]').click(); true`);
      const affineReady = `(() => {
        const pane = document.querySelector('[data-note-editor-pane]');
        const slot = pane && pane.querySelector('[data-note-editor-kind="affine"]');
        const frame = document.querySelector('[data-quicknote-frame]');
        if (!slot || !frame || getComputedStyle(frame).visibility !== 'visible' || !frame.contentDocument.querySelector('.inline-editor')) return false;
        const a = slot.getBoundingClientRect(), b = frame.getBoundingClientRect();
        return Math.abs(a.left - b.left) < 2 && Math.abs(a.top - b.top) < 2 && Math.abs(a.width - b.width) < 2 && Math.abs(a.height - b.height) < 2;
      })()`;
      await until(affineReady, 20_000);
      result.notesLogEditor = await evalPage(`(() => { const pane = document.querySelector('[data-note-editor-pane]'); return { affine: !!pane.querySelector('[data-note-editor-kind="affine"]'), codemirror: !!pane.querySelector('.cm-editor') }; })()`);
      assert.deepEqual(result.notesLogEditor, { affine: true, codemirror: false }, 'Notes log New note mounts the AFFINE editor, not CodeMirror');
      const logTitle = language === 'ar' ? 'ملاحظة السجل' : 'Notes log note';
      const logLines = language === 'ar' ? ['سطر أول في السجل', 'سطر ثان مع Latin'] : ['First line in the log', 'Second line with عربي'];
      await evalPage(`(() => { const input = document.querySelector('[data-note-editor-title]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(logTitle)}); input.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      const slotPoint = await evalPage(`(() => { const r = document.querySelector('[data-note-editor-kind="affine"]').getBoundingClientRect(); return { x: Math.round(r.left + 40), y: Math.round(r.top + 28) }; })()`);
      win.webContents.sendInputEvent({ type: 'mouseDown', x: slotPoint.x, y: slotPoint.y, button: 'left', clickCount: 1 });
      win.webContents.sendInputEvent({ type: 'mouseUp', x: slotPoint.x, y: slotPoint.y, button: 'left', clickCount: 1 });
      await pause(200);
      await type(logLines[0]);
      await key('Enter');
      await type(logLines[1]);
      await pause(800);
      await shot('7-notes-log-new');
      const saveLabel = language === 'ar' ? 'حفظ' : 'Save';
      await evalPage(`[...document.querySelectorAll('[data-note-editor-actions] button')].find(b => b.textContent.trim() === ${JSON.stringify(saveLabel)}).click(); true`);
      const logNote = await until(`window.electronAPI.studyNotes.list().then(list => list.find(n => n.title === ${JSON.stringify(logTitle)}) || null)`, 15_000);
      result.notesLogSaved = { id: logNote.id, content: logNote.content };
      for (const line of logLines) assert.ok(logNote.content.includes(line), `notes log note saved with "${line}" ${JSON.stringify(logNote.content)}`);
      assert.ok(!/\*\*|<u>|\]\(/u.test(logNote.content), 'no stray syntax in the saved note');
      // Reopen: another note first, then this one again from the list.
      await until(`!!document.querySelector('[data-study-note="${oldNote.id}"]')`, 10_000);
      await evalPage(`document.querySelector('[data-study-note="${oldNote.id}"]').click(); true`);
      await until(`(() => { const f = document.querySelector('[data-quicknote-frame]'); return !!f && f.contentDocument.body.textContent.includes(${JSON.stringify(oldTitle)}); })()`, 15_000);
      await evalPage(`document.querySelector('[data-study-note="${logNote.id}"]').click(); true`);
      await until(affineReady, 15_000);
      await until(`(() => { const doc = document.querySelector('[data-quicknote-frame]').contentDocument; const text = [...doc.querySelectorAll('affine-paragraph, affine-list')].map(el => el.model.text.toString()); return ${JSON.stringify(logLines)}.every(line => text.includes(line)); })()`, 15_000);
      result.notesLogReopened = await evalPage(`(() => { const pane = document.querySelector('[data-note-editor-pane]'); const doc = document.querySelector('[data-quicknote-frame]').contentDocument; return { affine: !!pane.querySelector('[data-note-editor-kind="affine"]'), codemirror: !!pane.querySelector('.cm-editor'), lines: [...doc.querySelectorAll('affine-paragraph, affine-list')].map(el => el.model.text.toString()).filter(Boolean) }; })()`);
      assert.equal(result.notesLogReopened.affine && !result.notesLogReopened.codemirror, true, 'reopened note shows in AFFINE');
      await shot('8-notes-log-reopened');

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
