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
