"""Match corpus hadiths to Shamela page text to recover bab (section) headings.

Shamela page rows hold either a heading ("كتاب ..." / "باب ...", often behind
zero-width marks and a "(n)" number) or a hadith that begins with its number.
Hadith numbers differ between editions, so rows are matched by text: rare
five-word sequences from the first 60 normalized words vote for a Shamela
hadith, and a match needs at least 4 votes and twice the runner-up.
"""
import collections
import re
from pathlib import Path

import pyarrow.parquet as pq

from .normalizer import normalize_arabic

DIG = '0-9٠-٩'
LEAD = re.compile(r'^(?:[\s‌‏‎]+|\(?[%s]+\)?\s*[-–]?)*' % DIG)
HEAD = re.compile(r'^(بَابٌ|بَابُ|بَاب|باب)(?=[\s:،.]|$)')
KITAB = re.compile(r'^(كِتَاب|كتاب|أَبْوَابُ|أبواب|ابواب)')
SURAH = re.compile(r'^(سُورَةُ|سُورَةِ|سورة|وَمِنْ سُورَةِ|ومن سورة)')
NUMLINE = re.compile(r'(?:^|\s)([%s]+)\s*[-–]\s*(?:\(([%s]+)\)\s*)?(?=\S)' % (DIG, DIG))
INLINE_HADITH = re.compile(r'\s([%s]+)\s*[-–]\s*(?:\([%s]+\)\s*)?(حَدَّثَ|حدث|أَخْبَرَ|اخبر|وَحَدَّثَ|و)' % (DIG, DIG))
SURAH_TITLE = re.compile(r'^(?:وَمِنْ |ومن )?(?:سُورَةُ|سُورَةِ|سورة)\s+[^\s،.:{(]+(?:\s+(?!وَ|و|قَالَ|قال)[^\s،.:{(]+)?')
PAGE_MARK = re.compile(r'\s*⦗[^⦘]*⦘\s*')
HADITH_START = re.compile(r'^[\s‌]*[%s]+\s*[-–]' % DIG)
EMPTY = ('', 'nan', 'NA')
MAX_SINCE = 30  # hadiths below a heading before it is treated as possibly stale


def segments(parquet: Path):
    """Shamela hadith segments in reading order, each with the bab heading above it."""
    rows = pq.read_table(parquet).to_pylist()
    rows.sort(key=lambda row: int(row['serial_number']))
    # `uncertain`: an unrecognised standalone line appeared since the last heading. Some
    # editions head babs without the word باب, so such a line may be a missed heading.
    bab, current, found, since, uncertain = None, None, [], 0, False
    for row in rows:
        for position, line in enumerate((row['text'] or '').split('\n')):
            text = line.strip()
            if not text:
                continue
            body = LEAD.sub('', text)
            if HEAD.match(body):
                inline = INLINE_HADITH.search(body)  # Muslim: heading and hadith share a line
                bab, since, uncertain = PAGE_MARK.sub(' ', body[:inline.start()] if inline else body).strip(' .‌‏'), 0, False
                current = {'bab': bab, 'text': body[inline.start():], 'serial': row['serial_number'], 'since': 0, 'uncertain': False} if inline else None
                if current:
                    found.append(current)
                continue
            if KITAB.match(body) and not HADITH_START.match(text):
                # A kitab heading may carry its first bab on the same line; start fresh either way.
                bab, current, since, uncertain = None, None, 0, False
                continue
            if SURAH.match(body) and not HADITH_START.match(text):
                # Tafsir sections are headed by the surah, often followed by commentary on the
                # same line; the surah title alone becomes the bab for what follows.
                title = SURAH_TITLE.match(PAGE_MARK.sub(' ', body))
                bab, since, current, uncertain = (title.group(0) if title else body[:80]).strip(' .،:‌‏'), 0, None, False
                continue
            if HADITH_START.match(text):
                current = {'bab': bab, 'text': text, 'serial': row['serial_number'], 'since': since, 'uncertain': uncertain}
                found.append(current)
                since += 1
            else:
                if position == 0:
                    uncertain = True  # a row that starts with neither a number nor a known heading
                if current is not None and len(current['text']) < 3000:
                    current['text'] += ' ' + text
    return found


def grams(text, size=5, limit=60):
    words = normalize_arabic(re.sub(r'[%s()\-–]' % DIG, ' ', text or '')).split()[:limit]
    return {' '.join(words[i:i + size]) for i in range(max(0, len(words) - size + 1))}


def without_bab(title):
    return re.sub(r'^(باب)\s*[:،]?\s*', '', normalize_arabic(title or '')).strip()


def match(db, book, parquet):
    """Return (fills, stats). Fills are (hadith_id, bab, serial, votes) for rows with no section name."""
    found = segments(parquet)
    index = collections.defaultdict(set)
    for position, segment in enumerate(found):
        for gram in grams(segment['text']):
            index[gram].add(position)
    stats, fills = collections.Counter(), []
    rows = db.execute('SELECT id,Section_Arabic,Arabic_Hadith FROM hadiths WHERE book_key=? ORDER BY id', (book,)).fetchall()
    for identity, section, arabic in rows:
        votes = collections.Counter()
        for gram in grams(arabic):
            hits = index.get(gram)
            if hits and len(hits) <= 3:
                votes.update(hits)
        ranked = votes.most_common(2)
        if not ranked:
            stats['no_match'] += 1
            continue
        best, count = ranked[0]
        runner = ranked[1][1] if len(ranked) > 1 else 0
        if count < 4 or count < 2 * runner:
            stats['weak'] += 1
            continue
        bab = found[best]['bab']
        if found[best].get('since', 0) > MAX_SINCE or found[best].get('uncertain'):
            stats['stale_heading'] += 1
            continue
        if (section or '').strip() in EMPTY:
            if bab:
                fills.append((identity, bab, found[best]['serial'], count))
                stats['fillable'] += 1
            else:
                stats['missing_no_heading'] += 1
            continue
        if not bab:
            continue
        ours, theirs = without_bab(section), without_bab(bab)
        same = ours == theirs or ours[:30] == theirs[:30] or (len(ours) > 8 and (theirs.startswith(ours) or ours.startswith(theirs)))
        stats['agree' if same else 'disagree'] += 1
    return fills, stats
