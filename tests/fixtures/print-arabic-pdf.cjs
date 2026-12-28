/* Prints the small Arabic files of KEY-895 with Chromium, since PDF files are not kept in the repository (KEY-722):
 *   electron tests/fixtures/print-arabic-pdf.cjs <folder>   makes sound.pdf (Scheherazade New) and slipped.pdf (Noto Naskh).
 * In the second one the text stands beside its signs, as Chromium does with some fonts in justified lines. */
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs'), path = require('node:path'), { pathToFileURL } = require('node:url');
const folder = path.resolve(process.argv[2]), root = path.resolve(__dirname, '..', '..');
const LINES = [
  'باب القياس. هذا كتاب القارئ يقرأ السطور في الصفحة كما هي في الأصل، والحمد لله رب العالمين.',
  'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ الحَمْدُ لِلَّهِ رَبِّ العَالَمِينَ.',
  'رقم الصفحة 12 في كتاب Statistical Methods، وفي الصفحة الأولى ما جاء عن رب العالمين.',
];
app.setPath('userData', path.join(folder, 'chromium'));
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  for (const [name, font] of [['sound', 'src/renderer/public/assets/poetry-fonts/scheherazadenew.ttf'], ['slipped', 'assets/pdf-editor/fonts/NotoNaskhArabic-Regular.ttf']]) {
    const page = path.join(folder, `${name}.html`);
    fs.writeFileSync(page, `<html lang="ar" dir="rtl"><meta charset="utf-8"><style>@font-face{font-family:F;src:url("${pathToFileURL(path.join(root, font))}")}</style><body style="font:18px F;line-height:1.8;text-align:justify;width:320px">${LINES.map(line => `<p>${line}</p>`).join('')}</body></html>`);
    const window = new BrowserWindow({ show: false });
    await window.loadFile(page);
    await window.webContents.executeJavaScript('document.fonts.ready.then(() => 1)');
    fs.writeFileSync(path.join(folder, `${name}.pdf`), await window.webContents.printToPDF({}));
    window.destroy();
  }
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
