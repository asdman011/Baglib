// KEY-758 live check: in a note in the notes log, a highlighted Quran card has a small unlabeled button that puts the
// ayah into the sentence around it, with its reference; the note saves it as plain text; and the Settings choice to
// keep quotes in the text reaches the notes editor. One language per run (BAGLIB_VOICE_LANG). Needs port 3000.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const profile = process.env.BAGLIB_DATA_DIR;
const evidence = process.env.BAGLIB_VOICE_EVIDENCE;
const lang = process.env.BAGLIB_VOICE_LANG || 'ar';
fs.mkdirSync(evidence, { recursive: true });
app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const hard = setTimeout(() => { console.error('[quote-live] hard timeout'); process.exit(1); }, 170_000);

let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const errors = [];
  win.webContents.on('console-message', (_e, level, message) => { if (level >= 3 && !/DevTools|favicon|net::ERR/u.test(message)) errors.push(message.slice(0, 300)); });
  win.webContents.on('did-finish-load', () => { win.webContents.executeJavaScript("window.electronAPI && window.electronAPI.settings.set('onboarding.v1',{seen:true})").catch(() => {}); });
  const evaluate = code => win.webContents.executeJavaScript(code, true);
  const until = async (code, ms = 30_000) => {
    const start = Date.now();
    while (Date.now() - start < ms) { try { const v = await evaluate(code); if (v) return v; } catch {} await pause(200); }
    throw new Error('Timeout waiting for: ' + code.slice(0, 200));
  };
  const shot = async name => { await pause(400); win.webContents.invalidate(); await pause(250); fs.writeFileSync(path.join(evidence, `${lang}-${name}.png`), (await win.webContents.capturePage()).toPNG()); };
  const inFrame = body => evaluate(`(async () => { const f = document.querySelector('[data-quicknote-frame]'); const d = f.contentDocument, w = f.contentWindow; ${body} })()`);
  const content = () => evaluate(`window.electronAPI.studyNotes.list().then(all => all.find(n => n.id === 'quote-${lang}')?.content || '')`);

  (async () => {
    win.setContentSize(1300, 900);
    await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")');
    await evaluate(`localStorage.setItem('baglib-lang', ${JSON.stringify(lang)})`);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === ${JSON.stringify(lang)} && !!document.querySelector('[data-app-shell]')`);
    await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true");

    const before = lang === 'ar' ? 'قال الله تعالى' : 'Allah says';
    const after = lang === 'ar' ? 'وهذا أصل في الباب.' : 'and this is the rule.';
    await evaluate(`window.electronAPI.studyNotes.save(${JSON.stringify({ id: 'quote-' + lang, title: lang === 'ar' ? 'اقتباس' : 'Quote', content: `${before}\n\n${after}`, aliases: [], tags: [], expectedRevision: 0 })})`);
    await evaluate("document.querySelector('[data-nav-item=notes]').click()");
    await until(`!!document.querySelector('[data-study-note="quote-${lang}"]')`);
    await evaluate(`document.querySelector('[data-study-note="quote-${lang}"]').click()`);
    await until(`(() => { const f = document.querySelector('[data-quicknote-frame]'); return !!f && getComputedStyle(f).visibility === 'visible' && !!f.contentWindow?.__baglibResearchEditor?.editor && !!f.contentDocument.querySelector('.inline-editor'); })()`);

    // A Quran card between the two lines, as the "/" menu puts it there in the highlighted view.
    const ayah = 'إِنَّمَا الْأَعْمَالُ';
    const label = lang === 'ar' ? 'البقرة: ٢٥٥' : 'Al-Baqarah 2:255';
    await inFrame(`const e = w.__baglibResearchEditor.editor; const note = e.doc.root.children.find(c => c.flavour === 'affine:note');
      const at = note.children.findIndex(c => c.flavour === 'affine:paragraph' && c.props.text.toString().includes(${JSON.stringify(before)}));
      e.doc.addBlock('baglib:ayah', { url: 'quran:2:255', label: ${JSON.stringify(label)}, text: ${JSON.stringify(ayah)}, verses: [], collection: '', number: '', grade: '', poet: '', poem: '', workId: '', editionId: '', sourceId: '', page: 1 }, note, at + 1);
      return true;`);
    await until(`(() => { const d = document.querySelector('[data-quicknote-frame]').contentDocument; const c = d.querySelector('baglib-ayah'); return !!c && !!(c.shadowRoot || c).querySelector('[data-source-to-text]'); })()`, 10_000);
    const button = await inFrame(`const c = d.querySelector('baglib-ayah'); const b = (c.shadowRoot || c).querySelector('[data-source-to-text]'); return { text: b.textContent.trim(), label: b.getAttribute('aria-label') };`);
    console.log('[quote-live] button', JSON.stringify(button));
    assert.equal(button.text, '', 'the button has no words on it');
    assert.ok(button.label, 'it has a name for screen readers and a tooltip');
    // Show the button as a pointer over the card would.
    await inFrame(`const c = d.querySelector('baglib-ayah'); (c.shadowRoot || c).querySelector('[data-source-to-text]').style.opacity = '1'; return true;`);
    await shot('card-with-button');

    await inFrame(`const c = d.querySelector('baglib-ayah'); (c.shadowRoot || c).querySelector('[data-source-to-text]').click(); return true;`);
    await until(`(() => { const d = document.querySelector('[data-quicknote-frame]').contentDocument; return !d.querySelector('baglib-ayah'); })()`, 5_000);
    const lines = await inFrame(`const e = w.__baglibResearchEditor.editor; return e.doc.getModelsByFlavour('affine:paragraph').map(m => m.props.text.toString()).filter(Boolean);`);
    console.log('[quote-live] lines', JSON.stringify(lines));
    const joined = lines.find(line => line.includes(ayah));
    assert.ok(joined, 'the ayah is in the text');
    assert.ok(joined.startsWith(before) && joined.includes(`\u200f﴿${ayah}﴾\u200f (${label})`) && joined.endsWith(after), 'one sentence: before, the ayah with its reference, after');
    await shot('in-the-text');

    await evaluate("dispatchEvent(new Event('blur'))");
    await until(`window.electronAPI.studyNotes.list().then(all => (all.find(n => n.id === 'quote-${lang}')?.content || '').includes('﴿'))`, 15_000);
    const saved = await content();
    console.log('[quote-live] saved', JSON.stringify(saved));
    assert.ok(saved.includes(`﴿${ayah}﴾\u200f ([${label}](quran:2:255))`), 'saved as text with a working link');
    assert.ok(!/^>/mu.test(saved), 'not a quote block');

    // The Settings choice reaches the editor at once.
    const ask = () => evaluate('window.__baglibQuickNoteBridge.quoteInline()');
    assert.equal(await ask(), false, 'highlighted card by default');
    await evaluate("window.electronAPI.settings.set('notes.quoteInline.v1', true)");
    await until('window.__baglibQuickNoteBridge.quoteInline() === true', 5_000);
    await evaluate("window.electronAPI.settings.set('notes.quoteInline.v1', false)");
    await until('window.__baglibQuickNoteBridge.quoteInline() === false', 5_000);

    const real = errors.filter(message => !/Failed to load resource/u.test(message));
    assert.deepEqual(real, [], 'no console errors');
    console.log(`[quote-live] ${lang} passed`);
    clearTimeout(hard);
    app.exit(0);
  })().catch(async error => {
    console.error(`[quote-live error] ${error.stack || error}`);
    if (errors.length) console.error('[console errors]', errors.slice(0, 8).join('\n'));
    try { await shot('failure'); } catch {}
    app.exit(1);
  });
});

require('../../dist/main/index.js');
