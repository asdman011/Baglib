// KEY-653 live check: memorisation cards screen in Arabic and English (empty, UI-added card, IPC-added card, review).
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.BAGLIB_MEMORISE_PROFILE;
const evidence = process.env.BAGLIB_MEMORISE_EVIDENCE;
const lang = process.env.BAGLIB_MEMORISE_LANG === 'en' ? 'en' : 'ar';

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
      throw new Error(`${err.message} :: ${code.slice(0, 140)}`);
    });
  const until = async (code, label, tries = 150, every = 300) => {
    for (let i = 0; i < tries; i++) {
      try {
        if (await evaluate(code)) return;
      } catch {
        /* still loading */
      }
      await pause(every);
    }
    throw new Error(`timed out: ${label}`);
  };
  const shot = async (name) => {
    win.webContents.invalidate();
    await pause(350);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(evidence, `${lang}-${name}.png`), img.toPNG());
    return img;
  };
  const inspectCardFrame = async (img) => {
    const domRect = await evaluate(`(() => {
      const f = document.querySelector('[data-card-frame]');
      if (!f) return null;
      const r = f.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height), side: f.dataset.cardSide || '' };
    })()`);
    const subframes = win.webContents.mainFrame.framesInSubtree.filter((f) => f !== win.webContents.mainFrame);
    let inner = null;
    for (const f of subframes) {
      try {
        const info = await f.executeJavaScript(`(() => {
          const card = document.getElementById('card-content');
          if (!card) return null;
          const hr = document.documentElement.getBoundingClientRect();
          const br = document.body.getBoundingClientRect();
          const cr = card.getBoundingClientRect();
          return {
            htmlWidth: Math.round(hr.width),
            htmlHeight: Math.round(hr.height),
            bodyHeight: Math.round(br.height),
            cardWidth: Math.round(cr.width),
            cardHeight: Math.round(cr.height),
            text: (card.innerText || '').trim().slice(0, 200),
          };
        })()`);
        if (info) {
          inner = info;
          break;
        }
      } catch {
        /* frame navigating */
      }
    }
    let nonBgPixels = 0;
    if (domRect && domRect.width > 10 && domRect.height > 10 && img) {
      const cropped = img.crop({
        x: Math.max(0, domRect.x + 2),
        y: Math.max(0, domRect.y + 2),
        width: Math.max(1, domRect.width - 4),
        height: Math.max(1, domRect.height - 4),
      });
      const bmp = cropped.toBitmap();
      const b0 = bmp[0];
      const g0 = bmp[1];
      const r0 = bmp[2];
      for (let i = 0; i < bmp.length; i += 4) {
        if (Math.abs(bmp[i] - b0) + Math.abs(bmp[i + 1] - g0) + Math.abs(bmp[i + 2] - r0) > 28) {
          nonBgPixels += 1;
        }
      }
    }
    return { domRect, inner, nonBgPixels };
  };
  const inspectView = () =>
    evaluate(`(() => {
      const cardsView = document.querySelector('[data-knowledge-cards-view]');
      const savedCards = document.querySelector('[data-saved-cards]');
      const deckMgr = document.querySelector('[data-deck-manager]');
      const reviewScreen = document.querySelector('[data-srs-review-screen]');
      const rect = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { w: Math.round(r.width), h: Math.round(r.height) };
      };
      const text = (cardsView || document.querySelector('main'))?.innerText?.trim() || '';
      return {
        dir: document.documentElement.dir,
        lang: document.documentElement.lang,
        cardsViewRect: rect(cardsView),
        savedCardsRect: rect(savedCards),
        deckMgrRect: rect(deckMgr),
        reviewScreenRect: rect(reviewScreen),
        hasEmptyState: !!document.querySelector('[data-cards-empty-state]'),
        hasEmptyAddBtn: !!document.querySelector('[data-empty-add-card-btn]'),
        hasEmptyReviewState: !!document.querySelector('[data-srs-empty-state]'),
        deckRows: document.querySelectorAll('[data-deck-node]').length,
        hasSrsCard: !!document.querySelector('[data-srs-card]'),
        hasAnswer: !!document.querySelector('[data-srs-answer]'),
        textLength: text.length,
        textSample: text.slice(0, 260),
      };
    })()`);

  (async () => {
    win.setContentSize(1440, 960);
    await until('!!window.electronAPI', 'api');
    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true })");
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`).catch(() => undefined);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-lang');
    await until("!document.querySelector('[data-splash-brand]')", 'splash');
    await pause(800);

    // 1. Fresh profile (empty): open Knowledge Cards from navigation
    const navFound = await evaluate(`(() => {
      const btn = document.querySelector('[data-nav-item="notes-cards"]');
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    await until("!!document.querySelector('[data-cards-empty-state]')", 'empty-state');
    const emptyDecksState = await inspectView();
    await shot('1-empty-cards-view');

    // Empty review screen
    await evaluate("window.dispatchEvent(new CustomEvent('baglib:start-review', { detail: { deckId: null } }))");
    await until("!!document.querySelector('[data-srs-empty-state]')", 'empty-review');
    const emptyReviewState = await inspectView();
    await shot('2-empty-review');

    // Click Add card button right from empty review state -> opens NoteEditorModal with default deck selected
    const front1 = lang === 'ar' ? 'ما أركان القياس الأربعة؟' : 'What are the four pillars of Qiyas?';
    const back1 = lang === 'ar' ? 'الأصل، والفرع، وحكم الأصل، والعلة.' : 'Original case, new case, ruling of the original case, and effective cause.';
    await evaluate("document.querySelector('[data-srs-add-card-btn]').click()");
    await until("!!document.querySelector('[data-note-deck-select]') && document.querySelectorAll('[role=\"dialog\"] textarea').length >= 2", 'note-editor-open');
    await pause(300);
    await evaluate(`(() => {
      const areas = [...document.querySelectorAll('[role="dialog"] textarea')];
      const set = (el, val) => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, val);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      };
      set(areas[0], ${JSON.stringify(front1)});
      set(areas[1], ${JSON.stringify(back1)});
    })()`);
    await pause(300);
    await evaluate("document.querySelector('[data-save-note-btn]').click()");
    await until("!document.querySelector('[data-note-deck-select]')", 'note-editor-closed');
    await until("document.querySelectorAll('[data-deck-node]').length >= 1", 'ui-added-deck-visible');
    const uiAddedDeckVisible = await evaluate("document.querySelectorAll('[data-deck-node]').length >= 1");

    // Also add a second card via knowledgeCards IPC (simulating highlight/popover flow)
    const front2 = lang === 'ar' ? 'ما تعريف الفقه لغةً واصطلاحًا؟' : 'What is the definition of Fiqh?';
    const back2 = lang === 'ar' ? 'الفهم، والعلم بالأحكام الشرعية العملية المكتسب من أدلتها التفصيلية.' : 'Understanding; knowledge of practical legal rulings from their detailed evidences.';
    const saved = await evaluate(`window.electronAPI.knowledgeCards.save(${JSON.stringify({ front: front2, back: back2, sourceKind: 'note', sourceRef: 'note:key653' })})`);
    const savedId = saved?.data?.id ?? saved?.id;
    await evaluate(`window.electronAPI.knowledgeCards.setMemorizing(${JSON.stringify(savedId)}, true)`);
    await evaluate("window.dispatchEvent(new Event('baglib:knowledge-card-saved'))");
    await pause(700);

    const withCardsDecksState = await inspectView();
    await shot('3-with-cards-decks');

    // Open deck overview -> Study Now -> review card front & back
    await evaluate("document.querySelector('[data-deck-open]').click()");
    await until("!!document.querySelector('[data-deck-study-now]')", 'deck-overview');
    await shot('4-with-cards-overview');

    await evaluate("document.querySelector('[data-deck-study-now]').click()");
    await until("!!document.querySelector('[data-srs-card]') && !!document.querySelector('[data-card-frame]')", 'review-card-front');
    await pause(700);
    const reviewFrontState = await inspectView();
    const frontShot = await shot('5-with-cards-review-front');
    const cardFrameFront = await inspectCardFrame(frontShot);

    await evaluate("document.querySelector('[data-srs-reveal]').click()");
    await until("!!document.querySelector('[data-srs-rating=\"3\"]')", 'review-card-back');
    await pause(700);
    const reviewBackState = await inspectView();
    const backShot = await shot('6-with-cards-review-back');
    const cardFrameBack = await inspectCardFrame(backShot);

    await evaluate("document.querySelector('[data-srs-rating=\"3\"]').click()");
    await pause(700);
    const graded = true;
    await shot('7-with-cards-review-after');

    const result = {
      lang,
      navFound,
      emptyDecksState,
      emptyReviewState,
      uiAddedDeckVisible,
      withCardsDecksState,
      reviewFrontState,
      cardFrameFront,
      reviewBackState,
      cardFrameBack,
      graded,
      consoleErrors,
      pageErrors,
    };
    fs.writeFileSync(path.join(evidence, `result-${lang}.json`), JSON.stringify(result, null, 2));
    app.exit(0);
  })().catch(async (err) => {
    fs.writeFileSync(path.join(evidence, `error-${lang}.txt`), String(err?.stack || err));
    try {
      await shot('failure');
    } catch {
      /* ignore */
    }
    app.exit(1);
  });
});
