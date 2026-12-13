import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { parseFeedPayload } from '../../src/main/services/feed/adapters/rss-parse';
import { classifyFeedItemSubjects } from '../../src/main/services/feed/subject-classifier';
import { FEED_SUBJECT_BACKFILL_META, FeedRepository } from '../../src/main/services/feed/feed-db';
import { backfillFeedSubjectsOnceSync, reclassifySourceItems } from '../../src/main/services/feed/subject-service';
import { resolveSourceSubjectMode } from '../../src/shared/feed';

test('rss-parse reads RSS <category>, <dc:subject>, and Atom <category term>', () => {
  const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/">
    <channel>
      <title>Test News</title>
      <item>
        <title>Central bank holds rates</title>
        <link>https://example.com/articles/rates-2026</link>
        <guid>rss-1</guid>
        <category>Business</category>
        <category>اقتصاد</category>
        <dc:subject>Markets</dc:subject>
      </item>
    </channel>
  </rss>`;

  const rssParsed = parseFeedPayload(rssXml, 'https://example.com/rss');
  assert.equal(rssParsed.items.length, 1);
  assert.deepEqual(rssParsed.items[0].categories, ['Business', 'اقتصاد', 'Markets']);

  const atomXml = `<?xml version="1.0" encoding="UTF-8"?>
  <feed xmlns="http://www.w3.org/2005/Atom">
    <title>Atom Science</title>
    <entry>
      <id>atom-1</id>
      <title>New exoplanet discovered</title>
      <link href="https://example.org/space/exoplanet-1" />
      <category term="physics" label="Physics" />
      <category term="astronomy" />
    </entry>
  </feed>`;

  const atomParsed = parseFeedPayload(atomXml, 'https://example.org/atom.xml');
  assert.equal(atomParsed.items.length, 1);
  assert.ok(atomParsed.items[0].categories?.includes('physics'));
  assert.ok(atomParsed.items[0].categories?.includes('astronomy'));
});

test('classifier maps Arabic and English feed tags with feed_tag origin and evidence', () => {
  const ar = classifyFeedItemSubjects({
    title: 'تقرير جديد حول الأسواق',
    url: 'https://example.net/p/1234',
    feedCategories: ['اقتصاد'],
    sourceMode: 'mixed',
  });
  assert.equal(ar.length, 1);
  assert.equal(ar[0].subject, 'economics');
  assert.equal(ar[0].origin, 'feed_tag');
  assert.equal(ar[0].evidence, 'اقتصاد');

  const en = classifyFeedItemSubjects({
    title: 'Weekly briefing on new chips',
    url: 'https://example.com/p/5678',
    feedCategories: ['Technology'],
    sourceMode: 'mixed',
  });
  assert.equal(en.length, 1);
  assert.equal(en[0].subject, 'cs_ai');
  assert.equal(en[0].origin, 'feed_tag');
  assert.equal(en[0].evidence, 'Technology');
});

test('classifier normalizes Arabic diacritics/alefs and matches whole words only', () => {
  const fiqh = classifyFeedItemSubjects({
    title: 'مسألةٌ فِي الفِقْهِ وأُصُولِ الفِقْهِ المعاصرة',
    url: 'https://example.net/post/99',
    sourceMode: 'mixed',
  });
  assert.equal(fiqh[0]?.subject, 'fiqh');
  assert.equal(fiqh[0]?.origin, 'keyword');

  // "ai" must NOT match inside "rain", "said", or "mountain"
  const noFalsePositive = classifyFeedItemSubjects({
    title: 'Heavy rain said to reach the mountain village on Tuesday',
    summary: 'Locals waited indoors while the storm passed over the valley.',
    url: 'https://example.com/news/2026/05/01/weather-update',
    sourceMode: 'mixed',
  });
  assert.deepEqual(noFalsePositive, []);
});

test('classifier handles BBC and Al Jazeera EN/AR URL shapes', () => {
  // BBC science-environment with space/black hole -> physics
  const bbcSpace = classifyFeedItemSubjects({
    title: 'Telescope spots distant black hole merger',
    url: 'https://www.bbc.com/news/science-environment-68123456',
    sourceMode: 'mixed',
  });
  assert.equal(bbcSpace[0]?.subject, 'physics');

  // BBC science-environment with climate/wildlife -> biology
  const bbcClimate = classifyFeedItemSubjects({
    title: 'Rare rainforest species recovers after conservation push',
    url: 'https://www.bbc.com/news/science-environment-68999999',
    sourceMode: 'mixed',
  });
  assert.equal(bbcClimate[0]?.subject, 'biology');

  // BBC business & technology
  const bbcBiz = classifyFeedItemSubjects({
    title: 'Retailers report steady quarter',
    url: 'https://www.bbc.co.uk/news/business-68111111',
    sourceMode: 'mixed',
  });
  assert.equal(bbcBiz[0]?.subject, 'economics');
  assert.equal(bbcBiz[0]?.origin, 'url');

  const bbcTech = classifyFeedItemSubjects({
    title: 'New handset launches next month',
    url: 'https://www.bbc.com/news/technology-68222222',
    sourceMode: 'mixed',
  });
  assert.equal(bbcTech[0]?.subject, 'cs_ai');
  assert.equal(bbcTech[0]?.origin, 'url');

  // Al Jazeera EN economy & politics
  const ajEnEcon = classifyFeedItemSubjects({
    title: 'Shipping costs climb across major routes',
    url: 'https://www.aljazeera.com/economy/2026/12/10/shipping-costs-climb',
    sourceMode: 'mixed',
  });
  assert.equal(ajEnEcon[0]?.subject, 'economics');
  assert.equal(ajEnEcon[0]?.origin, 'url');

  // Al Jazeera AR ebusiness & heritage
  const ajArEcon = classifyFeedItemSubjects({
    title: 'تطورات جديدة في الموانئ',
    url: 'https://www.aljazeera.net/ebusiness/2026/12/10/ports-update',
    sourceMode: 'mixed',
  });
  assert.equal(ajArEcon[0]?.subject, 'economics');
  assert.equal(ajArEcon[0]?.origin, 'url');

  const ajArHeritage = classifyFeedItemSubjects({
    title: 'رحلة في المكتبات القديمة',
    url: 'https://www.aljazeera.net/heritage/2026/12/10/old-libraries',
    sourceMode: 'mixed',
  });
  assert.equal(ajArHeritage[0]?.subject, 'history');
  assert.equal(ajArHeritage[0]?.origin, 'url');

  // Generic /news/ URL with vague title stays Unsorted
  const ajGeneric = classifyFeedItemSubjects({
    title: 'Photos of the week from around the region',
    url: 'https://www.aljazeera.com/news/2026/12/10/photos-of-the-week',
    sourceMode: 'mixed',
  });
  assert.deepEqual(ajGeneric, []);
});

test('classifier caps output at 2 subjects and respects single vs mixed source defaults', () => {
  assert.equal(resolveSourceSubjectMode(null, ['quran']), 'single');
  assert.equal(resolveSourceSubjectMode(null, ['world_affairs']), 'mixed');
  assert.equal(resolveSourceSubjectMode(null, ['physics', 'biology']), 'mixed');
  assert.equal(resolveSourceSubjectMode('single', ['physics', 'biology']), 'single');
  assert.equal(resolveSourceSubjectMode('mixed', ['quran']), 'mixed');

  const singleInherited = classifyFeedItemSubjects({
    title: 'مقال عام بدون كلمات مفتاحية',
    url: 'https://tafsir.net/articles/100',
    sourceTags: ['quran'],
    sourceTitle: 'مركز تفسير',
  });
  assert.equal(singleInherited.length, 1);
  assert.equal(singleInherited[0].subject, 'quran');
  assert.equal(singleInherited[0].origin, 'source');

  const multi = classifyFeedItemSubjects({
    title: 'Artificial intelligence, quantum physics, inflation, and fiqh ethics',
    url: 'https://example.com/economy/ai-quantum-fiqh',
    feedCategories: ['Economics', 'Technology', 'Physics'],
    sourceMode: 'mixed',
  });
  assert.equal(multi.length, 2);
});

test('locked user subjects are never overwritten by sync, backfill, or source mode changes', () => {
  const db = new Database(':memory:');
  const repo = new FeedRepository(db);
  const src = repo.upsertSource({
    title: 'BBC News',
    url: 'https://www.bbc.com/news',
    feedUrl: 'https://feeds.bbci.co.uk/news/rss.xml',
    sourceType: 'rss',
    domainPillar: 'dunya',
    categorySlug: 'world_affairs',
  });

  // 1. Initial sync inserts item with auto subject 'economics'
  repo.upsertItems(src.id, [
    {
      guid: 'item-1',
      title: 'Inflation rises in Q4',
      url: 'https://www.bbc.com/news/business-123',
      summary: 'Central bank comments on inflation.',
      subjects: [{ subject: 'economics', origin: 'url', evidence: '/business' }],
    },
    {
      guid: 'item-2',
      title: 'A quiet Sunday walk in the park',
      url: 'https://www.bbc.com/news/articles/c123456789',
      summary: 'Nothing technical here.',
      subjects: [],
    },
  ]);

  const items = repo.listItems({});
  const item1 = items.find((i) => i.guid === 'item-1')!;
  const item2 = items.find((i) => i.guid === 'item-2')!;
  assert.equal(item1.subjects?.[0]?.subject, 'economics');
  assert.equal(item1.subjects?.[0]?.locked, false);
  assert.deepEqual(item2.subjects, []);

  // 2. User changes item-1 to 'history' -> origin='user', locked=true
  const updatedSubjects = repo.setUserItemSubjects(item1.id, ['history']);
  assert.equal(updatedSubjects.length, 1);
  assert.equal(updatedSubjects[0].subject, 'history');
  assert.equal(updatedSubjects[0].origin, 'user');
  assert.equal(updatedSubjects[0].locked, true);

  // 3. Re-sync tries to overwrite item-1 back to 'economics' -> must stay 'history' locked!
  repo.upsertItems(src.id, [
    {
      guid: 'item-1',
      title: 'Inflation rises in Q4 (updated)',
      url: 'https://www.bbc.com/news/business-123',
      summary: 'Central bank comments on inflation.',
      subjects: [{ subject: 'economics', origin: 'feed_tag', evidence: 'Business' }],
    },
  ]);
  const afterSync = repo.getItem(item1.id)!;
  assert.equal(afterSync.subjects?.length, 1);
  assert.equal(afterSync.subjects?.[0].subject, 'history');
  assert.equal(afterSync.subjects?.[0].locked, true);

  // 4. User explicitly removes all subjects from item-1 -> locked empty, sentinel hidden, never overwritten
  const cleared = repo.setUserItemSubjects(item1.id, []);
  assert.deepEqual(cleared, []);
  assert.equal(repo.isItemSubjectsLocked(item1.id), true);

  repo.upsertItems(src.id, [
    {
      guid: 'item-1',
      title: 'Inflation rises in Q4 (updated again)',
      url: 'https://www.bbc.com/news/business-123',
      summary: 'Central bank comments on inflation.',
      subjects: [{ subject: 'economics', origin: 'feed_tag', evidence: 'Business' }],
    },
  ]);
  assert.deepEqual(repo.getItem(item1.id)?.subjects, []);

  // 5. Filtering & counts
  repo.setUserItemSubjects(item2.id, ['physics']);
  const physicsList = repo.listItems({ subject: 'physics' });
  assert.equal(physicsList.length, 1);
  assert.equal(physicsList[0].id, item2.id);

  const unsortedList = repo.listItems({ subject: 'unsorted' });
  assert.equal(unsortedList.length, 1);
  assert.equal(unsortedList[0].id, item1.id);

  const counts = repo.getCounts();
  assert.equal(counts.bySubject?.physics, 1);
  assert.equal(counts.unsortedUnread, 1);

  // 6. Changing source subjectMode to single reclassifies only unlocked items
  repo.upsertItems(src.id, [
    {
      guid: 'item-3',
      title: 'Quantum optics breakthrough',
      url: 'https://www.bbc.com/news/articles/c999999',
      summary: 'Physicists demonstrate new photon source.',
      subjects: [{ subject: 'physics', origin: 'keyword', evidence: 'quantum' }],
    },
  ]);
  repo.updateSourceMeta(src.id, { subjectMode: 'single' });
  reclassifySourceItems(repo, src.id);
  const item3 = repo.listItems({}).find((i) => i.guid === 'item-3')!;
  assert.equal(item3.subjects?.[0]?.subject, 'world_affairs');
  assert.equal(item3.subjects?.[0]?.origin, 'source');
  // Locked item1 & item2 untouched
  assert.deepEqual(repo.getItem(item1.id)?.subjects, []);
  assert.equal(repo.getItem(item2.id)?.subjects?.[0]?.subject, 'physics');

  db.close();
});

test('one-time backfill classifies existing items without subjects and runs only once', () => {
  const db = new Database(':memory:');
  const repo = new FeedRepository(db);
  const src = repo.upsertSource({
    title: 'Al Jazeera',
    url: 'https://www.aljazeera.net/',
    feedUrl: 'https://www.aljazeera.net/aljazeerarss/a7c186be-1baa-4bd4-9d80-a84db769f779/73d0e1b4-532f-45ef-b135-bfdff8b8cab9',
    sourceType: 'rss',
    domainPillar: 'dunya',
    categorySlug: 'world_affairs',
  });

  // Insert items without subjects (simulating pre-KEY-662 database)
  repo.upsertItems(src.id, [
    {
      guid: 'old-1',
      title: 'ارتفاع التضخم وأسعار الفائدة عالمياً',
      url: 'https://www.aljazeera.net/ebusiness/2026/01/01/inflation',
      summary: 'تقرير اقتصادي.',
    },
    {
      guid: 'old-2',
      title: 'حكاية صباحية لطيفة',
      url: 'https://www.aljazeera.net/misc/2026/01/01/story',
      summary: 'قصة قصيرة.',
    },
  ]);

  assert.equal(repo.getMeta(FEED_SUBJECT_BACKFILL_META, false), false);
  const count1 = backfillFeedSubjectsOnceSync(repo);
  assert.equal(count1, 1);
  assert.equal(repo.getMeta(FEED_SUBJECT_BACKFILL_META, false), true);

  const old1 = repo.listItems({}).find((i) => i.guid === 'old-1')!;
  const old2 = repo.listItems({}).find((i) => i.guid === 'old-2')!;
  assert.equal(old1.subjects?.[0]?.subject, 'economics');
  assert.deepEqual(old2.subjects, []);

  // Second run is a no-op
  assert.equal(backfillFeedSubjectsOnceSync(repo), 0);
  db.close();
});
