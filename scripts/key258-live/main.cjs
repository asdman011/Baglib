const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const profile = process.env.BAGLIB_KEY258_PROFILE;
const evidence = process.env.BAGLIB_KEY258_EVIDENCE || profile;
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

  const until = async (code, tries = 250) => {
    for (let i = 0; i < tries; i++) {
      try {
        if (await evaluate(code)) return;
      } catch {}
      await pause(350);
    }
    throw new Error(`Timed out waiting for: ${code}`);
  };

  (async () => {
    console.log('[key258-live] window created');
    owner.setContentSize(1280, 900);
    console.log('[key258-live] waiting for electronAPI + footer');
    await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")');

    const tahafutPath = path.resolve('tests/real-files/pdf/ar/scanned-image-only/تهافت الفلاسفة.pdf');
    // Set Arabic UI, skip onboarding, and add book before reload so Library loads it cleanly
    await evaluate(`(async () => {
      localStorage.setItem('baglib-lang', 'ar');
      localStorage.setItem('baglib-first-run-seen', '1');
      if (window.electronAPI?.setSetting) {
        await window.electronAPI.setSetting('onboarding.v1', JSON.stringify({ completed: true, skipped: true }));
      }
      await window.electronAPI.addBook({
        id: 'key258-tahafut',
        title: 'تهافت الفلاسفة',
        author: 'الغزالي',
        workType: 'book',
        bookType: 'digital',
        digitalFormat: 'PDF',
        filePath: ${JSON.stringify(tahafutPath)}
      });
    })()`);
    owner.reload();
    await until('!!window.electronAPI && document.documentElement.dir === "rtl"');
    console.log('[key258-live] rtl ready');
    await pause(800);

    console.log('[key258-live] opening Library');
    await evaluate(`document.querySelector('[data-app-launcher-panel] button[aria-label="المكتبة"]').click()`);
    await until(`[...document.querySelectorAll('*')].some(e => e.children.length === 0 && e.textContent.includes('تهافت الفلاسفة'))`);
    await until(`[...document.querySelectorAll('button')].some(b => b.title === 'قراءة' || b.textContent.trim() === 'قراءة')`);
    await evaluate(`(() => {
      const isRead = b => b.title === 'قراءة' || b.textContent.trim() === 'قراءة';
      const title = [...document.querySelectorAll('*')].find(e => e.children.length === 0 && e.textContent.includes('تهافت الفلاسفة'));
      let node = title;
      while (node && ![...node.querySelectorAll('button')].some(isRead)) node = node.parentElement;
      if (!node) throw new Error('Read button not found');
      [...node.querySelectorAll('button')].find(isRead).click();
    })()`);

    console.log('[key258-live] waiting for canvas.pdf-canvas');
    await until("!!document.querySelector('canvas.pdf-canvas')", 120);
    await pause(1200);

    console.log('[key258-live] jumping to page 50');
    await evaluate(`(() => {
      const input = [...document.querySelectorAll('input')].find(i => (i.getAttribute('aria-label') || '').includes('صفحة'));
      if (!input) throw new Error('Page input not found');
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, '50');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      if (input.form) input.form.requestSubmit();
      else input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    })()`);
    await pause(2500);

    console.log('[key258-live] opening OCR inspector from header chip');
    await evaluate(`(() => {
      const skip = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'تخطي الدليل');
      if (skip) skip.click();
      const direct = [...document.querySelectorAll('button')].find(b => b.textContent.includes('التعرف على النص') || (b.title || '').includes('التعرف على النص'));
      if (!direct) {
        const chip = [...document.querySelectorAll('button')].find(b => b.textContent.includes('بدون طبقة نص') || (b.title || '').includes('فاحص التخطيط') || (b.getAttribute('aria-label') || '').includes('فاحص التخطيط'));
        if (!chip) throw new Error('OCR header chip not found');
        chip.click();
      }
    })()`);
    await pause(600);

    console.log('[key258-live] clicking OCR recognize button');
    await evaluate(`(() => {
      const btn = [...document.querySelectorAll('button')].find(b => b.textContent.includes('التعرف على النص') || (b.title || '').includes('التعرف على النص'));
      if (!btn) throw new Error('OCR recognize button not found');
      btn.click();
    })()`);

    console.log('[key258-live] waiting for .ocr-word-node');
    try {
      await until("document.querySelectorAll('.ocr-word-node').length > 5", 90);
    } catch (e) {
      const diag = await evaluate(`(() => ({
        wordNodes: document.querySelectorAll('.ocr-word-node').length,
        pageInputs: [...document.querySelectorAll('input')].map(i => ({ type: i.type, val: i.value, aria: i.getAttribute('aria-label') })),
        drawerText: (document.querySelector('[role="dialog"], aside, .ocr-inspector-drawer')?.innerText || '').slice(0, 400),
      }))()`);
      throw new Error(e.message + ' DIAG: ' + JSON.stringify(diag));
    }
    await pause(800);

    // Open OCR Inspector and toggle bounding boxes ON
    await evaluate(`(() => {
      const inspectorBtn = [...document.querySelectorAll('button')].find(b => (b.title || '').includes('فحص') || b.textContent.includes('فحص') || b.textContent.includes('مراجعة'));
      if (inspectorBtn) inspectorBtn.click();
    })()`);
    await pause(600);
    await evaluate(`(() => {
      const boxBtn = [...document.querySelectorAll('button')].find(b => b.textContent.includes('مربعات') || (b.title || '').includes('مربعات') || b.textContent.includes('إظهار الحدود'));
      if (boxBtn) boxBtn.click();
      // Ensure visual debug outline is visible on word nodes for screenshot inspection
      document.querySelectorAll('.ocr-word-node').forEach(el => {
        el.style.outline = '1px solid rgba(220, 38, 38, 0.75)';
        el.style.backgroundColor = 'rgba(220, 38, 38, 0.08)';
      });
    })()`);
    await pause(600);

    const metrics = await evaluate(`(() => {
      const canvas = document.querySelector('canvas.pdf-canvas');
      const cRect = canvas.getBoundingClientRect();
      const words = [...document.querySelectorAll('.ocr-word-node')];
      let inBounds = 0;
      for (const w of words) {
        const r = w.getBoundingClientRect();
        if (r.left >= cRect.left - 4 && r.right <= cRect.right + 4 && r.top >= cRect.top - 4 && r.bottom <= cRect.bottom + 4) {
          inBounds++;
        }
      }
      return {
        dir: document.documentElement.dir,
        lang: document.documentElement.lang,
        ocrWordsCount: words.length,
        inBounds,
        inBoundsRatio: words.length ? inBounds / words.length : 0,
        canvasSize: { width: Math.round(cRect.width), height: Math.round(cRect.height) },
      };
    })()`);

    owner.webContents.invalidate();
    await pause(400);
    const png = (await owner.webContents.capturePage()).toPNG();
    fs.writeFileSync(path.join(evidence, 'tahafut-p50-ocr-boxes-ar.png'), png);
    fs.writeFileSync(path.join(evidence, 'result-ar.json'), JSON.stringify({ ...metrics, consoleErrors }, null, 2));
    app.exit(0);
  })().catch(err => {
    fs.writeFileSync(path.join(evidence, 'error.txt'), String(err && err.stack ? err.stack : err));
    console.error('[key258-live] Error:', err);
    app.exit(1);
  });
});
