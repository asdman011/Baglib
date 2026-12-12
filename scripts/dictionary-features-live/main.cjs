// KEY-414 live check (one language per launch, window off-screen per KEY-408), with the REAL
// repos/arabic_lexicons-main.zip imported through KEY-413's path and real verses from a copy of the
// poetry corpus:
//   order      Lisān al-ʿArab moved first with the panel's arrows; results follow that order
//   multi-word كتب رحمة استغفر → three tabs; arrow keys move between them (mirrored in RTL); a
//              dictionary chip narrows the results
//   suggest    typing استغ offers headwords; picking one looks it up
//   roots      a root family opens and a word from it opens in a new tab
//   history    an empty search shows the lookups; one re-opens
//   alt-click  (KEY-595) Alt + click on a word of real verses shows its meaning card; it is added to
//              revision and opens in the lookup window; a plain click does nothing
//   no renderer errors.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const directory = process.env.BAGLIB_DICT_PROFILE;
const evidence = process.env.BAGLIB_DICT_EVIDENCE;
const language = process.env.BAGLIB_DICT_LANG || 'ar';
const packZipPath = process.env.BAGLIB_DICT_ZIP;

app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

let started = false;
app.on('browser-window-created', (_, owner) => {
  if (started) return;
  started = true;
  const errors = [];
  owner.webContents.on('console-message', (_e, level, message) => {
    if (level >= 3) errors.push(message.slice(0, 400));
  });
  const evaluate = code => owner.webContents.executeJavaScript(code, true).catch(error => {
    throw new Error(`${error.message}: ${code.slice(0, 240)}`);
  });
  const until = async (code, tries = 150) => {
    for (let i = 0; i < tries; i++) {
      try {
        if (await evaluate(`(async()=>(${code}))()`)) return;
      } catch {
        /* retry */
      }
      await pause(200);
    }
    throw new Error(`Timed out: ${code}`);
  };
  const shot = async name => {
    await pause(500);
    owner.webContents.invalidate();
    await pause(300);
    fs.writeFileSync(path.join(evidence, `${name}-${language}.png`), (await owner.webContents.capturePage()).toPNG());
  };
  const loadApp = async () => {
    for (let attempt = 1; ; attempt++) {
      try {
        await owner.loadURL('http://localhost:3000');
        return;
      } catch (error) {
        if (attempt >= 4) throw error;
        await pause(1000);
      }
    }
  };
  const click = selector => evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw new Error('missing '+${JSON.stringify(selector)});e.click();})()`);
  const setText = (selector, value) =>
    evaluate(`(()=>{const i=document.querySelector(${JSON.stringify(selector)});const proto=i.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(i,${JSON.stringify(String(value))});i.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  const submitSearch = () => evaluate(`document.querySelector('[data-dictionary-search-input]').form.requestSubmit()`);
  const h2 = () => evaluate(`document.querySelector('[data-dictionary-lookup-modal] h2')?.textContent?.trim()`);

  (async () => {
    const results = { language };
    owner.setContentSize(1280, 920);
    for (let i = 0; i < 150 && (!owner.webContents.getURL().startsWith('http://localhost:3000') || owner.webContents.isLoading()); i++) await pause(200);
    await loadApp();
    await evaluate(`localStorage.setItem('baglib-lang','${language}');localStorage.setItem('baglib-theme','dark')`);
    await evaluate("window.electronAPI.settings.set('onboarding.v1',{seen:true})");
    await loadApp();
    await until('!!window.electronAPI?.dictionaryFeatures && !!document.querySelector("[data-app-shell]")');

    // 1. Import the real pack (KEY-413 path), then order: Lisān first.
    const imported = await evaluate(`window.electronAPI.dictionaryImportArabicLexicons({ sourcePath: ${JSON.stringify(packZipPath)}, lang: ${JSON.stringify(language)} })`);
    assert.ok(Array.isArray(imported) && imported.length === 11, '11 dictionaries imported');
    // The Dictionaries panel in Settings (KEY-597), opened from the settings list: Lisān first with its arrows.
    await evaluate(`window.dispatchEvent(new CustomEvent('baglib:open-settings-panel', { detail: 'dictionaries' }))`);
    await until(`!!document.querySelector('[role=dialog] [data-dictionaries][open]')`, 400);
    await until(`document.querySelectorAll('[data-dictionary^="arlex-"]').length === 11`);
    for (let i = 0; i < 12; i++) {
      const first = await evaluate(`document.querySelector('[data-dictionary-order] [data-dictionary]').getAttribute('data-dictionary')`);
      if (first === 'arlex-lisan') break;
      await click('[data-dictionary-move-up="arlex-lisan"]');
      await pause(300);
    }
    await until(`document.querySelector('[data-dictionary-order] [data-dictionary]').getAttribute('data-dictionary')==='arlex-lisan'`);
    results.order = (await evaluate(`window.electronAPI.dictionaryList(${JSON.stringify(language)})`)).map(d => d.id).slice(0, 3);
    assert.equal(results.order[0], 'arlex-lisan');
    results.settingsDialogTitle = await evaluate(`document.querySelector('[role=dialog] h2')?.textContent ?? ''`);
    await shot('01-dictionary-order');
    await evaluate(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await until(`!document.querySelector('[role=dialog] [data-dictionaries]')`);

    // 2. The lookup window from the command palette's event; empty history at first.
    await evaluate(`window.dispatchEvent(new CustomEvent('baglib:open-dictionary', { detail: '' }))`);
    await until(`!!document.querySelector('[data-dictionary-lookup-modal] [data-dictionary-history]')`);

    // 3. Multi-word search → three tabs, results in the user's order, arrows move, chips narrow.
    await setText('[data-dictionary-search-input]', 'كتب رحمة استغفر');
    await submitSearch();
    await until(`document.querySelectorAll('[data-dictionary-tab]').length===3`);
    await until(`document.querySelectorAll('[data-dictionary-entry]').length >= 5`, 200);
    results.firstEntryDict = await evaluate(`document.querySelector('[data-dictionary-entry]').getAttribute('data-dictionary-entry')`);
    assert.equal(results.firstEntryDict, 'arlex-lisan', 'results follow the order');
    await evaluate(`document.querySelector('[data-dictionary-tab][aria-selected="true"]').focus()`);
    const forwardKey = language === 'ar' ? 'ArrowLeft' : 'ArrowRight';
    await evaluate(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(forwardKey)},bubbles:true}))`);
    await until(`(document.querySelector('[data-dictionary-tab][aria-selected="true"]')?.getAttribute('data-dictionary-tab'))==='رحمة'`);
    await until(`(await Promise.resolve(document.querySelector('[data-dictionary-lookup-modal] h2')?.textContent?.trim()))==='رحمة' && document.querySelectorAll('[data-dictionary-entry]').length >= 3`, 200);
    await until(`document.querySelectorAll('[data-dictionary-chip]').length > 2`);
    const chip = await evaluate(`document.querySelectorAll('[data-dictionary-chip]')[2].getAttribute('data-dictionary-chip')`);
    await click(`[data-dictionary-chip="${chip}"]`);
    await until(`[...document.querySelectorAll('[data-dictionary-entry]')].every(e=>e.getAttribute('data-dictionary-entry')===${JSON.stringify(chip)})`);
    results.chip = chip;
    await shot('02-multi-word-tabs-chip');

    // 4. Suggestions while typing.
    await evaluate(`document.querySelector('[data-dictionary-search-input]').focus()`);
    await setText('[data-dictionary-search-input]', 'استغ');
    await until(`document.querySelectorAll('[data-dictionary-suggestion]').length > 0`);
    results.suggestions = await evaluate(`[...document.querySelectorAll('[data-dictionary-suggestion]')].map(e=>e.textContent)`);
    assert.ok(results.suggestions.length <= 10 && results.suggestions.every(s => s.replace(/[ً-ٰٟ]/gu, '').replace(/[أإآ]/gu, 'ا').startsWith('استغ')));
    await shot('03-suggestions');
    const picked = results.suggestions[0];
    await evaluate(`document.querySelector('[data-dictionary-suggestion]').dispatchEvent(new MouseEvent('mousedown',{bubbles:true}))`);
    await until(`document.querySelector('[data-dictionary-lookup-modal] h2')?.textContent?.trim()===${JSON.stringify(picked)}`);
    results.picked = picked;

    // 5. Root family: look up كتب, open a family, click a word → new tab.
    await setText('[data-dictionary-search-input]', 'كتب');
    await submitSearch();
    await until(`!!document.querySelector('[data-entry-root-family]')`, 200);
    await evaluate(`document.querySelector('[data-entry-root-family]').open = true`);
    const member = await evaluate(`(()=>{const b=[...document.querySelectorAll('[data-entry-root-family] [data-root-family-word]')].find(e=>e.textContent.trim()!=='كتب');return b?b.getAttribute('data-root-family-word'):null;})()`);
    assert.ok(member, 'a root family word');
    await click(`[data-entry-root-family] [data-root-family-word="${member}"]`);
    await until(`document.querySelectorAll('[data-dictionary-tab]').length===2 && document.querySelector('[data-dictionary-tab][aria-selected="true"]').getAttribute('data-dictionary-tab')===${JSON.stringify(member.split(/\s+/u)[0])}`);
    results.rootMember = member;
    await shot('04-root-family-tab');

    // 6. History: an empty search shows the lookups; re-open one.
    await setText('[data-dictionary-search-input]', '');
    await submitSearch();
    await until(`!!document.querySelector('[data-dictionary-history-open="رحمة"]')`);
    results.history = await evaluate(`[...document.querySelectorAll('[data-dictionary-history-item]')].map(e=>e.getAttribute('data-dictionary-history-item')).slice(0,6)`);
    await shot('05-history');
    await click('[data-dictionary-history-open="رحمة"]');
    await until(`document.querySelector('[data-dictionary-lookup-modal] h2')?.textContent?.trim()==='رحمة'`);
    results.reopened = await h2();

    // 7. KEY-595: the Reading pad is gone; Alt + click on a word in real verses shows its meaning card.
    results.noPadButton = await evaluate(`!document.querySelector('[data-open-reading-pad]') && !!document.querySelector('[data-dictionary-alt-click-hint]')`);
    assert.equal(results.noPadButton, true, 'lookup window shows the Alt + click hint, no Reading pad button');
    const verses = await evaluate(`(async()=>{
      const r = await window.electronAPI.poetry.search({ query: '', after: 0, limit: 20, language: 'ar' });
      const items = (r && r.ok ? (r.data.items || r.data) : []) || [];
      for (const item of items) {
        const d = await window.electronAPI.poetry.detail(item.id);
        if (!d || !d.ok || d.data.layout_type !== 'bayt') continue;
        const v = JSON.parse(d.data.verses_json);
        if (v.length >= 4) return { id: item.id, title: d.data.title, lines: v.slice(0, 4) };
      }
      return null;
    })()`);
    assert.ok(verses, 'real verses from the poetry corpus');
    results.poem = { id: verses.id, title: verses.title };
    await click('[data-dictionary-close]');
    await pause(300);
    // Open the poem on its own screen, the way every link in the app opens one, and Alt + click its words there.
    app.emit('open-url', { preventDefault() {} }, `baglib:poetry:ashaar:${verses.id}:0:1`);
    await until(`document.querySelector('[data-poetry-id]')?.getAttribute('data-poetry-id') === '${verses.id}' && !!document.querySelector('[data-poetry-line]')`, 400);
    await pause(500);
    const altClick = nth => evaluate(`(()=>{
      const walker=document.createTreeWalker(document.querySelector('[data-poetry-poem]'),NodeFilter.SHOW_TEXT);const hits=[];
      for(let n=walker.nextNode();n;n=walker.nextNode()){for(const m of n.textContent.matchAll(/[\\u0621-\\u064A\\u064B-\\u0652]{4,}/g))hits.push([n,m]);}
      const [node,m]=hits[${nth}];node.parentElement.scrollIntoView({block:'center'});
      const r=document.createRange();r.setStart(node,m.index+1);r.setEnd(node,m.index+2);const b=r.getBoundingClientRect();
      const x=b.left+b.width/2,y=b.top+b.height/2;
      document.elementFromPoint(x,y).dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,altKey:true,clientX:x,clientY:y,button:0}));
      return m[0];})()`);
    let found = 0;
    for (let nth = 0; nth < 6 && !found; nth++) {
      results.altWord = await altClick(nth);
      await until(`!!document.querySelector('[data-word-lookup-card]') && !document.querySelector('[data-word-lookup-card] .animate-spin')`, 200);
      found = await evaluate(`document.querySelectorAll('[data-word-lookup-result]').length`);
    }
    results.altResults = found;
    assert.ok(found > 0, 'Alt + click shows dictionary results for a word of the verses');
    results.cardDir = await evaluate(`getComputedStyle(document.querySelector('[data-word-lookup-card]')).direction`);
    assert.equal(results.cardDir, language === 'ar' ? 'rtl' : 'ltr');
    await shot('06-alt-click-card');
    await click('[data-word-lookup-add]');
    await until(`!!document.querySelector('[data-word-lookup-card] [role=status]:not(:has(.animate-spin))')`);
    results.addStatus = await evaluate(`document.querySelector('[data-word-lookup-card] [role=status]').textContent`);
    await click('[data-word-lookup-open-dictionary]');
    await until(`!!document.querySelector('[data-dictionary-lookup-modal] h2') && !document.querySelector('[data-word-lookup-card]')`);
    results.openedInWindow = await h2();
    // A plain click (no Alt) does nothing.
    await click('[data-dictionary-close]');
    await pause(300);
    await evaluate(`(()=>{const line=document.querySelector('[data-poetry-line]');const b=line.getBoundingClientRect();line.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:b.left+b.width/2,clientY:b.top+b.height/2}));})()`);
    await pause(300);
    results.plainClickNoCard = await evaluate(`!document.querySelector('[data-word-lookup-card]')`);
    assert.equal(results.plainClickNoCard, true);

    results.rendererErrors = errors.filter(line => !/Download the React DevTools|favicon|reminder check failed/iu.test(line));
    assert.deepEqual(results.rendererErrors, [], 'no renderer errors');
    fs.writeFileSync(path.join(evidence, `results-${language}.json`), JSON.stringify(results, null, 2));
    console.log(`[dictionary-features-live-${language}] passed`, JSON.stringify(results));
    app.exit(0);
  })().catch(error => {
    console.error(`[dictionary-features-live-${language}] FAILED`, error);
    try {
      fs.writeFileSync(path.join(evidence, `error-${language}.txt`), String(error && error.stack ? error.stack : error) + '\n' + JSON.stringify(errors, null, 2));
    } catch {
      /* ignore */
    }
    owner.webContents.capturePage().then(
      img => {
        fs.writeFileSync(path.join(evidence, `error-${language}.png`), img.toPNG());
        app.exit(1);
      },
      () => app.exit(1)
    );
  });
});

require('../../dist/main/index.js');
