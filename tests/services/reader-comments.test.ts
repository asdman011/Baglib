import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commentPlace, locationColor, noteAsComment, patchLocation } from '../../src/shared/reader-comments';
import { markKind, shapeLocation } from '../../src/shared/pdf-markup';
import { parseEpubLocation, serializeEpubLocation } from '../../src/shared/epub-marks';
import { collectAdditions, type MarkRow } from '../../src/shared/material-save';

const rects = [{ x: 10, y: 20, width: 30, height: 2 }];
const onWords = JSON.stringify({ page: 4, rects, text: 'معلومات', color: 'violet', comment: true });
const pin = shapeLocation({ page: 2, shape: 'pin', color: 'sky', box: { x: 5, y: 6, width: 0, height: 0 } });

test('KEY-514: a comment is on words or on a place; other items are not comments', () => {
  assert.deepEqual(commentPlace({ type: 'note', location: onWords }), { kind: 'text', color: 'violet', status: 'none', noteId: null, text: 'معلومات', rects });
  assert.equal(commentPlace({ knowledgeType: 'note', location: pin })?.kind, 'pin');
  assert.equal(commentPlace({ knowledgeType: 'note', location: pin })?.color, 'sky');
  const epub = serializeEpubLocation({ cfi: 'epubcfi(/6/4!/4/2/1:0)', page: 3, text: 'word', color: 'rose', comment: true, occurrence: 2 });
  assert.equal(commentPlace({ type: 'note', location: epub })?.color, 'rose');
  assert.equal(parseEpubLocation(epub)?.occurrence, 2);
  assert.equal(commentPlace({ type: 'highlight', location: onWords }), null);
  assert.equal(commentPlace({ type: 'note', location: '12' }), null);
  assert.equal(commentPlace({ type: 'note', location: shapeLocation({ page: 1, shape: 'rect', color: 'amber', box: { x: 1, y: 1, width: 5, height: 5 } }) }), null);
  assert.equal(commentPlace({ type: 'note', location: '{broken' }), null);
  assert.equal(markKind({ type: 'note', location: onWords }), 'pin');
  assert.equal(markKind({ type: 'note', location: '3' }), 'note');
});

test('KEY-514: what belongs to the place is changed without losing the rest', () => {
  const next = patchLocation(onWords, { color: 'sky', status: 'accepted', noteId: 'n1' });
  assert.deepEqual(commentPlace({ type: 'note', location: next }), { kind: 'text', color: 'sky', status: 'accepted', noteId: 'n1', text: 'معلومات', rects });
  assert.equal(commentPlace({ type: 'note', location: patchLocation(next, { status: undefined }) })?.status, 'none');
  const moved = patchLocation(pin, { color: 'rose', status: 'completed' });
  assert.equal(commentPlace({ type: 'note', location: moved })?.color, 'rose');
  assert.equal(commentPlace({ type: 'note', location: moved })?.status, 'completed');
  assert.equal(patchLocation('7', { comment: true }), '{"page":7,"comment":true}');
  assert.equal(patchLocation('epubcfi(/6/2!/4)', { color: 'amber' }), '{"cfi":"epubcfi(/6/2!/4)","color":"amber"}');
  assert.equal(locationColor('{"color":"red"}'), null);
});

test('KEY-514: a note is read as the words of its comment', () => {
  assert.equal(noteAsComment('# عنوان\n\n**نص** مع [رابط](https://x.y)\n- [ ] بند\n\n\n\n> نقل'), 'عنوان\n\nنص مع رابط\nبند\n\nنقل');
  assert.equal(noteAsComment('First comment\n\n[[book:b1@s#p=24|Book (24)]]\n'), 'First comment');
  assert.equal(noteAsComment('2 \\* 3 = 6'), '2 * 3 = 6');
});

test('KEY-514: a comment on words is written into the PDF as a marked text with the comment in it', () => {
  const row: MarkRow = { id: 'c', type: 'note', location: onWords, createdAt: '2026-01-01', updatedAt: null, color: null, quote: null, note: 'تعليق', question: null, label: null };
  const [item] = collectAdditions([row], [{ knowledgeId: 'c', parentId: null, content: 'رد', createdAt: null, updatedAt: null, resolvedAt: null }]).items;
  assert.equal(item.kind, 'highlight');
  assert.deepEqual([item.page, item.colorId, item.text, item.quote, item.rects?.length, item.replies.length], [4, 'violet', 'تعليق', 'معلومات', 1, 1]);
});
