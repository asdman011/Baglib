"""Fill missing bab (section) names from Shamela page text, in place.

Source: mhaamh19/shamela_books_text_full, only the pages of each book, saved
as one Parquet file per book (see manifest.json in the pages folder).
Only rows whose Section_Arabic is empty or 'nan' are written; existing names
are never changed. Muslim and Nasai are excluded: its Shamela text follows a different
bab order, and only 908 of 4,662 comparable rows agreed.

Run without --apply for a dry run. Back up the database first.
"""
import argparse
import hashlib
import json
import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from src.normalizer import normalize_arabic  # noqa: E402
from src.shamela_bab_match import match  # noqa: E402

DATE = '2026-11-05'
# Muslim is left out: Shamela titles its babs on a different scheme from the corpus
# (about 9% of comparable rows name a different bab), so only 12 fills would mix schemes.
BOOKS = {'IbnMajah': ('1198', 'ibnmajah'), 'Tirmidhi': ('1435', 'tirmidhi'), 'Bukhari': ('1681', 'bukhari')}
# Bukhari's Kitab al-Tafsir: later surahs are headed only by their opening words, which
# cannot be told apart from text, so matched headings there can be stale. Left unfilled.
SKIP_CHAPTERS = {'Bukhari': ('تفسير',)}


def skipped(db, book, fills):
    words = SKIP_CHAPTERS.get(book, ())
    if not words:
        return fills, 0
    keep = []
    for fill in fills:
        chapter = normalize_arabic(db.execute('SELECT Chapter_Arabic FROM hadiths WHERE id=?', (fill[0],)).fetchone()[0])
        if not any(word in chapter for word in words):
            keep.append(fill)
    return keep, len(fills) - len(keep)


def value_hash(value):
    return hashlib.sha256(str(value).encode('utf-8')).hexdigest()[:16]


def dumps(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--database', type=Path, required=True)
    parser.add_argument('--pages', type=Path, required=True, help='folder with <bookid>-<name>.parquet and manifest.json')
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    manifest = json.loads((args.pages / 'manifest.json').read_text(encoding='utf-8'))
    db = sqlite3.connect(args.database)
    plans = {}
    for book, (shamela_id, name) in BOOKS.items():
        fills, stats = match(db, book, args.pages / f'{shamela_id}-{name}.parquet')
        fills, left_out = skipped(db, book, fills)
        if left_out:
            stats['skipped_chapter'] = left_out
            stats['fillable'] -= left_out
        plans[book] = (shamela_id, fills)
        print(book, dict(stats))
    if not args.apply:
        print('Dry run: nothing written.')
        return
    with db:
        for book, (shamela_id, fills) in plans.items():
            entry = manifest['books'][shamela_id]
            source = f'shamela-pages:{shamela_id}'
            db.execute('INSERT OR REPLACE INTO source_registry(source_id,kind,dataset,revision,path,sha256,bytes,license,commercial_ok,attribution,source_url,note) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
                       (source, 'section_names', manifest['dataset'], manifest['revision'], f'{shamela_id}-{name}.parquet', entry['sha256'], entry['bytes'], None, None, f"المكتبة الشاملة، {entry['title']}", f'https://shamela.ws/book/{shamela_id}', 'Bab headings matched to corpus rows by text; only empty section names filled'))
            for identity, bab, serial, votes in fills:
                db.execute('UPDATE hadiths SET Section_Arabic=? WHERE id=?', (bab, identity))
                db.execute('UPDATE hadiths_fts SET Section_Arabic=? WHERE rowid=?', (normalize_arabic(bab), identity))
                raw = db.execute('SELECT field_provenance_json FROM hadiths WHERE id=?', (identity,)).fetchone()[0]
                data = json.loads(raw) if raw else {'fields': [], 'missing': []}
                data.setdefault('fields', []).append({'source': source, 'record': f'serial_number={serial}', 'transformation': 'shamela_text_match', 'match_votes': votes, 'fields': {'Section_Arabic': value_hash(bab)}})
                data['missing'] = [m for m in data.get('missing', []) if m != 'Section_Arabic']
                db.execute('UPDATE hadiths SET field_provenance_json=? WHERE id=?', (dumps(data), identity))
        db.execute("INSERT OR REPLACE INTO merge_metadata(key,value) VALUES ('bab_names_patch', ?)", (dumps({'date': DATE, **{book: len(fills) for book, (_, fills) in plans.items()}}),))
    print('Applied.')


if __name__ == '__main__':
    main()
