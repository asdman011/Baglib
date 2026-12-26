import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { validateResearchBlobId, applyResearchEditorAppearance } from '../../src/shared/research-editor';
import { researchEditorAssets } from '../../src/main/services/research-editor-assets';
import { researchEditorAvailable, researchEditorDirectory, researchEditorFile } from '../../src/main/services/research-editor-serving';
import { navItemAvailable, NAV_GROUPS, NAV_ITEMS } from '../../src/renderer/components/layout/nav-model';

test('the Notes Editor has no place of its own any more: Notes is the first place for writing', () => {
  for (const available of [false, true]) assert.equal(NAV_GROUPS.find(group => group.id === 'notes')!.itemIds.filter(id => navItemAvailable(id, available))[0], 'notes');
  assert.equal(NAV_ITEMS['notes-editor'], undefined);
});
for (const id of ['abc-123_', 'a'.repeat(128), 's1S4y0cMdt3dnq1jxkHmYhY0dG6qhmvZjxq9ovwkqI8=']) test(`valid blob id ${id.slice(0, 8)}`, () => validateResearchBlobId(id));
for (const id of ['', '.', '..', '../file', 'a/b', 'a\\b', 'C:drive', '%2e%2e', 'a\0', 'a'.repeat(129), '=abc', 'abc===']) test(`reject blob id ${JSON.stringify(id)}`, () => assert.throws(() => validateResearchBlobId(id)));

test('filesystem blobs retain bytes and MIME across instances, serialize races and delete', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'baglib-editor-'));
  try {
    const first = researchEditorAssets(path.join(root, 'baglib.db'));
    assert.equal(await first.get('missing'), null);
    const value = { bytes: new Uint8Array([0, 1, 200, 255]), type: 'image/png' };
    await Promise.all([first.set('content=', value), first.set('content=', value)]);
    const second = researchEditorAssets(path.join(root, 'baglib.db'));
    assert.deepEqual(await second.get('content='), value);
    assert.deepEqual(await second.list(), ['content=']);
    assert.deepEqual(new Uint8Array(await readFile(path.join(root, 'manuscript-assets/content=/data'))), value.bytes);
    await assert.rejects(second.set('content=', { ...value, bytes: new Uint8Array([99]) }));
    await assert.rejects(second.get('../baglib.db'));
    await second.delete('content=');
    assert.deepEqual(await first.list(), []);
  } finally { await rm(root, { recursive: true, force: true }); }
});
test('serving optional editor separately from renderer fallback in both directory layouts', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'baglib-serving-'));
  try {
    const editor = researchEditorDirectory(false, 'unused', root), renderer = path.join(root, 'out');
    assert.equal(researchEditorDirectory(true, root, 'unused'), path.join(root, 'research-editor'));
    assert.equal(await researchEditorAvailable(editor), false);
    await mkdir(editor, { recursive: true }); await mkdir(renderer);
    await writeFile(path.join(editor, 'index.html'), 'editor'); await writeFile(path.join(renderer, 'index.html'), 'renderer');
    assert.equal(await researchEditorAvailable(editor), true);
    assert.match((await researchEditorFile('app://-/research-editor/index.html', editor, renderer))!, /research-editor\/dist\/index.html$/);
    assert.equal(await researchEditorFile('http://localhost:3000/research-editor/index.html', editor, renderer), await researchEditorFile('app://-/research-editor/index.html', editor, renderer));
    assert.equal(await researchEditorFile('app://-/research-editor/missing.js', editor, renderer), null);
    assert.equal(await researchEditorFile('app://-/research-editor/%2e%2e%2foutside', editor, renderer), null);
    assert.equal(await researchEditorFile('app://-/research-editor/%5c..%5cprivate', editor, renderer), null);
    assert.match((await researchEditorFile('app://-/unknown', editor, renderer))!, /out\/index.html$/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('appearance writes Arabic/English, direction, theme and scale synchronously', () => {
  const attributes = new Map(), styles = new Map(), classes = new Map();
  const root = { dataset: {}, style: { setProperty: (key: string, value: string) => styles.set(key, value) }, classList: { toggle: (key: string, value: boolean) => classes.set(key, value) }, setAttribute: (key: string, value: string) => attributes.set(key, value) } as unknown as HTMLElement;
  applyResearchEditorAppearance(root, { theme: 'dark', lang: 'ar', dir: 'rtl', fontScale: 1.25 });
  assert.equal(root.lang, 'ar'); assert.equal(root.dir, 'rtl'); assert.equal(root.dataset.theme, 'dark'); assert.equal(styles.get('--affine-font-base'), '20px');
  applyResearchEditorAppearance(root, { theme: 'light', lang: 'en', dir: 'ltr', fontScale: 1 });
  assert.equal(root.lang, 'en'); assert.equal(root.dir, 'ltr'); assert.equal(classes.get('dark'), false);
});
