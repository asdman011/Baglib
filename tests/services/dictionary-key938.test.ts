/**
 * KEY-938 & KEY-935 unit tests:
 * - Dictionary lookup candidate ranking (20 base words starting with و ف ب ل ك + 20 prefixed words)
 *   with and without AraMorph (`ar_en`), plus root-only dictionary fallback and AraMorph `;` root reset.
 * - English dictionary explanation direction (LTR + Arabic `<bdi>` / Unicode RLI-PDI isolation)
 *   in DictionaryLookupModal, WordLookup, and revision cards created via quickAdd.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { migrations } from '../../src/main/database/migrations';
import { runMigrations } from '../../src/main/database/migrator';
import { DictionaryService } from '../../src/main/services/dictionary/dictionary.service';
import { ARABIC_LEXICON_SPECS } from '../../src/main/services/dictionary/arabic-lexicons';
import { AraMorphAnalyzer } from '../../src/main/services/dictionary/aramorph';
import { buildDictionaryCandidates } from '../../src/main/services/dictionary/arabic-candidates';
import { LexiconDeckService } from '../../src/main/services/lexicon-decks';
import { normalizeArabicLetters, stripArabicDiacritics } from '../../src/shared/utils/lookup-candidates';
import {
  definitionDirection,
  formatLtrBidiText,
  isolateArabicInLtrHtml,
} from '../../src/renderer/components/reader/WordLookup';

const BASE_20: Array<{ word: string; root: string; trap?: string; hasWordEntry: boolean }> = [
  { word: 'كتاب', root: 'كتب', trap: 'تأب', hasWordEntry: true },
  { word: 'كريم', root: 'كرم', trap: 'ريم', hasWordEntry: true },
  { word: 'فقير', root: 'فقر', trap: 'قير', hasWordEntry: true },
  { word: 'بلاد', root: 'بلد', trap: 'لاد', hasWordEntry: false },
  { word: 'كلام', root: 'كلم', trap: 'لأم', hasWordEntry: true },
  { word: 'لسان', root: 'لسن', trap: 'سان', hasWordEntry: true },
  { word: 'فهم', root: 'فهم', hasWordEntry: true },
  { word: 'كبير', root: 'كبر', trap: 'بئر', hasWordEntry: true },
  { word: 'بيت', root: 'بيت', hasWordEntry: true },
  { word: 'لباس', root: 'لبس', trap: 'بأس', hasWordEntry: true },
  { word: 'وقت', root: 'وقت', hasWordEntry: true },
  { word: 'ولد', root: 'ولد', trap: 'لد', hasWordEntry: true },
  { word: 'ورق', root: 'ورق', hasWordEntry: true },
  { word: 'فرح', root: 'فرح', hasWordEntry: true },
  { word: 'فجر', root: 'فجر', hasWordEntry: true },
  { word: 'بحر', root: 'بحر', hasWordEntry: true },
  { word: 'بصر', root: 'بصر', hasWordEntry: true },
  { word: 'لحم', root: 'لحم', hasWordEntry: true },
  { word: 'كنز', root: 'كنز', hasWordEntry: true },
  { word: 'وجه', root: 'وجه', hasWordEntry: true },
];

const PREFIXED_20: Array<{ word: string; expectedRoot: string; expectedWord: string }> = [
  { word: 'والصابرين', expectedRoot: 'صبر', expectedWord: 'صابر' },
  { word: 'بالصبر', expectedRoot: 'صبر', expectedWord: 'صبر' },
  { word: 'للناس', expectedRoot: 'نوس', expectedWord: 'ناس' },
  { word: 'كالجبال', expectedRoot: 'جبل', expectedWord: 'جبل' },
  { word: 'فقال', expectedRoot: 'قول', expectedWord: 'قال' },
  { word: 'والكتاب', expectedRoot: 'كتب', expectedWord: 'كتاب' },
  { word: 'بالعلم', expectedRoot: 'علم', expectedWord: 'علم' },
  { word: 'للعلم', expectedRoot: 'علم', expectedWord: 'علم' },
  { word: 'كالنور', expectedRoot: 'نور', expectedWord: 'نور' },
  { word: 'فكتب', expectedRoot: 'كتب', expectedWord: 'كتب' },
  { word: 'وكتب', expectedRoot: 'كتب', expectedWord: 'كتب' },
  { word: 'بالحق', expectedRoot: 'حقق', expectedWord: 'حق' },
  { word: 'للخير', expectedRoot: 'خير', expectedWord: 'خير' },
  { word: 'كالبحر', expectedRoot: 'بحر', expectedWord: 'بحر' },
  { word: 'فرحم', expectedRoot: 'رحم', expectedWord: 'رحم' },
  { word: 'وبالوالدين', expectedRoot: 'ولد', expectedWord: 'والد' },
  { word: 'وللناس', expectedRoot: 'نوس', expectedWord: 'ناس' },
  { word: 'فبالحق', expectedRoot: 'حقق', expectedWord: 'حق' },
  { word: 'بكتاب', expectedRoot: 'كتب', expectedWord: 'كتاب' },
  { word: 'فالعلم', expectedRoot: 'علم', expectedWord: 'علم' },
];

const MINI_PREFIXES = `; mini prefixes
\t\tPref-0\t
w\twa\tPref-Wa\tand
f\tfa\tPref-Wa\tso
b\tbi\tNPref-Bi\tby
l\tli\tNPref-Bi\tfor
k\tka\tNPref-Bi\tlike
Al\tAl\tNPref-Al\tthe
wAl\twaAl\tNPref-Al\tand + the
fAl\tfaAl\tNPref-Al\tso + the
bAl\tbiAl\tNPref-Al\twith + the
kAl\tkaAl\tNPref-Al\tlike + the
ll\tlil\tNPref-Al\tfor + the
wbAl\twabiAl\tNPref-Al\tand + with + the
fbAl\tfabiAl\tNPref-Al\tso + with + the
wll\twalil\tNPref-Al\tand + for + the
`;

const MINI_STEMS = `; mini stems with bare semicolon separators
;--- ktb
;; kitAb_1
ktAb\tkitAb\tN\tbook
;; katab_1
ktb\tkatab\tPV\twrite
;
;--- krm
;; kariym_1
krym\tkariym\tN\tgenerous
;
;--- fqr
;; faqiyr_1
fqyr\tfaqiyr\tN\tpoor
;
;--- bkA
;; bakA_1
bkA\tbakA\tPV\tcry
;
;; balad_1
blAd\tbilAd\tN\tcountries
;
;--- klm
;; kalAm_1
klAm\tkalAm\tN\tspeech
;
;--- lsn
;; lisAn_1
lsAn\tlisAn\tN\ttongue
;
;--- fhm
;; fahom_1
fhm\tfahom\tN\tunderstanding
;
;--- kbr
;; kabiyr_1
kbyr\tkabiyr\tN\tbig
;
;--- byt
;; bayot_1
byt\tbayot\tN\thouse
;
;--- lbs
;; libAs_1
lbAs\tlibAs\tN\tgarment
;
;--- wqt
;; waqot_1
wqt\twaqot\tN\ttime
;
;--- wld
;; walad_1
wld\twalad\tN\tchild
;; wAlid_1
wAld\twAlid\tN\tparent
;
;--- wrq
;; waraq_1
wrq\twaraq\tN\tpaper
;
;--- frH
;; faraH_1
frH\tfaraH\tN\tjoy
;
;--- fjr
;; fajor_1
fjr\tfajor\tN\tdawn
;
;--- bHr
;; baHor_1
bHr\tbaHor\tN\tsea
;
;--- bSr
;; baSar_1
bSr\tbaSar\tN\tsight
;
;--- lHm
;; laHom_1
lHm\tlaHom\tN\tmeat
;
;--- knz
;; kanoz_1
knz\tkanoz\tN\ttreasure
;
;--- wjh
;; wajoh_1
wjh\twajoh\tN\tface
;
;--- Sbr
;; SAbir_1
SAbr\tSAbir\tN\tpatient
;; Sabor_1
Sbr\tSabor\tN\tpatience
;
;--- nws
;; nAs_1
nAs\tnAs\tN\tpeople
;
;--- jbl
;; jabal_1
jbAl\tjibAl\tN\tmountains
;
;--- qwl
;; qAl_1
qAl\tqAl\tPV\tsaid
;
;--- Elm
;; Eilom_1
Elm\tEilom\tN\tknowledge
;
;--- nwr
;; nuwr_1
nwr\tnuwr\tN\tlight
;
;--- Hq
;; Haq~_1
Hq\tHaq~\tN\ttruth
;
;--- xyr
;; xayor_1
xyr\txayor\tN\tgood
;
;--- rHm
;; raHim_1
rHm\traHim\tPV\thad mercy
;
;--- rym
;; riym_1
rym\triym\tN\tgazelle
;
;--- qyr
;; qiyr_1
qyr\tqiyr\tN\ttar
;
;--- lAm
;; lAm_1
lAm\tlAm\tN\tblame
;
;--- ld
;; lad_1
ld\tlad\tN\ttrap
`;

const MINI_SUFFIXES = `; mini suffixes
\t\tSuff-0\t
yn\tiyn\tNSuff-iyn\tplural
`;

const MINI_TABLE_AB = `Pref-0 N
Pref-0 PV
Pref-Wa PV
Pref-Wa N
NPref-Bi N
NPref-Al N
`;

const MINI_TABLE_AC = `Pref-0 Suff-0
Pref-0 NSuff-iyn
Pref-Wa Suff-0
NPref-Bi Suff-0
NPref-Al Suff-0
NPref-Al NSuff-iyn
`;

const MINI_TABLE_BC = `N Suff-0
N NSuff-iyn
PV Suff-0
`;

function buildMadeUpLexicons(tempDir: string, includeArEn: boolean) {
  const packDbPath = path.join(tempDir, 'db.sqlite');
  const packDb = new Database(packDbPath);
  packDb.exec(`
    CREATE TABLE lisanularab (id INTEGER PRIMARY KEY AUTOINCREMENT, word TEXT, meanings TEXT);
    CREATE TABLE mujamul_shihah (id INTEGER PRIMARY KEY AUTOINCREMENT, word TEXT, meanings TEXT);
    CREATE TABLE maqayeesul_luga (id INTEGER PRIMARY KEY AUTOINCREMENT, word TEXT, meanings TEXT);
    CREATE TABLE mujamul_muhith (id INTEGER PRIMARY KEY AUTOINCREMENT, word TEXT, meanings TEXT);
    CREATE TABLE mujamul_wasith (id INTEGER PRIMARY KEY AUTOINCREMENT, word TEXT, meanings TEXT);
    CREATE TABLE mujamul_muashiroh (id INTEGER PRIMARY KEY AUTOINCREMENT, word TEXT, meanings TEXT);
    CREATE TABLE mufradat_alfajul_quran (id INTEGER PRIMARY KEY AUTOINCREMENT, word TEXT, meanings TEXT);
    CREATE TABLE ghani (id INTEGER PRIMARY KEY AUTOINCREMENT, word TEXT NOT NULL, root_id INTEGER, root_secondary_id INTEGER, meanings TEXT NOT NULL);
    CREATE TABLE ghani_words (word TEXT NOT NULL, word_id INTEGER NOT NULL, is_root INTEGER NOT NULL, PRIMARY KEY (word, word_id)) WITHOUT ROWID;
    CREATE TABLE hanswehr (id INTEGER PRIMARY KEY AUTOINCREMENT, is_root BOOL, parent_id INTEGER, word TEXT, meanings TEXT);
    CREATE TABLE lanelexcon (id INTEGER PRIMARY KEY AUTOINCREMENT, is_root BOOL, parent_id INTEGER, word TEXT, meanings TEXT);
  `);

  const rootWords = new Set<string>([
    ...BASE_20.map((b) => b.root),
    ...PREFIXED_20.map((p) => p.expectedRoot),
    // Trap headwords that previously hijacked lookups
    'تأب', 'ريم', 'قير', 'لاد', 'لأم', 'لام', 'بئر', 'بأس', 'سان', 'لد', 'لحق', 'فقل',
  ]);

  const wordEntries = new Set<string>([
    ...BASE_20.filter((b) => b.hasWordEntry).map((b) => b.word),
    ...BASE_20.map((b) => b.root),
    ...PREFIXED_20.map((p) => p.expectedWord),
    'ألحق', 'لاد', 'لام', 'ريم', 'قير',
  ]);

  // Root-arranged tables
  for (const tbl of ['maqayeesul_luga', 'lisanularab', 'mujamul_shihah', 'mufradat_alfajul_quran', 'mujamul_wasith']) {
    const stmt = packDb.prepare(`INSERT INTO "${tbl}" (word, meanings) VALUES (?, ?)`);
    for (const w of rootWords) {
      stmt.run(w, `مادة ${w}: شرح ${w}`);
    }
  }

  // Word-bearing Arabic tables
  for (const tbl of ['mujamul_muhith', 'mujamul_muashiroh']) {
    const stmt = packDb.prepare(`INSERT INTO "${tbl}" (word, meanings) VALUES (?, ?)`);
    for (const w of wordEntries) {
      stmt.run(w, `تعريف ${w}`);
    }
  }

  // Ghani has بلاد as well as all wordEntries
  const ghaniWords = new Set([...wordEntries, 'بلاد']);
  const insGhani = packDb.prepare(`INSERT INTO ghani (word, root_id, meanings) VALUES (?, 1, ?)`);
  for (const w of ghaniWords) {
    insGhani.run(w, `معنى ${w}`);
  }

  // Hans Wehr & Lane (English explanations starting with Arabic headword!)
  const insHw = packDb.prepare(`INSERT INTO hanswehr (is_root, parent_id, word, meanings) VALUES (?, 1, ?, ?)`);
  const insLane = packDb.prepare(`INSERT INTO lanelexcon (is_root, parent_id, word, meanings) VALUES (?, 1, ?, ?)`);
  for (const w of wordEntries) {
    insHw.run(1, w, `${w} translit. English gloss for (${w} example) V = I`);
    insLane.run(1, w, `${w} <i>English gloss</i> for ${w}.`);
  }
  packDb.close();

  let arEnDir: string | null = null;
  if (includeArEn) {
    arEnDir = path.join(tempDir, 'ar_en');
    fs.mkdirSync(arEnDir, { recursive: true });
    fs.writeFileSync(path.join(arEnDir, 'dictprefixes'), MINI_PREFIXES, 'utf8');
    fs.writeFileSync(path.join(arEnDir, 'dictstems'), MINI_STEMS, 'utf8');
    fs.writeFileSync(path.join(arEnDir, 'dictsuffixes'), MINI_SUFFIXES, 'utf8');
    fs.writeFileSync(path.join(arEnDir, 'tableab'), MINI_TABLE_AB, 'utf8');
    fs.writeFileSync(path.join(arEnDir, 'tableac'), MINI_TABLE_AC, 'utf8');
    fs.writeFileSync(path.join(arEnDir, 'tablebc'), MINI_TABLE_BC, 'utf8');
  }

  const mainDb = new Database(':memory:');
  runMigrations(mainDb, migrations);
  const service = new DictionaryService(mainDb, path.join(tempDir, 'pack-root'));
  return { mainDb, service, packDbPath, arEnDir };
}

describe('KEY-938: Arabic dictionary lookup candidate ranking', () => {
  it('AraMorph resets currentRoot on bare semicolon separators so unrelated roots never leak', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-key938-ara-'));
    try {
      fs.writeFileSync(path.join(tempDir, 'dictprefixes'), MINI_PREFIXES, 'utf8');
      fs.writeFileSync(path.join(tempDir, 'dictstems'), MINI_STEMS, 'utf8');
      fs.writeFileSync(path.join(tempDir, 'dictsuffixes'), MINI_SUFFIXES, 'utf8');
      fs.writeFileSync(path.join(tempDir, 'tableab'), MINI_TABLE_AB, 'utf8');
      fs.writeFileSync(path.join(tempDir, 'tableac'), MINI_TABLE_AC, 'utf8');
      fs.writeFileSync(path.join(tempDir, 'tablebc'), MINI_TABLE_BC, 'utf8');

      const analyzer = new AraMorphAnalyzer(tempDir);
      const sols = analyzer.analyze('بلاد');
      assert.ok(sols.length >= 1);
      assert.equal(stripArabicDiacritics(sols[0]!.lemmaArabic), 'بلد');
      assert.equal(sols[0]!.rootArabic, '', 'must not inherit بكا from the block before bare ;');
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  for (const includeArEn of [true, false]) {
    it(`returns the right headword for all 20 base words and 20 prefixed words (${includeArEn ? 'with' : 'without'} ar_en)`, async () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), `baglib-key938-${includeArEn ? 'with' : 'no'}-`));
      const { mainDb, service, packDbPath, arEnDir } = buildMadeUpLexicons(tempDir, includeArEn);
      try {
        await service.importArabicLexiconsPack({ sourcePath: packDbPath, arEnDir, lang: 'en' });

        const durations: number[] = [];
        // 20 base words whose first letter belongs to the word
        for (const item of BASE_20) {
          const res = await service.lookup(item.word, { lang: 'ar', uiLang: 'en', includeWikipedia: false });
          durations.push(res.durationMs);
          const byId = new Map(res.entries.map((e) => [e.dictId, e.headword]));

          // Root-arranged dictionaries must show the true root, NEVER the trap stem
          for (const rootDict of ['arlex-maqayis', 'arlex-lisan', 'arlex-sihah', 'arlex-mufradat', 'arlex-wasit']) {
            assert.equal(
              byId.get(rootDict),
              item.root,
              `${item.word} in ${rootDict} (${includeArEn ? 'with' : 'without'} ar_en)`
            );
            if (item.trap) {
              assert.notEqual(byId.get(rootDict), item.trap);
            }
          }

          // Word-bearing dictionaries must show the word if present, else the true root (e.g. بلاد -> بلد in Muhit & Lane)
          for (const wordDict of ['arlex-muhit', 'arlex-muasir', 'arlex-hanswehr', 'arlex-lane']) {
            const expected = item.hasWordEntry ? item.word : item.root;
            assert.equal(
              byId.get(wordDict),
              expected,
              `${item.word} in ${wordDict} (${includeArEn ? 'with' : 'without'} ar_en)`
            );
          }
          // Ghani has exact بلاد too
          assert.equal(byId.get('arlex-ghani'), item.word);
        }

        // The median, not each lookup: one slow disk moment on a busy computer is not a slow search.
        const median = durations.sort((a, b) => a - b)[Math.floor(durations.length / 2)]!;
        assert.ok(median < 100, `median lookup took ${median}ms`);

        // 20 prefixed words must still strip their real prefix and find the right entry
        for (const item of PREFIXED_20) {
          const res = await service.lookup(item.word, { lang: 'ar', uiLang: 'en', includeWikipedia: false });
          const byId = new Map(res.entries.map((e) => [e.dictId, e.headword]));

          for (const rootDict of ['arlex-maqayis', 'arlex-lisan', 'arlex-sihah', 'arlex-mufradat', 'arlex-wasit']) {
            assert.equal(
              byId.get(rootDict),
              item.expectedRoot,
              `${item.word} in ${rootDict} (${includeArEn ? 'with' : 'without'} ar_en)`
            );
          }
          for (const wordDict of ['arlex-muhit', 'arlex-muasir', 'arlex-ghani', 'arlex-hanswehr', 'arlex-lane']) {
            assert.equal(
              byId.get(wordDict),
              item.expectedWord,
              `${item.word} in ${wordDict} (${includeArEn ? 'with' : 'without'} ar_en)`
            );
          }
        }
      } finally {
        service.close();
        mainDb.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });
  }

  it('ranks a direct Arabic root above a guessed single-letter prefix stem even in a root-only dictionary without ar_en', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-key938-rootonly-'));
    const { mainDb, service, packDbPath } = buildMadeUpLexicons(tempDir, false);
    try {
      await service.importArabicLexiconsPack({ sourcePath: packDbPath, arEnDir: null, lang: 'en' });
      // Disable every dictionary except Lisan (root-only: has كتب and تأب, NOT كتاب)
      for (const spec of ARABIC_LEXICON_SPECS) {
        if (spec.id !== 'arlex-lisan' && spec.id !== 'arlex-direct') {
          service.toggleDictionary(spec.id, false);
        }
      }

      for (const [word, root] of [
        ['كتاب', 'كتب'],
        ['كريم', 'كرم'],
        ['فقير', 'فقر'],
        ['بلاد', 'بلد'],
        ['كلام', 'كلم'],
        ['كبير', 'كبر'],
        ['لباس', 'لبس'],
        ['ولد', 'ولد'],
      ] as const) {
        const res = await service.lookup(word, { lang: 'ar', uiLang: 'en', includeWikipedia: false });
        assert.equal(res.entries[0]?.headword, root, `root-only Lisan should resolve ${word} -> ${root}`);
      }
    } finally {
      service.close();
      mainDb.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('never strips و ف ب ل ك from a known headword in buildDictionaryCandidates', () => {
    const known = new Set(['كتاب', 'كريم', 'فقير', 'بلاد', 'كلام', 'ولد']);
    for (const [word, forbiddenStem] of [
      ['كتاب', 'تاب'],
      ['كريم', 'ريم'],
      ['فقير', 'قير'],
      ['بلاد', 'لاد'],
      ['كلام', 'لام'],
      ['ولد', 'لد'],
    ] as const) {
      const cands = buildDictionaryCandidates(word, {
        isKnownHeadword: (n) => known.has(normalizeArabicLetters(n)),
      });
      assert.equal(
        cands.some((c) => c.token === forbiddenStem),
        false,
        `${word} must not produce guessed stem ${forbiddenStem}`
      );
    }
  });
});

describe('KEY-935: English dictionary explanations LTR direction & Arabic isolation', () => {
  it('assigns LTR to English-target and mostly-Latin dictionaries and RTL to Arabic dictionaries', () => {
    assert.equal(definitionDirection('وقد V = I (هـ a fire)', { dictId: 'arlex-hanswehr' }), 'ltr');
    assert.equal(definitionDirection('وَقَدٌ Fire itself.', { dictId: 'arlex-lane' }), 'ltr');
    assert.equal(definitionDirection('كِتَاب [كِتَاب] — book', { dictId: 'arlex-direct' }), 'ltr');
    assert.equal(definitionDirection('كتاب book, writing', { dictId: 'custom-1', targetLang: 'en' }), 'ltr');
    assert.equal(definitionDirection('كتاب kitāb pl. كتب kutub piece of writing; book', { dictId: 'custom-2' }), 'ltr');
    assert.equal(definitionDirection('كتب: الكِتابُ معروف', { dictId: 'arlex-lisan', targetLang: 'ar' }), 'rtl');
    assert.equal(definitionDirection('كتب: الكِتابُ معروف', { dictId: 'custom-3' }), 'rtl');
  });

  it('isolates Arabic runs inside LTR HTML with <bdi dir="rtl"> without double-wrapping existing <bdi>', () => {
    const hansHtml = 'وقد V = I (هـ a fire)<br>Ex. مَا أَعْظَمَ هٰذَا الوَقَدَ How great!';
    const isolated = isolateArabicInLtrHtml(hansHtml);
    assert.ok(isolated.includes('<bdi dir="rtl" lang="ar">وقد</bdi> V = I (<bdi dir="rtl" lang="ar">هـ</bdi> a fire)'));
    assert.ok(isolated.includes('<bdi dir="rtl" lang="ar">مَا أَعْظَمَ هٰذَا الوَقَدَ</bdi> How great!'));

    const directHtml = '<bdi class="aramorph-vocalized" dir="rtl" lang="ar">كِتَاب</bdi> — <span dir="ltr">book</span>';
    assert.equal(isolateArabicInLtrHtml(directHtml), directHtml, 'must not double-wrap existing <bdi>');
  });

  it('formats plain LTR explanation text with LRM + RLI/PDI and preserves it on revision cards', () => {
    const raw = 'وقد V = I (هـ a fire)\nصبر patience';
    const formatted = formatLtrBidiText(raw);
    const lines = formatted.split('\n');
    assert.equal(lines.length, 2);
    assert.ok(lines[0]!.startsWith('\u200E'), 'line 1 starts with LRM so dir="auto" resolves LTR');
    assert.ok(lines[0]!.includes('(\u2067هـ\u2069 a fire)'), 'Arabic token isolated with RLI/PDI');
    assert.ok(lines[1]!.startsWith('\u200E\u2067صبر\u2069 patience'));

    // Verify quickAddLookup preserves LRM and RLI/PDI inside the stored card_note Back HTML
    const db = new Database(':memory:');
    runMigrations(db, migrations);
    try {
      const decks = new LexiconDeckService(db, {
        listDictionaries: () => [],
        readEntry: async () => null,
        lookupDictionary: async () => [],
        quranFrequency: async () => ({ family: 'root', total: 0, distinct: 0, rows: [] }),
        quranRootWords: async () => ({ root: '', total: 0, words: [] }),
      });
      const added = decks.quickAddLookup({
        word: 'وقد',
        meaning: formatted,
        source: 'Hans Wehr',
        kind: 'dictionary',
        deckId: null,
        reversed: false,
        language: 'en',
      });
      const note = db.prepare('SELECT fields_json FROM card_note WHERE id = ?').get(added.noteId) as { fields_json: string };
      const fields = JSON.parse(note.fields_json) as { Back: string };
      assert.ok(fields.Back.includes('\u200E\u2067وقد\u2069 V = I (\u2067هـ\u2069 a fire)'));
    } finally {
      db.close();
    }
  });

  it('DictionaryLookupModal and WordLookup set explicit dir={defDir} and text-start instead of dir="auto"', () => {
    const modalSrc = fs.readFileSync(path.resolve('src/renderer/components/reader/DictionaryLookupModal.tsx'), 'utf8');
    const cardSrc = fs.readFileSync(path.resolve('src/renderer/components/reader/WordLookup.tsx'), 'utf8');
    assert.ok(modalSrc.includes('dir={defDir}'), 'DictionaryLookupModal uses explicit defDir');
    assert.ok(modalSrc.includes('isolateArabicInLtrHtml'), 'DictionaryLookupModal isolates Arabic runs in LTR HTML');
    assert.ok(modalSrc.includes('text-start'), 'DictionaryLookupModal aligns definition logically with text-start');
    assert.ok(cardSrc.includes('dir={defDir}'), 'WordLookup uses explicit defDir');
    assert.ok(cardSrc.includes('formatLtrBidiText'), 'WordLookup isolates Arabic runs and marks revision cards LTR');
  });
});
