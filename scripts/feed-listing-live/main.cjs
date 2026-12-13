// KEY-660 live check: syncs BBC, New Scientist, Al Jazeera (English) and Al Jazeera Arabic through the real
// Electron app (net.fetch + hidden Chromium fallback + sync scheduler + listing guard) on a throwaway profile.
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

// Simple mirror of listing check for verifying stored URLs in the live report
function looksLikeHomeOrSection(rawUrl, sourceUrl) {
  try {
    const u = new URL(rawUrl);
    const s = new URL(sourceUrl);
    const segs = u.pathname.split('/').filter(Boolean);
    const sSegs = s.pathname.split('/').filter(Boolean);
    const hostA = u.hostname.toLowerCase().replace(/^(www|m|amp)\./, '');
    const hostB = s.hostname.toLowerCase().replace(/^(www|m|amp)\./, '');
    if (hostA === hostB && segs.join('/') === sSegs.join('/') && !u.search) return true;
    if (segs.length === 0) return true;
    return false;
  } catch {
    return false;
  }
}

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
    await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: ${JSON.stringify(lang)} })`);

    const reportLines = [`# KEY-660 live sync (${lang})`];
    let reachableCount = 0;
    let badListingTotal = 0;

    for (const src of SOURCES) {
      const added = await evaluate(
        `window.electronAPI.feed.addSource({ title: ${JSON.stringify(src.title)}, url: ${JSON.stringify(src.url)}, feedUrl: ${JSON.stringify(src.feedUrl)}, sourceType: 'rss', domainPillar: 'dunya' })`,
      );
      const sourceId = added?.source?.id || added?.id;
      if (!sourceId) {
        reportLines.push(`FAIL ${src.title}: could not add source (${JSON.stringify(added)})`);
        badListingTotal += 1;
        continue;
      }
      // Sync twice to verify repeated refreshes
      const r1 = await evaluate(`window.electronAPI.feed.refresh({ scope: 'source', sourceId: ${JSON.stringify(sourceId)} })`);
      const r2 = await evaluate(`window.electronAPI.feed.refresh({ scope: 'source', sourceId: ${JSON.stringify(sourceId)} })`);
      const items = await evaluate(`window.electronAPI.feed.listItems({ sourceId: ${JSON.stringify(sourceId)}, limit: 200 })`);
      const bad = items.filter((it) => looksLikeHomeOrSection(it.url, src.url));
      badListingTotal += bad.length;
      if (items.length > 0) reachableCount += 1;
      const err1 = r1?.failedSources?.[0]?.error || '';
      reportLines.push(
        `${bad.length ? 'FAIL' : items.length > 0 ? 'PASS' : 'UNREACHABLE'} ${src.title}: ${items.length} items stored, ${bad.length} homepage/section stored` +
          `${err1 ? ` (sync note: ${err1})` : ''}`,
      );
      for (const it of items.slice(0, 3)) {
        reportLines.push(`    kept: ${it.url}`);
      }
      for (const it of bad) {
        reportLines.push(`    BAD: ${it.url}`);
      }
    }

    // Open Feed view in the UI and take a screenshot for visual confirmation
    await win.loadURL(process.env.BAGLIB_DEV_URL || 'http://localhost:3000');
    await until(`document.documentElement.lang === ${JSON.stringify(lang)} && !!document.querySelector('[data-app-shell]')`, 'app lang');
    await until("!document.querySelector('[data-splash-brand]')", 'splash');
    await evaluate("document.querySelector('[data-nav-item=feed]')?.click()");
    await until("!!document.querySelector('[data-feed-stream-pane]')", 'feed stream');
    await pause(800);
    const png = (await win.webContents.capturePage()).toPNG();
    fs.writeFileSync(path.join(evidence, `feed-listing-${lang}.png`), png);

    const out = reportLines.join('\n');
    fs.writeFileSync(path.join(evidence, `report-${lang}.txt`), out + '\n');
    console.log(out);
    console.log(`SUMMARY ${lang}: reachable=${reachableCount}/${SOURCES.length} bad=${badListingTotal}`);
    // Require at least 2 sources reachable and 0 homepage/listing items stored
    const ok = reachableCount >= 2 && badListingTotal === 0;
    app.exit(ok ? 0 : 1);
  })().catch((err) => {
    console.error('KEY-660 live error:', err);
    app.exit(2);
  });
});

require('../../dist/main/index.js');
