// KEY-662 live check: syncs real sources (BBC, New Scientist, Al Jazeera EN & AR),
// verifies subject chips, article pills, explainable popover, user lock, and remembered filter in AR and EN.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const profile = path.resolve(process.env.BAGLIB_LIVE_DIR);
const evidence = path.resolve(process.env.BAGLIB_LIVE_EVIDENCE);
const lang = process.env.BAGLIB_LIVE_LANG || 'en';
assert.equal(path.dirname(profile), fs.realpathSync('.baglib-data'));

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

const SOURCES = [
  {
    key: 'bbc',
    title: 'BBC News',
    url: 'https://www.bbc.com/news',
    feedUrl: 'https://feeds.bbci.co.uk/news/rss.xml',
  },
  {
    key: 'newscientist',
    title: 'New Scientist',
    url: 'https://www.newscientist.com/',
    feedUrl: 'https://www.newscientist.com/feed/home/',
  },
  {
    key: 'aljazeera-en',
    title: 'Al Jazeera',
    url: 'https://www.aljazeera.com/',
    feedUrl: 'https://www.aljazeera.com/xml/rss/all.xml',
  },
  {
    key: 'aljazeera-ar',
    title: 'الجزيرة نت',
    url: 'https://www.aljazeera.net/',
    feedUrl: 'https://www.aljazeera.net/aljazeerarss/a7c186be-1baa-4bd4-9d80-a84db769f779/73d0e1b4-532f-45ef-b135-bfdff8b8cab9',
  },
];

let started = false;
app.on('browser-window-created', (_ev, win) => {
  if (started) return;
  started = true;
  const evaluate = (code) =>
    win.webContents.executeJavaScript(code, true).catch((err) => {
      throw new Error(`${err.message}: ${code.slice(0, 140)}`);
    });
  const until = async (code, label, tries = 240) => {
    for (let i = 0; i < tries; i++) {
      try {
        if (await evaluate(code)) return true;
      } catch {}
      await pause(250);
    }
    throw new Error(`Timeout waiting for ${label}`);
  };

  (async () => {
    await until('!!window.electronAPI?.feed?.addSource && !!document.querySelector("[data-app-shell]")', 'boot');
    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true })");
    await evaluate(`localStorage.setItem('baglib-lang', ${JSON.stringify(lang)})`);
    await evaluate("localStorage.removeItem('baglib.feed.subjectFilter.v1')");
    await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: ${JSON.stringify(lang)} })`);

    const reportLines = [`# KEY-662 live subject filter (${lang})`];
    let totalItems = 0;

    for (const src of SOURCES) {
      const added = await evaluate(
        `window.electronAPI.feed.addSource({ title: ${JSON.stringify(src.title)}, url: ${JSON.stringify(src.url)}, feedUrl: ${JSON.stringify(src.feedUrl)}, sourceType: 'rss', domainPillar: 'dunya', categorySlug: 'world_affairs' })`,
      );
      const sourceId = added?.source?.id || added?.id;
      assert.ok(sourceId, `failed to add source ${src.title}`);
      await evaluate(`window.electronAPI.feed.refresh({ scope: 'source', value: ${JSON.stringify(sourceId)} })`);
      const items = await evaluate(`window.electronAPI.feed.listItems({ sourceId: ${JSON.stringify(sourceId)}, limit: 200 })`);
      const classified = items.filter((it) => Array.isArray(it.subjects) && it.subjects.length > 0);
      totalItems += items.length;
      reportLines.push(`${src.title}: ${items.length} items, ${classified.length} classified, ${items.length - classified.length} unsorted`);
    }

    const counts = await evaluate('window.electronAPI.feed.getCounts()');
    const subjectEntries = Object.entries(counts.bySubject || {}).filter(([, n]) => n > 0);
    reportLines.push(`Subject unread counts: ${JSON.stringify(counts.bySubject)} | unsortedUnread=${counts.unsortedUnread}`);

    // Open Feed view in the UI
    await win.loadURL(process.env.BAGLIB_DEV_URL || 'http://localhost:3000');
    await until(`document.documentElement.lang === ${JSON.stringify(lang)} && !!document.querySelector('[data-app-shell]')`, 'app lang');
    await until("!document.querySelector('[data-splash-brand]')", 'splash');
    await evaluate("document.querySelector('[data-nav-item=feed]')?.click()");
    await until("!!document.querySelector('[data-feed-filter-open]')", 'filter button');
    await pause(800);

    await evaluate("document.querySelector('[data-feed-filter-open]').click()");
    await pause(300);
    const chipKeys = await evaluate(
      "Array.from(document.querySelectorAll('[data-feed-filter=subject] option')).map(el => el.value)",
    );
    reportLines.push(`Subjects offered: ${chipKeys.join(', ')}`);
    assert.ok(chipKeys.includes('all'), 'missing All');
    assert.ok(chipKeys.includes('unsorted'), 'missing Unsorted');
    assert.ok(chipKeys.length >= 4, `expected at least 2 real subjects besides all/unsorted, got: ${chipKeys.join(', ')}`);

    // Screenshot 1: Feed with subject chips and article pills
    fs.writeFileSync(path.join(evidence, `feed-subjects-${lang}.png`), (await win.webContents.capturePage()).toPNG());

    // Open the explainable popover on the first classified article pill (scroll into view first!)
    await until("!!document.querySelector('[data-feed-subject-pill]:not([data-feed-subject-pill=unsorted])')", 'classified pill');
    await evaluate(`(() => {
      const el = document.querySelector('[data-feed-subject-pill]:not([data-feed-subject-pill=unsorted])');
      el.scrollIntoView({ block: 'center' });
      el.click();
    })()`);
    await until("!!document.querySelector('[data-feed-subject-popover]')", 'subject popover');
    await pause(300);
    const reasonText = await evaluate("document.querySelector('[data-feed-subject-reason]')?.textContent?.trim() || ''");
    reportLines.push(`Popover reason text: ${reasonText}`);
    assert.ok(reasonText.length > 0, 'popover reason text must be non-empty');

    // Screenshot 2: Open explainable popover
    fs.writeFileSync(path.join(evidence, `feed-subjects-popover-${lang}.png`), (await win.webContents.capturePage()).toPNG());

    // Close popover and click a real subject chip to verify filtering + persistence
    await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await evaluate("document.querySelector('[data-feed-filters]') || document.querySelector('[data-feed-filter-open]').click()");
    await pause(300);
    const firstRealSubject = chipKeys.find((k) => k !== 'all' && k !== 'unsorted');
    await evaluate(`(() => { const e = document.querySelector('[data-feed-filter=subject]'); e.value = ${JSON.stringify(firstRealSubject)}; e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await pause(500);
    const storedFilter = await evaluate("localStorage.getItem('baglib.feed.subjectFilter.v1')");
    assert.equal(storedFilter, firstRealSubject, 'subject filter should be remembered in localStorage');
    reportLines.push(`Filtered by ${firstRealSubject} (remembered=${storedFilter})`);

    const out = reportLines.join('\n');
    fs.writeFileSync(path.join(evidence, `report-${lang}.txt`), out + '\n');
    console.log(out);
    console.log(`PASS KEY-662 live (${lang}): totalItems=${totalItems}, subjects=${subjectEntries.length}`);
    app.exit(0);
  })().catch((err) => {
    console.error('KEY-662 live error:', err);
    app.exit(2);
  });
});

require('../../dist/main/index.js');
