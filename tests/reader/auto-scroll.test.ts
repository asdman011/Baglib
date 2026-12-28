// KEY-886: hands-free reading keeps the place: slow scrolling, and a page that fits the window is held for its time.
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { autoScroller, type AutoScrollMove, type AutoScrollPlace } from '../../src/renderer/libs/reader/auto-scroll';

const FRAME = 1 / 60;
/** Runs frames until something other than scrolling or holding is decided; says how long it took and how far it went. */
function run(place: Partial<AutoScrollPlace>, seconds: number): { move: AutoScrollMove; after: number; scrolled: number } {
  const next = autoScroller();
  let room = place.room ?? 0, scrolled = 0;
  for (let after = FRAME; after <= seconds; after += FRAME) {
    const move = next({ seconds: FRAME, speed: 1, continuous: false, last: false, ...place, room });
    if (typeof move === 'object') { room -= move.scroll; scrolled += move.scroll; } else if (move !== 'hold') return { move, after, scrolled };
  }
  return { move: 'hold', after: seconds, scrolled };
}

it('a page that fits the window is held for its time before it turns, not for one frame', () => {
  assert.deepEqual([run({}, 1).move, run({}, 19).move], ['hold', 'hold']);
  const turned = run({}, 30);
  assert.equal(turned.move, 'turn');
  assert.ok(Math.abs(turned.after - 20) < 0.2, `after ${turned.after} s`);
  assert.ok(Math.abs(run({ speed: 2 }, 30).after - 10) < 0.2, 'half the time at double speed');
});

it('a longer page scrolls slowly to its end and is then held', () => {
  const page = run({ room: 450 }, 60);
  assert.ok(page.scrolled >= 446 && page.scrolled <= 450, `${page.scrolled} pixels`);
  assert.equal(page.move, 'turn');
  assert.ok(Math.abs(page.after - 30) < 0.5, '10 seconds of scrolling and 20 of holding');
  const slow = run({ room: 5000 }, 10).scrolled;
  assert.ok(slow >= 448 && slow <= 451, `45 pixels a second, not ${slow} in ten`);
});

it('the last page, and the end of a book shown as one long view, stop it', () => {
  assert.equal(run({ last: true }, 30).move, 'end');
  const end = run({ continuous: true }, 30);
  assert.deepEqual([end.move, end.after < 3], ['end', true]);
  assert.equal(run({ continuous: true }, 1).move, 'hold', 'a view that was only just opened has no height yet');
});

it('time in which the window was hidden is not read all at once', () => {
  const next = autoScroller();
  assert.deepEqual(next({ seconds: 600, speed: 1, room: 9000, continuous: true, last: false }), { scroll: 11 });
  assert.equal(next({ seconds: 600, speed: 1, room: 0, continuous: false, last: false }), 'hold');
});
