import { asNodeProcess } from './utility-node';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import pdfParse from 'pdf-parse';
import { hasSplitWordCandidate, isArabicBackwards, isReadableText, isSavedFromBrowser, pdfPageText, plainLetters, rejoinSplitWords } from '../shared/utils/pdf-page-text';
import { unmirrorBrackets } from '../shared/utils/rtl-line-order';
import { getPdfPasswordError } from '../shared/pdf-password';

const PAGE_MARK = '\n---PAGE_SPLIT_MARKER---\n';

/** Read with the newer pdfjs-dist reader (supports passwords, AES-256, and Chromium /ActualText). */
async function readWithPdfJs(data: Uint8Array, password?: string): Promise<{ pages: string[]; numpages: number; info: Record<string, unknown> }> {
  asNodeProcess();
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  // The reader made by scripts/build-pdf-text-reader.js, which knows how Arabic letters are drawn.
  const reader = path.join(__dirname, 'pdf-text-reader.mjs');
  if (existsSync(reader)) pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(reader).href;
  const loading = pdfjs.getDocument({
    data,
    ...(password !== undefined ? { password } : {}),
    isEvalSupported: false,
    enableXfa: false,
    useSystemFonts: false,
    verbosity: 0,
  });
  try {
    const document = await loading.promise;
    const pages: string[] = [];
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number);
      const content = await page.getTextContent();
      pages.push(plainLetters(pdfPageText(content.items.flatMap(item => 'str' in item ? [item] : []))));
      page.cleanup();
    }
    const meta = await document.getMetadata().catch(() => null);
    const info = meta?.info && typeof meta.info === 'object' ? (meta.info as Record<string, unknown>) : {};
    return { pages, numpages: document.numPages || 1, info };
  } finally { await loading.destroy(); }
}

/** Read specific pages with the newer pdfjs-dist reader so position-based glyph advances resolve inside-piece spaces (KEY-920). */
async function readPagesWithPdfJs(data: Uint8Array, pageNumbers: readonly number[]): Promise<Map<number, string>> {
  asNodeProcess();
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const reader = path.join(__dirname, 'pdf-text-reader.mjs');
  if (existsSync(reader)) pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(reader).href;
  const loading = pdfjs.getDocument({
    data,
    isEvalSupported: false,
    enableXfa: false,
    useSystemFonts: false,
    verbosity: 0,
  });
  try {
    const document = await loading.promise;
    const out = new Map<number, string>();
    for (const number of pageNumbers) {
      if (number < 1 || number > document.numPages) continue;
      const page = await document.getPage(number);
      const content = await page.getTextContent();
      out.set(number, plainLetters(pdfPageText(content.items.flatMap(item => 'str' in item ? [item] : []))));
      page.cleanup();
    }
    return out;
  } finally { await loading.destroy(); }
}

/** Read again with the newer reader: the older one gives some books with the letters of every word backwards. */
async function newerPages(data: Uint8Array, password?: string): Promise<string[]> {
  return (await readWithPdfJs(data, password)).pages;
}

/** Parsing a whole book takes seconds, so it runs in this process (see services/pdf-text.ts). */
async function extract(filename: string, password?: string) {
  const data = await readFile(filename);
  if (data.length < 10 || !data.subarray(0, 1024).toString('latin1').includes('%PDF-')) {
    console.warn('[baglib:pdf-text] Skipped non-PDF or corrupt file');
    return null;
  }
  let rawText = '';
  let numPages = 1;
  let info: Record<string, unknown> = {};

  if (password !== undefined) {
    const modern = await readWithPdfJs(new Uint8Array(data), password);
    rawText = modern.pages.map(page => PAGE_MARK + page).join('');
    numPages = modern.numpages;
    info = modern.info;
  } else {
    const warn = console.warn;
    // Suppress verbose internal pdf.js font warnings that flood dev terminal
    console.warn = (...args: unknown[]) => {
      if (typeof args[0] === 'string' && args[0].includes('Ran out of space in font private use area')) return;
      warn.apply(console, args);
    };
    let parsed: import('pdf-parse').PdfParseResult | null = null;
    const parsedPages: string[] = [];
    const splitCandidatePages: number[] = [];
    try {
      parsed = await pdfParse(new Uint8Array(data), {
        pagerender: (pageData: import('pdf-parse').PdfParsePage) => {
          const pageNumber = parsedPages.length + 1;
          parsedPages.push('');
          return pageData.getTextContent().then((content: import('pdf-parse').PdfTextContent) => {
            const text = plainLetters(pdfPageText(content.items));
            parsedPages[pageNumber - 1] = text;
            if (hasSplitWordCandidate(content.items, text)) splitCandidatePages.push(pageNumber);
            return PAGE_MARK + text;
          });
        },
      });
    } catch (parseErr) {
      // Legacy pdf-parse fails on AES-256 and owner-only encrypted files; retry once with modern pdfjs-dist.
      const modern = await readWithPdfJs(new Uint8Array(data)).catch(modernErr => {
        if (getPdfPasswordError(modernErr)) throw modernErr;
        if (getPdfPasswordError(parseErr)) throw parseErr;
        throw modernErr;
      });
      rawText = modern.pages.map(page => PAGE_MARK + page).join('');
      numPages = modern.numpages;
      info = modern.info;
    } finally {
      console.warn = warn;
    }

    if (parsed) {
      rawText = parsed.text || '';
      numPages = parsed.numpages || 1;
      info = parsed.info || {};
      if (isArabicBackwards(rawText.split(PAGE_MARK.trim()))) {
        const pages = await newerPages(new Uint8Array(data)).catch(() => null);
        if (pages && !isArabicBackwards(pages)) rawText = pages.map(page => PAGE_MARK + page).join('');
      }
      // KEY-908: a browser writes the letters of an Arabic page beside its signs, and only the newer reader takes them from there.
      else if (isSavedFromBrowser(info) && /[\u0600-\u06ff\ufb50-\ufdff\ufe70-\ufefc]/u.test(rawText)) {
        const pages = await newerPages(new Uint8Array(data)).catch(() => null);
        if (pages?.some(page => page.trim())) rawText = pages.map(page => PAGE_MARK + page).join('');
      }
      // KEY-920: old pdf.js 1.10 keeps zero-advance backspaced spaces inside a piece after ligatures and hyphens;
      // verify only those candidate pages with modern pdfjs-dist positions.
      else if (splitCandidatePages.length > 0) {
        const modernByPage = await readPagesWithPdfJs(new Uint8Array(data), splitCandidatePages).catch(() => null);
        if (modernByPage) {
          let changed = false;
          for (const pageNumber of splitCandidatePages) {
            const modern = modernByPage.get(pageNumber);
            if (!modern) continue;
            const fixed = rejoinSplitWords(parsedPages[pageNumber - 1], modern);
            if (fixed !== parsedPages[pageNumber - 1]) {
              parsedPages[pageNumber - 1] = fixed;
              changed = true;
            }
          }
          if (changed) rawText = parsedPages.map(page => PAGE_MARK + page).join('');
        }
      }
    }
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
  const avgCharsPerPage = cleanText.length / numPages;
  const hasSubstantialPageText = perPage.some(page => page.length >= 50);
  // Treat as scanned only when neither the whole book nor any individual page has substantial text.
  const isScannedImagePdf = avgCharsPerPage < 50 && !hasSubstantialPageText;
  return {
    text: isScannedImagePdf ? '' : perPage.join(PAGE_MARK),
    numpages: numPages,
    info,
    isScannedImagePdf,
    avgCharsPerPage,
    totalChars: cleanText.length,
    unreadablePageCount,
    rawTotalChars,
  };
}

process.parentPort.once('message', event => {
  const input = event.data as { filename: string; password?: string };
  void extract(input.filename, typeof input.password === 'string' && input.password.length > 0 ? input.password : undefined).then(
    result => process.parentPort.postMessage({ result }),
    error => {
      const pw = getPdfPasswordError(error);
      if (pw) {
        process.parentPort.postMessage({ error: pw === 'incorrect' ? 'PasswordException: Incorrect Password' : 'PasswordException: No password given' });
        return;
      }
      const name = typeof error?.name === 'string' ? error.name : '';
      const msg = String(error?.message || error);
      const formatted = name && !msg.includes(name) ? `${name}: ${msg}` : msg;
      process.parentPort.postMessage({ error: formatted });
    }
  );
});
