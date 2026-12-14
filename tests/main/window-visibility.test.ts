import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { showAgainIfStillHidden } from '../../src/main/window-visibility';

// A fake window whose first show() is swallowed, as Windows does when the process was started hidden.
const fakeWindow = (swallowFirst: boolean) => {
  let visible = false, calls = 0;
  const win = { show: () => { calls++; if (!(swallowFirst && calls === 1)) visible = true; }, isVisible: () => visible, isDestroyed: () => false };
  return { win, calls: () => calls };
};

describe('Windows started from a hidden terminal (2026-12-04)', () => {
  it('shows again when the first show() was swallowed', () => {
    const { win, calls } = fakeWindow(true);
    showAgainIfStillHidden(win);
    win.show();
    assert.equal(win.isVisible(), true);
    assert.equal(calls(), 2);
  });
  it('shows once when the terminal was not hidden', () => {
    const { win, calls } = fakeWindow(false);
    showAgainIfStillHidden(win);
    win.show();
    assert.equal(calls(), 1);
  });
  it('applies to direct app starts and not to live test harnesses', () => {
    const main = fs.readFileSync('src/main/index.ts', 'utf8');
    assert.match(main, /const liveHarness = isDev && installLiveHarnessWindowMode\(app\);\s*\n(?:\/\/[^\n]*\n)?if \(!liveHarness\) installVisibleWindows\(app\);/);
  });
});
