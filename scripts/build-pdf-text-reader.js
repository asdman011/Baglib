// KEY-908: the pdf.js that reads the text of whole books for the search, with BagLib's steps for Arabic in it
// (see pdfjs-letter-order.js). It lies beside pdf-text-worker.js.
const fs = require('fs');
const path = require('path');
const { buildSync } = require('esbuild');
const { withLetterOrder, MARK } = require('./pdfjs-letter-order');

const source = path.resolve(__dirname, '../node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs');
buildSync({
  stdin: { contents: withLetterOrder(fs.readFileSync(source, 'utf8')), resolveDir: path.dirname(source), sourcefile: 'pdf.worker.mjs' },
  banner: { js: MARK },
  outfile: path.resolve(__dirname, '../dist/main/pdf-text-reader.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'es2022',
  minify: true,
  logLevel: 'error',
});
