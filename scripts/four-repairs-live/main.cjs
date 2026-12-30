// KEY-900, 902, 910, 911 live check: the hadiths of an ayah, the user's words on a hadith, the first list of poems and the filter by a list.
// Off-screen, a profile of its own that is deleted at the end. After build:main and build:renderer:
//   npx electron scripts/four-repairs-live/main.cjs en   (and ar)
// BAGLIB_POETRY_LIBRARY: an unpacked poetry library on this drive (it is linked, not copied). BAGLIB_SUNNAH_CORPUS: the hadith database.
const { app, ipcMain, shell } = require('electron');
const path = require('node:path'), fs = require('node:fs');
const root = path.resolve(__dirname, '../..'), lang = process.argv.includes('ar') ? 'ar' : 'en';
const profile = path.join(root, '.baglib-data', `four-repairs-live-${lang}-${process.pid}`), evidence = path.join(root, '.baglib-data', 'four-repairs-evidence');
for (const folder of [path.join(profile, 'partitions'), path.join(profile, 'sunnah'), evidence]) fs.mkdirSync(folder, { recursive: true });
require('../lib/live-cleanup.cjs')(profile);
fs.linkSync(process.env.BAGLIB_POETRY_LIBRARY, path.join(profile, 'partitions', 'bayan_poetry.sqlite'));
fs.writeFileSync(path.join(profile, 'sunnah', 'research-source.json'), JSON.stringify({ filename: process.env.BAGLIB_SUNNAH_CORPUS || path.join(root, 'tools/hadith-alignment/data/output/sunnah_merged_quranlab_v1.sqlite') }));
app.setPath('userData', profile); app.setAppPath(root);
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
Object.assign(process.env, { BAGLIB_RENDERER: 'export', BAGLIB_REGISTER_PROTOCOL: '0', BAGLIB_DATA_DIR: profile });
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 240_000).unref();
shell.openExternal = async () => {};
/** The numbers after the language say which parts to run; none, all of them. */
const parts = process.argv.filter(arg => /^9\d\d$/.test(arg)), want = part => !parts.length || parts.includes(part);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms)), failures = [];
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${lang}: ${name} ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`); if (!ok) failures.push(name); };
const letters = text => text.replace(/[\p{M}ـ]/gu, '').replace(/[أإآٱ]/gu, 'ا').replace(/ى/gu, 'ي').replace(/[^\p{L}\s]/gu, ' ').replace(/\s+/gu, ' ').trim();
let started = false;
app.on('browser-window-created', (_event, win) => {
  if (started) return;
  started = true;
  win.webContents.setAudioMuted(true);
  win.webContents.once('did-finish-load', () => run(win).catch(async error => { console.log('FAIL', lang, error.message); failures.push('error'); fs.writeFileSync(path.join(evidence, `fault-${lang}.png`), (await win.webContents.capturePage()).toPNG()); }).finally(() => { console.log(failures.length ? `FAILED ${lang}: ${failures.join('; ')}` : `ALL PASSED ${lang}`); app.exit(failures.length ? 1 : 0); }));
});
async function run(win) {
  const js = code => win.webContents.executeJavaScript(code, true).catch(error => { throw new Error(`${error.message}: ${code.slice(0, 200)}`); });
  const until = async (code, label, ms = 25_000) => { const end = Date.now() + ms; while (Date.now() < end) { const value = await js(code).catch(() => false); if (value) return value; await pause(60); } throw new Error(`timed out: ${label}\n${(await js('document.body.innerText')).slice(0, 500)}`); };
  const shot = async name => { win.webContents.invalidate(); await pause(350); fs.writeFileSync(path.join(evidence, `${name}-${lang}.png`), (await win.webContents.capturePage()).toPNG()); };
  const click = selector => js(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const set = (selector, value) => js(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.focus(); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value').set.call(e, ${JSON.stringify(value)}); e.dispatchEvent(new Event(e.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); })()`);
  const home = async () => { await win.loadURL('app://-/'); await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-nav-item=library]')`, 'the app'); await pause(500); };
  const goHadith = async ref => { await js(`window.dispatchEvent(new CustomEvent('baglib:sunnah-open', { detail: ${JSON.stringify(ref)} }))`); await until(`!!document.querySelector('[data-hadith-id="${ref.hadith}"]')`, 'the hadith ' + ref.hadith); };

  win.setContentSize(1400, 900); win.show();
  await until('!!window.electronAPI?.addBook && !!document.querySelector("[data-app-shell]")', 'the app');
  await js("window.electronAPI.settings.set('onboarding.v1', { seen: true })"); await js("window.electronAPI.settings.set('shell.navPinned.v1', true)");
  const OLD = 'baglib:sunnah:reflection:', words = '  تأمّل قديم في هذا الحديث — an old thought\nالسطر الثاني ';
  await js(`localStorage.setItem('baglib-lang', '${lang}'); localStorage.setItem('baglib-theme', 'light'); localStorage.setItem('${OLD}Bukhari:1:1', ${JSON.stringify(words)})`);
  await home();

  // KEY-902
  if (want('902')) {
    const AT = 'sunnah:Bukhari:1:Bukhari:1:1';
    await until(`localStorage.getItem('${OLD}Bukhari:1:1') === null`, 'the old words are moved');
    const list = target => js(`window.electronAPI.commentary.list(${JSON.stringify(target)})`);
    check('the old words are in the library, letter for letter', (await list(AT)).map(entry => entry.text).join('|') === words);
    await click('[data-nav-item=sunnah]'); await until("!!document.querySelector('[data-hadith-id]')", 'the hadiths', 60_000);
    const SAY = await js(`[...document.querySelectorAll('[data-hadith-id] button')].map(b => b.textContent.trim()).find(text => ['My comments and reflections', 'تعليقاتي وتأملاتي الشخصية'].includes(text)) ?? ''`);
    check('the button of the words is in this language', SAY === (lang === 'ar' ? 'تعليقاتي وتأملاتي الشخصية' : 'My comments and reflections'), SAY);
    const box = async ref => { await goHadith(ref); await js(`[...document.querySelectorAll('[data-hadith-id="${ref.hadith}"] button')].find(b => b.textContent.trim() === ${JSON.stringify(SAY)}).click()`); await until("(() => { const e = document.querySelector('[data-hadith-reflection]'); return e && !e.readOnly; })()", 'the box'); await pause(300); };
    await box({ collection: 'Bukhari', chapter: 1, hadith: 'Bukhari:1:1' });
    check('the old words stand in the box', await js("document.querySelector('[data-hadith-reflection]').value") === words);
    await box({ collection: 'Bukhari', chapter: 1, hadith: 'Bukhari:1:2' });
    check('the next hadith has none', await js("document.querySelector('[data-hadith-reflection]').value") === '');
    const mine = 'كيف كان بدء الوحي؟ my new thought';
    await set('[data-hadith-reflection]', mine);
    await until("!!document.querySelector('[data-hadith-reflection-status]')", 'it says that it is kept');
    await shot('902-kept');
    check('what is written is in the library', (await list('sunnah:Bukhari:1:Bukhari:1:2'))[0]?.text === mine, await js("document.querySelector('[data-hadith-reflection-status]').textContent"));
    check('nothing is written to the old store', await js(`Object.keys(localStorage).filter(key => key.startsWith('${OLD}')).length`) === 0);
    await set('[data-hadith-reflection]', mine + ' +'); // Left at once, before the pause.
    await box({ collection: 'Bukhari', chapter: 1, hadith: 'Bukhari:1:1' });
    await box({ collection: 'Bukhari', chapter: 1, hadith: 'Bukhari:1:2' });
    check('leaving at once keeps the last letter', await js("document.querySelector('[data-hadith-reflection]').value") === mine + ' +');
    check('and it is one note, not several', (await list('sunnah:Bukhari:1:Bukhari:1:2')).length === 1);
    check('the search of comments finds it', (await js("window.electronAPI.commentary.search('بدء الوحي')")).length === 1);
    await click('[data-nav-item=notes]'); await until("document.body.innerText.includes('my new thought') || document.body.innerText.includes('بدء الوحي')", 'the note in Notes');
    await shot('902-notes');
    const place = (await js('window.electronAPI.knowledge.getAll()')).find(item => (item.noteContent ?? '').includes('my new thought'))?.location;
    check('Notes has it on the hadith', place === 'commentary:sunnah:Bukhari:1:Bukhari:1:2:reflection', place ?? 'none');
    await js(`[...document.querySelectorAll('button, a')].filter(e => /(Bukhari|البخار[يى])[^0-9٠-٩]{0,8}[2٢]/u.test(e.textContent) && !e.closest('[data-notes-list-pane]')).at(-1).click()`);
    await until("!!document.querySelector('[data-hadith-id=\"Bukhari:1:2\"]')", 'the hadith of the note');
    check('Notes leads back to the hadith', true);
    await home(); await click('[data-nav-item=sunnah]'); await until("!!document.querySelector('[data-hadith-id]')", 'the hadiths');
    await box({ collection: 'Bukhari', chapter: 1, hadith: 'Bukhari:1:2' });
    check('it is there after a new start', await js("document.querySelector('[data-hadith-reflection]').value") === mine + ' +');
    await set('[data-hadith-reflection]', ''); await js("document.querySelector('[data-hadith-reflection]').dispatchEvent(new FocusEvent('focusout', { bubbles: true }))"); await pause(900);
    check('an emptied box takes its note away', (await list('sunnah:Bukhari:1:Bukhari:1:2')).length === 0);
  }

  // KEY-910
  if (want('910')) {
    await js("window.__asked = performance.now()");
    const before = Date.now(); await click('[data-nav-item=bayan]');
    await until("document.querySelectorAll('[data-bayan-poem]').length >= 40", 'the first poems', 40_000);
    const took = Date.now() - before;
    check('the first list of 254,630 poems is there within two seconds', took < 2000, took + ' ms');
    await shot('910-first');
    const handlers = ipcMain._invokeHandlers, real = handlers.get('poetry:search');
    for (const [answer, name] of [['poetry-slow', 'slow'], ['poetry-failed', 'failed']]) {
      handlers.set('poetry:search', async () => ({ ok: false, error: answer }));
      await click('[data-bayan-filter-open]'); await until("document.querySelector('[data-bayan-filter=era]')?.options.length > 1", 'the ages', 60_000); await set('[data-bayan-filter=era]', await js("document.querySelector('[data-bayan-filter=era]').options[1].value"));
      const said = await until("document.querySelector('[data-bayan-fault]')?.innerText", 'the message');
      check(`a ${name} answer says so and does not speak of installing`, await js(`document.querySelector('[data-bayan-fault]').dataset.bayanFault`) === name && !/install|تثبيت|مثبت/iu.test(said), said.replace(/\s+/gu, ' '));
      await js("document.querySelector('[data-bayan-filters]') && document.querySelector('[data-bayan-filter-open]').click()");
      await shot('910-' + name);
      handlers.set('poetry:search', real);
      await click('[data-bayan-retry]'); await until("!document.querySelector('[data-bayan-fault]') && document.querySelectorAll('[data-bayan-poem]').length > 0", 'the poems again');
      await js("[...document.querySelectorAll('[data-bayan-chip]')].forEach(e => e.click())"); await pause(600);
    }
  }

  // KEY-911: poems from far behind the first page, more than a page of them.
  if (want('911')) {
    const far = Array.from({ length: 60 }, (_, index) => 90_000 + index * 2_500), poems = [];
    for (const id of far) { const found = await js(`window.electronAPI.poetry.detail(${id})`); if (found.ok && found.data) poems.push({ id, title: found.data.title || found.data.poet_name, era: found.data.era }); }
    const made = await js("window.electronAPI.personalLists.invoke('create', 'My far poems')"), listId = made.data.id ?? made.data;
    const added = await js(`window.electronAPI.personalLists.invoke('add-many', ${JSON.stringify(listId)}, ${JSON.stringify(poems.map(poem => ({ itemKind: 'poem', itemRef: `poetry:ashaar:${poem.id}:0:0`, label: poem.title })))})`);
      check('sixty far poems are in a list', added.ok && poems.length > 50, poems.length + ' ' + JSON.stringify(added).slice(0, 100));
    await home(); await click('[data-nav-item=bayan]'); await until("document.querySelectorAll('[data-bayan-poem]').length >= 40", 'the poems');
    const titles = () => js("[...document.querySelectorAll('[data-bayan-poem]')].map(e => e.textContent.trim())");
    const everything = await titles();
    await click('[data-bayan-filter-open]'); await until("!!document.querySelector('[data-bayan-filter=list]')", 'the filter by a list');
    await set('[data-bayan-filter=list]', listId); await until("document.querySelectorAll('[data-bayan-poem]').length === 40", 'forty of the list');
    await pause(500); await click('[data-bayan-filter-open]');
    const first = await titles(), names = new Set(poems.map(poem => poem.title.trim()));
    check('the list shows its poems, not an empty page', first.length === 40 && first.every(title => names.has(title)) && first[0] !== everything[0], first.slice(0, 2));
    await shot('911-list');
    await js("[...document.querySelectorAll('[data-bayan-poem]')].at(-1).closest('[aria-busy]').querySelector(':scope > :last-child > button:last-child').click()");
    await until(`document.querySelectorAll('[data-bayan-poem]').length === ${poems.length - 40}`, 'the rest of the list');
    const second = await titles();
    check('the next page has the rest', second.every(title => names.has(title)), second.length + '');
    await click('[data-bayan-filter-open]'); await until("document.querySelector('[data-bayan-filter=era]')?.options.length > 1", 'the ages', 60_000);
    const era = await js("[...document.querySelector('[data-bayan-filter=era]').options].map(o => o.value).filter(Boolean)"), counted = {};
    for (const poem of poems) if (poem.era) counted[poem.era] = (counted[poem.era] ?? 0) + 1;
    const some = era.find(value => counted[value] > 0 && counted[value] < 40), none = era.find(value => !counted[value]);
    if (some) { await set('[data-bayan-filter=era]', some); await until(`document.querySelectorAll('[data-bayan-poem]').length === ${counted[some]}`, 'the list and an age'); check('a list and an age together', true, `${some}: ${counted[some]}`); }
    if (none) { await set('[data-bayan-filter=era]', none); await until("document.querySelectorAll('[data-bayan-poem]').length === 0 && document.querySelector('[role=status]')", 'nothing in both'); check('a list with nothing of that age says so', true, none); }
    }

  // KEY-900
  if (want('900')) {
    const cases = [['2:6', 0, ''], ['2:255', 3, 'الله لا اله الا هو'], ['112:1', 3, 'قل هو الله احد'], ['1:1', 3, 'بسم الله الرحمن الرحيم'], ['3:102', 3, 'يا ايها الذين امنوا اتقوا'], ['36:1', 1, 'يس']];
    await click('[data-nav-item=quran]'); await until("!!document.querySelector('[data-quran-reader]')", 'the Quran', 60_000);
    // A new profile installs its texts of the Quran first; the page is drawn again with each of them.
    for (let same = 0, count = -1, tries = 0; same < 8 && tries < 90; tries++) { const now = (await js('window.electronAPI.quran.readerCatalog()')).data?.sources.length ?? 0; same = now && now === count ? same + 1 : 0; count = now; await pause(1000); }
    await home(); await click('[data-nav-item=quran]'); await until("!!document.querySelector('[data-quran-mode=verse]')", 'the Quran again'); await pause(1500);
    await click('[data-quran-mode="verse"]');
    const verses = async number => {
      const ayah = number.split(':')[1];
      await until("!!document.querySelector('[data-quran-bar-search]')", 'the search of the Quran'); await set('[data-quran-bar-search]', number); await until("!!document.querySelector('[data-quran-bar-result=reference]')", 'the place ' + number);
      await click('[data-quran-bar-result=reference]');
      await until(`!!document.querySelector('article[data-verse="${ayah}"][aria-label$=" ${number}"] [data-quran-word="1"]')`, 'the ayah ' + number); await pause(400);
      await click(`article[data-verse="${ayah}"][aria-label$=" ${number}"] [data-quran-word="1"]`); await until("!!document.querySelector('[data-verse-window-tab=\"hadith\"]')", 'its window');
      await click('[data-verse-window-tab="topics"]'); await click('[data-verse-window-tab="hadith"]');
      await until("!!document.querySelector('[data-ayah-words], [data-ayah-hadith-none]')", 'its hadiths ' + number);
      return js("({ marked: [...document.querySelectorAll('[data-ayah-words]')].map(e => e.textContent), note: document.querySelector('[data-ayah-hadith-note]')?.textContent ?? '', none: document.querySelector('[data-ayah-hadith-none]')?.textContent ?? '' })");
    };
    const close = async () => { win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); await pause(400); };
    for (const [number, least, said] of cases) {
      const found = await verses(number);
      check(`the hadiths of ${number}`, found.marked.length >= least && (least > 0 || (found.marked.length === 0 && !!found.none)) && found.marked.every(text => letters(text).startsWith(said)), `${found.marked.length} · ${found.none || found.note}`);
      if (['2:6', '2:255', '36:1'].includes(number)) await shot('900-' + number.replace(':', '-'));
      await close();
    }
    await js("window.electronAPI.settings.set('quran.reading.profile.v1', 'warsh')");
    await home(); await click('[data-nav-item=quran]'); await until("document.querySelector('[data-quran-reader]')?.dataset.quranProfile === 'warsh'", 'the Quran in Warsh', 60_000); await pause(1500);
    await click('[data-quran-mode="verse"]');
    for (const [number, least, said] of [['1:1', 4, 'الحمد لله رب العالمين'], ['112:1', 4, 'قل هو الله احد'], ['2:5', 0, '']]) {
      const found = await verses(number);
      check(`the hadiths of ${number} in Warsh`, found.marked.length >= least && (least > 0 || !!found.none) && found.marked.every(text => letters(text).startsWith(said)), `${found.marked.length} · ${found.none || found.note}`);
      if (number === '1:1') await shot('900-warsh');
      await close();
    }
  }
}

require(path.join(root, require(path.join(root, 'package.json')).main));
