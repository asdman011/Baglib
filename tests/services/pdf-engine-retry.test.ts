// KEY-204: a connection the engine closed is tried once more; a high compression level never beats the default by being larger.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { postToEngine, smallestCompression } from '../../src/main/services/pdf-editor/processor';

test('a dropped connection is tried once more only while the engine answers', async () => {
  let posts = 0, alive = true, drops = 1;
  const server = http.createServer((request, response) => {
    if (request.url === '/api/v1/info/status') { response.statusCode = alive ? 200 : 500; response.end(); return; }
    posts++;
    if (drops-- > 0) { request.socket.destroy(); return; }
    request.resume(); request.on('end', () => response.end('done'));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/misc/x`;
  const form = () => { const data = new FormData(); data.append('a', 'b'); return data; };
  try {
    assert.equal(await (await postToEngine(url, form(), new AbortController().signal)).text(), 'done');
    assert.equal(posts, 2);
    posts = 0; drops = 5;
    await assert.rejects(postToEngine(url, form(), new AbortController().signal));
    assert.equal(posts, 2, 'once more, not for ever');
    posts = 0; alive = false; drops = 5;
    await assert.rejects(postToEngine(url, form(), new AbortController().signal));
    assert.equal(posts, 1, 'the engine is down');
  } finally { server.closeAllConnections(); server.close(); }
});

test('compression keeps the smaller result', async () => {
  const run = (sizes: Record<string, number>) => {
    const levels: number[] = [];
    return { levels, go: async (step: { parameters: Record<string, unknown> }) => { const level = Number(step.parameters.optimizeLevel); levels.push(level); return { data: Buffer.alloc(sizes[level]), contentType: null, disposition: null }; } };
  };
  const step = (parameters: Record<string, unknown>) => ({ operation: '/api/v1/misc/compress-pdf', parameters });
  const grows = run({ 9: 100, 4: 80 });
  assert.equal((await smallestCompression(step({ optimizeLevel: 9 }), 100, grows.go)).data.length, 80);
  assert.deepEqual(grows.levels, [9, 4]);
  const shrinks = run({ 9: 40 });
  assert.equal((await smallestCompression(step({ optimizeLevel: 9 }), 100, shrinks.go)).data.length, 40);
  assert.deepEqual(shrinks.levels, [9]);
  const already = run({ 4: 100 });
  assert.equal((await smallestCompression(step({ optimizeLevel: 4 }), 100, already.go)).data.length, 100);
  assert.deepEqual(already.levels, [4]);
});
