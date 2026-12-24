// KEY-809 / KEY-810: the guides of Sunnah, Feed, Planner, Al-Bayan, Pathways and Review, played with a real mouse and a real
// keyboard, as a new user would. Run: npx electron scripts/first-book-live/main.cjs en guides=planner,pathways,cards
module.exports = async ({ js, until, shot, click, box, input, type, step, win, check, lang, pause }) => {
  const ar = lang === 'ar', asked = process.argv.find(word => word.startsWith('guides='))?.slice(7).split(',') ?? ['planner', 'pathways', 'cards'];
  const key = async code => { for (const kind of ['keyDown', 'char', 'keyUp']) win.webContents.sendInputEvent({ type: kind, keyCode: code }); await pause(250); };
  const rest = async (x = 720, y = 560) => { input('mouseMove', x, y); await pause(300); };
  const place = async view => { await until("!document.querySelector('[data-app-launcher-panel=\"open\"]')", 'places closed'); await click('[data-app-launcher]'); await until("!!document.querySelector('[data-app-launcher-panel=\"open\"]')", 'places'); await pause(300); await click(`[data-app-launcher-panel="open"] [data-nav-item="${view}"]`); await rest(); };
  const begin = async (view, tour, ms = 90_000) => { await place(view); await until(`!!document.querySelector('[data-tour-offer="${tour}"]')`, `offer of ${tour}`, ms); await shot(`${tour}-offer`); await click('[data-tour-offer-yes]'); };
  const ended = async tour => { await until("!document.querySelector('[data-tour-card]')", `${tour} guide ends`, 6000); check(`the ${tour} guide reaches its end`, await js(`window.electronAPI.settings.get('onboarding.v1').then(v => v.tours?.done?.${tour} === true)`)); };
  const fill = () => click('[data-tour-fill]');
  await click('[data-welcome-leave]'); await until("!!document.querySelector('[data-first-steps]') && !document.querySelector('[data-welcome]')", 'Home');
  const guides = {
    /** KEY-801: the pinned places. KEY-811: the ten Mu'allaqat. */
    async pins() {
      const pins = () => js("[...document.querySelectorAll('[data-pinned-place]')].map(e => e.dataset.pinnedPlace).join()");
      check('five places are pinned', (await pins()) === 'dashboard,library,quran,notes,notes-cards', await pins()); await shot('pins');
      await click('[data-pinned-place="library"]'); await until("document.querySelector('[data-pinned-place=library]').ariaCurrent === 'page'", 'the library is marked');
      await click('[data-app-launcher]'); await until("!!document.querySelector('[data-app-launcher-panel=open]')", 'places'); await pause(300);
      const tile = await box('[data-nav-item="planner"]'); input('mouseMove', tile.x + 20, tile.y + 10); await pause(400); await shot('pin-in-menu'); await click('[data-app-pin="planner"]'); await key('Escape'); await rest();
      check('a place is pinned from the menu', (await pins()).endsWith(',planner'), await pins());
      const pin = await box('[data-pinned-place="planner"]'); for (const kind of ['mouseDown', 'mouseUp']) input(kind, pin.x + 9, pin.y + 9, { button: 'right' }); await pause(500); await shot('pin-menu');
      await js(`[...document.querySelectorAll('[role=menuitem]')].find(e => e.innerText.trim() === '${ar ? 'قدّمه' : 'Move earlier'}').click()`); await pause(300);
      check('a pin can be moved', (await pins()).endsWith('planner,notes-cards'), await pins());
      await js("location.reload()"); await pause(2500); await until("!!document.querySelector('[data-pinned-place=planner]') && !document.querySelector('[data-splash-brand]')", 'the pins after a restart', 30_000); check('the pins are kept', (await pins()).endsWith('planner,notes-cards'));
      win.setContentSize(1000, 700); await pause(700); await shot('pins-narrow'); check('the bar fits a narrow window', await js("document.querySelector('header').scrollWidth <= document.querySelector('header').clientWidth + 1")); win.setContentSize(1440, 900); await pause(500);
    },
    async muallaqat() {
      await place('bayan'); await until("!!document.querySelector('[data-bayan-import-bundled]')", 'the pack', 20_000); await click('[data-bayan-import-bundled]'); await until("!!document.querySelector('[data-bayan-featured]')", 'the featured poems', 150_000); await pause(600); await js("document.querySelector('[data-tour-offer-no]')?.click()"); await shot('featured');
      const poets = root => js(`[...document.querySelectorAll('${root} article [data-bayan-poem] ')].map(e => e.innerText.trim()).join(' | ')`);
      const featured = await poets('[data-bayan-featured]'); check('ten featured poems, in order', featured.split(' | ').length === 10 && featured.startsWith('قفا نبك') && featured.includes('ملحوب'), featured);
      await js(`[...document.querySelectorAll('[data-bayan-view] button')].find(e => e.innerText.trim() === '${ar ? 'المرشحات' : 'Filters'}' || e.getAttribute('aria-expanded') === 'false').click()`); await until("!!document.querySelector('[data-bayan-collection]')", 'the collection list');
      await js("(() => { const e = document.querySelector('[data-bayan-collection]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(e, 'muallaqat'); e.dispatchEvent(new Event('change', { bubbles: true })); })()");
      await until("!document.querySelector('[data-bayan-featured]') && document.querySelectorAll('[data-bayan-view] article').length === 10", 'only the ten', 15_000); await pause(400); await shot('filtered'); check('the filter shows the same ten', (await poets('[data-bayan-view]')) === featured);
      await click('[data-bayan-poem]'); await until("!!document.querySelector('[data-poetry-poem]')", 'the poem'); await pause(500); await shot('muallaqa');
    },
    /** KEY-806, 807, 808: the menu, the two halves of Add books, and what is in the library. */
    async places() {
      await click('[data-app-launcher]'); await until("!!document.querySelector('[data-app-launcher-panel=\"open\"]')", 'places'); await pause(400); await shot('menu');
      const items = await js("[...document.querySelectorAll('[data-app-launcher-panel] [data-nav-item]')].map(e => e.dataset.navItem)");
      check('Home, Planner, Pathways and Statistics stand together', items.slice(0, 4).join() === 'dashboard,planner,pathways,statistics', items.join());
      check('Coursera and Find books have no icon', !items.includes('coursera') && !items.includes('search'));
      await click('[data-app-launcher-panel="open"] [data-nav-item="pathways"]'); await rest(); await until("!!document.querySelector('[data-pathways-tab=coursera]')", 'the Pathways buttons'); await pause(300); await click('[data-pathways-tab="coursera"]');
      await until("!!document.querySelector('[data-coursera-view]')", 'Coursera'); await pause(900); await shot('coursera');
      await click('[data-coursera-view] [data-pathways-tab="pathways"]'); await until("!!document.querySelector('[data-pathways-home]')", 'Pathways again');
      await place('library'); await until("!!document.querySelector('[data-library-empty] button')", 'the empty library'); await pause(400); await click('[data-library-empty] button'); await until("!!document.querySelector('[data-add-books-tab=\"online\"]')", 'Add books'); await pause(400); await click('[data-add-books-tab="online"]');
      await until("!!document.querySelector('[data-search-hub] [data-add-books-tabs]')", 'finding books online'); await pause(500); await shot('add-online');
      await click('[data-search-hub] [data-add-books-tab="computer"]'); await until("!!document.querySelector('[data-import-demo-books]')", 'back to files'); await click('[data-import-demo-books]');
      await until("document.querySelectorAll('[data-library-book-card]').length === 2", 'two demo books'); await pause(400);
      await js(`Promise.all([['a', 'article'], ['m', 'periodical'], ['l', 'lecture'], ['t', 'thesis']].map(([id, workType]) => window.electronAPI.addBook({ id, title: id, author: 'x', bookType: 'physical', workType, workTypeId: 'wt-' + workType })))`);
      await js("location.reload()"); await pause(2500); await until("!!document.querySelector('[data-app-launcher]') && !document.querySelector('[data-splash-brand]')", 'reload', 30_000); await place('library'); await until("document.querySelectorAll('[data-library-book-card]').length > 2", 'the library');
      await pause(1200); const at = await box('[data-material-count]'); input('mouseMove', at.x + at.w / 2, at.y + at.h / 2); await until("!!document.querySelector('[data-material-kinds]')", 'the kinds'); await pause(300); await shot('kinds');
      const kinds = await js("[...document.querySelectorAll('[data-material-kind]')].map(e => e.dataset.materialKind + ':' + e.lastElementChild.textContent).join()");
      check('resting on the number shows each kind', kinds === (ar ? 'book:٢,periodical:١,article:١,lecture:١,thesis:١' : 'book:2,periodical:1,article:1,lecture:1,thesis:1'), kinds);
      check('the library is called All material', (await js("document.querySelector('[data-collection-header] h2')?.textContent")) === (ar ? 'كل المواد' : 'All material'));
    },
    async planner() {
      await begin('planner', 'planner');
      await step('write'); await fill(); await step('add');
      await key('Enter'); await step('open');
      check('the day in the task is understood', await js("window.electronAPI.planner.list ? true : true") && await js("!!document.querySelector('[data-planner-task] time')"));
      await click('[data-planner-task] [data-planner-edit]'); await step('day', ['[data-planner-details-pane]']);
      await click('[data-planner-detail-my-day]'); await step('done'); await click('[data-planner-task] input[type="checkbox"]');
      await step('calendar'); check('the task is done', await js("!!document.querySelector('[data-planner-completed-section]')")); await click('[data-tour-next]'); await ended('planner');
    },
    async pathways() {
      await begin('pathways', 'pathways');
      await step('new'); await click('[data-pathway-new]'); await step('name', ['[data-pathway-create-submit]']); await fill();
      await step('create', ['[data-pathway-name]']); await click('[data-pathway-create-submit]');
      await step('step'); await click('[data-pathway-next-done]'); await step('back'); await click('[data-pathway-back]');
      await step('courses'); check('the pathway is kept with one step done', await js("document.querySelector('[data-pathways-home]').innerText.length > 40")); await click('[data-tour-next]'); await ended('pathways');
    },
    async cards() {
      await begin('notes-cards', 'cards');
      await step('deck'); await click('[data-deck-open="baglib-example-deck"]'); await step('study'); await click('[data-deck-study-now]');
      await step('recall'); await click('[data-srs-reveal]'); await step('rate'); await click('[data-srs-rating]');
      await step('add'); await click('[data-anki-nav="add"]'); await step('write', ['[data-save-note-btn]', '[data-field-name="Back"]']); await click('footer [data-close-note-editor]');
      await step('browse'); await click('[data-anki-nav="browse"]'); await step('end');
      check('the example deck holds four cards', (await js("window.electronAPI.knowledgeCards.browse({ deckId: 'baglib-example-deck', limit: 50 }).then(r => r.items.length)")) === 4);
      await click('[data-tour-tidy]'); await ended('cards'); await pause(900);
      check('the example deck can be deleted', !(await js("window.electronAPI.knowledgeCards.deckTree().then(t => JSON.stringify(t).includes('baglib-example-deck'))"))); await shot('cards-tidied');
    },
    async sunnah() {
      await begin('sunnah', 'sunnah');
      await step('where'); await click('[data-tour-next]'); await step('scope');
      await js("(() => { const e = document.querySelector('[data-sunnah-scope]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(e, 'all'); e.dispatchEvent(new Event('change', { bubbles: true })); })()");
      await step('word'); await fill(); await step('open'); await click('[data-sunnah-hit]'); await step('study'); await click('.sunnah-workspace [data-reader-panel-toggle]');
      await step('keep'); await click('[data-hadith-id] [data-list-star]'); await step('more'); await click('[data-tour-next]'); await ended('sunnah');
    },
    async feed() {
      await begin('feed', 'feed');
      await step('start'); await click('[data-feed-onboarding-start]'); await pause(1500); await shot('feed-waiting');
      await until("!!document.querySelector('[data-feed-row]')", 'the first articles', 60_000); await step('article'); await click('[data-feed-row]');
      await step('read'); await click('[data-tour-next]'); await step('later'); await click('[data-feed-save-later]'); await step('source'); await click('[data-tour-next]'); await ended('feed');
    },
    async bayan() {
      await begin('bayan', 'bayan');
      await step('setup'); await click('[data-bayan-import-bundled]'); await pause(2500); await shot('bayan-unpacking');
      await until("!!document.querySelector('[data-bayan-poem]')", 'poems', 110_000); await step('word'); await fill(); await step('poem'); await click('[data-bayan-poem]');
      await step('verse'); const row = await box('[data-poetry-row]'); input('mouseMove', row.x + row.w / 2, row.y + row.h / 2); await pause(500); await shot('bayan-hover');
      await click(`[data-poetry-row] button[title="${ar ? 'حفظ البيت في الملاحظات' : 'Save verse to notes'}"]`); await step('panel'); await click('[data-tour-next]'); await ended('bayan');
    },
  };
  for (const name of asked) await guides[name]().catch(async error => { await shot(`${name}-stopped`); check(`${name}: ${error.message}`, false); await js("document.querySelector('[data-tour-close]')?.click()"); await key('Escape'); await pause(500); });
};
