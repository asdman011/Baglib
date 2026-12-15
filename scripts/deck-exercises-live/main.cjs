// KEY-535 live run (the exercises open from the deck's gear menu since the 3 Dec deck redesign). See run.mjs.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_EXERCISE_DIR), evidence = process.env.BAGLIB_EXERCISE_EVIDENCE, lang = process.env.BAGLIB_EXERCISE_LANG;
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 160)); });
  const until = async (code, label = code, tries = 150) => { for (let i = 0; i < tries; i++) { try { const value = await evaluate(code); if (value) return value; } catch {} await pause(150); } throw Error('Timeout: ' + label); };
  const shot = async name => { win.webContents.invalidate(); await pause(300); fs.writeFileSync(path.join(evidence, `${name}-${lang}.png`), (await win.webContents.capturePage()).toPNG()); };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message.slice(0, 300)); });
  const results = [];
  const check = (name, value, more) => { results.push(Boolean(value)); console.log('CHECK', lang, name, value ? 'ok' : 'FAULT', more === undefined ? '' : JSON.stringify(more)); };
  const click = async selector => { await until(`!!document.querySelector(${JSON.stringify(selector)})`); await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`); await pause(250); };
  const start = async () => {
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-nav-item=notes]')`); await until("!document.querySelector('[data-splash-brand]')"); await pause(1200);
    await click('[data-nav-item=notes]'); await evaluate("document.querySelector('[data-nav-item=notes-cards]').click()"); await until("!!document.querySelector('[data-deck-manager]')", 'decks'); await pause(600);
  };
  (async () => {
    win.setContentSize(1200, 900); win.show();
    await until('!!window.electronAPI?.knowledgeCards && !!document.querySelector("[data-app-shell]")');
    const deck = async (name, cards) => {
      const made = await evaluate(`window.electronAPI.knowledgeCards.createDeck({ name: ${JSON.stringify(name)} })`);
      for (const [word, meaning] of cards) { const result = await evaluate(`window.electronAPI.lexiconDecks.quickAdd(${JSON.stringify({ word, meaning, source: 'live', deckId: made.id, language: 'ar' })})`); assert.ok(result.ok, JSON.stringify(result)); }
      return made.id;
    };
    const big = await deck('مفردات', [['الصبر', 'حبس النفس عن الجزع والتسخط'], ['الشكر', 'ظهور أثر النعمة على اللسان والجوارح'], ['التوكل', 'اعتماد القلب على الله وحده'], ['الزهد', 'ترك ما لا ينفع في الآخرة'], ['الورع', 'ترك ما يخاف ضرره في الآخرة'], ['patience', 'bearing hardship without complaint'], ['gratitude', 'showing thanks for a kindness']]);
    const small = await deck('صغيرة', [['أ', 'ب'], ['ج', 'د']]);
    const before = await evaluate(`window.electronAPI.knowledgeCards.browse({ deckId: '${big}' })`);
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await start();
    await click(`[data-deck-gear="${small}"]`); await click(`[data-deck-exercises-open="${small}"]`); await until("!!document.querySelector('[data-exercise]')");
    check('a small deck says what each needs', JSON.stringify(await evaluate("[...document.querySelectorAll('[data-exercise]')].map(e => e.disabled)")) === '[true,true,false,true]', await evaluate("[...document.querySelectorAll('[data-exercise]')].map(e => e.textContent)"));
    await evaluate("document.querySelector('[data-deck-exercises]').closest('[role=dialog]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))"); await until("!document.querySelector('[data-deck-exercises]')");
    await click(`[data-deck-gear="${big}"]`); await click(`[data-deck-exercises-open="${big}"]`); await until("!!document.querySelector('[data-exercise]')");
    check('all four from seven cards', await evaluate("[...document.querySelectorAll('[data-exercise]')].every(e => !e.disabled)"));
    await shot('exercises');

    await click('[data-exercise=match]'); await until("!!document.querySelector('[data-exercise-match]')");
    const ids = await evaluate("[...document.querySelectorAll('[data-match-front]')].map(e => e.dataset.matchFront)");
    check('five pairs, backs wait for a front', ids.length === 5 && await evaluate("[...document.querySelectorAll('[data-match-back]')].every(e => e.disabled)"));
    await click(`[data-match-front="${ids[0]}"]`); await click(`[data-match-back="${ids[1]}"]`);
    check('a wrong pair stays', await evaluate(`!document.querySelector('[data-match-front="${ids[0]}"]').disabled`));
    await shot('match');
    for (const id of ids) { await click(`[data-match-front="${id}"]`); await click(`[data-match-back="${id}"]`); }
    await until("!!document.querySelector('[data-exercise-end]')");
    check('the end: four of five, the missed one shown', (await evaluate("document.querySelectorAll('[data-exercise-missed]').length")) === 1, await evaluate("document.querySelector('[data-exercise-score]').textContent"));
    await click('[data-exercise-others]');

    for (const kind of ['choose', 'truth', 'gap']) {
      await click(`[data-exercise=${kind}]`); await until("!!document.querySelector('[data-exercise-question]')");
      if (kind !== 'truth') await shot(kind);
      const total = 7; let asked = 0;
      while (await evaluate("!!document.querySelector('[data-exercise-question]')")) {
        const answer = Number(await evaluate("document.querySelector('[data-exercise-question]').dataset.exerciseAnswer"));
        await click(`[data-exercise-option="${asked === 0 ? (answer ? 0 : 1) : answer}"]`);
        if (asked < 2) check(`${kind}: ${asked ? 'right' : 'wrong'} is told`, (await evaluate("document.querySelector('[data-exercise-result]').dataset.exerciseResult")) === (asked ? 'right' : 'wrong'));
        await click('[data-exercise-next]'); asked++;
        if (asked > 12) break;
      }
      check(`${kind}: the round ends with what was missed`, (await evaluate("document.querySelectorAll('[data-exercise-missed]').length")) === 1 && (kind === 'gap' || asked === total), [asked, await evaluate("document.querySelector('[data-exercise-score]').textContent")]);
      await click('[data-exercise-again]'); check(`${kind}: another round`, await evaluate("!!document.querySelector('[data-exercise-question=\"0\"]')"));
      await evaluate("document.querySelector('[data-deck-exercises]').closest('[role=dialog]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))"); await until("!document.querySelector('[data-deck-exercises]')");
      await click(`[data-deck-gear="${big}"]`); await click(`[data-deck-exercises-open="${big}"]`); await until("!!document.querySelector('[data-exercise]')");
    }
    const after = await evaluate(`window.electronAPI.knowledgeCards.browse({ deckId: '${big}' })`);
    check('the schedule is untouched', JSON.stringify(after.items.map(card => [card.id, card.dueAt, card.state, card.reps])) === JSON.stringify(before.items.map(card => [card.id, card.dueAt, card.state, card.reps])));
    await click('[data-exercise=match]'); win.setContentSize(420, 800); await pause(800);
    check('fits a narrow window', await evaluate("(e => e.scrollWidth <= e.clientWidth + 1)(document.querySelector('[data-deck-exercises]'))"));
    await shot('narrow');
    check('no errors', errors.length === 0, errors.slice(0, 2));
    console.log('DONE', lang, results.filter(Boolean).length, results.length);
    app.exit(results.every(Boolean) ? 0 : 2);
  })().catch(async error => { console.error(error); try { await shot('failure'); } catch {} app.exit(1); });
});
require('../../dist/main/index.js');
