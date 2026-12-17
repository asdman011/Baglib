import { test } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';

// KEY-732: a lecture plays at once. The picture filter joins in when it is ready, never blurs while it is still
// starting, and a missing or failing filter never stops the lecture or crashes the player.
const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
const globals = { window, document: window.document, React, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true };
for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
Object.defineProperty(globalThis, 'ResizeObserver', { configurable: true, writable: true, value: class { observe() {} disconnect() {} } });
// Frames are drawn on a canvas and sent as JPEG bytes; linkedom has no canvas, so give it the two calls used.
const canvasProto = window.document.createElement('canvas').constructor.prototype as Record<string, unknown>;
canvasProto.getContext = () => ({ drawImage() {} });
canvasProto.toBlob = (done: (blob: { arrayBuffer: () => Promise<ArrayBuffer> }) => void) => done({ arrayBuffer: async () => new ArrayBuffer(4) });

type Api = { status: () => Promise<unknown>; checkBytes?: (bytes: Uint8Array, video: boolean) => Promise<unknown>; warm?: () => Promise<boolean> };
let modesty: Api | undefined;
const settings = new Map<string, unknown>();
Object.defineProperty(window, 'electronAPI', { configurable: true, get: () => ({
  modesty,
  settings: { get: async (key: string, fallback: unknown) => settings.has(key) ? settings.get(key) : fallback, set: async (key: string, value: unknown) => { settings.set(key, value); } },
}) });
modesty = { status: async () => ({ active: true, available: true, settings: { facesOnly: true, blurAmount: 30 } }) };

const overlay = import('../../src/renderer/components/modesty/VideoModestyOverlay');

const flush = async (times = 6) => { for (let i = 0; i < times; i += 1) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };

async function player(): Promise<{ video: HTMLVideoElement; unmount: () => void }> {
  const { VideoModestyOverlay } = await overlay;
  const container = window.document.createElement('div');
  window.document.body.appendChild(container);
  let video!: HTMLVideoElement;
  function Player() {
    const ref = useRef<HTMLVideoElement | null>(null);
    return createElement('div', null,
      createElement('video', { ref: (el: HTMLVideoElement | null) => { ref.current = el; if (el) video = el; } }),
      createElement(VideoModestyOverlay, { video: ref }));
  }
  const root = createRoot(container);
  // The frame is ready to read, as after the lecture's first frame has loaded.
  const proto = window.HTMLElement.prototype as unknown as Record<string, unknown>;
  Object.assign(proto, { readyState: 4, videoWidth: 640, videoHeight: 360, paused: true });
  await act(async () => { root.render(createElement(Player)); });
  await flush();
  return { video, unmount: () => { act(() => root.unmount()); container.remove(); } };
}

test('KEY-732: the lecture is not blurred while the filter is still starting', async () => {
  let checks = 0;
  modesty!.checkBytes = () => { checks += 1; return new Promise(() => {}); };
  const { video, unmount } = await player();
  assert.ok(checks >= 1, 'a frame was sent to the filter in the background');
  assert.equal(video.style.getPropertyValue('filter'), '', 'no blur while waiting');
  unmount();
});

test('KEY-732: nudity found by the filter still blurs the picture once it is ready', async () => {
  modesty!.checkBytes = async () => ({ verdict: 'nsfw', width: 640, height: 360, boxes: [] });
  const { video, unmount } = await player();
  assert.match(video.style.getPropertyValue('filter'), /blur\(30px\)/);
  unmount();
});

test('KEY-732: a filter error, a failed call or a missing filter leaves the lecture playing uncovered', async () => {
  for (const check of [
    async () => ({ verdict: 'error', width: 0, height: 0, boxes: [], error: 'models-missing' }),
    async () => { throw new Error('engine gone'); },
    undefined,
  ]) {
    modesty!.checkBytes = check;
    const { video, unmount } = await player();
    assert.equal(video.style.getPropertyValue('filter'), '');
    unmount();
  }
  const saved = modesty;
  modesty = undefined;
  const { video, unmount } = await player();
  assert.equal(video.style.getPropertyValue('filter'), '', 'no filter add-on at all');
  unmount();
  modesty = saved;
});

test('KEY-732: the Lectures switch turns the filter off and back on, and is remembered', async () => {
  modesty!.checkBytes = async () => ({ verdict: 'nsfw', width: 640, height: 360, boxes: [] });
  const { video, unmount } = await player();
  assert.match(video.style.getPropertyValue('filter'), /blur/);
  const { setLectureBlur } = await overlay;
  await act(async () => { setLectureBlur(false); });
  await flush();
  assert.equal(video.style.getPropertyValue('filter'), '');
  assert.deepEqual(settings.get('modesty.lectures.v1'), { enabled: false });
  await act(async () => { setLectureBlur(true); });
  await flush();
  assert.match(video.style.getPropertyValue('filter'), /blur/);
  assert.deepEqual(settings.get('modesty.lectures.v1'), { enabled: true });
  unmount();
});
