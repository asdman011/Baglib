import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import Database from 'better-sqlite3';
import { readChapterSummaries, SunnahResearchCorpus } from '../../src/main/services/sunnah/research-corpus';
import { chapterSummariesOffThread } from '../../src/main/services/sunnah/chapter-summaries';

const dbPath = resolve(__dirname, '../../tools/hadith-alignment/data/output/sunnah_merged_quranlab_v1.sqlite');

describe('KEY-602: Sunnah chapter counts can be read off the main process', () => {
  it('opens the same catalog from counts read elsewhere', { skip: !existsSync(dbPath) }, () => {
    const db = new Database(dbPath, { readonly: true });
    const summaries = readChapterSummaries(db);
    db.close();
    const inPlace = new SunnahResearchCorpus(dbPath);
    const handed = new SunnahResearchCorpus(dbPath, summaries);
    try {
      assert.ok(summaries.length > 0);
      assert.deepEqual(handed.catalog, inPlace.catalog);
    } finally {
      inPlace.close();
      handed.close();
    }
  });

  it('gives up quietly when the worker cannot run, so the caller counts in place', async () => {
    // Under the test runner the built worker file is not next to this module.
    assert.equal(await chapterSummariesOffThread(dbPath, 5000), undefined);
  });
});

describe('KEY-740: chapter counts are kept in the profile', () => {
  it('counts once per corpus file and counts again when the file changes', async () => {
    const { mkdtempSync, writeFileSync, rmSync, utimesSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { cachedChapterSummaries } = await import('../../src/main/services/sunnah/chapter-summaries');
    const dir = mkdtempSync(join(tmpdir(), 'baglib-chapters-'));
    try {
      const corpus = join(dir, 'corpus.sqlite');
      writeFileSync(corpus, 'one');
      let counted = 0;
      const count = async () => { counted++; return [{ book_key: 'Bukhari', chapter: 1, count: 7 }]; };
      const first = await cachedChapterSummaries(corpus, join(dir, 'profile'), count);
      const second = await cachedChapterSummaries(corpus, join(dir, 'profile'), count);
      assert.equal(counted, 1);
      assert.deepEqual(second, first);
      writeFileSync(corpus, 'changed');
      utimesSync(corpus, new Date(), new Date(Date.now() + 5000));
      await cachedChapterSummaries(corpus, join(dir, 'profile'), count);
      assert.equal(counted, 2);
      writeFileSync(join(dir, 'profile', 'chapter-summaries.v1.json'), '{broken');
      await cachedChapterSummaries(corpus, join(dir, 'profile'), count);
      assert.equal(counted, 3);
      // Nothing is kept when counting fails, so the next start tries again.
      const none = await cachedChapterSummaries(join(dir, 'missing.sqlite'), join(dir, 'other'), async () => undefined);
      assert.equal(none, undefined);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
