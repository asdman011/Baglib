import type Database from 'better-sqlite3';
import { arabicForms, renderingQuery } from '../../../shared/renderings';
import { eraRank, knownEra, type WordInPoetry, type WordVerse } from '../../../shared/word-history';
import { PhraseCounter, parsePhrase, phraseIndexQuery, textWords, validPhraseQuery, type PhraseQuery, type PhraseResult } from '../../../shared/phrase-search';
import { matchesStudyQuery } from '../../../shared/study-notes';
import { normalizeArabicForSearch, poetrySearchExcerpt, classifyPoetryLayout } from '../../../shared/poetry';
import type { PoetryQuery, PoetQuery, PoetrySummary, PoetryDetail } from '../../../shared/types/poetry';
import { MUALLAQAT } from '../../../shared/muallaqat';
export type { PoetryQuery } from '../../../shared/types/poetry';

const MAX_IDS = 300_000;

export function searchPoetry(database: Database.Database, input: PoetryQuery) {
  const limit = input.limit ?? 40, after = input.requestId ? 0 : input.after ?? 0, offset = input.offset ?? 0;
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000) throw new Error('invalid-poetry-query');
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger(after) || after < 0 || (input.language !== undefined && !['ar', 'en'].includes(input.language))) throw new Error('invalid-poetry-query');
  const conditions = ['p.id > ?'];
  const values: (number | string)[] = [after];
  // KEY-910: the indexes of the poems begin with the language, which nearly every poem shares. They hold the poems in the
  // order of their numbers only with a meter or a theme as well; for the language alone SQLite would read and sort them
  // all. The "+" keeps it from that: the poems are read in their order, and the reading ends with the page.
  const language = input.meter !== undefined || input.theme !== undefined ? 'p.language' : '+p.language';
  const filters = [[input.language ?? 'ar', language], [input.poetId, 'p.poet_id'], [input.meter, 'p.meter'], [input.theme, 'p.theme'], [input.variant, 'p.language_variant']] as const;
  for (const [value, column] of filters) {
    if (value === undefined) continue;
    if (typeof value === 'string' && value.length > 300) throw new Error('invalid-poetry-query');
    if (typeof value === 'number' && (!Number.isSafeInteger(value) || value < 1)) throw new Error('invalid-poetry-query');
    conditions.push(`${column} = ?`); values.push(value);
  }
  // Of the poets first, whose poems an index names: a place with a single poem is found without reading them all.
  for (const [value, column] of [[input.era, 'era'], [input.location, 'location']] as const) {
    if (value === undefined) continue;
    if (typeof value !== 'string' || value.length > 300) throw new Error('invalid-poetry-query');
    conditions.push(`p.id IN (SELECT id FROM poems WHERE poet_id IN (SELECT id FROM poets WHERE ${column} = ?))`); values.push(value);
  }
  if (input.ids !== undefined) {
    if (!Array.isArray(input.ids) || input.ids.length > MAX_IDS || !input.ids.every(id => Number.isSafeInteger(id) && id > 0)) throw new Error('invalid-poetry-query');
    conditions.push('p.id IN (SELECT value FROM json_each(?))'); values.push(JSON.stringify(input.ids));
  }
  if (input.collection !== undefined) {
    if (input.collection !== 'muallaqat') throw new Error('invalid-poetry-query');
    // The poet first: that has an index, the page of the poem has none.
    const list = MUALLAQAT.map(() => '?').join(',');
    conditions.push(`p.poet_id IN (SELECT id FROM poets WHERE slug IN (${list}))`, `p.source_url IN (${list})`);
    values.push(...MUALLAQAT.map(entry => entry.poet), ...MUALLAQAT.map(entry => entry.poem));
  }
  const query = input.query ?? '';
  if (typeof query !== 'string' || query.length > 500) throw new Error('invalid-poetry-query');
  const tokens = normalizeArabicForSearch(query).split(/\s+/u).filter(Boolean);
  if (tokens.length > 32) throw new Error('invalid-poetry-query');
  const ranked = !!input.requestId && tokens.length > 0;
  if (tokens.length) {
    conditions.push(ranked ? 'poems_fts MATCH ?' : 'p.id IN (SELECT rowid FROM poems_fts WHERE poems_fts MATCH ?)');
    values.push(tokens.map(token => `"${token.replace(/"/gu, '""')}"`).join(' AND '));
  }
  const statement = database.prepare(`SELECT p.id, p.title, p.language, p.layout_type AS layoutType, p.meter, p.theme,
    p.verse_count AS verseCount, a.id AS poetId, a.name AS poetName${input.collection ? ', p.source_url AS sourceUrl' : ''}${tokens.length ? ', p.verses_json AS versesJson' : ''}
    FROM poems p JOIN poets a ON a.id=p.poet_id ${ranked ? 'JOIN poems_fts ON poems_fts.rowid=p.id' : ''} WHERE ${conditions.join(' AND ')} ORDER BY ${ranked ? 'bm25(poems_fts,10,3,1),p.id' : 'p.id'} LIMIT ? OFFSET ?`);
  type Row = PoetrySummary & { versesJson?: string; sourceUrl?: string };
  const place = (row: Row) => MUALLAQAT.findIndex(entry => entry.poem === row.sourceUrl);
  let rows = statement.all(...values, limit + 1, ranked ? offset : 0) as Row[];
  if (input.collection && !ranked) rows.sort((a, b) => place(a) - place(b));
  let next = rows.length > limit ? rows[limit - 1].id : null;
  if (ranked) {
    // Verify only bounded ranked batches. The immutable index folds taa marbuta/haa.
    const verified: Row[] = []; let cursor = offset; next = null;
    outer: while (rows.length) {
      for (const [index, row] of rows.entries()) {
        cursor++;
        let lines: unknown = []; try { lines = JSON.parse(row.versesJson || '[]'); } catch { /* optional text */ }
        if (!matchesStudyQuery([row.title, row.poetName, ...(Array.isArray(lines) ? lines.filter(line => typeof line === 'string') : [])].join(' '), query)) continue;
        verified.push(row);
        if (verified.length === limit) {
          next = index < rows.length - 1 || rows.length === limit + 1 ? cursor : null;
          break outer;
        }
      }
      if (rows.length < limit + 1) break;
      rows = statement.all(...values, limit + 1, cursor) as Row[];
    }
    rows = verified;
  }
  const items = rows.slice(0, limit).map(({ versesJson, ...summary }) => {
    if (!versesJson) return summary;
    const parsed: unknown = JSON.parse(versesJson);
    const verses = Array.isArray(parsed) && parsed.every(value => typeof value === 'string') ? parsed as string[] : [];
    const layoutType = summary.layoutType === 'bayt' && verses.length % 2 === 0 ? classifyPoetryLayout(summary.language, summary.meter, verses) : summary.layoutType;
    return { ...summary, layoutType, match: poetrySearchExcerpt(verses, layoutType, query) };
  });
  return { items, next };
}

const PHRASE_TIME = 8000;
/** KEY-531: a phrase within a verse (its two halves read as one). Reads for PHRASE_TIME at most. */
export function poetryPhrase(database: Database.Database, query: PhraseQuery): PhraseResult {
  const slots = validPhraseQuery(query) ? parsePhrase(query.text) : null;
  if (!slots) throw new Error('invalid-poetry-query');
  const ids = database.prepare('SELECT rowid AS id FROM poems_fts WHERE poems_fts MATCH ? ORDER BY rowid').all(`{search_text_normalized}: (${phraseIndexQuery(slots, word => normalizeArabicForSearch(word).replace(/['’]/gu, ' '), true)})`) as { id: number }[];
  const read = database.prepare('SELECT p.id,p.title,p.language,p.layout_type AS layout,p.meter,p.verses_json AS verses,a.name,a.era FROM poems p JOIN poets a ON a.id=p.poet_id WHERE p.id=? AND p.language=?');
  const counter = new PhraseCounter(slots);
  const until = Date.now() + PHRASE_TIME;
  let partial = false;
  for (const { id } of ids) {
    if (Date.now() > until) { partial = true; break; }
    const row = read.get(id, query.language) as { title: string; language: PoetryDetail['language']; layout: string; meter: string | null; verses: string; name: string; era: string | null } | undefined;
    if (!row) continue;
    const found = poemStep(row);
    if (!found) continue;
    const { lines, size: step } = found;
    for (let from = 0; from < lines.length; from += step) {
      const text = lines.slice(from, from + step).join('  ').trim();
      counter.add(text, textWords(text), { target: `poetry:ashaar:${id}:${from}:${Math.min(lines.length, from + step) - 1}`, place: row.era ?? '', note: [row.name, row.title].filter(Boolean).join(' — ') });
    }
  }
  return counter.result(partial);
}

/** KEY-534: how many poems of each era have an Arabic word, and verses of the earliest. */
export function poetryWord(database: Database.Database, word: unknown): WordInPoetry {
  const query = typeof word === 'string' ? renderingQuery(word) : null;
  if (query?.language !== 'ar') throw new Error('invalid-poetry-query');
  const forms = new Set(arabicForms(query.text));
  const match = `{search_text_normalized}: (${[...new Set([...forms].map(form => normalizeArabicForSearch(form)))].map(form => `"${form.replace(/"/gu, '""')}"`).join(' OR ')})`;
  const counts = database.prepare("SELECT a.era,count(*) AS poems FROM poems_fts f JOIN poems p ON p.id=f.rowid JOIN poets a ON a.id=p.poet_id WHERE poems_fts MATCH ? AND p.language='ar' GROUP BY a.era").all(match) as { era: string | null; poems: number }[];
  const eras = counts.filter((row): row is { era: string; poems: number } => knownEra(row.era)).sort((a, b) => eraRank(a.era) - eraRank(b.era) || b.poems - a.poems);
  const undated = counts.filter(row => !knownEra(row.era)).reduce((sum, row) => sum + row.poems, 0);
  if (!eras.length) return { eras, undated, earliest: null };
  const first = eras[0].era;
  const rows = database.prepare("SELECT p.id,p.title,p.language,p.layout_type AS layout,p.meter,p.verses_json AS verses,a.name FROM poems_fts f JOIN poems p ON p.id=f.rowid JOIN poets a ON a.id=p.poet_id WHERE poems_fts MATCH ? AND p.language='ar' AND a.era=? ORDER BY p.id LIMIT 60").all(match, first) as { id: number; title: string; language: PoetryDetail['language']; layout: string; meter: string | null; verses: string; name: string }[];
  const verses: WordVerse[] = [];
  for (const row of rows) {
    if (verses.length === 5) break;
    const step = poemStep(row);
    if (!step) continue;
    for (let from = 0; from < step.lines.length; from += step.size) {
      const text = step.lines.slice(from, from + step.size).join('  ').trim();
      const hit = textWords(text).find(item => forms.has(item.forms[0]));
      if (!hit) continue;
      verses.push({ target: `poetry:ashaar:${row.id}:${from}:${Math.min(step.lines.length, from + step.size) - 1}`, text, from: hit.from, to: hit.to, poet: row.name, title: row.title });
      break;
    }
  }
  return { eras, undated, earliest: { era: first, verses } };
}

function poemStep(row: { verses: string; layout: string; language: PoetryDetail['language']; meter: string | null }): { lines: string[]; size: number } | null {
  let lines: unknown; try { lines = JSON.parse(row.verses); } catch { return null; }
  if (!Array.isArray(lines) || !lines.every(line => typeof line === 'string')) return null;
  const layout = row.layout === 'bayt' && lines.length % 2 === 0 ? classifyPoetryLayout(row.language, row.meter, lines as string[]) : row.layout;
  return { lines: lines as string[], size: layout === 'bayt' ? 2 : 1 };
}

export function poetryDetail(database: Database.Database, id: number) {
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('invalid-poetry-query');
  const poem = database.prepare(`SELECT p.*, a.name AS poet_name, a.era AS poet_era, a.bio AS poet_bio,
    a.location AS poet_location, a.external_url AS poet_url FROM poems p JOIN poets a ON a.id=p.poet_id WHERE p.id=?`).get(id) as PoetryDetail | undefined;
  if (!poem) return null;
  const verses: unknown = JSON.parse(poem.verses_json);
  if (poem.layout_type === 'bayt' && Array.isArray(verses) && verses.length % 2 === 0 && verses.every(value => typeof value === 'string')) return { ...poem, layout_type: classifyPoetryLayout(poem.language, poem.meter, verses) };
  return poem;
}

export function poetryFacets(database: Database.Database, language: unknown = 'ar') {
  if (language !== 'ar' && language !== 'en') throw new Error('invalid-poetry-query');
  const values = (table: string, column: string) => (database.prepare(`SELECT DISTINCT ${column} AS value FROM ${table} WHERE language = ? AND ${column} IS NOT NULL AND ${column} != '' ORDER BY ${column} LIMIT 300`).all(language) as { value: string }[]).map(row => row.value);
  return {
    languages: database.prepare('SELECT language,COUNT(*) AS count FROM poems GROUP BY language').all(),
    eras: values('poets', 'era'), meters: values('poems', 'meter'), themes: values('poems', 'theme'), locations: values('poets', 'location'),
  };
}

/** Kept out of poetryFacets: this column has no index, so it scans every poem (seconds on a cold start). */
export function poetryVariants(database: Database.Database): string[] {
  return (database.prepare("SELECT DISTINCT language_variant AS value FROM poems WHERE language_variant IS NOT NULL AND language_variant NOT IN ('', '-') ORDER BY language_variant LIMIT 300").all() as { value: string }[]).map(row => row.value);
}

export function searchPoets(database: Database.Database, input: PoetQuery) {
  const offset = input.offset ?? 0;
  if (!['ar', 'en'].includes(input.language) || !Number.isSafeInteger(offset) || offset < 0 || offset > 1000000 || typeof (input.query ?? '') !== 'string' || (input.query?.length ?? 0) > 300) throw new Error('invalid-poetry-query');
  const where = ['language = ?'];
  const values: (string | number)[] = [input.language];
  const query = normalizeArabicForSearch(input.query || '');
  if (query) { where.push('instr(name_normalized, ?) > 0'); values.push(query); }
  if (input.era !== undefined) {
    if (typeof input.era !== 'string' || input.era.length > 300) throw new Error('invalid-poetry-query');
    where.push('era = ?'); values.push(input.era);
  }
  if (input.location !== undefined) {
    if (typeof input.location !== 'string' || input.location.length > 300) throw new Error('invalid-poetry-query');
    where.push('location = ?'); values.push(input.location);
  }
  const clause = where.join(' AND ');
  const total = (database.prepare(`SELECT COUNT(*) AS n FROM poets WHERE ${clause}`).get(...values) as { n: number }).n;
  const items = database.prepare(`SELECT id,name,era,location,poem_count AS poemCount FROM poets WHERE ${clause} ORDER BY (name_normalized = ?) DESC,name_normalized,id LIMIT 40 OFFSET ?`).all(...values, query, offset);
  return { items, total, offset };
}
