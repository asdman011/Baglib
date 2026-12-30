import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrangeSlashItems, findSlashItems, type SlashMenuEntry } from '../../src/shared/slash-menu';
import { normalizeArabicText } from '../../src/shared/utils/text-normalizer';

const item = (name: string, group = '', ...searchAlias: string[]): SlashMenuEntry => ({ name, group, searchAlias });
const all = [
  item('Attachment', '4_Content & Media@3', 'file'), item('Link', '4_Content & Media@2'), item('Inline equation', '0_Basic@8', 'inlineMath', 'inlineEquation'), item('Equation', '4_Content & Media@10', 'mathBlock', 'equationBlock'),
  item('Heading 2', '0_Basic@2'), item('Bulleted List', '1_List@0'), item('Today', '6_Date@0'), item('Frame: My plan', '5_Edgeless Element@2'), item('Something new', '9_New@0'),
  item('Quran ayah', '0_BagLib sources@0', 'ayah', 'quran', 'آية'), item('Hadith', '0_BagLib sources@1', 'hadith', 'sunnah'), item('Quick note', '0_BagLib sources@9', 'note', 'ملاحظة'), item('Voice recording', '0_BagLib sources@10', 'voice', 'صوت'),
  item('Insert citation · Quran ayah', '0_Source citation@2', 'cite', 'citation', 'ayah', 'quran'),
];
const normal = (value: string) => normalizeArabicText(value, { normalizeTaaMarbuta: false });

test('NOT-03: the library comes first, then writing, then adding, and nothing is lost', () => {
  const menu = arrangeSlashItems(all, 'en');
  assert.deepEqual(menu.map(entry => `${entry.group}: ${entry.name}`), [
    'library: Ayah', 'library: Hadith', 'library: One of my notes', 'write: Heading', 'write: List', 'add: Voice note', 'add: File', 'add: Link',
    'more: Equation', 'more: Equation in the line', 'more: Today', 'more: Frame: My plan', 'more: Something new', 'more: Insert citation · Quran ayah',
  ]);
  assert.deepEqual(menu.slice(0, 5).map(entry => entry.hint), ['/ayah', '/hadith', '/note', '##', '-']);
});

test('NOT-03: names and short words are Arabic in the Arabic app, and every short word finds its line', () => {
  for (const lang of ['ar', 'en'] as const) {
    const menu = arrangeSlashItems(all, lang);
    if (lang === 'ar') { assert.equal(menu[0].name, 'آية'); assert.equal(menu[0].hint, '/آية'); assert.ok(menu.some(entry => entry.name === 'إطار: My plan')); }
    for (const entry of menu.filter(found => found.hint.startsWith('/'))) assert.equal(findSlashItems(menu, entry.hint.slice(1), normal)[0], entry, entry.hint);
  }
});

test('NOT-03: "/qu" gives the ayah before the equations, in both languages and with either name', () => {
  for (const lang of ['ar', 'en'] as const) {
    const menu = arrangeSlashItems(all, lang);
    assert.equal(findSlashItems(menu, 'qu', normal)[0].item.name, 'Quran ayah');
    assert.equal(findSlashItems(menu, 'heading', normal)[0].item.name, 'Heading 2');
    assert.equal(findSlashItems(menu, 'عنوان', normal)[0].item.name, 'Heading 2');
    assert.equal(findSlashItems(menu, 'zzz', normal).length, 0);
  }
});
