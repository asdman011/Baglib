"""KEY-981: makes the data the setup of version one brings, by assets/installer/edition.json, in .baglib-data/setup-data.

The full files are opened read-only and never changed: development runs and the user's own BagLib keep everything.
Run: .baglib-data/pdf-engine/venv/Scripts/python.exe -I scripts/setup-data/build.py [sunnah] [poetry] [quran]
Then the poetry file is packed by scripts/poetry-pack/build.mjs and the chapters are counted by scripts/sunnah-chapters/build.mjs
(npm run setup-data does all of it).
"""
import json
import os
import shutil
import sqlite3
import sys
import zipfile
from pathlib import Path

root = Path(__file__).resolve().parents[2]
edition = json.loads((root / 'assets/installer/edition.json').read_text(encoding='utf-8'))
out = root / '.baglib-data/setup-data'
wanted = sys.argv[1:] or ['sunnah', 'poetry', 'quran']


def ready(path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_suffix('.part')
    part.unlink(missing_ok=True)
    return part


def finish(db: sqlite3.Connection, part: Path, target: Path) -> None:
    db.commit()
    db.execute('VACUUM')
    check = db.execute('PRAGMA quick_check').fetchone()[0]
    db.close()
    if check != 'ok':
        sys.exit(f'{target.name} is not sound: {check}')
    os.replace(part, target)
    print(f'{target.name}: {target.stat().st_size / 1e6:.0f} MB', flush=True)


def sunnah() -> None:
    source = root / 'tools/hadith-alignment/data/ship/sunnah_merged_quranlab_v1.sqlite'
    target = out / 'sunnah' / source.name
    part = ready(target)
    read = sqlite3.connect(f'{source.as_uri()}?mode=ro', uri=True)
    db = sqlite3.connect(part)
    db.execute('PRAGMA journal_mode=OFF')
    db.execute('PRAGMA synchronous=OFF')
    read.backup(db, pages=20000)
    read.close()
    names = {'Tirmizi': 'Tirmidhi', 'IbnMaja': 'IbnMajah'}
    books = [names.get(book, book) for book in edition['sunnah']['books']]
    marks = ','.join('?' * len(books))
    low, high, count = db.execute(f'SELECT MIN(id),MAX(id),COUNT(*) FROM hadiths WHERE book_key IN ({marks})', books).fetchone()
    # The app finds related hadiths by their place in the file: the books that stay must be its first rows, without gaps.
    if low != 1 or high != count:
        sys.exit('The packed books are not the first of the file.')
    for table, column in [('quran_hadith_root_bridge', 'hadith_id'), ('grading_judgments', 'hadith_id'), ('hadith_grading_summary', 'hadith_id'), ('source_book_rows', 'hadith_id'), ('hadiths_fts', 'rowid'), ('variant_translation_fts', 'rowid'), ('hadiths', 'id')]:
        db.execute(f'DELETE FROM {table} WHERE {column} IS NULL OR {column}>?', (high,))
    db.execute('DELETE FROM hadith_crosswalk WHERE hadith_id IS NULL OR hadith_id>?', (high,))
    db.execute('CREATE TEMP TABLE kept AS SELECT DISTINCT source_key FROM hadith_crosswalk')
    db.execute('CREATE UNIQUE INDEX temp.kept_key ON kept(source_key)')
    db.execute('DELETE FROM quranlab_records WHERE source_key NOT IN (SELECT source_key FROM kept)')
    db.execute("INSERT INTO hadiths_fts(hadiths_fts) VALUES('optimize')")
    db.execute("INSERT INTO variant_translation_fts(variant_translation_fts) VALUES('optimize')")
    finish(db, part, target)
    print(f'  {count} hadiths of {", ".join(books)}')


def poetry() -> None:
    source = root / '.baglib-data/test-corpus/partitions/bayan_poetry.sqlite'
    target = out / 'poetry-source/bayan_poetry.sqlite'
    part = ready(target)
    eras = edition['poetry']['eras']
    named = {name: era for era, poets in json.loads((root / 'scripts/setup-data/poets.json').read_text(encoding='utf-8')).items() if era != 'about' for name in poets}
    db = sqlite3.connect(part, uri=True)
    db.execute('PRAGMA journal_mode=OFF')
    db.execute('PRAGMA synchronous=OFF')
    db.execute(f"ATTACH '{source.as_uri()}?mode=ro&immutable=1' AS full")
    db.execute(f"PRAGMA user_version={db.execute('PRAGMA full.user_version').fetchone()[0]}")
    schema = db.execute("SELECT type,name,sql FROM full.sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'poems_fts_%'").fetchall()
    for kind, name, sql in schema:
        if kind == 'table':
            db.execute(sql)
    db.execute(f"INSERT INTO poets SELECT * FROM full.poets WHERE language='ar' AND era IN ({','.join('?' * len(eras))})", eras)
    for name, era in named.items():
        rows = db.execute("SELECT id FROM full.poets WHERE name=? AND era IS NULL AND slug LIKE 'https://www.aldiwan.net/%'", (name,)).fetchall()
        if len(rows) != 1:
            sys.exit(f'{name}: {len(rows)} poets of this name')
        db.execute('INSERT INTO poets SELECT * FROM full.poets WHERE id=?', rows[0])
        db.execute('UPDATE poets SET era=? WHERE id=?', (era, rows[0][0]))
    db.execute('INSERT INTO poems SELECT * FROM full.poems WHERE poet_id IN (SELECT id FROM poets) ORDER BY id')
    db.execute('INSERT INTO poems_fts(rowid,title_normalized,poet_name_normalized,search_text_normalized) SELECT rowid,title_normalized,poet_name_normalized,search_text_normalized FROM full.poems_fts WHERE rowid IN (SELECT id FROM poems) ORDER BY rowid')
    for kind, name, sql in schema:
        if kind != 'table':
            db.execute(sql)
    db.execute("INSERT INTO poems_fts(poems_fts) VALUES('optimize')")
    counts = db.execute('SELECT era,COUNT(*),SUM(poem_count) FROM poets GROUP BY era').fetchall()
    db.commit()
    db.execute('DETACH full')
    finish(db, part, target)
    for era, poets, poems in counts:
        print(f'  {era}: {poets} poets, {poems} poems')


def quran() -> None:
    """The packs the user added to the Quran and the setup does not have yet, as they were downloaded; not Warsh."""
    source = root / '.baglib-data/test-corpus/quran'
    target = out / 'quran-packs'
    shutil.rmtree(target, ignore_errors=True)
    target.mkdir(parents=True)
    presets = (root / 'src/shared/quran-resource-presets.ts').read_text(encoding='utf-8')
    db = sqlite3.connect(f"{(source / 'catalog.sqlite').as_uri()}?mode=ro&immutable=1", uri=True)
    retired = presets.split('RETIRED_RESOURCES')[-1]
    packs, size = [], 0
    for pack, resource, descriptor in db.execute('SELECT id,resource_id,descriptor FROM packs ORDER BY resource_id'):
        archive = source / 'packs' / pack / 'source.archive'
        if f"id: '{resource}'" in presets or 'warsh' in resource or resource in retired or not archive.is_file():
            continue
        name = resource.replace('/', '-') + ('.zip' if zipfile.is_zipfile(archive) else '.pack')
        shutil.copyfile(archive, target / name)
        packs.append({'id': resource, 'title': json.loads(descriptor)['resource']['title'], 'file': name})
        size += archive.stat().st_size
    db.close()
    (target / 'packs.json').write_text(json.dumps(packs, ensure_ascii=False, indent=1), encoding='utf-8')
    print(f'quran-packs: {len(packs)} packs, {size / 1e6:.0f} MB')
    for item in packs:
        print(f"  {item['id']} {item['title']}")


for part_name in wanted:
    {'sunnah': sunnah, 'poetry': poetry, 'quran': quran}[part_name]()
