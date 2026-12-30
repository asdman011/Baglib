// Draws the logo ideas and the board of layouts: electron make.cjs  → *.svg, logos.png, layouts.png
const { app, BrowserWindow } = require('electron'); const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), url = require('node:url');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-logo-'))); app.disableHardwareAcceleration(); app.commandLine.appendSwitch('force-device-scale-factor', '1');
const ink = '#1e3e2b', amber = '#9a4409', paper = '#f8f6f0';

const marks = {
  'arch-and-book': ['1 · The arch and the book', 'Today’s idea with fewer lines: the gate, the open book, the pen.', (m, a, p) => `<path fill="${m}" d="M16 92V47C16 28 37 25 50 6c13 19 34 22 34 41v45z"/><path fill="${p}" d="M25 63c9-4 18-3 23 2v19c-5-5-14-6-23-2zM75 63c-9-4-18-3-23 2v19c5-5 14-6 23-2z"/><path fill="${a}" d="M50 26l8 15-8 17-8-17z"/>`],
  'ba-book': ['2 · The ba that is a book', 'The first letter of the name in Arabic. Its bowl is an open book, its dot is a pen’s dot.', (m, a) => `<path fill="none" stroke="${m}" stroke-width="12" stroke-linejoin="round" stroke-linecap="round" d="M12 24v32c16-2 30 0 38 9 8-9 22-11 38-9V24"/><path fill="${a}" d="M50 75l10 10-10 10-10-10z"/>`],
  'shelf-arch': ['3 · The shelf that is a gate', 'Five books on a shelf, and together they are an arch.', (m, a) => `<path fill="${m}" d="M8 92V58l14-9v43zM26 92V45l14-14v61zM60 92V31l14 14v47zM78 92V49l14 9v34z"/><path fill="${a}" d="M44 92V22l6-14 6 14v70z"/>`],
  'round-city': ['4 · The round city', 'The plan of old Baghdad: round walls with four gates, and knowledge in the middle.', (m, a) => `<g fill="none" stroke="${m}" transform="rotate(9.5 50 50)"><circle cx="50" cy="50" r="41" stroke-width="10" pathLength="400" stroke-dasharray="79 21"/></g><g fill="none" stroke="${m}" transform="rotate(16 50 50)"><circle cx="50" cy="50" r="25" stroke-width="7" pathLength="400" stroke-dasharray="65 35"/></g><path fill="${a}" d="M50 38l12 12-12 12-12-12z"/>`],
  'margin': ['5 · The answer in the margin', 'A page and the amber dash that says where a text is from: the sign Baglib already uses.', (m, a, p) => `<rect x="34" y="8" width="58" height="84" rx="9" fill="${m}"/><path stroke="${p}" stroke-width="7" stroke-linecap="round" d="M48 30h30M48 50h30M48 70h17"/><path stroke="${a}" stroke-width="9" stroke-linecap="round" d="M10 50h13"/>`],
};
const svg = (k, s, dark) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${s}" height="${s}">${dark ? marks[k][2](paper, '#e8a03c', ink) : marks[k][2](ink, amber, paper)}</svg>`;
const file = f => url.pathToFileURL(path.resolve(__dirname, f)).href;
const css = `<base href="${file('.')}/"><style>${fs.readFileSync(path.join(__dirname, '../canvases/_shared/fonts.css'), 'utf8').replaceAll('/_shared/', '../canvases/_shared/')}</style><style>*{box-sizing:border-box;margin:0}html{overflow:hidden}body{background:${paper};color:#2b2119;font:17px/1.55 Tajawal;padding:64px;width:1600px}h1{font:700 48px/1.15 'Reem Kufi'}h2{font:600 25px/1.3 'Reem Kufi'}p{color:#6b6257}.g{display:grid;gap:28px;margin-top:40px}.c{background:#fff;border:1px solid #dcd7cb;border-radius:14px;overflow:hidden}`;
const dirPic = f => `../previews/${f}.webp`;
const logos = `${css}.t{padding:22px 26px 6px}.r{display:flex;align-items:center;gap:34px;padding:18px 26px 26px}.d{background:${ink};border-radius:26px;padding:26px;line-height:0}.s{display:flex;gap:14px;align-items:end}.n b{display:block;font:600 38px/1.2 'Reem Kufi';color:${ink}}</style><h1>Logo ideas for Baglib</h1><p>Drawn for a first look. Nothing in the app has changed.</p><div class="g" style="grid-template-columns:1fr 1fr">
<div class="c"><div class="t"><h2>Today</h2><p>Rich when it is large. Its thin lines run together when it is small.</p></div><div class="r"><img src="../../../public/logo.png" width="210" style="border-radius:16px"><span class="s"><img src="../../../public/logo.png" width="48"><img src="../../../public/logo.png" width="24"><img src="../../../public/logo.png" width="16"></span></div></div>
${Object.keys(marks).map(k => `<div class="c"><div class="t"><h2>${marks[k][0]}</h2><p>${marks[k][1]}</p></div><div class="r">${svg(k, 150)}<span class="d">${svg(k, 98, true)}</span><span class="s">${svg(k, 48)}${svg(k, 24)}${svg(k, 16)}</span><span class="n"><b lang="ar" dir="rtl">بغلب</b><b>Baglib</b></span></div></div>`).join('')}</div>`;
const L = [['home/home-day-01-now', 'Home'], ['home/ar-home-day-01-now', 'Home, Arabic and dark'], ['reader/read-open-01-now', 'Reader'], ['quran/qrn-read-01-now', 'Quran'], ['quran/ar-qrn-read-01-now', 'Quran, dark'], ['sunnah/sun-read-01-now', 'Sunnah'], ['poetry/byn-read-01-now', 'Poetry'], ['notes/not-home-01-now', 'Notes'], ['stats/sta-hd-01-now', 'Statistics']];
const layouts = `${css}.c img{display:block;width:100%;height:290px;object-fit:contain;object-position:top;background:#f1ece3}.c h2{padding:12px 18px;font-size:20px}</style><h1>Layouts of Baglib 1.0.0</h1><p>The app as it is today, with made-up books.</p><div class="g" style="grid-template-columns:repeat(3,1fr)">${L.map(([f, n]) => `<div class="c"><img src="${dirPic(f)}"><h2>${n}</h2></div>`).join('')}</div>`;
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  for (const k of Object.keys(marks)) { fs.writeFileSync(path.join(__dirname, k + '.svg'), svg(k, 512)); fs.writeFileSync(path.join(__dirname, k + '-dark.svg'), svg(k, 512, true)); }
  for (const [n, h] of [['logos', logos], ['layouts', layouts]]) {
    const f = path.join(__dirname, n + '.tmp.html'); fs.writeFileSync(f, '<!doctype html><meta charset="utf-8">' + h);
    const w = new BrowserWindow({ show: false, width: 1600, height: 1000, useContentSize: true, webPreferences: { offscreen: true } }); await w.loadFile(f);
    const H = await w.webContents.executeJavaScript(`document.fonts.ready.then(()=>Promise.all([...document.images].map(i=>i.decode().catch(()=>console.log(i.src))))).then(()=>document.body.scrollHeight)`);
    w.setContentSize(1600, H); await new Promise(r => setTimeout(r, 700)); fs.writeFileSync(path.join(__dirname, n + '.png'), (await w.webContents.capturePage()).toPNG()); w.destroy(); fs.unlinkSync(f); console.log(n, H);
  }
  app.quit();
});
