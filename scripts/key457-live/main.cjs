const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');

const mode = process.env.BAGLIB_KEY457_MODE || 'ar';
const step = process.env.BAGLIB_KEY457_STEP || 'ocr-embed-save';
const profile = process.env.BAGLIB_KEY457_PROFILE;
const evidence = process.env.BAGLIB_KEY457_EVIDENCE || profile;
const pdfPath = process.env.BAGLIB_KEY457_PDF;
const targetPage = Number(process.env.BAGLIB_KEY457_PAGE || '50');

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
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

  const bookId = `key457-${mode}`;
  const bookTitle = mode === 'ar' ? 'تهافت الفلاسفة (نسخة)' : 'English Scan Copy';

  (async () => {
    owner.setContentSize(1280, 900);
    await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")');

    if (step === 'ocr-embed-save') {
      await evaluate(`(async () => {
        localStorage.setItem('baglib-lang', ${JSON.stringify(mode)});
        localStorage.setItem('baglib-first-run-seen', '1');
        if (window.electronAPI?.setSetting) {
          await window.electronAPI.setSetting('onboarding.v1', JSON.stringify({ completed: true, skipped: true }));
        }
        await window.electronAPI.materialSave.setPolicy({ mode: 'manual', intervalMinutes: 2 });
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
    } else if (step === 'reopen-cleared-ocr') {
      // Clear persisted OCR pages so only the PDF's own embedded text layer can supply text/selection/search
      await evaluate(`(async () => {
        const all = await window.electronAPI.settings.getAll();
        for (const key of Object.keys(all)) {
          if (key.startsWith('ocrPage:') || key.startsWith('ocrPageIndex:')) {
            await window.electronAPI.settings.set(key, null);
          }
        }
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
        const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        set.call(input, ${JSON.stringify(String(targetPage))});
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        if (input.form) input.form.requestSubmit();
        else input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      })()`);
      await until(`!!document.querySelector('.pdf-page-container[data-page-number="' + ${targetPage} + '"]')`, 60);
      await pause(1200);
    }

    if (step === 'ocr-embed-save') {
      const preSaveSha = sha256(pdfPath);

      // Skip tour if shown and open OCR panel via OCR chip
      await evaluate(`(() => {
        const skip = [...document.querySelectorAll('button')].find(b => {
          const txt = b.textContent.trim();
          return txt === 'تخطي الدليل' || txt === 'Skip tour' || txt === 'Skip guide';
        });
        if (skip) skip.click();
        const chip = document.querySelector('[data-ocr-state] button') || document.querySelector('[data-ocr-state]');
        if (chip) chip.click();
      })()`);
      await until("!!document.querySelector('[data-ocr-panel-controls]')", 60);

      // Run OCR on the target page
      await evaluate(`(() => {
        const btn = [...document.querySelectorAll('[data-ocr-panel-controls] button')].find(b => {
          const txt = b.textContent + ' ' + (b.title || '');
          return txt.includes('التعرف على النص') || txt.includes('Recognize') || txt.includes('تعرّف');
        });
        if (!btn) throw new Error('OCR page button not found');
        btn.click();
      })()`);

      await until("document.querySelectorAll('.ocr-text-overlay .ocr-word-node').length > 5", 240);
      await pause(600);

      const ocrWordCount = await evaluate("document.querySelectorAll('.ocr-text-overlay .ocr-word-node').length");

      // Ensure OCR panel is open and click "Embed text layer in the PDF"
      await evaluate(`(() => {
        if (!document.querySelector('[data-ocr-embed-text-layer]')) {
          const chip = document.querySelector('[data-ocr-state] button') || document.querySelector('[data-ocr-state]');
          if (chip) chip.click();
        }
      })()`);
      await until("!!document.querySelector('[data-ocr-embed-text-layer]:not([disabled])')", 60);
      await evaluate("document.querySelector('[data-ocr-embed-text-layer]').click()");
      await pause(500);

      // In manual mode, file on disk MUST NOT change until user saves!
      const shaAfterQueue = sha256(pdfPath);
      assert.equal(shaAfterQueue, preSaveSha, 'PDF must not change before Save');

      // Now click Save
      await until("!!document.querySelector('[data-reader-save]')", 60);
      await evaluate("document.querySelector('[data-reader-save]').click()");
      await until("document.querySelector('[data-pdf-save-state]')?.getAttribute('data-pdf-save-state') === 'saved'", 120);
      await pause(500);

      const shaAfterSave = sha256(pdfPath);
      assert.notEqual(shaAfterSave, preSaveSha, 'PDF must change after Save');

      const emergencyDir = path.join(profile, 'emergency-copies');
      const emergencyFiles = fs.existsSync(emergencyDir) ? fs.readdirSync(emergencyDir) : [];
      assert.equal(emergencyFiles.length, 1, `Expected 1 emergency copy, got ${emergencyFiles.length}`);
      const emergencySha = sha256(path.join(emergencyDir, emergencyFiles[0]));
      assert.equal(emergencySha, preSaveSha, 'Emergency copy must hold exact pre-save PDF');

      const img = await owner.webContents.capturePage();
      fs.writeFileSync(path.join(evidence, `${mode}-01-embedded-saved.png`), img.toPNG());

      fs.writeFileSync(
        path.join(evidence, `step1-${mode}.json`),
        JSON.stringify({ mode, targetPage, ocrWordCount, preSaveSha, shaAfterQueue, shaAfterSave, emergencyCount: emergencyFiles.length, emergencySha, consoleErrors }, null, 2),
      );
    } else {
      // Reopen with OCR cleared: PDF.js native .textLayer must now have spans!
      await evaluate(`(() => {
        const skip = [...document.querySelectorAll('button')].find(b => {
          const txt = b.textContent.trim();
          return txt === 'تخطي الدليل' || txt === 'Skip tour' || txt === 'Skip guide';
        });
        if (skip) skip.click();
      })()`);
      await until(`document.querySelectorAll('.pdf-page-container[data-page-number="' + ${targetPage} + '"] .textLayer span').length > 10`, 120);
      await pause(700);

      const ocrOverlayCount = await evaluate(`document.querySelectorAll('.pdf-page-container[data-page-number="' + ${targetPage} + '"] .ocr-text-overlay .ocr-word-node').length`);
      const textLayerCount = await evaluate(`document.querySelectorAll('.pdf-page-container[data-page-number="' + ${targetPage} + '"] .textLayer span').length`);
      assert.equal(ocrOverlayCount, 0, 'OCR overlay should be empty after clearing persisted OCR');
      assert.ok(textLayerCount > 10, `Expected PDF.js .textLayer spans > 10, got ${textLayerCount}`);

      // Drag-select words directly from PDF.js .textLayer
      const targetLine = await evaluate(`(() => {
        const spans = [...document.querySelectorAll('.pdf-page-container[data-page-number="' + ${targetPage} + '"] .textLayer span')].filter(s => (s.textContent || '').trim().length > 0 && s.getBoundingClientRect().width > 4 && s.getBoundingClientRect().height > 4);
        const rows = [];
        for (const s of spans) {
          const r = s.getBoundingClientRect();
          if (r.top < 80 || r.bottom > 820) continue;
          let row = rows.find(row => Math.abs(row.top - r.top) < 12);
          if (!row) { row = { top: r.top, items: [] }; rows.push(row); }
          row.items.push({ text: s.textContent.trim(), left: r.left, right: r.right, top: r.top, bottom: r.bottom });
        }
        const isRtl = ${JSON.stringify(mode === 'ar')};
        // In RTL, each line is a single .textLayer span with spaces; in LTR, words are separate spans
        const picked = isRtl
          ? rows.find(r => r.items.some(it => it.text.split(/\\s+/).length >= 4 && (it.right - it.left) > 120)) || rows.sort((a, b) => (b.items[0]?.text.length || 0) - (a.items[0]?.text.length || 0))[0]
          : rows.find(r => r.items.length >= 4) || rows.sort((a, b) => b.items.length - a.items.length)[0];
        if (!picked) return null;
        picked.items.sort((a, b) => isRtl ? (b.right - a.right) : (a.left - b.left));
        const slice = picked.items.slice(0, Math.min(4, picked.items.length));
        const first = slice[0];
        const last = slice[slice.length - 1];
        const cy = (first.top + first.bottom) / 2;
        return {
          startX: isRtl ? first.right - 6 : first.left + 2,
          startY: cy,
          endX: isRtl ? last.left + 6 : last.right - 2,
          endY: cy,
        };
      })()`);
      assert.ok(targetLine, 'Could not find selectable PDF.js textLayer spans');

      await dragSelect(targetLine.startX, targetLine.startY, targetLine.endX, targetLine.endY);
      const selectedText = await evaluate("window.getSelection()?.toString() || ''");
      assert.ok(selectedText.trim().length > 0, 'Selection on PDF.js textLayer must be non-empty');
      assert.ok(selectedText.trim().split(/\s+/).length >= 2, `Expected multiple space-separated words in selection, got: ${JSON.stringify(selectedText)}`);

      // Test in-page search via [data-reader-search] and wait for visible results in the search panel
      const searchQuery = mode === 'ar' ? 'وإذا' : 'Knowledge';
      await evaluate(`(() => {
        const searchBtn = document.querySelector('[data-reader-search]');
        if (!searchBtn) throw new Error('[data-reader-search] button not found');
        searchBtn.click();
      })()`);
      await until(`[...document.querySelectorAll('input')].some(i => {
        const ph = (i.getAttribute('placeholder') || '');
        return ph.includes('ابحث عن كلمات') || ph.includes('Search for words');
      })`, 40);
      await evaluate(`(() => {
        const input = [...document.querySelectorAll('input')].find(i => {
          const ph = (i.getAttribute('placeholder') || '');
          return ph.includes('ابحث عن كلمات') || ph.includes('Search for words');
        });
        const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        set.call(input, ${JSON.stringify(searchQuery)});
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);

      await until(`(() => {
        const input = [...document.querySelectorAll('input')].find(i => {
          const ph = (i.getAttribute('placeholder') || '');
          return ph.includes('ابحث عن كلمات') || ph.includes('Search for words');
        });
        const panel = input?.closest('div.flex.flex-col.h-full') || input?.closest('aside');
        if (!panel) return false;
        const txt = panel.innerText || '';
        return /تم العثور على\\s+\\d+|Found\\s+\\d+\\s+result/i.test(txt);
      })()`, 80);
      await pause(300);

      const searchPanelInfo = await evaluate(`(() => {
        const input = [...document.querySelectorAll('input')].find(i => {
          const ph = (i.getAttribute('placeholder') || '');
          return ph.includes('ابحث عن كلمات') || ph.includes('Search for words');
        });
        const panel = input?.closest('div.flex.flex-col.h-full') || input?.closest('aside');
        const txt = panel ? panel.innerText : '';
        const m = txt.match(/تم العثور على\\s+(\\d+)|Found\\s+(\\d+)\\s+result/i);
        const count = m ? Number(m[1] || m[2]) : 0;
        const expectedPageLabel = ${JSON.stringify(mode === 'ar' ? `صفحة ${targetPage}` : `Page ${targetPage}`)};
        const hasExpectedPageLabel = txt.includes(expectedPageLabel);
        const hitText = [...(panel?.querySelectorAll('mark') || [])].map(el => el.textContent).join('|');
        return { count, hitText, expectedPageLabel, hasExpectedPageLabel };
      })()`);
      const searchMatches = searchPanelInfo.count;
      assert.ok(searchMatches >= 1, `Expected >= 1 visible search hit in search panel for ${searchQuery}, got ${searchMatches}`);
      assert.ok(searchPanelInfo.hasExpectedPageLabel, `Expected search panel to label hit as "${searchPanelInfo.expectedPageLabel}"`);

      // Navigate away to page 1 (when targetPage > 1), then click the search hit and assert reader jumps back to targetPage
      if (targetPage > 1) {
        await evaluate(`(() => {
          const input = [...document.querySelectorAll('input')].find(i => {
            const al = (i.getAttribute('aria-label') || '').toLowerCase();
            return al.includes('صفحة') || al.includes('page');
          });
          if (!input) throw new Error('Page input not found');
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
          setter.call(input, '1');
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
          if (input.form) input.form.requestSubmit();
        })()`);
        await until(`!!document.querySelector('.pdf-page-container[data-page-number="1"]')`, 60);
        await pause(400);
      }

      await evaluate(`(() => {
        const input = [...document.querySelectorAll('input')].find(i => {
          const ph = (i.getAttribute('placeholder') || '');
          return ph.includes('ابحث عن كلمات') || ph.includes('Search for words');
        });
        const panel = input?.closest('div.flex.flex-col.h-full') || input?.closest('aside');
        const expectedLabel = ${JSON.stringify(mode === 'ar' ? `صفحة ${targetPage}` : `Page ${targetPage}`)};
        const hit = [...(panel?.querySelectorAll('div.cursor-pointer') || [])].find(el => {
          const t = el.textContent || '';
          return t.includes(expectedLabel) && !!el.querySelector('mark');
        });
        if (!hit) throw new Error('Search hit card not found for ' + expectedLabel);
        hit.click();
      })()`);
      await until(`!!document.querySelector('.pdf-page-container[data-page-number="' + ${targetPage} + '"]')`, 60);
      await pause(400);
      const currentPageAfterClick = await evaluate(`(() => {
        const input = [...document.querySelectorAll('input')].find(i => {
          const al = (i.getAttribute('aria-label') || '').toLowerCase();
          return al.includes('صفحة') || al.includes('page');
        });
        const raw = (input?.value || '0').replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
        return Number(raw);
      })()`);
      assert.equal(currentPageAfterClick, targetPage, `Expected clicking search hit to navigate to page ${targetPage}, got ${currentPageAfterClick}`);

      const img = await owner.webContents.capturePage();
      fs.writeFileSync(path.join(evidence, `${mode}-02-reopen-pdfjs-textlayer.png`), img.toPNG());

      fs.writeFileSync(
        path.join(evidence, `result-${mode}.json`),
        JSON.stringify({ mode, dir: expectedDir, targetPage, currentPageAfterClick, searchPageLabel: searchPanelInfo.expectedPageLabel, hasExpectedPageLabel: searchPanelInfo.hasExpectedPageLabel, ocrOverlayCount, textLayerCount, selectedText, searchQuery, searchMatches, consoleErrors }, null, 2),
      );
    }

    app.exit(0);
  })().catch(err => {
    fs.writeFileSync(path.join(evidence, `error-${mode}-${step}.txt`), String(err?.stack || err));
    console.error(err);
    app.exit(1);
  });
});
