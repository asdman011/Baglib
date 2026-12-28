import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromEditorMarkdown, keptByEditor, toEditorMarkdown } from '../../src/shared/note-editor-markdown';
import { joinNote, MAX_NOTE_LENGTH, NoteKeeper, usefulDraft, type NoteDraft } from '../../src/renderer/libs/note-keeper';

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const value = (content: string, title = 't') => ({ title, content, tags: [], aliases: [], workId: '' });
function setup(save: (input: { content: string; expectedRevision?: number }) => Promise<{ id: string; revision: number }>) {
  const drafts = new Map<string, NoteDraft | null>();
  const states: string[] = [];
  const keeper = new NoteKeeper('n', 4, { save, writeDraft: async (key, draft) => { drafts.set(key, draft); }, onState: state => { states.push(state); } }, 60, 10);
  return { keeper, drafts, states };
}

test('KEY-505: what is typed is a draft at once and a saved note after a pause', async () => {
  const saved: { content: string; expectedRevision?: number }[] = [];
  const { keeper, drafts } = setup(async input => { saved.push(input); return { id: 'n', revision: 5 }; });
  keeper.change(value('a')); keeper.change(value('ab'));
  await wait(30);
  assert.equal(drafts.get('note.draft.v1:n')?.content, 'ab');
  assert.equal(saved.length, 0);
  await wait(80);
  assert.deepEqual(saved.map(item => [item.content, item.expectedRevision]), [['ab', 4]]);
  assert.equal(drafts.get('note.draft.v1:n'), null);
  assert.equal(keeper.revision, 5);
  keeper.change(value('abc'));
  await keeper.close();
  assert.deepEqual(saved.at(-1)?.expectedRevision, 5, 'leaving saves, on the new revision');
});

test('KEY-505: text written while a save runs is not taken for saved', async () => {
  let release!: () => void;
  const saved: string[] = [];
  const { keeper } = setup(async input => { saved.push(input.content); if (saved.length === 1) await new Promise<void>(resolve => { release = resolve; }); return { id: 'n', revision: 4 + saved.length }; });
  keeper.change(value('one'));
  const first = keeper.flush();
  keeper.change(value('one two'));
  release();
  assert.equal(await first, false);
  assert.equal(keeper.dirty, true);
  assert.equal(await keeper.flush(), true);
  assert.deepEqual(saved, ['one', 'one two']);
});

test('KEY-505: a failed or refused save keeps the text', async () => {
  let error: string | null = 'disk';
  const asked: (number | undefined)[] = [];
  const { keeper, drafts, states } = setup(async input => { asked.push(input.expectedRevision); if (error) throw new Error(error); return { id: 'n', revision: 9 }; });
  keeper.change(value('mine'));
  assert.equal(await keeper.flush(), false);
  assert.equal(keeper.state, 'failed');
  assert.equal(drafts.get('note.draft.v1:n')?.content, 'mine');
  error = 'Error invoking remote method: Error: history-conflict';
  assert.equal(await keeper.flush(), false);
  assert.equal(keeper.state, 'conflict');
  error = null;
  assert.equal(await keeper.flush(), false, 'not without being told');
  assert.equal(await keeper.flush(true), true);
  assert.deepEqual(asked, [4, 4, undefined]);
  assert.equal(states.at(-1), 'saved');
});

test('KEY-505: an emptied or overlong note does not replace the note', async () => {
  let saves = 0;
  const { keeper, drafts } = setup(async () => { saves++; return { id: 'n', revision: 5 }; });
  keeper.change(value('', ''));
  assert.equal(await keeper.flush(), true);
  keeper.change(value('x'.repeat(MAX_NOTE_LENGTH + 1)));
  assert.equal(await keeper.flush(), false);
  assert.equal(keeper.state, 'too-long');
  assert.equal(saves, 0);
  assert.equal(drafts.get('note.draft.v1:n')?.content.length, MAX_NOTE_LENGTH + 1);
  assert.equal(usefulDraft({ title: 't', content: 'a' }, { title: 't', content: 'a' }), null);
  assert.ok(usefulDraft({ title: 't', content: 'b' }, { title: 't', content: 'a' }));
});

test('KEY-505: what the block editor would drop is given to it as text, and comes back', () => {
  assert.equal(toEditorMarkdown('![a](x.png) [^1] <sup>2</sup> ![[voice:1|x]] 2 < 3 `<b>`'), '!\\[a](x.png) \\[^1] \\<sup>2\\</sup> ![[voice:1|x]] 2 < 3 `<b>`');
  assert.equal(toEditorMarkdown('```\n<b>![x](y)\n```\n<b>'), '```\n<b>![x](y)\n```\n\\<b>');
  const back = (text: string) => fromEditorMarkdown(text);
  assert.equal(back('\\[\\[quran:hafs:1:4|1:4]]\n\nنص'), '[[quran:hafs:1:4|1:4]]\n\nنص');
  assert.equal(back('#tag\\_two و a\\_b و \\_مائل\\_'), '#tag_two و a_b و \\_مائل\\_');
  assert.equal(back('> \\[!note]\n> نص'), '> [!note]\n> نص');
  assert.equal(back('<a id="baglib-heading-Ab-1"></a>\n\n# أول'), '# أول');
  assert.equal(back('* أ\n  * ب\n\n***'), '- أ\n  - ب\n\n---');
  assert.equal(back('نجمة \\* هنا و \\*ليست\\*'), 'نجمة * هنا و \\*ليست\\*');
  assert.equal(back('1\\. ليس قائمة\n\\# ليس عنوانًا\nو \\# هنا'), '1\\. ليس قائمة\n\\# ليس عنوانًا\nو # هنا');
  assert.equal(back('!\\[a]\\([https://x.org/a\\_b.png](https://x.org/a_b.png))'), '![a](https://x.org/a_b.png)');
  assert.equal(back('```\n\\[x]\n```'), '```\n\\[x]\n```');
});

test('KEY-505: a note that comes back with something missing is noticed', () => {
  assert.equal(keptByEditor('- a\n- b\n\n\n| x | y |\n| --- | --- |', '* a\n* b\n\n| x   | y |\n| --- | ----- |'), true);
  assert.equal(keptByEditor('نص ![a](b)', 'نص'), false);
  assert.equal(keptByEditor('نص[^1]\n\n[^1]: ح', 'نص'), false);
  assert.equal(keptByEditor('نص', '# Untitled\n\nنص'), false);
});

test('KEY-913: a note that is read only after it was written in keeps both sides', async () => {
  const input = (title: string, content: string, tags: string[] = [], workId = 'b') => ({ title, content, tags, aliases: [] as string[], workId });
  const base = input('First words', 'First words'), real = input('My title', 'First words', ['keep']);
  assert.deepEqual(joinNote(base, input('First words', 'First words', ['new']), real), { value: input('My title', 'First words', ['keep', 'new']), clash: false });
  assert.deepEqual(joinNote(base, input('First words more', 'First words more'), real), { value: input('My title', 'First words more', ['keep']), clash: false }, 'a title that is only the first words is not one the writer gave');
  assert.equal(joinNote(base, input('Named here', 'First words'), real).value.title, 'Named here');
  assert.equal(joinNote(base, input('First words more', 'First words more'), input('First words', 'First words')).value.title, 'First words more');
  assert.equal(joinNote(base, input('First words', 'First words', [], ''), real).value.workId, '', 'taken off its book by the writer');
  const clash = joinNote(base, input('Mine', 'Mine'), input('My title', 'Theirs', ['keep']));
  assert.deepEqual([clash.clash, clash.value.content, clash.value.title, clash.value.tags], [true, 'Mine', 'My title', ['keep']]);

  const saved: { content: string; expectedRevision?: number }[] = [];
  const { keeper, drafts } = setup(async item => { saved.push(item); if (item.expectedRevision !== undefined && item.expectedRevision !== 7) throw new Error('history-conflict'); return { id: 'n', revision: 8 }; });
  keeper.change(value('mine'));
  await keeper.flush();
  assert.equal(keeper.state, 'conflict');
  keeper.adopt(value('mine', 'My title'), 7, false);
  assert.equal(await keeper.flush(), true, 'joined, so it is saved on the revision that was read');
  assert.equal(saved.at(-1)?.expectedRevision, 7);
  keeper.adopt(value('mine again'), 9, true);
  assert.equal(await keeper.flush(), false, 'two texts: not without being told');
  assert.equal(drafts.get('note.draft.v1:n')?.content, 'mine again');
  await keeper.close();
});
