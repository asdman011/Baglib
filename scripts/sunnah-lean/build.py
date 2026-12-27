"""Makes the hadith database BagLib ships, without the narrators (the user, 2026-12-27: their data is not complete).

Reads the merged corpus and writes a new file in `data/ship`, which is what the installer takes; the source is opened read-only and never changed.
Left out: the narrator profiles, the chain links and the chain column of each hadith (emptied, since readers expect it).
Run: .baglib-data/pdf-engine/venv/Scripts/python.exe -I scripts/sunnah-lean/build.py
"""
import os
import sqlite3
import sys
from pathlib import Path

folder = Path(__file__).resolve().parents[2] / 'tools/hadith-alignment/data'
name = 'sunnah_merged_quranlab_v1.sqlite'
source, target = folder / 'output' / name, folder / 'ship' / name
target.parent.mkdir(exist_ok=True)
part = target.with_suffix('.part')
part.unlink(missing_ok=True)
read = sqlite3.connect(f'{source.as_uri()}?mode=ro', uri=True)
made = sqlite3.connect(part)
read.backup(made, pages=20000)
read.close()
made.execute('PRAGMA journal_mode=OFF')
made.execute('PRAGMA synchronous=OFF')
made.execute('PRAGMA foreign_keys=OFF')
triggers = made.execute("SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='hadiths'").fetchall()
if triggers:
    sys.exit(f'The hadiths table has triggers {triggers}: look at them first.')
made.execute("UPDATE hadiths SET Itqan_Narrator_Chain_JSON='[]'")
made.execute('DROP TABLE hadith_narrators')
made.execute('DROP TABLE rijal_narrators')
made.commit()
made.execute('VACUUM')
check = made.execute('PRAGMA quick_check').fetchone()[0]
count = made.execute('SELECT COUNT(*) FROM hadiths').fetchone()[0]
made.close()
if check != 'ok':
    sys.exit(f'The new file is not sound: {check}')
os.replace(part, target)
print(f'{target.name}: {target.stat().st_size / 1e6:.0f} MB (was {source.stat().st_size / 1e6:.0f}), {count} hadiths')
