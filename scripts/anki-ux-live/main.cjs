const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const directory = process.env.BAGLIB_ANKI_LIVE_DIR;
const shotsDir = process.env.BAGLIB_ANKI_SHOTS_DIR;
const realFiles = JSON.parse(process.env.BAGLIB_ANKI_REAL_FILES || '{}');

app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
let started = false;
const pause = ms => new Promise(r => setTimeout(r, ms));

app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;

  const consoleErrors = [];
  win.webContents.on('console-message', (_e, level, msg) => {
    if (level >= 3) consoleErrors.push(msg);
  });
  win.webContents.on('did-finish-load', () => {
    win.webContents
      .executeJavaScript("window.electronAPI?.settings?.set('onboarding.v1',{seen:true})")
      .catch(() => {});
  });

  const evaluate = code =>
    win.webContents.executeJavaScript(code, true).catch(err => {
      throw new Error(`${err.message} :: ${code.slice(0, 180)}`);
    });

  const until = async (expr, maxTries = 120) => {
    for (let i = 0; i < maxTries; i++) {
      try {
        if (await evaluate(expr)) return;
      } catch {}
      await pause(300);
    }
    throw new Error(`Timed out waiting for: ${expr}`);
  };

  const shot = async (name, minW, minH) => {
    await pause(350);
    const overflow = await evaluate(
      'document.documentElement.scrollWidth > window.innerWidth + 16',
    );
    assert.equal(overflow, false, `Horizontal overflow detected on shot ${name}`);
    const png = (await win.webContents.capturePage()).toPNG();
    await fs.promises.writeFile(path.join(shotsDir, `${name}.png`), png);
    assert.ok(png.length > 5000, `Screenshot ${name} unexpectedly empty`);
    if (minW && minH) {
      const dims = await evaluate('[window.innerWidth, window.innerHeight]');
      assert.ok(dims[0] <= minW + 24, `Viewport width mismatch on ${name}: ${dims[0]}`);
    }
  };

  const setInputValue = async (selector, val) => {
    await evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) throw new Error('Missing element: ' + ${JSON.stringify(selector)});
      const proto = el.tagName === 'SELECT'
        ? HTMLSelectElement.prototype
        : el.tagName === 'TEXTAREA'
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(String(val))});
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
  };

  const runLanguagePass = async (lang, theme) => {
    console.log(`[anki-ux-live] Starting pass lang=${lang} theme=${theme}`);
    win.setContentSize(1280, 900);
    await until('!!window.electronAPI?.knowledgeCards?.deckOverview && !!document.querySelector("[data-app-shell]")');
    await evaluate(
      `localStorage.setItem('baglib-lang', ${JSON.stringify(lang)}); localStorage.setItem('baglib-theme', ${JSON.stringify(theme)});`,
    );
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === ${JSON.stringify(lang)} && !!window.electronAPI?.knowledgeCards?.deckOverview && !!document.querySelector("[data-app-shell]")`);
    await evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await pause(600);

    const docDir = await evaluate('document.documentElement.dir');
    assert.equal(docDir, lang === 'ar' ? 'rtl' : 'ltr', `Expected dir for ${lang}`);

    // Verify real-file existence without touching source originals, and create realistic cards/decks
    const realFilePath = lang === 'ar' ? realFiles.ar : realFiles.en;
    assert.ok(fs.existsSync(realFilePath), `Real file missing: ${realFilePath}`);
    const realSizeKb = Math.round(fs.statSync(realFilePath).size / 1024);

    const parentName = lang === 'ar' ? 'الفِقْهُ وَالأُصُولُ' : 'Jurisprudence & Legal Maxims';
    const childName = lang === 'ar' ? 'القَوَاعِدُ الفِقْهِيَّةُ' : 'Al-Qawaid Al-Fiqhiyya';
    const mixedTitle =
      lang === 'ar'
        ? `مُخْتَصَرُ الكِتَابِ — ${realFiles.arTitle}`
        : `Kitab Al-Ilm — ${realFiles.enTitle}`;

    const parentDeck = await evaluate(
      `window.electronAPI.knowledgeCards.createDeck({ name: ${JSON.stringify(parentName)} })`,
    );
    const childDeck = await evaluate(
      `window.electronAPI.knowledgeCards.createDeck({ name: ${JSON.stringify(childName)}, parentId: ${JSON.stringify(parentDeck.id)} })`,
    );

    await evaluate(`window.electronAPI.cardNotes.saveNote({
      noteTypeId: 'stock-basic',
      deckId: ${JSON.stringify(childDeck.id)},
      sourceRef: 'note:real-' + ${JSON.stringify(lang)},
      fields: {
        Front: ${JSON.stringify(
          lang === 'ar'
            ? `مَا المَقْصُودُ بِقَاعِدَةِ: «الأُمُورُ بِمَقَاصِدِهَا»؟ (${mixedTitle}, ${realSizeKb} KB)`
            : `What is the legal maxim: "الأُمُورُ بِمَقَاصِدِهَا" (Acts are judged by intentions)? [${mixedTitle}, ${realSizeKb} KB]`,
        )},
        Back: ${JSON.stringify(
          lang === 'ar'
            ? 'تَعْنِي أَنَّ أَعْمَالَ المُكَلَّفِ وَتَصَرُّفَاتِهِ تَتَبَدَّلُ أَحْكَامُهَا بِحَسَبِ النِّيَّةِ وَالقَصْدِ، وَدَلِيلُهَا حَدِيثُ: «إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ».'
            : 'Deeds and legal rulings follow intent (Niyyah), grounded in the Prophetic hadith "Innama al-a‘malu bin-niyyat".',
        )},
      }
    })`);
    await evaluate(`window.electronAPI.cardNotes.saveNote({
      noteTypeId: 'stock-basic',
      deckId: ${JSON.stringify(childDeck.id)},
      sourceRef: 'note:real-2-' + ${JSON.stringify(lang)},
      fields: {
        Front: ${JSON.stringify(
          lang === 'ar'
            ? 'مَا مَعْنَى قَاعِدَةِ «اليَقِينُ لَا يَزُولُ بِالشَّكِّ»؟'
            : 'Explain "اليَقِينُ لَا يَزُولُ بِالشَّكِّ" (Certainty is not overruled by doubt).',
        )},
        Back: ${JSON.stringify(
          lang === 'ar'
            ? 'الأَصْلُ الثَّابِتُ بِيَقِينٍ يَبْقَى عَلَى حَالِهِ حَتَّى يَقُومَ دَلِيلٌ يَقِينِيٌّ عَلَى زَوَالِهِ.'
            : 'An established state of certainty remains legally binding until an equally certain proof overturns it.',
        )},
      }
    })`);

    // Navigate to Knowledge Cards -> Anki Decks view
    await evaluate("document.querySelector('[data-nav-item=notes]').click()");
    await until('!!document.querySelector("[data-nav-item=notes-cards]")');
    await evaluate("document.querySelector('[data-nav-item=notes-cards]').click()");
    await until(`!!document.querySelector('[data-deck-manager]') && !!document.querySelector('[data-deck-node=${JSON.stringify(childDeck.id)}]')`);

    assert.equal(await evaluate('!!document.querySelector("[data-anki-topbar]")'), true);
    await shot(`${lang}-${theme}-1280-01-decks`);

    // Test subdeck collapse toggle persistence
    await evaluate(`document.querySelector('[data-deck-collapse=${JSON.stringify(parentDeck.id)}]').click()`);
    await until(`!document.querySelector('[data-deck-node=${JSON.stringify(childDeck.id)}]')`);
    await evaluate(`document.querySelector('[data-deck-collapse=${JSON.stringify(parentDeck.id)}]').click()`);
    await until(`!!document.querySelector('[data-deck-node=${JSON.stringify(childDeck.id)}]')`);

    // Open Deck Overview Screen by clicking child deck
    await evaluate(`document.querySelector('[data-deck-open=${JSON.stringify(childDeck.id)}]').click()`);
    await until(`!!document.querySelector('[data-deck-overview=${JSON.stringify(childDeck.id)}]')`);
    assert.equal(await evaluate('document.querySelector("[data-overview-count=new]").textContent.trim()'), '2');
    await shot(`${lang}-${theme}-1280-02-overview`);

    // Custom Study: increase today's new card limit cleanly + verify
    await evaluate("document.querySelector('[data-overview-custom-study]').click()");
    await until('!!document.querySelector("[data-custom-study-modal]")');
    await evaluate("document.querySelector('[data-custom-study-submit]').click()");
    await until('!document.querySelector("[data-custom-study-modal]")');

    // Open Anki Deck Options modal via Overview Options button
    await evaluate("document.querySelector('[data-overview-options]').click()");
    await until('!!document.querySelector("[data-deck-options-modal]")');
    assert.equal(await evaluate("document.querySelectorAll('[data-srs-day]').length"), 7);
    await shot(`${lang}-${theme}-1280-03-options-top`);

    // Enable timer + scroll to Easy Days and capture
    await evaluate(`(() => {
      const m = document.querySelector('[data-deck-options-modal] .overflow-y-auto');
      m.scrollTop = m.scrollHeight;
    })()`);
    await pause(250);
    await shot(`${lang}-${theme}-1280-04-options-bottom`);

    // Set timer checkbox via DOM and Save
    await evaluate(`(() => {
      const inputs = [...document.querySelectorAll('[data-deck-options-modal] [data-options-section="timers"] input[type="checkbox"]')];
      if (inputs[0] && !inputs[0].checked) inputs[0].click();
    })()`);
    await evaluate("document.querySelector('[data-preset-save-btn]').click()");
    await until('!document.querySelector("[data-deck-options-modal]")');

    // Study Now -> Anki Reviewer Screen
    await evaluate(`document.querySelector('[data-deck-study-now=${JSON.stringify(childDeck.id)}]').click()`);
    await until('!!document.querySelector("[data-srs-review-screen]") && !!document.querySelector("[data-srs-card]")');
    // Immediate Space reveal by default (no mandatory confidence gate)
    assert.equal(await evaluate('document.querySelector("[data-srs-reveal]").disabled'), false);
    assert.equal(await evaluate('!!document.querySelector("[data-srs-confidence-group]")'), false);
    await shot(`${lang}-${theme}-1280-05-reviewer-q`);

    await evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }))");
    await until('!!document.querySelector("[data-srs-answer]") && !!document.querySelector("[data-srs-rating=\\"3\\"]")');
    await shot(`${lang}-${theme}-1280-06-reviewer-a`);

    // Open More -> Card Info modal
    await evaluate("document.querySelector('[data-srs-more]').click()");
    await until('!!document.querySelector("[data-srs-more-info]")');
    await evaluate("document.querySelector('[data-srs-more-info]').click()");
    await until('!!document.querySelector("[data-card-info-modal]")');
    await evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await until('!document.querySelector("[data-card-info-modal]")');

    // Grade Good (3)
    await evaluate("document.querySelector('[data-srs-rating=\"3\"]').click()");
    await until('document.querySelector("[data-srs-new-count]")?.textContent?.trim() === "1"');

    // Return to Decks and test Browse & Stats & 480px narrow layout
    await evaluate("document.querySelector('[data-anki-nav=\"decks\"]').click()");
    await until('!!document.querySelector("[data-deck-manager]")');

    if (lang === 'en') {
      await evaluate("document.querySelector('[data-anki-nav=\"browse\"]').click()");
      await until('!!document.querySelector("[data-revision-browser]")');
      await shot(`${lang}-${theme}-1280-07-browse`);
      await evaluate("document.querySelector('[data-anki-nav=\"decks\"]').click()");
      await until('!!document.querySelector("[data-deck-manager]")');
    }

    // 480x900 narrow mobile layout verification
    win.setContentSize(480, 900);
    await pause(400);
    await shot(`${lang}-${theme}-480-decks`, 480, 900);
    await evaluate(`document.querySelector('[data-deck-open=${JSON.stringify(childDeck.id)}]').click()`);
    await until(`!!document.querySelector('[data-deck-overview=${JSON.stringify(childDeck.id)}]')`);
    await shot(`${lang}-${theme}-480-overview`, 480, 900);
  };

  (async () => {
    await runLanguagePass('en', 'light');
    await runLanguagePass('ar', 'dark');
    assert.equal(consoleErrors.length, 0, `Renderer console errors: ${consoleErrors.join(' | ')}`);
    console.log('[anki-ux-live] All EN (light) + AR (dark) + 1280/480 checks passed with 0 console errors!');
    app.quit();
  })().catch(err => {
    console.error('[anki-ux-live] FAILED:', err);
    app.exit(1);
  });
});

require('../../dist/main/index.js');
