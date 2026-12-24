// Builds assets/first-book/{en,ar}.{pdf,jpg} and src/shared/first-book-places.json (KEY-798), with the fonts Baglib itself uses.
// The letters are drawn as shapes and the words are written again under them (text_layer.py), so Arabic selects properly.
// Run after `npm run build:renderer` (the fonts come from out/): node_modules/electron/dist/electron.exe scripts/first-book/build.cjs
const { app, BrowserWindow } = require('electron');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs'), path = require('node:path'), { pathToFileURL } = require('node:url');
const root = path.join(__dirname, '..', '..'), out = path.join(root, 'assets', 'first-book'), chunks = path.join(root, 'out', '_next', 'static', 'chunks');
app.setPath('userData', path.join(root, '.baglib-data', 'first-book-build'));
app.on('window-all-closed', () => {}); // one window closes before the next opens
const text = require('./text.cjs');
const engine = path.join(root, '.baglib-data', 'pdf-engine');
const ghostscript = path.join(engine, 'ghostscript', 'bin', 'gswin64c.exe'), python = path.join(engine, 'venv', 'Scripts', 'python.exe');
const W = 148, H = 210; // A5, in millimetres
const faces = new Set();
for (const file of fs.readdirSync(chunks).filter(name => name.endsWith('.css'))) {
  for (const match of fs.readFileSync(path.join(chunks, file), 'utf8').matchAll(/@font-face\{font-family:(Tajawal|Reem Kufi|Amiri);[^}]*\}/g)) {
    faces.add(match[0].replace(/url\(\.\.\/media\//g, `url(${pathToFileURL(path.join(root, 'out', '_next', 'static', 'media')).href}/`));
  }
}
const TILE = { library: '#0284c7', quran: '#059669', sunnah: '#0d9488', notes: '#7c3aed', cards: '#c026d3', planner: '#4f46e5' };
const css = lang => `${[...faces].join('')}
@page{size:${W}mm ${H}mm;margin:0}*{box-sizing:border-box;margin:0;padding:0}html{-webkit-print-color-adjust:exact}
body{font-family:Amiri,serif;color:#2c221a;font-size:${lang === 'ar' ? '14.5pt' : '13pt'};line-height:${lang === 'ar' ? 1.95 : 1.65}}
.page{width:${W}mm;height:${H}mm;position:relative;overflow:hidden;break-after:page;background:#fbf8f1;padding:17mm 16mm 14mm;display:flex;flex-direction:column}
.page:last-child{break-after:auto}
.part{font:600 10.5pt/1.5 Tajawal,sans-serif;color:#b45309}
h1{font:600 ${lang === 'ar' ? 25 : 24}pt/1.4 'Reem Kufi',serif;color:#1e3e2b;margin-bottom:5mm;word-spacing:.14em}
p+p{margin-top:2.5mm}
.line{margin:6mm 0;padding:5.5mm 6mm;border:.35mm solid #1e3e2b;border-radius:3mm;background:#fff;font-weight:700;font-size:${lang === 'ar' ? 19 : 14.5}pt;line-height:1.7;text-align:center}
.line span{display:inline-block;white-space:nowrap}.line .second{display:block;color:#6e5e4f;font-weight:400}
.do{font:400 11pt/1.75 Tajawal,sans-serif;border-inline-start:.9mm solid #b45309;padding-inline-start:5mm}
.do b{display:block;color:#b45309;font-weight:700;margin-bottom:1mm}.do ol{list-style:none}.do li{display:flex;gap:3mm}.do li i{font-style:normal;font-weight:700;color:#1e3e2b;min-width:4mm}
.after{margin-top:auto;padding-top:4mm;font-size:${lang === 'ar' ? 13 : 12}pt;color:#6e5e4f;border-top:.2mm solid #dcd4c3}
.num{position:absolute;inset-block-end:6mm;inset-inline:0;text-align:center;font:500 9pt Tajawal;color:#a89880}
.places{display:grid;grid-template-columns:1fr 1fr;gap:3mm 6mm;margin:5mm 0 3mm;font:400 11pt/1.4 Tajawal,sans-serif}.places div{display:flex;align-items:center;gap:3mm}.places i{width:7mm;height:7mm;border-radius:2mm;flex:none}.places b{display:block;font-weight:700}.places small{color:#6e5e4f;font-size:9.5pt}
.note{font:400 11pt/1.6 Tajawal,sans-serif;color:#6e5e4f}
.cover{background:#1e3e2b;color:#f4ead2;align-items:center;justify-content:center;text-align:center;padding:20mm}
.cover:before,.cover:after{content:'';position:absolute;inset:8mm;border:.3mm solid #d9b878;border-radius:3mm}.cover:after{inset:9.6mm;border-width:.15mm;opacity:.6}
.cover .k{font:600 13pt 'Reem Kufi';color:#d9b878;margin-bottom:9mm}.cover h1{font-size:34pt;color:#fff;margin-bottom:7mm}.cover .s{font-size:${lang === 'ar' ? 16 : 14}pt;line-height:1.75;max-width:92mm}.cover .m{font:400 10.5pt Tajawal;color:#d9b878;margin-top:12mm}
.cover .g{position:absolute;inset-block-end:19mm;inset-inline:0;font:500 11pt Tajawal}`;
const html = (lang, d) => {
  const n = value => new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-US').format(value);
  const page = (p, index) => `<section class="page"><div class="part">${p.part}</div><h1>${p.title}</h1>${p.text.map(x => `<p>${x}</p>`).join('')}
${p.places ? `<div class="places">${p.places.map(([id, name, what]) => `<div><i style="background:${TILE[id]}"></i><span><b>${name}</b><small>${what}</small></span></div>`).join('')}</div><p class="note">${p.placesNote}</p>` : ''}
<div class="line"><span data-line="${index + 2}">${p.line}</span>${p.line2 ? `<span class="second">${p.line2}</span>` : ''}</div>
${p.steps ? `<div class="do"><b>${p.task}</b><ol>${p.steps.map((x, i) => `<li><i>${n(i + 1)}</i><span>${x}</span></li>`).join('')}</ol></div>` : ''}<p class="after">${p.after}</p><div class="num">${n(index + 2)}</div></section>`;
  return `<!doctype html><html lang="${lang}" dir="${d.dir}"><head><meta charset="utf-8"><title>${d.title}</title><meta name="author" content="${d.author}"><style>${css(lang)}</style></head><body>
<section class="page cover"><div class="k">${d.cover.kicker}</div><h1>${d.cover.title}</h1><p class="s">${d.cover.sub}</p><p class="m">${d.cover.meta}</p><p class="g">${d.cover.go}</p></section>${d.pages.map(page).join('')}</body></html>`;
};
app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true });
  const work = path.join(root, '.baglib-data', 'first-book-build'); fs.mkdirSync(work, { recursive: true });
  const places = {};
  for (const lang of ['en', 'ar']) {
    const file = path.join(work, `${lang}.html`); fs.writeFileSync(file, html(lang, text[lang]));
    const win = new BrowserWindow({ show: false, width: 1000, height: 1200 });
    await win.loadFile(file); await win.webContents.executeJavaScript('document.fonts.ready.then(()=>1)');
    // Where each framed line sits, as parts of its page, so the tour can point at it at any zoom.
    places[lang] = await win.webContents.executeJavaScript(`Object.fromEntries([...document.querySelectorAll('[data-line]')].map(el=>{const p=el.closest('.page').getBoundingClientRect(),r=el.getBoundingClientRect(),f=v=>Math.round(v*10000)/10000;return [el.dataset.line,{x:f((r.left-p.left)/p.width),y:f((r.top-p.top)/p.height),w:f(r.width/p.width),h:f(r.height/p.height)}]}))`);
    const over = await win.webContents.executeJavaScript(`[...document.querySelectorAll('.page')].map((p,i)=>p.scrollHeight>p.clientHeight+1?i+1:0).filter(Boolean)`);
    if (over.length) console.error('TEXT DOES NOT FIT', lang, over);
    const pdf = await win.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true, generateTaggedPDF: true });
    // Every line of words with its place on the page.
    const pages = await win.webContents.executeJavaScript(`[...document.querySelectorAll('.page')].map(page=>{const p=page.getBoundingClientRect(),lines=[];
      for(const walker=document.createTreeWalker(page,NodeFilter.SHOW_TEXT);walker.nextNode();){const node=walker.currentNode;let last=null;
        for(const m of node.data.matchAll(/\\S+/g)){const range=document.createRange();range.setStart(node,m.index);range.setEnd(node,m.index+m[0].length);const r=range.getBoundingClientRect();
          if(last&&Math.abs(last.t-r.top)<4){last.text+=' '+m[0];last.l=Math.min(last.l,r.left);last.r=Math.max(last.r,r.right)}else lines.push(last={text:m[0],t:r.top,l:r.left,r:r.right,h:r.height})}}
      return lines.map(x=>({text:x.text,rtl:/[\\u0600-\\u06ff]/.test(x.text),x:(x.l-p.left)/p.width,y:(x.t-p.top)/p.height,w:(x.r-x.l)/p.width,h:x.h/p.height}))})`);
    const plain = path.join(work, `${lang}-plain.pdf`), shapes = path.join(work, `${lang}-shapes.pdf`), lines = path.join(work, `${lang}-lines.json`), done = path.join(out, `${lang}.pdf`);
    fs.writeFileSync(plain, pdf); fs.writeFileSync(lines, JSON.stringify({ lang, title: text[lang].title, author: text[lang].author, redraw: lang === 'ar', titles: [text[lang].cover.title, ...text[lang].pages.map(page => page.title)], pages }));
    // English selects properly as Chromium writes it, and stays ten times smaller.
    const redraw = lang === 'ar';
    if (redraw) execFileSync(ghostscript, ['-dBATCH', '-dNOPAUSE', '-dQUIET', '-dSAFER', '-sDEVICE=pdfwrite', '-dNoOutputFonts', '-dCompatibilityLevel=1.7', `-sOutputFile=${shapes}`, plain]);
    execFileSync(python, ['-I', path.join(__dirname, 'text_layer.py'), redraw ? shapes : plain, lines, done], { stdio: 'inherit' });
    // The cover shown in the library is page 1.
    execFileSync(fs.globSync(path.join(engine, 'poppler', '*', 'Library', 'bin', 'pdftoppm.exe'))[0], ['-jpeg', '-jpegopt', 'quality=86', '-singlefile', '-scale-to-x', '480', '-scale-to-y', '-1', '-l', '1', done, path.join(out, lang)]);
    console.log(lang, fs.statSync(done).size, 'bytes'); win.destroy();
  }
  fs.writeFileSync(path.join(root, 'src', 'shared', 'first-book-places.json'), JSON.stringify(places, null, 2) + '\n'); app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
