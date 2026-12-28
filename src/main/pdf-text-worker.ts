import { asNodeProcess } from './utility-node';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import pdfParse from 'pdf-parse';
import { isArabicBackwards, isReadableText, isSavedFromBrowser, pdfPageText, plainLetters } from '../shared/utils/pdf-page-text';
import { unmirrorBrackets } from '../shared/utils/rtl-line-order';

const PAGE_MARK = '\n---PAGE_SPLIT_MARKER---\n';

// Custom page renderer to accurately capture page boundaries
function renderPageText(pageData: import('pdf-parse').PdfParsePage) {
  return pageData.getTextContent().then((content: import('pdf-parse').PdfTextContent) => PAGE_MARK + plainLetters(pdfPageText(content.items)));
}

/** Read again with the newer reader: the older one gives some books with the letters of every word backwards. */
async function newerPages(data: Uint8Array): Promise<string[]> {
  asNodeProcess();
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  // The reader made by scripts/build-pdf-text-reader.js, which knows how Arabic letters are drawn.
  const reader = path.join(__dirname, 'pdf-text-reader.mjs');
  if (existsSync(reader)) pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(reader).href;
  const loading = pdfjs.getDocument({ data, isEvalSupported: false, enableXfa: false, useSystemFonts: false, verbosity: 0 });
  try {
    const document = await loading.promise;
    const pages: string[] = [];
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number);
      const content = await page.getTextContent();
      pages.push(plainLetters(pdfPageText(content.items.flatMap(item => 'str' in item ? [item] : []))));
      page.cleanup();
    }
    return pages;
  } finally { await loading.destroy(); }
}

/** Parsing a whole book takes seconds, so it runs in this process (see services/pdf-text.ts). */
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
  let rawText = parsed.text || '';
  if (isArabicBackwards(rawText.split(PAGE_MARK.trim()))) {
    const pages = await newerPages(new Uint8Array(data)).catch(() => null);
    if (pages && !isArabicBackwards(pages)) rawText = pages.map(page => PAGE_MARK + page).join('');
  }
  // KEY-908: a browser writes the letters of an Arabic page beside its signs, and only the newer reader takes them from there.
  else if (isSavedFromBrowser(parsed.info) && /[\u0600-\u06ff\ufb50-\ufdff\ufe70-\ufefc]/u.test(rawText)) {
    const pages = await newerPages(new Uint8Array(data)).catch(() => null);
    if (pages?.some(page => page.trim())) rawText = pages.map(page => PAGE_MARK + page).join('');
  }
  const rawPages = unmirrorBrackets(rawText.split(/\r?\n---PAGE_SPLIT_MARKER---\r?\n/g).map(page => page.trim()));
  let unreadablePageCount = 0;
  let rawTotalChars = 0;
  const perPage = rawPages.map(page => {
    rawTotalChars += page.replace(/\s+/gu, '').length;
    if (/\p{L}/u.test(page) && !isReadableText(page)) {
      unreadablePageCount++;
      return '';
    }
    return page;
  });
  const cleanText = perPage.join('').trim();
  const numPages = parsed.numpages || 1;
  const avgCharsPerPage = cleanText.length / numPages;
  const hasSubstantialPageText = perPage.some(page => page.length >= 50);
  // Treat as scanned only when neither the whole book nor any individual page has substantial text.
  const isScannedImagePdf = avgCharsPerPage < 50 && !hasSubstantialPageText;
  return {
    text: isScannedImagePdf ? '' : perPage.join(PAGE_MARK),
    numpages: numPages,
    info: parsed.info || {},
    isScannedImagePdf,
    avgCharsPerPage,
    totalChars: cleanText.length,
    unreadablePageCount,
    rawTotalChars,
  };
}

process.parentPort.once('message', event => {
  void extract((event.data as { filename: string }).filename).then(
    result => process.parentPort.postMessage({ result }),
    error => {
      const name = typeof error?.name === 'string' ? error.name : '';
      const msg = String(error?.message || error);
      const formatted = name && !msg.includes(name) ? `${name}: ${msg}` : msg;
      process.parentPort.postMessage({ error: formatted });
    }
  );
});
