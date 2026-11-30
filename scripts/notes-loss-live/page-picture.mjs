// Draws one page of a PDF as a PNG: node page-picture.mjs <pdf> <page> <png> (pictures for the live run, KEY-506).
import fs from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const [file, page, out] = process.argv.slice(2);
const document = await getDocument({ data: new Uint8Array(fs.readFileSync(file)) }).promise;
const sheet = await document.getPage(Number(page));
const viewport = sheet.getViewport({ scale: 1.5 });
const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height));
await sheet.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
fs.writeFileSync(out, canvas.toBuffer('image/png'));
console.log(out, canvas.width, canvas.height);
process.exit(0);
