// KEY-871: the assistant's round button stands above a bar or a card in its corner, and back in its place without one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ASSISTANT_BOTTOM, assistantButtonBottom, keepAssistantAbove } from '../../src/renderer/utils/assistant-button-place';

const REST = 48, SIZE = 48, SIDE = 20;
const wide = { width: 1440, height: 900 }, narrow = { width: 700, height: 560 };
type Box = Parameters<typeof assistantButtonBottom>[0][number];
/** A bar in the middle of the window's bottom, as wide as given (the bulk bar: bottom-6, 56 px high). */
const bar = (view: typeof wide, width: number): Box => ({ left: (view.width - width) / 2, top: view.height - 24 - 56, width, height: 56 });
const card = (view: typeof wide, rtl: boolean): Box => ({ left: rtl ? 16 : view.width - 16 - 352, top: view.height - 56 - 160, width: 352, height: 160 });
const covers = (box: Box, bottom: number, view: typeof wide, rtl: boolean) => {
  const left = rtl ? SIDE : view.width - SIDE - SIZE, top = view.height - bottom - SIZE;
  return left < box.left + box.width && box.left < left + SIZE && top < box.top + box.height && box.top < top + SIZE;
};

test('with nothing open the button is in its corner', () => {
  assert.equal(assistantButtonBottom([], wide, false), REST);
});

test('a bar that ends before the corner leaves the button where it is', () => {
  for (const rtl of [false, true]) assert.equal(assistantButtonBottom([bar(wide, 900)], wide, rtl), REST);
});

test('the button covers no part of a bar or a card that reaches its corner, in both directions', () => {
  for (const rtl of [false, true]) for (const [view, box] of [[wide, bar(wide, 1400)], [narrow, bar(narrow, 668)], [wide, card(wide, rtl)], [narrow, card(narrow, rtl)]] as const) {
    assert.equal(covers(box, REST, view, rtl), true, 'the case is a real overlap');
    const bottom = assistantButtonBottom([box], view, rtl);
    assert.equal(covers(box, bottom, view, rtl), false);
    assert.ok(bottom + SIZE <= view.height, 'the button stays in the window');
  }
});

test('with two boxes on each other the button stands above both', () => {
  const low = bar(wide, 1400), high: Box = { left: 1000, top: low.top - 90, width: 424, height: 80 };
  for (const boxes of [[low, high], [high, low]]) {
    const bottom = assistantButtonBottom(boxes, wide, false);
    for (const box of boxes) assert.equal(covers(box, bottom, wide, false), false);
  }
});

test('a hidden bar, or one as tall as the window, does not move the button', () => {
  assert.equal(assistantButtonBottom([{ left: 0, top: 0, width: 0, height: 0 }], wide, false), REST);
  assert.equal(assistantButtonBottom([{ left: 0, top: 0, width: 1440, height: 890 }], wide, false), REST);
});

test('an open bar lifts the button through one CSS variable, and closing it puts the button back', () => {
  const names = ['window', 'document', 'getComputedStyle', 'ResizeObserver'], before = names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const style = new Map<string, string>();
  const values: Record<string, unknown> = {
    window: { innerWidth: narrow.width, innerHeight: narrow.height, addEventListener() {}, removeEventListener() {} },
    document: { documentElement: { style: { setProperty: (name: string, value: string) => style.set(name, value), removeProperty: (name: string) => style.delete(name) } } },
    getComputedStyle: () => ({ direction: 'rtl' }),
    ResizeObserver: class { constructor(private changed: () => void) {} observe() { this.changed(); } disconnect() {} },
  };
  try {
    for (const name of names) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: values[name] });
    const box = bar(narrow, 668);
    const close = keepAssistantAbove({ offsetLeft: box.left, offsetTop: box.top, offsetWidth: box.width, offsetHeight: box.height, offsetParent: null } as unknown as HTMLElement);
    assert.equal(style.get(ASSISTANT_BOTTOM), `${assistantButtonBottom([box], narrow, true)}px`);
    close!();
    assert.equal(style.has(ASSISTANT_BOTTOM), false);
  } finally {
    for (const [name, descriptor] of before) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else Reflect.deleteProperty(globalThis, name); }
  }
});
