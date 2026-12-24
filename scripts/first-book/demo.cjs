// Builds the demo books of KEY-803: assets/first-book/{en,ar}-fit.epub and {en,ar}-scan.pdf, with their covers.
// The scan is printed, photographed and dirtied on purpose: it must have no text of its own.
// Run after `npm run build:renderer` (the fonts come from out/): node_modules/electron/dist/electron.exe scripts/first-book/demo.cjs
const { app, BrowserWindow } = require('electron');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs'), path = require('node:path');
const { zipSync, strToU8 } = require('fflate');
const { css } = require('./style.cjs');
const text = require('./demo-text.cjs');
const root = path.join(__dirname, '..', '..'), out = path.join(root, 'assets', 'first-book'), work = path.join(root, '.baglib-data', 'first-book-build');
const engine = path.join(root, '.baglib-data', 'pdf-engine'), python = path.join(engine, 'venv', 'Scripts', 'python.exe');
app.setPath('userData', work);
app.on('window-all-closed', () => {});
const digits = lang => value => new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-US').format(value);
const steps = (lang, turn, list) => `<div class="do"><b>${turn}</b><ol>${list.map((x, i) => `<li><i>${digits(lang)(i + 1)}</i><span>${x}</span></li>`).join('')}</ol></div>`;
const shell = (lang, d, title, body, more = '') => `<!doctype html><html lang="${lang}" dir="${d.dir}"><head><meta charset="utf-8"><title>${title}</title><style>${css(lang)}${more}</style></head><body>${body}</body></html>`;
const cover = (d, book, more = '') => `<section class="page cover ${more}"><div class="k">${d.author}</div><h1>${book.title}</h1><p class="s">${book.sub}</p><p class="m">${book.part}</p></section>`;
// The three teaching books are one family: the same frame, another colour each.
const FIT = '.cover{background:#7c3a12}', SCAN = 'body,.page{background:#fff!important;color:#1b1b1b!important}.line{background:#fff;border-color:#222}h1,.do li i{color:#111!important}.part,.do b,.after,.num{color:#333!important}.do{border-color:#333}.cover{color:#222!important}.cover h1,.cover .k,.cover .m{color:#222!important}.cover:before,.cover:after{border-color:#333}';

function epub(lang, d) {
  const book = d.fit, id = `urn:baglib:demo-fit-${lang}`;
  const page = (title, body) => `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}" xml:lang="${lang}" dir="${d.dir}"><head><title>${title}</title><link rel="stylesheet" type="text/css" href="style.css"/></head><body>${body}</body></html>`;
  const chapters = book.chapters.map(c => page(c.title, `<h1>${c.title}</h1>${c.text.map(x => `<p>${x}</p>`).join('')}${c.steps ? `<p class="turn"><strong>${d.turn}</strong></p><ol>${c.steps.map(x => `<li>${x}</li>`).join('')}</ol>` : ''}${c.note ? `<aside epub:type="footnote" id="note-1"><p><a href="#ref-1">${digits(lang)(1)}</a> ${c.note}</p></aside>` : ''}`));
  const files = {
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8('<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'),
    'OEBPS/style.css': strToU8('body{line-height:1.8;margin:1em}h1{color:#7c3a12}.turn{color:#b45309}sup{line-height:0}aside{font-size:.9em;border-top:1px solid;margin-top:2em;padding-top:.5em}'),
    'OEBPS/cover.jpg': new Uint8Array(fs.readFileSync(path.join(out, `${lang}-fit.jpg`))),
    'OEBPS/cover.xhtml': strToU8(page(book.title, `<section epub:type="cover"><img src="cover.jpg" alt="${book.title}"/></section>`)),
    'OEBPS/nav.xhtml': strToU8(page(book.title, `<nav epub:type="toc"><ol>${book.chapters.map((c, i) => `<li><a href="c${i + 1}.xhtml">${c.title}</a></li>`).join('')}</ol></nav>`)),
    'OEBPS/book.opf': strToU8(`<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="${lang}" dir="${d.dir}"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">${id}</dc:identifier><dc:title>${book.title}</dc:title><dc:creator>${d.author}</dc:creator><dc:language>${lang}</dc:language><meta property="dcterms:modified">2026-12-24T00:00:00Z</meta><meta name="cover" content="cover"/></metadata><manifest><item id="cover" href="cover.jpg" media-type="image/jpeg" properties="cover-image"/><item id="front" href="cover.xhtml" media-type="application/xhtml+xml"/><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="style.css" media-type="text/css"/>${chapters.map((_, i) => `<item id="c${i + 1}" href="c${i + 1}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine page-progression-direction="${d.dir}"><itemref idref="front"/>${chapters.map((_, i) => `<itemref idref="c${i + 1}"/>`).join('')}</spine></package>`),
    ...Object.fromEntries(chapters.map((chapter, i) => [`OEBPS/c${i + 1}.xhtml`, strToU8(chapter)])),
  };
  fs.writeFileSync(path.join(out, `${lang}-fit.epub`), zipSync(files, { level: 9, mtime: new Date(2026, 11, 24) }));
}

app.whenReady().then(async () => {
  fs.mkdirSync(work, { recursive: true });
  const pdftoppm = fs.globSync(path.join(engine, 'poppler', '*', 'Library', 'bin', 'pdftoppm.exe'))[0];
  const print = async (name, html) => {
    const file = path.join(work, `${name}.html`), pdf = path.join(work, `${name}.pdf`); fs.writeFileSync(file, html);
    const win = new BrowserWindow({ show: false, width: 1000, height: 1200 });
    await win.loadFile(file); await win.webContents.executeJavaScript('document.fonts.ready.then(()=>1)');
    const over = await win.webContents.executeJavaScript(`[...document.querySelectorAll('.page')].map((p,i)=>p.scrollHeight>p.clientHeight+1?i+1:0).filter(Boolean)`);
    if (over.length) console.error('TEXT DOES NOT FIT', name, over);
    fs.writeFileSync(pdf, await win.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true })); win.destroy(); return pdf;
  };
  for (const lang of ['en', 'ar']) {
    const d = text[lang];
    const front = await print(`${lang}-fit`, shell(lang, d, d.fit.title, cover(d, d.fit), FIT));
    execFileSync(pdftoppm, ['-jpeg', '-jpegopt', 'quality=86', '-singlefile', '-scale-to-x', '480', '-scale-to-y', '-1', front, path.join(out, `${lang}-fit`)]);
    epub(lang, d);
    const body = cover(d, d.scan) + d.scan.pages.map((p, i) => `<section class="page"><div class="part">${d.scan.part}</div><h1>${p.title}</h1>${p.text.map(x => `<p>${x}</p>`).join('')}<div class="line"><span>${p.line}</span></div>${steps(lang, d.turn, p.steps)}<p class="after">${p.after}</p><div class="num">${digits(lang)(i + 2)}</div></section>`).join('');
    const printed = await print(`${lang}-scan`, shell(lang, d, d.scan.title, body, SCAN)), prefix = path.join(work, `${lang}-scan`);
    execFileSync(pdftoppm, ['-gray', '-png', '-r', '200', printed, prefix]);
    execFileSync(python, ['-I', path.join(__dirname, 'photograph.py'), path.join(out, `${lang}-scan.pdf`), path.join(out, `${lang}-scan.jpg`), lang, d.scan.title, d.author, ...d.scan.pages.map((_, i) => `${prefix}-${i + 1}.png`), `${prefix}-${d.scan.pages.length + 1}.png`], { stdio: 'inherit' });
    for (const kind of ['fit.epub', 'scan.pdf']) console.log(lang, kind, fs.statSync(path.join(out, `${lang}-${kind}`)).size, 'bytes');
  }
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
