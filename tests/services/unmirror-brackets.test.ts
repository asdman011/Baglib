import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unmirrorBrackets } from '../../src/shared/utils/rtl-line-order';

const mirrored = ['قال ابن عابدين]١١[) :وفرض عين إن هجم العدو', ')قانون الدفع(، أو بعبارة أخرى', 'وعن عائشة]٣[ أنها قالت', 'صحيح الجامع الصغير)٣٧٣٩.(', 'باب في الصلاة]٧[ والزكاة', '٦-)صحيح الجامع('].join('\n');

test('KEY-501: brackets named by their drawn shape are put right', () => {
  const [page] = unmirrorBrackets([mirrored]);
  assert.match(page, /ابن عابدين\[١١\]\( :وفرض/u);
  assert.match(page, /^\(قانون الدفع\)،/mu);
  assert.equal(unmirrorBrackets([page])[0], page, 'and stay right');
});

test('KEY-501: proper, mixed or rare brackets and Latin lines are left alone', () => {
  for (const text of ['(قانون الدفع)، أو\nقال [١١] ثم\nنص [٢] هنا\nنص (٣) هنا\nنص (٤) هنا\nنص (٥) هنا', ')سطر واحد(', mirrored + '\n' + mirrored.replace(/[()[\]]/gu, sign => '()[]'['()[]'.indexOf(sign) ^ 1])]) assert.equal(unmirrorBrackets([text])[0], text);
  assert.ok(unmirrorBrackets([mirrored + '\nsee )x( in English text here'])[0].endsWith(')x( in English text here'));
});
