import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeOnScreen } from '../../src/main/services/window-position';

// KEY-464: the companion overlay reopens where it was dragged, always fully on a visible screen.
const size = { width: 340, height: 220 };
const main = { x: 0, y: 0, width: 1920, height: 1040 };
const right = { x: 1920, y: 0, width: 1280, height: 984 };

test('no saved position means the default placement', () => {
  assert.equal(placeOnScreen(null, size, [main]), null);
  assert.equal(placeOnScreen({ x: Number.NaN, y: 0 }, size, [main]), null);
  assert.equal(placeOnScreen({ x: 10, y: 10 }, size, []), null);
});

test('a position inside a screen is kept as is', () => {
  assert.deepEqual(placeOnScreen({ x: 1500, y: 780 }, size, [main]), { x: 1500, y: 780 });
  assert.deepEqual(placeOnScreen({ x: 2500, y: 100 }, size, [main, right]), { x: 2500, y: 100 });
});

test('a window hanging off the edge is pulled fully inside', () => {
  assert.deepEqual(placeOnScreen({ x: 1800, y: 1000 }, size, [main]), { x: 1580, y: 820 });
  assert.deepEqual(placeOnScreen({ x: -200, y: -50 }, size, [main]), { x: 0, y: 0 });
});

test('a position on a screen that was unplugged moves to the nearest remaining screen', () => {
  assert.deepEqual(placeOnScreen({ x: 2500, y: 100 }, size, [main]), { x: 1580, y: 100 });
});
