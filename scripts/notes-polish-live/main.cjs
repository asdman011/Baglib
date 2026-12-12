// See run.mjs.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_LIVE_DIR), evidence = process.env.BAGLIB_LIVE_EVIDENCE, lang = process.env.BAGLIB_LIVE_LANG;
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 160)); });
  const until = async (code, label = code, tries = 200) => { for (let i = 0; i < tries; i++) { try { const value = await evaluate(code); if (value) return value; } catch {} await pause(150); } throw Error('Timeout: ' + label); };
  const shot = async name => { win.webContents.invalidate(); await pause(400); fs.writeFileSync(path.join(evidence, `${name}-${lang}.png`), (await win.webContents.capturePage()).toPNG()); };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message.slice(0, 300)); });
  const results = [];
  const check = (name, value, more) => { results.push(Boolean(value)); console.log('CHECK', lang, name, value ? 'ok' : 'FAULT', more === undefined ? '' : JSON.stringify(more)); };
  const click = async selector => { await until(`!!document.querySelector(${JSON.stringify(selector)})`, selector); await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`); await pause(350); };
  (async () => {
    win.setContentSize(1300, 900); win.show();
    await until('!!window.electronAPI?.studyNotes && !!document.querySelector("[data-app-shell]")', 'app');
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}'); localStorage.setItem('baglib-theme', 'light')`);
    await evaluate(`window.electronAPI.studyNotes.save(${JSON.stringify({ title: lang === 'ar' ? 'ملاحظة على الفاتحة' : 'A note on al-Fatihah', content: (lang === 'ar' ? 'تدبّر قوله تعالى ' : 'Reflect on ') + '[[quran:hafs:1:4|1:4]]\n\n' + (lang === 'ar' ? 'مالك يوم الدين: يوم الجزاء والحساب.' : 'Master of the Day of Judgement: the day of recompense.'), aliases: [], tags: ['tadabbur'] })})`);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!window.electronAPI?.studyNotes`, 'language'); await until("!document.querySelector('[data-splash-brand]')", 'splash'); await pause(1200);
    check('light theme', await evaluate("!document.documentElement.classList.contains('dark')"));

    // Notes page: one Export, one Import, no Cards tab; voice is one button until it records.
    await evaluate("document.querySelector('[data-nav-item=notes]').click()");
    await until("!!document.querySelector('[data-notes-tab=notes]')", 'notes');
    check('no Cards tab on the notes page', await evaluate("!document.querySelector('[data-notes-tab=cards]')"));
    check('one Export and one Import', await evaluate("!!document.querySelector('[data-notes-export]') && !!document.querySelector('[data-notes-import]') && !document.querySelector('[data-notes-export-word], [data-notes-export-markdown], [data-notes-import-markdown]')"));
    await until("!!document.querySelector('[data-study-note]')", 'note in list');
    await evaluate("document.querySelector('[data-study-note]').click()"); await pause(1500);
    check('voice recorder is one button', await evaluate("!!document.querySelector('[data-voice-record-btn]') && !document.querySelector('[data-voice-elapsed]') && !document.querySelector('[data-voice-mic-select]')"));
    await click('[data-voice-options]');
    check('microphone and language behind the settings button', await evaluate("!!document.querySelector('[data-voice-mic-select]') && !!document.querySelector('[data-voice-lang-select]')"));
    await click('[data-voice-options]');
    await shot('notes-page');
    await click('[data-notes-import]');
    check('BagLib Markdown is in the Import window', await evaluate("!!document.querySelector('[data-notes-import-dialog] [data-notes-import-markdown]')"));
    await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))"); await pause(400);
    await evaluate("document.activeElement?.blur?.()");
    // Contrast of the note editor in the light theme: report text and background colours.
    const colours = await evaluate(`(() => { const out = {}; for (const [name, sel] of [['editor', '[data-note-editor-pane] main'], ['text', '[data-note-editor-pane] main .cm-content, [data-note-editor-pane] main [contenteditable]'], ['list card', '[data-study-note]'], ['header', '[data-note-editor-header]']]) { const el = document.querySelector(sel); if (el) { const s = getComputedStyle(el); out[name] = s.color + ' on ' + s.backgroundColor; } } return out; })()`);
    check('note editor colours (light)', true, colours);

    // Comment box: no blue focus line.
    const outline = await evaluate(`(() => { const w = document.createElement('div'); w.setAttribute('data-comment-window', 'x'); const t = document.createElement('textarea'); w.appendChild(t); document.body.appendChild(w); t.focus(); const s = getComputedStyle(t).outlineStyle; w.remove(); return s; })()`);
    check('comment text box has no focus outline', outline === 'none', outline);

    // Card editor: every field says front or back, Quran included.
    await evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true }))"); await pause(300);
    await evaluate("document.querySelector('[data-nav-item=notes-cards]').click()");
    await until("!!document.querySelector('[data-knowledge-cards-view]')", 'cards view'); await pause(800);
    await evaluate("window.dispatchEvent(new CustomEvent('baglib:anki-view', { detail: { view: 'add' } }))");
    await until("!!document.querySelector('[data-note-type-select]') && document.querySelectorAll('[data-field-side]').length > 0", 'card editor');
    const basic = await evaluate("[...document.querySelectorAll('[data-field-side]')].map(e => e.dataset.fieldSide + ':' + e.textContent)");
    check('basic note type: front and back labelled', basic.some(s => s.startsWith('front')) && basic.some(s => s.startsWith('back')), basic);
    const quranId = await evaluate("[...document.querySelector('[data-note-type-select]').options].find(o => /quran|قرآن/i.test(o.textContent))?.value ?? null");
    if (quranId) {
      await evaluate(`(() => { const s = document.querySelector('[data-note-type-select]'); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(s, ${JSON.stringify(quranId)}); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await pause(600);
      const quran = await evaluate("[...document.querySelectorAll('[data-field-side]')].map(e => e.closest('label')?.textContent)");
      check('Quran note type: fields labelled', quran.length >= 3, quran);
    } else check('Quran note type found', false);
    await shot('card-editor');

    check('no console errors', errors.length === 0, errors.slice(0, 5));
    const ok = results.every(Boolean);
    console.log('RESULT', lang, ok ? 'PASS' : 'FAIL', `${results.filter(Boolean).length}/${results.length}`);
    app.exit(ok ? 0 : 1);
  })().catch(error => { console.log('RESULT', lang, 'ERROR', error.message); app.exit(2); });
});
require('../../dist/main/index.js');
