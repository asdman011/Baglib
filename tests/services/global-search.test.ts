import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatCopyWithCitation,
  formatGlobalSearchCitation,
  GLOBAL_SEARCH_BASE_ORDER,
  highlightInlineText,
  highlightSnippetParts,
  orderGlobalSearchGroups,
  rerankExactBeforeFolded,
  runGlobalGroupedSearch,
  scoreMatchExactBeforeFolded,
  validateGlobalSearchMainAction,
  type GlobalSearchGroup,
  type GlobalSearchResult,
  type GlobalSearchSourceId,
} from '../../src/shared/global-search';
import '../../src/renderer/translations';
import { searchSettings } from '../../src/renderer/components/layout/settings-directory-model';
import { searchAppCommands } from '../../src/renderer/components/layout/command-items';

function makeResult(
  source: GlobalSearchSourceId,
  id: string,
  title: string,
  snippet = '',
  extra: Partial<GlobalSearchResult> = {}
): GlobalSearchResult {
  return {
    id,
    source,
    title,
    snippet,
    target: `${source}:${id}`,
    copyText: snippet || title,
    score: 100,
    ...extra,
  };
}

describe('KEY-581: Global Grouped Search Core', () => {
  it('orders non-empty groups in fixed base order and omits empty groups completely', () => {
    const map = new Map<GlobalSearchSourceId, GlobalSearchGroup>([
      ['quran', { source: 'quran', items: [], totalCount: 0 }],
      ['sunnah', { source: 'sunnah', items: [], totalCount: 0 }],
      ['poetry', { source: 'poetry', items: [makeResult('poetry', 'p1', 'Sonnet 18', 'Shall I compare thee')], totalCount: 1 }],
      ['library', { source: 'library', items: [makeResult('library', 'b1', 'Shakespeare Sonnets')], totalCount: 1 }],
      ['notes', { source: 'notes', items: [], totalCount: 0 }],
    ]);

    const ordered = orderGlobalSearchGroups(map, 'Shakespeare');
    assert.deepEqual(
      ordered.map(g => g.source),
      ['library', 'poetry']
    );
    assert.ok(!ordered.some(g => g.source === 'quran' || g.source === 'sunnah' || g.source === 'notes'));
  });

  it('promotes settings and commands to the top when they match the whole query', () => {
    const map = new Map<GlobalSearchSourceId, GlobalSearchGroup>([
      ['library', { source: 'library', items: [makeResult('library', 'b1', 'Theme and Variations')], totalCount: 1 }],
      [
        'settings',
        {
          source: 'settings',
          items: [makeResult('settings', 'theme', 'Theme', 'Switch light and dark', { wholeQueryMatch: true })],
          totalCount: 1,
        },
      ],
      [
        'commands',
        {
          source: 'commands',
          items: [makeResult('commands', 'ws:library', 'Library', 'Library group', { wholeQueryMatch: false })],
          totalCount: 1,
        },
      ],
    ]);

    const ordered = orderGlobalSearchGroups(map, 'theme');
    assert.deepEqual(
      ordered.map(g => g.source),
      ['settings', 'library', 'commands']
    );
  });

  it('streams fast sources immediately without waiting for slow sources and silently omits failed sources', async () => {
    let releaseSlow!: () => void;
    const slowGate = new Promise<void>(resolve => {
      releaseSlow = resolve;
    });

    const snapshots: Array<{ sources: GlobalSearchSourceId[]; pending: GlobalSearchSourceId[] }> = [];
    const errorsLogged: GlobalSearchSourceId[] = [];

    const runPromise = runGlobalGroupedSearch(
      'الرحمن',
      {
        quran: async () => [makeResult('quran', '1:1', 'الفاتحة 1:1', 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ')],
        sunnah: async () => {
          await slowGate;
          return [makeResult('sunnah', 'b1', 'صحيح البخاري 1', 'إنما الأعمال بالنيات والرحمن')];
        },
        poetry: async () => [],
        dictionary: async () => {
          throw new Error('simulated failure');
        },
      },
      {
        requestId: 'req-stream',
        stale: () => false,
        onUpdate: (groups, pending) => {
          snapshots.push({ sources: groups.map(g => g.source), pending: [...pending] });
        },
        onSourceError: source => {
          errorsLogged.push(source);
        },
      }
    );

    // Wait a microtask tick so fast sources settle while slow source is still pending
    await new Promise(resolve => setTimeout(resolve, 15));
    const mid = snapshots.at(-1)!;
    assert.deepEqual(mid.sources, ['quran'], 'fast quran group must appear before slow sunnah finishes');
    assert.ok(mid.pending.includes('sunnah'), 'slow source still marked pending');
    assert.deepEqual(errorsLogged, ['dictionary'], 'failed source logged quietly');

    releaseSlow();
    const finalGroups = await runPromise;
    assert.deepEqual(
      finalGroups.map(g => g.source),
      ['quran', 'sunnah']
    );
    assert.ok(!finalGroups.some(g => g.source === 'poetry' || g.source === 'dictionary'));
    assert.deepEqual(snapshots.at(-1)!.pending, []);
  });

  it('cancels stale queries so slow answers from earlier keystrokes never overwrite newer results', async () => {
    let activeSeq = 1;
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>(resolve => {
      releaseFirst = resolve;
    });

    const rendered: GlobalSearchGroup[][] = [];

    const firstSearch = runGlobalGroupedSearch(
      'old query',
      {
        library: async () => {
          await firstGate;
          return [makeResult('library', 'old-1', 'STALE BOOK RESULT')];
        },
      },
      {
        requestId: 'req-1',
        stale: () => activeSeq !== 1,
        onUpdate: groups => rendered.push(groups),
      }
    );

    // User types a new query before first finishes
    activeSeq = 2;
    const secondSearch = await runGlobalGroupedSearch(
      'new query',
      {
        library: async () => [makeResult('library', 'new-1', 'FRESH BOOK RESULT')],
      },
      {
        requestId: 'req-2',
        stale: () => activeSeq !== 2,
        onUpdate: groups => rendered.push(groups),
      }
    );

    // Now the stale first search finally resolves
    releaseFirst();
    const firstResult = await firstSearch;
    assert.deepEqual(firstResult, []);
    assert.equal(secondSearch[0].items[0].title, 'FRESH BOOK RESULT');
    const lastRendered = rendered.at(-1)!;
    assert.equal(lastRendered[0].items[0].title, 'FRESH BOOK RESULT');
    assert.ok(
      !rendered.some(snapshot => snapshot.some(g => g.items.some(i => i.title === 'STALE BOOK RESULT'))),
      'stale result must never be emitted'
    );
  });

  it('ranks exact (unfolded) Arabic matches strictly above folded ة/ه and hamza matches', () => {
    const foldedHit = makeResult('library', 'folded', 'مدرسه قديمة', 'حديث عن مدرسه', { score: 500 });
    const exactHit = makeResult('library', 'exact', 'مدرسة الحديث', 'دراسة في مَدْرَسَة الحديث', { score: 100 });

    const ranked = rerankExactBeforeFolded([foldedHit, exactHit], 'مدرسة');
    assert.equal(ranked[0].id, 'exact', 'exact ة match must outrank folded ه match even with lower base score');
    assert.equal(ranked[0].exactMatch, true);
    assert.equal(ranked[1].id, 'folded');
    assert.equal(ranked[1].exactMatch, false);

    // Hamza exact vs folded
    const sExact = scoreMatchExactBeforeFolded('أحمد', 'مسند أحمد');
    const sFolded = scoreMatchExactBeforeFolded('أحمد', 'مسند احمد');
    assert.equal(sExact.exactMatch, true);
    assert.equal(sFolded.exactMatch, false);
    assert.ok(sExact.score > sFolded.score);
  });

  it('highlights Uthmani Quran ayahs (dagger alef U+0670 & Quranic marks) for both alef and zero forms while preserving original text', () => {
    // Ghafir 40:10 — U+0670 dagger alef inside ٱلۡإِيمَٰنِ + U+06DF/U+06E1 Quranic marks
    const ghafir4010 =
      'إِنَّ ٱلَّذِينَ كَفَرُواْ يُنَادَوۡنَ لَمَقۡتُ ٱللَّهِ أَكۡبَرُ مِن مَّقۡتِكُمۡ أَنفُسَكُمۡ إِذۡ تُدۡعَوۡنَ إِلَى ٱلۡإِيمَٰنِ فَتَكۡفُرُونَ';
    const imanParts = highlightSnippetParts(ghafir4010, 'الإيمان');
    const imanHits = imanParts.filter(p => p.hit).map(p => p.text);
    assert.ok(imanHits.length >= 1, `Expected Uthmani hit for الإيمان, got: ${JSON.stringify(imanParts)}`);
    assert.equal(imanHits[0], 'ٱلۡإِيمَٰنِ', 'must keep exact Uthmani characters including U+0670 and U+06E1');

    // Al-Baqarah 2:126 — U+0670 matching nothing when user types هذا
    const baqarah2126 = 'وَإِذۡ قَالَ إِبۡرَٰهِـۧمُ رَبِّ ٱجۡعَلۡ هَٰذَا بَلَدًا ءَامِنٗا';
    const hathaParts = highlightSnippetParts(baqarah2126, 'هذا');
    const hathaHits = hathaParts.filter(p => p.hit).map(p => p.text);
    assert.ok(hathaHits.length >= 1, `Expected Uthmani hit for هذا, got: ${JSON.stringify(hathaParts)}`);
    assert.equal(hathaHits[0], 'هَٰذَا', 'must match U+0670 as empty and keep original Uthmani text');

    // Quranic mark U+06DF (۟) inside a word and U+0670 in الرحمن
    const basmala = 'بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ';
    const rahmanParts = highlightSnippetParts(basmala, 'الرحمن');
    assert.equal(rahmanParts.find(p => p.hit)?.text, 'ٱلرَّحۡمَٰنِ');
  });

  it('centres snippets on the match for long Sunnah hadiths so the visible window always contains the hit', () => {
    const longHadith =
      'حَدَّثَنَا عُبَيْدُ اللَّهِ بْنُ سَعِيدٍ، وَعَبْدُ بْنُ حُمَيْدٍ، قَالَا حَدَّثَنَا أَبُو عَامِرٍ الْعَقَدِيُّ، حَدَّثَنَا سُلَيْمَانُ بْنُ بِلَالٍ، عَنْ عَبْدِ اللَّهِ بْنِ دِينَارٍ، عَنْ أَبِي صَالِحٍ، عَنْ أَبِي هُرَيْرَةَ رَضِيَ اللَّهُ عَنْهُ، عَنِ النَّبِيِّ صَلَّى اللَّهُ عَلَيْهِ وَسَلَّمَ قَالَ: «الْإِيمَانُ بِضْعٌ وَسَبْعُونَ شُعْبَةً، وَالْحَيَاءُ شُعْبَةٌ مِنَ الْإِيمَانِ».';
    const parts = highlightSnippetParts(longHadith, 'الإيمان');
    const hitParts = parts.filter(p => p.hit);
    assert.ok(hitParts.length >= 1, `Expected Sunnah hit inside centred snippet, got: ${JSON.stringify(parts)}`);
    assert.equal(hitParts[0].text, 'الْإِيمَانُ', 'Sunnah vocalized text must remain unchanged');
    const fullText = parts.map(p => p.text).join('');
    assert.ok(fullText.startsWith('…'), 'snippet should skip the leading isnad to centre on the hit');
    const hitOffset = fullText.indexOf(hitParts[0].text);
    assert.ok(hitOffset >= 0 && hitOffset <= 60, `hit must appear near start of visible snippet (offset=${hitOffset})`);
  });

  it('highlights matched words inside titles and author lines without cropping', () => {
    const title = 'Why lyrics last: evolution, cognition, and Shakespeare';
    const parts = highlightInlineText(title, 'Shakespeare');
    assert.equal(parts.map(p => p.text).join(''), title, 'inline title must never be cropped');
    assert.equal(parts.find(p => p.hit)?.text, 'Shakespeare');

    const arTitle = 'مآلات الخطاب المدني';
    const arParts = highlightInlineText(arTitle, 'الخطاب');
    assert.equal(arParts.map(p => p.text).join(''), arTitle);
    assert.equal(arParts.find(p => p.hit)?.text, 'الخطاب');

    const prefixParts = highlightSnippetParts('Appearance and Theme Settings', 'the');
    assert.ok(prefixParts.some(p => p.hit && p.text.toLowerCase() === 'the'));
  });

  it('formats localized citations cleanly for every source in Arabic and English without stray bidi controls', () => {
    const cases: Array<{ res: Pick<GlobalSearchResult, 'copyText' | 'title' | 'citation'>; arHas: string; enHas: string }> = [
      {
        res: {
          title: 'Al-Baqarah 2:255',
          copyText: 'اللَّهُ لَا إِلَٰهَ إِلَّا هُوَ',
          citation: { kind: 'quran', surah: 2, from: 255 },
        },
        arHas: 'البقرة 2:255',
        enHas: 'Al-Baqarah 2:255',
      },
      {
        res: {
          title: 'Sahih al-Bukhari 1',
          copyText: 'إنما الأعمال بالنيات',
          citation: { kind: 'sunnah', collection: 'Sahih al-Bukhari', hadithNumber: 1 },
        },
        arHas: 'Sahih al-Bukhari 1',
        enHas: 'Sahih al-Bukhari 1',
      },
      {
        res: {
          title: 'Book title',
          copyText: 'A useful excerpt',
          citation: { kind: 'book', title: 'Book title', page: 12 },
        },
        arHas: 'Book title، ص 12',
        enHas: 'Book title, p. 12',
      },
      {
        res: {
          title: 'Poem title',
          copyText: 'على قدر أهل العزم',
          citation: { kind: 'poetry', poet: 'المتنبي', title: 'على قدر أهل العزم' },
        },
        arHas: 'المتنبي، على قدر أهل العزم',
        enHas: 'المتنبي, على قدر أهل العزم',
      },
      {
        res: {
          title: 'كتب',
          copyText: 'الكتاب: ما يُكتب فيه',
          citation: { kind: 'dictionary', dictionary: 'لسان العرب', headword: 'كتب' },
        },
        arHas: 'لسان العرب: كتب',
        enHas: 'لسان العرب: كتب',
      },
      {
        res: {
          title: 'Study Note',
          copyText: 'My synthesis',
          citation: { kind: 'note', title: 'Study Note' },
        },
        arHas: 'Study Note',
        enHas: 'Study Note',
      },
      {
        res: {
          title: 'Fiqh Lecture',
          copyText: 'Key explanation',
          citation: { kind: 'lecture', title: 'Fiqh Lecture', timestamp: '12:30' },
        },
        arHas: 'Fiqh Lecture (12:30)',
        enHas: 'Fiqh Lecture (12:30)',
      },
      {
        res: {
          title: 'Research Draft',
          copyText: 'Chapter 1 intro',
          citation: { kind: 'manuscript', title: 'Research Draft' },
        },
        arHas: 'Research Draft',
        enHas: 'Research Draft',
      },
      {
        res: {
          title: 'New Discovery',
          copyText: 'Summary text',
          citation: { kind: 'feed', title: 'New Discovery', sourceTitle: 'Quanta' },
        },
        arHas: 'New Discovery (Quanta)',
        enHas: 'New Discovery (Quanta)',
      },
    ];

    for (const entry of cases) {
      const ar = formatCopyWithCitation(entry.res, 'ar');
      const en = formatCopyWithCitation(entry.res, 'en');
      assert.ok(ar.includes(entry.arHas), `AR citation "${ar}" should include "${entry.arHas}"`);
      assert.ok(en.includes(entry.enHas), `EN citation "${en}" should include "${entry.enHas}"`);
      assert.ok(!/[\u2066-\u2069]/u.test(ar), 'AR clipboard citation must not contain bidi isolate controls');
      assert.ok(!/[\u2066-\u2069]/u.test(en), 'EN clipboard citation must not contain bidi isolate controls');
    }

    assert.equal(
      formatGlobalSearchCitation({ kind: 'quran', surah: 2, from: 255, to: 257 }, 'en'),
      'Al-Baqarah 2:255-257'
    );
  });

  it('matches settings and commands in both English and Arabic', () => {
    const enTheme = searchSettings('theme');
    assert.ok(enTheme.some(e => e.id === 'theme'));

    const arTheme = searchSettings('المظهر');
    assert.ok(arTheme.some(e => e.id === 'theme'));

    const enCommands = searchAppCommands('Library', false, 'en');
    assert.ok(enCommands.some(c => c.def.id === 'ws:library' && c.wholeQueryMatch));

    const arCommands = searchAppCommands('المكتبة', false, 'ar');
    assert.ok(arCommands.some(c => c.def.id === 'ws:library' && c.wholeQueryMatch));

    const editorCmds = searchAppCommands('Editor', true, 'en');
    assert.ok(editorCmds.some(c => c.def.id === 'ws:notes-editor'));
  });

  it('validates IPC action payloads strictly and rejects malformed inputs', () => {
    assert.deepEqual(validateGlobalSearchMainAction({ type: 'open-setting', action: 'theme' }), {
      type: 'open-setting',
      action: 'theme',
    });
    assert.deepEqual(validateGlobalSearchMainAction({ type: 'show-all', source: 'quran', query: 'الحمد' }), {
      type: 'show-all',
      source: 'quran',
      query: 'الحمد',
    });
    assert.equal(validateGlobalSearchMainAction(null), null);
    assert.equal(validateGlobalSearchMainAction({ type: 'unknown' }), null);
    assert.equal(validateGlobalSearchMainAction({ type: 'show-all', source: 'invalid-source', query: 'x' }), null);
    assert.equal(validateGlobalSearchMainAction({ type: 'open-target', target: '' }), null);
    assert.equal(validateGlobalSearchMainAction({ type: 'insert-note', text: 'a'.repeat(25_000) }), null);
    assert.equal(GLOBAL_SEARCH_BASE_ORDER.length, 13);
  });
});
