import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quranEditionName, quranResourceName, quranResourceNameIds } from '../../src/shared/quran-resource-names';
import { cloudMessage } from '../../src/renderer/utils/cloud-message';
import { placeName } from '../../src/renderer/utils/place-names';

test('KEY-510: Quran resources are named in Arabic, and keep their title in English', () => {
  assert.equal(quranResourceName({ id: 'tafsir/22', title: 'Tafsir Ibn Kathir' }, 'ar'), 'تفسير ابن كثير');
  // The source calls both books "Tafsir Al-Tha'alibi".
  assert.equal(quranResourceName({ id: 'pack', resourceId: 'tafsir/527', title: "Tafsir Al-Tha'alibi" }, 'ar'), 'تفسير الثعالبي (الجواهر الحسان)');
  assert.equal(quranResourceName({ id: 'pack', resourceId: 'tafsir/528', title: "Tafsir Al-Tha'alibi" }, 'ar'), 'تفسير الثعلبي (الكشف والبيان)');
  assert.equal(quranResourceName({ id: 'tafsir/22', title: 'Tafsir Ibn Kathir' }, 'en'), 'Tafsir Ibn Kathir');
  assert.equal(quranResourceName({ id: 'recitation/473', title: 'Sheikh Abu Bakr Dhaby Hafs 2020' }, 'ar'), 'Sheikh Abu Bakr Dhaby Hafs 2020');
  for (const id of quranResourceNameIds()) assert.match(quranResourceName({ id, title: '' }, 'ar'), /[؀-ۿ]/u, id);
  assert.deepEqual(quranEditionName({ id: 'en-pickthall', name: 'The Meaning of the Glorious Koran', author: 'Muhammad Marmaduke Pickthall' }, 'ar').author, 'محمد مارمادوك بكثال');
});

test('KEY-510: cloud messages and places', () => {
  const t = (key: string, params?: Record<string, string | number>) => `${key}:${Object.values(params ?? {}).join(',')}`;
  assert.equal(cloudMessage('Dropbox Access Token is required.', t), 'uiCloudNeedToken:Dropbox');
  assert.equal(cloudMessage('Google Drive authorization failed (HTTP 401)', t), 'uiCloudRefused:Google Drive,401');
  assert.equal(cloudMessage('something else', t), 'something else');
  assert.equal(placeName('Makkah, Saudi Arabia', 'ar'), 'مكة المكرمة، المملكة العربية السعودية');
  assert.equal(placeName('Cairo, Egypt', 'ar'), 'القاهرة، مصر');
  assert.equal(placeName('Cairo, Egypt', 'en'), 'Cairo, Egypt');
});
