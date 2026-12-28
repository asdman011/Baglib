// KEY-898 live Electron verification (hidden off-screen window, throwaway profile, English light & Arabic dark).
// Run via: node scripts/key898-live/run.cjs
const { app } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { execFileSync, spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const lang = process.argv.includes('ar') ? 'ar' : 'en';
const theme = lang === 'ar' ? 'dark' : 'light';
const build = path.resolve(process.env.BAGLIB_BUILD || path.join(root, '.baglib-data', 'key898-build', 'ws'));
const profile = process.env.BAGLIB_KEY898_PROFILE || path.join(root, '.baglib-data', `key898-live-${lang}-${process.pid}`);
const evidence = path.join(root, '.baglib-data', 'key898-evidence');
const python = path.join(root, '.baglib-data', 'pdf-engine', 'venv', 'Scripts', 'python.exe');

fs.mkdirSync(profile, { recursive: true });
fs.mkdirSync(evidence, { recursive: true });
require('../lib/live-cleanup.cjs')(profile);

app.setPath('userData', profile);
app.setAppPath(root);
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
Object.assign(process.env, {
  BAGLIB_RENDERER: 'export',
  BAGLIB_REGISTER_PROTOCOL: '0',
  BAGLIB_DATA_DIR: profile,
});

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const failures = [];
const begun = Date.now();
const check = (name, ok, detail = '') => {
  const sec = Math.round((Date.now() - begun) / 1000);
  console.log(`${ok ? 'PASS' : 'FAIL'} [${lang}/${theme} ${sec}s] ${name}${detail ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`);
  if (!ok) failures.push(name);
};

const finish = code => {
  console.log(failures.length ? `FAILED ${lang}: ${failures.join('; ')}` : `ALL PASSED ${lang}`);
  spawnSync('taskkill', ['/PID', String(process.pid), '/T', '/F'], { windowsHide: true });
  app.exit(code);
};

setTimeout(() => {
  console.error(`TIMEOUT [${lang}/${theme}]`);
  failures.push('timeout');
  finish(2);
}, 360_000).unref();

// Synthetic made-up passwords (only exist in this run)
const PW = {
  lockedUser: 'K898OpenPass!',
  lockedOwner: 'K898OwnerPass!',
  wrongAttempt: 'K898WrongTry!',
  newUser: 'K898NewOpen!',
  newOwner: 'K898NewOwner!',
  onlyOwner: 'K898OnlyOwner!',
};

function createSyntheticPdfs(dir) {
  const script = `
import sys, os, pikepdf, pymupdf

out_dir, p_u1, p_o1, p_o3, font_dir = sys.argv[1:6]
plain_path = os.path.join(out_dir, "plain-to-lock.pdf")

doc = pymupdf.open()
archive = pymupdf.Archive(font_dir) if os.path.isdir(font_dir) else None
css = "@font-face { font-family: ArFont; src: url('DejaVuSans.ttf'); } body { font-family: ArFont, sans-serif; font-size: 15px; line-height: 1.7; }"

p1 = doc.new_page(width=595, height=842)
p1.insert_htmlbox(
    pymupdf.Rect(50, 60, 545, 780),
    "<div>"
    "<h1>Lantern Study Notes — Page One</h1>"
    "<p>This synthetic volume examines optics, astronomy, and quiet study habits across two readable pages for live verification.</p>"
    "<p dir='rtl'>هذا نص تجريبي عربي في الصفحة الأولى للتحقق من فتح الكتب المقفلة والبحث فيها وقراءتها بوضوح.</p>"
    "</div>",
    css=css,
    archive=archive,
)
p2 = doc.new_page(width=595, height=842)
p2.insert_htmlbox(
    pymupdf.Rect(50, 60, 545, 780),
    "<div>"
    "<h1>Second Page — Meridian Index</h1>"
    "<p>On this second page stands the unique search beacon QUASARLIGHT together with clear prose for page verification.</p>"
    "<p dir='rtl'>في الصفحة الثانية توجد كلمة سراجية مميزة للبحث السريع والتأكد من سلامة القراءة والتنقل بين الصفحات.</p>"
    "</div>",
    css=css,
    archive=archive,
)
doc.save(plain_path)
doc.close()

with pikepdf.open(plain_path) as pdf:
    pdf.save(
        os.path.join(out_dir, "locked-both.pdf"),
        encryption=pikepdf.Encryption(user=p_u1, owner=p_o1, R=6, allow=pikepdf.Permissions(print_highres=False, extract=True)),
    )

with pikepdf.open(plain_path) as pdf:
    pdf.save(
        os.path.join(out_dir, "owner-only.pdf"),
        encryption=pikepdf.Encryption(user="", owner=p_o3, R=6, allow=pikepdf.Permissions(print_highres=False, extract=True)),
    )
`;
  execFileSync(
    python,
    ['-I', '-c', script, dir, PW.lockedUser, PW.lockedOwner, PW.onlyOwner, path.join(root, 'assets', 'pdf-editor', 'fonts')],
    { stdio: 'pipe', timeout: 30_000 },
  );
  return {
    plain: path.join(dir, 'plain-to-lock.pdf'),
    locked: path.join(dir, 'locked-both.pdf'),
    ownerOnly: path.join(dir, 'owner-only.pdf'),
  };
}

function scanProfileForSecrets(profileDir, ignoreDir, secrets, consoleLines) {
  const hits = [];
  const walk = dir => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (path.resolve(full) === path.resolve(ignoreDir)) continue;
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        try {
          const buf = fs.readFileSync(full);
          for (const secret of secrets) {
            if (buf.includes(Buffer.from(secret, 'utf8')) || buf.includes(Buffer.from(secret, 'utf16le'))) {
              hits.push({ file: path.relative(profileDir, full), secret: '[REDACTED]' });
            }
          }
        } catch { /* locked/ephemeral */ }
      }
    }
  };
  walk(profileDir);
  for (const line of consoleLines) {
    for (const secret of secrets) {
      if (line.includes(secret)) hits.push({ file: 'console', secret: '[REDACTED]' });
    }
  }
  return hits;
}

const consoleLines = [];
let started = false;
app.on('browser-window-created', (_event, win) => {
  if (started) return;
  started = true;
  win.webContents.setAudioMuted(true);
  win.webContents.on('console-message', (_e, _level, msg) => {
    consoleLines.push(String(msg));
  });
  win.webContents.once('did-finish-load', () => {
    run(win)
      .catch(async err => {
        console.error(`ERROR [${lang}/${theme}]:`, err);
        failures.push(`uncaught:${err.message}`);
        try {
          fs.writeFileSync(path.join(evidence, `error-${lang}-${theme}.png`), (await win.webContents.capturePage()).toPNG());
        } catch {}
      })
      .finally(() => finish(failures.length ? 1 : 0));
  });
});

async function run(win) {
  const js = code => win.webContents.executeJavaScript(code, true);
  const until = async (code, label, ms = 30_000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      try {
        const val = await js(code);
        if (val) return val;
      } catch {}
      await pause(120);
    }
    throw new Error(`Timed out waiting for: ${label}`);
  };
  const shot = async name => {
    win.webContents.invalidate();
    await pause(350);
    const png = (await win.webContents.capturePage()).toPNG();
    fs.writeFileSync(path.join(evidence, `${name}-${lang}-${theme}.png`), png);
  };
  const strings = fs.readFileSync(path.join(root, `src/renderer/locales/${lang}.ts`), 'utf8');
  const T = key => {
    const found = strings.match(new RegExp(`^\\s*'?${key}'?:\\s*("(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*')`, 'm'))?.[1];
    if (!found) throw new Error(`Missing locale key: ${key}`);
    return Function(`return ${found}`)();
  };
  const TOP = "([...document.querySelectorAll('[data-pdf-workstation]')].at(-1))";
  const button = (label, within = 'document') =>
    `[...${within}.querySelectorAll('button')].filter(b => b.offsetParent && (b.textContent.trim() === ${JSON.stringify(label)} || b.getAttribute('aria-label') === ${JSON.stringify(label)})).at(-1)`;
  const fill = async (selectorExpr, value) => {
    await js(`(() => {
      const e = ${selectorExpr};
      if (!e) throw new Error('Element not found for fill');
      e.focus();
      const proto = Object.getPrototypeOf(e);
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(e, ${JSON.stringify(value)});
      e.dispatchEvent(new Event(e.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    })()`);
    await pause(150);
  };

  win.setContentSize(1360, 880);
  win.show();

  await until('!!window.electronAPI?.addBook && !!document.querySelector("[data-app-shell]")', 'app shell');

  // Generate synthetic test PDFs inside a dedicated subfolder (excluded from password scan only because encrypted bytes live there)
  const pdfDir = path.join(profile, 'test-pdfs');
  fs.mkdirSync(pdfDir, { recursive: true });
  const files = createSyntheticPdfs(pdfDir);

  await js(`(async () => {
    window.__baglibDisableTabsPersist = true;
    await window.electronAPI.settings.set('onboarding.v1', { seen: true });
    await window.electronAPI.settings.set('shell.navPinned.v1', true);
    localStorage.setItem('baglib-lang', ${JSON.stringify(lang)});
    localStorage.setItem('baglib-theme', ${JSON.stringify(theme)});
  })()`);

  const books = [
    { id: 'book-locked', title: lang === 'ar' ? 'كتاب مقفل للاختبار' : 'Locked Study Book', filePath: files.locked },
    { id: 'book-plain', title: lang === 'ar' ? 'كتاب للقفل والفتح' : 'Book To Lock', filePath: files.plain },
    { id: 'book-owner', title: lang === 'ar' ? 'كتاب بكلمة مالك فقط' : 'Owner Only Book', filePath: files.ownerOnly },
  ];
  for (const b of books) {
    await js(`window.electronAPI.addBook(${JSON.stringify({
      id: b.id,
      title: b.title,
      author: lang === 'ar' ? 'مؤلف تجريبي' : 'Test Author',
      workType: 'book',
      bookType: 'digital',
      digitalFormat: 'PDF',
      filePath: b.filePath,
      language: lang,
    })})`);
  }

  // Reload into target lang & theme
  await win.loadURL('app://-/');
  await until(`document.documentElement.lang === ${JSON.stringify(lang)} && !!document.querySelector('[data-nav-item=library]')`, 'reloaded app');
  await pause(600);

  const openBook = async title => {
    await js(`(() => {
      const nav = document.querySelector('[data-nav-item=library]');
      if (nav) nav.click();
    })()`);
    await until(`(() => {
      let e = [...document.querySelectorAll('h3,h4')].find(el => el.textContent.trim() === ${JSON.stringify(title)});
      while (e) {
        const b = [...e.querySelectorAll('button')].find(btn => /^(Read|قراءة)$/.test(btn.title) || /^(Read|قراءة)$/.test(btn.textContent.trim()));
        if (b) { b.click(); return true; }
        e = e.parentElement;
      }
      return false;
    })()`, `open book ${title}`);
    await until(`!!document.querySelector('[data-reader-bar-section=menu]') || !!document.querySelector('[data-pdf-password-prompt]')`, `reader mounted for ${title}`);
    await pause(500);
  };

  const closeBook = async () => {
    // Close active reader tab or click back to library
    const closed = await js(`(() => {
      const back = document.querySelector('[data-pdf-password-back]');
      if (back) { back.click(); return 'back'; }
      const tabClose = document.querySelector('[data-workspace-tab][data-active="true"] button[aria-label*="Close"], [data-workspace-tab][data-active="true"] button[aria-label*="إغلاق"]');
      if (tabClose) { tabClose.click(); return 'tab'; }
      const lib = document.querySelector('[data-nav-item=library]');
      if (lib) { lib.click(); return 'nav'; }
      return '';
    })()`);
    await pause(500);
    // Ensure no reader tab remains mounted in background so password holder actually unmounts!
    await js(`(() => {
      const closeButtons = [...document.querySelectorAll('[data-workspace-tab] button[aria-label*="Close"], [data-workspace-tab] button[aria-label*="إغلاق"]')];
      for (const btn of closeButtons) {
        const tab = btn.closest('[data-workspace-tab]');
        if (tab && !tab.textContent.includes(${JSON.stringify(lang === 'ar' ? 'المكتبة' : 'Library')})) btn.click();
      }
    })()`);
    await until(`!document.querySelector('[data-pdf-workstation]')`, 'reader unmounted');
    await pause(300);
    return closed;
  };

  const openSecurityEncryptTool = async () => {
    await js(`document.querySelector('[data-reader-bar-section=menu]')?.click()`);
    await pause(700);
    if (!await js(`!!document.querySelector('[data-reader-chrome=tools]')`)) {
      await js(`document.querySelector('[data-reader-bar-section=menu]')?.click()`);
    }
    await until(`!!document.querySelector('[data-pdf-tool-item="encrypt"]')`, 'encrypt tool button');
    await until(`!document.querySelector('[data-pdf-tool-item="encrypt"]').disabled`, 'encrypt tool ready', 60_000);
    await js(`document.querySelector('[data-pdf-tool-item="encrypt"]').click()`);
    await until(`(() => {
      const inputs = ${TOP}?.querySelectorAll('aside[data-reader-chrome=tools] input[type=password]');
      return inputs && inputs.length >= 2;
    })()`, 'encrypt password inputs');
    await pause(300);
  };

  let lastJobId = '';
  const recordJob = async () => { lastJobId = await js(`${TOP}?.dataset.pdfJobId ?? ''`); };
  const waitJob = async label => {
    await until(`${TOP}.dataset.pdfJobId !== ${JSON.stringify(lastJobId)} && ['completed', 'failed', 'cancelled'].includes(${TOP}.dataset.pdfJobState)`, label, 150_000);
    await pause(800);
    await until(`${TOP}.dataset.pdfJobState !== 'running'`, `${label} settle`, 60_000);
    await pause(400);
    return js(`({
      state: ${TOP}.dataset.pdfJobState,
      alerts: [...${TOP}.querySelectorAll('[role=alert]')].map(e => e.innerText.trim()).filter(Boolean),
      notice: ${TOP}.querySelector('[data-pdf-notice]')?.innerText?.trim() ?? '',
      hasCanvas: !!${TOP}.querySelector('.pdf-page-container canvas'),
      hasLoadError: !!${TOP}.querySelector('[data-book-load-error]'),
      hasPrompt: !!${TOP}.querySelector('[data-pdf-password-prompt]'),
    })`);
  };

  // =========================================================================
  // STEP 1: Open locked PDF -> calm prompt, focus in field, no "damaged", no endless checking
  // =========================================================================
  await openBook(books[0].title);
  await until(`!!document.querySelector('[data-pdf-password-prompt]')`, 'password prompt visible');
  await pause(400);
  const step1 = await js(`({
    hasPrompt: !!document.querySelector('[data-pdf-password-prompt]'),
    hasDamaged: !!document.querySelector('[data-book-load-error]') || /damaged|unreadable|تالف/iu.test(document.body.innerText),
    focused: document.activeElement === document.querySelector('[data-pdf-password-input]'),
    ocrState: document.querySelector('[data-reader-ocr-chip]')?.getAttribute('data-ocr-state') ?? '',
    titleText: document.querySelector('[data-pdf-password-prompt] h3')?.textContent?.trim() ?? '',
  })`);
  check('1. locked PDF shows calm password prompt (no damaged, focused, ocr not stuck checking)',
    step1.hasPrompt && !step1.hasDamaged && step1.focused && step1.ocrState === 'locked',
    step1,
  );
  await shot('01-locked-prompt');

  // =========================================================================
  // STEP 2: Show/hide password toggle + Wrong password (via Enter key)
  // =========================================================================
  await js(`document.querySelector('[data-pdf-password-toggle]').click()`);
  const shownType = await js(`document.querySelector('[data-pdf-password-input]').type`);
  await js(`document.querySelector('[data-pdf-password-toggle]').click()`);
  const hiddenType = await js(`document.querySelector('[data-pdf-password-input]').type`);
  check('2a. show/hide password eye button toggles input type', shownType === 'text' && hiddenType === 'password', { shownType, hiddenType });

  await fill(`document.querySelector('[data-pdf-password-input]')`, PW.wrongAttempt);
  await js(`document.querySelector('[data-pdf-password-prompt] form').requestSubmit()`);
  await until(`!!document.querySelector('[data-pdf-password-error]')`, 'wrong password error');
  await pause(300);
  const step2 = await js(`({
    errorText: document.querySelector('[data-pdf-password-error]')?.textContent?.trim() ?? '',
    hasDamaged: !!document.querySelector('[data-book-load-error]') || /damaged|unreadable|تالف/iu.test(document.body.innerText),
    focused: document.activeElement === document.querySelector('[data-pdf-password-input]'),
  })`);
  check('2b. wrong password says so beside field (no damaged, focus stays in input)',
    step2.errorText === T('pdfWrongPassword') && !step2.hasDamaged && step2.focused,
    step2,
  );
  await shot('02-wrong-password');

  // =========================================================================
  // STEP 3: Right password opens PDF, renders page 1, ends text-layer check
  // =========================================================================
  await fill(`document.querySelector('[data-pdf-password-input]')`, PW.lockedUser);
  await js(`document.querySelector('[data-pdf-password-prompt] form').requestSubmit()`);
  await until(`!document.querySelector('[data-pdf-password-prompt]') && !!document.querySelector('.pdf-page-container canvas')`, 'unlocked PDF page 1 rendered', 30_000);
  await until(`document.querySelector('[data-reader-ocr-chip]')?.getAttribute('data-ocr-state') === 'text-layer'`, 'OCR chip finished checking -> text-layer', 30_000);
  await pause(600);
  const step3 = await js(`({
    hasCanvas: !!document.querySelector('.pdf-page-container canvas'),
    ocrState: document.querySelector('[data-reader-ocr-chip]')?.getAttribute('data-ocr-state') ?? '',
    pageCountText: document.querySelector('[data-reader-page]')?.innerText?.slice(0, 200) ?? '',
    hasTextLayer: (document.querySelector('.textLayer')?.textContent?.trim()?.length ?? 0) > 10,
  })`);
  check('3. right password opens PDF, renders page & words layer, finishes text check',
    step3.hasCanvas && step3.ocrState === 'text-layer' && step3.hasTextLayer,
    { hasCanvas: step3.hasCanvas, ocrState: step3.ocrState, hasTextLayer: step3.hasTextLayer },
  );
  await shot('03-unlocked-page1');

  // =========================================================================
  // STEP 4: In-book search finds word on page 2 and navigates to page 2
  // =========================================================================
  const searchWord = lang === 'ar' ? 'سراجية' : 'QUASARLIGHT';
  await js(`(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', ctrlKey: true, bubbles: true }));
  })()`);
  await until(`!!document.querySelector('[data-reader-search-drawer] input')`, 'in-book search drawer');
  await fill(`document.querySelector('[data-reader-search-drawer] input')`, searchWord);
  await until(`(() => {
    const drawer = document.querySelector('[data-reader-search-drawer]');
    if (!drawer) return false;
    return drawer.innerText.includes(${JSON.stringify(searchWord)}) && /[1-9١-٩]/.test(drawer.innerText);
  })()`, 'in-book search match on page 2', 20_000);
  await pause(350);
  // Click the search result card to jump to page 2
  await js(`(() => {
    const drawer = document.querySelector('[data-reader-search-drawer]');
    const mark = drawer?.querySelector('mark');
    const card = mark?.closest('button, [role="button"], [tabindex], .cursor-pointer') || [...(drawer?.querySelectorAll('button, [role="button"], .cursor-pointer') ?? [])].find(el => el.textContent.includes(${JSON.stringify(searchWord)}));
    if (card) card.click();
  })()`);
  await until(`document.querySelector('[data-reader-page]')?.getAttribute('data-reader-page') === '2' && !!document.querySelector('.pdf-page-container[data-page-number="2"] canvas')`, 'jumped to page 2', 15_000);
  await pause(500);
  const step4 = await js(`({
    page: document.querySelector('[data-reader-page]')?.getAttribute('data-reader-page'),
    hasPage2Canvas: !!document.querySelector('.pdf-page-container[data-page-number="2"] canvas'),
    page2Text: document.querySelector('.pdf-page-container[data-page-number="2"] .textLayer')?.textContent?.trim()?.slice(0, 120) ?? '',
  })`);
  check('4. in-book search finds word and opens page 2', step4.page === '2' && step4.hasPage2Canvas, step4);
  await shot('04-search-page2');

  await closeBook();

  // =========================================================================
  // STEP 5: Lock an open book in tools (Fault B) -> page stays visible
  // =========================================================================
  await openBook(books[1].title);
  await until(`!!document.querySelector('.pdf-page-container canvas')`, 'plain book rendered', 25_000);
  await openSecurityEncryptTool();

  await fill(`(${TOP}.querySelectorAll('aside[data-reader-chrome=tools] input[type=password]')[0])`, PW.newUser);
  await fill(`(${TOP}.querySelectorAll('aside[data-reader-chrome=tools] input[type=password]')[1])`, PW.newOwner);
  await until(`!${button(T('pdfSuiteEncrypt'), TOP)}?.disabled`, 'Lock button enabled');
  await recordJob();
  await js(`${button(T('pdfSuiteEncrypt'), TOP)}.click()`);
  const lockResult = await waitJob('lock file');
  await until(`!!${TOP}.querySelector('.pdf-page-container canvas') && !${TOP}.querySelector('[data-book-load-error]') && !${TOP}.querySelector('[data-pdf-password-prompt]')`, 'page stays visible after locking', 20_000);
  await pause(500);
  check('5. after locking open book in tools, page stays visible (no damaged, no prompt)',
    lockResult.state === 'completed' && !lockResult.alerts.length && !lockResult.hasLoadError && !lockResult.hasPrompt,
    lockResult,
  );
  await shot('05-locked-stays-visible');

  // =========================================================================
  // STEP 6: Save locked copy over the book (warning shown!), close, open again -> asks password
  // =========================================================================
  await until(`!!${TOP}.querySelector('[data-pdf-staged-outputs] select')`, 'staged outputs save mode');
  await fill(`${TOP}.querySelector('[data-pdf-staged-outputs] select')`, 'overwrite');
  await until(`!!${TOP}.querySelector('[data-pdf-lock-overwrite-warning]')`, 'lock overwrite warning shown');
  const warningText = await js(`${TOP}.querySelector('[data-pdf-lock-overwrite-warning]').innerText.trim()`);
  check('6a. overwrite warning explains password is needed each time and cannot be recovered',
    warningText === T('pdfLockOverwriteWarning'),
    warningText,
  );
  await shot('06-lock-overwrite-warning');

  await js(`[...${TOP}.querySelectorAll('[data-pdf-staged-outputs] button')].at(-1).click()`);
  await until(`!${TOP}.querySelector('[data-pdf-staged-outputs]')`, 'overwrite save finished', 30_000);
  await pause(900);
  const afterSaveVisible = await js(`!!${TOP}.querySelector('.pdf-page-container canvas') && !${TOP}.querySelector('[data-book-load-error]') && !${TOP}.querySelector('[data-pdf-password-prompt]')`);
  check('6b. page stays visible right after saving locked copy over book', afterSaveVisible);

  // Close book (clears password from memory) and reopen -> MUST ask for password again!
  await closeBook();
  await openBook(books[1].title);
  await until(`!!document.querySelector('[data-pdf-password-prompt]')`, 'reopened locked book asks for password', 20_000);
  await pause(400);
  check('6c. after closing and reopening locked book, password is asked again (cleared on close)', true);
  await shot('07-reopened-asks-password');

  // Unlock with newUser so we can proceed to Step 7
  await fill(`document.querySelector('[data-pdf-password-input]')`, PW.newUser);
  await js(`document.querySelector('[data-pdf-password-prompt] form').requestSubmit()`);
  await until(`!document.querySelector('[data-pdf-password-prompt]') && !!document.querySelector('.pdf-page-container canvas')`, 'reopened locked book unlocked', 25_000);
  await pause(500);

  // =========================================================================
  // STEP 7: Remove the lock beside the book (Fault C)
  // =========================================================================
  await openSecurityEncryptTool();

  // 7a: Opening password alone (fields empty -> uses in-memory opening password) either gives clear notice or clear permissions sentence
  await recordJob();
  await js(`${button(T('pdfDecrypt'), TOP)}.click()`);
  const openOnlyDecrypt = await waitJob('decrypt with opening password');
  const expectedOpenSentence =
    openOnlyDecrypt.alerts.some(a => a === T('pdfPermissionsPasswordRequired')) ||
    openOnlyDecrypt.notice === T('pdfNoticeLimits');
  check('7a. opening password alone gives clear permissions sentence or limits-remain notice',
    expectedOpenSentence,
    openOnlyDecrypt,
  );

  // If 7a staged an intermediate output (limits-remain), close & reopen or continue directly with owner password on the session.
  // Actually re-open security tool on the still-saved locked book cleanly to test owner password removal from scratch!
  if (openOnlyDecrypt.state === 'completed') {
    await closeBook();
    await openBook(books[1].title);
    await fill(`document.querySelector('[data-pdf-password-input]')`, PW.newUser);
    await js(`document.querySelector('[data-pdf-password-prompt] form').requestSubmit()`);
    await until(`!document.querySelector('[data-pdf-password-prompt]') && !!document.querySelector('.pdf-page-container canvas')`, 're-unlocked for owner decrypt', 25_000);
    await openSecurityEncryptTool();
  }

  // 7b: Remove the lock with the owner password
  await fill(`(${TOP}.querySelectorAll('aside[data-reader-chrome=tools] input[type=password]')[1])`, PW.newOwner);
  await recordJob();
  await js(`${button(T('pdfDecrypt'), TOP)}.click()`);
  const decryptResult = await waitJob('decrypt with owner password');
  check('7b. remove the lock beside the book succeeds with owner password',
    decryptResult.state === 'completed' && !decryptResult.alerts.length && decryptResult.hasCanvas && !decryptResult.hasLoadError,
    decryptResult,
  );
  await shot('08-lock-removed');

  // Save unlocked copy over the book, close, reopen -> opens WITHOUT asking!
  await until(`!!${TOP}.querySelector('[data-pdf-staged-outputs] select')`, 'staged outputs after decrypt');
  await fill(`${TOP}.querySelector('[data-pdf-staged-outputs] select')`, 'overwrite');
  await js(`[...${TOP}.querySelectorAll('[data-pdf-staged-outputs] button')].at(-1).click()`);
  await until(`!${TOP}.querySelector('[data-pdf-staged-outputs]')`, 'unlocked overwrite saved', 30_000);
  await pause(800);

  await closeBook();
  await openBook(books[1].title);
  await until(`!!document.querySelector('.pdf-page-container canvas')`, 'unlocked book opens without prompt', 25_000);
  await pause(400);
  const reopenedUnlocked = await js(`!document.querySelector('[data-pdf-password-prompt]') && !document.querySelector('[data-book-load-error]') && !!document.querySelector('.pdf-page-container canvas')`);
  check('7c. after saving unlocked copy and reopening, no password is asked', reopenedUnlocked);

  await closeBook();

  // =========================================================================
  // STEP 8: Owner-password-only file opens without asking
  // =========================================================================
  await openBook(books[2].title);
  await until(`!!document.querySelector('.pdf-page-container canvas')`, 'owner-only book opens directly', 25_000);
  await until(`document.querySelector('[data-reader-ocr-chip]')?.getAttribute('data-ocr-state') === 'text-layer'`, 'owner-only OCR chip ends cleanly', 30_000);
  await pause(500);
  const step8 = await js(`({
    hasCanvas: !!document.querySelector('.pdf-page-container canvas'),
    hasPrompt: !!document.querySelector('[data-pdf-password-prompt]'),
    hasLoadError: !!document.querySelector('[data-book-load-error]'),
    ocrState: document.querySelector('[data-reader-ocr-chip]')?.getAttribute('data-ocr-state') ?? '',
  })`);
  check('8. owner-only PDF opens silently without asking for a password',
    step8.hasCanvas && !step8.hasPrompt && !step8.hasLoadError && step8.ocrState === 'text-layer',
    step8,
  );
  await shot('09-owner-only-opens');

  await closeBook();

  // =========================================================================
  // STEP 9: Scan entire profile (DB, settings, logs, cache) + console logs for any password
  // =========================================================================
  const secrets = Object.values(PW);
  const leaks = scanProfileForSecrets(profile, pdfDir, secrets, consoleLines);
  check('9. zero test passwords found anywhere in profile (DB, logs, settings, cache) or console',
    leaks.length === 0,
    leaks,
  );

  // Clean up test PDFs immediately
  fs.rmSync(pdfDir, { recursive: true, force: true });
}

require(path.join(build, 'dist', 'main', 'boot.js'));
