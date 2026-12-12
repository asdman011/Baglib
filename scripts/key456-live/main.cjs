const { app, clipboard } = require('electron');
const { guardClipboard } = require('../lib/clipboard-guard.cjs');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const mode = process.env.BAGLIB_KEY456_MODE || 'ar';
const step = process.env.BAGLIB_KEY456_STEP || 'ocr-select-highlight';
const profile = process.env.BAGLIB_KEY456_PROFILE;
const evidence = process.env.BAGLIB_KEY456_EVIDENCE || profile;
const pdfPath = process.env.BAGLIB_KEY456_PDF;
const targetPage = Number(process.env.BAGLIB_KEY456_PAGE || '50');

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false;

require('../../dist/main/index.js');

app.on('browser-window-created', (_event, owner) => {
  if (started) return;
  started = true;

  const consoleErrors = [];
  owner.webContents.on('console-message', (_e, level, message) => {
    if (level >= 3 && !message.includes('::highlight')) {
      consoleErrors.push(message.slice(0, 300));
    }
  });

  const evaluate = code =>
    owner.webContents.executeJavaScript(code, true).catch(err => {
      throw new Error(`${err.message}: ${code.slice(0, 180)}`);
    });

  const until = async (code, tries = 240) => {
    for (let i = 0; i < tries; i++) {
      try {
        if (await evaluate(code)) return;
      } catch {}
      await pause(300);
    }
    throw new Error(`Timed out waiting for: ${code}`);
  };

  const dragSelect = async (startX, startY, endX, endY) => {
    const sx = Math.round(startX);
    const sy = Math.round(startY);
    const ex = Math.round(endX);
    const ey = Math.round(endY);
    owner.webContents.sendInputEvent({ type: 'mouseMove', x: sx, y: sy });
    await pause(60);
    owner.webContents.sendInputEvent({ type: 'mouseDown', x: sx, y: sy, button: 'left', clickCount: 1 });
    await pause(80);
    const steps = 8;
    for (let i = 1; i <= steps; i++) {
      const mx = Math.round(sx + ((ex - sx) * i) / steps);
      const my = Math.round(sy + ((ey - sy) * i) / steps);
      owner.webContents.sendInputEvent({ type: 'mouseMove', x: mx, y: my, button: 'left' });
      await pause(35);
    }
    owner.webContents.sendInputEvent({ type: 'mouseUp', x: ex, y: ey, button: 'left', clickCount: 1 });
    await pause(350);
  };

  const bookId = `key456-${mode}`;
  const bookTitle = mode === 'ar' ? 'تهافت الفلاسفة' : 'English Scan Fixture';

  (async () => {
    owner.setContentSize(1280, 900);
    await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")');

    if (step === 'ocr-select-highlight') {
      await evaluate(`(async () => {
        localStorage.setItem('baglib-lang', ${JSON.stringify(mode)});
        localStorage.setItem('baglib-first-run-seen', '1');
        if (window.electronAPI?.setSetting) {
          await window.electronAPI.setSetting('onboarding.v1', JSON.stringify({ completed: true, skipped: true }));
        }
        await window.electronAPI.addBook({
          id: ${JSON.stringify(bookId)},
          title: ${JSON.stringify(bookTitle)},
          author: ${JSON.stringify(mode === 'ar' ? 'الغزالي' : 'Test Author')},
          workType: 'book',
          bookType: 'digital',
          digitalFormat: 'PDF',
          filePath: ${JSON.stringify(pdfPath)}
        });
      })()`);
      owner.reload();
    }

    const expectedDir = mode === 'ar' ? 'rtl' : 'ltr';
    await until(`!!window.electronAPI && document.documentElement.dir === ${JSON.stringify(expectedDir)}`);
    await pause(700);

    const libLabel = mode === 'ar' ? 'المكتبة' : 'Library';
    await evaluate(`document.querySelector('[data-app-launcher-panel] button[aria-label=${JSON.stringify(libLabel)}]').click()`);
    await until(`[...document.querySelectorAll('*')].some(e => e.children.length === 0 && e.textContent.includes(${JSON.stringify(bookTitle)}))`);

    const readLabel = mode === 'ar' ? 'قراءة' : 'Read';
    await until(`[...document.querySelectorAll('button')].some(b => b.title === ${JSON.stringify(readLabel)} || b.textContent.trim() === ${JSON.stringify(readLabel)})`);
    await evaluate(`(() => {
      const isRead = b => b.title === ${JSON.stringify(readLabel)} || b.textContent.trim() === ${JSON.stringify(readLabel)};
      const title = [...document.querySelectorAll('*')].find(e => e.children.length === 0 && e.textContent.includes(${JSON.stringify(bookTitle)}));
      let node = title;
      while (node && ![...node.querySelectorAll('button')].some(isRead)) node = node.parentElement;
      if (!node) throw new Error('Read button not found');
      [...node.querySelectorAll('button')].find(isRead).click();
    })()`);

    await until("!!document.querySelector('canvas.pdf-canvas')", 120);
    await pause(900);

    if (targetPage > 1) {
      await evaluate(`(() => {
        const input = [...document.querySelectorAll('input')].find(i => {
          const al = (i.getAttribute('aria-label') || '').toLowerCase();
          return al.includes('صفحة') || al.includes('page');
        });
        if (!input) throw new Error('Page input not found');
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(input, ${JSON.stringify(String(targetPage))});
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        if (input.form) input.form.requestSubmit();
        else input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      })()`);
      await pause(1600);
    }

    if (step === 'ocr-select-highlight') {
      // Open OCR inspector and run OCR on the page
      await evaluate(`(() => {
        const skip = [...document.querySelectorAll('button')].find(b => {
          const txt = b.textContent.trim();
          return txt === 'تخطي الدليل' || txt === 'Skip tour';
        });
        if (skip) skip.click();
        const direct = [...document.querySelectorAll('button')].find(b => {
          const txt = b.textContent + ' ' + (b.title || '');
          return txt.includes('التعرف على النص') || txt.includes('Recognize Page') || txt.includes('Run OCR');
        });
        if (!direct) {
          const chip = document.querySelector('[data-ocr-state] button') || document.querySelector('[data-ocr-state]');
          if (!chip) throw new Error('OCR header chip not found');
          chip.click();
        }
      })()`);
      await until(`[...document.querySelectorAll('button')].some(b => {
        const txt = b.textContent + ' ' + (b.title || '');
        return txt.includes('التعرف على النص') || txt.includes('Recognize Page') || txt.includes('Run OCR');
      })`, 40);

      await evaluate(`(() => {
        const btn = [...document.querySelectorAll('button')].find(b => {
          const txt = b.textContent + ' ' + (b.title || '');
          return txt.includes('التعرف على النص') || txt.includes('Recognize Page') || txt.includes('Run OCR');
        });
        if (!btn) throw new Error('OCR recognize button not found');
        btn.click();
      })()`);

      await until("document.querySelectorAll('.ocr-text-overlay .ocr-word-node').length > 5", 240);
      await pause(600);

      // Close OCR inspector drawer if open so page has full room
      await evaluate(`(() => {
        const closeBtn = [...document.querySelectorAll('[role="dialog"] button, aside button')].find(b => {
          const al = (b.getAttribute('aria-label') || '');
          return al.includes('إغلاق') || al.includes('Close');
        });
        if (closeBtn) closeBtn.click();
      })()`);
      await pause(400);

      // Find 3-4 consecutive words on the same line (middle line of the page)
      const dragPlan = await evaluate(`(() => {
        const spans = [...document.querySelectorAll('.pdf-page-container[data-page-number="' + ${targetPage} + '"] .ocr-text-overlay .ocr-word-node')];
        if (spans.length < 4) throw new Error('Too few OCR word nodes: ' + spans.length);
        const items = spans.map(el => {
          const r = el.getBoundingClientRect();
          return { text: (el.textContent || '').trim(), left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
        }).filter(it => it.width > 4 && it.height > 4 && it.text.length > 0);
        // Group by top within 12px
        const lines = [];
        for (const it of items) {
          const line = lines.find(g => Math.abs(g[0].top - it.top) <= 12);
          if (line) line.push(it);
          else lines.push([it]);
        }
        const candidateLine = lines.find(g => g.length >= 4) || lines.sort((a, b) => b.length - a.length)[0];
        if (!candidateLine || candidateLine.length < 3) throw new Error('No line with >= 3 words');
        const slice = candidateLine.slice(0, Math.min(4, candidateLine.length));
        const isRtl = ${JSON.stringify(mode === 'ar')};
        const first = slice[0];
        const last = slice[slice.length - 1];
        const startX = isRtl ? first.right - 1 : first.left + 1;
        const endX = isRtl ? last.left - 1 : last.right + 1;
        const midY = (first.top + first.bottom) / 2;
        return {
          expectedWords: slice.map(s => s.text),
          startX,
          endX,
          midY,
          totalOcrWords: spans.length,
        };
      })()`);

      await dragSelect(dragPlan.startX, dragPlan.midY, dragPlan.endX, dragPlan.midY);

      const selectionText = await evaluate(`(window.getSelection()?.toString() || '').trim()`);
      assert.ok(selectionText.length > 0, 'window.getSelection() is empty after drag-select');
      for (const w of dragPlan.expectedWords) {
        assert.ok(selectionText.includes(w), `Selection "${selectionText}" missing expected word "${w}"`);
      }

      // Verify ZenSelectionMenu appeared and copy selected OCR text via webContents.copy() (works in unfocused off-screen window)
      await until(`!!document.querySelector('[role="toolbar"], button[title*="تظليل"], button[title*="Highlight"], button[aria-label*="تظليل"], button[aria-label*="Highlight"]')`, 40);
      const kept = await guardClipboard();
      clipboard.clear();
      owner.webContents.copy();
      await pause(300);
      const copiedText = clipboard.readText();
      await kept.release();
      assert.ok(copiedText.includes(dragPlan.expectedWords[0]), `Clipboard "${copiedText}" missing selected word "${dragPlan.expectedWords[0]}"`);

      // Add a highlight via selection menu (first semantic color swatch in ZenSelectionMenu)
      await evaluate(`(() => {
        const menu = document.querySelector('[data-selection-comment]')?.closest('.fixed');
        const hlBtn = menu?.querySelector('button.rounded-full');
        if (!hlBtn) throw new Error('Highlight button not found in selection menu');
        hlBtn.click();
      })()`);
      await until(`document.querySelectorAll('.pdf-page-container[data-page-number="' + ${targetPage} + '"] .pdf-highlight-rect').length > 0`, 40);
      await pause(400);

      const highlightInfo = await evaluate(`(() => {
        const rects = [...document.querySelectorAll('.pdf-page-container[data-page-number="' + ${targetPage} + '"] .pdf-highlight-rect')];
        return rects.map(r => ({ left: r.style.left, top: r.style.top, width: r.style.width, height: r.style.height }));
      })()`);

      const img1 = await owner.webContents.capturePage();
      fs.writeFileSync(path.join(evidence, `${mode}-01-ocr-highlight.png`), img1.toPNG());

      fs.writeFileSync(
        path.join(evidence, `step1-${mode}.json`),
        JSON.stringify({
          mode,
          dir: await evaluate('document.documentElement.dir'),
          lang: await evaluate('document.documentElement.lang'),
          totalOcrWords: dragPlan.totalOcrWords,
          expectedWords: dragPlan.expectedWords,
          selectionText,
          copiedText,
          highlightInfo,
          consoleErrors,
        }, null, 2),
      );
    } else if (step === 'reopen-verify') {
      await until(`document.querySelectorAll('.pdf-page-container[data-page-number="' + ${targetPage} + '"] .ocr-text-overlay .ocr-word-node').length > 5`, 80);
      await until(`document.querySelectorAll('.pdf-page-container[data-page-number="' + ${targetPage} + '"] .pdf-highlight-rect').length > 0`, 80);
      await pause(400);

      const step1 = JSON.parse(fs.readFileSync(path.join(evidence, `step1-${mode}.json`), 'utf8'));
      const highlightAfterRestart = await evaluate(`(() => {
        const rects = [...document.querySelectorAll('.pdf-page-container[data-page-number="' + ${targetPage} + '"] .pdf-highlight-rect')];
        return rects.map(r => ({ left: r.style.left, top: r.style.top, width: r.style.width, height: r.style.height }));
      })()`);
      assert.deepEqual(highlightAfterRestart, step1.highlightInfo, 'Highlight position changed after restart');

      // In-page search for one of the OCR'd words
      const searchWord = step1.expectedWords.find(w => w.length >= 3) || step1.expectedWords[0];
      await evaluate(`(() => {
        const searchBtn = document.querySelector('[data-reader-search]');
        if (!searchBtn) throw new Error('[data-reader-search] button not found');
        searchBtn.click();
      })()`);
      await pause(400);

      await until(`[...document.querySelectorAll('input')].some(i => {
        const ph = (i.getAttribute('placeholder') || '');
        return ph.includes('ابحث عن كلمات') || ph.includes('Search for words');
      })`, 40);

      const searchMatches = await evaluate(`(async () => {
        const input = [...document.querySelectorAll('input')].find(i => {
          const ph = (i.getAttribute('placeholder') || '');
          return ph.includes('ابحث عن كلمات') || ph.includes('Search for words');
        });
        if (!input) return -1;
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(input, ${JSON.stringify(searchWord)});
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise(r => setTimeout(r, 900));
        const panel = input.closest('[role="tabpanel"], [role="dialog"], aside') || document.body;
        return panel.innerText.includes(${JSON.stringify(searchWord)}) ? 1 : 0;
      })()`);

      const img2 = await owner.webContents.capturePage();
      fs.writeFileSync(path.join(evidence, `${mode}-02-reopen-search.png`), img2.toPNG());

      fs.writeFileSync(
        path.join(evidence, `result-${mode}.json`),
        JSON.stringify({
          mode,
          dir: await evaluate('document.documentElement.dir'),
          lang: await evaluate('document.documentElement.lang'),
          totalOcrWords: step1.totalOcrWords,
          expectedWords: step1.expectedWords,
          selectionText: step1.selectionText,
          copiedOk: step1.copiedText.includes(step1.expectedWords[0]),
          highlightPersisted: true,
          highlightAfterRestart,
          searchWord,
          searchMatches,
          consoleErrors: [...step1.consoleErrors, ...consoleErrors],
        }, null, 2),
      );
    }

    app.exit(0);
  })().catch(err => {
    fs.writeFileSync(path.join(evidence, `error-${mode}-${step}.txt`), String(err.stack || err));
    console.error(`[key456-live] ${mode}/${step} failed:`, err);
    app.exit(1);
  });
});
