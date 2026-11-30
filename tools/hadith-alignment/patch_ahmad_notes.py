"""Fill missing Musnad Ahmad takhrij notes and grades from Shamela pages, in place.

Source: Shamela book 25794 (al-Risala, ed. Shu'ayb al-Arna'ut and others), its
pages from mhaamh19/shamela_books_text_full. Each hadith is paired with the
footnotes its own markers point to (see src/ahmad_notes.py). Only rows whose
Arabic_Comment is empty are written; a grade is added only where Arabic_Grade
is empty and the note states one. A row is skipped unless at least three of
its first eight words appear at the start of the Shamela hadith it is paired with.

Run without --apply for a dry run. Back up the database first.
"""
import argparse
import hashlib
import json
import re
import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from src.ahmad_notes import collect  # noqa: E402
from src.grade_extractor import extract_standardized_hadith_grade  # noqa: E402
from src.normalizer import normalize_arabic  # noqa: E402

DATE = '2026-11-05'
BOOK_ID = '25794'
TITLE = 'مسند الإمام أحمد بن حنبل'
AUTHOR = 'شعيب الأرنؤوط؛ عادل مرشد وآخرون'


def value_hash(value):
    return hashlib.sha256(str(value).encode('utf-8')).hexdigest()[:16]


def dumps(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'))


def grade_of(note):
    """First grade stated in a note, reading each line alone; variant-reading lines and "(n)" prefixes are skipped over."""
    for line in (note or '').split('\n'):
        found = extract_standardized_hadith_grade(re.sub(r'^\s*\(\d{1,2}\)\s*', '', line))
        if found:
            return found
    return None


def plan_replacements(db, notes):
    """Older notes that begin with the previous hadith's continuation ("1. = ...") are replaced by
    the hadith's own note. A grade that was read from the old text is replaced by the new note's
    grade, or cleared when the new note states none; grades from other sources are kept."""
    rows = db.execute("SELECT id,Hadith_number,Arabic_Hadith,Arabic_Comment,Arabic_Grade FROM hadiths WHERE book_key='MusnadAhmad' AND Tafseel_Match_Method='shamela_inline_footnote' AND (Arabic_Comment LIKE '1. =%' OR Arabic_Comment LIKE '=%')").fetchall()
    changes, stats = [], {'continuation_notes': len(rows), 'replaced': 0, 'grade_set': 0, 'grade_cleared': 0, 'grade_kept_other_source': 0, 'skipped': 0}
    for identity, number, arabic, comment, grade in rows:
        try:
            entry = notes.get(int(float(number)))
        except (TypeError, ValueError):
            entry = None
        if not entry or not entry['note'] or not same_hadith(arabic, entry['head']):
            stats['skipped'] += 1
            continue
        old = (extract_standardized_hadith_grade(comment) or {}).get('arabic')
        new = grade_of(entry['note'])
        if grade and grade != old:
            action = 'keep'
            stats['grade_kept_other_source'] += 1
        elif new and new['arabic'] != grade:
            action = 'set'
            stats['grade_set'] += 1
        elif not new and grade:
            action = 'clear'
            stats['grade_cleared'] += 1
        else:
            action = 'keep'
        changes.append((identity, entry, new, action))
        stats['replaced'] += 1
    return changes, stats


def same_hadith(ours, head):
    words = [w for w in normalize_arabic(ours or '').split() if len(w) > 2][:8]
    theirs = set(normalize_arabic(head or '').split())
    return sum(w in theirs for w in words) >= 3


def plan(db, notes):
    rows = db.execute("SELECT id,Hadith_number,Arabic_Hadith,Arabic_Comment,Arabic_Grade FROM hadiths WHERE book_key='MusnadAhmad'").fetchall()
    fills, stats = [], {'missing_note': 0, 'filled': 0, 'grades': 0, 'no_source_note': 0, 'text_mismatch': 0, 'bad_number': 0}
    for identity, number, arabic, comment, grade in rows:
        if (comment or '').strip():
            continue
        stats['missing_note'] += 1
        try:
            entry = notes.get(int(float(number)))
        except (TypeError, ValueError):
            stats['bad_number'] += 1
            continue
        if not entry or not entry['note']:
            stats['no_source_note'] += 1
            continue
        if not same_hadith(arabic, entry['head']):
            stats['text_mismatch'] += 1
            continue
        derived = None if (grade or '').strip() else extract_standardized_hadith_grade(entry['note'])
        fills.append((identity, entry, derived))
        stats['filled'] += 1
        stats['grades'] += bool(derived)
    return fills, stats


def replace(db, changes, stats):
    source = f'shamela-pages:{BOOK_ID}'
    with db:
        for identity, entry, new, action in changes:
            note = entry['note']
            values = {'Arabic_Comment': note, 'Arabic_Tafseel': note, 'Shamela_Volume': entry['volume'], 'Shamela_Page': entry['page'],
                      'Source_Row_Reference': f"Shamela:{BOOK_ID}:v{entry['volume']}:p{entry['page']}:s{entry['serial']}", 'Tafseel_Match_Method': 'shamela_footnote_marker'}
            if action == 'set':
                values.update(Arabic_Grade=new['arabic'], English_Grade=new['english'])
            elif action == 'clear':
                values.update(Arabic_Grade='', English_Grade='')
            db.execute(f"UPDATE hadiths SET {','.join(f'{k}=?' for k in values)} WHERE id=?", (*values.values(), identity))
            db.execute('UPDATE hadiths_fts SET Arabic_Tafseel_Norm=? WHERE rowid=?', (normalize_arabic(note), identity))
            raw = db.execute('SELECT field_provenance_json FROM hadiths WHERE id=?', (identity,)).fetchone()[0]
            data = json.loads(raw) if raw else {'fields': [], 'missing': []}
            data.setdefault('fields', []).append({'source': source, 'record': f"serial_number={entry['serial']}", 'transformation': 'shamela_footnote_marker_replaced_continuation',
                                                 'fields': {k: value_hash(v) for k, v in values.items() if k in ('Arabic_Comment', 'Arabic_Tafseel', 'Arabic_Grade', 'English_Grade') and v}})
            if action == 'clear':
                data['fields'].append({'source': source, 'record': f"serial_number={entry['serial']}", 'transformation': 'grade_cleared_was_read_from_previous_hadith_note', 'fields': {}})
            db.execute('UPDATE hadiths SET field_provenance_json=? WHERE id=?', (dumps(data), identity))
        db.execute("INSERT OR REPLACE INTO merge_metadata(key,value) VALUES ('ahmad_notes_replacement', ?)", (dumps({'date': DATE, **stats}),))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--database', type=Path, required=True)
    parser.add_argument('--pages', type=Path, required=True)
    parser.add_argument('--replace-continuations', action='store_true', help='replace older notes that start with the previous hadith\'s continuation (approved by the user on 2026-11-05)')
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    manifest = json.loads((args.pages / 'manifest.json').read_text(encoding='utf-8'))
    notes = collect(args.pages / f'{BOOK_ID}-ahmad.parquet')
    db = sqlite3.connect(args.database)
    if args.replace_continuations:
        changes, stats = plan_replacements(db, notes)
        print(stats)
        if args.apply:
            replace(db, changes, stats)
            print('Applied.')
        else:
            print('Dry run: nothing written.')
        return
    fills, stats = plan(db, notes)
    print(stats)
    if not args.apply:
        print('Dry run: nothing written.')
        return
    entry_meta = manifest['books'][BOOK_ID]
    source = f'shamela-pages:{BOOK_ID}'
    with db:
        db.execute('INSERT OR REPLACE INTO source_registry(source_id,kind,dataset,revision,path,sha256,bytes,license,commercial_ok,attribution,source_url,note) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
                   (source, 'takhrij_notes', manifest['dataset'], manifest['revision'], f'{BOOK_ID}-ahmad.parquet', entry_meta['sha256'], entry_meta['bytes'], None, None, f'المكتبة الشاملة، {TITLE}، ت. {AUTHOR}', f'https://shamela.ws/book/{BOOK_ID}', 'Footnotes paired to hadiths by their markers; only empty notes and grades filled'))
        for identity, entry, derived in fills:
            note = entry['note']
            reference = f"Shamela:{BOOK_ID}:v{entry['volume']}:p{entry['page']}:s{entry['serial']}"
            values = {'Arabic_Comment': note, 'Arabic_Tafseel': note, 'Commentary_Book_ID': int(BOOK_ID), 'Commentary_Book_Title': TITLE, 'Commentary_Author': AUTHOR,
                      'Commentary_Shamela_URL': f'https://shamela.ws/book/{BOOK_ID}', 'Shamela_Volume': entry['volume'], 'Shamela_Page': entry['page'], 'Source_Row_Reference': reference,
                      'Tafseel_Match_Method': 'shamela_footnote_marker', 'Tafseel_Match_Score': 1.0}
            if derived:
                values.update(Arabic_Grade=derived['arabic'], English_Grade=derived['english'])
            db.execute(f"UPDATE hadiths SET {','.join(f'{k}=?' for k in values)} WHERE id=?", (*values.values(), identity))
            db.execute('UPDATE hadiths_fts SET Arabic_Tafseel_Norm=? WHERE rowid=?', (normalize_arabic(note), identity))
            raw = db.execute('SELECT field_provenance_json FROM hadiths WHERE id=?', (identity,)).fetchone()[0]
            data = json.loads(raw) if raw else {'fields': [], 'missing': []}
            data.setdefault('fields', []).append({'source': source, 'record': f"serial_number={entry['serial']}", 'transformation': 'shamela_footnote_marker', 'fields': {k: value_hash(v) for k, v in values.items() if k in ('Arabic_Comment', 'Arabic_Tafseel', 'Shamela_Volume', 'Shamela_Page')}})
            if derived:
                data['fields'].append({'source': source, 'record': f"serial_number={entry['serial']}", 'transformation': 'grade_extracted_from_note', 'fields': {'Arabic_Grade': value_hash(derived['arabic']), 'English_Grade': value_hash(derived['english'])}})
            data['missing'] = [m for m in data.get('missing', []) if m not in values]
            db.execute('UPDATE hadiths SET field_provenance_json=? WHERE id=?', (dumps(data), identity))
        db.execute("INSERT OR REPLACE INTO merge_metadata(key,value) VALUES ('ahmad_notes_patch', ?)", (dumps({'date': DATE, 'notes': len(fills), 'grades': stats['grades']}),))
    print('Applied.')


if __name__ == '__main__':
    main()
