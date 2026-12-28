import { validateQuranWordLocation, quranWordCompatibility, type QuranLexicalIndex } from '../../../shared/quran-word-location';
import { validQuranSearchQuery } from '../../../shared/quran-search';
import Database from 'better-sqlite3';
import { alignWarshSurah } from './warsh-overlap';
import type { AssistantQuranQuery, AssistantQuranSource } from '../../../shared/study-assistant';
import { createHash, randomUUID } from 'node:crypto';
import { copyFile, mkdir, rename, rm, realpath, readFile, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseHTML } from '../../lazy-libs';
import type { QuranAudioSegment, QuranAyah, QuranAyahAudio, QuranAyahTheme, QuranCommentary, QuranDivision, QuranMushafPage, QuranMushafWord, QuranPack, QuranPassage, QuranReadQuery, QuranReaderCatalog, QuranRichNode, QuranSearchQuery, QuranSearchHit, QuranSimilarAyah, QuranStructure, QuranSurahIntro, QuranTopic, QuranTopicList, QuranTopicListQuery } from '../../../shared/types/quran';
import { RENDERING_EXAMPLES, RENDERING_GROUPS, arabicForms, englishForms, renderingLabel, type QuranRenderings, type RenderingQuery } from '../../../shared/renderings';
import { alignWords } from '../../../shared/quran-word-align';
import { ayahWords, joinVocative, normalizeQuranSearch, quranSearchForms, quranSearchTermForms, quranSearchText } from './qul-catalog';
import { PhraseCounter, parsePhrase, phraseIndexQuery, textWords, type PhraseQuery, type PhraseResult } from '../../../shared/phrase-search';
import type { QuranFrequency, QuranFrequencyFamily, QuranFrequencyPlace, QuranFrequencyQuery, QuranRootWordStat, QuranRootWordsResult } from '../../../shared/types/quran';
import { HAFS_SURAH_AYAH_COUNTS } from '../../../shared/quran-wird';
import { isMushafSetPart, mushafSetOfLayout, QURAN_MUSHAF_SETS, type QuranMushafSet } from '../../../shared/quran-mushaf-sets';
import { pageFontIndex, setProblem } from './mushaf-set-check';
import { namesOtherReading, readerPreset, readerPresets, recitationAudioOrigins, type ReaderPreset } from './reader-resources';
import { buildWarshLayout, type WarshLayout, type WarshLayoutWord } from './warsh-layout';

/** Roots are stored spaced, as in "ر ح م"; a reader types them joined. */
const frequencyText = (value: string) => normalizeQuranSearch(value).replace(/\s/gu, '');

type Word = { id: number; surah: number; ayah: number; word: number; text: string };
const marker = (text: string) => /^[\u0660-\u0669]+$/.test(text.trim());
type TopicRow = {
  topic_id: number; name: string; arabic_name: string; parent_id: number | null; thematic_parent_id: number | null; ontology_parent_id: number | null;
  description: string; wiki_link: string; thematic: number; ontology: number; ayahs: string | null; related_topics: string | null;
};
const topicColumns = 'topic_id, name, arabic_name, parent_id, thematic_parent_id, ontology_parent_id, description, wiki_link, thematic, ontology, ayahs, related_topics';

/**
 * QUL "inline footnotes" translation packs (e.g. Saheeh International) store each verse as a JSON string with [[note]]
 * markers; "simple" packs (e.g. Arberry) store plain text. The format is decided once per pack (see
 * `translationEncoding`), never per row: a plain verse such as "Why help you not one another?" is also valid JSON.
 */
export function inlineTranslation(value: string, encoding: 'json' | 'plain' = 'json') {
  const decoded: unknown = encoding === 'json' ? JSON.parse(value) : value;
  if (typeof decoded !== 'string' || decoded.length > 200000) throw new Error('invalid-package');
  const notes: string[] = [];
  const anchors: { offset: number; note: number }[] = [];
  let text = '';
  let cursor = 0;
  for (const match of decoded.matchAll(/\[\[([\s\S]*?)\]\]/g)) {
    text += decoded.slice(cursor, match.index);
    notes.push(match[1]);
    anchors.push({ offset: text.length, note: notes.length });
    cursor = match.index! + match[0].length;
  }
  text += decoded.slice(cursor);
  return { text, notes, anchors };
}

/** A pack is JSON-encoded only when every verse is a quoted string; otherwise all of its verses are plain text. */
export function translationEncoding(database: Database.Database): 'json' | 'plain' {
  const plain = database.prepare("SELECT 1 FROM translation WHERE substr(ltrim(text), 1, 1) <> '\"' LIMIT 1").get();
  return plain ? 'plain' : 'json';
}

export function richText(value: string): QuranRichNode[] {
  if (value.length > 2000000) throw new Error('unsupported-format');
  const { document } = parseHTML(`<html><body>${value}</body></html>`);
  let count = 0;
  const walk = (node: typeof document.body, depth: number): QuranRichNode[] => {
    if (++count > 20000 || depth > 64) throw new Error('unsupported-format');
    if (node.nodeType === 3) return [{ tag: 'text', text: node.textContent || '' }];
    const name = node.nodeName.toLowerCase();
    if (['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'form', 'input', 'img', 'link', 'meta'].includes(name)) return [];
    const children = [...node.childNodes].flatMap(child => walk(child as typeof document.body, depth + 1));
    const tag = ({ strong: 'b', em: 'i', p: 'p', div: 'div', br: 'br', b: 'b', i: 'i', u: 'u', sup: 'sup', h1: 'h2', h2: 'h2', h3: 'h3', h4: 'h3' } as Record<string, QuranRichNode['tag']>)[name];
    return tag ? [{ tag, children }] : children;
  };
  return [...document.body.childNodes].flatMap(node => walk(node as typeof document.body, 0));
}

export class QuranReader {
  private databases = new Map<string, Database.Database>();
  private lexicalIndexes = new Map<string, QuranLexicalIndex>();
  private warshLayouts = new Map<string, Promise<WarshLayout>>();
  constructor(private readonly root: string, private readonly packs: QuranPack[]) {}
  private packTables = new Map<string, string[] | null>();
  private translationEncodings = new Map<string, 'json' | 'plain'>();
  /** SQLite table names recorded in the pack's manifest at install time (null when unreadable). */
  private tablesOf(pack: QuranPack): string[] | null {
    if (!this.packTables.has(pack.id)) {
      let tables: string[] | null = null;
      try {
        if (/^[a-f0-9-]{36}$/.test(pack.id)) {
          const manifest = JSON.parse(readFileSync(path.join(this.root, 'packs', pack.id, 'manifest.json'), 'utf8')) as { sqlite?: { tables?: unknown }[] };
          const listed = (manifest.sqlite ?? []).flatMap(entry => Array.isArray(entry.tables) ? entry.tables.filter((name): name is string => typeof name === 'string') : []);
          tables = listed.length ? listed : null;
        }
      } catch { tables = null; }
      this.packTables.set(pack.id, tables);
    }
    return this.packTables.get(pack.id) ?? null;
  }
  /** Curated presets need no manifest; downloaded tafsir/translation packs must show the matching table. */
  private presetOf(pack: QuranPack) {
    const curated = readerPreset(pack);
    if (!curated && mushafSetOfLayout(pack.resource.id) && this.setReady(pack)) return { id: pack.resource.id, title: pack.resource.title, kind: 'glyph-layout' as const, filename: '', relative: '', profile: 'hafs' as const };
    if (!curated || curated.filename) return curated;
    const preset = readerPreset(pack, this.tablesOf(pack) ?? []);
    return preset?.kind === 'recitation' && !this.recitationReadable(pack) ? undefined : preset;
  }
  private packOf(resource: string): QuranPack | undefined { return this.packs.find(pack => pack.resource.id === resource); }
  private setChecks = new Map<string, boolean>();
  /** A layout is offered only when its script and font are installed and the files really fit (mushaf-set-check.ts). */
  private setReady(layout: QuranPack): boolean {
    const set = mushafSetOfLayout(layout.resource.id);
    const script = set && this.packOf(set.script), font = set && this.packOf(set.font), canonical = this.packOf('quran-script/312');
    if (!set || !script || !font || !canonical) return false;
    const known = [layout, script, font, canonical].map(pack => pack.id).join();
    const checked = this.setChecks.get(known);
    if (checked !== undefined) return checked;
    const opened: Database.Database[] = [];
    let ready = false;
    try {
      const open = (pack: QuranPack) => {
        if (!/^[a-f0-9-]{36}$/.test(pack.id)) throw new Error('invalid-resource');
        const database = new Database(path.join(this.root, 'packs', pack.id, `${pack.files.findIndex(file => file.type === 'sqlite')}.sqlite`), { readonly: true, fileMustExist: true });
        database.pragma('trusted_schema = OFF');
        opened.push(database);
        return database;
      };
      ready = setProblem(set, { canonical: open(canonical), layout: open(layout), script: open(script), font }) === null;
    } catch { ready = false; } finally { for (const database of opened) database.close(); }
    this.setChecks.set(known, ready);
    return ready;
  }
  /** The script or font of a set. It is never offered by itself, so it cannot stand in for the canonical text. */
  private setPart(pack: QuranPack): ReaderPreset | undefined {
    if (readerPreset(pack) || !isMushafSetPart(pack.resource.id)) return undefined;
    const kind = QURAN_MUSHAF_SETS.some(set => set.script === pack.resource.id) ? 'glyph-script' as const : 'font' as const;
    return { id: pack.resource.id, title: pack.resource.title, kind, filename: '', relative: '', profile: 'hafs' as const };
  }
  private recitations = new Map<string, boolean>();
  /** A recitation is offered only when it covers every Hafs ayah once, and each address names its ayah at a known host. */
  private recitationReadable(pack: QuranPack): boolean {
    const known = this.recitations.get(pack.id);
    if (known !== undefined) return known;
    let readable = false;
    try {
      if (/^[a-f0-9-]{36}$/.test(pack.id)) {
        const database = new Database(path.join(this.root, 'packs', pack.id, '0.sqlite'), { readonly: true, fileMustExist: true });
        try {
          database.pragma('trusted_schema = OFF');
          const rows = database.prepare('SELECT surah_number, ayah_number, audio_url, segments, duration FROM verses LIMIT 6237').all() as { surah_number: number; audio_url: string }[];
          const seen = new Set<string>();
          readable = rows.length === 6236 && rows.every(row => {
            const url = new URL(row.audio_url);
            const name = url.pathname.match(/\/(\d{3})(\d{3})\.mp3$/);
            // QUL numbers its ayahs through the whole Quran here; the address holds the ayah of the surah.
            const key = `${row.surah_number}:${Number(name?.[2])}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return recitationAudioOrigins.has(url.origin) && Number(name?.[1]) === row.surah_number && !namesOtherReading(url.pathname);
          }) && HAFS_SURAH_AYAH_COUNTS.every((count, index) => seen.has(`${index + 1}:${count}`) && !seen.has(`${index + 1}:${count + 1}`));
        } finally { database.close(); }
      }
    } catch { readable = false; }
    this.recitations.set(pack.id, readable);
    return readable;
  }
  catalog(): QuranReaderCatalog {
    // Curated sources come first: they are what the reader and the assistant choose by default.
    const ordered = [...this.packs].sort((first, second) => Number(!readerPreset(first)?.filename) - Number(!readerPreset(second)?.filename));
    return { sources: ordered.flatMap(pack => { const preset = this.presetOf(pack); const set = preset?.kind === 'glyph-layout' ? mushafSetOfLayout(pack.resource.id) : undefined; return preset ? [{ id: pack.id, resourceId: pack.resource.id, title: pack.resource.title, kind: preset.kind, profile: preset.profile, language: preset.language, ...(set ? { mushaf: { set: set.id, pages: set.pages, font: this.packOf(set.font)?.resource.title ?? '', ...(set.previewDiffers ? { previewDiffers: true } : {}) } } : {}) }] : []; }), presets: readerPresets.map(preset => ({ id: preset.id, title: preset.title, kind: preset.kind, installed: this.packs.some(pack => readerPreset(pack)?.id === preset.id), importOnly: preset.importOnly })) };
  }
  private source(id: string, kind: string) {
    const pack = this.packs.find(value => value.id === id);
    const preset = pack && (this.presetOf(pack) ?? this.setPart(pack));
    if (!pack || !preset || preset.kind !== kind || !/^[a-f0-9-]{36}$/.test(pack.id) || !/^[a-f0-9]{64}$/.test(pack.digest)) throw new Error('invalid-resource');
    return { pack, preset };
  }
  private async database(id: string, kind: string): Promise<Database.Database> {
    const { pack } = this.source(id, kind);
    const cached = this.databases.get(id);
    if (cached) return cached;
    const parent = await realpath(path.join(this.root, 'packs', pack.id));
    if (path.dirname(parent) !== await realpath(path.join(this.root, 'packs'))) throw new Error('invalid-resource');
    const directory = path.join(this.root, 'derived');
    await mkdir(directory, { recursive: true });
    // Script databases moved to v2 when the search index gained ordinary-spelling forms (small alif, small yeh and waw).
    // Translation v2 adds a normalized verse index. These disposable copies never change installed packs.
    // The script v1 file stays in use if its rebuild fails; translation v1 remains available to older readers.
    const version = kind === 'script' || kind === 'translation' ? 'reader-v2' : 'reader-v1';
    const key = createHash('sha256').update(`${pack.digest}:${version}:${kind}`).digest('hex');
    const filename = path.join(directory, `${key}.sqlite`);
    const previous = kind === 'script' ? path.join(directory, `${createHash('sha256').update(`${pack.digest}:reader-v1:${kind}`).digest('hex')}.sqlite`) : null;
    let database: Database.Database | undefined;
    try {
      database = new Database(filename, { readonly: true, fileMustExist: true });
      if (database.pragma('user_version', { simple: true }) !== 1) throw new Error('invalid-package');
    } catch {
      database?.close();
      const temporary = path.join(directory, `${randomUUID()}.sqlite`);
      try {
        if (kind === 'mushaf-layout') {
          const svgFiles = pack.files.filter(file => file.type === 'svg');
          if (!svgFiles.length) throw new Error('invalid-package');
          const working = new Database(temporary);
          try {
            working.pragma('trusted_schema = OFF');
            working.exec(`
              CREATE TABLE pages (page_number INTEGER PRIMARY KEY, surah_start INTEGER NOT NULL, ayah_start INTEGER NOT NULL, surah_end INTEGER NOT NULL, ayah_end INTEGER NOT NULL, svg TEXT NOT NULL, words_json TEXT NOT NULL);
              CREATE TABLE page_ayahs (surah INTEGER NOT NULL, ayah INTEGER NOT NULL, page_number INTEGER NOT NULL, PRIMARY KEY (surah, ayah, page_number));
              CREATE INDEX idx_page_ayahs_lookup ON page_ayahs (surah, ayah);
            `);
            const insertPage = working.prepare('INSERT INTO pages VALUES (?, ?, ?, ?, ?, ?, ?)');
            const insertPageAyah = working.prepare('INSERT OR IGNORE INTO page_ayahs VALUES (?, ?, ?)');
            const wordRegex = /<g\b([^>]*\bdata-surah="(\d+)"[^>]*\bdata-aya="(\d+)"[^>]*)>/g;
            const idRegex = /\bid="([^"]+)"/;
            const hafsRegex = /\bdata-hafs="([^"]+)"/;
            const imlaeyRegex = /\bdata-imlaey="([^"]+)"/;
            const wordIdxRegex = /\bdata-word-index-in-ayah="(\d+)"/;
            const typeRegex = /\bdata-type="([^"]+)"/;
            const lineRegex = /\bdata-line-number="(\d+)"/;

            const pagesData: { pageNumber: number; surahStart: number; ayahStart: number; surahEnd: number; ayahEnd: number; svg: string; words: QuranMushafWord[]; ayahKeys: [number, number][]; }[] = [];
            for (let i = 0; i < pack.files.length; i++) {
              const file = pack.files[i];
              if (file.type !== 'svg') continue;
              const filePath = await realpath(path.join(parent, `${i}.svg`));
              if (path.dirname(filePath) !== parent) throw new Error('invalid-resource');
              const text = await readFile(filePath, 'utf8');
              const pageMatch = text.match(/data-page-number="(\d+)"/) || file.name.match(/(\d+)\.svg/);
              if (!pageMatch) continue;
              const pageNumber = parseInt(pageMatch[1], 10);
              if (!pageNumber || pageNumber < 1 || pageNumber > 1000) continue;
              const words: QuranMushafWord[] = [];
              const ayahSet = new Set<string>();
              let surahStart = 999, ayahStart = 999, surahEnd = 0, ayahEnd = 0;
              let match: RegExpExecArray | null;
              wordRegex.lastIndex = 0;
              while ((match = wordRegex.exec(text)) !== null) {
                const full = match[1];
                const surah = parseInt(match[2], 10);
                const ayah = parseInt(match[3], 10);
                const wordId = full.match(idRegex)?.[1] || '';
                const textHafs = full.match(hafsRegex)?.[1];
                const imlaey = full.match(imlaeyRegex)?.[1];
                const wordIndex = parseInt(full.match(wordIdxRegex)?.[1] || '0', 10);
                const wordType = full.match(typeRegex)?.[1] as 'text' | 'aya-mark' | undefined;
                const line = parseInt(full.match(lineRegex)?.[1] || '0', 10);
                words.push({ id: wordId, surah, ayah, wordIndex, type: wordType, line: line || undefined, textHafs, imlaey });
                ayahSet.add(`${surah}:${ayah}`);
                if (surah < surahStart || (surah === surahStart && ayah < ayahStart)) { surahStart = surah; ayahStart = ayah; }
                if (surah > surahEnd || (surah === surahEnd && ayah > ayahEnd)) { surahEnd = surah; ayahEnd = ayah; }
              }
              const ayahKeys: [number, number][] = Array.from(ayahSet).map(s => { const [su, ay] = s.split(':'); return [Number(su), Number(ay)]; });
              pagesData.push({ pageNumber, surahStart: surahStart === 999 ? 0 : surahStart, ayahStart: ayahStart === 999 ? 0 : ayahStart, surahEnd, ayahEnd, svg: text, words, ayahKeys });
            }
            if (!pagesData.length) throw new Error('invalid-package');
            working.transaction(() => {
              for (const p of pagesData) {
                insertPage.run(p.pageNumber, p.surahStart, p.ayahStart, p.surahEnd, p.ayahEnd, p.svg, JSON.stringify(p.words));
                for (const [su, ay] of p.ayahKeys) insertPageAyah.run(su, ay, p.pageNumber);
              }
            })();
            working.pragma('user_version = 1');
          } finally { working.close(); }
        } else {
          const index = pack.files.findIndex(file => file.type === 'sqlite');
          const source = await realpath(path.join(parent, `${index}.sqlite`));
          if (path.dirname(source) !== parent) throw new Error('invalid-resource');
          await copyFile(source, temporary);
          const working = new Database(temporary);
          try {
            working.pragma('trusted_schema = OFF');
            if (kind === 'script') {
              working.exec('CREATE INDEX baglib_words ON words(surah, ayah, word); CREATE VIRTUAL TABLE baglib_search USING fts5(surah UNINDEXED, ayah UNINDEXED, original UNINDEXED, normalized);');
              const insert = working.prepare('INSERT INTO baglib_search VALUES (?, ?, ?, ?)');
              const verses = working.prepare("SELECT surah, ayah, group_concat(text, ' ') AS text FROM (SELECT surah, ayah, text FROM words ORDER BY surah, ayah, word) GROUP BY surah, ayah").all() as { surah: number; ayah: number; text: string }[];
              if (!verses.length || verses.length > 7000) throw new Error('invalid-package');
              working.transaction(() => { for (const verse of verses) insert.run(verse.surah, verse.ayah, verse.text, quranSearchText(verse.text)); })();
            } else if (kind === 'translation') {
              working.exec('CREATE INDEX baglib_translation ON translation(sura, ayah); CREATE VIRTUAL TABLE baglib_search USING fts5(surah UNINDEXED, ayah UNINDEXED, original UNINDEXED, normalized);');
              const verses = working.prepare('SELECT sura, ayah, text FROM translation LIMIT 7001').all() as { sura: number; ayah: number; text: string }[];
              const encoding = translationEncoding(working);
              if (!verses.length || verses.length > 7000) throw new Error('invalid-package');
              const insert = working.prepare('INSERT INTO baglib_search VALUES (?, ?, ?, ?)');
              working.transaction(() => { for (const verse of verses) {
                const text = inlineTranslation(verse.text, encoding).text;
                insert.run(verse.sura, verse.ayah, text, quranSearchText(text));
              } })();
            } else if (kind === 'ayah-topics') {
              working.exec(`
                CREATE INDEX IF NOT EXISTS baglib_topics_id ON topics(topic_id);
                CREATE TABLE IF NOT EXISTS topic_ayahs (topic_id INTEGER NOT NULL, surah INTEGER NOT NULL, ayah INTEGER NOT NULL, PRIMARY KEY(surah, ayah, topic_id));
                CREATE INDEX IF NOT EXISTS idx_topic_ayahs_lookup ON topic_ayahs(surah, ayah);
                CREATE VIRTUAL TABLE IF NOT EXISTS baglib_topics_search USING fts5(topic_id UNINDEXED, name, arabic_name, description);
              `);
              const insertSearch = working.prepare('INSERT INTO baglib_topics_search VALUES (?, ?, ?, ?)');
              const insertAyah = working.prepare('INSERT OR IGNORE INTO topic_ayahs VALUES (?, ?, ?)');
              const rows = working.prepare('SELECT topic_id, name, arabic_name, description, ayahs FROM topics').all() as { topic_id: number; name: string; arabic_name: string; description: string; ayahs: string | null }[];
              working.transaction(() => {
                for (const row of rows) {
                  insertSearch.run(row.topic_id, row.name || '', row.arabic_name || '', row.description || '');
                  if (row.ayahs) {
                    const refs = row.ayahs.split(',').map(s => s.trim()).filter(Boolean);
                    for (const ref of refs) {
                      const [sStr, aStr] = ref.split(':');
                      const s = Number(sStr);
                      const a = Number(aStr);
                      if (Number.isInteger(s) && Number.isInteger(a) && s >= 1 && s <= 114 && a >= 1 && a <= 300) {
                        insertAyah.run(row.topic_id, s, a);
                      }
                    }
                  }
                }
              })();
            } else {
              const sql: Record<string, string> = {
                translation: 'CREATE INDEX baglib_translation ON translation(sura, ayah)',
                tafsir: 'CREATE INDEX baglib_tafsir ON tafsir(ayah_key)',
                'word-translation': 'CREATE INDEX baglib_meanings ON word_translation(surah_number, ayah_number)',
                'word-transliteration': 'CREATE INDEX baglib_transliteration ON word_transliteration(surah_number, ayah_number)',
                'ayah-transliteration': 'CREATE INDEX baglib_ayah_transliteration ON transliterations(sura, ayah)',
                surahs: 'CREATE INDEX baglib_surahs ON chapters(id)',
                recitation: 'CREATE INDEX baglib_recitation ON verses(surah_number, ayah_number)',
                'surah-info': 'CREATE INDEX baglib_surah_info ON surah_infos(surah_number)',
                'ayah-theme': 'CREATE INDEX baglib_ayah_theme ON themes(surah_number, ayah_from, ayah_to)',
                'similar-ayah': 'CREATE INDEX IF NOT EXISTS baglib_similar_verse ON similar_ayahs(verse_key); CREATE INDEX IF NOT EXISTS baglib_similar_matched ON similar_ayahs(matched_ayah_key);',
                'glyph-script': 'CREATE INDEX baglib_glyph_id ON words(id); CREATE INDEX baglib_glyph_location ON words(surah,ayah,word)',
                'glyph-layout': 'CREATE INDEX baglib_glyph_page ON pages(page_number,line_number)',
                'word-root': 'CREATE INDEX baglib_root_location ON root_words(word_location)',
                'word-lemma': 'CREATE INDEX baglib_lemma_location ON lemma_words(word_location)',
                'word-stem': 'CREATE INDEX baglib_stem_location ON stem_words(word_location)',
              };
              if (sql[kind]) working.exec(sql[kind]);
            }
            working.pragma('user_version = 1');
          } finally { working.close(); }
        }
        await rename(temporary, filename);
      } catch (error) {
        // Keep searching with the older index rather than losing the script.
        if (!previous) throw error;
        try { database = new Database(previous, { readonly: true, fileMustExist: true }); } catch { throw error; }
        if (database.pragma('user_version', { simple: true }) !== 1) { database.close(); throw error; }
      } finally { await rm(temporary, { force: true }); }
      if (!database?.open) {
        database = new Database(filename, { readonly: true });
        if (previous) await rm(previous, { force: true });
      }
    }
    database.pragma('trusted_schema = OFF');
    if (this.databases.size >= 12) { const [oldId, old] = this.databases.entries().next().value!; old.close(); this.databases.delete(oldId); }
    this.databases.set(id, database);
    return database;
  }
  /** Read the canonical ayah script, without substituting one reading for another. */
  async ayahTexts(query: AssistantQuranQuery): Promise<{ number: number; text: string }[]> {
    if (!Number.isInteger(query.surah) || query.surah < 1 || query.surah > 114 || !Number.isInteger(query.from) || !Number.isInteger(query.to) || query.from < 1 || query.to < query.from || query.to > 300 || query.to - query.from >= 50 || !['hafs', 'warsh'].includes(query.profile)) throw new Error('invalid-resource');
    if (query.profile === 'warsh') {
      const pack = this.packs.find(pack => pack.resource.id === 'quran-script/qpc-warsh-script-ayah');
      if (!pack) throw new Error('warsh-not-installed');
      if (!/^[a-f0-9-]{36}$/.test(pack.id) || !/^[a-f0-9]{64}$/.test(pack.digest)) throw new Error('invalid-resource');
      const parent = await realpath(path.join(this.root, 'packs', pack.id));
      if (path.dirname(parent) !== await realpath(path.join(this.root, 'packs'))) throw new Error('invalid-resource');
      const file = await realpath(path.join(parent, `${pack.files.findIndex(file => file.type === 'sqlite')}.sqlite`));
      if (path.dirname(file) !== parent) throw new Error('invalid-resource');
      const db = new Database(file, { readonly: true, fileMustExist: true });
      try {
        db.pragma('trusted_schema = OFF');
        return db.prepare('SELECT ayah AS number, text FROM verses WHERE surah=? AND ayah BETWEEN ? AND ? ORDER BY ayah').all(query.surah, query.from, query.to) as { number: number; text: string }[];
      } finally { db.close(); }
    }
    const script = this.catalog().sources.find(source => source.kind === 'script' && source.profile === 'hafs');
    if (!script) return [];
    const result: { number: number; text: string }[] = [];
    for (let at: number | null = query.from; at !== null && at <= query.to;) {
      const passage = await this.read({ script: script.id, surah: query.surah, from: at });
      result.push(...passage.ayahs.filter(ayah => ayah.number <= query.to).map(ayah => ({ number: ayah.number, text: ayah.words.filter(word => !word.marker).map(word => word.text).join(' ') })));
      at = passage.next !== null && passage.next > at ? passage.next : null;
    }
    return result;
  }
  private async overlap(surah: number): Promise<Record<number, number[]>> {
    const hafs = this.packs.find(pack => pack.resource.id === 'quran-script/312');
    const warsh = this.packs.find(pack => pack.resource.id === 'quran-script/qpc-warsh-script-wbw');
    if (!warsh) throw new Error('warsh-not-installed');
    if (!hafs) throw new Error('invalid-resource');
    const identity = createHash('sha256').update(`assistant-overlap-v2:${hafs.digest}:${warsh.digest}:${surah}`).digest('hex');
    const directory = path.join(this.root, 'derived');
    const filename = path.join(directory, `${identity}.json`);
    try {
      const cached = JSON.parse(await readFile(filename, 'utf8'));
      if (cached.identity === identity && cached.map && Object.entries(cached.map).every(([key, refs]) => /^\d{1,3}$/.test(key) && Array.isArray(refs) && refs.length && refs.every(ref => Number.isInteger(ref) && ref > 0 && ref <= 300))) return cached.map;
    } catch { /* Rebuild a missing or invalid derived file. */ }
    const a = (await this.database(hafs.id, 'script')).prepare('SELECT ayah,text FROM words WHERE surah=? ORDER BY ayah,word').all(surah) as { ayah: number; text: string }[];
    const b = (await this.database(warsh.id, 'script')).prepare('SELECT ayah,text FROM words WHERE surah=? ORDER BY ayah,word').all(surah) as { ayah: number; text: string }[];
    const map = alignWarshSurah(a, b, surah === 1, surah);
    await mkdir(directory, { recursive: true });
    const temporary = path.join(directory, `${randomUUID()}.json`);
    try { await writeFile(temporary, JSON.stringify({ identity, map })); await rename(temporary, filename); }
    finally { await rm(temporary, { force: true }); }
    return map;
  }
  async assistantSources(query: AssistantQuranQuery): Promise<AssistantQuranSource[]> {
    // Validate even when no optional sources were requested.
    const ayahs = await this.ayahTexts(query);
    const selections = (['tafsir', 'translation'] as const).flatMap(kind => {
      if (!query[kind]) return [];
      const pack = this.packs.find(pack => pack.resource.id === query[kind]);
      const preset = pack && this.presetOf(pack);
      if (!pack || !preset || preset.profile !== 'hafs' || !(preset.kind === kind || kind === 'translation' && preset.kind === 'word-translation')) throw new Error('invalid-resource');
      return [{ pack, preset, kind }];
    });
    if (!selections.length) return [];
    const hafs = this.catalog().sources.find(source => source.kind === 'script' && source.profile === 'hafs');
    if (!hafs) throw new Error('invalid-resource');
    const map = query.profile === 'warsh' ? await this.overlap(query.surah) : null;
    const numbers = [...new Set(ayahs.flatMap(ayah => {
      const refs = map ? map[ayah.number] : [ayah.number];
      if (!refs?.length) throw new Error('ambiguous-alignment');
      return refs;
    }))].sort((a, b) => a - b);
    const flatten = (nodes: QuranRichNode[]): string => nodes.map(node => node.tag === 'text' ? node.text || '' : `${flatten(node.children || [])}${['p', 'div', 'br', 'h2', 'h3'].includes(node.tag) ? '\n' : ''}`).join('');
    const result: AssistantQuranSource[] = [];
    for (const ayah of numbers) for (const { pack, preset, kind } of selections) {
      let text: string;
      if (kind === 'tafsir') text = flatten((await this.commentary({ script: hafs.id, pack: pack.id, surah: query.surah, ayah })).nodes);
      else {
        const passage = await this.read({ script: hafs.id, surah: query.surah, from: ayah, ...(preset.kind === 'word-translation' ? { meanings: pack.id } : { translation: pack.id }) });
        const verse = passage.ayahs.find(entry => entry.number === ayah);
        text = preset.kind === 'word-translation' ? verse?.words.filter(word => !word.marker).map(word => word.meaning || '').join(' ') || '' : [verse?.translation?.text, ...(verse?.translation?.notes || [])].filter(Boolean).join('\n');
      }
      if (!text.trim()) throw new Error('invalid-package');
      result.push({ kind, resourceId: pack.resource.id, title: pack.resource.title, surah: query.surah, ayah, text, direction: kind === 'tafsir' ? 'rtl' : 'ltr' });
    }
    return result;
  }
  private async lexicalIndex(script: string): Promise<QuranLexicalIndex> {
    const cached = this.lexicalIndexes.get(script);
    if (cached) return cached;
    const database = await this.database(script, 'script');
    const index = new Map<string, Set<number>>();
    for (const row of database.prepare('SELECT surah,ayah,word,text FROM words').all() as Word[]) {
      if (marker(row.text)) continue;
      const key = `${row.surah}:${row.ayah}`;
      const positions = index.get(key) || new Set<number>();
      positions.add(row.word); index.set(key, positions);
    }
    this.lexicalIndexes.set(script, index);
    return index;
  }
  async read(query: QuranReadQuery): Promise<QuranPassage> {
    if (!Number.isInteger(query.surah) || query.surah < 1 || query.surah > 114 || !Number.isInteger(query.from) || query.from < 1 || query.from > 300) throw new Error('invalid-resource');
    const { preset } = this.source(query.script, 'script');
    if (query.translation && this.source(query.translation, 'translation').preset.profile !== preset.profile) throw new Error('invalid-resource');
    if (query.meanings && this.source(query.meanings, 'word-translation').preset.profile !== preset.profile) throw new Error('invalid-resource');
    if (query.transliteration && this.source(query.transliteration, 'word-transliteration').preset.profile !== preset.profile) throw new Error('invalid-resource');
    if (query.ayahTransliteration && this.source(query.ayahTransliteration, 'ayah-transliteration').preset.profile !== preset.profile) throw new Error('invalid-resource');
    const database = await this.database(query.script, 'script');
    const surahs = database.prepare('SELECT surah AS number, COUNT(DISTINCT ayah) AS count FROM words GROUP BY surah ORDER BY surah').all() as QuranPassage['surahs'];
    let basmala: string | undefined;
    // The surahs' names are the same in every reading; their verse counts come from this script, and the basmala from its own metadata.
    const named = this.catalog().sources.filter(source => source.kind === 'surahs');
    const metadata = named.find(source => source.profile === preset.profile) ?? named[0];
    if (metadata) {
      const names = (await this.database(metadata.id, 'surahs')).prepare('SELECT * FROM chapters').all() as { id: number; name_arabic: string; name_simple: string; bismillah_pre: number; revelation_place?: string; revelation_order?: number }[];
      for (const surah of surahs) { const name = names.find(value => value.id === surah.number); if (name) { surah.arabic = name.name_arabic; surah.name = name.name_simple; surah.revelationPlace = name.revelation_place; surah.revelationOrder = name.revelation_order; } }
      if (metadata.profile === preset.profile && query.from === 1 && names.find(value => value.id === query.surah)?.bismillah_pre === 1) {
        const opening = database.prepare('SELECT text FROM words WHERE surah=1 AND ayah=1 ORDER BY word').all() as { text: string }[];
        basmala = opening.filter(word => !marker(word.text)).map(word => word.text).join(' ');
      }
    }
    const lexical = await this.lexicalIndex(query.script);
    const references = database.prepare('SELECT DISTINCT ayah FROM words WHERE surah=? AND ayah>=? ORDER BY ayah LIMIT 21').all(query.surah, query.from) as { ayah: number }[];
    const ayahs: QuranAyah[] = [];
    for (const reference of references.slice(0, 20)) {
      const words = database.prepare('SELECT id, surah, ayah, word, text FROM words WHERE surah=? AND ayah=? ORDER BY word LIMIT 1000').all(query.surah, reference.ayah) as Word[];
      ayahs.push({ number: reference.ayah, compatibility: quranWordCompatibility(preset.profile, query.surah, reference.ayah), words: words.map(word => ({ position: word.word, text: word.text, marker: marker(word.text) })) });
    }
    if (query.translation) {
      const translation = await this.database(query.translation, 'translation');
      let encoding = this.translationEncodings.get(query.translation);
      if (!encoding) { encoding = translationEncoding(translation); this.translationEncodings.set(query.translation, encoding); }
      for (const ayah of ayahs) { const row = translation.prepare('SELECT text FROM translation WHERE sura=? AND ayah=?').get(query.surah, ayah.number) as { text: string } | undefined; if (row) ayah.translation = inlineTranslation(row.text, encoding); }
    }
    for (const [id, kind, table, property] of [[query.meanings, 'word-translation', 'word_translation', 'meaning'], [query.transliteration, 'word-transliteration', 'word_transliteration', 'transliteration']] as const) {
      const words = id ? await this.database(id, kind) : null;
      for (const ayah of ayahs) {
        const coverage = { installed: Boolean(id), missing: [] as string[], rejected: [] as string[] };
        (ayah.annotations ||= {})[property] = coverage;
        const rows = words?.prepare(`SELECT surah_number, ayah_number, word_number, text FROM ${table} WHERE surah_number=? AND ayah_number=?`).all(query.surah, ayah.number) as { surah_number: number; ayah_number: number; word_number: string; text: string }[] | undefined;
        const joined = new Map<string, string>();
        const duplicates = new Set<string>();
        // Installed transliteration/71 duplicates ba-dama and shifts subsequent entries in these
        // two ayahs. Keep them unavailable; 13:37 and 36:52 use generic isolated gaps instead.
        // Verified 2026-11-14: docs/features/QUL.md, KEY-171 installed-resource audit.
        const unsafe = kind === 'word-transliteration' && ['2:181', '8:6'].includes(`${query.surah}:${ayah.number}`);
        for (const row of rows || []) {
          const location = `${row.surah_number}:${row.ayah_number}:${row.word_number}`;
          if (!validateQuranWordLocation(location, lexical) || unsafe || !row.text?.trim() || duplicates.has(location)) { coverage.rejected.push(location); continue; }
          if (joined.has(location)) { joined.delete(location); duplicates.add(location); coverage.rejected.push(location); continue; }
          joined.set(location, row.text);
        }
        for (const word of ayah.words) {
          if (word.marker) continue;
          const location = `${query.surah}:${ayah.number}:${word.position}`;
          if (!validateQuranWordLocation(location, lexical)) continue;
          const text = joined.get(location);
          if (text !== undefined) word[property] = text;
          else if (id) coverage.missing.push(location);
        }
      }
    }
    if (query.ayahTransliteration) {
      const lines = await this.database(query.ayahTransliteration, 'ayah-transliteration');
      for (const ayah of ayahs) { const row = lines.prepare('SELECT text FROM transliterations WHERE sura=? AND ayah=?').get(query.surah, ayah.number) as { text: string } | undefined; if (row) ayah.transliteration = richText(row.text); }
    }
    return { profile: preset.profile, surah: query.surah, surahs, basmala, ayahs, next: references[20]?.ayah ?? null };
  }
  async search(script: string, text: string, options: Pick<QuranSearchQuery, 'translations' | 'includeScript' | 'limit' | 'offset'> = {}): Promise<QuranSearchHit[]> {
    if (!validQuranSearchQuery({ ...options, script, text })) throw new Error('invalid-resource');
    const active = this.source(script, 'script');
    const translations = (options.translations || []).map(id => {
      const source = this.source(id, 'translation');
      if (source.preset.profile !== active.preset.profile) throw new Error('invalid-resource');
      return id;
    });
    const terms = normalizeQuranSearch(text).trim().split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    const quoteFts = (token: string) => `"${token.replaceAll('"', '""')}"`;
    const exactMatch = terms.map(quoteFts).join(' AND ');
    const expandedMatch = terms.map(term => {
      const forms = quranSearchTermForms(term);
      return forms.length > 1 ? `(${forms.map(quoteFts).join(' OR ')})` : quoteFts(term);
    }).join(' AND ');
    const hasExpanded = expandedMatch !== exactMatch;

    const sources = [...(options.includeScript === false ? [] : [{ id: script, kind: 'script' as const }]), ...translations.map(id => ({ id, kind: 'translation' as const }))];
    const rankedHits: Array<QuranSearchHit & { _exact: boolean }> = [];
    // Bound both the source count and result count, giving every selected source a turn.
    const limit = options.limit ?? Math.max(1, Math.floor(100 / Math.max(sources.length, 1)));
    let skip = options.offset ?? 0;
    for (const source of sources) {
      const { pack, preset } = this.source(source.id, source.kind);
      const database = await this.database(source.id, source.kind);
      const sourceLimit = options.limit === undefined ? Math.min(30, limit) : limit - rankedHits.length;
      if (sourceLimit <= 0) break;

      const sourceMeta = { ...source, resourceId: pack.resource.id, title: pack.resource.title, language: preset.language };

      if (!hasExpanded) {
        const rows = database.prepare(
          'SELECT surah, ayah, original AS text FROM baglib_search WHERE baglib_search MATCH ? ORDER BY rank, CAST(surah AS INTEGER), CAST(ayah AS INTEGER) LIMIT ? OFFSET ?'
        ).all(exactMatch, sourceLimit, skip) as QuranSearchHit[];
        if (skip) {
          const total = (database.prepare('SELECT count(*) AS n FROM baglib_search WHERE baglib_search MATCH ?').get(exactMatch) as { n: number }).n;
          skip = Math.max(0, skip - total);
        }
        rankedHits.push(...rows.map(hit => ({ ...hit, source: sourceMeta, _exact: true })));
      } else {
        const exactCount = (database.prepare('SELECT count(*) AS n FROM baglib_search WHERE baglib_search MATCH ?').get(exactMatch) as { n: number }).n;
        const sourceRows: Array<QuranSearchHit & { _exact: boolean }> = [];

        if (skip < exactCount) {
          const takeExact = Math.min(sourceLimit, exactCount - skip);
          const exactRows = database.prepare(
            'SELECT surah, ayah, original AS text FROM baglib_search WHERE baglib_search MATCH ? ORDER BY rank, CAST(surah AS INTEGER), CAST(ayah AS INTEGER) LIMIT ? OFFSET ?'
          ).all(exactMatch, takeExact, skip) as QuranSearchHit[];
          sourceRows.push(...exactRows.map(hit => ({ ...hit, source: sourceMeta, _exact: true })));
        }

        const remaining = sourceLimit - sourceRows.length;
        if (remaining > 0) {
          const extraSkip = Math.max(0, skip - exactCount);
          const extraRows = database.prepare(
            'SELECT surah, ayah, original AS text FROM baglib_search WHERE baglib_search MATCH ? AND rowid NOT IN (SELECT rowid FROM baglib_search WHERE baglib_search MATCH ?) ORDER BY rank, CAST(surah AS INTEGER), CAST(ayah AS INTEGER) LIMIT ? OFFSET ?'
          ).all(expandedMatch, exactMatch, remaining, extraSkip) as QuranSearchHit[];
          sourceRows.push(...extraRows.map(hit => ({ ...hit, source: sourceMeta, _exact: false })));
        }

        if (skip) {
          const total = (database.prepare('SELECT count(*) AS n FROM baglib_search WHERE baglib_search MATCH ?').get(expandedMatch) as { n: number }).n;
          skip = Math.max(0, skip - total);
        }
        rankedHits.push(...sourceRows);
      }

      if (options.limit !== undefined && rankedHits.length >= limit) break;
    }
    const normText = normalizeQuranSearch(text).trim();
    if (terms.length > 1 && normText.length >= 3) {
      rankedHits.sort((a, b) =>
        (Number(b._exact) - Number(a._exact)) ||
        (Number(normalizeQuranSearch(b.text).includes(normText)) - Number(normalizeQuranSearch(a.text).includes(normText)))
      );
    }
    return rankedHits.map(({ _exact: _ignored, ...hit }) => hit);
  }
  private english = new Map<string, boolean>();
  /** Packs do not say their language, so it is told by a word no other language has so often. */
  private async englishTranslations(): Promise<string[]> {
    const found: string[] = [];
    for (const source of this.catalog().sources.filter(item => item.kind === 'translation' && item.profile === 'hafs')) {
      if (!this.english.has(source.id)) {
        try {
          const database = await this.database(source.id, 'translation');
          this.english.set(source.id, (database.prepare(`SELECT count(*) AS n FROM baglib_search WHERE baglib_search MATCH '"the"'`).get() as { n: number }).n > 2000);
        } catch { continue; }
      }
      if (this.english.get(source.id)) found.push(source.id);
    }
    return found;
  }
  /**
   * KEY-533: where a word is, with the translations beside it. An Arabic word is grouped by its word-by-word meaning; an
   * English one by the Arabic word that has it. Null when there is no translation to show.
   */
  async renderings(query: RenderingQuery): Promise<QuranRenderings | null> {
    const { sources } = this.catalog();
    const script = sources.find(item => item.kind === 'script' && item.profile === 'hafs');
    const english = await this.englishTranslations();
    const wordSource = sources.find(item => item.kind === 'word-translation' && item.profile === 'hafs');
    if (!script || (!english.length && !wordSource)) return null;
    const scriptDb = await this.database(script.id, 'script');
    const meaningOf = wordSource ? (await this.database(wordSource.id, 'word-translation')).prepare('SELECT text FROM word_translation WHERE surah_number=? AND ayah_number=? AND word_number=? LIMIT 1') : null;
    const meaning = (surah: number, ayah: number, word: number) => ((meaningOf?.get(surah, ayah, String(word)) as { text: string } | undefined)?.text ?? '').trim();
    const ayahOf = scriptDb.prepare('SELECT word, text FROM words WHERE surah=? AND ayah=? ORDER BY word');
    const wordsOf = (surah: number, ayah: number) => ayahOf.all(surah, ayah) as { word: number; text: string }[];
    const titles = english.map(id => ({ id, title: sources.find(item => item.id === id)!.title }));
    const shown = await Promise.all(titles.slice(0, 4).map(async ({ id, title }) => { const database = await this.database(id, 'translation'); return { title, encoding: translationEncoding(database), read: database.prepare('SELECT text FROM translation WHERE sura=? AND ayah=? LIMIT 1') }; }));
    const translated = (surah: number, ayah: number) => shown.flatMap(({ title, read, encoding }) => { const row = read.get(surah, ayah) as { text: string } | undefined; return row?.text ? [{ title, text: inlineTranslation(row.text, encoding).text }] : []; });
    const groups = new Map<string, { label: string; places: { surah: number; ayah: number; word: number }[] }>();
    const put = (label: string, place: { surah: number; ayah: number; word: number }) => {
      const key = label.toLowerCase();
      const group = groups.get(key) ?? { label, places: [] };
      group.places.push(place); groups.set(key, group);
    };
    if (query.language === 'ar') {
      const forms = new Set(arabicForms(query.text).map(form => normalizeQuranSearch(form)));
      const match = [...forms].map(form => `"${form.replaceAll('"', '""')}"`).join(' OR ');
      const rows = scriptDb.prepare('SELECT surah, ayah FROM baglib_search WHERE baglib_search MATCH ? ORDER BY CAST(surah AS INTEGER), CAST(ayah AS INTEGER)').all(match) as { surah: number; ayah: number }[];
      for (const { surah, ayah } of rows) for (const { word, text } of wordsOf(surah, ayah)) {
        if (marker(text) || !quranSearchForms(text).some(form => forms.has(form))) continue;
        put(renderingLabel(meaning(surah, ayah, word)), { surah, ayah, word });
      }
    } else {
      const forms = new Set(englishForms(query.text));
      const match = [...forms].map(form => `"${form.replaceAll('"', '""')}"`).join(' OR ');
      const seen = new Set<string>();
      for (const id of english) {
        const rows = (await this.database(id, 'translation')).prepare('SELECT surah, ayah FROM baglib_search WHERE baglib_search MATCH ? ORDER BY CAST(surah AS INTEGER), CAST(ayah AS INTEGER)').all(match) as { surah: number; ayah: number }[];
        for (const { surah, ayah } of rows) {
          if (seen.has(`${surah}:${ayah}`)) continue;
          seen.add(`${surah}:${ayah}`);
          const words = wordsOf(surah, ayah).filter(({ text }) => !marker(text));
          const hit = words.find(({ word }) => textWords(meaning(surah, ayah, word)).some(item => forms.has(item.forms[0])));
          put(hit ? hit.text.replace(/[\u06D6-\u06DC\u06DE-\u06E4\u06E9-\u06ED]/gu, '') : '', { surah, ayah, word: hit?.word ?? 0 });
        }
      }
    }
    const ordered = [...groups].sort(([a, first], [b, second]) => Number(!a) - Number(!b) || second.places.length - first.places.length || a.localeCompare(b));
    return {
      total: ordered.reduce((sum, [, group]) => sum + group.places.length, 0),
      more: ordered.length > RENDERING_GROUPS,
      groups: ordered.slice(0, RENDERING_GROUPS).map(([key, group]) => ({
        key, label: group.label, count: group.places.length,
        examples: group.places.slice(0, RENDERING_EXAMPLES).map(({ surah, ayah, word }) => {
          const words = wordsOf(surah, ayah).filter(({ text }) => !marker(text));
          let text = '', from = 0, to = 0;
          for (const item of words) { if (text) text += ' '; if (item.word === word) { from = text.length; to = from + item.text.length; } text += item.text; }
          return { target: `quran:hafs:${surah}:${ayah}`, surah: Number(surah), ayah: Number(ayah), text, from, to, translations: translated(surah, ayah) };
        }),
      })),
    };
  }
  /** KEY-531: a phrase in the ayahs, or in the first translation of the language. Null when that text is not installed. */
  async phrase(query: PhraseQuery): Promise<PhraseResult | null> {
    const slots = parsePhrase(query.text);
    if (!slots) throw new Error('invalid-resource');
    const { sources } = this.catalog();
    const english = query.language === 'en' ? await this.englishTranslations() : [];
    const source = query.language === 'ar' ? sources.find(item => item.kind === 'script' && item.profile === 'hafs') ?? sources.find(item => item.kind === 'script')
      : sources.find(item => item.id === english[0]);
    if (!source) return null;
    const database = await this.database(source.id, source.kind);
    const arabic = query.language === 'ar';
    const counter = new PhraseCounter(slots, arabic ? words => words.map(word => word.text.replace(/[\u06D6-\u06DC\u06DE-\u06E4\u06E9-\u06EC]/gu, '')).join(' ') : undefined);
    const match = phraseIndexQuery(arabic ? joinVocative(slots) : slots, normalizeQuranSearch, false);
    const rows = database.prepare(`SELECT surah, ayah, original AS text FROM baglib_search ${match ? 'WHERE baglib_search MATCH ?' : ''} ORDER BY CAST(surah AS INTEGER), CAST(ayah AS INTEGER)`).all(...(match ? [match] : [])) as { surah: number; ayah: number; text: string }[];
    for (const row of rows) {
      // Uthmani words are found under each of their ordinary spellings, as the search finds them.
      const words = arabic ? ayahWords(row.text) : textWords(row.text);
      counter.add(row.text, words, { target: `quran:${source.profile ?? 'hafs'}:${row.surah}:${row.ayah}`, place: String(row.surah) });
    }
    return counter.result(false);
  }
  async commentary(query: { script: string; pack: string; surah: number; ayah: number }): Promise<QuranCommentary> {
    const scriptSource = this.source(query.script, 'script');
    const tafsirSource = this.source(query.pack, 'tafsir');
    if (scriptSource.preset.profile !== tafsirSource.preset.profile || !Number.isInteger(query.surah) || query.surah < 1 || query.surah > 114 || !Number.isInteger(query.ayah) || query.ayah < 1 || query.ayah > 300) throw new Error('invalid-resource');
    const database = await this.database(query.pack, 'tafsir');
    const seen = new Set<string>();
    let key = `${query.surah}:${query.ayah}`;
    while (!seen.has(key) && seen.size < 32) {
      seen.add(key);
      const row = database.prepare('SELECT text, group_ayah_key, from_ayah, to_ayah FROM tafsir WHERE ayah_key=?').get(key) as { text: string; group_ayah_key: string; from_ayah: string; to_ayah: string } | undefined;
      if (!row) break;
      if (row.text) return { from: row.from_ayah, to: row.to_ayah, nodes: richText(row.text) };
      key = row.group_ayah_key;
    }
    throw new Error('invalid-package');
  }
  async inspectAyah(query: { script: string; layout?: string; surah: number; ayah: number }) {
    const passage = await this.read({ script: query.script, surah: query.surah, from: query.ayah });
    const ayah = passage.ayahs.find(value => value.number === query.ayah);
    if (!ayah) throw new Error('invalid-resource');
    let imlaey: string | null = null;
    if (query.layout) {
      const layoutSource = this.source(query.layout, 'mushaf-layout');
      if (layoutSource.preset.profile === passage.profile) {
        const database = await this.database(query.layout, 'mushaf-layout');
        const pages = database.prepare('SELECT words_json FROM pages WHERE page_number IN (SELECT page_number FROM page_ayahs WHERE surah=? AND ayah=?) ORDER BY page_number').all(query.surah, query.ayah) as { words_json: string }[];
        const words = pages.flatMap(page => JSON.parse(page.words_json) as QuranMushafWord[]).filter(word => word.surah === query.surah && word.ayah === query.ayah && word.type !== 'aya-mark');
        if (words.length && words.every(word => word.imlaey)) {
          imlaey = words.map(word => parseHTML(`<html><body>${word.imlaey}</body></html>`).document.body.textContent).join(' ');
        }
      }
    }
    return { surah: query.surah, ayah: query.ayah, profile: passage.profile, canonical: ayah.words.map(word => word.text).join(' '), imlaey };
  }
  async mushafPage(packId: string, pageNumber: number, scriptId?: string): Promise<QuranMushafPage> {
    if (scriptId && this.source(scriptId, 'script').preset.profile === 'warsh') {
      if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > 604) throw new Error('invalid-resource');
      const layout = await this.warshLayout(packId, scriptId);
      const page = layout.pages.get(pageNumber);
      if (!page) throw new Error('invalid-resource');
      const font = this.catalog().sources.find(source => source.kind === 'font' && source.profile === 'warsh');
      if (!font) throw new Error('invalid-resource');
      const { pack } = this.source(font.id, 'font');
      const index = pack.files.findIndex(file => file.type === 'font');
      const directory = await realpath(path.join(this.root, 'packs', pack.id));
      const filename = await realpath(path.join(directory, `${index}.bin`));
      if (path.dirname(filename) !== directory) throw new Error('invalid-resource');
      return { ...page, fontUrl: `baglib-asset://${filename.replace(/\\/g, '/')}` };
    }
    if (this.catalog().sources.find(source => source.id === packId)?.kind === 'glyph-layout') return this.glyphPage(packId, pageNumber);
    if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > 604) throw new Error('invalid-resource');
    const { preset } = this.source(packId, 'mushaf-layout');
    const database = await this.database(packId, 'mushaf-layout');
    const row = database.prepare('SELECT page_number, surah_start, ayah_start, surah_end, ayah_end, svg, words_json FROM pages WHERE page_number = ?').get(pageNumber) as {
      page_number: number;
      surah_start: number;
      ayah_start: number;
      surah_end: number;
      ayah_end: number;
      svg: string;
      words_json: string;
    } | undefined;
    if (!row) throw new Error('invalid-resource');
    const countRow = database.prepare('SELECT COUNT(*) AS total FROM pages').get() as { total: number };
    const words = await this.placedWords(database, JSON.parse(row.words_json) as QuranMushafWord[], preset.profile, scriptId);
    return {
      pageNumber: row.page_number,
      totalPages: countRow?.total || 604,
      surahStart: row.surah_start,
      ayahStart: row.ayah_start,
      surahEnd: row.surah_end,
      ayahEnd: row.ayah_end,
      svg: row.svg,
      profile: preset.profile,
      words,
    };
  }
  /** Gives each drawn word its place in the text of its ayah; an ayah that began a page before is counted from its beginning. */
  private async placedWords(database: Database.Database, words: QuranMushafWord[], profile: string, scriptId?: string): Promise<QuranMushafWord[]> {
    const script = scriptId ?? this.catalog().sources.find(source => source.kind === 'script' && source.profile === profile)?.id;
    if (!script) return words;
    const text = (await this.database(script, 'script')).prepare('SELECT word AS position, text FROM words WHERE surah=? AND ayah=? ORDER BY word');
    const pages = database.prepare('SELECT words_json FROM pages WHERE page_number IN (SELECT page_number FROM page_ayahs WHERE surah=? AND ayah=?) ORDER BY page_number');
    const isWord = (word: QuranMushafWord) => word.type !== 'aya-mark';
    const places = new Map<string, Map<number, number>>();
    for (const word of words) {
      const key = `${word.surah}:${word.ayah}`;
      if (!isWord(word) || places.has(key)) continue;
      const own = (from: QuranMushafWord[]) => from.filter(item => isWord(item) && item.surah === word.surah && item.ayah === word.ayah);
      const here = own(words);
      const spoken = (text.all(word.surah, word.ayah) as { position: number; text: string }[]).filter(item => !marker(item.text));
      const drawnOn = pages.all(word.surah, word.ayah) as { words_json: string }[], whole = drawnOn.length > 1 ? drawnOn.flatMap(page => own(JSON.parse(page.words_json) as QuranMushafWord[])) : here;
      places.set(key, alignWords(whole.map(item => ({ index: item.wordIndex, text: item.textHafs || item.canonicalText || item.imlaey || '' })), spoken));
    }
    return words.map(word => { const position = isWord(word) ? places.get(`${word.surah}:${word.ayah}`)?.get(word.wordIndex) : undefined; return position ? { ...word, position } : word; });
  }
  async mushafPageForAyah(packId: string, surah: number, ayah: number, scriptId?: string): Promise<{ pageNumber: number }> {
    if (!Number.isInteger(surah) || surah < 1 || surah > 114 || !Number.isInteger(ayah) || ayah < 1 || ayah > 300) throw new Error('invalid-resource');
    if (scriptId && this.source(scriptId, 'script').preset.profile === 'warsh') {
      const layout = await this.warshLayout(packId, scriptId);
      const pageNumber = layout.references.get(`${surah}:${ayah}`);
      if (!pageNumber) throw new Error('invalid-resource');
      return { pageNumber };
    }
    if (this.catalog().sources.find(source => source.id === packId)?.kind === 'glyph-layout') {
      const words = await this.database(this.layoutSet(packId).script.id, 'glyph-script');
      const word = words.prepare('SELECT id FROM words WHERE surah=? AND ayah=? ORDER BY word LIMIT 1').get(surah, ayah) as { id: number } | undefined;
      const layout = await this.database(packId, 'glyph-layout');
      const row = word && layout.prepare('SELECT page_number FROM pages WHERE first_word_id<=? AND last_word_id>=? ORDER BY page_number LIMIT 1').get(word.id, word.id) as { page_number: number } | undefined;
      if (!row) throw new Error('invalid-resource');
      return { pageNumber: row.page_number };
    }
    this.source(packId, 'mushaf-layout');
    const database = await this.database(packId, 'mushaf-layout');
    const row = database.prepare('SELECT page_number FROM page_ayahs WHERE surah = ? AND ayah = ? ORDER BY page_number ASC LIMIT 1').get(surah, ayah) as { page_number: number } | undefined;
    if (!row) throw new Error('invalid-resource');
    return { pageNumber: row.page_number };
  }
  /** The page of each reference ("2:142"), in one request: the starts of the surahs, or the ends of the juz. */
  async mushafPagesForAyahs(packId: string, references: string[], scriptId?: string): Promise<number[]> {
    const pages: number[] = [];
    for (const reference of references) { const [surah, ayah] = reference.split(':').map(Number); pages.push((await this.mushafPageForAyah(packId, surah, ayah, scriptId)).pageNumber); }
    return pages;
  }
  async recitationAudio(packId: string, surah: number, ayah: number): Promise<QuranAyahAudio> {
    if (!Number.isInteger(surah) || surah < 1 || surah > 114 || !Number.isInteger(ayah) || ayah < 1 || ayah > 300) throw new Error('invalid-resource');
    const row = (await this.recitationSurah(packId, surah)).find(value => value.ayah === ayah);
    if (!row) throw new Error('invalid-resource');
    return row;
  }
  async recitationSurah(packId: string, surah: number): Promise<QuranAyahAudio[]> {
    if (!Number.isInteger(surah) || surah < 1 || surah > 114) throw new Error('invalid-resource');
    const { preset } = this.source(packId, 'recitation');
    const database = await this.database(packId, 'recitation');
    const rows = database.prepare('SELECT surah_number, ayah_number, audio_url, duration, segments FROM verses WHERE surah_number = ? ORDER BY ayah_number ASC').all(surah) as {
      surah_number: number;
      ayah_number: number;
      audio_url: string;
      duration: number | null;
      segments: string | null;
    }[];
    const seen = new Set<number>();
    return rows.map(row => {
      const reference = new URL(row.audio_url).pathname.match(/\/(\d{3})(\d{3})\.mp3$/);
      const localAyah = Number(reference?.[2]);
      if (!reference || Number(reference[1]) !== surah || localAyah < 1 || localAyah > 300 || seen.has(localAyah)) throw new Error('invalid-resource');
      seen.add(localAyah);
      let segments: QuranAudioSegment[] = [];
      if (row.segments) {
        try {
          const parsed = JSON.parse(row.segments);
          if (Array.isArray(parsed)) {
            segments = parsed.filter(s => Array.isArray(s) && s.length >= 4 && typeof s[2] === 'number' && typeof s[3] === 'number');
          }
        } catch {}
      }
      return {
        surah: row.surah_number,
        ayah: localAyah,
        audioUrl: row.audio_url,
        duration: row.duration ?? null,
        segments,
        profile: preset.profile,
      };
    }).sort((first, second) => first.ayah - second.ayah);
  }
  async morphology(script: string, surah: number, ayah: number): Promise<import('../../../shared/types/quran').QuranMorphology[]> {
    if (this.source(script, 'script').preset.profile !== 'hafs' || !Number.isInteger(surah) || surah < 1 || surah > 114 || !Number.isInteger(ayah) || ayah < 1 || ayah > 300) throw new Error('invalid-resource');
    const lexical = await this.lexicalIndex(script);
    const values = new Map<string, import('../../../shared/types/quran').QuranMorphology>();
    for (const position of lexical.get(`${surah}:${ayah}`) || []) {
      const location = `${surah}:${ayah}:${position}`;
      if (validateQuranWordLocation(location, lexical)) values.set(location, { location, missing: [], uninstalled: [], rejected: [] });
    }
    for (const family of ['root', 'lemma', 'stem'] as const) {
      const kind = `word-${family}`;
      const source = this.catalog().sources.find(item => item.kind === kind && item.profile === 'hafs');
      if (!source) { for (const record of values.values()) record.uninstalled!.push(family); continue; }
      const database = await this.database(source.id, kind);
      const field = family === 'root' ? 'arabic_trilateral' : 'text';
      const rows = database.prepare(`SELECT link.word_location AS location, entry.${field} AS text FROM ${family}_words link JOIN ${family}s entry ON entry.id=link.${family}_id WHERE link.word_location GLOB ?`).all(`${surah}:${ayah}:*`) as { location: string; text: string }[];
      const duplicates = new Set<string>();
      const rejected: string[] = [];
      for (const row of rows) {
        const record = validateQuranWordLocation(row.location, lexical) && values.get(row.location);
        if (!record || !row.text?.trim() || duplicates.has(row.location)) { console.warn('Quran morphology location rejected', family, row.location); rejected.push(row.location); continue; }
        if (record[family] !== undefined) { delete record[family]; duplicates.add(row.location); rejected.push(row.location); continue; }
        record[family] = row.text;
      }
      for (const record of values.values()) {
        if (!record[family]) record.missing!.push(family);
        record.rejected!.push(...rejected);
      }
    }
    return [...values.values()].sort((first, second) => Number(first.location.split(':')[2]) - Number(second.location.split(':')[2]));
  }
  private async frequencySource(family: QuranFrequencyFamily) {
    const kind = `word-${family}`;
    const source = this.catalog().sources.find(item => item.kind === kind);
    if (!source) throw new Error('missing-resource');
    return { database: await this.database(source.id, kind), field: family === 'root' ? 'arabic_trilateral' : 'text' };
  }
  /** Counts come from the installed morphology pack's word links, never from matching text. */
  async frequency(query: QuranFrequencyQuery): Promise<QuranFrequency> {
    const { family, surah } = query;
    const { database, field } = await this.frequencySource(family);
    const within = surah ? 'WHERE link.word_location GLOB ?' : '';
    // The pack's own total agrees with the Quranic Arabic Corpus. Its word links run wider for 14 roots: they
    // also tie names and compounds such as محمد and يومئذ to a root. The total covers the whole Quran only.
    const hasTotal = !surah && (database.pragma(`table_info(${family}s)`) as { name: string }[]).some(column => column.name === 'words_count');
    const links = database.prepare(`SELECT entry.id AS id, entry.${field} AS text, link.word_location AS location${hasTotal ? ', entry.words_count AS stated' : ''} FROM ${family}_words link JOIN ${family}s entry ON entry.id=link.${family}_id ${within}`).all(...(surah ? [`${surah}:*`] : [])) as { id: number; text: string; location: string; stated?: number }[];
    const script = this.catalog().sources.find(source => source.kind === 'script' && source.profile === 'hafs');
    if (!script) throw new Error('missing-resource');
    const lexical = await this.lexicalIndex(script.id);
    const grouped = new Map<number, { text: string; count: number; stated?: number }>();
    for (const link of links) {
      if (!validateQuranWordLocation(link.location, lexical)) { console.warn('Quran frequency location rejected', family, link.location); continue; }
      const row = grouped.get(link.id) || { text: link.text, count: 0, ...(hasTotal ? { stated: link.stated } : {}) };
      row.count++; grouped.set(link.id, row);
    }
    const rows = [...grouped.values()].sort((a, b) => b.count - a.count || a.text.localeCompare(b.text));
    const wanted = frequencyText(query.text ?? '');
    return { family, total: rows.reduce((sum, row) => sum + row.count, 0), distinct: rows.length, rows: rows.filter(row => frequencyText(row.text).includes(wanted)).slice(0, query.limit ?? 100) };
  }
  async frequencyPlaces(family: QuranFrequencyFamily, text: string): Promise<QuranFrequencyPlace[]> {
    const { database, field } = await this.frequencySource(family);
    const rows = database.prepare(`SELECT link.word_location AS location FROM ${family}_words link JOIN ${family}s entry ON entry.id=link.${family}_id WHERE entry.${field}=?`).all(text) as { location: string }[];
    const script = this.catalog().sources.find(source => source.kind === 'script' && source.profile === 'hafs');
    if (!script) throw new Error('missing-resource');
    const lexical = await this.lexicalIndex(script.id);
    const places = new Map<string, QuranFrequencyPlace>();
    for (const { location } of rows) {
      const valid = validateQuranWordLocation(location, lexical);
      if (!valid) { console.warn('Quran occurrence location rejected', family, location); continue; }
      const { surah, ayah } = valid;
      const key = `${surah}:${ayah}`;
      places.set(key, { surah, ayah, count: (places.get(key)?.count ?? 0) + 1 });
    }
    return [...places.values()].sort((first, second) => first.surah - second.surah || first.ayah - second.ayah);
  }
  /** KEY-534: the words of the root a word has in the Quran; null when it is not there or the roots are not installed. */
  async wordFamily(word: string): Promise<QuranRootWordsResult | null> {
    const script = this.catalog().sources.find(source => source.kind === 'script' && source.profile === 'hafs');
    if (!script) return null;
    const roots = await this.frequencySource('root').then(found => found.database, () => null);
    if (!roots) return null;
    const database = await this.database(script.id, 'script');
    const forms = new Set(arabicForms(word).map(form => normalizeQuranSearch(form)));
    const match = [...forms].map(form => `"${form.replaceAll('"', '""')}"`).join(' OR ');
    const ayahs = database.prepare('SELECT surah, ayah FROM baglib_search WHERE baglib_search MATCH ? LIMIT 200').all(match) as { surah: number; ayah: number }[];
    const wordsOf = database.prepare('SELECT word, text FROM words WHERE surah=? AND ayah=?');
    const rootOf = roots.prepare('SELECT entry.arabic_trilateral AS root FROM root_words link JOIN roots entry ON entry.id=link.root_id WHERE link.word_location=?');
    const counts = new Map<string, number>();
    for (const { surah, ayah } of ayahs) for (const item of wordsOf.all(surah, ayah) as { word: number; text: string }[]) {
      if (marker(item.text) || !quranSearchForms(item.text).some(form => forms.has(form))) continue;
      for (const { root } of rootOf.all(`${surah}:${ayah}:${item.word}`) as { root: string }[]) counts.set(root, (counts.get(root) ?? 0) + 1);
    }
    const root = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
    return root ? this.rootWords(root, 30) : null;
  }
  async rootWords(text: string, limit = 10): Promise<QuranRootWordsResult> {
    const { database } = await this.frequencySource('root');
    const wanted = frequencyText(text);
    if (!wanted) throw new Error('invalid-resource');
    const rootEntries = database.prepare(`SELECT id, arabic_trilateral AS text, words_count AS stated FROM roots`).all() as { id: number; text: string; stated?: number }[];
    const entry = rootEntries.find(r => frequencyText(r.text) === wanted);
    if (!entry) return { root: text.trim(), total: 0, words: [] };
    const rows = database.prepare(`SELECT word_location AS location FROM root_words WHERE root_id=?`).all(entry.id) as { location: string }[];
    const script = this.catalog().sources.find(source => source.kind === 'script' && source.profile === 'hafs');
    if (!script) throw new Error('missing-resource');
    const scriptDb = await this.database(script.id, 'script');
    const lexical = await this.lexicalIndex(script.id);
    const wordStmt = scriptDb.prepare(`SELECT text FROM words WHERE surah=? AND ayah=? AND word=?`);
    const meaningsSource = this.catalog().sources.find(source => source.kind === 'word-translation' && source.profile === 'hafs');
    const meaningsDb = meaningsSource ? await this.database(meaningsSource.id, 'word-translation') : null;
    const meaningStmt = meaningsDb ? meaningsDb.prepare(`SELECT text FROM word_translation WHERE surah_number=? AND ayah_number=? AND word_number=? LIMIT 1`) : null;
    const counts = new Map<string, { word: string; count: number; meaning?: string }>();
    let total = 0;
    for (const { location } of rows) {
      const valid = validateQuranWordLocation(location, lexical);
      if (!valid) continue;
      const wRow = wordStmt.get(valid.surah, valid.ayah, valid.word) as { text: string } | undefined;
      if (!wRow?.text || marker(wRow.text)) continue;
      total += 1;
      const item = counts.get(wRow.text) ?? { word: wRow.text, count: 0 };
      item.count += 1;
      if (!item.meaning && meaningStmt) {
        const mRow = meaningStmt.get(valid.surah, valid.ayah, String(valid.word)) as { text: string } | undefined;
        if (mRow?.text?.trim()) item.meaning = mRow.text.trim();
      }
      counts.set(wRow.text, item);
    }
    const words: QuranRootWordStat[] = [...counts.values()]
      .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word))
      .slice(0, Math.max(1, Math.min(50, limit)));
    return { root: entry.text, total: entry.stated ?? total, words };
  }
  private warshLayout(packId: string, scriptId: string): Promise<WarshLayout> {
    this.source(packId, 'mushaf-layout');
    if (this.source(scriptId, 'script').preset.profile !== 'warsh') throw new Error('invalid-resource');
    const key = `${packId}:${scriptId}`;
    const cached = this.warshLayouts.get(key);
    if (cached) return cached;
    const pending = (async () => {
      const template = await this.database(packId, 'mushaf-layout');
      const pages = template.prepare('SELECT page_number,words_json FROM pages ORDER BY page_number').all() as { page_number: number; words_json: string }[];
      const script = await this.database(scriptId, 'script');
      const words = script.prepare('SELECT id,surah,ayah,word,text FROM words ORDER BY surah,ayah,word').all() as WarshLayoutWord[];
      return buildWarshLayout(pages.map(page => ({ pageNumber: page.page_number, words: JSON.parse(page.words_json) as QuranMushafWord[] })), words);
    })();
    this.warshLayouts.set(key, pending);
    void pending.catch(() => this.warshLayouts.delete(key));
    return pending;
  }
  /** The script and font that belong to an installed layout. */
  private layoutSet(packId: string): { set: QuranMushafSet; script: QuranPack; font: QuranPack } {
    const layout = this.packs.find(pack => pack.id === packId);
    const set = layout && mushafSetOfLayout(layout.resource.id);
    const script = set && this.packOf(set.script), font = set && this.packOf(set.font);
    if (!set || !script || !font) throw new Error('invalid-resource');
    return { set, script, font };
  }
  private async glyphPage(packId: string, pageNumber: number): Promise<QuranMushafPage> {
    const { set, script: glyph, font } = this.layoutSet(packId);
    if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > set.pages) throw new Error('invalid-resource');
    const canonical = this.catalog().sources.find(source => source.kind === 'script' && source.profile === 'hafs');
    if (!canonical) throw new Error('invalid-resource');
    const layout = await this.database(packId, 'glyph-layout');
    const glyphs = await this.database(glyph.id, 'glyph-script');
    const script = await this.database(canonical.id, 'script');
    const { pack: fonts } = this.source(font.id, 'font');
    const index = set.kind === 'text' ? fonts.files.findIndex(file => file.type === 'font') : pageFontIndex(fonts, pageNumber);
    if (index < 0) throw new Error('invalid-resource');
    const fontPath = await realpath(path.join(this.root, 'packs', fonts.id, `${index}.bin`));
    if (path.dirname(fontPath) !== await realpath(path.join(this.root, 'packs', fonts.id))) throw new Error('invalid-resource');
    const lexical = await this.lexicalIndex(canonical.id);
    const rows = layout.prepare('SELECT line_number,line_type,is_centered,first_word_id,last_word_id,surah_number FROM pages WHERE page_number=? ORDER BY line_number').all(pageNumber) as { line_number: number; line_type: string; is_centered: number; first_word_id: number; last_word_id: number; surah_number: number }[];
    if (!rows.length || rows.length > 20) throw new Error('invalid-package');
    const words: QuranMushafWord[] = [];
    const lines: NonNullable<QuranMushafPage['glyphLines']> = [];
    for (const row of rows) {
      const tokens = row.line_type === 'ayah' ? glyphs.prepare('SELECT id,surah,ayah,word,text FROM words WHERE id BETWEEN ? AND ? ORDER BY id').all(row.first_word_id, row.last_word_id) as Word[] : [];
      const lineWords = tokens.map(token => {
        // By place, which is indexed; the same place must also have the same id.
        const original = script.prepare('SELECT id,surah,ayah,word,text FROM words WHERE surah=? AND ayah=? AND word=?').get(token.surah, token.ayah, token.word) as Word | undefined;
        if (!original || original.id !== token.id) throw new Error('invalid-package');
        if (!marker(original.text) && !validateQuranWordLocation(`${token.surah}:${token.ayah}:${token.word}`, lexical)) throw new Error('invalid-package');
        words.push({ id: String(token.id), surah: token.surah, ayah: token.ayah, wordIndex: token.word, type: marker(original.text) ? 'aya-mark' : 'text', line: row.line_number, textHafs: original.text });
        return { surah: token.surah, ayah: token.ayah, position: token.word, glyph: token.text, text: original.text };
      });
      lines.push({ number: row.line_number, type: row.line_type, centered: Boolean(row.is_centered), surah: Number(row.surah_number) || 0, words: lineWords });
    }
    if (!words.length) throw new Error('invalid-package');
    const basmala = (script.prepare('SELECT text FROM words WHERE surah=1 AND ayah=1 ORDER BY word').all() as { text: string }[]).filter(word => !marker(word.text)).map(word => word.text).join(' ');
    const basmalaWords = set.kind === 'text' ? (glyphs.prepare('SELECT text FROM words WHERE surah=1 AND ayah=1 ORDER BY word LIMIT 4').all() as { text: string }[]).map(word => word.text).join(' ') : undefined;
    return { pageNumber, totalPages: set.pages, profile: 'hafs', mushafSet: set.id, ...(set.kind === 'text' ? { textFont: true, basmalaWords } : {}), svg: '', fontUrl: `baglib-asset://${fontPath.replace(/\\/g, '/')}`, basmala, glyphLines: lines, words, surahStart: words[0].surah, ayahStart: words[0].ayah, surahEnd: words[words.length - 1].surah, ayahEnd: words[words.length - 1].ayah };
  }
  async mutashabihat(script: string, surah: number, ayah: number): Promise<import('../../../shared/types/quran').QuranPhraseMatch[]> {
    if (this.source(script, 'script').preset.profile !== 'hafs' || !Number.isInteger(surah) || surah < 1 || surah > 114 || !Number.isInteger(ayah) || ayah < 1 || ayah > 300) throw new Error('invalid-resource');
    const source = this.catalog().sources.find(item => item.kind === 'mutashabihat');
    if (!source) return [];
    const { pack } = this.source(source.id, 'mutashabihat');
    const read = async (name: string) => {
      const index = pack.files.findIndex(file => file.name === name && file.type === 'json');
      if (index < 0 || pack.files[index].bytes > 8 * 1024 * 1024) throw new Error('invalid-package');
      const directory = await realpath(path.join(this.root, 'packs', pack.id));
      const filename = await realpath(path.join(directory, `${index}.json`));
      if (path.dirname(filename) !== directory) throw new Error('invalid-resource');
      return JSON.parse(await readFile(filename, 'utf8'));
    };
    const locations = await read('phrase_verses.json') as Record<string, number[]>;
    const phrases = await read('phrases.json') as Record<string, { source: { key: string; from: number; to: number }; ayah: Record<string, [number, number][]> }>;
    const ids = locations[`${surah}:${ayah}`] || [];
    if (!Array.isArray(ids) || ids.length > 500) throw new Error('invalid-package');
    const database = await this.database(script, 'script');
    return ids.slice(0, 50).map(id => {
      const phrase = phrases[String(id)];
      if (!phrase || !/^\d{1,3}:\d{1,3}$/.test(phrase.source.key)) throw new Error('invalid-package');
      const [sourceSurah, sourceAyah] = phrase.source.key.split(':').map(Number);
      const tokens = database.prepare('SELECT text FROM words WHERE surah=? AND ayah=? AND word BETWEEN ? AND ? ORDER BY word').all(sourceSurah, sourceAyah, phrase.source.from, phrase.source.to) as { text: string }[];
      const references = Object.keys(phrase.ayah);
      return { id, text: tokens.map(token => token.text).join(' '), source: phrase.source.key, ranges: phrase.ayah[`${surah}:${ayah}`] || [], references: references.slice(0, 100), total: references.length };
    });
  }
  private resolvePack(kind: string, packId?: string): string {
    if (packId) {
      this.source(packId, kind);
      return packId;
    }
    const sources = this.catalog().sources.filter(s => s.kind === kind);
    const match = sources.find(s => !s.language) || sources[0];
    if (!match) throw new Error('invalid-resource');
    return match.id;
  }
  async surahIntro(packId: string | undefined, surah: number): Promise<QuranSurahIntro | null> {
    if (!Number.isInteger(surah) || surah < 1 || surah > 114) throw new Error('invalid-resource');
    const id = this.resolvePack('surah-info', packId);
    const database = await this.database(id, 'surah-info');
    const row = database.prepare('SELECT surah_number, surah_name, text, short_text FROM surah_infos WHERE surah_number = ?').get(surah) as {
      surah_number: number;
      surah_name: string;
      text: string;
      short_text: string;
    } | undefined;
    if (!row) return null;
    return {
      surahNumber: row.surah_number,
      surahName: row.surah_name,
      text: row.text,
      shortText: row.short_text,
      nodes: richText(row.text),
    };
  }
  async ayahThemes(packId: string | undefined, surah: number, ayah?: number): Promise<QuranAyahTheme[]> {
    if (!Number.isInteger(surah) || surah < 1 || surah > 114) throw new Error('invalid-resource');
    if (ayah !== undefined && (!Number.isInteger(ayah) || ayah < 1 || ayah > 300)) throw new Error('invalid-resource');
    const id = this.resolvePack('ayah-theme', packId);
    const { preset } = this.source(id, 'ayah-theme');
    if (preset.profile !== 'hafs') throw new Error('invalid-resource');
    const database = await this.database(id, 'ayah-theme');
    const short = (database.pragma('table_info(themes)') as { name: string }[]).some(column => column.name === 'short_theme') ? 'short_theme' : 'NULL';
    const rows = (ayah !== undefined
      ? database.prepare(`SELECT theme, ${short} AS short, surah_number, ayah_from, ayah_to, keywords, total_ayahs FROM themes WHERE surah_number = ? AND ayah_from <= ? AND ayah_to >= ? ORDER BY ayah_from, ayah_to`).all(surah, ayah, ayah)
      : database.prepare(`SELECT theme, ${short} AS short, surah_number, ayah_from, ayah_to, keywords, total_ayahs FROM themes WHERE surah_number = ? ORDER BY ayah_from, ayah_to`).all(surah)) as {
        theme: string;
        short: string | null;
        surah_number: number;
        ayah_from: number;
        ayah_to: number;
        keywords: string | null;
        total_ayahs: number;
      }[];
    return rows.map(r => ({
      theme: r.theme,
      ...(r.short?.trim() ? { short: r.short.trim() } : {}),
      surahNumber: r.surah_number,
      ayahFrom: r.ayah_from,
      ayahTo: r.ayah_to,
      keywords: r.keywords ? r.keywords.split(',').map(k => k.trim()).filter(Boolean) : [],
      totalAyahs: r.total_ayahs,
    }));
  }
  private topic(row: TopicRow): QuranTopic {
    const ayahs: { surah: number; ayah: number }[] = [];
    for (const item of (row.ayahs || '').split(',').map(value => value.trim()).filter(Boolean)) {
      const [surah, ayah] = item.split(':').map(Number);
      if (surah && ayah) ayahs.push({ surah, ayah });
    }
    return {
      topicId: row.topic_id,
      name: row.name,
      arabicName: row.arabic_name,
      parentId: row.parent_id ?? null,
      thematicParentId: row.thematic_parent_id ?? null,
      ontologyParentId: row.ontology_parent_id ?? null,
      description: row.description || '',
      wikiLink: row.wiki_link || '',
      thematic: Boolean(row.thematic),
      ontology: Boolean(row.ontology),
      ayahs,
      relatedTopics: (row.related_topics || '').split(',').map(value => Number(value.trim())).filter(value => Number.isInteger(value) && value > 0),
    };
  }
  async ayahTopics(packId: string | undefined, surah: number, ayah: number): Promise<QuranTopic[]> {
    if (!Number.isInteger(surah) || surah < 1 || surah > 114 || !Number.isInteger(ayah) || ayah < 1 || ayah > 300) throw new Error('invalid-resource');
    const id = this.resolvePack('ayah-topics', packId);
    const { preset } = this.source(id, 'ayah-topics');
    if (preset.profile !== 'hafs') throw new Error('invalid-resource');
    const database = await this.database(id, 'ayah-topics');
    const rows = database.prepare(`
      SELECT ${topicColumns.split(', ').map(column => `t.${column}`).join(', ')}
      FROM topic_ayahs ta
      JOIN topics t ON ta.topic_id = t.topic_id
      WHERE ta.surah = ? AND ta.ayah = ?
      ORDER BY t.name ASC
    `).all(surah, ayah) as TopicRow[];
    return rows.map(row => this.topic(row));
  }
  /** The subjects of a page, a surah or the whole Quran, most ayahs first, without their ayahs: those are read when one is opened. */
  async topicList(query: QuranTopicListQuery): Promise<QuranTopicList> {
    const ranges = query.ranges ?? null, offset = query.offset ?? 0, limit = query.limit ?? 100, text = (query.text ?? '').trim();
    const whole = (value: number, least: number, most: number) => Number.isInteger(value) && value >= least && value <= most;
    if (!whole(offset, 0, 1_000_000) || !whole(limit, 1, 200) || text.length > 200) throw new Error('invalid-resource');
    if (ranges && (!Array.isArray(ranges) || !ranges.length || ranges.length > 60 || ranges.some(range => !whole(range?.surah, 1, 114) || !whole(range.from, 1, 300) || !whole(range.to, range.from, 300)))) throw new Error('invalid-resource');
    const id = this.resolvePack('ayah-topics', query.pack);
    if (this.source(id, 'ayah-topics').preset.profile !== 'hafs') throw new Error('invalid-resource');
    const database = await this.database(id, 'ayah-topics');
    const where = ranges ? `WHERE ${ranges.map(() => '(a.surah = ? AND a.ayah BETWEEN ? AND ?)').join(' OR ')}` : '';
    const rows = database.prepare(`
      SELECT t.topic_id AS topicId, t.name, t.arabic_name AS arabicName, s.count, (SELECT COUNT(*) FROM topic_ayahs x WHERE x.topic_id = t.topic_id) AS total
      FROM (SELECT a.topic_id, COUNT(*) AS count FROM topic_ayahs a ${where} GROUP BY a.topic_id) s JOIN topics t ON t.topic_id = s.topic_id
      ORDER BY s.count DESC, t.name, t.topic_id
    `).all(...(ranges ?? []).flatMap(range => [range.surah, range.from, range.to])) as QuranTopicList['topics'];
    const wanted = quranSearchText(text).split(/\s+/u).filter(Boolean);
    const found = wanted.length ? rows.filter(row => { const name = quranSearchText(`${row.name ?? ''} ${row.arabicName ?? ''}`); return wanted.every(word => name.includes(word)); }) : rows;
    return { total: found.length, topics: found.slice(offset, offset + limit) };
  }
  /** The words of ayahs from anywhere in the Quran, for lists of ayahs. */
  async ayahLines(query: { script: string; references: string[] }): Promise<{ surah: number; ayah: number; text: string }[]> {
    if (!Array.isArray(query.references) || query.references.length > 200 || query.references.some(reference => typeof reference !== 'string' || !/^\d{1,3}:\d{1,3}$/u.test(reference))) throw new Error('invalid-resource');
    this.source(query.script, 'script');
    const statement = (await this.database(query.script, 'script')).prepare('SELECT text FROM words WHERE surah=? AND ayah=? ORDER BY word');
    return query.references.map(reference => {
      const [surah, ayah] = reference.split(':').map(Number);
      return { surah, ayah, text: (statement.all(surah, ayah) as { text: string }[]).filter(word => !marker(word.text)).map(word => word.text).join(' ') };
    });
  }
  async topics(packId: string | undefined, ids: number[]): Promise<QuranTopic[]> {
    if (!Array.isArray(ids) || ids.length > 100 || ids.some(id => !Number.isSafeInteger(id) || id < 1)) throw new Error('invalid-resource');
    if (!ids.length) return [];
    const database = await this.database(this.resolvePack('ayah-topics', packId), 'ayah-topics');
    const rows = database.prepare(`SELECT ${topicColumns} FROM topics WHERE topic_id IN (${ids.map(() => '?').join(',')})`).all(...ids) as TopicRow[];
    return rows.map(row => this.topic(row));
  }
  async searchTopics(packId: string | undefined, text: string): Promise<QuranTopic[]> {
    if (typeof text !== 'string' || text.length > 200) throw new Error('invalid-resource');
    const query = text.trim();
    if (!query) return [];
    const id = this.resolvePack('ayah-topics', packId);
    const database = await this.database(id, 'ayah-topics');
    const terms = query.split(/\s+/).filter(Boolean);
    const match = terms.map(term => `"${term.replaceAll('"', '""')}"*`).join(' AND ');
    let rows: TopicRow[] = [];
    try {
      rows = database.prepare(`
        SELECT ${topicColumns.split(', ').map(column => `t.${column}`).join(', ')}
        FROM baglib_topics_search s
        JOIN topics t ON s.topic_id = t.topic_id
        WHERE baglib_topics_search MATCH ?
        LIMIT 30
      `).all(match) as TopicRow[];
    } catch {
      rows = database.prepare(`SELECT ${topicColumns} FROM topics WHERE name LIKE ? OR arabic_name LIKE ? LIMIT 30`).all(`%${query}%`, `%${query}%`) as TopicRow[];
    }
    return rows.map(row => this.topic(row));
  }
  async structure(): Promise<QuranStructure> {
    const rows = async <Row>(kind: 'juz' | 'hizb' | 'rub' | 'ruku' | 'manzil' | 'sajda', sql: string): Promise<Row[]> => {
      const source = this.catalog().sources.find(item => item.kind === kind);
      return source ? (await this.database(source.id, kind)).prepare(sql).all() as Row[] : [];
    };
    const divisions = (kind: 'juz' | 'hizb' | 'rub' | 'manzil', table: string, column = `${kind}_number`) =>
      rows<QuranDivision>(kind, `SELECT ${column} AS number, first_verse_key AS first, last_verse_key AS last FROM ${table} ORDER BY ${column}`);
    return {
      juz: await divisions('juz', 'juz'),
      hizb: await divisions('hizb', 'hizbs'),
      rub: await divisions('rub', 'rub'),
      manzil: await divisions('manzil', 'manzil'),
      ruku: await rows<QuranDivision>('ruku', 'SELECT ruku_number AS number, first_verse_key AS first, last_verse_key AS last, surah_ruku_number AS surahRuku FROM ruku ORDER BY ruku_number'),
      sajdah: await rows<QuranStructure['sajdah'][number]>('sajda', 'SELECT sajdah_number AS number, verse_key AS reference, sajdah_type AS type FROM sajdah ORDER BY sajdah_number'),
    };
  }
  async similarAyahs(packId: string | undefined, surah: number, ayah: number): Promise<QuranSimilarAyah[]> {
    if (!Number.isInteger(surah) || surah < 1 || surah > 114 || !Number.isInteger(ayah) || ayah < 1 || ayah > 300) throw new Error('invalid-resource');
    const id = this.resolvePack('similar-ayah', packId);
    const { preset } = this.source(id, 'similar-ayah');
    if (preset.profile !== 'hafs') throw new Error('invalid-resource');
    const database = await this.database(id, 'similar-ayah');
    const verseKey = `${surah}:${ayah}`;
    const rows = database.prepare(`
      SELECT verse_key, matched_ayah_key, matched_words_count, coverage, score, match_words_range
      FROM similar_ayahs
      WHERE verse_key = ?
      ORDER BY score DESC, coverage DESC
    `).all(verseKey) as {
      verse_key: string;
      matched_ayah_key: string;
      matched_words_count: number;
      coverage: number;
      score: number;
      match_words_range: string | null;
    }[];
    return rows.map(r => {
      const [mSurah, mAyah] = r.matched_ayah_key.split(':').map(Number);
      let matchWordsRange: [number, number][] = [];
      if (r.match_words_range) {
        try {
          const parsed = JSON.parse(r.match_words_range);
          if (Array.isArray(parsed)) {
            matchWordsRange = parsed.filter(item => Array.isArray(item) && item.length === 2 && typeof item[0] === 'number' && typeof item[1] === 'number');
          }
        } catch {}
      }
      return {
        verseKey: r.verse_key,
        matchedAyahKey: r.matched_ayah_key,
        surah: mSurah,
        ayah: mAyah,
        matchedWordsCount: r.matched_words_count,
        coverage: r.coverage,
        score: r.score,
        matchWordsRange,
      };
    });
  }
  close(): void { for (const database of this.databases.values()) database.close(); this.databases.clear(); this.warshLayouts.clear(); this.lexicalIndexes.clear(); }
}
