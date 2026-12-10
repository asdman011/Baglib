// Live off-screen verification harness for KEY-594 + KEY-589 (AR RTL & EN LTR).
// Never touches the user's real profile; uses throwaway dir under .baglib-data/.
const { app } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const repo = process.env.BAGLIB_REPO;
const dataDir = path.resolve(process.env.BAGLIB_DATA_DIR);
const evidenceDir = path.resolve(process.env.BAGLIB_LIVE_EVIDENCE);
const lang = process.env.BAGLIB_LIVE_LANG || 'ar';
const filesJson = JSON.parse(process.env.BAGLIB_LIVE_FILES || '[]');

fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(evidenceDir, { recursive: true });
app.setPath('userData', dataDir);
app.setAppPath(repo);

const checks = [];
const check = (name, ok, detail = '') => {
  checks.push({ name, ok: Boolean(ok), detail });
  if (!ok) console.error(`[startup-live:${lang}] FAIL: ${name} ${detail}`);
};

const consoleErrors = [];
const addonDisabledSeen = [];

const origWarn = console.warn;
const origErr = console.error;
console.warn = (...a) => {
  const s = a.join(' ');
  if (/addon-disabled/i.test(s)) addonDisabledSeen.push(s.slice(0, 200));
  origWarn(...a);
};
console.error = (...a) => {
  const s = a.join(' ');
  if (/addon-disabled/i.test(s)) addonDisabledSeen.push(s.slice(0, 200));
  origErr(...a);
};

async function waitFor(fn, timeoutMs = 30_000, stepMs = 100) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = await fn();
    if (val) return val;
    await new Promise(r => setTimeout(r, stepMs));
  }
  return null;
}

let ran = false;
app.on('browser-window-created', (_, win) => {
  if (ran) return;
  ran = true;

  win.webContents.on('console-message', (_e, level, msg) => {
    const s = String(msg);
    if (/addon-disabled/i.test(s)) addonDisabledSeen.push(s.slice(0, 200));
    if (level >= 3 && !s.includes('Electron Security Warning')) {
      consoleErrors.push(s.slice(0, 240));
    }
  });

  const ev = code => win.webContents.executeJavaScript(code, true);

  async function snap(name) {
    win.webContents.invalidate();
    await new Promise(r => setTimeout(r, 250));
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(evidenceDir, `${name}.png`), img.toPNG());
  }

  win.webContents.once('did-finish-load', async () => {
    try {
      const savedDraft = lang === 'ar'
        ? 'مسودة محفوظة للتحقق من التشغيل السريع'
        : 'Saved quick note draft for startup verification';
      const typedSuffix = lang === 'ar' ? ' كتابة مباشرة' : ' typed live';

      // Seed language, onboarding, dashboard layout (with scratchpad & khatmah visible), saved draft, and import 2 real PDFs.
      const seededBooks = await ev(`(async () => {
        localStorage.setItem('baglib-lang', ${JSON.stringify(lang)});
        localStorage.setItem('baglib-theme', 'dark');
        await window.electronAPI.settings.set('onboarding.v1', { seen: true });
        await window.electronAPI.settings.set('dashboard.layout.v1', {
          version: 1,
          modules: [
            { id: 'today', visible: true },
            { id: 'calendar', visible: true },
            { id: 'athan', visible: true },
            { id: 'scratchpad', visible: true },
            { id: 'khatmah', visible: true },
            { id: 'readingGoals', visible: false },
            { id: 'activeReads', visible: false },
            { id: 'studyProgress', visible: false },
            { id: 'studyInsights', visible: false },
            { id: 'studyRhythm', visible: false },
            { id: 'courses', visible: false },
          ],
        });
        await window.electronAPI.settings.set('dashboard.scratchpad.draft.v1', {
          title: '',
          content: ${JSON.stringify(savedDraft)},
          tagsInput: '',
          aliasesInput: '',
          workId: '',
        });
        const files = ${JSON.stringify(filesJson)};
        const existing = await window.electronAPI.getAllBooks();
        const ids = [];
        for (const f of files) {
          const found = existing.find(b => b.filePath === f.filename || b.title === f.title);
          if (found) {
            ids.push({ lang: f.lang, id: found.id, title: found.title });
          } else {
            const added = await window.electronAPI.addBook({
              title: f.title,
              author: f.author,
              format: 'digital',
              digitalFormat: 'pdf',
              filePath: f.filename,
              readingStatus: 'unread',
              readingProgress: 0,
              categories: [],
              tags: [],
            });
            ids.push({ lang: f.lang, id: added.id, title: added.title });
          }
        }
        return ids;
      })()`);

      // Reload cleanly so we test a real cold-like launch with the seeded state and chosen UI language.
      consoleErrors.length = 0;
      addonDisabledSeen.length = 0;
      win.setBounds({ x: -3200, y: 0, width: 1280, height: 820 });
      const reloadDone = new Promise(res => win.webContents.once('did-finish-load', res));
      win.webContents.reload();
      await reloadDone;

      // 1. Wait for splash to close (and stay closed past hydration) and home dashboard to render fully.
      await new Promise(r => setTimeout(r, 400));
      const homeReady = await waitFor(async () => {
        return await ev(`(() => {
          const splash = document.querySelector('[role="dialog"][aria-modal="true"]');
          const dash = document.querySelector('[data-dashboard-view]');
          const cal = document.querySelector('[data-dashboard-module="calendar"] [data-hijri-date]');
          const ph = document.querySelector('[data-quicknote-placeholder]');
          const frame = document.querySelector('iframe[data-quicknote-frame]');
          if (!dash || splash || !cal || !ph) return null;
          if (dash.getAttribute('dir') !== ${JSON.stringify(lang === 'ar' ? 'rtl' : 'ltr')}) return null;
          return {
            dir: dash.getAttribute('dir'),
            hijriCount: document.querySelectorAll('[data-dashboard-module="calendar"] [data-hijri-date]').length,
            placeholderText: ph.innerText,
            placeholderReadOnly: ph.getAttribute('aria-readonly'),
            hasQuickNoteFrameAtLaunch: !!frame,
            resources: performance.getEntriesByType('resource').map(r => r.name),
          };
        })()`);
      }, 25_000, 100);

      check('home-renders-fully', Boolean(homeReady && homeReady.hijriCount >= 28), JSON.stringify({ hijriCount: homeReady?.hijriCount, dir: homeReady?.dir }));
      check('home-direction', homeReady?.dir === (lang === 'ar' ? 'rtl' : 'ltr'), String(homeReady?.dir));
      check('no-quicknote-iframe-at-launch', homeReady?.hasQuickNoteFrameAtLaunch === false, String(homeReady?.hasQuickNoteFrameAtLaunch));
      check('no-research-editor-resource-at-launch', !(homeReady?.resources || []).some(n => n.includes('research-editor/index.html')), '');
      check('quicknote-placeholder-shows-saved-text', Boolean(homeReady?.placeholderText?.includes(savedDraft) && homeReady?.placeholderReadOnly === 'true'), homeReady?.placeholderText?.slice(0, 80) || '');

      await snap(`home-wide-${lang}`);

      // 2. Click quick-note placeholder with a real mouse click -> editor loads, caret lands, and typing works without losing saved text.
      win.webContents.focus();
      await ev(`(() => {
        const ph = document.querySelector('[data-quicknote-placeholder]');
        ph?.scrollIntoView({ block: 'center' });
      })()`);
      await new Promise(r => setTimeout(r, 200));
      const phPt = await ev(`(() => {
        const r = document.querySelector('[data-quicknote-placeholder]')?.getBoundingClientRect();
        return r ? { x: Math.round(r.left + Math.min(80, r.width / 2)), y: Math.round(r.top + 28) } : null;
      })()`);
      if (phPt) {
        win.webContents.sendInputEvent({ type: 'mouseDown', x: phPt.x, y: phPt.y, button: 'left', clickCount: 1 });
        win.webContents.sendInputEvent({ type: 'mouseUp', x: phPt.x, y: phPt.y, button: 'left', clickCount: 1 });
      } else {
        await ev(`document.querySelector('[data-quicknote-placeholder]')?.click()`);
      }

      const engagedState = await waitFor(async () => {
        return await ev(`(() => {
          const ph = document.querySelector('[data-quicknote-placeholder]');
          const loadingInput = document.querySelector('[data-quicknote-loading-input]');
          if (ph || loadingInput) return null;
          const iframe = document.querySelector('iframe[data-quicknote-frame]');
          const cm = document.querySelector('[data-dashboard-module="quick-note-scratchpad"] .cm-content');
          if (iframe) {
            const visible = iframe.style.visibility === 'visible';
            const doc = iframe.contentDocument;
            const inline = doc ? (doc.querySelector('affine-note .inline-editor') || doc.querySelector('.inline-editor')) : null;
            const hasSaved = doc ? (doc.body?.innerText || '').includes(${JSON.stringify(savedDraft.slice(0, 16))}) : false;
            const readyFlag = doc?.documentElement?.dataset?.researchEditorReady === 'true';
            const activeInIframe = document.activeElement === iframe;
            const iframeActive = doc?.activeElement;
            const iframeActiveEditable = Boolean(iframeActive && (iframeActive.isContentEditable || iframeActive.closest?.('.inline-editor')));
            const sel = doc?.getSelection?.();
            const anchor = sel?.anchorNode;
            const anchorEl = anchor && anchor.nodeType === 1 ? anchor : anchor?.parentElement;
            const iframeHasSelection = Boolean(sel && sel.rangeCount > 0 && anchorEl?.closest?.('affine-note .inline-editor'));
            if (visible && inline && hasSaved && readyFlag && iframeHasSelection && iframeActiveEditable) {
              return {
                kind: 'blocksuite',
                activeInIframe,
                iframeActiveTag: iframeActive?.tagName,
                iframeActiveEditable,
                iframeHasSelection,
                text: doc.body.innerText,
              };
            }
            return null;
          }
          if (cm) {
            return { kind: 'codemirror', activeInIframe: false, iframeActiveEditable: true, iframeHasSelection: document.activeElement === cm || cm.contains(document.activeElement), text: cm.textContent || '' };
          }
          return null;
        })()`);
      }, 25_000, 150);

      check('quicknote-placeholder-becomes-editor', Boolean(engagedState), JSON.stringify(engagedState));
      check('quicknote-caret-in-editor', Boolean(engagedState && engagedState.iframeHasSelection && engagedState.iframeActiveEditable), JSON.stringify(engagedState));

      // Type live into the engaged editor using real Chromium char input events (without any second click!).
      for (const ch of typedSuffix) {
        win.webContents.sendInputEvent({ type: 'char', keyCode: ch });
        await new Promise(r => setTimeout(r, 20));
      }
      await new Promise(r => setTimeout(r, 700));

      const afterTyping = await ev(`(() => {
        const iframe = document.querySelector('iframe[data-quicknote-frame]');
        if (iframe?.contentDocument) {
          return iframe.contentDocument.body?.innerText || '';
        }
        const cm = document.querySelector('[data-dashboard-module="quick-note-scratchpad"] .cm-content');
        return cm?.textContent || '';
      })()`);

      check(
        'quicknote-typing-keeps-saved-and-adds-new',
        Boolean(afterTyping.includes(savedDraft.slice(0, 16)) && afterTyping.includes(typedSuffix.trim())),
        afterTyping.slice(0, 140),
      );
      await snap(`quicknote-engaged-${lang}`);

      // 3. Open BOTH real files (Arabic PDF and English PDF) via Library and verify PDF rendering.
      for (const targetBook of seededBooks) {
        await ev(`(() => {
          const launcher = document.querySelector('[data-app-launcher-btn]');
          launcher?.click();
        })()`);
        await new Promise(r => setTimeout(r, 250));
        await ev(`(() => {
          const libBtn = document.querySelector('[data-launcher-item="library"], [data-nav-item="library"]');
          libBtn?.click();
        })()`);
        const foundCard = await waitFor(() => ev(`(() => {
          const cards = [...document.querySelectorAll('[data-library-book-card]')];
          const match = cards.find(c => (c.textContent || '').includes(${JSON.stringify(targetBook.title.slice(0, 18))}));
          if (!match) return false;
          match.scrollIntoView({ block: 'center' });
          const cardReadBtn = [...match.querySelectorAll('button')].find(b => /^(Read|قراءة)$/u.test((b.textContent || '').trim()));
          if (cardReadBtn) {
            cardReadBtn.click();
          } else {
            match.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
          }
          return true;
        })()`), 12_000, 150);

        // Fallback: if card click opened a details view, click its Read button.
        await new Promise(r => setTimeout(r, 400));
        const inTargetReader = await ev(`(document.body?.innerText || '').includes(${JSON.stringify(targetBook.title.slice(0, 14))}) && !!document.querySelector('[data-pdf-native-viewer], [data-reader-header], [data-full-page-reader]')`);
        if (!inTargetReader && foundCard) {
          await ev(`(() => {
            const modal = document.querySelector('[role="dialog"]');
            const readBtn = modal && [...modal.querySelectorAll('button')].find(b => /^(Read|قراءة)$/u.test((b.textContent || '').trim()));
            if (readBtn) { readBtn.click(); return; }
            const cards = [...document.querySelectorAll('[data-library-book-card]')];
            const match = cards.find(c => (c.textContent || '').includes(${JSON.stringify(targetBook.title.slice(0, 18))}));
            match?.click();
          })()`);
        }

        const pdfRendered = await waitFor(async () => {
          return await ev(`(() => {
            const titleOk = (document.body?.innerText || '').includes(${JSON.stringify(targetBook.title.slice(0, 14))});
            const spinning = !!document.querySelector('[data-full-page-reader] .animate-spin, [data-pdf-native-viewer] .animate-spin');
            const canvases = [...document.querySelectorAll('canvas')].filter(c => c.width > 100 && c.height > 100);
            if (!titleOk || spinning || canvases.length === 0) return null;
            return { canvasCount: canvases.length, w: canvases[0].width, h: canvases[0].height };
          })()`);
        }, 25_000, 200);

        check(`open-real-pdf-${targetBook.lang}`, Boolean(pdfRendered), JSON.stringify({ book: targetBook.title, pdfRendered }));
        if (targetBook.lang === lang) {
          await snap(`reader-${lang}`);
        }
      }

      // 4. Return to Home Dashboard and check 360 px narrow viewport (0 px horizontal overflow).
      await ev(`(() => {
        const launcher = document.querySelector('[data-app-launcher-btn]');
        launcher?.click();
      })()`);
      await new Promise(r => setTimeout(r, 250));
      await ev(`(() => {
        const dashBtn = document.querySelector('[data-launcher-item="dashboard"], [data-nav-item="dashboard"]');
        dashBtn?.click();
      })()`);
      await waitFor(() => ev(`!!document.querySelector('[data-dashboard-view]')`), 10_000, 100);
      win.setBounds({ x: -3200, y: 0, width: 360, height: 780 });
      await new Promise(r => setTimeout(r, 500));

      const narrow = await ev(`(() => ({
        innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      }))()`);
      check('narrow-360-no-overflow', Boolean(narrow && narrow.overflow <= 2), JSON.stringify(narrow));
      await snap(`home-360-${lang}`);

      // 5. Turn Quran off and reload to verify zero addon-disabled errors at launch.
      await ev(`window.electronAPI.addons.setEnabled('quran', false)`);
      addonDisabledSeen.length = 0;
      const reloadOffDone = new Promise(res => win.webContents.once('did-finish-load', res));
      win.setBounds({ x: -3200, y: 0, width: 1280, height: 820 });
      win.webContents.reload();
      await reloadOffDone;
      await waitFor(() => ev(`!document.querySelector('[role="dialog"][aria-modal="true"]') && !!document.querySelector('[data-dashboard-view]')`), 20_000, 100);
      await new Promise(r => setTimeout(r, 1500));

      check('zero-addon-disabled-errors-with-quran-off', addonDisabledSeen.length === 0, JSON.stringify(addonDisabledSeen));
      check('zero-renderer-console-errors', consoleErrors.length === 0, JSON.stringify(consoleErrors));

      console.log('LIVE_JSON ' + JSON.stringify({ lang, checks, consoleErrors, addonDisabledSeen }));
      app.exit(checks.every(c => c.ok) ? 0 : 1);
    } catch (error) {
      console.error('[startup-live] Fatal:', error);
      console.log('LIVE_JSON ' + JSON.stringify({ lang, checks, error: String(error), consoleErrors, addonDisabledSeen }));
      app.exit(1);
    }
  });
});

require(path.join(repo, 'dist/main/index.js'));
