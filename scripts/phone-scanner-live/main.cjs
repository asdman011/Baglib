// KEY-640 live check: the phone as a scanner. The real app opens the scanner, starts a batch and its phone link; a
// phone-sized window plays the phone: it opens the address from the QR code, sets "part of a set", "takes" two real
// cover photos (tests/real-files/cover-photos) through the page's camera input, adds a title page, and watches the
// status come back. The link listens on 127.0.0.1 only (BAGLIB_PHONE_LINK_HOST), so no firewall prompt and no network
// exposure. Windows stay off-screen (live-harness-window).
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.BAGLIB_SCAN_PROFILE;
const evidence = process.env.BAGLIB_SCAN_EVIDENCE;
const lang = process.env.BAGLIB_SCAN_LANG === 'en' ? 'en' : 'ar';
const photos = JSON.parse(process.env.BAGLIB_PHONE_PHOTOS || '[]');
// Optional: a QR decoder (jsQR) outside the repo, to check the code on screen says the same address.
const decoderPath = process.env.BAGLIB_QR_DECODER || '';
app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const L = {
  ar: { more: 'المزيد', menu: 'مسح كتب ورقية', title: 'مسح الكتب الورقية', start: 'ابدأ', set: 'شرح ابن عقيل', shoot: 'صوّر الغلاف', ready: 'جاهز', live: 'متصل', stopped: 'أغلق الحاسوب' },
  en: { more: 'More', menu: 'Scan paper books', title: 'Scan paper books', start: 'Start', set: 'Guns, Germs, and Steel', shoot: 'Photograph the cover', ready: 'Ready', live: 'Connected', stopped: 'The computer closed' },
}[lang];
let started = false;

require('../../dist/main/index.js');

app.on('browser-window-created', (_event, win) => {
  if (started) return;
  started = true;
  const consoleErrors = [];
  const watch = (contents, who) => contents.on('console-message', (_e, level, message) => {
    if (level >= 3 && !/::highlight|Download the React DevTools|net::ERR_/u.test(message)) consoleErrors.push(`${who}: ${message.slice(0, 300)}`);
  });
  watch(win.webContents, 'desktop');
  const until = async (evaluate, code, label, tries = 200, every = 400) => {
    for (let i = 0; i < tries; i++) {
      try { if (await evaluate(code)) return; } catch { /* still loading */ }
      await pause(every);
    }
    throw new Error(`timed out: ${label}`);
  };
  const desk = code => win.webContents.executeJavaScript(code, true);
  const shot = async (target, name) => {
    target.webContents.invalidate();
    await pause(400);
    fs.writeFileSync(path.join(evidence, `${lang}-${name}.png`), (await target.webContents.capturePage()).toPNG());
  };
  const clickText = (evaluate, selector, text) => evaluate(`(() => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find(n => (n.textContent || '').trim().includes(${JSON.stringify(text)}));
    if (!el) throw new Error('not found: ' + ${JSON.stringify(text)});
    el.click(); return true;
  })()`);

  (async () => {
    win.setContentSize(1440, 960);
    await until(desk, '!!window.electronAPI', 'api');
    await desk("window.electronAPI.settings.set('onboarding.v1', { seen: true })");
    await desk(`localStorage.setItem('baglib-lang', '${lang}')`);
    await desk(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`).catch(() => undefined);
    await win.loadURL('http://localhost:3000');
    await until(desk, `document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-lang');
    await until(desk, "!document.querySelector('[data-splash-brand]')", 'splash');
    await pause(800);
    await desk("document.querySelector('[data-nav-item=\"library\"]').click()");
    await until(desk, `[...document.querySelectorAll('button')].some(b => b.textContent.trim().includes(${JSON.stringify(L.more)}))`, 'more-button');
    await clickText(desk, 'button', L.more);
    await until(desk, `[...document.querySelectorAll('[role=menuitem]')].some(b => b.textContent.includes(${JSON.stringify(L.menu)}))`, 'scanner-menu-item');
    await clickText(desk, '[role=menuitem]', L.menu);
    await until(desk, `!!document.querySelector('[aria-label=${JSON.stringify(L.title)}]')`, 'scanner-dialog');
    await clickText(desk, 'button', L.start);
    await until(desk, `!!document.querySelector('[data-testid=scanner-phone-open]')`, 'session-open');

    // The phone panel: QR code and address.
    await desk("document.querySelector('[data-testid=scanner-phone-open]').click()");
    await until(desk, "!!document.querySelector('[data-testid=scanner-phone-url]')", 'phone-url', 60);
    const url = await desk("document.querySelector('[data-testid=scanner-phone-url]').textContent");
    await shot(win, '1-phone-panel');
    let qrDecoded = null;
    if (decoderPath) {
      const { width, data } = await desk(`(async () => {
        const svg = document.querySelector('[data-testid=scanner-phone-qr]');
        const size = Number(svg.viewBox.baseVal.width), scale = 8, canvas = document.createElement('canvas');
        canvas.width = canvas.height = size * scale;
        const g = canvas.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height); g.fillStyle = '#000';
        g.scale(scale, scale); g.fill(new Path2D(svg.querySelector('path').getAttribute('d')));
        return { width: canvas.width, data: Array.from(g.getImageData(0, 0, canvas.width, canvas.height).data) };
      })()`);
      const found = require(decoderPath)(Uint8ClampedArray.from(data), width, width);
      qrDecoded = found ? found.data : null;
    }

    // The "phone".
    const phone = new BrowserWindow({ width: 390, height: 844, x: -3000, y: 0, show: false, webPreferences: { contextIsolation: true, sandbox: true } });
    watch(phone.webContents, 'phone');
    phone.webContents.setUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36');
    await phone.loadURL(url, { extraHeaders: `Accept-Language: ${lang === 'ar' ? 'ar-EG,ar;q=0.9' : 'en-GB,en;q=0.9'}\n` });
    phone.showInactive();
    const ph = code => phone.webContents.executeJavaScript(code, true);
    await until(ph, `document.getElementById('link').textContent.includes(${JSON.stringify(L.live)})`, 'phone-connected', 60);
    const phoneLayout = await ph('({ lang: document.documentElement.lang, dir: document.documentElement.dir, width: document.documentElement.scrollWidth, viewport: innerWidth })');
    await shot(phone, '2-phone-empty');

    // "Part of a set", volume 1 of 4, kept for the next book.
    await ph(`(() => {
      const set = (id, value) => { const el = document.getElementById(id); el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); };
      const box = document.getElementById('isSet'); box.checked = true; box.dispatchEvent(new Event('change', { bubbles: true }));
      set('setTitle', ${JSON.stringify(L.set)}); set('volume', '1'); set('total', '4');
      return true;
    })()`);
    await shot(phone, '3-phone-set');
    const take = async (file, inputId) => {
      const data = fs.readFileSync(file).toString('base64');
      await ph(`(() => {
        const bytes = Uint8Array.from(atob(${JSON.stringify(data)}), c => c.charCodeAt(0));
        const transfer = new DataTransfer(); transfer.items.add(new File([bytes], ${JSON.stringify(path.basename(file))}, { type: 'image/jpeg' }));
        const input = document.getElementById(${JSON.stringify(inputId)}); input.files = transfer.files; input.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
    };
    for (const file of photos) await take(file, 'camera');
    const volumeAfter = await ph("document.getElementById('volume').value");

    const sessionId = (await desk('window.electronAPI.bookScanner.listSessions()'))[0].id;
    const session = () => desk(`window.electronAPI.bookScanner.getSession(${JSON.stringify(sessionId)})`);
    await until(desk, `window.electronAPI.bookScanner.getSession(${JSON.stringify(sessionId)}).then(s => s.items.length === ${photos.length})`, 'photos-arrived', 120, 500);
    await shot(phone, '4-phone-sending');
    // A title page for the first book, from the phone.
    await until(ph, "document.querySelectorAll('#list .link').length > 0", 'imprint-button', 60);
    await ph("(() => { const buttons = [...document.querySelectorAll('#list .link')]; buttons[buttons.length - 1].click(); return true; })()");
    await take(photos[0], 'imprint');
    await until(desk, `window.electronAPI.bookScanner.getSession(${JSON.stringify(sessionId)}).then(s => s.items.some(i => i.imprint))`, 'imprint-arrived', 60, 500);
    await until(desk, `window.electronAPI.bookScanner.getSession(${JSON.stringify(sessionId)}).then(s => s.items.every(i => !['queued','reading','searching'].includes(i.status)))`, 'queue-done', 360, 1000);
    await pause(1500);
    const phoneStatuses = await ph("[...document.querySelectorAll('#list .pill')].map(p => p.textContent)");
    await shot(phone, '5-phone-status');
    const read = await session();
    await desk("(() => { const cards = document.querySelectorAll('[data-testid=scanner-phone-panel] button'); return true; })()");
    await shot(win, '6-desktop-with-phone-scans');

    // Stop the link from the desktop; the phone sees it and the port is closed.
    await clickText(desk, '[data-testid=scanner-phone-panel] button', lang === 'ar' ? 'أوقف الاتصال بالهاتف' : 'Stop phone link');
    await until(desk, "!document.querySelector('[data-testid=scanner-phone-panel]')", 'panel-closed', 30);
    await pause(500);
    await ph("document.dispatchEvent(new Event('visibilitychange')); true");
    await until(ph, `!document.getElementById('stopped').hidden`, 'phone-sees-stop', 40);
    await shot(phone, '7-phone-stopped');
    const portClosed = await new Promise(resolve => {
      require('node:http').get(url, res => { res.resume(); resolve(false); }).on('error', () => resolve(true));
    });

    const result = {
      lang, url, qrDecoded, phoneLayout, volumeAfter, phoneStatuses, portClosed, consoleErrors,
      scans: read.items.map(item => ({ name: item.name, status: item.status, reasons: item.reasons, readBy: item.readBy, hasImprint: Boolean(item.imprint), hasOcrCopy: Boolean(item.ocrPath && fs.existsSync(item.ocrPath)), edited: item.edited, fields: { title: item.fields.title, authors: item.fields.authors, seriesTitle: item.fields.seriesTitle, volumeNumber: item.fields.volumeNumber, totalVolumes: item.fields.totalVolumes }, photo: item.photo.size })),
    };
    fs.writeFileSync(path.join(evidence, `result-${lang}.json`), JSON.stringify(result, null, 2));
    phone.destroy();
    app.exit(0);
  })().catch(async error => {
    try { await shot(win, 'error'); } catch { /* window gone */ }
    fs.writeFileSync(path.join(evidence, `error-${lang}.txt`), String(error && error.stack ? error.stack : error));
    app.exit(1);
  });
});
