import test from 'node:test';
import assert from 'node:assert/strict';
import { tabLabel } from '../../src/renderer/components/layout/tab-bar-model';
import type { WorkspaceTab } from '../../src/shared/workspace-tabs';

const t = (key: string) => key;
const tab = (view: string, target: string | undefined, title: string) => ({ id: 'tab', openedAt: 0, lastActiveAt: 0, history: [{ view, target, title }], index: 0 }) as unknown as WorkspaceTab;
const titles = new Map([['b1', 'مآلات الخطاب المدني'], ['b2', '   ']]);
const bookTitle = (id: string) => titles.get(id);

test('a reader tab shows its book’s current title once the details arrive', () => {
  assert.equal(tabLabel(tab('reader', 'book:b1', 'مآلات الخطاب المدني _إبراهيم السكران'), t as never, bookTitle), 'مآلات الخطاب المدني');
  assert.equal(tabLabel(tab('reader', 'book:b1@src#p=12', 'old'), t as never, bookTitle), 'مآلات الخطاب المدني');
});

test('other tabs, unknown or empty titles keep the tab’s own title', () => {
  assert.equal(tabLabel(tab('reader', 'book:zz', 'File name'), t as never, bookTitle), 'File name');
  assert.equal(tabLabel(tab('reader', 'book:b2', 'File name'), t as never, bookTitle), 'File name');
  assert.equal(tabLabel(tab('notes', 'book:b1', 'Notes'), t as never, bookTitle), 'Notes');
  assert.equal(tabLabel(tab('reader', 'book:b1', 'File name'), t as never), 'File name');
});
