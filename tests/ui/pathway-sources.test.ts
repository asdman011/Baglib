import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sourcesLayout, sourceViews, stageSources } from '../../src/renderer/components/dashboard/pathways/pathway-sources';
import { pickStep } from '../../src/renderer/hooks/useStepProgress';
import { placeReference, type StepPart, type StepState } from '../../src/shared/step-parts';

const item = (over: object) => ({ id: 'i', pathwayId: 'p', section: '', kind: 'resource', reference: null, title: '', url: null, pinned: false, sortOrder: 0, createdAt: '', done: false, ...over });
const part = (over: Partial<StepPart> = {}): StepPart => ({ id: 'a', reference: 'book:w', title: 'W', unit: 'pages', start: 24, end: 31, reached: null, done: false, ...over });

test('the column stands beside the plan where there is room, and folds to the edge where there is not', () => {
  const wide = sourcesLayout(1500, false), small = sourcesLayout(1000, false), folded = sourcesLayout(1500, true);
  assert.equal(wide.place, 'column'); assert.equal(small.place, 'folded'); assert.equal(folded.place, 'folded');
  assert.ok(folded.margin >= 190, 'folded, each stage has its sources in the margin');
});

test('a source without a known author shows none', () => {
  const books = [{ id: 'w', title: 'الورقات', author: 'Unknown Author', format: 'digital', digitalFormat: 'pdf' }, { id: 'v', title: 'الرسالة', author: 'الشافعي', format: 'physical' }];
  const views = sourceViews([item({ id: '1', reference: 'book:w' }), item({ id: '2', reference: 'book:v', section: 'S' })] as never, books as never, [] as never);
  assert.deepEqual(views.map(view => view.by), ['', 'الشافعي']);
  assert.deepEqual(stageSources('S', [item({ id: '2', reference: 'book:v', section: 'S' })] as never, views, null, null).map(row => row.view.title), ['الرسالة']);
});

test('a part opens where one goes on with it', () => {
  assert.equal(placeReference(part()), 'book:w#p=24'); assert.equal(placeReference(part({ reached: 28 })), 'book:w#p=28');
  assert.equal(placeReference(part({ reached: 31 })), 'book:w#p=24', 'read already: from its start');
  assert.equal(placeReference(part({ reference: 'book:0a', unit: 'seconds', start: 760, end: 1500, reached: 900 })), 'media:0a:900');
  assert.equal(placeReference(part({ reference: 'deck:d', unit: 'cards' })), null);
});

test('in two steps, the circle belongs to the one it was opened from, and to the part that is open', () => {
  const state = (step: string, id: string, parts: StepPart[]): StepState => ({ pathwayId: 'p', pathwayName: 'P', step: { id: step, pathwayId: 'p', title: step, done: false, parts }, partId: id, next: null, underWay: [] });
  const two = [part({ id: 'a' }), part({ id: 'b', start: 50, end: 60 })], states = [state('one', 'a', two), state('one', 'b', two), state('two', 'c', [part({ id: 'c', start: 1, end: 9 })])];
  assert.equal(pickStep(states, 'two', 26)?.partId, 'c'); assert.equal(pickStep(states, undefined, 26)?.partId, 'a');
  assert.equal(pickStep(states, 'one', 55)?.partId, 'b'); assert.equal(pickStep(states, 'gone', null)?.partId, 'a'); assert.equal(pickStep([], 'one', 1), null);
});
