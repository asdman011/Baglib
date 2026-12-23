// The demo tour: one recording per chapter. Usage: node scripts/demo-video/tour.mjs [chapter ...]
// Needs the seeded demo app running (seed.mjs). Writes frames to .baglib-data/demo-video/scenes/<chapter>/.
import fs from 'node:fs';
import path from 'node:path';
import { connect, pause, Recorder, targets, VIEW } from './lib.mjs';

const port = Number(process.env.DEMO_PORT || 9391);
const out = path.resolve('.baglib-data/demo-video/scenes');
const main = t => t.url.startsWith('app://') && !/widget=/.test(t.url);
let page, rec;

const read = text => 1100 + text.length * 42; // time to read a label
const attempt = async (what, run) => { try { return await run(); } catch (error) { rec.failures.push(`${what}: ${error.message}`); console.log(`  ! ${what}: ${error.message}`); await page.unbox(); } };
/** Point at one option, show what it does, and optionally use it. */
const opt = (q, title, text, { click = false, after = 1000, nth = 0, pad = 6, at } = {}) => attempt(title, async () => {
  if (!at) await page.hover(q, { nth, ms: 200 });
  await page.box(at || q, title, text, { nth, pad });
  await pause(read(title + text));
  await page.unbox();
  if (click) await page.click(q, { nth, after });
});
const area = (q, title, text, more = {}) => attempt(title, async () => { const r = await page.rect(Array.isArray(q) ? q[0] : q); if (!r) throw new Error(`not found: ${q}`); await page.moveTo(Math.min(VIEW.width - 10, r.x + r.w / 2), Math.min(VIEW.height - 20, Math.max(20, r.y + Math.min(r.h / 2, 260)))); await page.box(q, title, text, more); await pause(read(title + text)); await page.unbox(); });
const click = (q, more) => attempt(`click ${q}`, () => page.click(q, more));
const type = text => attempt('type', () => page.type(text));
const say = text => rec.say(text);
const screen = (title, text) => rec.screen(title, text);
const closeAny = async () => { await page.escape(); await pause(400); };
const go = async id => { await attempt(`open ${id}`, async () => { await page.click('[data-app-launcher]', { after: 600 }); await page.click(`[data-nav-item="${id}"]`, { after: 2200 }); }); };
const jump = async id => { await page.evaluate("document.querySelector('[data-app-launcher]').click()"); await page.until(`!!document.querySelector('[data-nav-item="${id}"]')`, 5000); await page.evaluate(`document.querySelector('[data-nav-item="${id}"]').click()`); await pause(2000); };
const card = async (title, text, ms = 3200) => { await page.evaluate(`window.__demo.card(${JSON.stringify(title)}, ${JSON.stringify(text)})`); await pause(ms); await page.evaluate('window.__demo.card()'); await pause(600); };
const openBook = async search => {
  await click('[data-simple-search-input]', { after: 200 }); await type(search); await pause(1200);
  await attempt('open book', async () => { await page.hover('[data-library-book-card]'); await page.click('[data-library-book-card] >> [data-card-read-button]', { after: 5000 }); });
};
const tidyReader = async () => { for (const q of ['button[aria-label="Close the side note"]', 'button[aria-label="Close panel"]']) if (await page.has(q)) await click(q, { after: 700 }); };
const debug = async name => { fs.writeFileSync(path.join(rec.directory, `${name}.txt`), await page.dump()); };
/** A line of text on the open PDF page, for selecting with the mouse. */
const line = words => page.evaluate(`(() => { const all = [...document.querySelectorAll('.textLayer span')].filter(s => s.children.length === 0 && s.textContent.includes(${JSON.stringify(words)})).map(s => s.getBoundingClientRect()).filter(r => r.top > 100 && r.bottom < innerHeight - 90); const r = all[0]; return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null; })()`);
const select = words => attempt('select text', async () => { let r = null; for (let i = 0; i < 12 && !(r = await line(words)); i++) await pause(400); if (!r) throw new Error('text not on the page'); const drag = async () => { await page.drag(r.x + 3, r.y + r.h / 2, r.x + r.w - 3, r.y + r.h / 2); await pause(1100); }; await drag(); if (!await page.has('[data-selection-comment]')) await drag(); if (!await page.has('[data-selection-comment]')) throw new Error('no selection bar'); });

const chapters = {
  async '01-welcome'() {
    await page.evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: false })");
    await page.evaluate('location.reload()').catch(() => {}); await pause(4500);
    await page.evaluate("window.__demo.card('BagLib', 'A tour of every screen: what each one is for, and what its options do.')");
    return async () => {
      screen('Welcome', 'The first start: a short guide shows new users what BagLib is for');
      await pause(4200); await page.evaluate('window.__demo.card()'); await pause(900);
      say('BagLib is a home for your books, notes, cards, Quran, Sunnah and poetry, all on your own computer.');
      await area('[role=dialog]', 'Welcome guide', 'Opens once, the first time BagLib starts. You can open it again from Settings.');
      await opt('[data-guide-skip]', 'Skip guide', 'Go straight to the app.');
      await opt('[data-guide-next]', 'Get started', 'Walk through the guide, one step at a time.', { click: true, after: 2600 });
      const shown = [];
      const steps = { 'Language': 'Choose English or Arabic, and light or dark.', 'Library folder': 'Pick the folder your books are in. The files stay where they are.', 'Import first books': 'Bring your books in now, or do it later.', 'Your day': 'Read, highlight, then review: the daily rhythm of BagLib.', 'Read and keep': 'Highlight a line and turn it into a review card.', 'Remember': 'Cards return at growing intervals, so you do not forget.' };
      for (let i = 0; i < 7; i++) if (await page.has('[data-guide-next]')) {
        const step = await page.evaluate("[...document.querySelectorAll('[role=dialog] h2, [role=dialog] h3')].map(h => h.textContent.trim()).filter(t => !/Welcome/.test(t))[0] || ''");
        if (steps[step] && !shown.includes(step)) { shown.push(step); await area('[role=dialog]', step, steps[step]); }
        await click('[data-guide-next]', { after: 2600 });
      }
      await debug('end');
      if (await page.has('[data-guide-skip]')) await click('[data-guide-skip]');
      await page.evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true, guides: { library: true, reader: true, notes: true, cards: true, sunnah: true } })");
      await pause(800);
    };
  },
  async '02-getting-around'() {
    await jump('dashboard');
    return async () => {
      await card('Getting around', 'The bar at the top is the same on every screen');
      screen('The top bar', 'Moves you between screens and holds the tools you need everywhere');
      say('Everything starts from the Apps button.');
      await opt('[data-app-launcher]', 'Apps', 'Opens the list of every screen in BagLib.', { click: true });
      await area('[data-nav-item=dashboard]', 'Home', 'Dashboard, Planner and Statistics.', { pad: 10 });
      await area('[data-nav-item=library]', 'Library', 'Your books, Feed, Categories and Lectures.', { pad: 10 });
      await area('[data-nav-item=quran]', 'Islamic studies', 'Quran, Sunnah and Al-Bayan poetry.', { pad: 10 });
      await area('[data-nav-item=notes]', 'Notes and research', 'Notes, the editor, cards, pathways and courses.', { pad: 10 });
      await closeAny();
      say('Search, tabs and display controls.');
      await opt('button[aria-label^="Search books and notes"]', 'Search', 'Finds books, notes and pages from any screen. Shortcut: Ctrl+K.', { click: true });
      await type('lyrics'); await pause(2200); await debug('palette'); await closeAny(); await closeAny();
      await opt('[data-tab-view=dashboard]', 'Tabs', 'Each screen or book can have its own tab, like in a browser.');
      await opt('[data-tab-new]', 'New tab', 'Opens another tab, so you can keep a book and your notes open together.', { click: true, after: 1600 });
      await pause(700); await debug('newtab'); await page.key('w', 'KeyW', 87, 2); await pause(900);
      await opt('[data-titlebar-tabs-toggle]', 'Keep the tabs bar shown', 'Pins the tabs under the top bar, or tucks them away.');
      await opt('button[aria-label^="Zen Mode"]', 'Zen mode', 'Hides everything except what you are reading or writing.');
      await opt('[data-titlebar-full-screen]', 'Full screen', 'Fills the whole monitor.');
      await opt('button[aria-label="Toggle Language"]', 'Language', 'Switches the whole app between English and Arabic.');
      await opt('button[aria-label^="Toggle Theme"]', 'Theme', 'Switches between light and dark.', { click: true, after: 2200 });
      await click('button[aria-label^="Toggle Theme"]', { after: 1200 });
    };
  },
  async '03-today'() {
    await jump('planner');
    return async () => {
      await card('Today', 'Your day at a glance');
      screen('Dashboard', 'Your day at a glance: prayer, hadith, Quran, books and cards in one place');
      await go('dashboard');
      await area('h1', 'Greeting and date', 'Today’s date in both the Gregorian and Hijri calendars.', { pad: 14 });
      await opt('[data-dashboard-add-book]', 'Add book', 'Adds a new book to your library from here.');
      await opt('[data-dashboard-more-menu] >> summary', 'More', 'The other tools of this screen.', { click: true, after: 900 });
      await opt('[data-dashboard-snooze-btn]', 'Prayer snooze', 'Quiets prayer alerts for a while.');
      await opt('~Companion Widget', 'Companion widget', 'A small helper window that stays with you while you work.');
      await opt('~Desktop Mini-Overlay', 'Desktop mini-overlay', 'Keeps a small prayer window on top of other programs.');
      await opt('[data-screen-settings-entry=today]', 'Settings for this screen', 'Chooses what this screen shows. Most screens have this button.');
      await click('[data-dashboard-more-menu] >> summary', { after: 700 });
      await area('h2 >> text=Next prayer', 'Next prayer', 'The next prayer time for your city, with a countdown.', { pad: 14 });
      await area('h2 >> text=Hadith of today', 'Hadith of today', 'A new hadith every day, with its explanation.', { pad: 14 });
      await opt('[data-today-hadith-open]', 'Open in Sunnah', 'Reads this hadith in its book, with the chain and commentary.');
      await opt('[data-dashboard-quran-open]', 'Open Quran', 'Continues from the page where you stopped.');
      await opt('[data-today-book-open]', 'Continue reading', 'Opens the book at your last page.');
      await opt('[data-today-books-more]', 'More books', 'Shows the other books you are reading.', { click: true, after: 1600 });
      await opt('[data-today-cards-start]', 'Start review', 'Reviews the cards that are due today.');
      say('Scrolling down shows the rest of the day.');
      await page.moveTo(760, 500); await page.scroll(700); await pause(1800); await page.scroll(700); await pause(1800); await page.scroll(-1500);
    };
  },
  async '04-planner'() {
    await jump('dashboard');
    return async () => {
      await card('Planner', 'Tasks, steps, reminders and a calendar');
      screen('Planner', 'Plan your study and tasks: lists, due dates, reminders and a calendar');
      await go('planner');
      await opt('[data-planner-my-day]', 'My Day', 'Only the tasks you chose for today.', { click: true });
      await opt('[data-planner-all]', 'All tasks', 'Every open task from every list.', { click: true });
      say('Adding a task is one line and Enter.');
      await opt('[data-planner-quick-title]', 'Add a task', 'Type a title and press Enter.', { click: true, after: 300 });
      await type('Compare two sonnets'); await pause(400); await page.key('Enter', 'Enter', 13); await pause(1500);
      await opt('[data-planner-star]', 'Important', 'Stars a task so it stands out.', { click: true });
      say('Clicking a task opens its details.');
      await click('~Read ten pages');
      await opt('[data-planner-add-step]', 'Steps', 'Breaks a task into small steps you can tick off.', { click: true, after: 200 });
      await type('Pages 20 to 25'); await page.key('Enter', 'Enter', 13); await pause(900);
      await opt('[data-planner-detail-my-day]', 'My Day', 'Adds the task to today, or removes it.');
      await opt('[data-planner-detail-reminder]', 'Reminder', 'Notifies you at a chosen time.');
      await opt('[data-planner-detail-due]', 'Due date', 'Shows the task on that day in the calendar.');
      await opt('[data-planner-detail-description]', 'Details', 'Notes about the task.');
      await opt('[data-planner-detail-more]', 'More fields', 'Extra details, such as subject and priority.');
      await click('button[aria-label="Close"]');
      await opt('[data-planner-calendar-open]', 'Calendar', 'Opens your tasks by day, week or month.', { click: true, after: 1600 });
      await opt('[data-planner-calendar]', 'Gregorian or Hijri', 'Chooses which calendar the month follows.');
      await opt('[data-planner-period]', 'Period', 'Switches between the available views.');
      await opt('~Fri 25', 'A day with a task', 'Clicking a day lists its tasks below.', { click: true });
      await click('[data-planner-calendar-close]');
      await opt('[data-planner-hijri]', 'Hijri', 'Shows Hijri dates beside the tasks.');
      await opt('[data-planner-mini-open]', 'Small window on top', 'Keeps today’s tasks in a small window over other programs.');
      await opt('[data-planner-new-list]', 'New list', 'Separates tasks by course, project or subject.');
      say('Ticking a task completes it.');
      await attempt('tick', async () => { await page.click('input[aria-label="Completed"]', { nth: 1, after: 1600 }); });
    };
  },
  async '05-statistics'() {
    await jump('statistics'); await page.evaluate("document.querySelector('[data-statistics-mode=simple]')?.click()"); await jump('dashboard');
    return async () => {
      await card('Statistics', 'See your reading and learning grow');
      screen('Statistics', 'Shows how much you read, how well you remember, and your streaks');
      await go('statistics');
      await opt('[data-statistics-range=week]', 'Week, Month, Year, All', 'Chooses the period the numbers cover.', { click: true });
      await click('[data-statistics-range=month]');
      await area('h2 >> text=Reading minutes', 'Reading minutes', 'How long you read each day.', { pad: 12 });
      await page.hover('h3 >> text=Reading minutes').catch(() => {}); 
      await area('h2 >> text=True retention', 'True retention', 'How many review answers you got right after a day or more.', { pad: 12 });
      await opt('[data-statistics-options-toggle]', 'Options', 'Chooses what the charts include.');
      await opt('[data-statistics-mode=advanced]', 'More statistics', 'Opens the full set of charts.', { click: true, after: 1800 });
      await opt('[data-statistics-category=reading-books]', 'Reading and books', 'Only the reading charts.', { click: true, after: 1500 });
      await page.moveTo(800, 520); await page.scroll(600); await pause(2200); await page.scroll(-700);
      await opt('[data-statistics-category=knowledge]', 'Knowledge growth', 'How your cards are doing.', { click: true, after: 1800 });
      await opt('[data-statistics-category=pace-plans]', 'Pace and plans', 'Shows whether you will finish by your end date.', { click: true, after: 1500 });
      await opt('[data-pace-add]', 'New end date', 'Sets a finish date for a book or pathway.');
      await click('[data-statistics-mode=simple]');
    };
  },
  async '06-library'() {
    await jump('dashboard');
    return async () => {
      await card('Library', 'All your books, papers and media');
      screen('Library', 'Holds all your books, papers and media, digital or on paper');
      await go('library');
      await area('h3', 'Featured book', 'The book you are reading now, with your progress.', { pad: 16 });
      await opt('[data-simple-search-input]', 'Search', 'Finds books by title, author or tag.', { click: true, after: 200 });
      await type('cost'); await pause(1800); await attempt('clear', async () => { await page.click('[data-simple-search-input]', { after: 100 }); await page.key('a', 'KeyA', 65, 2); await page.key('Backspace', 'Backspace', 8); }); await pause(900);
      await opt('select[aria-label="Sort by:"]', 'Sort', 'By date added, title, author and more.');
      await opt('button[aria-label="List View"]', 'List view', 'Shows books as rows instead of covers.', { click: true, after: 1800 });
      await opt('button[aria-label="Grid View"]', 'Grid view', 'Shows the covers.', { click: true, after: 1400 });
      await opt('[data-advanced-filter-button]', 'Advanced filters', 'Narrows the library by subject, type, language and more.', { click: true, after: 2400 });
      await click('[data-advanced-filter-button]', { after: 1000 });
      say('Pointing at a book shows its buttons.');
      await opt('[data-library-book-card] >> [data-card-read-button]', 'Read', 'Opens the book.', { nth: 1 });
      await opt('[data-library-book-card] >> [data-card-menu-button]', 'More', 'Everything you can do with this book.', { nth: 1, click: true });
      await opt('[data-menu-action=metadata]', 'Edit metadata', 'Corrects the title, author, cover and other details.');
      await opt('[data-menu-action=list-add]', 'Add to list', 'Puts the book in one of your own lists.');
      await opt('[data-menu-action=add-to-series]', 'Add to series', 'Groups the volumes of one work.');
      await opt('[data-menu-action=classification]', 'Tags and categories', 'Files the book under subjects and tags.');
      await opt('[data-menu-action=toggle-status]', 'Reading status', 'Marks it as unread, reading or finished.');
      await opt('[data-menu-action=revise-deck]', 'Make a revision deck', 'Turns the book’s notes into review cards.');
      await closeAny();
      await opt('text=Book Details & Info', 'Book details', 'Opens everything BagLib knows about a book.', { click: true, after: 1800 });
      await opt('text=Reading log and reflections', 'Reading log', 'Your reading sessions and thoughts on this book.', { click: true, after: 1500 });
      await attempt('close details', () => page.click('button[aria-label="Close"]')); await closeAny();
    };
  },
  async '07-adding-books'() {
    await jump('library');
    return async () => {
      await card('Adding books', 'Files, folders, paper books and web pages');
      screen('Library › More', 'Ways to add books, and tools that keep the library in order');
      await opt('[data-library-dialog=more-menu]', 'More', 'Opens the library’s other tools.', { click: true });
      await opt('[data-library-add-material]', 'Add material', 'Adds a book, article, lecture, magazine, thesis or manuscript.');
      await opt('[data-library-import-folder]', 'Import folder', 'Adds a whole folder of files at once.');
      await opt('[data-library-new-series]', 'New series', 'Starts a set for a work in several volumes.');
      await opt('text=Scan paper books', 'Scan paper books', 'Adds printed books from photos of their covers.');
      await opt('text=Web Article & Novel Clipper', 'Web clipper', 'Saves a web article or novel as a book.');
      await opt('text=Storage Management & File Health', 'Storage and file health', 'Shows space used and finds missing files.');
      await opt('text=Audit & Refresh Metadata', 'Refresh book details', 'Finds books with missing details and fills them in.');
      await opt('text=Trash Bin', 'Trash bin', 'Deleted books wait here and can be brought back.');
      await opt('text=Library Security & App Lock', 'App lock', 'Protects BagLib with a PIN.');
      say('Adding a book by hand.');
      await click('[data-library-add-material]', { after: 1600 });
      await opt('text=Select File', 'Select file', 'Picks a file from your computer; BagLib reads its details.');
      await opt('button[aria-label="Search and import from online libraries"]', 'Online libraries', 'Searches open catalogues and imports the book.');
      await opt('text=Fetch Cover', 'Fetch cover', 'Looks for the cover online.');
      await opt('text=Location & Holdings', 'Location', 'For paper books: the room, shelf and copy.', { click: true, after: 1500 });
      await opt('~Lending', 'Lending', 'Records who borrowed the book and when it is due.', { click: true, after: 1500 });
      await attempt('close', () => page.click('button[aria-label="Close"]')); await closeAny();
      say('Scanning paper books with a phone or photos.');
      await click('[data-library-dialog=more-menu]'); await click('text=Scan paper books', { after: 1800 });
      await area('h3 >> text=New batch', 'New batch', 'Name a shelf, then photograph the covers one after another.', { pad: 14 });
      await opt('text=Start', 'Start', 'Begins the batch. BagLib reads each cover and suggests the book.');
      await attempt('close', () => page.click('button[aria-label="Close"]')); await closeAny();
    };
  },
  async '08-pdf-reader'() {
    await jump('library'); await openBook('Lyrics'); await tidyReader(); await jump('library');
    // Start from a page without marks, so the viewer sees them appear.
    await page.evaluate("(async () => { const found = await window.electronAPI.getAnnotations('demo-lyrics'); for (const a of (Array.isArray(found) ? found : found.data ?? [])) await window.electronAPI.deleteAnnotation(a.id); })()");
    return async () => {
      await card('Reading a PDF', 'Read, mark, comment and find');
      screen('Reader', 'Read a book, mark it, comment on it and turn passages into cards');
      await openBook('Lyrics');
      await opt('[data-reader-go-to]', 'Go to page', 'Type a page number and press Enter.', { click: true, after: 200 });
      await page.key('a', 'KeyA', 65, 2); await type('23'); await page.key('Enter', 'Enter', 13); await pause(3000);
      await opt('button[aria-label="Next page"]', 'Next page', 'Turns the page.', { click: true, after: 1800 });
      await opt('select[aria-label="View mode"]', 'View mode', 'One page, two pages, or continuous scrolling.');
      await opt('[data-reader-zoom-in]', 'Zoom', 'Makes the page bigger or smaller, or fits it to the window.', { click: true, after: 1200 });
      await click('[data-reader-zoom-in]', { after: 3200 });
      say('Selecting text opens a small bar with everything you can do with it.');
      await select('they never learn'); await pause(500);
      await opt('[data-selection-comment]', 'Comment', 'Writes your thought beside the passage.');
      await opt('button[aria-label="Save as Quote"]', 'Save as quote', 'Keeps the words in your notes, with the page number.');
      await opt('button[aria-label="Dictionary Lookup"]', 'Dictionary', 'Looks up the selected word.');
      await opt('[data-selection-make-card]', 'Make a card', 'Turns the passage into a review card.');
      await opt('button[aria-label="Read Aloud Selection"]', 'Read aloud', 'Listens to the passage.');
      await opt('button[aria-label="Copy Scholarly Citation"]', 'Copy with source', 'Copies the text with its book and page.');
      say('The toolbar at the side marks the text you selected.');
      await opt('[data-dock-tool=highlight]', 'Highlight', 'Highlights the selected text.', { click: true, after: 1800 }); await closeAny();
      await pause(1500); await select('To encompass art'); await opt('[data-dock-tool=underline]', 'Underline', 'Underlines the selected text.', { click: true, after: 1800 }); await debug('underlined'); await closeAny();
      await opt('[data-dock-tool=strike]', 'Strike out', 'Crosses text out without removing it.');
      await opt('[data-dock-tool=comment]', 'Comment', 'Click anywhere on the page to write a comment.');
      await opt('[data-dock-tool=text]', 'Text box', 'Writes directly on the page.');
      await opt('[data-dock-tool=rect]', 'Rectangle', 'Draws a box around something.');
      await opt('[data-dock-tool=area]', 'Mark an area', 'Saves a picture or diagram from the page.');
      await opt('[data-dock-color]', 'Colour', 'Chooses the colour of new marks.');
      await opt('[data-dock-lock]', 'Keep the highlighter on', 'Every selection is highlighted at once.');
      await click('[data-dock-tool=select]');
    };
  },
  async '09-reader-panel'() {
    return async () => {
      screen('Reader › Reading panel', 'The book’s outline, your marks, cards and notes, beside the page');
      await opt('[data-reader-panel-toggle]', 'Reading panel', 'Opens the side panel.', { click: true, after: 1600 });
      await opt('[data-reader-panel-tab=toc]', 'Outline', 'The table of contents. Click a chapter to go there.', { click: true });
      await click('~From Sonnet to Sequence', { after: 2200 });
      await opt('button >> text=Pages', 'Pages', 'Small pictures of every page.', { click: true, after: 2600 });
      await opt('[data-reader-panel-tab=knowledge]', 'Marks', 'Every highlight and comment in this book. Click one to go to it.', { click: true, after: 1800 }); await debug('marks');
      await opt('[data-reader-panel-tab=cards]', 'Cards', 'Review cards made from this book.', { click: true, after: 1800 }); await debug('cards');
      await opt('[data-reader-panel-tab=annotations]', 'Notes', 'Your notes on this book.', { click: true, after: 1600 }); await debug('notes');
      await opt('[data-reader-panel-tab=search]', 'Search', 'Finds a word anywhere in the book.', { click: true, after: 1200 }); await debug('search');
      await attempt('search', async () => { await page.click('input[placeholder^="Search for words"]', { after: 200 }); await page.type('pattern'); await page.key('Enter', 'Enter', 13); await pause(4500); });
      await click('[data-reader-panel-toggle]');
      screen('Reader › Menus', 'Edit, organise, convert and save the PDF itself');
      await opt('[data-reader-bar-section=menu]', 'Menu', 'Open, save, combine, export or protect the file.', { click: true, after: 1500 });
      await opt('[data-reader-combine]', 'Combine files', 'Joins several PDFs into one.');
      await opt('[data-reader-save-as-other]', 'Save as another format', 'For example Word, text or pictures.');
      await opt('[data-reader-protect]', 'Protect with password', 'Asks for a password when the file is opened.');
      await closeAny();
      await opt('[data-reader-bar-section=annotate]', 'Edit', 'Add text, stamps, a watermark, page numbers or an outline.', { click: true, after: 2200 });
      await opt('[data-reader-bar-section=organize]', 'Organize', 'Reorder, rotate, split, crop or delete pages.', { click: true, after: 2200 });
      await opt('[data-reader-bar-section=convert]', 'Convert', 'Turns the PDF into another kind of file.', { click: true, after: 2200 });
      await closeAny();
      await opt('text=Text layer', 'Text layer', 'Tells you whether the page’s text can be selected and searched.');
      await opt('[data-reader-save]', 'Save', 'Writes your marks into the PDF, so other programs show them too.');
      await opt('[data-reader-reading-mode]', 'Reading mode', 'Shows the page as clean, plain text.', { click: true, after: 4000 }); await debug('mode');
      await opt('[data-pill-full-view]', 'The small bar', 'In reading mode, everything you need is in this one bar.');
      await opt('[data-pill-exit]', 'Leave reading mode', 'Brings the menus back.', { click: true, after: 1500 });
      // Not clicked: going full screen resizes the real window and drops the recording size.
      await opt('[data-reader-focus-toggle]', 'Full view', 'Fills the whole screen with the page. F11 brings it back.');
    };
  },
  async '10-epub-and-arabic'() {
    await jump('library');
    return async () => {
      await card('E-books and Arabic books', 'The same reader for every format and language');
      screen('Reader › E-book', 'Reads EPUB books with the same tools, and lets you change the text');
      await openBook('Cost'); await page.until("!document.body.innerText.includes('Loading and processing')", 15000).catch(() => {});
      await attempt('page', async () => { await page.click('[data-reader-go-to]', { after: 200 }); await page.key('a', 'KeyA', 65, 2); await page.type('60'); await page.key('Enter', 'Enter', 13); await pause(3500); });
      await opt('[data-reader-tools]', 'Typography and display', 'Font, size, line spacing and page colour.', { click: true, after: 2600 }); await debug('typo'); await click('[data-reader-tools]');
      await opt('button[aria-label="Next page"]', 'Next page', 'Turns the page.', { click: true, after: 1800 });
      await opt('[data-reader-bar-section=convert]', 'Convert', 'Turns the e-book into another format.');
      screen('Reader › Arabic book', 'Arabic books open right to left, with the same tools');
      await jump('library'); await openBook('مآلات');
      await attempt('page', async () => { await page.click('[data-reader-go-to]', { after: 200 }); await page.key('a', 'KeyA', 65, 2); await page.type('14'); await page.key('Enter', 'Enter', 13); await pause(4000); });
      await pause(2500);
    };
  },
  async '11-pdf-tools'() {
    await jump('library');
    return async () => {
      await card('PDF tools', 'More than sixty tools, working offline');
      screen('PDF Tools & Processor', 'Over 60 tools to change, convert and protect PDF files on your computer');
      await click('[data-library-dialog=more-menu]'); await click('text=PDF Tools & Processor', { after: 2600 });
      await opt('input[placeholder^="Search 60+"]', 'Search tools', 'Type what you need, such as “merge”.', { click: true, after: 200 });
      await type('merge'); await pause(2000); await page.key('a', 'KeyA', 65, 2); await page.key('Backspace', 'Backspace', 8); await pause(700);
      await area('h3 >> ~Organize (', 'Organize', 'Merge, split, crop, extract and reorder pages.', { pad: 12 });
      await area('h3 >> ~Convert to PDF', 'Convert to PDF', 'From Word, pictures, web pages, email or Markdown.', { pad: 12 });
      await area('h3 >> ~Convert from PDF', 'Convert from PDF', 'To Word, Excel, pictures, web pages or text.', { pad: 12 });
      await area('h3 >> ~Sign & Security', 'Sign and security', 'Passwords, signatures, stamps and hiding private text.', { pad: 12 });
      await area('h3 >> ~View & Edit', 'View and edit', 'Page numbers, pictures, comparing two files.', { pad: 12 });
      await area('h3 >> ~Advanced & Processor', 'Advanced', 'Compression, reading scanned text and automatic jobs.', { pad: 12 });
      await opt('button >> text=Pipeline (Stirling Processor)', 'Pipeline', 'Runs several tools one after another on many files.');
      await opt('[aria-label="Toggle favorite"]', 'Favorite', 'Stars a tool you use often.');
      await page.moveTo(800, 600); await page.scroll(900); await pause(1800); await page.scroll(-1000);
      await click('[data-stirling-hub-close]');
    };
  },
  async '12-feed'() {
    await jump('feed'); 
    await page.evaluate("[...document.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') || b.title || '') === 'Refresh All')?.click()"); await pause(15000); await jump('dashboard');
    return async () => {
      await card('Feed', 'Articles, videos and papers from sites you follow');
      screen('Feed', 'Follows websites, journals and channels, and lets you read them here');
      await go('feed');
      await opt('text=Add Source', 'Add source', 'Follow a website, journal, podcast or channel.');
      await opt('button[aria-label="Refresh All"]', 'Refresh all', 'Fetches the newest items.');
      await opt('text=All Items', 'All items', 'Everything from every source.', { click: true, after: 2000 }); await debug('items');
      await opt('text=Articles', 'Kind', 'Shows only articles, videos or PDF papers.');
      say('Clicking an item opens it here, without adverts.');
      await click('h3', { after: 4500 });
      await opt('button >> text=Reader', 'Reader', 'The clean text of the article.');
      await opt('button >> text=Integrated Browser', 'Integrated browser', 'The original page, inside BagLib.');
      await opt('button >> text=Save Later', 'Save later', 'Keeps the article for another time.');
      await opt('button >> text=Promote to Library', 'Promote to library', 'Turns the article into a book in your library.');
      await opt('button >> text=Knowledge', 'Knowledge', 'Makes a note or a card from it.');
      await page.moveTo(1330, 560); await page.scroll(500); await pause(1500); await page.scroll(-600);
      await opt('text=Read Later', 'Read later', 'Items you saved for another time.');
      await opt('text=Favorites', 'Favorites', 'Items you starred.');
      await opt("text=Raqa'iq Wird", 'Raqa’iq Wird', 'A small daily portion of heart-softening reading.');
      await opt('button[aria-label="Mark All Read"]', 'Mark all read', 'Clears the unread count.');
      await opt('[data-feed-rules-open]', 'Rules', 'Sorts or hides items automatically.');
      await opt('input[placeholder^="New list name"]', 'Reading lists', 'Collects items on one subject.');
    };
  },
  async '13-categories'() {
    await jump('dashboard');
    return async () => {
      await card('Categories and tags', 'Keep the library in order');
      screen('Categories', 'Sorts books by subject, in a tree you can change, and manages tags');
      await go('categories');
      await area('button[aria-label="Hadith Compilations"]', 'A subject', 'Click one to see its books. Subjects can hold smaller subjects.', { pad: 10 });
      await page.hover('button[aria-label="Hadith Commentaries"]').catch(() => {}); await pause(700);
      say('Pointing at a row shows its buttons: move, add inside, rename and delete.'); await pause(2600);
      await opt('input[placeholder^="Search categories"]', 'Search', 'Finds a subject in either language.', { click: true, after: 200 }); await type('fiqh'); await pause(2200); await page.key('a', 'KeyA', 65, 2); await page.key('Backspace', 'Backspace', 8);
      await attempt('add', async () => { const b = await page.evaluate("(() => { const r = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Add New Category').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()"); await page.moveTo(b.x + b.w / 2, b.y + b.h / 2); await page.box(b, 'Add new category', 'Creates your own subject.'); await pause(2900); await page.unbox(); });
      await opt('~Tags & Keywords', 'Tags and keywords', 'Every tag you use, to rename, join or delete.', { click: true, after: 2400 }); await debug('tags');
    };
  },
  async '14-lectures'() {
    await jump('dashboard');
    return async () => {
      await card('Lectures', 'Watch, listen and take notes');
      screen('Lectures', 'Plays lectures and courses, and keeps notes tied to the exact moment');
      await go('lectures');
      await opt('[data-series-create-toggle]', 'Create series', 'Groups the lectures of one course.');
      await click('[data-lecture-select]', { after: 1200 }); await tidyReader(); await pause(900);
      await opt('[data-lecture-play]', 'Play', 'Starts or pauses the lecture.', { click: true, after: 5000 });
      await opt('[data-lecture-forward]', 'Forward 10 seconds', 'Skips ahead. The button beside it goes back.', { click: true, after: 2500 });
      await opt('[data-lecture-timeline]', 'Timeline', 'Click anywhere to go to that moment.', { click: true, after: 3500 });
      await opt('[data-lecture-speed-menu] >> summary', 'Speed', 'Plays slower or faster.', { click: true, after: 1600 }); await closeAny();
      await opt('text=Note at this moment', 'Note at this moment', 'Writes a note that brings you back to this second.');
      await opt('text=Screenshot to note', 'Screenshot to note', 'Saves the current picture into your notes.');
      await opt('[data-lecture-transcribe]', 'Auto-transcribe', 'Writes out what is said, on your computer.');
      await opt('[data-load-subtitles]', 'Load subtitles', 'Adds a subtitle file.');
      await opt('[data-lecture-linked-book]', 'Linked book', 'Connects the lecture to the book it explains.');
      await opt('[data-lecture-pip]', 'Picture in picture', 'Keeps the video in a small window on top.');
      await opt('[data-lecture-layout-switch]', 'Study layout', 'Puts the video beside your notes.', { click: true, after: 2600 });
      await click('[data-lecture-layout-switch]'); await attempt('pause', () => page.evaluate("document.querySelectorAll('video').forEach(v => v.pause())"));
    };
  },
  async '15-notes'() {
    await jump('dashboard');
    return async () => {
      await card('Notes', 'Write, link and find your ideas');
      screen('Notes log', 'Every note you write, in folders, with tags, links and pictures');
      await go('notes');
      await area('[data-notes-folder=other]', 'Folders', 'Notes are grouped by book, or in folders you make.', { pad: 6 });
      await opt('input[placeholder^="Search notes"]', 'Search notes', 'Looks through titles and text.');
      await opt('~Patterns in the sonnets', 'A note', 'Click to open it on the right.', { click: true, after: 1800 }); await debug('note');
      await opt('[data-note-mode=edgeless]', 'Board mode', 'Shows the same note as a free board you can draw on.', { click: true, after: 3200 });
      await opt('[data-note-mode=page]', 'Page mode', 'Back to normal writing.', { click: true, after: 1600 });
      await opt('[data-voice-record-btn]', 'Record voice', 'Adds a voice note, which can be written out as text.');
      await opt('[data-note-add-picture]', 'Add picture', 'Puts a picture in the note.');
      await opt('[data-list-star]', 'Star', 'Marks a note you want to find quickly.');
      await opt('[data-note-menu]', 'Export note', 'Saves it as Word, PDF, Markdown and more.', { click: true, after: 1800 }); await closeAny();
      say('Writing a new note.');
      await opt('[data-new-note-button]', 'New note', 'Starts an empty note.', { click: true, after: 1800 }); await debug('new');

      await attempt('body', async () => { await page.clickAt(900, 300); await pause(700); await page.keys('Rhythm carries the words.'); await page.key('Enter', 'Enter', 13); say('Typing / opens a menu of everything a note can hold.'); await page.keys('/'); await pause(3200); await page.escape(); await page.key('Backspace', 'Backspace', 8); });
      await attempt('title', async () => { await page.click('[data-note-editor-title]', { after: 150 }); await page.key('a', 'KeyA', 65, 2); await page.type('What makes a line memorable?'); });
      await closeAny();
      await opt('button >> text=Save', 'Save', 'Keeps the note in your notes log.', { click: true, after: 1500 });
      await opt('[data-notes-import]', 'Import', 'Brings in notes from Markdown, Word or a folder.');
      await opt('[data-notes-assistant]', 'Study assistant', 'Asks AI about your notes, if you turn it on.');
      await opt('[data-notes-tab=lists]', 'Lists', 'Your own lists of books, ayahs, hadith and poems.', { click: true, after: 2400 });
    };
  },
  async '16-editor'() {
    await jump('dashboard');
    return async () => {
      await card('Editor', 'For long writing: essays, research and books');
      screen('Editor', 'Writes long documents: research, essays and books, with chapters and sources');
      await go('notes-editor');
      await opt('text=Templates', 'Templates', 'Starts from a ready-made structure.');
      await opt('text=New Manuscript', 'New manuscript', 'Creates a document.', { click: true, after: 1200 });
      await attempt('name', async () => { await page.click('input[placeholder="New manuscript title"], input[aria-label="New manuscript title"]', { after: 150 }); await page.type('Why poetry lasts'); });
      await opt('select[aria-label="Manuscript kind"]', 'Kind', 'Article, book, thesis and so on.');
      await attempt('create', async () => { await page.click('input[placeholder="New manuscript title"], input[aria-label="New manuscript title"]'); await page.key('Enter', 'Enter', 13); await pause(4000); }); await debug('open');
      await attempt('chapter', async () => { await page.hover('~Why poetry lasts'); await page.box('button[aria-label="New Chapter"]', 'New chapter', 'Adds a chapter or section to the document.'); await pause(2700); await page.unbox(); await page.click('button[aria-label="New Chapter"]', { after: 900 }); await page.type('Introduction'); await page.key('Enter', 'Enter', 13); await pause(5000); });
      await debug('chapter');
      await attempt('write', async () => { await page.clickAt(840, 260); await pause(500); await page.key('End', 'End', 35); await page.key('Enter', 'Enter', 13); await pause(500); await page.keys('A poem lasts when each reading gives something new.'); await page.key('Enter', 'Enter', 13); say('Typing / opens a menu of everything a document can hold.'); await page.keys('/'); await pause(3200); await page.escape(); await page.key('Backspace', 'Backspace', 8); });
      await opt('text=Favourites', 'Favourites', 'Documents you want close at hand.');
      await opt('text=Import', 'Import', 'Brings in Word, Markdown and other files.');
      await opt('text=Trash', 'Trash', 'Deleted documents, which you can restore.');
    };
  },
  async '17-cards'() {
    await jump('dashboard');
    return async () => {
      await card('Knowledge cards', 'Remember what you read');
      screen('Knowledge cards', 'Flashcards that come back just before you would forget them');
      await go('notes-cards');
      await opt('[data-anki-nav=add]', 'Add', 'Writes a new card.', { click: true, after: 1400 });
      await opt('[data-note-type-select]', 'Card type', 'Basic, reversed, fill-in-the-blank or picture cards.');
      await attempt('front', async () => { await page.click('[data-field-name=Front]', { after: 150 }); await page.type('What is a sonnet?'); await page.click('[data-field-name=Back]', { after: 150 }); await page.type('A poem of fourteen lines.'); }); await pause(1200);
      await opt('[data-save-note-btn]', 'Save', 'Adds the card to the deck.', { click: true, after: 1400 });
      if (await page.has('[data-close-note-editor]')) await click('[data-close-note-editor]');
      say('Reviewing the cards that are due.');
      await opt('[data-deck-open=memorization]', 'A deck', 'New, learning and due cards are counted beside it.', { click: true, after: 1500 });
      await opt('[data-overview-custom-study]', 'Custom study', 'Reviews ahead, or goes over what you forgot.');
      await opt('[data-deck-study-now]', 'Study now', 'Starts the review.', { click: true, after: 2000 });
      await opt('[data-srs-reveal]', 'Show answer', 'Think of the answer first, then look. Shortcut: Space.', { click: true, after: 1400 });
      await opt('[data-srs-rating="1"]', 'Again', 'You forgot it, so it comes back soon.');
      await opt('[data-srs-rating="2"]', 'Hard', 'You remembered, but with effort.');
      await opt('[data-srs-rating="3"]', 'Good', 'You remembered it.', { click: true, after: 1300 });
      await click('[data-srs-reveal]', { after: 1100 });
      await opt('[data-srs-rating="4"]', 'Easy', 'It was no trouble, so it waits longer.', { click: true, after: 1300 });
      await click('[data-srs-exit-button]', { after: 1300 });
      await opt('[data-deck-gear=memorization]', 'Deck options', 'How many cards a day, and how well you want to remember.', { click: true, after: 2400 }); await debug('gear'); await closeAny(); await attempt('close options', async () => { if (await page.has('[role=dialog] >> button[aria-label="Close"]')) await page.click('[role=dialog] >> button[aria-label="Close"]'); });
      await opt('[data-anki-nav=tools]', 'Tools', 'Other ways to make and move cards.', { click: true });
      await opt('[data-anki-tool=import-export]', 'Import and export', 'Works with Anki deck files.');
      await opt('[data-anki-tool=book-revision]', 'Generate from source', 'Builds a deck from a book’s marks and notes.');
      await opt('[data-anki-tool=sunnah-deck]', 'Sunnah deck', 'Makes cards from hadith you choose.');
      await opt('[data-anki-tool=lexicon-deck]', 'Vocabulary and roots', 'Makes cards from the Arabic dictionaries.');
      await closeAny();
      await opt('[data-anki-nav=browse]', 'Browse', 'Searches and edits every card.', { click: true, after: 2600 });
    };
  },
  async '18-pathways'() {
    await jump('dashboard');
    return async () => {
      await card('Pathways and courses', 'Study one step at a time');
      screen('Pathways', 'Plans a curriculum or research project and always shows the next step');
      await go('pathways');
      await opt('[data-pathway-focus-continue]', 'Continue', 'Opens the next step of your current pathway.');
      await opt('[data-pathway-focus-open]', 'See the whole path', 'Shows every stage and step.', { click: true, after: 1600 });
      await opt('[data-pathway-next-done]', 'Mark as done', 'Finishes this step and moves to the next.', { click: true, after: 1800 });
      await opt('[data-pathway-add-source]', 'Add a source', 'Links a book, lecture or page to this step.');
      await opt('[data-pathway-exam-btn]', 'Exam and schedule', 'Spreads the work over the days before your exam.', { click: true, after: 2400 }); await debug('exam'); await closeAny();
      await click('[data-pathway-back]', { after: 1400 });
      await opt('[data-pathway-new]', 'New pathway', 'Starts another plan.', { click: true, after: 1500 });
      await opt('[data-pathway-create-mode=template]', 'From a template', 'A ready-made plan to fill in.');
      await opt('[data-pathway-create-mode=outline]', 'My own outline', 'Type the stages and steps yourself.');
      await opt('[data-pathway-create-mode=ai]', 'Draft with AI', 'Suggests topics, which you check and change.');
      await opt('[data-deadline-preset=month]', 'Deadline', 'BagLib checks whether the plan fits the time.', { click: true, after: 1600 });
      await closeAny();
      await area('h2 >> text=Online courses', 'Online courses', 'Your Coursera courses and their progress.', { pad: 12 });
      await opt('text=Open Coursera', 'Open Coursera', 'Opens the Coursera website inside BagLib.');
      await opt('text=Account and import', 'Account and import', 'Signs in, or imports a file of your courses.');
    };
  },
  async '18b-coursera'() {
    await jump('coursera'); await tidyReader(); await pause(6000);
    const site = await connect(port, t => /coursera\.org/.test(t.url), 20); let shot = null;
    try { await site.evaluate("document.getElementById('demo-overlay').style.display = 'none'"); await pause(300); const file = path.join(out, 'coursera.jpg'); await site.shot(file); shot = `data:image/jpeg;base64,${fs.readFileSync(file).toString('base64')}`; } finally { site.close(); }
    const place = () => page.evaluate(`(() => { const b = document.querySelector('[data-coursera-back]').getBoundingClientRect(); const top = Math.ceil(b.bottom + 10); window.__demo.picture({ x: 0, y: top, w: innerWidth, h: innerHeight - top }, ${JSON.stringify(shot)}); })()`);
    await jump('dashboard');
    return async () => {
      await card('Coursera', 'The course website inside BagLib');
      screen('Coursera', 'Follow your Coursera courses here, with your notes beside them');
      await go('coursera'); await pause(1200); await place(); await pause(1500);
      say('You sign in on Coursera’s own page. BagLib never sees your password.');
      await opt('[data-coursera-home]', 'My learning', 'Back to your list of courses.');
      await opt('[data-coursera-clip]', 'Quote to note', 'Copies the selected text into your note.');
      await opt('[data-coursera-link]', 'Page link', 'Links your note to this lesson.');
      await opt('[data-coursera-notes]', 'Side note', 'Writes while you watch.');
      await opt('[data-coursera-course-notes]', 'Course notes', 'All your notes on this course.');
      await opt('[data-coursera-left]', 'What is left', 'What remains in the course.');
      await opt('[data-coursera-sync]', 'Sync progress', 'Brings your progress into Pathways.');
      await opt('[data-coursera-external]', 'Open in browser', 'Opens the page in your usual browser.');
      await page.evaluate('window.__demo.picture(null)'); await jump('dashboard');
    };
  },
  async '19-discovery'() {
    await jump('library');
    // The first search after a start is slow; run it once before recording.
    await jump('search'); await click('text=Quran, Sunnah and poetry'); await click('input[placeholder^="Search books, notes"]', { nth: 0 }); await type('صبر'); await page.key('Enter', 'Enter', 13); await page.until("/Sunnah \\(/.test(document.body.innerText)", 60000); await attempt('close', () => page.click('button[aria-label="Close"]')); await closeAny(); await jump('library');
    return async () => {
      await card('Search', 'Your library, the Quran, Sunnah, poetry and online catalogues');
      screen('Discovery search', 'One search across your library, Islamic texts and free online catalogues');
      await go('search');
      await opt('text=All Sources', 'All sources', 'Searches everywhere at once.');
      await opt('text=Quran, Sunnah and poetry', 'Quran, Sunnah and poetry', 'Searches the texts inside BagLib, offline.', { click: true, after: 700 });
      await attempt('query', async () => { await page.click('input[placeholder^="Search books, notes"]', { nth: 0, after: 200 }); await page.key('a', 'KeyA', 65, 2); await page.type('صبر'); await page.key('Enter', 'Enter', 13); await page.until("/Sunnah \\(/.test(document.body.innerText)", 20000); await pause(2500); }); await debug('results');
      await opt('[data-search-scope=phrase]', 'Phrases', 'Finds exact wording, even with different vowel marks.');
      await opt('[data-search-scope=fulltext]', 'Library full-text search', 'Searches inside the pages of your books.');
      await opt('text=Online Providers', 'Online providers', 'Open Library, Google Books, Internet Archive and more.');
      await attempt('close', () => page.click('button[aria-label="Close"]')); await closeAny();
    };
  },
  async '19b-islamic-studies'() {
    await jump('dashboard');
    return async () => {
      await card('Islamic studies', 'One door to the Quran, Sunnah and poetry');
      screen('Islamic Studies', 'Continue reading, follow your daily wird and search all the texts at once');
      await go('islamic'); await pause(800);
      await opt('[data-islamic-search]', 'Search', 'Looks in the Quran, Sunnah and poetry together.');
      await opt('[data-continue-reading=quran]', 'Continue the Quran', 'Opens the ayah where you stopped.');
      await opt('[data-continue-reading=sunnah]', 'Continue the Sunnah', 'Opens the last hadith you read.');
      await opt('[data-continue-reading=poetry]', 'Continue Al-Bayan', 'Opens the last poem you read.');
      await opt("~Read today's target", 'Daily wird', 'Opens today’s portion of the Quran.');
      await opt('text=Wird Settings', 'Wird settings', 'How much to read each day, and the rest days.', { click: true, after: 2600 }); await debug('wird'); await closeAny();
      await area('h2 >> text=Khatmah progress', 'Khatmah progress', 'How far you are in reading the whole Quran.', { pad: 12 });
    };
  },
  async '20-quran'() {
    await jump('dashboard');
    return async () => {
      await card('Quran', 'Read, listen and study');
      screen('Quran', 'Reads the Quran with translation, tafsir, recitation and word meanings');
      await go('quran'); await pause(1500); await tidyReader();
      await opt('select[aria-label="Surah"]', 'Surah', 'Goes to any surah. The next menu goes to a juz.');
      await opt('[data-quran-mode=arabic]', 'Arabic', 'The page as printed in the mushaf.', { click: true, after: 2800 });
      await opt('[data-quran-mode=translation]', 'Translation', 'The meaning on its own.', { click: true, after: 2400 });
      await opt('[data-quran-mode=verse]', 'Verse by verse', 'Each ayah with its translation and tools.', { click: true, after: 2400 });
      await opt('[data-verse-play="1"]', 'Play verse', 'Listens to the ayah.');
      await opt('[data-verse-save="1"]', 'Save verse', 'Bookmarks the ayah.', { click: true });
      await opt('button[aria-label="Take a note"]', 'Take a note', 'Writes a note linked to this ayah.');
      await opt('[data-verse-words]', 'Word by word', 'Shows the meaning under every word.', { click: true, after: 2400 });
      await opt('[data-verse-tab=tafsir]', 'Tafsir', 'Explanations from several scholars.', { click: true, after: 3200 }); await debug('tafsir');
      say('This window holds everything about one ayah.');
      await page.moveTo(800, 640); await page.scroll(400); await pause(1300); await page.scroll(-500);
      await opt('[role=dialog] >> text=Word meanings', 'Word meanings', 'What each word means.', { click: true, after: 2200 });
      await opt('[role=dialog] >> text=Grammar and morphology', 'Grammar', 'The grammar and form of each word.', { click: true, after: 2200 });
      await opt('[role=dialog] >> ~Similar Verses', 'Similar verses', 'Ayahs with close wording, useful when memorising.', { click: true, after: 2200 });
      await opt('[data-verse-window-next]', 'Next ayah', 'Moves on without closing the window.', { click: true, after: 2000 });
      await click('[data-verse-window-close]');
      await opt('text=Surah Information', 'Surah information', 'When it was revealed and what it is about.');
      await opt('[data-reader-profile]', 'Script', 'Chooses the reading and the script of the mushaf.');
      await opt('[data-reader-settings]', 'Reading options', 'Text size, translation, tafsir and fonts.', { click: true, after: 2400 }); await closeAny();
    };
  },
  async '21-sunnah'() {
    await jump('sunnah'); await tidyReader(); for (let i = 0; i < 4; i++) await page.evaluate("document.querySelector('button[aria-label=\"Previous hadith\"]:not([disabled])')?.click()").then(() => pause(700));
    // The second hadith's chain has narrators whose biographies are in the data; the second name is Malik ibn Anas.
    await page.evaluate("document.querySelector('button[aria-label=\"Next hadith\"]')?.click()"); await pause(900); const narrator = 1;
    await jump('dashboard');
    return async () => {
      await card('Sunnah', 'The hadith collections, with commentary');
      screen('Sunnah', 'Reads the hadith collections in Arabic and English, with their commentary');
      await go('sunnah');
      await opt('main select, select', 'Collection', 'Bukhari, Muslim and the other books. The next menus pick the chapter and hadith.');
      say('Names in the chain are coloured. Pointing at one shows who the narrator was.');
      await attempt('narrator', async () => { await page.hover('[data-narrator-name]', { nth: narrator, ms: 1800 }); await page.box('[data-narrator-hover-card]', 'Narrator', 'Who they were, their teachers and their students.'); await pause(3600); await page.unbox(); }); await debug('narrator');
      await page.moveTo(500, 640); await pause(700);
      await opt('text=My comments and reflections', 'My comments', 'Your own thoughts on this hadith.');
      await opt('[data-reader-panel-toggle]', 'Study panel', 'Opens the study tools beside the hadith.', { click: true, after: 900 });
      await opt('[data-reader-panel-tab=commentary]', 'Commentary', 'The classical commentary linked to this hadith.', { click: true, after: 3500 });
      await opt('[data-reader-panel-tab=translation]', 'Translations', 'The meaning of the hadith.', { click: true, after: 2000 });
      await opt('[data-reader-panel-tab=related]', 'Related', 'Commentaries, gradings, the chain and similar hadith.', { click: true, after: 3000 });
      await opt('~Similar hadith', 'Similar hadith', 'The same meaning in the other collections.', { click: true, after: 2600 });
      await opt('[data-reader-panel-tab=notes]', 'Notes log', 'Your notes on this hadith.');
      await click('button[aria-label="Close panel"]');
      await opt('button[aria-label="Next hadith"]', 'Next hadith', 'Moves to the next one.', { click: true, after: 2000 });
      await opt('input[placeholder^="Search Matn"]', 'Search', 'Looks in the text, translation and commentary.', { click: true, after: 200 });
      await type('revelation'); await page.key('Enter', 'Enter', 13); await pause(4500); await debug('search');
    };
  },
  async '22-poetry'() {
    await jump('dashboard');
    return async () => {
      await card('Al-Bayan', 'A quarter of a million Arabic poems');
      screen('Al-Bayan', 'A library of more than 250,000 Arabic poems, offline');
      await go('bayan'); await pause(1500); await tidyReader();
      await opt('text=Filters', 'Filters', 'By era, metre, rhyme or subject.', { click: true, after: 2400 }); await debug('filters'); await click('text=Filters');
      await opt('text=Poets', 'Poets', 'Browses poems by their poet.', { click: true, after: 2400 }); await debug('poets'); await click('text=Poets');
      await opt('input[placeholder^="Search titles"]', 'Search', 'Finds a poem by title, poet or any verse.', { click: true, after: 200 });
      await type('المتنبي'); await page.key('Enter', 'Enter', 13); await pause(4500); await debug('search');
      await attempt('poem', async () => { await page.click('h2 >> button', { after: 2500 }); }); await debug('poem');
      await opt('button[aria-label="Select verse"]', 'Select verse', 'Chooses verses to copy or share together.');
      await opt('button[aria-label="Save verse to notes"]', 'Save verse', 'Keeps the verse in your notes.');
      await opt('button[aria-label="Copy verse with citation"]', 'Copy with source', 'Copies the verse with the poet’s name.');
      await opt('button[aria-label="Share poetry"]', 'Share', 'Shares the verse.');
      await opt('[data-reader-panel-toggle]', 'Study panel', 'Word meanings, metre and notes for the poem.', { click: true, after: 2600 }); await debug('panel'); await click('button[aria-label="Close panel"]');
    };
  },
  async '22b-dictionary'() {
    await jump('islamic');
    return async () => {
      await card('Dictionary', 'The meaning of any word');
      screen('Dictionary', 'Looks up a word in the dictionaries, the Quran and hadith translations, and Wikipedia');
      await attempt('open', async () => { await page.click('[data-app-launcher]', { after: 600 }); await page.click('[data-nav-item="dictionary"]', { after: 1800 }); });
      await opt('[data-dictionary-search-input]', 'Search', 'Type a word in Arabic or English.', { click: true, after: 200 });
      await type('صبر'); await click('[data-dictionary-search-btn]', { after: 3500 });
      await opt('[data-dictionary-import-pack]', 'Arabic dictionaries', 'Adds eleven classical dictionaries in one step.');
      await opt('text=How it was translated in the Quran and hadith', 'Translations', 'How translators rendered this word.', { click: true, after: 3500 });
      await opt('text=Word family and history', 'Word family', 'Words from the same root, and where the word came from.', { click: true, after: 3000 });
      say('While reading, Alt and a click on any word opens its meaning.'); await pause(2800);
      await click('[data-dictionary-close]');
    };
  },
  async '23-helpers'() {
    await jump('quran'); await pause(1500); await tidyReader();
    return async () => {
      await card('Always within reach', 'The side note and the AI assistant');
      screen('Side note', 'A small notepad you can open on any screen');
      await opt('[data-companion-toggle]', 'Side note', 'Opens a note beside whatever you are doing. Shortcut: Ctrl+Shift+M.', { click: true, after: 2600 }); await debug('side');
      await attempt('side note', async () => { await page.clickAt(1380, 330); await page.type('Compare with yesterday’s reading.'); await pause(1500); });
      await opt('[data-companion-link]', 'Link to here', 'Remembers which page or ayah the note is about.');
      await opt('[data-scratchpad-save]', 'Save', 'Puts the note in your notes log.');
      await tidyReader();
      screen('AI assistant', 'Optional help with what you study. It needs your own AI account or key');
      await opt('[data-assistant-fab]', 'AI assistant', 'Opens the assistant on any screen.', { click: true, after: 1500 });
      await opt('[data-assistant-add-source]', 'Add source', 'Chooses the book or notes it should use.');
      await opt('[data-research-ai-action=summarize]', 'Summarize', 'Shortens a long text.');
      await opt('[data-research-ai-action=explain]', 'Explain simply', 'Explains a hard passage in easy words.');
      await opt('[data-research-ai-action=questions]', 'Practice questions', 'Asks you questions about what you read.');
      await opt('[data-research-ai-action=cards]', 'Draft review cards', 'Suggests cards that you check first.');
      await opt('[data-research-ai-input]', 'Message', 'Ask anything about your sources.');
      await opt('[data-assistant-button-toggle]', 'Hide the button', 'Removes the floating button if you do not want it.');
      await click('[data-assistant-fab]');
    };
  },
  async '24-settings'() {
    await jump('settings'); await pause(2500);
    const settings = await connect(port, t => /widget=settings/.test(t.url), 30);
    page = settings;
    await pause(800);
    return async () => {
      await card('Settings', 'Make BagLib yours');
      screen('Settings', 'Every option in one window, grouped by subject and by screen');
      await opt('[data-settings-search]', 'Search settings', 'Type a word to find an option.');
      const sections = [
        ['general', 'General', 'Language, guides, the picture filter and optional features.'],
        ['appearance', 'Appearance', 'Light or dark theme.'],
        ['workspace', 'Workspace', 'What opens when BagLib starts.'],
        ['notifications', 'Notifications', 'Reminders, prayer alerts and quiet times.'],
        ['storage', 'Storage', 'Your library folder, the space used and the installed packs.'],
        ['privacy', 'Privacy', 'App lock and private shelves.'],
        ['sync', 'Sync and backup', 'Backs up your library, restores it, or exports everything.'],
        ['ai', 'AI and search', 'Your AI service, if you want one. Keys are stored encrypted.'],
        ['advanced', 'Advanced', 'For repair, developers and unusual cases.'],
        ['reader', 'Reader', 'Saving, reading preferences, dictionaries and the side note.'],
        ['quran', 'Quran', 'Script, online lookups and your daily wird.'],
        ['cards', 'Cards and review', 'When a review day starts, and revision after finishing a book.'],
        ['feed', 'Feed', 'How often to refresh, and what to keep.'],
      ];
      for (const [id, title, text] of sections) { await opt(`[data-settings-section=${id}]`, title, text, { click: true, after: 1500 }); if (id === 'general') { if (id === 'general') { await area('text=Modesty filter', 'Modesty filter', 'Blurs unsuitable pictures, checked on your own computer.'); await area('text=Add-ons', 'Add-ons', 'Turns whole features on or off, to keep BagLib light.'); } } }
    };
  },
  async '24b-support'() {
    await jump('dashboard');
    return async () => {
      await card('Help and support', 'When you need a hand');
      screen('Support', 'The version, the shortcuts, the guide and a way to report a problem');
      await attempt('open', async () => { await page.click('[data-app-launcher]', { after: 600 }); await page.click('[data-nav-item="support"]', { after: 1800 }); });
      // The folder path of this computer stays out of the picture.
      await page.evaluate("document.querySelectorAll('*').forEach(e => { if (!e.children.length && /[A-Z]:.*baglib-data/.test(e.textContent)) e.style.filter = 'blur(6px)'; })");
      await opt('[data-support-logs]', 'Open logs folder', 'Files that help to find the cause of a problem.');
      await opt('[data-support-shortcuts]', 'Keyboard shortcuts', 'Lists every shortcut. You can also press the ? key.');
      await opt('[data-support-guide]', 'Getting started guide', 'Opens the welcome guide again.');
      await opt('[data-support-report]', 'Report a problem', 'Prepares a report you can check before you send it.');
      await closeAny();
    };
  },
  async '25-arabic-and-dark'() {
    await jump('quran'); await tidyReader(); await jump('dashboard');
    return async () => {
      await page.evaluate("document.querySelector('[data-assistant-fab]')?.scrollIntoView()");
      await card('Arabic and dark mode', 'The whole app, right to left');
      screen('Arabic interface', 'Everything you have seen also works in Arabic, from right to left');
      await opt('button[aria-label="Toggle Language"]', 'Language', 'One click switches the whole app.', { click: true, after: 3500 });
      await pause(1500);
      await opt('button[aria-label*="المظهر"], button[title*="المظهر"]', 'Theme', 'And one more click for dark mode.', { click: true, after: 2500 });
      for (const [id, title, text] of [['library', 'المكتبة', 'The library'], ['planner', 'المخطط', 'The planner'], ['notes', 'سجل الملاحظات', 'The notes log'], ['quran', 'القرآن', 'The Quran'], ['sunnah', 'السنة', 'The Sunnah']]) { screen(`Arabic interface › ${text}`, `The same screen in Arabic: ${title}`); await go(id); await page.moveTo(800, 480); await pause(2600); }
      await attempt('english', async () => { await page.evaluate("document.querySelector('header button[aria-label*=\"اللغة\"], button[title*=\"اللغة\"]')?.scrollIntoView()"); });
      rec.screen('', ''); say('');
      await card('BagLib', 'Read. Keep what matters. Remember it.', 5000);
    };
  },
};

const wanted = process.argv.slice(2);
const names = Object.keys(chapters).filter(name => !wanted.length || wanted.some(w => name.startsWith(w)));
const home = await connect(port, main, 40);
for (const name of names) {
  page = home;
  const began = Date.now();
  rec = new Recorder(path.join(out, name));
  try {
    // Leftover tabs from earlier chapters would crowd the screen.
    for (let i = 0; i < 12 && await page.evaluate("(() => { const tabs = [...document.querySelectorAll('[data-tab-close]')]; if (tabs.length < 2) return false; tabs[0].click(); return true; })()"); i++) await pause(250);
    // Every chapter starts in English; the last one switches to Arabic itself.
    if (await page.evaluate("document.documentElement.lang === 'ar'")) { console.log('  (was in Arabic, set back to English)'); await page.evaluate("localStorage.setItem('baglib-lang', 'en'); location.reload()").catch(() => {}); await pause(5000); if (await page.evaluate("document.documentElement.lang === 'ar'")) throw new Error('still in Arabic'); }
    const run = await chapters[name]();
    // A window change drops the recording size, so set it again for every chapter.
    await page.size(); await pause(300); await page.moveTo(800, 420);
    await rec.attach(page); await pause(400);
    await run();
  } catch (error) { rec.failures.push(`chapter: ${error.message}`); console.log('  !! chapter', error.message); }
  await pause(500); await rec.stop();
  console.log(`${name}: ${Math.round((Date.now() - began) / 1000)} s, ${rec.frames.length} frames, ${rec.failures.length} problems`);
  if (page !== home) page.close();
}
if (await home.evaluate("document.documentElement.lang === 'ar'")) { await home.evaluate("document.querySelector('button[title*=\"اللغة\"]')?.click()"); await pause(1500); await home.evaluate("document.documentElement.classList.contains('dark') && document.querySelector('button[title^=\"Toggle Theme\"]')?.click()"); }
if (home.errors.length) console.log('page errors:', [...new Set(home.errors)].slice(0, 10));
home.close();
process.exit(0);
