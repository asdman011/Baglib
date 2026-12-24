import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { readable, resultFilename, runEngineStep, tablesToWorkbook, wordsKept, type EngineCall, type PageToolContext } from '../../src/main/services/pdf-editor/page-tools';
import { defaultToolValues, invalidToolOption, isMoreOption, pageSpec, STIRLING_TOOL_OPTIONS } from '../../src/renderer/components/pdf-workstation/stirling-tool-options';

// The page helper itself runs in the live check (scripts/pdf-output-live); these steps never reach it.
const context = { tools: { python: process.execPath, script: path.resolve('assets/pdf-editor/page_tools.py') }, signal: new AbortController().signal } as unknown as PageToolContext;
const file = { name: 'book.pdf', data: Buffer.from('%PDF-1.4') };
const answers = (byOperation: Record<string, string | Uint8Array>): EngineCall => async step => ({ data: Buffer.from(byOperation[step.operation] as string), contentType: '', disposition: null });
const step = (operation: string) => ({ operation, parameters: {} });

test('Arabic Markdown with torn words is replaced by the whole text; good Markdown is kept', async () => {
  const text = 'هذه الفتوى في حكم الجهاد أطلعني عليها الشيخ';
  const torn = await runEngineStep(context, step('/api/v1/convert/pdf/markdown'), [file], answers({ '/api/v1/convert/pdf/markdown': 'هذهيني الفت وى حك م الجهاد أط لعني', '/api/v1/convert/pdf/text': text }));
  assert.match(torn.data.toString('utf8'), /أطلعني عليها الشيخ/u);
  const whole = await runEngineStep(context, step('/api/v1/convert/pdf/markdown'), [file], answers({ '/api/v1/convert/pdf/markdown': `# ${text}`, '/api/v1/convert/pdf/text': text }));
  assert.equal(whole.data.toString('utf8'), `# ${text}`);
  const english = await runEngineStep(context, step('/api/v1/convert/pdf/markdown'), [file], answers({ '/api/v1/convert/pdf/markdown': '# Why lyrics last' }));
  assert.equal(english.data.toString('utf8'), '# Why lyrics last');
});

test('tables without a word in them are no tables', async () => {
  const empty = zipSync({ 'p1.csv': strToU8('""\r\n'), 'p2.csv': strToU8('"",""\r\n') });
  await assert.rejects(runEngineStep(context, step('/api/v1/convert/pdf/csv'), [file], answers({ '/api/v1/convert/pdf/csv': empty })), /no-tables/u);
  const one = zipSync({ 'p1.csv': strToU8('""\r\n'), 'p2.csv': strToU8('"Lyrics","240"\r\n') });
  const kept = await runEngineStep(context, step('/api/v1/convert/pdf/csv'), [file], answers({ '/api/v1/convert/pdf/csv': one }));
  assert.equal(kept.data.toString('utf8'), '"Lyrics","240"\r\n');
});

test('tables become a workbook with numbers as numbers and text as text', () => {
  const parts = unzipSync(new Uint8Array(tablesToWorkbook([{ name: 'a.csv', data: Buffer.from('"الكتاب","240","007"\r\n"A < B & C","1.5",""\r\n') }, { name: 'b.csv', data: Buffer.from('"x"\r\n') }])));
  const sheet = Buffer.from(parts['xl/worksheets/sheet1.xml']).toString('utf8');
  assert.match(sheet, /<t xml:space="preserve">الكتاب<\/t>/u);
  assert.match(sheet, /<c><v>240<\/v><\/c>/u);
  assert.match(sheet, />007<\/t>/u);
  assert.match(sheet, /A &lt; B &amp; C/u);
  assert.ok(parts['xl/worksheets/sheet2.xml']);
});

test('results carry a name a person can find', () => {
  assert.equal(resultFilename('D:/books/Why lyrics last.pdf', 'Make the file smaller', 'pdf', null), 'Why lyrics last - Make the file smaller.pdf');
  assert.equal(resultFilename('D:/books/scan0012.pdf', 'Name by title', 'pdf', null, { title: 'Why: Lyrics? Last' }), 'Why Lyrics Last.pdf');
  assert.equal(readable('\ue001\ue002\ue003\ue004'), '');
  assert.equal(readable('تهافت الفلاسفة'), 'تهافت الفلاسفة');
  assert.equal(wordsKept('one two three four', 'four three two'), 0.75);
});

test('pages are read in both languages and in Arabic digits', () => {
  assert.equal(pageSpec('الكل'), 'all');
  assert.equal(pageSpec('١-٣، ٧'), '1-3,7');
  assert.equal(pageSpec('فردي'), '2n+1');
  assert.equal(defaultToolValues('crop', 'ar').pageNumbers, 'الكل');
  assert.equal(defaultToolValues('crop', 'en').pageNumbers, 'all');
  assert.equal(invalidToolOption('extract-pages', { pageNumbers: 'first five' }), 'stirlingOptPagesInvalid');
  assert.equal(invalidToolOption('extract-pages', { pageNumbers: '١-٣' }), undefined);
});

test('a new page order starts empty instead of with the number of copies', () => {
  assert.equal(defaultToolValues('reorder').pageNumbers, undefined);
});

test('an Arabic password no program could open the file with is refused before the file is made', () => {
  const open = (password: string) => invalidToolOption('add-password', { ...defaultToolValues('add-password'), password });
  assert.equal(open('كلمة-السر'), undefined);
  assert.equal(open('test-1234'), undefined);
  assert.equal(open('كلمة1'), 'stirlingOptPasswordScript');
  assert.equal(open('abcكلمة'), 'stirlingOptPasswordScript');
});

test('no required option hides behind "More options"', () => {
  for (const [tool, options] of Object.entries(STIRLING_TOOL_OPTIONS)) for (const option of options) assert.ok(!(option.required && isMoreOption(tool, option)), `${tool}: ${option.name}`);
});
