// KEY-467 live check of the quick-note scratchpad: live preview without visible marks, simple and extended toolbars,
// first line as title, hashtags as tags, the "/" menu above everything, and the focus styling.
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
      const type = async text => { for (const ch of text) { win.webContents.sendInputEvent({ type: 'char', keyCode: ch }); await pause(15); } };
      const key = async (keyCode, modifiers = []) => { win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers }); await pause(60); };
      const shot = async name => { win.webContents.invalidate(); await pause(250); fs.writeFileSync(path.join(evidence, `${language}-${name}.png`), (await win.webContents.capturePage()).toPNG()); };
      const pad = '[data-dashboard-module="quick-note-scratchpad"]';

      await until('!!window.electronAPI && !!document.querySelector("footer")');
      win.setContentSize(1280, 900);
      await evalPage(`localStorage.setItem('baglib-lang', ${JSON.stringify(language)}); window.electronAPI?.settings?.set?.('onboarding.v1', { seen: true }).catch(() => {}); true`);
      // The scratchpad is off on the default dashboard; turn it on (first) for this check.
      await evalPage("window.electronAPI.settings.set('dashboard.layout.v1', { version: 1, modules: ['scratchpad','today','calendar','athan','readingGoals','activeReads','studyProgress','studyInsights','khatmah','studyRhythm'].map(id => ({ id, visible: ['scratchpad','today','calendar','athan'].includes(id) })) })");
      await win.loadURL('http://localhost:3000');
      await until('!!window.electronAPI?.personalLists');
      const listName = language === 'ar' ? 'فوائد' : 'benefits';
      await evalPage(`window.electronAPI.personalLists.invoke('create', ${JSON.stringify(listName)})`);
      await until(`document.documentElement.lang === ${JSON.stringify(language)} && !!document.querySelector('[data-nav-item="dashboard"]')`);
      await pause(1500);
      await evalPage("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true");
      await evalPage(`document.querySelector('[data-nav-item="dashboard"]').click(); true`);
      await until(`!!document.querySelector('${pad} .cm-content')`, 30_000);
      await evalPage(`document.querySelector('${pad}').scrollIntoView({ block: 'center' }); document.querySelector('${pad} .cm-content').focus(); true`);
      await pause(300);

      const heading = language === 'ar' ? 'فوائد من باب بدء الوحي' : 'Notes on the start of revelation';
      const body = language === 'ar' ? 'النية **أساس** العمل ' : 'Intention is the **basis** of deeds ';
      await type(heading);
      await key('Enter');
      await type(body);
      // # opens suggestions from the user's lists and tags.
      await type('#');
      await pause(400);
      result.hashMenu = await evalPage("[...document.querySelectorAll('.cm-tooltip-autocomplete li')].map(li => li.textContent)");
      await key('Enter');
      await pause(300);
      await key('End');
      await pause(400);
      await shot('1-typing');
      // KEY-472: marks stay hidden even with the cursor inside the bold word.
      await key('Up'); await key('Down'); await key('End');
      for (let i = 0; i < (language === 'ar' ? 16 : 23); i++) await key('Left');
      result.cursorAt = await evalPage("(() => { const s = getSelection(); return s.anchorNode ? s.anchorNode.textContent.slice(0, 40) + '|' + s.anchorOffset : ''; })()");
      await pause(250);
      result.insideBold = await evalPage("document.querySelectorAll('[data-dashboard-module=\"quick-note-scratchpad\"] .cm-line')[1].textContent");
      await evalPage(`document.querySelector('${pad} [data-note-hint]').click(); true`);
      await pause(200);
      result.hintPopup = await evalPage(`document.querySelector('[data-note-hint-popup]')?.textContent || ''`);
      await shot('1b-hint');
      await evalPage(`document.querySelector('${pad} .cm-content').focus(); true`);
      await key('End');
      result.probe = await evalPage(`(() => {
        const root = document.querySelector('${pad}');
        const content = root.querySelector('.cm-content');
        const lines = [...content.querySelectorAll('.cm-line')].map(l => ({ text: l.textContent, cls: l.className }));
        const editor = root.querySelector('.cm-editor');
        const cs = getComputedStyle(editor);
        const contentStyle = getComputedStyle(content);
        const box = root.querySelector('[data-note-box]');
        return { lines, contentOutline: contentStyle.outlineStyle + ' ' + contentStyle.outlineWidth, contentFocused: document.activeElement === content,
          toolbarInBox: !!box && !!box.querySelector('[data-note-toolbar]') && !!box.querySelector('[data-scratchpad-source]'),
          toolbarBelowText: !!box && box.querySelector('[data-note-bottom]').getBoundingClientRect().top >= content.getBoundingClientRect().bottom - 1,
          longPlaceholder: /Markdown/.test(root.textContent), hintAlways: (() => { const copy = root.cloneNode(true); copy.querySelectorAll('[data-note-hint-popup]').forEach(n => n.remove()); return /first line is the note|السطر الأول عنوان/.test(copy.textContent); })(),
          editorOutline: cs.outline, editorBorder: cs.border, boxShadow: cs.boxShadow, titleInput: !!root.querySelector('input[aria-label]:not([data-scratchpad-tags])'), tagsInput: !!root.querySelector('[data-scratchpad-tags]'), previewButton: [...root.querySelectorAll('button')].some(b => /Preview|معاينة/.test(b.textContent)) };
      })()`);
      await key('Enter');
      await type('/');
      await pause(500);
      await shot('2-slash');
      result.slash = await evalPage(`(() => {
        const menu = document.querySelector('.cm-tooltip-autocomplete, .cm-tooltip, [data-slash-menu]');
        if (!menu) return null;
        const r = menu.getBoundingClientRect();
        const atPoint = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(20, r.height / 2));
        return { inBody: !document.querySelector('${pad}').contains(menu), covered: !atPoint || !menu.contains(atPoint), rect: { top: r.top, height: r.height } };
      })()`);
      await key('Escape');
      await key('Backspace');
      await key('Backspace');

      // Selecting text shows the small format bubble.
      await key('Up');
      await key('End');
      await key('Home', ['shift']);
      await pause(400);
      result.bubble = await evalPage("[...document.querySelectorAll('[data-format-bubble] button')].map(b => b.dataset.formatBubble)");
      await shot('3-bubble');

      // The ⋯ menu switches to the extended toolbar.
      await evalPage(`document.querySelector('${pad} [data-note-more]').click(); true`);
      await until(`!!document.querySelector('${pad} [data-note-toolbar-choice="extended"]')`);
      await evalPage(`document.querySelector('${pad} [data-note-toolbar-choice="extended"]').click(); true`);
      await until(`document.querySelector('${pad} [data-note-toolbar]').dataset.noteToolbar === 'extended'`);
      result.extendedTools = await evalPage(`document.querySelectorAll('${pad} [data-note-tool]').length`);
      await shot('4-extended');

      // Save: title from the first line, the hashtag as a tag, the note filed in the list with that name.
      await evalPage(`document.querySelector('${pad} [data-scratchpad-save]').click(); true`);
      const saved = await until(`window.electronAPI.studyNotes.list().then(list => list.find(n => n.title === ${JSON.stringify(heading)}) || null)`, 15000);
      result.saved = { title: saved.title, tags: saved.tags };
      const lists = (await evalPage("window.electronAPI.personalLists.invoke('all')")).data;
      const list = lists.find(item => item.name === listName);
      const items = (await evalPage(`window.electronAPI.personalLists.invoke('items', ${JSON.stringify(list.id)})`)).data;
      result.listItems = items.map(item => item.itemRef);

      // The side note (companion pane) uses the same editor: open it beside the Sunnah view and type.
      await evalPage(`document.querySelector('[data-nav-item="sunnah"]').click(); true`);
      await pause(1500);
      await evalPage("window.dispatchEvent(new Event('baglib:companion-open')); true");
      await until("!!document.querySelector('[data-companion-pane] .cm-content')", 20000);
      await evalPage("document.querySelector('[data-companion-pane] .cm-content').focus(); true");
      await pause(300);
      await type(language === 'ar' ? 'ملاحظة جانبية' : 'Side note');
      await key('Enter');
      await type(language === 'ar' ? 'نص **مهم** هنا' : 'some **important** text');
      await pause(400);
      result.sideNote = await evalPage(`(() => {
        const pane = document.querySelector('[data-companion-pane]');
        const lines = [...pane.querySelectorAll('.cm-line')].map(l => ({ text: l.textContent, cls: l.className }));
        // Anything drawn across the editor box in blue (a border, outline or 1-2px element) is reported.
        const box = pane.querySelector('[data-study-note-editor]').getBoundingClientRect();
        const blue = [...pane.querySelectorAll('*')].filter(el => {
          const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
          const inside = r.top > box.top && r.bottom < box.bottom && r.width > box.width * 0.5;
          const thin = r.height <= 3;
          const rgb = (value) => value.replace(/[^0-9,.]/g, ' ').split(/[ ,]+/).filter(Boolean).map(Number);
          const isBlue = (value) => { const [r2, g, b] = rgb(value); return b > 150 && r2 < 120 && g < 200; };
          return inside && thin && (isBlue(cs.backgroundColor) || isBlue(cs.borderTopColor));
        }).map(el => el.className.toString().slice(0, 80));
        return { lines, blue };
      })()`);
      await shot('5-side-note');
      fs.writeFileSync(path.join(evidence, `result-${language}.json`), JSON.stringify(result, null, 2));
      if (!probeOnly) {
        assert.ok(result.probe.lines[0].cls.includes('cm-note-title'), 'first line is styled as the title');
        assert.ok(!result.probe.lines.some(l => l.text.includes('**')), 'no visible asterisks');
        assert.equal(result.probe.titleInput, false, 'no separate title field');
        assert.equal(result.probe.tagsInput, false, 'no tags field');
        assert.equal(result.probe.previewButton, false, 'no preview toggle');
        // KEY-472: no blue focus line, toolbar and source inside the box at the bottom, no permanent hint or long placeholder.
        assert.ok(result.probe.contentFocused && /^none /.test(result.probe.contentOutline), `no outline on the focused text: ${result.probe.contentOutline}`);
        assert.equal(result.probe.toolbarInBox, true);
        assert.ok(!result.insideBold.includes('*'), `no marks with the cursor inside bold: ${result.insideBold}`);
        assert.equal(result.probe.toolbarBelowText, true);
        assert.equal(result.probe.longPlaceholder, false);
        assert.equal(result.probe.hintAlways, false);
        assert.ok(result.hintPopup && result.hintPopup.length > 20, 'the hint opens as a popup');
        assert.ok(result.slash && !result.slash.covered && result.slash.inBody, 'the / menu is on top, outside the scratchpad box');
        assert.ok(result.hashMenu.some(text => text.includes(listName)), 'the # menu offers the list');
        assert.deepEqual(result.bubble, ['bold', 'italic', 'underline', 'strike', 'link']);
        assert.ok(result.extendedTools >= 12, 'extended toolbar has its tools');
        assert.ok(result.saved.tags.includes(listName), 'the hashtag became a tag');
        assert.ok(result.listItems.includes(`note:${saved.id}`) || result.listItems.length === 1, 'the note was filed in the list');
        assert.ok(result.sideNote.lines[0].cls.includes('cm-note-title') && !result.sideNote.lines.some(l => l.text.includes('**')), 'the side note behaves the same');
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
