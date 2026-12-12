const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const directory = process.env.BAGLIB_HEAVY_DIR;
const evidence = process.env.BAGLIB_HEAVY_EVIDENCE;

app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let started = false;

app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;

  const consoleErrors = [];
  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 3 && !message.includes('ResizeObserver')) {
      consoleErrors.push(message);
    }
  });

  const evaluate = (code) =>
    win.webContents.executeJavaScript(code, true).catch((error) => {
      throw new Error(`${error.message}\nCODE: ${code.slice(0, 600)}`);
    });

  const until = async (code, timeoutMs = 45000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        if (await evaluate(code)) return;
      } catch {}
      await pause(200);
    }
    const diag = await evaluate(`JSON.stringify({
      text: document.body.innerText.slice(-600),
      loadFailed: !!document.querySelector('[data-pdf-doc-retry]'),
      pageErr: !!document.querySelector('[data-pdf-page-render-error]')
    })`).catch(() => 'no-diag');
    throw new Error(`Timed out: ${code}\nDIAG: ${diag}`);
  };

  const key = async (keyCode, modifiers = []) => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    if (keyCode === 'Enter') win.webContents.sendInputEvent({ type: 'char', keyCode: '\r', modifiers });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
    await pause(180);
  };

  const click = (selector) =>
    evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) throw new Error('Missing selector: ' + ${JSON.stringify(selector)});
      el.click();
    })()`);

  const shot = async (name) => {
    await pause(300);
    fs.writeFileSync(path.join(evidence, `${name}.png`), (await win.webContents.capturePage()).toPNG());
  };

  const openBook = async (file, language) => {
    const library = language === 'ar' ? 'المكتبة' : 'Library';
    const read = language === 'ar' ? 'قراءة' : 'Read';
    await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")');
    await key('Escape');
    await evaluate(`document.querySelector('[data-app-launcher-panel] button[aria-label=${JSON.stringify(library)}]').click()`);
    await until(`[...document.querySelectorAll('h3,h4')].some(e => e.textContent.trim() === ${JSON.stringify(file.title)})`);
    await pause(300);
    await evaluate(`(() => {
      const title = [...document.querySelectorAll('h3,h4')].find(e => e.textContent.trim() === ${JSON.stringify(file.title)});
      let node = title;
      while (node) {
        const btn = [...node.querySelectorAll('button')].find(b => b.title === ${JSON.stringify(read)} || b.textContent.trim() === ${JSON.stringify(read)});
        if (btn) { btn.click(); return; }
        node = node.parentElement;
      }
      throw new Error('Read button not found for ' + ${JSON.stringify(file.title)});
    })()`);
    await until('!!document.querySelector("[data-reader-shared-header]")');
    if (file.kind === 'pdf') {
      await until('!!document.querySelector(".pdf-page-container canvas[data-pdf-painted-at]")', 60000);
    } else {
      await until('!!document.querySelector("[data-epub-marks-status]")', 60000);
    }
    await pause(350);
  };

  const verifyCanvasPainted = async (label) => {
    const stats = await evaluate(`(() => {
      const canvases = [...document.querySelectorAll('.pdf-page-container canvas.pdf-canvas')];
      if (!canvases.length) return { count: 0 };
      const c = canvases[0];
      const ctx = c.getContext('2d');
      let nonUniform = false;
      if (ctx && c.width > 10 && c.height > 10) {
        const w = Math.min(80, c.width), h = Math.min(80, c.height);
        const data = ctx.getImageData(Math.floor(c.width / 3), Math.floor(c.height / 3), w, h).data;
        const r0 = data[0], g0 = data[1], b0 = data[2];
        for (let i = 0; i < data.length; i += 16) {
          if (Math.abs(data[i] - r0) > 4 || Math.abs(data[i + 1] - g0) > 4 || Math.abs(data[i + 2] - b0) > 4) {
            nonUniform = true;
            break;
          }
        }
      }
      return {
        count: canvases.length,
        width: c.width,
        height: c.height,
        nonUniform,
        docError: !!document.querySelector('[data-pdf-doc-retry]'),
        pageError: !!document.querySelector('[data-pdf-page-render-error]'),
      };
    })()`);
    assert.ok(stats.count > 0 && stats.width > 0 && stats.height > 0, `${label}: canvas empty ${JSON.stringify(stats)}`);
    assert.equal(stats.docError, false, `${label}: doc error displayed`);
    assert.equal(stats.pageError, false, `${label}: page render error displayed`);
    return stats;
  };

  const inspectLayoutMetrics = async (label, expectedDir, maxWidth) => {
    const metrics = await evaluate(`(() => {
      const h = document.querySelector('[data-reader-shared-header]');
      const hr = h.getBoundingClientRect();
      const overflowing = [...document.querySelectorAll('*')]
        .map((el) => {
          const b = el.getBoundingClientRect();
          return {
            tag: el.tagName,
            cls: String(el.className || '').slice(0, 60),
            attrs: [...el.attributes].filter(a => a.name.startsWith('data-')).map(a => a.name).join(','),
            left: Math.round(b.left),
            right: Math.round(b.right),
            top: Math.round(b.top),
            width: Math.round(b.width),
            height: Math.round(b.height),
          };
        })
        .filter((item) => item.width > 0 && item.height > 0 && (item.left < -1 || item.right > window.innerWidth + 1))
        .slice(0, 8);
      const clippedButtons = [...h.querySelectorAll('button, select, input')]
        .filter((el) => el.getClientRects().length > 0)
        .map((el) => ({ label: el.getAttribute('aria-label') || el.tagName, b: el.getBoundingClientRect() }))
        .filter(({ b }) => b.left < hr.left - 1 || b.right > hr.right + 1);
      return {
        dir: h.dir,
        headerHeight: hr.height,
        headerOverflow: h.scrollWidth - h.clientWidth,
        docScrollWidth: document.documentElement.scrollWidth,
        docClientWidth: document.documentElement.clientWidth,
        innerWidth: window.innerWidth,
        overflowing,
        clippedButtons,
      };
    })()`);
    assert.equal(metrics.dir, expectedDir, `${label}: wrong dir`);
    assert.equal(metrics.headerHeight, 56, `${label}: wrong header height`);
    assert.ok(metrics.headerOverflow <= 1, `${label}: header horizontal overflow ${metrics.headerOverflow}px`);
    assert.equal(metrics.clippedButtons.length, 0, `${label}: clipped header controls ${JSON.stringify(metrics.clippedButtons)}`);
    assert.ok(
      metrics.docScrollWidth <= metrics.innerWidth + 1,
      `${label}: horizontal overflow scrollWidth=${metrics.docScrollWidth} innerWidth=${metrics.innerWidth} ${JSON.stringify(metrics.overflowing)}`
    );
    return metrics;
  };

  (async () => {
    const files = JSON.parse(fs.readFileSync(path.join(directory, 'inputs.json'), 'utf8'));
    const report = [];

    await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")');
    await evaluate(`window.electronAPI.settings.set('save.policy.v1', { mode: 'manual', intervalMinutes: 2 })`);
    await evaluate(`window.electronAPI.settings.set('onboarding.v1', { seen: true })`);
    for (const file of files) {
      await evaluate(`window.electronAPI.addBook(${JSON.stringify({
        id: file.id,
        title: file.title,
        author: 'المؤلف Author',
        workType: 'book',
        bookType: 'digital',
        digitalFormat: file.kind.toUpperCase(),
        filePath: file.filename,
      })})`);
    }

    const pdfEnMag = files[0]; // 14.6 MB, 69p
    const pdfArLarge = files[1]; // 7.1 MB, 359p
    const pdfArScan = files[2]; // 8.4 MB, 480p scanned
    const pdfArPua = files[3]; // 45p defective PUA text layer
    const epubLarge = files[4]; // 42 MB EPUB

    // --- SCENARIO 1: High-Quality 14.6 MB Illustrated Magazine (EN/LTR, Light, 1280px) ---
    {
      win.setContentSize(1280, 900);
      await evaluate(`localStorage.setItem('baglib-lang','en');localStorage.setItem('baglib-theme','light')`);
      await win.loadURL('http://localhost:3000');
      await openBook(pdfEnMag, 'en');
      const m1 = await inspectLayoutMetrics('en-mag-1280', 'ltr', 1280);
      const c1 = await verifyCanvasPainted('en-mag-p1');
      await shot('01-en-mag-light-1280');

      // Navigation stress: Next arrow, Go-to p. 35, Prev arrow, check canvas repaints
      await click('button[aria-label="Next page"]');
      await until('document.querySelector("[data-reader-root], [data-reader-page]")?.getAttribute("data-reader-page")==="2"');
      await pause(400);
      await verifyCanvasPainted('en-mag-p2');

      // Jump via page spinbutton to middle page 35
      await evaluate(`(() => {
        const inp = document.querySelector('[data-reader-go-to]');
        inp.focus();
      })()`);
      await key('Backspace');
      await evaluate(`(() => {
        const inp = document.querySelector('[data-reader-go-to]');
        const form = inp.closest('form');
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(inp, '35');
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      })()`);
      await until('document.querySelector("[data-reader-page]")?.getAttribute("data-reader-page")==="35"');
      await until('!!document.querySelector(".pdf-page-container[data-page-number=\\"35\\"] canvas[data-pdf-painted-at]")', 60000);
      await verifyCanvasPainted('en-mag-p35');

      // View modes cycle: two-column -> scrolled -> single
      await evaluate(`(() => {
        const sel = document.querySelector('[data-reader-shared-header] select[aria-label="View mode"]');
        const props = sel[Object.keys(sel).find(k => k.startsWith('__reactProps$'))];
        props.onChange({ target: { value: 'two-column' } });
      })()`);
      await pause(800);
      await verifyCanvasPainted('en-mag-two-col');

      await evaluate(`(() => {
        const sel = document.querySelector('[data-reader-shared-header] select[aria-label="View mode"]');
        const props = sel[Object.keys(sel).find(k => k.startsWith('__reactProps$'))];
        props.onChange({ target: { value: 'scrolled' } });
      })()`);
      await pause(800);
      await evaluate(`document.querySelector('.pdf-native-viewer-container').scrollTop = 1800`);
      await pause(800);

      await evaluate(`(() => {
        const sel = document.querySelector('[data-reader-shared-header] select[aria-label="View mode"]');
        const props = sel[Object.keys(sel).find(k => k.startsWith('__reactProps$'))];
        props.onChange({ target: { value: 'single' } });
      })()`);
      await pause(600);

      // Deep zoom stress: 300% -> 600% -> Fit page
      for (const z of ['width', '300', '600', 'page']) {
        await evaluate(`(() => {
          const sel = document.querySelector('[data-reader-zoom]');
          const props = sel[Object.keys(sel).find(k => k.startsWith('__reactProps$'))];
          props.onChange({ target: { value: ${JSON.stringify(z)} } });
        })()`);
        await pause(700);
        await verifyCanvasPainted(`en-mag-zoom-${z}`);
      }

      // Open organized More menu & submenus
      await click('[data-pdf-header-more]');
      await until('!!document.querySelector("[role=menu]")');
      const topLabels = await evaluate('[...document.querySelectorAll("[role=menu] [role=menuitem]")].map(e => e.textContent.trim())');
      assert.ok(topLabels.length <= 5, `Too many top-level items: ${JSON.stringify(topLabels)}`);
      await shot('02-en-overflow-menu-open');
      // Open Document & PDF tools submenu
      await evaluate(`(() => {
        const items = [...document.querySelectorAll('[role=menu] [role=menuitem]')];
        const docItem = items.find(i => i.textContent.includes('Document'));
        if (!docItem) throw new Error('Missing Document submenu');
        docItem.click();
      })()`);
      await pause(300);
      const menusRect = await evaluate(`[...document.querySelectorAll("[role=menu]")].map(m => { const r = m.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), width: Math.round(r.width) }; })`);
      assert.equal(menusRect.length, 2, `Expected parent + submenu open, got ${JSON.stringify(menusRect)}`);
      const overlapX = Math.min(menusRect[0].right, menusRect[1].right) - Math.max(menusRect[0].left, menusRect[1].left);
      assert.ok(overlapX <= 2, `Submenu overlaps parent menu horizontally (${overlapX}px): ${JSON.stringify(menusRect)}`);
      await shot('03-en-overflow-submenu-open');
      await key('Escape');
      await until('document.querySelectorAll("[role=menu]").length === 1');
      await key('Escape');
      await until('!document.querySelector("[role=menu]")');

      // Integrated Tools drawer check (telemetry hidden!)
      await click('[data-reader-tools]');
      await until('!!document.querySelector("[data-reader-chrome=tools]")');
      const toolsHasTelemetry = await evaluate('!!document.querySelector("[data-reader-chrome=tools] .font-mono")?.textContent?.includes("pipelines")');
      assert.equal(toolsHasTelemetry, false, 'Telemetry box should not appear inside integrated reader tools drawer');
      await shot('04-en-tools-drawer-open');
      await click('[data-reader-tools]');
      await pause(200);

      // In-book English search
      await click('[data-reader-search]');
      await until('!!document.querySelector("[data-reader-side-panel]")');
      await evaluate(`(() => {
        const inp = document.querySelector('[data-reader-side-panel] input[type=search], [data-reader-side-panel] input');
        if (!inp) return;
        const props = inp[Object.keys(inp).find(k => k.startsWith('__reactProps$'))];
        props.onChange({ target: { value: 'science' } });
      })()`);
      await pause(1200);
      await key('Escape');

      report.push({ scenario: 'en-mag-1280', layout: m1, canvas: c1, overflowMenu: topLabels });
    }

    // --- SCENARIO 2: Large 359-page Arabic PDF (AR/RTL, Dark Theme, 1280px + 900px) ---
    {
      win.setContentSize(1280, 900);
      await evaluate(`localStorage.setItem('baglib-lang','ar');localStorage.setItem('baglib-theme','dark')`);
      await win.loadURL('http://localhost:3000');
      await openBook(pdfArLarge, 'ar');
      const m2 = await inspectLayoutMetrics('ar-large-dark-1280', 'rtl', 1280);
      const c2 = await verifyCanvasPainted('ar-large-p1');
      await shot('05-ar-large-dark-1280');

      // Jump to page 180 and verify localized numeral display
      await evaluate(`(() => {
        const inp = document.querySelector('[data-reader-go-to]');
        const form = inp.closest('form');
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(inp, '180');
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      })()`);
      await until('document.querySelector("[data-reader-page]")?.getAttribute("data-reader-page")==="180"');
      await until('!!document.querySelector(".pdf-page-container[data-page-number=\\"180\\"] canvas[data-pdf-painted-at]")', 60000);
      await verifyCanvasPainted('ar-large-p180');

      // Narrow 900px tablet width check + open panel check
      win.setContentSize(900, 900);
      await pause(400);
      await inspectLayoutMetrics('ar-large-dark-900', 'rtl', 900);
      await click('[data-reader-panel-toggle]');
      await until('!!document.querySelector("[data-reader-side-panel]")');
      await inspectLayoutMetrics('ar-large-dark-900-panel', 'rtl', 900);
      await shot('06-ar-large-dark-900-panel');
      await key('Escape');

      report.push({ scenario: 'ar-large-359p', layout: m2, canvas: c2 });
    }

    // --- SCENARIO 3: 480-page Scanned Image-Only Arabic PDF + 480px Phone Width ---
    {
      win.setContentSize(480, 900);
      await evaluate(`localStorage.setItem('baglib-lang','ar');localStorage.setItem('baglib-theme','light')`);
      await win.loadURL('http://localhost:3000');
      await openBook(pdfArScan, 'ar');
      const m3 = await inspectLayoutMetrics('ar-scan-480p-width480', 'rtl', 480);
      const c3 = await verifyCanvasPainted('ar-scan-p1');
      await pause(1200);
      const ocrState = await evaluate('document.querySelector("[data-reader-ocr-chip]")?.getAttribute("data-ocr-state")');
      await shot('07-ar-scan-narrow-480');
      report.push({ scenario: 'ar-scan-480p', layout: m3, canvas: c3, ocrState });
    }

    // --- SCENARIO 4: Defective Arabic PUA Text-Layer PDF (EN UI / LTR chrome over Arabic book) ---
    {
      win.setContentSize(1280, 900);
      await evaluate(`localStorage.setItem('baglib-lang','en');localStorage.setItem('baglib-theme','light')`);
      await win.loadURL('http://localhost:3000');
      await openBook(pdfArPua, 'en');
      const m4 = await inspectLayoutMetrics('ar-pua-en-1280', 'ltr', 1280);
      const c4 = await verifyCanvasPainted('ar-pua-p1');
      await key('F11');
      await pause(400);
      assert.equal(await evaluate('!!document.querySelector("[data-reader-focus-mode]")'), true);
      await key('Escape');
      await pause(300);
      assert.equal(await evaluate('!!document.querySelector("[data-reader-focus-mode]")'), false);
      report.push({ scenario: 'ar-pua-focus', layout: m4, canvas: c4 });
    }

    // --- SCENARIO 5: Large 42 MB EPUB Header & Overflow Regression Check ---
    {
      win.setContentSize(1280, 900);
      await evaluate(`localStorage.setItem('baglib-lang','en');localStorage.setItem('baglib-theme','dark')`);
      await win.loadURL('http://localhost:3000');
      await openBook(epubLarge, 'en');
      await until('!document.body.innerText.includes("Loading and processing document")', 90000);
      await pause(600);
      const m5 = await inspectLayoutMetrics('en-epub-42mb-1280', 'ltr', 1280);
      await shot('08-en-epub-42mb-dark');
      const epubCheck = await evaluate(`(() => {
        const root = document.querySelector('[data-reader-content]');
        const textLen = (root?.innerText || '').trim().length;
        const imgCount = [...(root?.querySelectorAll('img') || [])].filter(i => i.complete && i.naturalWidth > 0).length;
        return { textLen, imgCount };
      })()`);
      assert.ok(epubCheck.textLen > 100 || epubCheck.imgCount > 0, `42 MB EPUB content did not render (${JSON.stringify(epubCheck)})`);
      report.push({ scenario: 'en-epub-42mb', layout: m5, epubCheck });
    }

    assert.equal(consoleErrors.length, 0, `Console errors observed: ${JSON.stringify(consoleErrors)}`);
    fs.writeFileSync(path.join(evidence, 'results.json'), JSON.stringify({ report, consoleErrors }, null, 2));
    app.quit();
  })().catch(async (error) => {
    console.error(error);
    await shot('failure').catch(() => {});
    app.exit(1);
  });
});

require('../../dist/main/index.js');
