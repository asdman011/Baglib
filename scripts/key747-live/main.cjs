// KEY-747 live check: import real DOCX + promote Feed articles (with lead image & without image), verify covers in AR & EN.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.BAGLIB_K747_PROFILE;
const evidence = process.env.BAGLIB_K747_EVIDENCE;
const lang = process.env.BAGLIB_K747_LANG === 'en' ? 'en' : 'ar';
const theme = process.env.BAGLIB_K747_THEME === 'light' ? 'light' : 'dark';
const feedBaseUrl = process.env.BAGLIB_K747_FEED_URL;

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let started = false;

require('../../dist/main/index.js');

app.on('browser-window-created', (_event, win) => {
  if (started) return;
  started = true;
  const consoleErrors = [];
  const pageErrors = [];

  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 3 && !/::highlight|Download the React DevTools|net::ERR_/u.test(message)) {
      consoleErrors.push(message.slice(0, 400));
    }
  });
  win.webContents.on('render-process-gone', (_e, details) => {
    pageErrors.push(`render-process-gone: ${JSON.stringify(details)}`);
  });

  const evaluate = (code) =>
    win.webContents.executeJavaScript(code, true).catch((err) => {
      throw new Error(`${err.message} :: ${code.slice(0, 180)}`);
    });

  const until = async (code, label, tries = 180, every = 250) => {
    for (let i = 0; i < tries; i += 1) {
      try {
        if (await evaluate(code)) return;
      } catch { /* still loading */ }
      await pause(every);
    }
    throw new Error(`timed out: ${label}`);
  };

  const shot = async (name) => {
    win.webContents.invalidate();
    await pause(300);
    const out = path.join(evidence, `${lang}-${theme}-${name}.png`);
    fs.writeFileSync(out, (await win.webContents.capturePage()).toPNG());
    return out;
  };

  (async () => {
    win.setContentSize(1400, 900);
    await until('!!window.electronAPI?.settings && !!window.electronAPI?.importDigitalFile && !!window.electronAPI?.feed', 'api');
    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true })");
    await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`).catch(() => undefined);
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}'); localStorage.setItem('baglib-theme', '${theme}');`);

    // 1. Copy a real DOCX from the read-only course corpus (never touch original) into throwaway profile & import it
    const sourceDocx = 'U:\\Cources\\الجامعة\\السنة الرابعة والأخيرة بإذن الله\\الترم الأول\\إحصاء رياضي\\Mathematical Statistics Study Guide.docx';
    const localDocx = path.join(profile, 'Mathematical Statistics Study Guide.docx');
    fs.copyFileSync(sourceDocx, localDocx);

    const docxRes = await evaluate(`window.electronAPI.importDigitalFile(${JSON.stringify({
      filePath: localDocx,
      customTitle: 'Mathematical Statistics Study Guide (DOCX)',
      readingStatus: 'unread',
    })})`);

    // 2. Promote a real Feed article with og:image AND a Feed article with no images
    // Seed both into baglib_feed.sqlite, then call IPC feed.promoteToLibrary
    await evaluate("window.electronAPI.feed.listLists()"); // ensures feed DB is initialized
    const Database = require('better-sqlite3');
    const feedDbPath = path.join(profile, 'partitions', 'baglib_feed.sqlite');
    const fdb = new Database(feedDbPath);
    const nowIso = new Date().toISOString();
    fdb.prepare(`INSERT OR IGNORE INTO feed_sources (id, title, url, feed_url, source_type, enabled, created_at, updated_at) VALUES (?, ?, ?, ?, 'rss', 1, ?, ?)`)
      .run('k747-src', 'KEY-747 Test Feed', `${feedBaseUrl}`, `${feedBaseUrl}/feed.xml`, nowIso, nowIso);
    fdb.prepare(`INSERT OR REPLACE INTO feed_items (id, source_id, guid, title, url, author, summary, content_html, content_markdown, thumbnail_url, media_type, published_at, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'article', ?, ?)`)
      .run(
        'k747-item-cover',
        'k747-src',
        'k747-guid-cover',
        'مقال بحثي حول أصول الفقه',
        `${feedBaseUrl}/article-with-cover`,
        'د. باحث تجريبي',
        'ملخص تجريبي',
        null,
        null,
        null,
        nowIso,
        nowIso
      );
    fdb.prepare(`INSERT OR REPLACE INTO feed_items (id, source_id, guid, title, url, author, summary, content_html, content_markdown, thumbnail_url, media_type, published_at, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'article', ?, ?)`)
      .run(
        'k747-item-nocover',
        'k747-src',
        'k747-guid-nocover',
        'Plain Text Feed Essay',
        `${feedBaseUrl}/article-no-cover`,
        'Sample Essayist',
        'Plain summary',
        null,
        null,
        null,
        nowIso,
        nowIso
      );
    fdb.close();

    const feedCoverRes = await evaluate("window.electronAPI.feed.promoteToLibrary({ itemId: 'k747-item-cover', preferPdf: false })");
    const feedNoCoverRes = await evaluate("window.electronAPI.feed.promoteToLibrary({ itemId: 'k747-item-nocover', preferPdf: false })");

    const allBooks = await evaluate("window.electronAPI.getAllBooks()");
    const docxBook = allBooks.find((b) => b.id === docxRes?.workId);
    const feedCoverBook = allBooks.find((b) => b.id === feedCoverRes?.workId);

    // Reload and navigate to Library to verify covers render in the live DOM
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-shell');
    await until("!document.querySelector('[data-splash-brand]')", 'splash-gone');
    await evaluate(`document.documentElement.classList.toggle('dark', ${theme === 'dark'});`);

    const directNav = await evaluate("!!document.querySelector('[data-nav-item=\"library\"]')");
    if (directNav) {
      await evaluate("document.querySelector('[data-nav-item=\"library\"]').click()");
    } else {
      await evaluate("document.querySelector('[data-app-launcher]')?.click()");
      await until("!!document.querySelector('[data-app-launcher-panel=\"open\"] [data-nav-item=\"library\"]')", 'launcher-library');
      await evaluate("document.querySelector('[data-app-launcher-panel=\"open\"] [data-nav-item=\"library\"]').click()");
    }

    await until(
      `[...document.querySelectorAll('[data-library-book-card]')].some(c => (c.getAttribute('aria-label') || '').includes('Mathematical Statistics Study Guide'))`,
      'docx-card-mounted'
    );
    // Wait for both cover images to finish loading
    await until(
      `(() => {
        const cards = [...document.querySelectorAll('[data-library-book-card]')];
        const docxCard = cards.find(c => (c.getAttribute('aria-label') || '').includes('Mathematical Statistics Study Guide'));
        const feedCard = cards.find(c => (c.getAttribute('aria-label') || '').includes('مقال بحثي حول أصول الفقه'));
        const img1 = docxCard?.querySelector('[data-book-cover] img');
        const img2 = feedCard?.querySelector('[data-book-cover] img');
        return !!img1 && img1.complete && img1.naturalWidth > 0 && !!img2 && img2.complete && img2.naturalWidth > 0;
      })()`,
      'covers-loaded'
    );
    await pause(300);

    const uiCheck = await evaluate(`(() => {
      const cards = [...document.querySelectorAll('[data-library-book-card]')];
      const docxCard = cards.find(c => (c.getAttribute('aria-label') || '').includes('Mathematical Statistics Study Guide'));
      const feedCard = cards.find(c => (c.getAttribute('aria-label') || '').includes('مقال بحثي حول أصول الفقه'));
      const plainCard = cards.find(c => (c.getAttribute('aria-label') || '').includes('Plain Text Feed Essay'));
      const docxImg = docxCard?.querySelector('[data-book-cover] img');
      const feedImg = feedCard?.querySelector('[data-book-cover] img');
      return {
        docxCoverLoadedInUi: !!docxImg && docxImg.complete && docxImg.naturalWidth > 0,
        docxImgWidth: docxImg?.naturalWidth || 0,
        feedCoverLoadedInUi: !!feedImg && feedImg.complete && feedImg.naturalWidth > 0,
        feedImgWidth: feedImg?.naturalWidth || 0,
        feedNoCoverShowsPlaceholder: !!plainCard?.querySelector('[data-no-cover-placeholder]'),
      };
    })()`);

    const screenshots = [await shot('library-covers')];

    fs.writeFileSync(
      path.join(evidence, `result-${lang}-${theme}.json`),
      JSON.stringify({
        docxImportSuccess: Boolean(docxRes?.success),
        docxCoverPath: docxBook?.coverImage || null,
        docxCoverExists: Boolean(docxBook?.coverImage && fs.existsSync(docxBook.coverImage)),
        feedWithCoverSuccess: Boolean(feedCoverRes?.success),
        feedCoverPath: feedCoverBook?.coverImage || null,
        feedCoverIsLocalPath: Boolean(feedCoverBook?.coverImage && !feedCoverBook.coverImage.startsWith('file://') && fs.existsSync(feedCoverBook.coverImage)),
        feedNoCoverSuccess: Boolean(feedNoCoverRes?.success),
        ...uiCheck,
        screenshots,
        consoleErrors,
        pageErrors,
      }, null, 2)
    );
    app.exit(0);
  })().catch((err) => {
    fs.writeFileSync(path.join(evidence, `error-${lang}-${theme}.txt`), String(err?.stack || err));
    app.exit(1);
  });
});
