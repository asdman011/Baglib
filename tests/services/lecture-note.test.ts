import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lectureNoteParts } from '../../src/shared/lecture-note';

const ID = '0b7f4f9e-0b7f-4f9e-8b7f-0b7f4f9e0b7f';

test('KEY-502: only a note that is one moment and its words is edited in place, and all its words are', () => {
  const moment = `[[media:${ID}:42|الدرس · 0:42]]\n\n`;
  assert.deepEqual(lectureNoteParts(`${moment}سطر أول\n\n- بند\n\n[[quran:hafs:1:4|1:4]]`, ID), { moment, words: 'سطر أول\n\n- بند\n\n[[quran:hafs:1:4|1:4]]' });
  assert.deepEqual(lectureNoteParts(`[[explains::media:${ID}:1|x]] نص`, ID), { moment: `[[explains::media:${ID}:1|x]] `, words: 'نص' });
  // Another moment, a screenshot, or words before the moment: not here.
  assert.equal(lectureNoteParts(`${moment}أول\n\n[[media:${ID}:99|1:39]]\n\nثان`, ID), null);
  assert.equal(lectureNoteParts(`${moment}![[media:${ID}:42:0b7f4f9e-0b7f-4f9e-8b7f-0b7f4f9e0b7f|صورة]]`, ID), null);
  assert.equal(lectureNoteParts(`مقدمة ${moment}`, ID), null);
  assert.equal(lectureNoteParts('نص', ID), null);
});
