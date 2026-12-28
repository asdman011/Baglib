import path from 'node:path';
import fs from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { parseCsv } from '../../../shared/note-import';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { isEmptyZipBytes, isPdfBytes, isZipBytes, stirlingFilename } from '../../../shared/stirling-contract';
import type { PdfEngineTools } from './python';
import { textToHtml, textToMarkdown } from './text-export';
import { runPdfHelper } from './view-cache-runtime';

/**
 * What the engine gets wrong on real books is done or finished here, for both the tool window and the reader.
 * Each case was found by reading the output with other PDF software: scripts/pdf-output-live.
 */
export interface EngineStep { operation: string; parameters: Record<string, unknown> }
export interface EngineFile { name: string; data: Buffer }
export interface EngineResponse { data: Buffer; contentType: string | null; disposition: string | null;
  /** Pages the search for words could not read surely. */
  unsure?: number[] }
export interface PageToolContext { tools: PdfEngineTools; signal: AbortSignal; password?: string; language?: 'ar' | 'en' }
export type EngineCall = (step: EngineStep, files: EngineFile[]) => Promise<EngineResponse>;

export const pageToolsAvailable = (tools: PdfEngineTools) => Boolean(tools.python && tools.script && fs.existsSync(tools.python) && fs.existsSync(path.join(path.dirname(tools.script), 'page_tools.py')));

/** Runs one part of page_tools.py. Gives nothing back when the helper had nothing to write. */
export async function pageTool(context: PageToolContext, command: string, data: Buffer, options?: Record<string, unknown>, others: Record<string, Buffer | Buffer[]> = {}): Promise<Buffer | null> {
  const work = await mkdtemp(path.join(os.tmpdir(), 'baglib-page-'));
  try {
    const input = path.join(work, 'input.pdf'), output = path.join(work, 'output'), request = path.join(work, 'options.json');
    await writeFile(input, data);
    const files: Record<string, unknown> = {};
    for (const [name, content] of Object.entries(others)) {
      const written: string[] = [];
      for (const [index, item] of (Array.isArray(content) ? content : [content]).entries()) {
        const file = path.join(work, `${name}-${index}`);
        await writeFile(file, item);
        written.push(file);
      }
      files[name] = Array.isArray(content) ? written : written[0];
    }
    await writeFile(request, JSON.stringify({ ...options, ...files }), 'utf8');
    await runPdfHelper(context.tools, 'page_tools.py', [command, input, output, request], context.signal, context.password ? { BAGLIB_PDF_PASSWORD: context.password } : undefined);
    return fs.existsSync(output) ? await readFile(output) : null;
  } finally { await rm(work, { recursive: true, force: true }); }
}

const pdf = (data: Buffer | null): EngineResponse => {
  if (!data) throw new Error('invalid-output');
  return { data, contentType: 'application/pdf', disposition: null };
};
const json = (data: Buffer | null): EngineResponse => ({ ...pdf(data), contentType: 'application/json' });
const zip = (data: Buffer): EngineResponse => ({ data, contentType: 'application/zip', disposition: null });
const isTrue = (value: unknown) => String(value) === 'true';
const stem = (file: EngineFile) => path.parse(file.name).name;

const FIRST_AS_SEEN = new Set(['/api/v1/general/scale-pages', '/api/v1/general/multi-page-layout', '/api/v1/general/pdf-to-single-page']);
const FACTS = new Set(['/api/v1/analysis/document-properties', '/api/v1/analysis/basic-info']);

/** Steps that must not be bundled into the engine's own pipeline, because this module takes part in them. */
export const PAGE_TOOL_STEPS = new Set([
  ...FIRST_AS_SEEN, ...FACTS,
  '/api/v1/general/crop', '/api/v1/general/merge-pdfs', '/api/v1/general/split-by-size-or-count', '/api/v1/general/split-pdf-by-chapters',
  '/api/v1/misc/add-stamp', '/api/v1/misc/add-page-numbers', '/api/v1/misc/add-image', '/api/v1/misc/replace-invert-pdf', '/api/v1/misc/update-metadata', '/api/v1/misc/compress-pdf', '/api/v1/misc/show-javascript',
  '/api/v1/security/add-watermark', '/api/v1/security/sanitize-pdf', '/api/v1/security/auto-redact',
  '/api/v1/convert/pdf/html', '/api/v1/convert/pdf/csv', '/api/v1/convert/pdf/markdown', '/api/v1/filter/filter-page-size',
]);

/** In points, the short side first. */
const STANDARD_SIZES: Record<string, [number, number]> = {
  A0: [2384, 3370], A1: [1684, 2384], A2: [1191, 1684], A3: [842, 1191], A4: [595, 842], A5: [420, 595], A6: [298, 420], LETTER: [612, 792], LEGAL: [612, 1008],
};

/** One step of a tool, by the engine, by the page helper, or by both. */
export async function runEngineStep(context: PageToolContext, step: EngineStep, files: EngineFile[], engine: EngineCall): Promise<EngineResponse> {
  const { operation, parameters } = step;
  const [file] = files;
  if (!pageToolsAvailable(context.tools) || !files.length || !PAGE_TOOL_STEPS.has(operation)) return engine(step, files);

  if (operation === '/api/v1/general/merge-pdfs') {
    try { return await engine(step, files); } catch (error) {
      if (context.signal.aborted || (error as Error).message === 'encrypted') throw error;
      // The engine cannot join every pair of books; the pages, links and contents lists are joined here instead.
      const order = parameters.sortType === 'byFileName' ? [...files].sort((first, second) => first.name.localeCompare(second.name)) : files;
      return pdf(await pageTool(context, 'merge', order[0].data, { generateToc: isTrue(parameters.generateToc), titles: order.map(stem) }, { more: order.slice(1).map(item => item.data) }));
    }
  }
  // Every other tool here works on one book, so several books are done one after another.
  if (files.length > 1) {
    const done: EngineFile[] = [], unsure = new Set<number>();
    for (const item of files) {
      const result = await runEngineStep(context, step, [item], engine);
      result.unsure?.forEach(page => unsure.add(page));
      done.push(...(isZipBytes(result.data) ? unzipped(result.data) : [{ name: item.name, data: result.data }]));
    }
    return { ...zip(zipped(done)), ...(unsure.size ? { unsure: [...unsure] } : {}) };
  }
  const helped = async (command: string, options?: Record<string, unknown>, data = file.data, others?: Record<string, Buffer>) => pdf(await pageTool(context, command, data, options, others));

  if (operation === '/api/v1/general/scale-pages' && (parameters.pageSize ?? 'KEEP') === 'KEEP') return helped('scale', parameters);
  if (FIRST_AS_SEEN.has(operation)) return engine(step, [{ ...file, data: (await helped('prepare')).data }]);
  if (operation === '/api/v1/misc/add-page-numbers') {
    const { data } = await engine(step, files);
    // A black number cannot be read on a dark page; a colour the person chose is left alone.
    const black = /^(#000000)?$/u.test(String(parameters.fontColor ?? ''));
    return helped('number', { position: parameters.position, customMargin: parameters.customMargin, black }, data);
  }
  if (operation === '/api/v1/general/crop') {
    if (!isTrue(parameters.removeDataOutsideCrop)) return helped('crop', parameters);
    const { data } = await helped('prepare');
    // The part that takes the rest of the page away also turns pages it thinks are sideways.
    return helped('upright', {}, (await engine(step, [{ ...file, data }])).data, { original: data });
  }
  if (operation === '/api/v1/security/add-watermark' && parameters.watermarkType !== 'image' && parameters.watermarkType !== 'IMAGE') {
    const marked = await helped('text', { ...parameters, text: parameters.watermarkText, tile: true });
    if (!isTrue(parameters.convertPDFToImage)) return marked;
    return engine({ operation: '/api/v1/misc/flatten', parameters: { flattenOnlyForms: false, renderDpi: 200 } }, [{ ...file, data: marked.data }]);
  }
  if (operation === '/api/v1/misc/add-stamp' && (parameters.stampType ?? 'text') === 'text') return helped('text', { ...parameters, text: parameters.stampText });
  if (operation === '/api/v1/misc/add-image' && typeof parameters.imageFile === 'string') return helped('image', { ...parameters, image: parameters.imageFile });
  if (operation === '/api/v1/misc/replace-invert-pdf') return helped('colors', { ...parameters, ...(parameters.replaceAndInvertOption === 'COLOR_SPACE_CONVERSION' ? { replaceAndInvertOption: 'GRAYSCALE' } : {}) });
  if (operation === '/api/v1/misc/update-metadata') return helped('details', { deleteAll: isTrue(parameters.deleteAll) }, (await engine(step, files)).data);
  if (operation === '/api/v1/security/sanitize-pdf') return helped('clean', parameters, (await engine(step, files)).data);
  if (operation === '/api/v1/misc/show-javascript') return json(await pageTool(context, 'scripts', file.data));
  if (FACTS.has(operation)) return json(await pageTool(context, 'facts', file.data));

  if (operation === '/api/v1/general/split-by-size-or-count' && Number(parameters.splitType ?? 0) === 0) {
    const parts = await pageTool(context, 'size', file.data, { splitValue: parameters.splitValue, name: stem(file) });
    return zip(pdf(parts).data);
  }
  if (operation === '/api/v1/general/split-pdf-by-chapters') {
    const result = await engine(step, files);
    // The engine starts at the first chapter; what stands before it (cover, contents) is a part of its own.
    const front = await pageTool(context, 'front', file.data, { level: Number(parameters.bookmarkLevel) || 0 });
    if (!front) return result;
    return zip(zipped([{ name: `00 - ${stem(file)}.pdf`, data: front }, ...(isZipBytes(result.data) ? unzipped(result.data) : [{ name: file.name, data: result.data }])]));
  }
  if (operation === '/api/v1/misc/compress-pdf') {
    let result = await engine(step, files);
    if (!isPdfBytes(result.data)) return result;
    if (result.data.length >= file.data.length) result = { ...result, data: file.data };
    else result = await helped('notes', {}, result.data, { original: file.data });
    if (isTrue(parameters.grayscale)) result = await helped('colors', { replaceAndInvertOption: 'GRAYSCALE' }, result.data);
    if (isTrue(parameters.linearize)) result = await helped('web', {}, result.data);
    return result;
  }
  if (operation === '/api/v1/convert/pdf/csv') {
    const result = await engine(step, files);
    // Pages with columns or drawings give tables without a word in them.
    const filled = (data: Buffer) => /[\p{L}\p{N}]/u.test(data.toString('utf8'));
    if (!isZipBytes(result.data)) { if (result.data.length && !isEmptyZipBytes(result.data) && !filled(result.data)) throw new Error('no-tables'); return result; }
    const kept = unzipped(result.data).filter(item => filled(item.data));
    if (!kept.length) throw new Error('no-tables');
    return kept.length === 1 ? { data: kept[0].data, contentType: 'text/csv', disposition: null } : zip(zipped(kept));
  }
  if (operation === '/api/v1/filter/filter-page-size') {
    // The engine wants the exact size to a hundredth of a point; most A4 books are written as 595 by 842.
    const usual = STANDARD_SIZES[String(parameters.standardPageSize).toUpperCase()];
    const facts = usual && await pageTool(context, 'facts', file.data);
    const first = facts ? (JSON.parse(facts.toString('utf8')) as { first?: [number, number] }).first : undefined;
    if (!usual || !first) return engine(step, files);
    const [short, long] = [...first].sort((a, b) => a - b), comparator = String(parameters.comparator);
    const same = Math.abs(short - usual[0]) < 3 && Math.abs(long - usual[1]) < 3, larger = short * long > usual[0] * usual[1];
    const passes = comparator === 'Equal' ? same : !same && larger === (comparator === 'Greater');
    return passes ? pdf(file.data) : { data: Buffer.alloc(0), contentType: 'application/pdf', disposition: null };
  }
  if (operation === '/api/v1/convert/pdf/markdown') {
    const result = await engine(step, files);
    const markdown = isZipBytes(result.data) ? '' : result.data.toString('utf8');
    if (!/[\u0620-\u064a]/u.test(markdown)) return result;
    // The converter tears Arabic words apart at their vowel marks; the plain text has them whole.
    const text = (await engine({ operation: '/api/v1/convert/pdf/text', parameters: { outputFormat: 'txt' } }, files)).data.toString('utf8');
    return wordsKept(text, markdown) < 0.9 ? { data: Buffer.from(textToMarkdown(text)), contentType: 'text/markdown', disposition: null } : result;
  }
  if (operation === '/api/v1/convert/pdf/html') {
    const result = await engine(step, files);
    const pages = isZipBytes(result.data) ? unzipped(result.data).filter(item => /\.html?$/iu.test(item.name)).map(item => item.data.toString('utf8')).join('\n') : result.data.toString('utf8');
    if (!drawnArabic(pages)) return result;
    // The converter copies Arabic letter by letter as it is drawn, which a browser shows backwards.
    const text = await engine({ operation: '/api/v1/convert/pdf/text', parameters: { outputFormat: 'txt' } }, files);
    const extracted = text.data.toString('utf8');
    return extracted.trim() ? { data: Buffer.from(textToHtml(extracted, context.language ?? 'ar')), contentType: 'text/html', disposition: null } : result;
  }
  return engine(step, files);
}

/** A workbook with one sheet for every table, for a book the engine's own workbook writer stops at. */
export function tablesToWorkbook(tables: EngineFile[]): Buffer {
  const xml = (value: string) => value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/gu, '').replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;');
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const kind = 'application/vnd.openxmlformats-officedocument.spreadsheetml', link = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', rels = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const sheets = tables.map(table => parseCsv(table.data.toString('utf8').replace(/^\ufeff/u, '')).map(row => `<row>${row.map(cell => /^-?(?:0|[1-9]\d{0,14})(?:\.\d+)?$/u.test(cell) ? `<c><v>${cell}</v></c>` : `<c t="inlineStr"><is><t xml:space="preserve">${xml(cell)}</t></is></c>`).join('')}</row>`).join(''));
  const files: Record<string, string> = {
    '[Content_Types].xml': `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="${kind}.sheet.main+xml"/>${sheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="${kind}.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels': `${head}<Relationships xmlns="${rels}"><Relationship Id="rId1" Type="${link}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${head}<workbook xmlns="${main}" xmlns:r="${link}"><sheets>${sheets.map((_, index) => `<sheet name="${index + 1}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${head}<Relationships xmlns="${rels}">${sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="${link}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join('')}</Relationships>`,
  };
  sheets.forEach((rows, index) => { files[`xl/worksheets/sheet${index + 1}.xml`] = `${head}<worksheet xmlns="${main}"><sheetData>${rows}</sheetData></worksheet>`; });
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([name, content]) => [name, strToU8(content)]))));
}

/** The share of the words of a text that another version of it still has whole. */
export function wordsKept(text: string, other: string): number {
  const words = (value: string) => value.normalize('NFKC').replace(/[\p{Mn}\u0640]/gu, '').match(/[\p{L}\p{N}]{2,}/gu) ?? [];
  const left = new Map<string, number>();
  for (const word of words(other)) left.set(word, (left.get(word) ?? 0) + 1);
  const wanted = words(text);
  const kept = wanted.filter(word => { const count = left.get(word) ?? 0; if (count) left.set(word, count - 1); return count > 0; }).length;
  return wanted.length ? kept / wanted.length : 1;
}

/** Arabic written with the drawn letter forms, which no word can be found or read in. */
export function drawnArabic(html: string): boolean {
  const text = html.replace(/<style[\s\S]*?<\/style>|<[^>]+>/gu, ' ').replace(/&#(x?)([0-9a-f]+);/giu, (_, hex: string, code: string) => String.fromCodePoint(Math.min(0x10ffff, Number.parseInt(code, hex ? 16 : 10) || 32)));
  const drawn = text.match(/[\ufb50-\ufdff\ufe70-\ufefc]/gu)?.length ?? 0;
  return drawn > 20 && drawn > (text.match(/[\u0620-\u064a]/gu)?.length ?? 0);
}

export const unzipped = (data: Buffer): EngineFile[] => Object.entries(unzipSync(new Uint8Array(data))).filter(([name]) => !name.endsWith('/')).map(([name, content]) => ({ name, data: Buffer.from(content) }));
export function zipped(files: EngineFile[]): Buffer {
  const entries: Record<string, [Uint8Array, { level: 0 | 6 }]> = {};
  for (const file of files) {
    const { name, ext } = path.parse(file.name.replace(/[\\/]/gu, ' '));
    let unique = `${name}${ext}`;
    for (let copy = 2; entries[unique]; copy++) unique = `${name} (${copy})${ext}`;
    entries[unique] = [file.data.length ? new Uint8Array(file.data) : strToU8(''), { level: /\.(?:pdf|png|jpe?g)$/iu.test(ext) ? 0 : 6 }];
  }
  return Buffer.from(zipSync(entries));
}

/** The title a book gives itself, without what a word processor adds to it. */
export async function bookTitle(context: PageToolContext, data: Buffer, firstWords = false): Promise<string> {
  if (!pageToolsAvailable(context.tools)) return '';
  const facts = await pageTool(context, 'facts', data).catch(() => null);
  if (!facts) return '';
  const { title = '', heading = '', opening = '' } = JSON.parse(facts.toString('utf8')) as { title?: string; heading?: string; opening?: string };
  return readable(title.replace(/^Microsoft (?:Word|PowerPoint|Excel) - /iu, '').replace(/\.(?:docx?|pdf|pptx?|xlsx?|indd|qxd|rtf)$/iu, '')) || readable(heading) || (firstWords ? readable(opening) : '');
}

/** Nothing when the words are only shapes: some books hold letters that no other program can read. */
export const readable = (value: string) => {
  const letters = value.match(/\p{L}|\p{N}/gu)?.length ?? 0;
  return letters > 2 && !/[\ue000-\uf8ff\ufffd]/u.test(value) && letters > value.replace(/\s/gu, '').length / 2 ? value.normalize('NFKC').trim() : '';
};

/** A name a person recognises: the book, then what was done to it. */
export function resultFilename(source: string | undefined, tool: string, format: string, disposition: string | null, renamed?: { title: string }): string {
  const clean = (value: string) => value.replace(/[\u0000-\u001f\\/:*?"<>|]/gu, ' ').replace(/\s+/gu, ' ').trim().replace(/[. ]+$/u, '');
  const named = renamed ? clean(renamed.title || readable(path.parse(stirlingFilename(disposition)).name)) : '';
  const book = clean(source ? path.parse(source).name : '').slice(0, 90).trim();
  return `${(named.slice(0, 150) || [book, renamed ? '' : clean(tool).slice(0, 60)].filter(Boolean).join(' - ') || 'document')}.${format}`;
}
