import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMMENTARY_KINDS, commentaryKindOf } from '../../src/shared/personal-commentary';
import { notesForTarget } from '../../src/shared/note-targets';
import { NOTE_PANEL_EVENT, openPassageComment, openPassageNote, type NotePanelRequest } from '../../src/renderer/components/actions/passage-actions';

const AT = 'sunnah:Bukhari:1:Bukhari:1:1';
const note = (id: string, content: string, sourceRef?: string) => ({ id, content, sourceRef });

test('SUN-02: notes, comments and reflections on a hadith all stand in its one list', () => {
  const all = [
    note('a', `[[${AT}|Sahih al-Bukhari 1]]\n\nA note`),
    note('b', 'A reflection', `commentary:${AT}:reflection`),
    note('c', 'A question on some words', `commentary:${AT}#w3-5:question`),
    note('d', 'On the next hadith', 'commentary:sunnah:Bukhari:1:Bukhari:1:2:reflection'),
  ];
  assert.deepEqual(notesForTarget(all, AT).map(item => item.id), ['a', 'b', 'c']);
});

test('SUN-02: the kind of a comment is read from where it is kept, and a note has none', () => {
  for (const kind of COMMENTARY_KINDS) assert.equal(commentaryKindOf(`commentary:${AT}:${kind}`), kind);
  assert.equal(commentaryKindOf(undefined), null);
  assert.equal(commentaryKindOf(AT), null);
});

test('SUN-02: the box is asked for the chosen kind, or for the chosen note', () => {
  const asked: NotePanelRequest[] = [];
  const before = globalThis.window;
  const target = new EventTarget();
  Object.defineProperty(globalThis, 'window', { value: target, configurable: true, writable: true });
  try {
    target.addEventListener(NOTE_PANEL_EVENT, event => { asked.push((event as CustomEvent<NotePanelRequest>).detail); });
    openPassageComment(AT, AT, 'Sahih al-Bukhari 1', false, '', 'question');
    openPassageNote(AT, 'Sahih al-Bukhari 1', 'b');
  } finally { Object.defineProperty(globalThis, 'window', { value: before, configurable: true, writable: true }); }
  assert.deepEqual(asked, [{ target: AT, label: 'Sahih al-Bukhari 1', comment: AT, kind: 'question' }, { target: AT, label: 'Sahih al-Bukhari 1', open: 'b' }]);
});
