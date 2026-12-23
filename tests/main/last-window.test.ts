import assert from 'node:assert/strict';
import test from 'node:test';
import { shouldQuitAfterClose } from '../../src/main/last-window';

const win = (visible: boolean, minimized = false, destroyed = false) => ({ isVisible: () => visible, isMinimized: () => minimized, isDestroyed: () => destroyed });
const closed = { platform: 'win32', hadAppWindow: true, appWindows: 0 };

test('BagLib quits when only hidden helper windows are left', () => {
  assert.equal(shouldQuitAfterClose({ ...closed, windows: [win(false)] }), true);
  assert.equal(shouldQuitAfterClose({ ...closed, windows: [win(true, false, true)] }), true);
});

test('BagLib stays open while an app window or a visible or minimised window is left', () => {
  assert.equal(shouldQuitAfterClose({ ...closed, appWindows: 1, windows: [win(false)] }), false);
  assert.equal(shouldQuitAfterClose({ ...closed, windows: [win(true)] }), false);
  assert.equal(shouldQuitAfterClose({ ...closed, windows: [win(false, true)] }), false);
});

test('windows closing before the main window opens, or on macOS, never quit BagLib', () => {
  assert.equal(shouldQuitAfterClose({ ...closed, hadAppWindow: false, windows: [] }), false);
  assert.equal(shouldQuitAfterClose({ ...closed, platform: 'darwin', windows: [] }), false);
});
