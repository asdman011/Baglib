// Live check (KEY-590): exercises add-on dependency rules, confirmation modals,
// cascade disable, cancel-no-change, auto-enable requirements, and refused removal
// of a needed part in both Arabic (RTL) and English (LTR) on a throwaway profile.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const directory = path.resolve(process.env.BAGLIB_LIVE_DIR);
const evidence = process.env.BAGLIB_LIVE_EVIDENCE;
const lang = process.env.BAGLIB_LIVE_LANG || 'en';

assert.equal(path.dirname(directory), fs.realpathSync('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));

// Seed a removable pdfTools part inside the throwaway profile's features/ folder so
// the Remove button renders and exercises real main-process FeatureService.remove refusal.
const fakePdfPython = path.join(directory, 'features', 'pdf-engine', 'python', 'python.exe');
fs.mkdirSync(path.dirname(fakePdfPython), { recursive: true });
fs.writeFileSync(fakePdfPython, 'throwaway-pdf-tools-probe');

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const consoleErrors = [];
let started = false;

app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;

  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 3) consoleErrors.push(String(message).slice(0, 300));
  });

  const evaluate = code =>
    win.webContents.executeJavaScript(code, true).catch(error => {
      throw Error(error.message + ': ' + code.slice(0, 180));
    });

  const until = async (code, label = code, tries = 200) => {
    for (let i = 0; i < tries; i++) {
      try {
        if (await evaluate(code)) return true;
      } catch {}
      await pause(150);
    }
    throw Error('Timeout: ' + label);
  };

  const results = [];
  const check = (name, value, more) => {
    results.push(Boolean(value));
    console.log('CHECK', lang, name, value ? 'ok' : 'FAULT', more === undefined ? '' : JSON.stringify(more));
  };

  const shot = async name => {
    await pause(350);
    const png = (await win.webContents.capturePage()).toPNG();
    fs.writeFileSync(path.join(evidence, `${name}-${lang}.png`), png);
  };

  (async () => {
    win.setContentSize(1300, 900);
    win.show();

    await until('!!window.electronAPI?.addons?.list && !!window.electronAPI?.features?.remove && !!document.querySelector("[data-app-shell]")', 'boot');

    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true })");
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);

    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-lang');
    await until("!document.querySelector('[data-splash-brand]')", 'splash-clear');
    await pause(500);

    // Spy on window.alert and window.confirm — neither should ever be called.
    await evaluate(`(() => {
      window.__key590Alerts = 0;
      window.__key590Confirms = 0;
      window.alert = () => { window.__key590Alerts += 1; };
      window.confirm = () => { window.__key590Confirms += 1; return true; };
    })()`);

    const expectedDir = lang === 'ar' ? 'rtl' : 'ltr';
    const actualDir = await evaluate('document.documentElement.dir');
    check('UI direction matches language', actualDir === expectedDir, { actualDir, expectedDir });

    // Open Settings -> Add-ons just like a user
    await evaluate("document.querySelector('[data-nav-item=\"settings\"]').click()");
    await until("!!document.querySelector('[data-settings-entry=\"features\"]')", 'settings-directory');
    await evaluate("document.querySelector('[data-settings-entry=\"features\"]').click()");
    await until("!!document.querySelector('[data-addons-settings]') && !!document.querySelector('[data-addon-card=\"pdfTools\"]') && !!document.querySelector('[data-addon-card=\"ocr\"]')", 'addons-settings-open');
    await until("!!document.querySelector('[data-feature-controls=\"pdfTools\"] [data-feature-remove]')", 'pdfTools-remove-button-visible');

    // Scroll pdfTools + ocr cards into view
    await evaluate("document.querySelector('[data-addon-card=\"pdfTools\"]')?.scrollIntoView({ block: 'center' })");
    await pause(250);

    // 1. Verify "Needed by:" and "Needs:" labels from the manifest
    const expectedOcrName = lang === 'ar' ? 'التعرف الضوئي على النصوص' : 'Text recognition (OCR)';
    const expectedPdfName = lang === 'ar' ? 'أدوات PDF' : 'PDF tools';
    const labels = await evaluate(`({
      neededBy: document.querySelector('[data-addon-needed-by="pdfTools"]')?.textContent?.trim() || '',
      requires: document.querySelector('[data-addon-requires="ocr"]')?.textContent?.trim() || '',
    })`);
    check(
      'cards show "Needed by" on pdfTools and "Needs" on ocr',
      labels.neededBy.includes(expectedOcrName) &&
        labels.requires.includes(expectedPdfName) &&
        (lang === 'ar' ? labels.requires.includes('يحتاج إلى') : labels.requires.startsWith('Needs:')),
      labels
    );

    // 2. Try removing a needed part (pdfTools while ocr is ON) -> UI confirm modal -> refused with readable alert
    await evaluate("document.querySelector('[data-feature-controls=\"pdfTools\"] [data-feature-remove]').click()");
    await until("!!document.querySelector('[data-feature-remove-modal=\"pdfTools\"]')", 'remove-confirm-modal');
    await evaluate("document.querySelector('[data-feature-remove-confirm]').click()");
    await until("!!document.querySelector('[data-feature-remove-refused=\"pdfTools\"]')", 'remove-refused-alert');

    const refusedText = await evaluate("document.querySelector('[data-feature-remove-refused=\"pdfTools\"]')?.textContent?.trim() || ''");
    const fileKeptAfterRefusal = fs.existsSync(fakePdfPython);
    check(
      'removing needed pdfTools part is refused with readable message and keeps files',
      refusedText.includes(expectedOcrName) &&
        !refusedText.includes('feature-required-by') &&
        fileKeptAfterRefusal,
      { refusedText, fileKeptAfterRefusal }
    );
    await evaluate("document.querySelector('[data-addon-card=\"pdfTools\"]')?.scrollIntoView({ block: 'center' })");
    await shot('remove-refused');

    // 3. Direct IPC without cascade is also refused
    const directRefused = await evaluate(`(async () => {
      try {
        await window.electronAPI.addons.setEnabled('pdfTools', false);
        return { refused: false };
      } catch (error) {
        return { refused: true, message: String(error && error.message || error) };
      }
    })()`);
    check(
      'direct IPC disable without cascade rejects with addon-required-by',
      directRefused.refused && directRefused.message.includes('addon-required-by:pdfTools:ocr'),
      directRefused
    );

    // 4. Turn PDF tools off -> confirm modal names OCR -> Cancel changes nothing
    await evaluate("document.querySelector('[data-addon-toggle=\"pdfTools\"]').click()");
    await until("!!document.querySelector('[data-addon-confirm-modal=\"disable\"]')", 'disable-confirm-modal');
    const disableMsg = await evaluate("document.querySelector('[data-addon-confirm-message]')?.textContent?.trim() || ''");
    check('disable confirm modal names OCR', disableMsg.includes(expectedOcrName), { disableMsg });
    await shot('disable-confirm');

    await evaluate("document.querySelector('[data-addon-confirm-cancel]').click()");
    await until("!document.querySelector('[data-addon-confirm-modal]')", 'disable-confirm-closed');
    await pause(200);
    const afterCancel = await evaluate(`(async () => {
      const list = await window.electronAPI.addons.list();
      return {
        pdfTools: list.find(a => a.id === 'pdfTools')?.enabled,
        ocr: list.find(a => a.id === 'ocr')?.enabled,
      };
    })()`);
    check('cancelling disable confirm leaves both pdfTools and ocr ON', afterCancel.pdfTools === true && afterCancel.ocr === true, afterCancel);

    // 5. Turn PDF tools off -> confirm -> BOTH pdfTools and ocr turn OFF, files still on disk
    await evaluate("document.querySelector('[data-addon-toggle=\"pdfTools\"]').click()");
    await until("!!document.querySelector('[data-addon-confirm-modal=\"disable\"]')", 'disable-confirm-modal-2');
    await evaluate("document.querySelector('[data-addon-confirm-yes]').click()");
    await until(
      "document.querySelector('[data-addon-toggle=\"pdfTools\"]')?.getAttribute('aria-checked') === 'false' && document.querySelector('[data-addon-toggle=\"ocr\"]')?.getAttribute('aria-checked') === 'false'",
      'both-disabled'
    );
    const afterCascade = await evaluate(`(async () => {
      const list = await window.electronAPI.addons.list();
      return {
        pdfTools: list.find(a => a.id === 'pdfTools')?.enabled,
        ocr: list.find(a => a.id === 'ocr')?.enabled,
        refusalCleared: !document.querySelector('[data-feature-remove-refused="pdfTools"]'),
      };
    })()`);
    const fileKeptAfterDisable = fs.existsSync(fakePdfPython);
    check(
      'confirming cascade disable turns off both pdfTools and ocr without deleting files',
      afterCascade.pdfTools === false && afterCascade.ocr === false && afterCascade.refusalCleared && fileKeptAfterDisable,
      { ...afterCascade, fileKeptAfterDisable }
    );

    // 6. Turn OCR on while PDF tools is off -> confirm names PDF tools -> Cancel keeps both off -> Confirm turns BOTH on
    await evaluate("document.querySelector('[data-addon-toggle=\"ocr\"]').click()");
    await until("!!document.querySelector('[data-addon-confirm-modal=\"enable\"]')", 'enable-confirm-modal');
    const enableMsg = await evaluate("document.querySelector('[data-addon-confirm-message]')?.textContent?.trim() || ''");
    check('enable confirm modal names PDF tools', enableMsg.includes(expectedPdfName), { enableMsg });
    await shot('enable-confirm');

    await evaluate("document.querySelector('[data-addon-confirm-cancel]').click()");
    await until("!document.querySelector('[data-addon-confirm-modal]')", 'enable-confirm-closed');
    const afterEnableCancel = await evaluate(`(async () => {
      const list = await window.electronAPI.addons.list();
      return {
        pdfTools: list.find(a => a.id === 'pdfTools')?.enabled,
        ocr: list.find(a => a.id === 'ocr')?.enabled,
      };
    })()`);
    check('cancelling enable confirm keeps both OFF', afterEnableCancel.pdfTools === false && afterEnableCancel.ocr === false, afterEnableCancel);

    await evaluate("document.querySelector('[data-addon-toggle=\"ocr\"]').click()");
    await until("!!document.querySelector('[data-addon-confirm-modal=\"enable\"]')", 'enable-confirm-modal-2');
    await evaluate("document.querySelector('[data-addon-confirm-yes]').click()");
    await until(
      "document.querySelector('[data-addon-toggle=\"pdfTools\"]')?.getAttribute('aria-checked') === 'true' && document.querySelector('[data-addon-toggle=\"ocr\"]')?.getAttribute('aria-checked') === 'true'",
      'both-reenabled'
    );
    const afterReenable = await evaluate(`(async () => {
      const list = await window.electronAPI.addons.list();
      return {
        pdfTools: list.find(a => a.id === 'pdfTools')?.enabled,
        ocr: list.find(a => a.id === 'ocr')?.enabled,
        staleRefusalGone: !document.querySelector('[data-feature-remove-refused="pdfTools"]'),
      };
    })()`);
    check(
      'confirming enable turns on both pdfTools and ocr together without stale refusal alert',
      afterReenable.pdfTools === true && afterReenable.ocr === true && afterReenable.staleRefusalGone,
      afterReenable
    );
    await evaluate("document.querySelector('[data-addon-card=\"pdfTools\"]')?.scrollIntoView({ block: 'center' })");
    await shot('both-enabled');

    // 7. No browser alert/confirm used + zero horizontal overflow at 360px + zero console errors
    const dialogsUsed = await evaluate('({ alerts: window.__key590Alerts, confirms: window.__key590Confirms })');
    check('no browser window.alert or window.confirm used', dialogsUsed.alerts === 0 && dialogsUsed.confirms === 0, dialogsUsed);

    win.setContentSize(360, 780);
    await pause(350);
    const overflow360 = await evaluate('Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)');
    check('zero horizontal overflow at 360px', overflow360 === 0, { overflow360 });
    await shot('narrow-360');

    check('zero renderer console errors', consoleErrors.length === 0, consoleErrors);
    const pass = results.every(Boolean);
    console.log('RESULT', lang, pass ? 'PASS' : 'FAIL', `${results.filter(Boolean).length}/${results.length}`);
    app.exit(pass ? 0 : 1);
    process.exit(pass ? 0 : 1);
  })().catch(async error => {
    console.log('RESULT', lang, 'ERROR', error.message);
    try {
      fs.writeFileSync(path.join(evidence, `failure-${lang}.png`), (await win.webContents.capturePage()).toPNG());
    } catch {}
    app.exit(2);
    process.exit(2);
  });
});

require('../../dist/main/index.js');
