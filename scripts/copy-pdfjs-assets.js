const fs = require('fs');
const path = require('path');
const { buildSync } = require('esbuild');
const { withLetterOrder, MARK } = require('./pdfjs-letter-order');

const rootDir = path.resolve(__dirname, '..');
const srcWorker = path.join(rootDir, 'node_modules', 'pdfjs-dist', 'build', 'pdf.worker.mjs');
const srcCmaps = path.join(rootDir, 'node_modules', 'pdfjs-dist', 'cmaps');
const srcFonts = path.join(rootDir, 'node_modules', 'pdfjs-dist', 'standard_fonts');

const targets = [
  path.join(rootDir, 'public', 'vendor', 'pdfjs'),
  path.join(rootDir, 'src', 'renderer', 'public', 'vendor', 'pdfjs'),
];

targets.forEach((targetDir) => {
  fs.mkdirSync(targetDir, { recursive: true });
  buildSync({ entryPoints: [path.join(rootDir, 'assets', 'pdf-raster-worker.ts')], outfile: path.join(targetDir, 'pdf.raster.worker.mjs'), bundle: true, format: 'esm', platform: 'browser', target: 'chrome128', minify: true });
  const coverOut = path.join(targetDir, 'pdf.cover.min.js');
  if (!fs.existsSync(coverOut)) {
    buildSync({
      entryPoints: [path.join(rootDir, 'node_modules', 'pdfjs-dist', 'build', 'pdf.mjs')],
      outfile: coverOut,
      bundle: true,
      format: 'iife',
      globalName: 'baglibCoverPdfjs',
      platform: 'browser',
      target: 'chrome128',
      minify: true,
    });
  }
  for (const filename of ['pdf-cover-frame.html', 'pdf-cover-frame.js']) {
    fs.copyFileSync(path.join(rootDir, 'assets', filename), path.join(targetDir, filename));
  }

  // The parser reads the letters of Arabic signs in their order (KEY-885). A copy made before that is made again.
  for (const [filename, format] of [['pdf.worker.min.mjs', 'esm'], ['pdf.worker.bundle.js', 'iife']]) {
    const workerDest = path.join(targetDir, filename);
    if (fs.existsSync(workerDest) && fs.readFileSync(workerDest, 'utf8').startsWith(MARK)) continue;
    buildSync({
      stdin: { contents: withLetterOrder(fs.readFileSync(srcWorker, 'utf8')), resolveDir: path.dirname(srcWorker), sourcefile: 'pdf.worker.mjs' },
      banner: { js: MARK },
      outfile: workerDest,
      bundle: true,
      format,
      platform: 'browser',
      target: 'chrome128',
      minify: true,
    });
  }

  const cmapsDest = path.join(targetDir, 'cmaps');
  if (fs.existsSync(srcCmaps) && !fs.existsSync(cmapsDest)) {
    fs.cpSync(srcCmaps, cmapsDest, { recursive: true });
  }

  const fontsDest = path.join(targetDir, 'standard_fonts');
  if (fs.existsSync(srcFonts) && !fs.existsSync(fontsDest)) {
    fs.cpSync(srcFonts, fontsDest, { recursive: true });
  }
});

const outDevDir = path.join(rootDir, 'out', 'dev');
const outDevRoutes = path.join(outDevDir, 'types', 'routes.d.ts');
if (fs.existsSync(outDevRoutes)) {
  try {
    const routesContent = fs.readFileSync(outDevRoutes, 'utf8');
    if (routesContent.includes('type AppRoutes = never')) {
      fs.rmSync(outDevDir, { recursive: true, force: true });
      console.log('[baglib] Cleared stale out/dev Next.js route cache.');
    }
  } catch {}
}

console.log('[baglib] Copied PDF.js worker, cmaps, and fonts to public vendor directories.');
// KEY-465: the synthesised athan chime was removed (music), so nothing is generated here any more.
