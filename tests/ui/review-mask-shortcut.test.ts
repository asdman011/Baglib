import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// KEY-391: in review, M shows or hides the masks of an image card, as in Anki. The card's frame only hears keys
// pressed inside it, so the review screen passes M on to it (this was lost once in the Anki-style redesign).
test('KEY-391: the review screen passes M on to the image occlusion frame', () => {
  const screen = fs.readFileSync(path.resolve('src/renderer/components/knowledge/SrsReviewScreen.tsx'), 'utf8');
  assert.match(screen, /matchesKeyCode\(e, 'm'\)[\s\S]{0,400}postMessage\(\{ type: 'baglib-io-toggle' \}/u);
  const frame = fs.readFileSync(path.resolve('src/shared/revision/image-occlusion-frame.ts'), 'utf8');
  assert.match(frame, /e\.data\.type !== 'baglib-io-toggle'/u, 'the frame still listens for the message');
});
