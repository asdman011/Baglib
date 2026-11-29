import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { IpcMain } from 'electron';
import { devPageOrigins, guardIpc, isOwnPage, isOwnSender } from '../../src/main/ipc-guard';

const dev = devPageOrigins(false, undefined);
const event = (url: string, options: { parent?: unknown; gone?: boolean; shown?: string } = {}) => ({
  sender: { isDestroyed: () => false, getURL: () => options.shown ?? url },
  senderFrame: options.gone ? null : { url, parent: options.parent ?? null },
}) as never;

test('KEY-501: only BagLib pages are its own', () => {
  for (const url of ['app://-/', 'app://-/?widget=planner']) assert.equal(isOwnPage(url, []), true, url);
  assert.equal(isOwnPage('http://localhost:3000/?x', dev), true);
  for (const url of ['http://localhost:3000/', 'https://example.com/', 'file:///C:/x.html', 'app://other/', 'app://u@-/', 'data:text/html,x', 'about:blank', '', 'http://localhost:3000.evil.test/']) assert.equal(isOwnPage(url, []), false, url);
  assert.deepEqual(devPageOrigins(true, 'http://localhost:4000'), []);
  assert.deepEqual(devPageOrigins(false, 'http://localhost:4000/x').at(-1), 'http://localhost:4000');
});

test('KEY-501: the sender is the top frame; a frame already gone is judged by its window', () => {
  assert.equal(isOwnSender(event('app://-/'), []), true);
  assert.equal(isOwnSender(event('app://-/', { parent: {} }), []), false);
  assert.equal(isOwnSender(event('https://example.com/'), dev), false);
  assert.equal(isOwnSender(event('', { gone: true, shown: 'app://-/' }), []), true);
  assert.equal(isOwnSender(event('', { gone: true, shown: 'https://example.com/' }), []), false);
});

test('KEY-501: guarded handlers refuse others, pass values on, and listeners can be removed', () => {
  const handlers = new Map<string, (...values: unknown[]) => unknown>();
  const listeners = new Map<string, ((...values: unknown[]) => void)[]>();
  const ipc = {
    handle: (channel: string, listener: never) => { handlers.set(channel, listener); },
    on: (channel: string, listener: never) => { listeners.set(channel, [...listeners.get(channel) ?? [], listener]); },
    removeListener: (channel: string, listener: never) => { listeners.set(channel, (listeners.get(channel) ?? []).filter(value => value !== listener)); },
  } as unknown as IpcMain;
  guardIpc(ipc, []);
  ipc.handle('a', (_event, x: number) => x + 1);
  assert.equal(handlers.get('a')!(event('app://-/'), 2), 3);
  assert.throws(() => handlers.get('a')!(event('https://example.com/'), 2), /invalid-request/u);
  let heard = 0;
  const listener = () => { heard++; };
  ipc.on('b', listener); ipc.on('c', listener);
  listeners.get('b')![0](event('app://-/'));
  listeners.get('b')![0](event('file:///C:/x.html'));
  assert.equal(heard, 1);
  ipc.removeListener('b', listener);
  assert.deepEqual([listeners.get('b')!.length, listeners.get('c')!.length], [0, 1]);
});

test('KEY-501: the guard is in place before the first handler, and every window with the bridge keeps its pages', () => {
  const index = fs.readFileSync('src/main/index.ts', 'utf8');
  const guard = index.indexOf('guardIpc(ipcMain');
  assert.ok(guard > 0 && guard < index.search(/ipcMain\.(?:handle|on)\(|(?:setup|register)\w+(?:IPC|Ipc|Handlers)\(\)/u));
  for (const file of ['src/main/index.ts', 'src/main/ipc/athan.ts', 'src/main/ipc/study-planner.ts']) {
    const source = fs.readFileSync(file, 'utf8');
    assert.equal(source.match(/preload\/index\.js/gu)?.length, source.match(/keepOwnPages\(\w/gu)?.length, file);
  }
});
