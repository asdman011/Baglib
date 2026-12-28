import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { autoRedact, canStirlingHandle, findRedactionText, replaceWords, wordsStillRead } from '../../src/main/services/pdf-editor/stirling';
import { pageTool } from '../../src/main/services/pdf-editor/page-tools';
import type { PdfEngineTools } from '../../src/main/services/pdf-editor/python';

/** Works on two small Arabic files that Chromium prints at the start: see tests/fixtures/print-arabic-pdf.cjs. */
const root = path.resolve(__dirname, '../..');
const tools = { python: path.join(root, '.baglib-data/pdf-engine/venv/Scripts/python.exe'), script: path.join(root, 'assets/pdf-editor/baglib_pdf.py') } as PdfEngineTools;
const missing = fs.existsSync(tools.python!) ? false : 'the PDF engine is not installed here';
const signal = new AbortController().signal;
const whole = { wholeWord: true, caseSensitive: false };

describe('words of Arabic PDFs printed by Chromium (KEY-895)', { skip: missing }, () => {
  let work = '', sound = '', slipped = '';
  before(async () => {
    work = await mkdtemp(path.join(os.tmpdir(), 'baglib-arabic-words-'));
    // The tests run in Electron as Node; the printing needs Electron as a browser.
    const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
    execFileSync(createRequire(__filename)('electron') as unknown as string, [path.join(root, 'tests/fixtures/print-arabic-pdf.cjs'), work], { env, timeout: 60_000, windowsHide: true, stdio: 'ignore' });
    [sound, slipped] = ['sound.pdf', 'slipped.pdf'].map(name => path.join(work, name));
  });
  after(async () => { await rm(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
  const find = (file: string, word: string) => findRedactionText(tools, file, undefined, work, { words: [word], wholeWordSearch: true }, signal);

  it('finds every place of a word and of two words, also under vowel marks and in joined letters', async () => {
    for (const [word, times] of [['الصفحة', 3], ['رب العالمين', 3], ['القياس', 1], ['الأصل', 1], ['Statistical Methods', 1]] as const) {
      const found = await find(sound, word);
      assert.ok(new Set(found.marks.map(mark => mark.match)).size >= times, `${word}: ${found.marks.length}`);
      assert.deepEqual(found.unsure, []);
    }
  });

  it('says so when the text of a page stands beside its signs', async () => {
    assert.deepEqual((await find(slipped, 'القياس')).unsure, [1]);
    // KEY-922: when nothing is matched on an unsure page, standalone removal refuses and names the page rather than claiming the word is absent.
    const data = await readFile(slipped), refused = async () => { throw new Error('engine-missing'); };
    await assert.rejects(
      autoRedact({ tools, signal }, { operation: '/api/v1/security/auto-redact', parameters: { listOfText: 'كلمةغيرموجودة', wholeWordSearch: 'true' } }, { name: 'slipped.pdf', data }, { alone: true, pictures: 'none' }, refused),
      (error: Error & { pages?: number[] }) => error.message === 'redaction-unverified' && JSON.stringify(error.pages) === '[1]',
    );
  });

  it('takes the words out of the file, for a second reader too', async () => {
    const data = await readFile(sound), refused = async () => { throw new Error('engine-missing'); };
    for (const word of ['كتاب', 'الصفحة', 'بسم الله', 'الله الرحمن']) {
      if (!word.includes(' ')) assert.deepEqual(await wordsStillRead(data, [word], whole, signal), [1]);
      else assert.ok((await find(sound, word)).marks.length > 0, `expected "${word}" before removal`);
      const result = await autoRedact({ tools, signal }, { operation: '/api/v1/security/auto-redact', parameters: { listOfText: word, wholeWordSearch: 'true' } }, { name: 'a.pdf', data }, { alone: true, pictures: 'none' }, refused);
      assert.deepEqual(await wordsStillRead(result.data, [word], whole, signal), []);
      const file = path.join(work, 'out.pdf');
      await writeFile(file, result.data);
      assert.deepEqual((await find(file, word)).marks, []);
      assert.deepEqual(await wordsStillRead(result.data, ['هذا'], whole, signal), [1], 'the other words stay');
    }
  });

  it('tells how many places it changed, and which pages it could not finish', async () => {
    const changed = await replaceWords(tools, sound, undefined, work, [{ find: 'كتاب', replace: 'سفر' }], true, signal);
    assert.equal(changed.replaced, 2);
    assert.deepEqual(changed.left, []);
    assert.deepEqual(await wordsStillRead(changed.data, ['كتاب'], whole, signal), []);
    assert.deepEqual(await wordsStillRead(changed.data, ['سفر'], whole, signal), [1]);
  });

  it('writes new words on a page in both scripts, and keeps what was written before (KEY-892)', async () => {
    const edit = (text: string, rect?: number[]) => ({ kind: 'text', text, page: 1, fontSize: 14, color: '#1a4d8f', ...(rect ? { rect } : {}) });
    assert.equal(canStirlingHandle('edit-content', { edits: [edit('مرحبا')] }), true);
    assert.equal(canStirlingHandle('edit-content', { edits: [edit('مرحبا'), { kind: 'ink-signature' }] }), false);
    const first = await pageTool({ tools, signal }, 'write', await readFile(sound), { edits: [edit('ملاحظة عربية على الورقة', [60, 500, 400, 560])] });
    const second = await pageTool({ tools, signal }, 'write', first!, { edits: [edit('An English remark', [60, 600, 400, 660])] });
    for (const words of ['ملاحظة عربية', 'English remark', 'كتاب']) assert.deepEqual(await wordsStillRead(second!, [words], whole, signal), [1], words);
    const seen = await pageTool({ tools, signal }, 'picture', second!, { page: 1, dpi: 96 });
    assert.equal(seen!.subarray(1, 4).toString(), 'PNG');
    await assert.rejects(pageTool({ tools, signal }, 'write', first!, { edits: [edit('كلام طويل لا يسعه هذا الإطار الصغير', [60, 500, 90, 510])] }), /text-does-not-fit/);
    await assert.rejects(pageTool({ tools, signal }, 'write', first!, { edits: [edit('漢字')] }), /letters-missing/);
  });
});
