import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { notePictures, pictureText, picturesAsWords, readPicture, replaceLocalPictures } from '../../src/shared/note-pictures';
import { fromEditorMarkdown, keptByEditor, toEditorMarkdown } from '../../src/shared/note-editor-markdown';
import { picturesIn, picturesOut } from '../../research-editor/app/src/note-pictures';
import { studyNoteExcerpt, studyNoteHeading } from '../../src/shared/study-notes';
import { exportNotesAsMarkdown } from '../../src/shared/markdown-export';
import { exportNotesAsLatex, importNotesFromMarkdown } from '../../src/shared/note-open-formats';
import { importDocxXml } from '../../src/shared/note-import';
import { LocalPictures, keepPictures, pictureIdOf, pictureSize, picturesOfNotes } from '../../src/main/services/note-pictures';
import { researchEditorAssets } from '../../src/main/services/research-editor-assets';
import { notesToDocx } from '../../src/main/services/notes-docx';

const ID = 'Ab_-9xyzAb_-9xyzAb_-9xyzAb_-9xyzAb_-9xyz012=';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const note = (content: string) => ({ id: 'n1', title: 'صورة', content, aliases: [], tags: [], createdAt: '2026-11-30T00:00:00.000Z', updatedAt: '2026-11-30T00:00:00.000Z' });
const labels = { title: 'Notes', exported: 'Exported', book: 'Book', tags: 'Tags', aliases: 'Aliases', updated: 'Updated', contents: 'Contents', relations: {} };

test('KEY-506: a picture is one Markdown image that names it, with its caption and size', () => {
  const raw = pictureText({ id: ID, caption: 'خريطة [مكة] | ١', width: 640.4, height: 480 });
  assert.equal(raw, `![خريطة \\[مكة\\] \\| ١|640x480](baglib-image:${ID})`);
  assert.deepEqual(notePictures(`نص\n${raw}`), [{ id: ID, caption: 'خريطة [مكة] | ١', width: 640, height: 480 }]);
  assert.deepEqual(readPicture('', ID), { id: ID, caption: '' });
  assert.deepEqual(notePictures('![a](https://x.org/a.png) ![b](baglib-image:../x)'), []);
  assert.equal(picturesAsWords(`قبل ${raw} ![](baglib-image:${ID})`), 'قبل خريطة [مكة] | ١ 🖼');
  assert.equal(studyNoteHeading(`![](baglib-image:${ID})\n\nالعنوان`), 'العنوان');
  assert.ok(!studyNoteExcerpt(`![](baglib-image:${ID})\nنص`).includes('baglib-image'));
});

test('KEY-506: the text the editor is given and gives back leaves pictures alone', () => {
  const raw = `![خريطة \\[أ\\]|20x10](baglib-image:${ID})`;
  assert.equal(toEditorMarkdown(`نص\n${raw}\n![x](y.png)`), `نص\n\n${raw}\n\n!\\[x](y.png)`);
  assert.equal(toEditorMarkdown('```\n' + raw + '\n```'), '```\n' + raw + '\n```');
  assert.equal(fromEditorMarkdown(`\\[أ]\n\n${raw}`), `[أ]\n\n${raw}`);
  assert.ok(keptByEditor(`نص\n${raw}`, `نص\n\n${raw}`));
  assert.ok(!keptByEditor(`نص\n${raw}`, 'نص'));
});

test('KEY-833: a recording on a line of its own is a block of its own, also with words right beside it', () => {
  const voice = '![[voice:8b3915d8-ec51-4bfe-be71-920f6b1a342a|تسجيل صوتي]]';
  assert.equal(toEditorMarkdown(`نص\n${voice}\nabc`), `نص\n\n${voice}\n\nabc`);
  // KEY-836: and inside a sentence, where the editor cannot show a player, it gets a line of its own.
  assert.equal(toEditorMarkdown(`نص ${voice} abc`), `نص\n\n${voice}\n\nabc`);
  assert.equal(toEditorMarkdown('```\n' + voice + '\n```'), '```\n' + voice + '\n```');
  assert.ok(keptByEditor(`${voice}\nabc`, `${voice}\n\nabc`));
  const { markdown } = picturesIn(toEditorMarkdown(`${voice}\nabc`));
  assert.match(markdown.trim(), /^[a-z0-9]+\n\nabc$/u);
});

test('KEY-506: a picture alone in its paragraph becomes a picture block and comes back; elsewhere it stays as written', () => {
  const raw = `![تعليق|20x10](baglib-image:${ID})`;
  const { markdown, place } = picturesIn(`نص\n\n${raw}\n\n- بند ${raw}`);
  assert.ok(!markdown.includes('baglib-image'));
  const [, alone, item] = markdown.split('\n\n');
  const paragraph = (text: string, flavour = 'affine:paragraph') => ({ type: 'block', id: text.slice(0, 4), flavour, props: { type: flavour === 'affine:list' ? 'bulleted' : 'text', text: { delta: [{ insert: text }] } }, children: [] as unknown[] });
  const root = { type: 'block', id: 'r', flavour: 'affine:page', props: {}, children: [{ type: 'block', id: 'n', flavour: 'affine:note', props: {}, children: [paragraph(alone), paragraph(item.slice(2), 'affine:list')] }] };
  place(root);
  const blocks = root.children[0].children as ReturnType<typeof paragraph>[];
  assert.equal(blocks[0].flavour, 'affine:image');
  assert.deepEqual([(blocks[0].props as unknown as { sourceId: string }).sourceId, (blocks[0].props as unknown as { width: number }).width], [ID, 20]);
  assert.equal(blocks[1].props.text.delta[0].insert, `بند ${raw}`);
  const put = picturesOut(root);
  const texts = (root.children[0].children as ReturnType<typeof paragraph>[]).map(block => block.props.text.delta[0].insert);
  assert.ok(!texts.join('').includes('baglib-image'));
  assert.equal(put(texts.join('\n\n')), `${raw}\n\nبند ${raw}`);
  // A picture turned into a card is not lost.
  const card = { type: 'block', id: 'r', flavour: 'affine:note', props: {}, children: [{ type: 'block', id: 'c', flavour: 'affine:attachment', props: { sourceId: ID, type: 'image/png', caption: 'c' }, children: [] }] };
  const back = picturesOut(card);
  assert.equal(back((card.children[0] as unknown as ReturnType<typeof paragraph>).props.text.delta[0].insert), `![c](baglib-image:${ID})`);
  // KEY-837: another file is named in the text of a note; the file itself is in the whole note beside it.
  const file = { type: 'block', id: 'r', flavour: 'affine:note', props: {}, children: [{ type: 'block', id: 'f', flavour: 'affine:attachment', props: { sourceId: ID, type: 'application/pdf', name: 'بحث  الشعر.pdf' }, children: [] }] };
  const named = picturesOut(file, { voice: true });
  assert.equal(named((file.children[0] as unknown as ReturnType<typeof paragraph>).props.text.delta[0].insert), '\u{1F4CE} بحث الشعر.pdf');
});

test('KEY-506: pictures leave with the notes and come back', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-key506-'));
  try {
    const assets = researchEditorAssets(path.join(directory, 'a', 'baglib.db'));
    const id = pictureIdOf(PNG);
    await assets.set(id, { bytes: new Uint8Array(PNG), type: 'image/png' });
    const content = `نص\n\n![تعليق|30x20](baglib-image:${id})\n\n![](baglib-image:${ID})`;
    const pictures = await picturesOfNotes([{ content }], assets);
    assert.deepEqual([...pictures.keys()], [id], 'one that is not here is left out');
    const [file] = exportNotesAsMarkdown([note(content)], new Map(), key => pictures.has(key) ? `images/${pictures.get(key)!.name}` : undefined);
    assert.ok(file.text.includes(`![تعليق|30x20](images/${pictures.get(id)!.name})`));
    const out = path.join(directory, 'out');
    fs.mkdirSync(path.join(out, 'images'), { recursive: true });
    fs.writeFileSync(path.join(out, 'images', pictures.get(id)!.name), PNG);
    // Unchanged, and edited elsewhere.
    for (const text of [file.text, `${file.text}\nمزيد\n`]) {
      const local = new LocalPictures(out, false);
      await local.rename(text, out);
      const [back] = importNotesFromMarkdown([{ name: file.name, text }]);
      const kept = await local.rename(back.content, out);
      assert.ok(kept.startsWith(content.slice(0, content.lastIndexOf('!'))), kept);
      const other = researchEditorAssets(path.join(directory, 'b' + text.length, 'baglib.db'));
      await keepPictures(local.files(), other);
      assert.deepEqual(Buffer.from((await other.get(id))!.bytes), PNG);
    }
    const tex = exportNotesAsLatex([note(content)], key => pictures.has(key) ? `images/${pictures.get(key)!.name}` : undefined);
    assert.ok(tex.includes('\\usepackage[export]{adjustbox}') && tex.includes('\\includegraphics[max width=\\linewidth]{images/'));
    assert.ok(!exportNotesAsLatex([note('نص')]).includes('adjustbox'));
    const word = unzipSync(await notesToDocx([note(content)], new Map(), labels, true, new Date(), undefined, pictures));
    assert.ok(Object.keys(word).some(name => /^word\/media\/.+\.png$/u.test(name)));
    assert.ok(!strFromU8(word['word/document.xml']).includes('baglib-image'));
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});

test('KEY-506: pictures of an Obsidian vault come with its notes, and nothing outside it', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-key506-'));
  try {
    const vault = path.join(directory, 'vault');
    fs.mkdirSync(path.join(vault, 'attachments'), { recursive: true });
    fs.mkdirSync(path.join(vault, 'notes'));
    fs.writeFileSync(path.join(vault, 'attachments', 'خريطة 1.png'), PNG);
    fs.writeFileSync(path.join(directory, 'secret.png'), PNG);
    const id = pictureIdOf(PNG);
    const local = new LocalPictures(vault, true);
    const inside = path.join(vault, 'notes');
    assert.equal(await local.rename('![[خريطة 1.png]]', inside), `![|1x1](baglib-image:${id})`);
    assert.equal(await local.rename('![[خريطة 1.png|300]]', inside), `![|300x300](baglib-image:${id})`);
    assert.equal(await local.rename('![نص](../attachments/%D8%AE%D8%B1%D9%8A%D8%B7%D8%A9%201.png)', inside), `![نص|1x1](baglib-image:${id})`);
    for (const left of ['![x](../../secret.png)', '![[none.png]]', '![[ملاحظة]]', '![x](https://x.org/a.png)', `![](baglib-image:${id})`]) assert.equal(await new LocalPictures(vault, false).rename(left, inside), left);
    assert.equal(local.files().length, 1);
    assert.equal(replaceLocalPictures('![a](<b c.png> "t")', file => `${file.target}|${file.caption}`), 'b c.png|a');
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});

test('KEY-506: pictures of a Word document stay where they were', () => {
  const xml = '<w:p><w:r><w:t>قبل</w:t></w:r></w:p><w:p><w:r><w:drawing><a:blip r:embed="rId4"/></w:drawing></w:r></w:p><w:p><w:r><w:t>بعد</w:t></w:r></w:p>';
  const [imported] = importDocxXml(xml, 'ملف', () => 'x', relation => relation === 'rId4' ? 'P' : null);
  assert.equal(imported.content, 'قبل\n\nP\n\nبعد');
  assert.deepEqual(pictureSize(PNG), { width: 1, height: 1 });
  assert.deepEqual(pictureSize(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 1, 0xff, 0xc0, 0, 17, 8, 0, 7, 0, 9, 3, 0, 0])), { width: 9, height: 7 });
});
