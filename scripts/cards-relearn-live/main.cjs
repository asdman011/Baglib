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
  const counts = () => evaluate("['new','learning','due'].map(k => document.querySelector(`[data-srs-${k}-count]`)?.textContent?.trim() ?? null)");
  (async () => {
    win.setContentSize(1300, 900); win.show();
    await until('!!window.electronAPI?.knowledgeCards && !!document.querySelector("[data-app-shell]")', 'app');
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!window.electronAPI?.knowledgeCards`, 'language'); await until("!document.querySelector('[data-splash-brand]')", 'splash'); await pause(1200);
    for (const [front, back] of [['ما الصبر؟', 'حبس النفس عن الجزع'], ['What is patience?', 'Holding oneself back from despair']]) {
      const card = await evaluate(`window.electronAPI.knowledgeCards.save(${JSON.stringify({ front, back, sourceKind: 'note', sourceRef: 'note:live' })})`);
      await evaluate(`window.electronAPI.knowledgeCards.setMemorizing(${JSON.stringify(card.data?.id ?? card.id)}, true)`);
    }
    const queue = await evaluate('window.electronAPI.knowledgeCards.reviewQueue()');
    check('two new cards to learn', (queue.data ?? queue).newCount === 2, (queue.data ?? queue).newCount);

    // Knowledge cards: their own view, opened from the app launcher, not the notes log.
    await evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true }))");
    const opened = await evaluate(`(() => { const item = document.querySelector('[data-nav-item="notes-cards"]'); if (item) { item.click(); return 'launcher'; } return null; })()`);
    if (!opened) {
      // The launcher may be closed; the Notes page's own link goes to the same view.
      await click('[data-nav-item=notes]'); await evaluate("document.querySelector('[data-nav-item=notes-cards]').click()");
    }
    await until("!!document.querySelector('[data-knowledge-cards-view]')", 'cards view');
    check('knowledge cards open in their own view', await evaluate("!!document.querySelector('[data-knowledge-cards-view]') && !document.querySelector('[data-notes-list-pane]')"), opened ?? 'notes link');
    await shot('cards-view');

    // Review: Again keeps the card in the session and in the red learning count.
    await evaluate("window.dispatchEvent(new CustomEvent('baglib:start-review', { detail: { deckId: null } }))");
    await until("!!document.querySelector('[data-srs-card]')", 'review card');
    const before = await counts();
    check('counts before: 2 new', before[0] === (lang === 'ar' ? '٢' : '2') || before[0] === '2', before);
    const seen = [];
    for (let time = 0; time < 5; time += 1) {
      await until("!!document.querySelector('[data-srs-card]')", 'card ' + time);
      seen.push(await evaluate("document.querySelector('[data-srs-card]').dataset.srsCard"));
      await click('[data-srs-reveal]');
      await click('[data-srs-rating="1"]');
      await pause(500);
    }
    const after = await counts();
    check('after Again the cards are still in the session', await evaluate("!!document.querySelector('[data-srs-card]')"), { seen, after });
    check('they are counted as learning at once', ['2', '٢'].includes(after[1]) && ['0', '٠'].includes(after[0]), after);
    await shot('after-again');
    // Good twice on each graduates them; the session then ends.
    for (let time = 0; time < 4; time += 1) {
      if (!(await evaluate("!!document.querySelector('[data-srs-card]')"))) break;
      await click('[data-srs-reveal]'); await click('[data-srs-rating="3"]'); await pause(500);
    }
    await until("!document.querySelector('[data-srs-card]')", 'session end', 60);
    check('two Good answers graduate each card and end the session', true);
    await shot('done');

    // Notes: no link map, no preview button; details open as a small window from the ⋯ menu.
    await evaluate(`window.electronAPI.studyNotes.save(${JSON.stringify({ title: lang === 'ar' ? 'ملاحظة' : 'A note', content: 'نص [[note:x|link]]', aliases: [], tags: [] })})`);
    await click('[data-nav-item=notes]');
    await until("!!document.querySelector('[data-study-note]')", 'a note');
    await evaluate("document.querySelector('[data-study-note]').click()"); await pause(800);
    check('no link map or preview button', await evaluate("!document.querySelector('[data-note-editor-pane] [data-graph-button]') && !document.querySelector('[data-note-preview-toggle]') && !document.querySelector('[data-notes-toggle-panel]')"));
    await click('[data-note-menu]');
    await until("!!document.querySelector('[data-baglib-menu] [role=menuitem]')", 'note menu');
    await evaluate(`document.querySelector('[data-baglib-menu] [role=menuitem]').click()`); await pause(600);
    check('details open as a small window over the note', await evaluate("(p => !!p && p.getBoundingClientRect().width < 400 && !!p.querySelector('[data-note-details-pane]'))(document.querySelector('[data-note-details-popover]'))"));
    await shot('note-details');
    let focused = false;
    for (let i = 0; i < 10 && !focused; i++) { focused = await evaluate("!!document.activeElement?.closest('[data-note-details-popover]')"); if (!focused) await pause(150); }
    if (!focused) console.log('ACTIVE', await evaluate("(e => e ? e.tagName + ' ' + [...e.attributes].map(a => a.name + '=' + a.value.slice(0, 40)).join(' ') : 'none')(document.activeElement) + ' popover=' + !!document.querySelector('[data-note-details-popover]') + ' hasFocus=' + document.hasFocus()"));
    check('no command palette is left open', await evaluate("!document.querySelector('[role=dialog] input[type=search]')"));
    check('focus is in the window', focused);
    // The off-screen window can lose a key now and then, so the real key is sent up to three times.
    for (let attempt = 0; attempt < 3 && await evaluate("!!document.querySelector('[data-note-details-popover]')"); attempt += 1) {
      win.webContents.focus(); await pause(150);
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); await pause(700);
    }
    check('Escape closes it', await evaluate("!document.querySelector('[data-note-details-popover]')"));
    check('no errors', errors.length === 0, errors.slice(0, 3));
    console.log('DONE', lang, results.filter(Boolean).length, results.length);
    app.exit(results.every(Boolean) ? 0 : 2);
  })().catch(async error => { console.error(error); try { await shot('failure'); } catch {} app.exit(1); });
});
require('../../dist/main/index.js');
