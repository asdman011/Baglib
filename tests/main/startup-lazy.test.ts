// KEY-740: guards for the faster start — heavy libraries load on first use, sessions are recognised without being
// opened, and Today's cards remember what they last showed.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isPartitionSession } from '../../src/main/services/browser/partition-session';
import { DOMParser, extractFromXml, parseHTML } from '../../src/main/lazy-libs';
import { clearTodayCard, readLastTodayCard, readTodayCard, writeTodayCard } from '../../src/renderer/utils/today-card-cache';

const HEAVY = ['cheerio', 'linkedom', 'docx', 'js-mdict', '@extractus/feed-extractor', '@mozilla/readability', 'dns/promises'];
// Workers are separate start files, so they may import these directly.
// The Word exporters use docx directly; they themselves are only loaded when an export starts (checked below).
const ALLOWED = new Set(['lazy-libs.ts', 'manuscript-export.service.ts', 'notes-docx.ts']);

function mainSources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return mainSources(file);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('-worker.ts') && !entry.name.endsWith('.test.ts') ? [file] : [];
  });
}

describe('start-up loads heavy libraries lazily (KEY-740)', () => {
  it('no main-process module imports a heavy library as a value at the top', () => {
    const offenders: string[] = [];
    for (const file of mainSources(path.resolve('src/main'))) {
      if (ALLOWED.has(path.basename(file))) continue;
      const text = fs.readFileSync(file, 'utf8');
      for (const lib of HEAVY) {
        const escaped = lib.replace(/[/@.-]/g, m => `\\${m}`);
        const valueImport = new RegExp(`^import (?!type )[^;]*from '(node:)?${escaped}';`, 'm');
        if (valueImport.test(text)) offenders.push(`${path.relative(process.cwd(), file)} → ${lib}`);
      }
    }
    assert.deepEqual(offenders, [], 'use src/main/lazy-libs.ts or a dynamic import instead');
  });

  it('the Word exporters are loaded when an export starts, not at start', () => {
    const offenders = mainSources(path.resolve('src/main'))
      .filter(file => /^import (?!type )[^;]*from '[./]*(services\/)?(manuscript-export\.service|notes-docx)';/m.test(fs.readFileSync(file, 'utf8')))
      .map(file => path.relative(process.cwd(), file));
    assert.deepEqual(offenders, []);
  });

  it('the lazy wrappers behave like the libraries', () => {
    const { document } = parseHTML('<p id="a">نص <b>bold</b></p>');
    assert.equal(document.getElementById('a')?.textContent, 'نص bold');
    const xml = new DOMParser().parseFromString('<root><item>x</item></root>', 'text/xml');
    assert.equal(xml.querySelector('item')?.textContent, 'x');
    const feed = extractFromXml('<rss version="2.0"><channel><title>T</title><item><title>One</title><link>https://example.org/1</link></item></channel></rss>');
    assert.equal(feed.title, 'T');
    assert.equal(feed.entries?.[0]?.title, 'One');
  });
});

describe('isPartitionSession (KEY-740)', () => {
  const fake = (storagePath: string | null) => ({ storagePath }) as unknown as Electron.Session;
  it('matches a persistent partition by its folder', () => {
    const dir = path.join('C:', 'Users', 'x', 'AppData', 'Roaming', 'baglib', 'Partitions', 'baglib-feed');
    assert.equal(isPartitionSession(fake(dir), 'persist:baglib-feed'), true);
    assert.equal(isPartitionSession(fake(dir), 'persist:baglib-feed-clean'), false);
    assert.equal(isPartitionSession(fake(dir), 'persist:coursera'), false);
  });
  it('never matches the default session, an in-memory partition or a missing session', () => {
    assert.equal(isPartitionSession(fake(path.join('C:', 'baglib')), 'persist:baglib'), false);
    assert.equal(isPartitionSession(fake(null), 'persist:baglib-feed'), false);
    assert.equal(isPartitionSession(fake(path.join('C:', 'Partitions', 'temp')), 'temp'), false);
    assert.equal(isPartitionSession(null, 'persist:baglib-feed'), false);
  });
});

describe("Today's card cache (KEY-740)", () => {
  const store = new Map<string, string>();
  const localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  };
  (globalThis as { window?: unknown }).window ??= {};
  Object.assign((globalThis as unknown as { window: Record<string, unknown> }).window, { localStorage });

  it('returns a value only for the inputs it was saved with', () => {
    writeTodayCard('hadith', '2026-12-18|ar|1|0', { n: 1 });
    assert.deepEqual(readTodayCard('hadith', '2026-12-18|ar|1|0'), { n: 1 });
    assert.equal(readTodayCard('hadith', '2026-12-19|ar|1|0'), null);
    assert.deepEqual(readLastTodayCard('hadith'), { key: '2026-12-18|ar|1|0', value: { n: 1 } });
  });
  it('ignores damaged entries and can be cleared', () => {
    store.set('baglib.todayCard.v1.quran', '{not json');
    assert.equal(readTodayCard('quran', 'last'), null);
    writeTodayCard('quran', 'last', { page: 3 });
    clearTodayCard('quran');
    assert.equal(readLastTodayCard('quran'), null);
  });
});
