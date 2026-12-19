import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isWindowFullScreen, onFullScreenExit, setWindowFullScreen } from '../../src/renderer/libs/reader/window-full-screen';

function fakeDocument(options: { refuse?: boolean } = {}) {
  const listeners = new Set<() => void>();
  const doc = {
    fullscreenElement: null as unknown,
    requests: 0,
    documentElement: {
      requestFullscreen: async () => {
        doc.requests++;
        if (options.refuse) throw new TypeError('Permissions check failed');
        doc.fullscreenElement = doc.documentElement; listeners.forEach(listener => listener());
      },
    },
    exitFullscreen: async () => { doc.fullscreenElement = null; listeners.forEach(listener => listener()); },
    addEventListener: (_: string, listener: () => void) => { listeners.add(listener); },
    removeEventListener: (_: string, listener: () => void) => { listeners.delete(listener); },
  };
  return doc;
}

describe('KEY-749 Full view uses the window\'s true full screen', () => {
  it('enters and leaves full screen, and does not ask twice', async () => {
    const doc = fakeDocument();
    assert.equal(await setWindowFullScreen(true, doc as never), true);
    assert.equal(await setWindowFullScreen(true, doc as never), true);
    assert.equal(doc.requests, 1);
    assert.equal(await setWindowFullScreen(false, doc as never), false);
    assert.equal(isWindowFullScreen(doc as never), false);
  });

  it('a refused request leaves the page as it was', async () => {
    const doc = fakeDocument({ refuse: true });
    assert.equal(await setWindowFullScreen(true, doc as never), false);
  });

  it('tells the reader when full screen ends by Esc or the OS, and stops when unsubscribed', async () => {
    const doc = fakeDocument();
    let exits = 0;
    const stop = onFullScreenExit(() => exits++, doc as never);
    await setWindowFullScreen(true, doc as never);
    assert.equal(exits, 0);
    await doc.exitFullscreen();
    assert.equal(exits, 1);
    stop();
    await setWindowFullScreen(true, doc as never); await doc.exitFullscreen();
    assert.equal(exits, 1);
  });
});
