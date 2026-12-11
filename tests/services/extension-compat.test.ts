import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { needsCompatCopy, resolveLoadPath } from '../../src/main/services/browser/extension-compat';

function makeExt(root: string, name: string, files: Record<string, string>): string {
  const dir = path.join(root, name);
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), body, 'utf8');
  }
  return dir;
}

const hbLike = {
  'manifest.json': JSON.stringify({
    manifest_version: 3,
    name: 'HB-like',
    version: '1.0',
    key: 'abc',
    permissions: ['storage', 'offscreen'],
    background: { service_worker: 'dist/background.js', type: 'module' },
    content_scripts: [{ matches: ['<all_urls>'], js: ['dist/content.js'] }],
  }),
  'dist/background.js': 'chrome.storage.local.get();',
  'dist/content.js': 'chrome.storage.sync.get(["x"]);',
  'dist/offscreen.html': '<!DOCTYPE html><html><head><script type="module" src="offscreen.js"></script></head><body></body></html>',
  'dist/offscreen.js': 'chrome.storage.sync.get();',
};

test('only extensions that need missing storage get a compatibility copy', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-compat-'));
  try {
    const plain = makeExt(root, 'plain', {
      'manifest.json': JSON.stringify({ manifest_version: 3, name: 'p', version: '1', content_scripts: [{ js: ['c.js'] }] }),
      'c.js': 'chrome.storage.local.get();',
    });
    const mv2 = makeExt(root, 'mv2', {
      'manifest.json': JSON.stringify({ manifest_version: 2, name: 'm', version: '1', content_scripts: [{ js: ['c.js'] }] }),
      'c.js': 'chrome.storage.sync.get();',
    });
    assert.equal(needsCompatCopy(plain), false);
    assert.equal(needsCompatCopy(mv2), false);
    assert.equal(needsCompatCopy(makeExt(root, 'hb', hbLike)), true);
    assert.equal(needsCompatCopy(path.join(root, 'missing')), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('the copy loads BagLib storage helpers first, keeps the key and leaves the original untouched', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-compat-'));
  try {
    const src = makeExt(root, 'hb', hbLike);
    const before = fs.readFileSync(path.join(src, 'manifest.json'), 'utf8');
    const out = await resolveLoadPath(src, path.join(root, 'compat'), 'rec-1');
    assert.notEqual(out, src);
    const manifest = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'));
    assert.equal(manifest.key, 'abc');
    assert.equal(manifest.content_scripts[0].js[0], 'baglib-compat-content.js');
    assert.equal(manifest.background.service_worker, 'baglib-compat-sw.js');
    assert.match(fs.readFileSync(path.join(out, 'baglib-compat-sw.js'), 'utf8'), /import '\.\/baglib-compat-sw-core\.js';\nimport '\.\/dist\/background\.js';/u);
    assert.match(fs.readFileSync(path.join(out, 'dist/offscreen.html'), 'utf8'), /<head><script src="\/baglib-compat-page\.js"><\/script>/u);
    assert.equal(fs.readFileSync(path.join(src, 'manifest.json'), 'utf8'), before);
    assert.equal(fs.existsSync(path.join(src, 'baglib-compat-content.js')), false);

    // Unchanged source: the same copy is reused without copying again.
    fs.writeFileSync(path.join(out, 'marker'), 'x');
    assert.equal(await resolveLoadPath(src, path.join(root, 'compat'), 'rec-1'), out);
    assert.equal(fs.existsSync(path.join(out, 'marker')), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a classic service worker is wrapped with importScripts', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-compat-'));
  try {
    const manifest = JSON.parse(hbLike['manifest.json']);
    manifest.background = { service_worker: 'bg.js' };
    const src = makeExt(root, 'classic', { ...hbLike, 'manifest.json': JSON.stringify(manifest), 'bg.js': '' });
    const out = await resolveLoadPath(src, path.join(root, 'compat'), 'rec-2');
    assert.equal(fs.readFileSync(path.join(out, 'baglib-compat-sw.js'), 'utf8'), "importScripts('/baglib-compat-sw-core.js', '/bg.js');\n");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
