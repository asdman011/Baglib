import Database from 'better-sqlite3';
import { existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import type { SunnahStatistics, SunnahCatalog, SunnahChapter, SunnahCollectionId, SunnahExplanation, SunnahFieldSource, SunnahGradingJudgment, SunnahHadith, SunnahLanguage, SunnahMergedResearch, SunnahNarrator, SunnahNarratorLink, SunnahResearch, SunnahResearchNode, SunnahResearchQuery, SunnahSearchHit, SunnahVariantText } from '../../../shared/types/sunnah';
import { arabicForms, englishForms, type HadithPair, type HadithPairs, type RenderingQuery } from '../../../shared/renderings';
import { narratorPath, narratorRelation, plausibleEdge, plausibleShared, type NarratorConnection, type NarratorPerson, type NarratorStep, type Neighbours } from '../../../shared/narrator-path';
import { excerpt, PhraseCounter, parsePhrase, phraseIndexQuery, textWords, type PhraseQuery, type PhraseResult } from '../../../shared/phrase-search';
import { normalizeArabicText } from '../../../shared/utils/text-normalizer';
import { standsInRow } from '../../../shared/ayah-in-hadith';

const collections: Record<string, SunnahCollectionId> = { Bukhari: 'Bukhari', Muslim: 'Muslim', AbuDaud: 'AbuDaud', Tirmidhi: 'Tirmizi', Nesai: 'Nesai', IbnMajah: 'IbnMaja', MuwattaMalik: 'MuwattaMalik', MusnadAhmad: 'MusnadAhmad', SunanDarimi: 'SunanDarimi', Nawawi40: 'Nawawi40', Qudsi40: 'Qudsi40', Dehlawi40: 'Dehlawi40', HadeethEnc: 'HadeethEnc', SourceOnly: 'SourceOnly', ReviewQueue: 'ReviewQueue' };
type Row = Record<string, string | number | null>;
const PHRASE_TIME = 8000;
const PAIRS_TIME = 5000;
const cut = (text: string) => text.length > 420 ? text.slice(0, text.lastIndexOf(' ', 420)) + ' …' : text;
const chapterExpr = 'CAST(COALESCE(NULLIF(Chapter_Number,\'\'),\'0\') AS INTEGER)';
const baseColumns = 'id,book_key,Chapter_Number,Chapter_Arabic,Chapter_English,Section_Number,Section_Arabic,Section_English,Hadith_number,Arabic_Hadith,Arabic_Isnad,Arabic_Matn,English_Hadith,English_Isnad,English_Matn,Arabic_Comment,Arabic_Grade,English_Grade';
function value(value: Row[string]): string { return value == null || /^\s*(nan|null|none)?\s*$/i.test(String(value)) ? '' : String(value); }
/** The rijal source uses a lone hyphen for "nothing recorded". */
function detail(field: Row[string]): string { const text = value(field).trim(); return text === '-' ? '' : text; }
const narratorLinkLimit = 40;
function num(field: Row[string]): string { return value(field).replace(/\.0+$/, ''); }
const supportedMergeSchema = 1;
const blanketGradeCollections = new Set(['Bukhari', 'Muslim']);
// A variant covers only part of the corpus row when the row holds several reports.
const partialRelations = new Set(['corpus_extends_source', 'corpus_contains_report']);
const variantQuery = `SELECT c.source_key,c.relation,c.full_score,c.english_similarity,r.config,r.text,s.license,s.attribution
  FROM hadith_crosswalk c JOIN quranlab_records r ON r.source_key=c.source_key AND r.language='en' JOIN source_registry s ON s.source_id='ql:'||r.config
  WHERE c.hadith_id=? AND c.decision='verified_match' AND c.collection<>'hadeethenc' ORDER BY c.crosswalk_id`;

/** Read-only adapter over the existing derived corpus. Never opens baglib.db. */
export class SunnahResearchCorpus {
  private db: Database.Database;
  private hasIsnadFts = false;
  private hasRootWords = false;
  private merged = false;
  private hasSourceBooks = false;
  /** KEY-740: where each chapter's rows lie (first and last id), so a chapter is read without reading its whole book. */
  private chapterRanges = new Map<string, [number, number]>();
  /** KEY-740: ids run 1..N with no gaps, so the row at a given position is the one with id position+1. */
  private denseIds = false;
  private stats?: Promise<SunnahStatistics>;
  readonly catalog: SunnahCatalog;
  /** `summaries` may come from {@link readChapterSummaries} run elsewhere (KEY-602: off the main process). */
  constructor(filename: string, summaries?: ChapterSummaryRow[]) {
    this.db = new Database(filename, { readonly: true, fileMustExist: true });
    try {
      this.db.pragma('query_only = ON');
      try {
        const ftsCols = (this.db.prepare('PRAGMA table_info(hadiths_fts)').all() as { name: string }[]).map(r => r.name);
        this.hasIsnadFts = ftsCols.includes('Arabic_Isnad_Norm');
      } catch { this.hasIsnadFts = false; }
      const fields = this.db.pragma('table_info(hadiths)') as { name: string }[];
      for (const field of ['Arabic_Tafseel', 'Itqan_Narrator_Chain_JSON', 'Itqan_Quran_Root_Links_JSON']) {
        if (!fields.some(item => item.name === field)) throw new Error('Not a master Sunnah corpus');
      }
      // A corpus attached by the user may predate the matched-word column.
      this.hasRootWords = (this.db.pragma('table_info(quran_hadith_root_bridge)') as { name: string }[]).some(item => item.name === 'matched_words_json');
      summaries ??= readChapterSummaries(this.db);
      // Cheap: a lone MIN or MAX reads one end of the rowid tree (both in one query would scan the table), and the
      // chapter counts add up to the row count.
      const bounds = {
        low: (this.db.prepare('SELECT MIN(id) AS v FROM hadiths').get() as { v: number | null }).v,
        high: (this.db.prepare('SELECT MAX(id) AS v FROM hadiths').get() as { v: number | null }).v,
      };
      const total = summaries.reduce((sum, row) => sum + Number(row.count || 0), 0);
      this.denseIds = bounds.low === 1 && bounds.high === total;
      for (const row of summaries) {
        const first = Number(row.first_id), last = Number(row.last_id);
        if (Number.isSafeInteger(first) && Number.isSafeInteger(last) && first <= last) this.chapterRanges.set(`${row.book_key}|${Number(row.chapter)}`, [first, last]);
      }
      const info = statSync(filename);
      const fingerprint = createHash('sha256').update(JSON.stringify([info.size, info.mtimeMs, summaries])).digest('hex');
      this.catalog = { version: 1, sha256: fingerprint, importedAt: info.mtime.toISOString(), hadithCount: 0, research: true, collections: [] };
      for (const [key, id] of Object.entries(collections)) {
        const chapters = summaries.filter(row => row.book_key === key).map(row => ({ number: Number(row.chapter), title: { ar: value(row.Chapter_Arabic), en: value(row.Chapter_English) }, hadithCount: Number(row.count) }));
        if (!chapters.length) continue;
        const hadithCount = chapters.reduce((sum, chapter) => sum + chapter.hadithCount, 0);
        this.catalog.collections.push({ id, chapters, hadithCount });
        this.catalog.hadithCount += hadithCount;
      }
      if (!this.catalog.hadithCount) throw new Error('Empty master Sunnah corpus');
      // Merged tables are additive, so an unknown schema still reads as the base corpus.
      if (this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='merge_metadata'").get()) {
        const meta = Object.fromEntries((this.db.prepare('SELECT key,value FROM merge_metadata').all() as { key: string; value: string }[]).map(row => [row.key, row.value]));
        if (meta.schema_kind === 'baglib-sunnah-merged' && Number(meta.merge_schema_version) === supportedMergeSchema) {
          this.merged = true;
          this.hasSourceBooks = Boolean(this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='source_book_rows'").get());
          this.catalog.merged = { schemaVersion: supportedMergeSchema, revision: meta.quranlab_revision };
        }
      }
    } catch (error) { this.db.close(); throw error; }
  }
  close(): void { this.db.close(); }
  private variants(id: number): Row[] { return this.db.prepare(variantQuery).all(id) as Row[]; }
  private key(collection: SunnahCollectionId): string {
    const key = Object.keys(collections).find(key => collections[key] === collection);
    if (!key) throw new Error('Invalid collection');
    return key;
  }
  private record(row: Row, position?: number): SunnahHadith {
    const collection = collections[String(row.book_key)];
    const chapter = Number(row.Chapter_Number || 0);
    // Preserve original six-book chapter/row identities used by notes and links.
    // Counted from the chapter's first row: from the first of the book it reads the whole book for every hadith found (KEY-900).
    const first = this.chapterRanges.get(`${row.book_key}|${chapter}`)?.[0] ?? 0;
    const ordinal = position ?? (this.db.prepare(`SELECT COUNT(*) AS n FROM hadiths NOT INDEXED WHERE book_key=? AND ${chapterExpr}=? AND id BETWEEN ? AND ?`).get(row.book_key, chapter, first, row.id) as { n: number }).n;
    const hadith: SunnahHadith = { id: `${collection}:${chapter}:${ordinal}`, researchId: Number(row.id), number: num(row.Hadith_number),
      section: { number: num(row.Section_Number), title: { ar: value(row.Section_Arabic), en: value(row.Section_English) } },
      text: { ar: { full: value(row.Arabic_Hadith), isnad: value(row.Arabic_Isnad), matn: value(row.Arabic_Matn) }, en: { full: value(row.English_Hadith), isnad: value(row.English_Isnad), matn: value(row.English_Matn) } },
      comment: value(row.Arabic_Comment), grade: { ar: value(row.Arabic_Grade), en: value(row.English_Grade) } };
    if (!this.merged) return hadith;
    if (this.hasSourceBooks && Number(row.id) > 0) {
      const place = this.db.prepare('SELECT kind,source_collection FROM source_book_rows WHERE hadith_id=?').get(row.id) as Row | undefined;
      if (place) hadith.sourceBook = { kind: String(place.kind) as NonNullable<SunnahHadith['sourceBook']>['kind'], collection: String(place.source_collection) };
    }
    const summary = this.db.prepare("SELECT judgment_count,wording_differs,opposed,unresolved_count FROM hadith_grading_summary WHERE hadith_id=? AND display_policy='details'").get(row.id) as Row | undefined;
    if (summary && !blanketGradeCollections.has(String(row.book_key))) hadith.gradingSummary = { count: Number(summary.judgment_count), opposed: Boolean(summary.opposed), wordingDiffers: Boolean(summary.wording_differs), unresolved: Number(summary.unresolved_count) };
    if (!hadith.text.en.full && !hadith.text.en.matn) {
      const variants = this.variants(Number(row.id));
      if (variants.length) {
        hadith.text.en = { full: variants.map(item => value(item.text)).join('\n\n'), isnad: '', matn: '' };
        hadith.translation = { config: String(variants[0].config), partial: variants.some(item => partialRelations.has(String(item.relation))) };
      }
    }
    return hadith;
  }
  chapter(collection: SunnahCollectionId, number: number): SunnahChapter {
    if (!Number.isSafeInteger(number) || number < 0) throw new Error('Invalid chapter');
    const summary = this.catalog.collections.find(item => item.id === collection)?.chapters.find(item => item.number === number);
    if (!summary) throw new Error('Missing chapter');
    // KEY-740: with the chapter's id range known, read only that stretch of the table (NOT INDEXED keeps SQLite on the
    // rowid range; the book index would read every row of the book: 9.9 s cold for a 41-hadith chapter). The book and
    // chapter filters stay, so the rows are the same either way.
    const key = this.key(collection);
    const range = this.chapterRanges.get(`${key}|${number}`);
    const rows = (range
      ? this.db.prepare(`SELECT ${baseColumns} FROM hadiths NOT INDEXED WHERE id BETWEEN ? AND ? AND book_key=? AND ${chapterExpr}=? ORDER BY id`).all(range[0], range[1], key, number)
      : this.db.prepare(`SELECT ${baseColumns} FROM hadiths WHERE book_key=? AND ${chapterExpr}=? ORDER BY id`).all(key, number)) as Row[];
    return { ...summary, collection, hadiths: rows.map((row, index) => this.record(row, index + 1)) };
  }
  /** KEY-838: the study targets of hadiths by their number here; a number that is not here is left out. */
  places(ids: readonly number[]): Record<string, string> {
    const found: Record<string, string> = {}, read = this.db.prepare(`SELECT book_key,${chapterExpr} AS chapter FROM hadiths WHERE id=?`);
    for (const id of new Set(ids)) {
      const row = read.get(id) as Row | undefined, collection = row && collections[String(row.book_key)];
      if (!row || !collection) continue;
      const chapter = Number(row.chapter), first = this.chapterRanges.get(`${row.book_key}|${chapter}`)?.[0];
      // As in `chapter()`: only its own stretch of the table is read.
      const { n } = (first === undefined
        ? this.db.prepare(`SELECT COUNT(*) AS n FROM hadiths WHERE book_key=? AND ${chapterExpr}=? AND id<=?`).get(row.book_key, chapter, id)
        : this.db.prepare(`SELECT COUNT(*) AS n FROM hadiths NOT INDEXED WHERE id BETWEEN ? AND ? AND book_key=? AND ${chapterExpr}=?`).get(first, id, row.book_key, chapter)) as { n: number };
      found[id] = `sunnah:${collection}:${chapter}:${collection}:${chapter}:${n}`;
    }
    return found;
  }
  private hit(row: Row): SunnahSearchHit {
    const collection = collections[String(row.book_key)], number = Number(row.Chapter_Number || 0);
    const summary = this.catalog.collections.find(item => item.id === collection)!.chapters.find(item => item.number === number)!;
    return { chapter: { ...summary, collection }, hadith: this.record(row) };
  }
  /** The hadith rows hold full text, so a cold scan takes seconds: it yields between batches and runs once. */
  statistics(): Promise<SunnahStatistics> {
    return this.stats ??= this.computeStatistics().catch(error => { this.stats = undefined; throw error; });
  }
  private async computeStatistics(): Promise<SunnahStatistics> {
    const counts = new Map<SunnahCollectionId, { commentary: number; corroborated: number }>();
    const batch = this.db.prepare(`SELECT id,book_key,Arabic_Tafseel,Itqan_Corroborating_Hadiths_JSON AS corroborated FROM hadiths WHERE id>? ORDER BY id LIMIT 500`);
    for (let last = 0; ;) {
      const rows = batch.all(last) as Row[];
      if (!rows.length) break;
      for (const row of rows) {
        const id = collections[String(row.book_key)];
        const count = counts.get(id) ?? { commentary: 0, corroborated: 0 };
        if (value(row.Arabic_Tafseel)) count.commentary++;
        if (!['', '[]'].includes(value(row.corroborated))) count.corroborated++;
        counts.set(id, count);
      }
      last = Number(rows[rows.length - 1].id);
      await new Promise(resolve => setImmediate(resolve));
    }
    const total = (table: string) => (this.db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }).count;
    // A corpus made without the narrators (2026-12-27) has neither of their tables.
    const hasNarrators = Boolean(this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='rijal_narrators'").get());
    const narrators = !hasNarrators ? [] : this.db.prepare(`SELECT n.rijal_id AS id,r.primary_name_ar AS name,n.mentions FROM
      (SELECT rijal_id,COUNT(*) AS mentions FROM hadith_narrators WHERE rijal_id IS NOT NULL GROUP BY rijal_id ORDER BY mentions DESC LIMIT 20) n
      LEFT JOIN rijal_narrators r ON r.rijal_id=n.rijal_id ORDER BY n.mentions DESC`).all() as { id: string; name: string | null; mentions: number }[];
    return {
      collections: this.catalog.collections.map(item => ({ id: item.id, hadiths: item.hadithCount, chapters: item.chapters.length, commentary: counts.get(item.id)?.commentary ?? 0, corroborated: counts.get(item.id)?.corroborated ?? 0 })),
      totals: { hadiths: this.catalog.hadithCount, narratorProfiles: hasNarrators ? total('rijal_narrators') : 0, chainLinks: hasNarrators ? total('hadith_narrators') : 0, rootLinks: total('quran_hadith_root_bridge') },
      topNarrators: narrators.map(row => ({ id: String(row.id), name: row.name ?? String(row.id), mentions: row.mentions })),
    };
  }
  search(query: SunnahResearchQuery): SunnahSearchHit[] {
    if (!query || typeof query !== 'object') throw new Error('Invalid search');
    const limit = query.limit ?? 201, offset = query.offset ?? 0;
    if (!Number.isInteger(limit) || limit < 1 || limit > 201 || !Number.isSafeInteger(offset) || offset < 0 || offset > 100000) throw new Error('Invalid search bounds');
    if (query.inRow !== undefined) return this.inRow(query.inRow, limit, offset);
    const clauses: string[] = [], params: (string | number)[] = [];
    let exactTerms: string[] = [];
    let rankJoin = '';
    const isMatnOnly = query.isnadScope === 'matn_only';
    const conservative = (text: string) => normalizeArabicText(text, { normalizeTaaMarbuta: false, normalizeWawHamza: false, normalizeYaaHamza: false }).replace(/[^\p{L}\p{N}\s]/gu, ' ');
    if (query.text !== undefined) {
      if (typeof query.text !== 'string' || query.text.length > 500) throw new Error('Invalid search text');
      // Match the pipeline's temporary FTS normalization; canonical text is untouched.
      const terms = normalizeArabicText(query.text.replace(/[ؤئ]/g, 'ء')).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean).slice(0, 20);
      if (!terms.length) return [];
      if (/^\d+$/.test(query.text.trim())) {
        clauses.push('Hadith_number IN (?,?)'); params.push(query.text.trim(), query.text.trim() + '.0');
      } else {
        exactTerms = conservative(query.text).split(/\s+/).filter(Boolean);
        const match = terms.map(term => `"${term}"`).join(' AND ');
        const matnScope = isMatnOnly
          ? '{Chapter_Arabic Section_Arabic Arabic_Matn_Norm English_Hadith}'
          : '{Chapter_Arabic Section_Arabic Arabic_Matn_Norm Arabic_Tafseel_Norm English_Hadith}';
        if (query.requestId && !isMatnOnly) {
          if (this.hasIsnadFts) {
            rankJoin = `JOIN (SELECT rowid,MIN(score) AS score FROM (SELECT rowid,((rowid NOT IN (SELECT rowid FROM hadiths_fts WHERE hadiths_fts MATCH ?)) * 1000.0 + rank) AS score FROM hadiths_fts WHERE hadiths_fts MATCH ? ${this.merged ? 'UNION ALL SELECT rowid,rank AS score FROM variant_translation_fts WHERE variant_translation_fts MATCH ?' : ''}) GROUP BY rowid) ranked ON ranked.rowid=hadiths.id`;
            params.push(`${matnScope}: ${match}`, match); if (this.merged) params.push(match);
          } else {
            rankJoin = `JOIN (SELECT rowid,MIN(score) AS score FROM (SELECT rowid,rank AS score FROM hadiths_fts WHERE hadiths_fts MATCH ? ${this.merged ? 'UNION ALL SELECT rowid,rank AS score FROM variant_translation_fts WHERE variant_translation_fts MATCH ?' : ''}) GROUP BY rowid) ranked ON ranked.rowid=hadiths.id`;
            params.push(match); if (this.merged) params.push(match);
          }
        } else if (this.hasIsnadFts || isMatnOnly) {
          clauses.push('id IN (SELECT rowid FROM hadiths_fts WHERE hadiths_fts MATCH ?)');
          params.push(`${matnScope}: ${match}`);
        } else if (this.merged) {
          clauses.push('(id IN (SELECT rowid FROM hadiths_fts WHERE hadiths_fts MATCH ?) OR id IN (SELECT rowid FROM variant_translation_fts WHERE variant_translation_fts MATCH ?))');
          params.push(match, match);
        } else {
          clauses.push('id IN (SELECT rowid FROM hadiths_fts WHERE hadiths_fts MATCH ?)');
          params.push(match);
        }
      }
    }
    if (query.collection) { clauses.push('book_key=?'); params.push(this.key(query.collection)); }
    if (query.chapter !== undefined) {
      if (!Number.isSafeInteger(query.chapter) || query.chapter < 0) throw new Error('Invalid chapter');
      clauses.push(`${chapterExpr}=?`); params.push(query.chapter);
    }
    if (query.root !== undefined) {
      if (typeof query.root !== 'string' || query.root.length > 20) throw new Error('Invalid root');
      clauses.push('id IN (SELECT hadith_id FROM quran_hadith_root_bridge WHERE root_ar=?)'); params.push(query.root);
    }
    if (query.narratorId !== undefined) {
      if (typeof query.narratorId !== 'string' || !/^\d{1,20}$/.test(query.narratorId)) throw new Error('Invalid narrator');
      clauses.push('id IN (SELECT hadith_id FROM hadith_narrators WHERE rijal_id=?)'); params.push(query.narratorId);
    }
    if (!clauses.length && !rankJoin) return [];
    const statement = this.db.prepare(`SELECT ${baseColumns},Arabic_Tafseel FROM hadiths ${rankJoin} WHERE ${clauses.length ? clauses.join(' AND ') : '1=1'} ORDER BY ${rankJoin ? 'ranked.score,' : ''}id LIMIT ? OFFSET ?`);
    // The historical index folds taa marbuta/haa. Page over verified matches so
    // false positives cannot hide valid later matches or shift the next batch.
    const matches = (row: Row) => {
      if (!exactTerms.length) return true;
      const variants = this.merged && !value(row.English_Hadith) ? this.variants(Number(row.id)).map(item => item.text) : [];
      const includeIsnad = !isMatnOnly && Boolean(query.requestId && this.hasIsnadFts);
      const text = conservative([row.Arabic_Matn, ...(includeIsnad ? [row.Arabic_Isnad] : []), ...(!isMatnOnly ? [row.Arabic_Tafseel] : []), row.English_Hadith, row.Chapter_Arabic, row.Section_Arabic, ...variants].map(value).join(' '));
      return exactTerms.every(term => text.includes(term));
    };
    if (!query.requestId) return (statement.all(...params, limit, offset) as Row[]).filter(matches).map(row => this.hit(row));
    const selected: Row[] = []; let rawOffset = 0, skipped = 0;
    while (selected.length < limit) {
      const candidates = statement.all(...params, limit, rawOffset) as Row[];
      for (const row of candidates) {
        if (!matches(row)) continue;
        if (skipped++ < offset) continue;
        selected.push(row); if (selected.length === limit) break;
      }
      if (candidates.length < limit) break;
      rawOffset += candidates.length;
    }
    if (exactTerms.length > 1) {
      const normFull = conservative(query.text!);
      const isMatnMatch = (row: Row) => {
        const text = conservative([row.Arabic_Matn, row.Arabic_Tafseel, row.English_Hadith, row.Chapter_Arabic, row.Section_Arabic].map(value).join(' '));
        return exactTerms.every(term => text.includes(term));
      };
      const hasExactPhrase = (row: Row) => {
        const matn = conservative(value(row.Arabic_Matn));
        const eng = conservative(value(row.English_Hadith));
        return normFull.length >= 3 && (matn.includes(normFull) || eng.toLowerCase().includes(normFull.toLowerCase()));
      };
      selected.sort((a, b) => (Number(isMatnMatch(b)) - Number(isMatnMatch(a))) || (Number(hasExactPhrase(b)) - Number(hasExactPhrase(a))));
    }
    return selected.map(row => this.hit(row));
  }
  /** KEY-900 / KEY-925: hadiths whose text has one of these spellings, its words one after another, in the fixed order of the books. */
  private inRow(spellings: unknown, limit: number, offset = 0): SunnahSearchHit[] {
    if (!Array.isArray(spellings) || !spellings.length || spellings.length > 64 || !spellings.every(item => typeof item === 'string' && item.length <= 300)) throw new Error('Invalid search text');
    // The index folds more than spelling allows, so what it finds is compared with the text itself.
    const fold = (text: string) => normalizeArabicText(text.replace(/[ؤئ]/g, 'ء')).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/gu, ' ').trim();
    const phrases = [...new Set((spellings as string[]).map(fold))].filter(Boolean).map(phrase => `"${phrase}"`);
    if (!phrases.length) return [];
    const ids = this.db.prepare('SELECT rowid AS id FROM hadiths_fts WHERE hadiths_fts MATCH ? ORDER BY rowid').all(`{Arabic_Matn_Norm}: (${phrases.join(' OR ')})`) as { id: number }[];
    const read = this.db.prepare(`SELECT ${baseColumns},Arabic_Tafseel FROM hadiths WHERE id=?`), found: SunnahSearchHit[] = [];
    let skipped = 0;
    for (const { id } of ids) {
      const row = read.get(id) as Row | undefined;
      if (!row || !collections[String(row.book_key)] || !standsInRow(value(row.Arabic_Matn) || value(row.Arabic_Hadith), spellings as string[])) continue;
      if (skipped < offset) { skipped++; continue; }
      found.push(this.hit(row));
      if (found.length === limit) break;
    }
    return found;
  }
  /** KEY-531: a phrase in the texts of the hadiths (without their chains), or in their English. Reads for PHRASE_TIME at most. */
  phrase(query: PhraseQuery): PhraseResult {
    const slots = parsePhrase(query.text);
    if (!slots) throw new Error('Invalid search text');
    const arabic = query.language === 'ar';
    // The index has its own spelling, as in search(); what it finds is compared with the words as they are.
    const fold = (word: string) => normalizeArabicText(word.replace(/[ؤئ]/g, 'ء')).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').trim();
    const match = `{${arabic ? 'Arabic_Matn_Norm' : 'English_Hadith'}}: (${phraseIndexQuery(slots, arabic ? fold : word => word.replace(/['’]/gu, ' ').trim(), true)})`;
    const ids = this.db.prepare('SELECT rowid AS id FROM hadiths_fts WHERE hadiths_fts MATCH ? ORDER BY rowid').all(match) as { id: number }[];
    const read = this.db.prepare(`SELECT id,book_key,${chapterExpr} AS chapter,Hadith_number,${arabic ? 'Arabic_Matn AS matn,Arabic_Hadith AS full' : 'English_Matn AS matn,English_Hadith AS full'} FROM hadiths WHERE id=?`);
    const counter = new PhraseCounter(slots);
    const until = Date.now() + PHRASE_TIME;
    let partial = false;
    for (const { id } of ids) {
      if (Date.now() > until) { partial = true; break; }
      const row = read.get(id) as Row | undefined;
      const collection = row && collections[String(row.book_key)];
      if (!row || !collection) continue;
      const text = (value(row.matn) || value(row.full)).replace(/<[^>]*>/gu, ' ').replace(/\s+/gu, ' ').trim();
      const target = () => `sunnah:${collection}:${row.chapter}:${collection}:${row.chapter}:${(this.db.prepare(`SELECT COUNT(*) AS n FROM hadiths WHERE book_key=? AND ${chapterExpr}=? AND id<=?`).get(row.book_key, row.chapter, id) as { n: number }).n}`;
      counter.add(text, textWords(text), { target, place: collection, note: num(row.Hadith_number) });
    }
    return counter.result(partial);
  }
  /** KEY-533: short hadiths with the word, beside their English. The shortest of what is read in a few seconds. */
  pairs(query: RenderingQuery): HadithPairs {
    const arabic = query.language === 'ar';
    const forms = new Set(arabic ? arabicForms(query.text) : englishForms(query.text));
    const fold = (word: string) => arabic ? normalizeArabicText(word.replace(/[ؤئ]/g, 'ء')).toLowerCase() : word.replace(/['’-]/gu, ' ').trim();
    const match = `{${arabic ? 'Arabic_Matn_Norm' : 'English_Hadith'}}: (${[...new Set([...forms].map(fold))].filter(Boolean).map(form => `"${form.replace(/"/gu, '""')}"`).join(' OR ')})`;
    const ids = this.db.prepare('SELECT rowid AS id FROM hadiths_fts WHERE hadiths_fts MATCH ? ORDER BY rowid').all(match) as { id: number }[];
    const read = this.db.prepare(`SELECT id,book_key,${chapterExpr} AS chapter,Hadith_number,Arabic_Matn,English_Matn,English_Hadith FROM hadiths WHERE id=?`);
    const until = Date.now() + PAIRS_TIME;
    const found: (Omit<HadithPair, 'target'> & { id: number; key: string; chapter: number; size: number })[] = [];
    let total = 0, partial = false;
    for (const { id } of ids) {
      if (Date.now() > until) { partial = true; break; }
      const row = read.get(id) as Row | undefined;
      const collection = row && collections[String(row.book_key)];
      if (!row || !collection) continue;
      const clean = (field: Row[string]) => value(field).replace(/<[^>]*>/gu, ' ').replace(/\s+/gu, ' ').trim();
      const text = clean(row.Arabic_Matn), translation = clean(row.English_Matn) || clean(row.English_Hadith);
      if (!text || !translation) continue;
      const hit = textWords(arabic ? text : translation).find(word => forms.has(word.forms[0]));
      if (!hit) continue;
      total++;
      const own = excerpt(arabic ? text : translation, hit.from, hit.to);
      const other = (arabic ? translation : text);
      found.push({ id, key: String(row.book_key), chapter: Number(row.chapter), size: text.length + translation.length, collection, number: num(row.Hadith_number),
        ...(arabic ? { text: own.text, from: own.from, to: own.to, translation: other, tFrom: 0, tTo: 0 } : { text: other, from: 0, to: 0, translation: own.text, tFrom: own.from, tTo: own.to }) });
      if (found.length > 400) { found.sort((a, b) => a.size - b.size); found.length = 40; }
    }
    found.sort((a, b) => a.size - b.size || a.id - b.id);
    const texts = new Set<string>();
    const pairs = found.filter(item => { const key = item.text + item.translation; if (texts.has(key)) return false; texts.add(key); return true; }).slice(0, 8).map(({ id, key, chapter, size: _size, ...pair }) => ({ ...pair,
      text: cut(pair.text), translation: cut(pair.translation),
      target: `sunnah:${pair.collection}:${chapter}:${pair.collection}:${chapter}:${(this.db.prepare(`SELECT COUNT(*) AS n FROM hadiths WHERE book_key=? AND ${chapterExpr}=? AND id<=?`).get(key, chapter, id) as { n: number }).n}` }));
    return { total, pairs, partial };
  }
  findHadithByNumber(collection: SunnahCollectionId, hadithNumber: string): { chapter: number; hadith: SunnahHadith } | null {
    const bookKey = Object.keys(collections).find(k => collections[k] === collection);
    if (!bookKey) return null;
    const clean = hadithNumber.trim();
    if (!clean) return null;
    const row = this.db.prepare(
      `SELECT ${baseColumns} FROM hadiths WHERE book_key = ? AND (Hadith_number = ? OR Hadith_number = ?) ORDER BY id LIMIT 1`
    ).get(bookKey, clean, `${clean}.0`) as Row | undefined;
    if (!row) return null;
    const chapter = Number(row.Chapter_Number || 0);
    return { chapter, hadith: this.record(row) };
  }
  research(id: number): SunnahResearch {
    if (!Number.isSafeInteger(id) || id < 1) throw new Error('Invalid hadith identity');
    const row = this.db.prepare('SELECT * FROM hadiths WHERE id=?').get(id) as Row | undefined;
    if (!row) throw new Error('Missing hadith');
    const links = JSON.parse(value(row.Itqan_Corroborating_Hadiths_JSON) || '[]') as { book: string; hadith_number: string; output_row_index?: number; similarity?: number }[];
    const related: SunnahSearchHit[] = [];
    for (const link of links.slice(0, 5)) {
      // Repeated edition references stay distinct; output row index is the identity.
      // KEY-740: OFFSET walks every row before it (3.2 s cold on the main process for one hadith's links); with gapless
      // ids the same row is a direct lookup. The book and number check below stays either way.
      const target = link.output_row_index === undefined ? undefined : (this.denseIds
        ? this.db.prepare(`SELECT ${baseColumns} FROM hadiths WHERE id=?`).get(link.output_row_index + 1)
        : this.db.prepare(`SELECT ${baseColumns} FROM hadiths ORDER BY id LIMIT 1 OFFSET ?`).get(link.output_row_index)) as Row | undefined;
      if (target && target.book_key === link.book && String(target.Hadith_number) === String(link.hadith_number)) related.push({ ...this.hit(target), similarity: link.similarity });
    }
    // Review records point at their candidates; those rows are never changed by the link.
    if (this.hasSourceBooks) {
      const place = this.db.prepare("SELECT candidates_json FROM source_book_rows WHERE hadith_id=? AND kind='review'").get(id) as Row | undefined;
      for (const candidate of (JSON.parse(value(place?.candidates_json ?? null) || '[]') as number[]).slice(0, 5)) {
        const target = this.db.prepare(`SELECT ${baseColumns} FROM hadiths WHERE id=?`).get(candidate) as Row | undefined;
        if (target) related.push(this.hit(target));
      }
    }
    const rootWords: Record<string, string[]> = {};
    if (this.hasRootWords) for (const entry of this.db.prepare('SELECT root_ar,matched_words_json FROM quran_hadith_root_bridge WHERE hadith_id=?').all(id) as { root_ar: string; matched_words_json: string }[]) rootWords[entry.root_ar] = JSON.parse(entry.matched_words_json) as string[];
    return { commentary: value(row.Arabic_Tafseel), title: value(row.Commentary_Book_Title), author: value(row.Commentary_Author), reference: value(row.Source_Row_Reference), volume: value(row.Shamela_Volume), page: value(row.Shamela_Page), sourceUrl: value(row.Commentary_Shamela_URL), matnUrl: value(row.Matn_Shamela_URL), method: value(row.Tafseel_Match_Method), score: Number(row.Tafseel_Match_Score), nodes: JSON.parse(value(row.Itqan_Narrator_Chain_JSON) || '[]') as SunnahResearchNode[], roots: JSON.parse(value(row.Itqan_Quran_Root_Links_JSON) || '[]') as string[], rootWords, ayahs: JSON.parse(value(row.Itqan_Linked_Ayah_Keys_JSON) || '[]') as string[], calibration: Number(row.Itqan_Chain_Calibration_Score), weakest: value(row.Itqan_Weakest_Narrator_Grade), related, merged: this.merged ? this.mergedResearch(id, row) : undefined };
  }
  private mergedResearch(id: number, row: Row): SunnahMergedResearch {
    const judgments = (this.db.prepare("SELECT * FROM grading_judgments WHERE hadith_id=? AND display_policy='details' ORDER BY grader_raw IS NULL,origin,field_path").all(id) as Row[]).map((item): SunnahGradingJudgment => ({
      id: String(item.judgment_id), origin: String(item.origin), graderRaw: value(item.grader_raw), graderAr: value(item.grader_ar), graderRole: String(item.grader_role), graderStatus: String(item.grader_status),
      gradeRaw: String(item.grade_raw), gradeAlt: value(item.grade_raw_alt), gradeAr: value(item.grade_ar), gradeArStatus: String(item.grade_ar_status) as SunnahGradingJudgment['gradeArStatus'],
      scope: String(item.scope), reviewStatus: String(item.review_status), assessedPart: value(item.assessed_part), note: value(item.note),
      dataset: String(item.dataset), config: value(item.config), fieldPath: value(item.field_path), lineage: (JSON.parse(String(item.upstream_lineage_json)) as { upstream: string[] }).upstream, sameLabelAs: (JSON.parse(String(item.upstream_lineage_json)) as { same_label_as_named_grader?: string[] }).same_label_as_named_grader ?? [],
      wordingSimilarity: item.wording_similarity == null ? null : Number(item.wording_similarity) }));
    const summary = this.db.prepare('SELECT wording_differs,opposed FROM hadith_grading_summary WHERE hadith_id=?').get(id) as Row | undefined;
    const variants = this.variants(id).map((item): SunnahVariantText => ({ sourceKey: String(item.source_key), config: String(item.config), text: value(item.text), relation: String(item.relation), score: item.full_score == null ? null : Number(item.full_score), englishSimilarity: item.english_similarity == null ? null : Number(item.english_similarity), license: value(item.license), attribution: value(item.attribution) }));
    const explanations = (this.db.prepare(`SELECT r.source_key,r.language,r.title,r.text,r.explanation,r.attribution_text,s.license,s.attribution
      FROM quranlab_records r JOIN source_registry s ON s.source_id='ql:'||r.config
      WHERE r.language IN ('ar','en') AND r.config LIKE 'hadeethenc-%' AND r.source_key IN (SELECT source_key FROM hadith_crosswalk WHERE hadith_id=? AND decision='verified_match' AND collection='hadeethenc'${this.hasSourceBooks ? ' UNION SELECT source_key FROM source_book_rows WHERE hadith_id=?' : ''}) ORDER BY r.source_key,r.language`).all(...(this.hasSourceBooks ? [id, id] : [id])) as Row[]).map((item): SunnahExplanation => ({ sourceKey: String(item.source_key), language: String(item.language) as SunnahLanguage, title: value(item.title), text: value(item.text), explanation: value(item.explanation), citation: value(item.attribution_text), license: value(item.license), attribution: value(item.attribution) }));
    const provenance = JSON.parse(value(row.field_provenance_json) || '{}') as { fields?: { source: string; record: string; transformation: string; upstream?: string; fields: Record<string, string> }[]; missing?: string[] };
    const registry = this.db.prepare('SELECT dataset,revision FROM source_registry WHERE source_id=?');
    const fieldSources = (provenance.fields ?? []).map((group): SunnahFieldSource => {
      const source = registry.get(group.source) as Row | undefined;
      return { source: group.source, dataset: value(source?.dataset ?? null), revision: value(source?.revision ?? null), record: group.record, transformation: group.transformation, fields: Object.keys(group.fields), unresolved: group.upstream === 'unresolved' };
    });
    return { judgments, wordingDiffers: Boolean(summary?.wording_differs), opposed: Boolean(summary?.opposed), variants, explanations, fieldSources, missingFields: provenance.missing ?? [], datasets: JSON.parse(value(row.source_datasets_json) || '[]') as string[] };
  }
  /** KEY-396: the narrators in the chains of these hadiths (research ids), most frequent first. */
  narratorIdsForHadiths(hadithIds: number[]): string[] {
    const counts = new Map<string, number>();
    const ids = hadithIds.filter(id => Number.isSafeInteger(id) && id > 0);
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      const rows = this.db.prepare(`SELECT rijal_id AS id, COUNT(*) AS n FROM hadith_narrators WHERE rijal_id IS NOT NULL AND hadith_id IN (${chunk.map(() => '?').join(',')}) GROUP BY rijal_id`).all(...chunk) as { id: string | number; n: number }[];
      for (const row of rows) counts.set(String(row.id), (counts.get(String(row.id)) ?? 0) + row.n);
    }
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([id]) => id);
  }
  /**
   * KEY-595: narrator names normalized once and kept, instead of normalizing every narrator on each
   * keystroke (about 0.6 s on the main process). Built in steps by `prepareNarratorIndex` so it never
   * freezes the app; a synchronous caller before that builds it at once.
   */
  private narratorIndex: NarratorIndexRow[] | null = null;
  private narratorIndexBuild: Promise<void> | null = null;

  private narratorRows() {
    return this.db.prepare('SELECT rijal_id, primary_name_ar, kunya_ar, death_year_ah, jarh_tadil_tier FROM rijal_narrators').all() as Array<{
      rijal_id: string | number; primary_name_ar: string | null; kunya_ar: string | null; death_year_ah: number | null; jarh_tadil_tier: string | null;
    }>;
  }

  private static indexRow(row: { rijal_id: string | number; primary_name_ar: string | null; kunya_ar: string | null; death_year_ah: number | null; jarh_tadil_tier: string | null }): NarratorIndexRow | null {
    const name = (row.primary_name_ar ?? '').trim();
    if (!name) return null;
    const normName = normalizeArabicText(name, { normalizeTaaMarbuta: false }).toLowerCase();
    const normKunya = row.kunya_ar ? normalizeArabicText(row.kunya_ar, { normalizeTaaMarbuta: false }).toLowerCase() : '';
    const parts = [row.kunya_ar, row.jarh_tadil_tier, row.death_year_ah != null ? `${row.death_year_ah}هـ` : ''].filter(Boolean);
    return { id: String(row.rijal_id), name, normName, haystack: normKunya ? `${normName} ${normKunya}` : normName, ...(parts.length ? { detail: parts.join(' · ') } : {}) };
  }

  private narratorIndexNow(): NarratorIndexRow[] {
    if (!this.narratorIndex) this.narratorIndex = this.narratorRows().map(SunnahResearchCorpus.indexRow).filter((row): row is NarratorIndexRow => row !== null);
    return this.narratorIndex;
  }

  /** Builds the narrator index in steps of 2,000 names, letting other work run between them. */
  prepareNarratorIndex(): Promise<void> {
    if (this.narratorIndex) return Promise.resolve();
    this.narratorIndexBuild ??= (async () => {
      const rows = this.narratorRows();
      const built: NarratorIndexRow[] = [];
      for (let i = 0; i < rows.length; i += 2000) {
        for (const row of rows.slice(i, i + 2000)) {
          const item = SunnahResearchCorpus.indexRow(row);
          if (item) built.push(item);
        }
        await new Promise(resolve => setImmediate(resolve));
        if (this.narratorIndex) return;
      }
      this.narratorIndex = built;
    })();
    return this.narratorIndexBuild;
  }

  private searchNarratorIndex(index: NarratorIndexRow[], normQuery: string, terms: string[], cap: number) {
    const scored: Array<NarratorIndexRow & { score: number }> = [];
    for (const row of index) {
      if (!terms.every(t => row.haystack.includes(t))) continue;
      let score = 0;
      if (row.normName === normQuery) score += 1000;
      else if (row.normName.startsWith(normQuery)) score += 600;
      else if (row.normName.includes(normQuery)) score += 300;
      else score += 100;
      score += Math.max(0, 50 - Math.abs(row.normName.length - normQuery.length));
      scored.push({ ...row, score });
    }
    scored.sort((a, b) => b.score - a.score || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    return scored.slice(0, cap).map(({ id, name, detail }) => ({ id, name, ...(detail ? { detail } : {}) }));
  }

  /** KEY-432: search narrators in rijal_narrators with Arabic normalization. */
  searchNarrators(query: string, limit = 20, preferConnected = false): Array<{ id: string; name: string; detail?: string }> {
    const trimmed = query.trim().slice(0, 200);
    if (!trimmed) return [];
    const cap = Math.max(1, Math.min(30, Math.trunc(limit)));
    const normQuery = normalizeArabicText(trimmed, { normalizeTaaMarbuta: false }).toLowerCase();
    const terms = normQuery.split(/\s+/u).filter(Boolean);
    if (!terms.length) return [];
    if (!preferConnected) return this.searchNarratorIndex(this.narratorIndexNow(), normQuery, terms, cap);
    const rows = this.db.prepare(
      `SELECT rijal_id, primary_name_ar, kunya_ar, tabaqah, death_year_ah, jarh_tadil_tier${preferConnected ? ', teachers_json, students_json' : ''} FROM rijal_narrators`
    ).all() as Array<{
      rijal_id: string | number;
      primary_name_ar: string | null;
      kunya_ar: string | null;
      tabaqah: string | null;
      death_year_ah: number | null;
      jarh_tadil_tier: string | null;
      teachers_json?: string | null;
      students_json?: string | null;
    }>;
    const countLinks = (raw: string | null | undefined): number => {
      if (!raw) return 0;
      try { const list: unknown = JSON.parse(raw); return Array.isArray(list) ? list.length : 0; } catch { return 0; }
    };
    const scored: Array<{ id: string; name: string; detail?: string; score: number; hasLinks: number; students: number }> = [];
    for (const row of rows) {
      const name = (row.primary_name_ar ?? '').trim();
      if (!name) continue;
      const normName = normalizeArabicText(name, { normalizeTaaMarbuta: false }).toLowerCase();
      const normKunya = row.kunya_ar ? normalizeArabicText(row.kunya_ar, { normalizeTaaMarbuta: false }).toLowerCase() : '';
      const haystack = normKunya ? `${normName} ${normKunya}` : normName;
      if (!terms.every(t => haystack.includes(t))) continue;
      let score = 0;
      if (normName === normQuery) score += 1000;
      else if (normName.startsWith(normQuery)) score += 600;
      else if (normName.includes(normQuery)) score += 300;
      else score += 100;
      score += Math.max(0, 50 - Math.abs(normName.length - normQuery.length));
      const teachers = preferConnected ? countLinks(row.teachers_json) : 0;
      const students = preferConnected ? countLinks(row.students_json) : 0;
      const hasLinks = teachers + students > 0 ? 1 : 0;
      const parts = [row.kunya_ar, row.jarh_tadil_tier, row.death_year_ah != null ? `${row.death_year_ah}هـ` : ''].filter(Boolean);
      scored.push({
        id: String(row.rijal_id),
        name,
        ...(parts.length ? { detail: parts.join(' · ') } : {}),
        score,
        hasLinks,
        students,
      });
    }
    scored.sort((a, b) => (preferConnected ? (b.hasLinks - a.hasLinks) || (Math.floor(b.score / 300) - Math.floor(a.score / 300)) || (b.students - a.students) : 0) || b.score - a.score || a.name.localeCompare(b.name));
    return scored.slice(0, cap).map(({ id, name, detail }) => ({ id, name, ...(detail ? { detail } : {}) }));
  }

  /** KEY-536: the shortest way between two narrators by teacher and student, and those they share. */
  narratorConnection(from: string, to: string): NarratorConnection {
    if (![from, to].every(id => typeof id === 'string' && /^\d{1,20}$/.test(id)) || from === to) throw new Error('Invalid narrator');
    const entry = this.db.prepare('SELECT teachers_json,students_json,tabaqah,death_year_ah FROM rijal_narrators WHERE rijal_id=?');
    const cache = new Map<string, Neighbours & { exists: boolean }>();
    const ids = (field: Row[string]): string[] => { try { const list: unknown = JSON.parse(value(field) || '[]'); return Array.isArray(list) ? list.map(String) : []; } catch { return []; } };
    const read = (id: string): Neighbours & { exists: boolean } => {
      const known = cache.get(id);
      if (known) return known;
      const row = entry.get(id) as Row | undefined;
      const next = row
        ? { exists: true, teachers: ids(row.teachers_json), students: ids(row.students_json), tabaqah: detail(row.tabaqah), deathYear: row.death_year_ah == null ? null : Number(row.death_year_ah) }
        : { exists: false, teachers: [], students: [], tabaqah: null, deathYear: null };
      cache.set(id, next);
      return next;
    };
    const personRow = this.db.prepare('SELECT rijal_id,primary_name_ar,jarh_tadil_tier,death_year_ah,tabaqah FROM rijal_narrators WHERE rijal_id=?');
    const person = (id: string): NarratorPerson | null => { const row = personRow.get(id) as Row | undefined; return row ? { id, name: value(row.primary_name_ar), tier: value(row.jarh_tadil_tier), deathYear: row.death_year_ah == null ? null : Number(row.death_year_ah), tabaqah: detail(row.tabaqah) } : null; };
    const first = person(from), second = person(to);
    if (!first || !second) throw new Error('Missing narrator');
    const shared = (kind: 'teachers' | 'students') => {
      const theirs = new Set(read(to)[kind]);
      const both = read(from)[kind].filter(id => {
        if (!theirs.has(id)) return false;
        const info = read(id);
        if (!info.exists || !plausibleShared(first, second, info)) return false;
        return kind === 'teachers'
          ? plausibleEdge(id, info, from, read(from)) === 'a-teaches-b' && plausibleEdge(id, info, to, read(to)) === 'a-teaches-b'
          : plausibleEdge(from, read(from), id, info) === 'a-teaches-b' && plausibleEdge(to, read(to), id, info) === 'a-teaches-b';
      });
      // Those with the most students are the best known.
      const items = both.flatMap(id => person(id) ?? []).sort((a, b) => read(b.id).students.length - read(a.id).students.length);
      return { total: items.length, items: items.slice(0, narratorLinkLimit) };
    };
    const rejected = new Set<string>();
    for (const anchor of [from, to]) {
      const info = read(anchor);
      for (const otherId of new Set([...info.teachers, ...info.students])) {
        const otherInfo = read(otherId);
        if (!otherInfo.exists) continue;
        if (!plausibleEdge(anchor, info, otherId, otherInfo)) {
          rejected.add(anchor < otherId ? `${anchor}:${otherId}` : `${otherId}:${anchor}`);
        }
      }
    }
    // A person the books name but have no entry for cannot be shown, so the way does not pass through them.
    const found = narratorPath(from, to, id => { const info = read(id); return info.exists ? info : { teachers: [], students: [] }; });
    const path = found.ids.length ? found.ids.map((id, i): NarratorStep | null => { const each = person(id); return each && { ...each, relation: i === 0 ? 'start' : narratorRelation(found.ids[i - 1], id, read) }; }) : null;
    return { path: path && path.every((step): step is NarratorStep => step !== null) ? path : null, partial: found.partial, skipped: rejected.size, teachers: shared('teachers'), students: shared('students'), first, second };
  }
  narrator(id: string): SunnahNarrator {
    if (typeof id !== 'string' || !/^\d{1,20}$/.test(id)) throw new Error('Invalid narrator');
    const row = this.db.prepare('SELECT * FROM rijal_narrators WHERE rijal_id=?').get(id) as Row | undefined;
    if (!row) throw new Error('Missing narrator');
    const sources = JSON.parse(value(row.sources_json) || '{}') as { classical_sources?: Record<string, { grade_ar?: string; grade_en?: string }>; name_variants?: string[]; source_death_text?: string };
    const links = (field: Row[string]): { total: number; items: SunnahNarratorLink[] } => {
      const ids = (JSON.parse(value(field) || '[]') as number[]).map(String);
      const visible = ids.slice(0, narratorLinkLimit);
      if (!visible.length) return { total: ids.length, items: [] };
      const found = this.db.prepare(`SELECT rijal_id,primary_name_ar,jarh_tadil_tier FROM rijal_narrators WHERE rijal_id IN (${visible.map(() => '?').join(',')})`).all(...visible) as Row[];
      return { total: ids.length, items: visible.flatMap(item => { const match = found.find(entry => entry.rijal_id === item); return match ? [{ id: item, name: value(match.primary_name_ar), tier: value(match.jarh_tadil_tier) }] : []; }) };
    };
    const teachers = links(row.teachers_json), students = links(row.students_json);
    return {
      id, name: value(row.primary_name_ar), variants: [...new Set(sources.name_variants || [])].filter(name => name !== value(row.primary_name_ar)).slice(0, 12),
      kunya: detail(row.kunya_ar), nasab: detail(row.nasab_ar), laqab: detail(row.laqab_nisba_ar), tabaqah: detail(row.tabaqah),
      deathYear: row.death_year_ah == null ? null : Number(row.death_year_ah), deathText: detail(sources.source_death_text ?? null),
      grade: detail(row.jarh_tadil_raw_ar), tier: value(row.jarh_tadil_tier),
      sources: Object.entries(sources.classical_sources || {}).map(([source, entry]) => ({ source, gradeAr: detail(entry.grade_ar ?? null), gradeEn: detail(entry.grade_en ?? null) })),
      teachers: teachers.items, students: students.items, teacherCount: teachers.total, studentCount: students.total,
      hadithCount: (this.db.prepare('SELECT COUNT(DISTINCT hadith_id) AS n FROM hadith_narrators WHERE rijal_id=?').get(id) as { n: number }).n,
    };
  }
}

export function discoverResearchCorpus(paths: string[]): SunnahResearchCorpus | null {
  const filename = paths.find(filename => existsSync(filename));
  return filename ? new SunnahResearchCorpus(filename) : null;
}

interface NarratorIndexRow {
  id: string;
  name: string;
  normName: string;
  haystack: string;
  detail?: string;
}

export type ChapterSummaryRow = Record<string, string | number | null>;

/** KEY-602: the chapter list of every collection, counted over all hadiths: the slow part of opening a corpus. */
export function readChapterSummaries(db: Database.Database): ChapterSummaryRow[] {
  return db.prepare(`SELECT book_key,${chapterExpr} AS chapter,Chapter_Arabic,Chapter_English,COUNT(*) AS count,MIN(id) AS first_id,MAX(id) AS last_id FROM hadiths GROUP BY book_key,${chapterExpr} ORDER BY chapter`).all() as ChapterSummaryRow[];
}
