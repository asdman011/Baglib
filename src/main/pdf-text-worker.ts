import { readFile } from 'node:fs/promises';
import { parentPort, workerData } from 'node:worker_threads';
import pdfParse from 'pdf-parse';
import { pdfLineText, unmirrorBrackets, type PlacedText } from '../shared/utils/rtl-line-order';

// Custom page renderer to accurately capture page boundaries
function renderPageText(pageData: import('pdf-parse').PdfParsePage) {
  return pageData.getTextContent().then(function (textContent: import('pdf-parse').PdfTextContent) {
    const lines: PlacedText[][] = [];
    let lastY: number | undefined;
    for (const item of textContent.items) {
      const piece = { str: item.str, x: item.transform[4], width: item.width ?? 0 };
      if (lastY === item.transform[5] && lines.length) lines[lines.length - 1].push(piece);
      else lines.push([piece]);
      lastY = item.transform[5];
    }
    const text = lines.map(pdfLineText).join('\n');
    return '\n---PAGE_SPLIT_MARKER---\n' + text;
  });
}

/** Parsing a whole book takes seconds, so it runs here rather than on the thread that serves the viewer. */
async function extract(filename: string) {
  const data = await readFile(filename);
  if (data.length < 10 || !data.subarray(0, 1024).toString('latin1').includes('%PDF-')) {
    console.warn('[baglib:pdf-text] Skipped non-PDF or corrupt file');
    return null;
  }
  const warn = console.warn;
  // Suppress verbose internal pdf.js font warnings that flood dev terminal
  console.warn = (...args: unknown[]) => {
    if (typeof args[0] === 'string' && args[0].includes('Ran out of space in font private use area')) return;
    warn.apply(console, args);
  };
  let parsed: import('pdf-parse').PdfParseResult;
  try { parsed = await pdfParse(new Uint8Array(data), { pagerender: renderPageText }); }
  finally { console.warn = warn; }
  const rawText = parsed.text || '';
  const perPage = unmirrorBrackets(rawText.split(/\r?\n---PAGE_SPLIT_MARKER---\r?\n/g).map(page => page.trim()));
  const cleanText = perPage.join('').trim();
  const numPages = parsed.numpages || 1;
  const avgCharsPerPage = cleanText.length / numPages;
  const hasSubstantialPageText = perPage.some(page => page.length >= 50);
  // Treat as scanned only when neither the whole book nor any individual page has substantial text.
  const isScannedImagePdf = avgCharsPerPage < 50 && !hasSubstantialPageText;
  return { text: isScannedImagePdf ? '' : rawText, numpages: numPages, info: parsed.info || {}, isScannedImagePdf, avgCharsPerPage, totalChars: cleanText.length };
}

void extract(workerData.filename as string).then(result => parentPort?.postMessage({ result }), error => parentPort?.postMessage({ error: String(error?.message || error) }));
