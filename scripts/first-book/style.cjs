// The look of the pages of "Your first book" and of the scanned demo book: A5, with the fonts Baglib itself uses (from out/).
const fs = require('node:fs'), path = require('node:path'), { pathToFileURL } = require('node:url');
const root = path.join(__dirname, '..', '..'), chunks = path.join(root, 'out', '_next', 'static', 'chunks');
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
module.exports = { css, TILE };
