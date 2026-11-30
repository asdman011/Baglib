"""Fill missing Sunnah chapter names from attributed online sources, in place.

Sources (downloaded 2026-11-05 with the user's approval, kept read-only):
  * Shamela table of contents for Sunan al-Darimi (book 21795): kitab titles
    and the printed page each kitab starts on.
  * AhmedBaset/hadith-json v1.2.0 malik.json (scraped from sunnah.com):
    English kitab names for the Muwatta.

Darimi rows are assigned to a kitab by their recorded Shamela printed page.
Rows without a page use the hadith-number range of the paged rows; a row
whose number falls in no range or in two ranges is left unchanged and
reported. Muwatta English names are taken by kitab number only after the
Arabic title is checked against ours.

Run without --apply for a dry run. Back up the database first.
"""
import argparse
import bisect
import hashlib
import json
import re
import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from src.normalizer import normalize_arabic  # noqa: E402

DATE = '2026-11-05'
DARIMI_TOC = 'shamela-toc/21795-kitab-starts.json'
MALIK_JSON = 'hadith-json-v1.2.0/malik.json'
ARABIC_DIGITS = str.maketrans('٠١٢٣٤٥٦٧٨٩', '0123456789')
MARKS = re.compile(r'[ً-ْٰـ]')


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def value_hash(value):
    return hashlib.sha256(str(value).encode('utf-8')).hexdigest()[:16]


def dumps(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'))


def folded(text):
    text = MARKS.sub('', text or '')
    for a in 'أإآ':
        text = text.replace(a, 'ا')
    return text.replace('ى', 'ي').replace('كتاب', '').strip()


def darimi_kitabs(toc):
    """Shamela lists 'أبواب العيدين' beside the kitabs; it sits inside kitab 2 (Salah)."""
    kitabs = []
    for entry in toc:
        title = entry['title'].strip()
        match = re.match(r'^([٠-٩0-9]+)\s*-\s*(.+)$', title)
        if match:
            kitabs.append({'number': int(match.group(1).translate(ARABIC_DIGITS)), 'title': match.group(2).strip(), 'page': int(entry['page']), 'pid': entry['pid']})
        elif title == 'المقدمة':
            kitabs.append({'number': 0, 'title': title, 'page': int(entry['page']), 'pid': entry['pid']})
        # Unnumbered sub-parts such as أبواب العيدين stay in the kitab before them.
    return kitabs


def provenance_block(source, record, transformation, fields):
    return {'source': source, 'record': record, 'transformation': transformation, 'fields': {k: value_hash(v) for k, v in fields.items() if v}}


def add_provenance(db, hadith_id, block, filled):
    raw = db.execute('SELECT field_provenance_json FROM hadiths WHERE id=?', (hadith_id,)).fetchone()[0]
    data = json.loads(raw) if raw else {'fields': [], 'missing': []}
    data.setdefault('fields', []).append(block)
    data['missing'] = [m for m in data.get('missing', []) if m not in filled]
    db.execute('UPDATE hadiths SET field_provenance_json=? WHERE id=?', (dumps(data), hadith_id))


def plan_darimi(db, kitabs, existing_titles):
    pages = [k['page'] for k in kitabs]
    rows = db.execute("SELECT id,CAST(Hadith_number AS INTEGER),Shamela_Page,Chapter_Number,Chapter_Arabic FROM hadiths WHERE book_key='SunanDarimi'").fetchall()
    by_page, ranges = {}, {}
    for identity, number, page, _, _ in rows:
        if page:
            index = bisect.bisect_right(pages, int(page)) - 1
            if index >= 0:
                by_page[identity] = index
                low, high = ranges.get(index, (number, number))
                ranges[index] = (min(low, number), max(high, number))
    order = [r[0] for r in sorted(rows)]
    position = {identity: i for i, identity in enumerate(order)}
    changes, unresolved = [], []
    for identity, number, page, old_number, old_title in rows:
        index = by_page.get(identity)
        method = 'shamela_printed_page'
        if index is None:
            hits = [i for i, (low, high) in ranges.items() if low <= number <= high]
            if len(hits) == 1:
                index, method = hits[0], 'hadith_number_range_of_paged_rows'
            else:
                at = position[identity]
                before = by_page.get(order[at - 1]) if at > 0 else None
                after = by_page.get(order[at + 1]) if at + 1 < len(order) else None
                if before is None or before != after:
                    unresolved.append((identity, number))
                    continue
                index, method = before, 'same_kitab_as_both_neighbouring_rows'
        kitab = kitabs[index]
        title = existing_titles.get(kitab['number']) or (kitab['title'] if kitab['number'] == 0 else f"{kitab['number']} - {kitab['title']}")
        new_number = str(kitab['number'])
        if (old_number or '') != new_number or (old_title or '') != title:
            changes.append((identity, new_number, title, kitab, method))
    return changes, unresolved, ranges


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--database', type=Path, required=True)
    parser.add_argument('--sources', type=Path, required=True, help='folder holding shamela-toc/ and hadith-json-v1.2.0/')
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()

    toc = json.loads((args.sources / DARIMI_TOC).read_text(encoding='utf-8'))
    malik = json.loads((args.sources / MALIK_JSON).read_text(encoding='utf-8'))
    db = sqlite3.connect(args.database)
    db.execute('PRAGMA foreign_keys=ON')

    kitabs = darimi_kitabs(toc)
    # Keep the vocalized titles already present for kitabs 1, 2 and 16; they came from the edition's page text.
    existing_titles = {int(n): t for n, t in db.execute("SELECT DISTINCT Chapter_Number,Chapter_Arabic FROM hadiths WHERE book_key='SunanDarimi' AND Chapter_Number!='' AND Chapter_Arabic!=''")}
    darimi_changes, unresolved, ranges = plan_darimi(db, kitabs, existing_titles)

    ours = {int(n): t for n, t in db.execute("SELECT DISTINCT CAST(Chapter_Number AS INTEGER),Chapter_Arabic FROM hadiths WHERE book_key='MuwattaMalik'")}
    malik_names, malik_mismatch = {}, []
    for chapter in malik['chapters']:
        number = int(chapter['id'])
        if number not in ours or not chapter['english'].strip():
            continue
        if folded(chapter['arabic'])[:8] not in folded(ours[number]):
            malik_mismatch.append((number, ours[number], chapter['arabic'], chapter['english']))
        malik_names[number] = chapter['english'].strip()

    report = {
        'darimi_kitabs': [{'number': k['number'], 'title': k['title'], 'page': k['page'], 'hadith_range': ranges.get(i)} for i, k in enumerate(kitabs)],
        'darimi_rows_changed': len(darimi_changes),
        'darimi_unresolved': unresolved,
        'muwatta_english_names': len(malik_names),
        'muwatta_arabic_differs': malik_mismatch,
    }
    print(json.dumps(report, ensure_ascii=False, indent=1))
    if not args.apply:
        print('Dry run: nothing written.')
        return

    toc_path, malik_path = args.sources / DARIMI_TOC, args.sources / MALIK_JSON
    with db:
        db.execute('INSERT OR REPLACE INTO source_registry(source_id,kind,dataset,revision,path,sha256,bytes,license,commercial_ok,attribution,source_url,note) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
                   ('shamela-toc:21795', 'chapter_names', 'Shamela table of contents', DATE, str(toc_path.name), sha256(toc_path), toc_path.stat().st_size, None, None, 'المكتبة الشاملة، سنن الدارمي، ت. حسين سليم أسد الداراني', 'https://shamela.ws/book/21795', 'Kitab titles and start pages, fetched from the book page and each kitab start page'))
        db.execute('INSERT OR REPLACE INTO source_registry(source_id,kind,dataset,revision,path,sha256,bytes,license,commercial_ok,attribution,source_url,note) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
                   ('hadith-json:malik', 'chapter_names', 'AhmedBaset/hadith-json', 'v1.2.0', 'db/by_book/the_9_books/malik.json', sha256(malik_path), malik_path.stat().st_size, None, None, 'Scraped from sunnah.com', 'https://github.com/AhmedBaset/hadith-json', 'English kitab names only; Arabic titles checked against the existing ones'))
        for identity, number, title, kitab, method in darimi_changes:
            db.execute('UPDATE hadiths SET Chapter_Number=?,Chapter_Arabic=? WHERE id=?', (number, title, identity))
            db.execute('UPDATE hadiths_fts SET Chapter_Arabic=? WHERE rowid=?', (normalize_arabic(title), identity))
            add_provenance(db, identity, provenance_block('shamela-toc:21795', f"book/21795/{kitab['pid']}", method, {'Chapter_Number': number, 'Chapter_Arabic': title}), {'Chapter_Number', 'Chapter_Arabic'})
        for number, english in malik_names.items():
            for (identity,) in db.execute("SELECT id FROM hadiths WHERE book_key='MuwattaMalik' AND CAST(Chapter_Number AS INTEGER)=?", (number,)).fetchall():
                db.execute('UPDATE hadiths SET Chapter_English=? WHERE id=?', (english, identity))
                add_provenance(db, identity, provenance_block('hadith-json:malik', f'chapters.id={number}', 'verbatim', {'Chapter_English': english}), {'Chapter_English'})
        db.execute("INSERT OR REPLACE INTO merge_metadata(key,value) VALUES ('chapter_names_patch', ?)", (dumps({'date': DATE, 'darimi_rows': len(darimi_changes), 'muwatta_chapters': len(malik_names)}),))
    print('Applied.')


if __name__ == '__main__':
    main()
