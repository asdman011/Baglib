"""KEY-392 review: check BagLib's .apkg export with real Anki, and produce an Anki-made .apkg for the reverse check.

Uses Anki's own Python library (the `anki` package in Anki's launcher venv) on throwaway collections only. It never
opens the user's Anki profile.

    "%LOCALAPPDATA%/AnkiProgramFiles/.venv/Scripts/python.exe" -I scripts/anki-roundtrip/real-anki-check.py \
        <workdir> <original.colpkg> <baglib-export.apkg>

1. Restores the original backup into <workdir>/orig with Anki's collection-package import.
2. Imports BagLib's .apkg, with scheduling and deck options, into a fresh <workdir>/new collection.
3. Compares notes (GUID, note type, fields, tags), cards (deck, type, queue, due as an absolute day, interval, ease,
   reps, lapses, left, flags, FSRS memory), review history of live cards, decks and the note types in use.
   Anki's .apkg import keeps history only for cards it imports, so history of deleted cards is not compared here
   (scripts/anki-roundtrip/check.ts covers it inside BagLib).
4. Copies the imported media into the original collection and writes Anki's own modern export (zstd, with scheduling,
   deck options and media) to <workdir>/anki-export.apkg. Feed that to check.ts for the Anki -> BagLib direction.

Prints a JSON summary; "problems" lists the first differences, and is empty when the round trip is lossless.
"""
import json
import os
import shutil
import sys

from anki import import_export_pb2 as ie
from anki._backend import RustBackend
from anki.collection import Collection, ExportAnkiPackageOptions, ImportAnkiPackageRequest

work, colpkg, apkg = sys.argv[1:4]
shutil.rmtree(work, ignore_errors=True)
orig_dir, new_dir = os.path.join(work, 'orig'), os.path.join(work, 'new')
os.makedirs(orig_dir)
os.makedirs(new_dir)

RustBackend().import_collection_package(
    col_path=os.path.join(orig_dir, 'collection.anki2'), backup_path=colpkg,
    media_folder=os.path.join(orig_dir, 'collection.media'), media_db=os.path.join(orig_dir, 'collection.media.db2'))
orig = Collection(os.path.join(orig_dir, 'collection.anki2'))
new = Collection(os.path.join(new_dir, 'collection.anki2'))

always = ie.ImportAnkiPackageUpdateCondition.IMPORT_ANKI_PACKAGE_UPDATE_CONDITION_ALWAYS
options = ie.ImportAnkiPackageOptions(with_scheduling=True, with_deck_configs=True, merge_notetypes=False,
                                      update_notes=always, update_notetypes=always)
log = new.import_anki_package(ImportAnkiPackageRequest(package_path=apkg, options=options)).log


def first_day(col):
    return col.db.scalar('select crt from col') // 86400


def notes(col):
    out = {}
    for guid, mid, fields, tags in col.db.execute('select guid, mid, flds, tags from notes'):
        note_type = col.models.get(mid)
        # A fresh collection already holds Anki's stock note types, so Anki adds "+" to imported ones of the same name.
        out[guid] = (note_type['name'].rstrip('+'), [f['name'] for f in note_type['flds']], fields,
                     ' '.join(sorted(tags.split())))
    return out


def cards(col):
    day0, out = first_day(col), {}
    rows = col.db.execute(
        'select n.guid, c.ord, c.did, c.type, c.queue, c.due, c.ivl, c.factor, c.reps, c.lapses, c.left, c.flags, c.data'
        ' from cards c join notes n on n.id = c.nid')
    for guid, ordinal, deck, kind, queue, due, ivl, factor, reps, lapses, left, flags, data in rows:
        if queue == 1:
            absolute_due = due  # learning: epoch seconds
        elif queue == 3 or kind == 2:
            absolute_due = day0 + due  # review and day-learning: days since the collection was created
        else:
            absolute_due = None  # new cards: a queue position, which an import may renumber
        try:
            memory = json.loads(data or '{}')
        except ValueError:
            memory = {}
        memory_key = tuple(round(memory[k], 4) if isinstance(memory.get(k), (int, float)) else memory.get(k)
                           for k in ('s', 'd', 'dr', 'lrt'))
        out[(guid, ordinal)] = (col.decks.name(deck), kind, queue, absolute_due, ivl, factor, reps, lapses, left, flags,
                                memory_key)
    return out


def history(col):
    rows = col.db.execute(
        'select r.id, n.guid, c.ord, r.ease, r.ivl, r.lastIvl, r.factor, r.time, r.type'
        ' from revlog r join cards c on c.id = r.cid join notes n on n.id = c.nid')
    return {row[0]: row[1:] for row in rows}


def decks(col):
    return sorted(d.name for d in col.decks.all_names_and_ids() if d.name != 'Default')


def note_types_in_use(col):
    used = set(col.db.list('select distinct mid from notes'))
    return {m['name'].rstrip('+'): ([f['name'] for f in m['flds']],
                                    [(t['name'], t['qfmt'], t['afmt']) for t in m['tmpls']], m['css'])
            for m in col.models.all() if m['id'] in used}


summary, problems = {}, []


def compare(label, a, b):
    different = [k for k in set(a) | set(b) if a.get(k) != b.get(k)]
    summary[label] = {'orig': len(a), 'new': len(b), 'different': len(different)}
    for key in sorted(different, key=str)[:3]:
        problems.append({'item': label, 'key': str(key), 'orig': str(a.get(key))[:300], 'new': str(b.get(key))[:300]})


compare('notes', notes(orig), notes(new))
compare('cards', cards(orig), cards(new))
compare('history_of_live_cards', history(orig), history(new))
compare('note_types_in_use', note_types_in_use(orig), note_types_in_use(new))
orig_decks, new_decks = decks(orig), decks(new)
summary['decks'] = {'orig': len(orig_decks), 'new': len(new_decks)}
if orig_decks != new_decks:
    problems.append({'item': 'decks', 'missing': sorted(set(orig_decks) - set(new_decks))[:5],
                     'extra': sorted(set(new_decks) - set(orig_decks))[:5]})
summary['media_in_new_collection'] = len(os.listdir(new.media.dir()))
summary['anki_import_log'] = {name: len(getattr(log, name)) for name in (
    'new', 'updated', 'duplicate', 'conflicting', 'first_field_match', 'missing_notetype', 'missing_deck',
    'empty_first_field')}

# The backup carries no media; give the original the files BagLib exported so Anki's own export includes them.
for name in os.listdir(new.media.dir()):
    shutil.copy2(os.path.join(new.media.dir(), name), os.path.join(orig.media.dir(), name))
anki_export = os.path.join(work, 'anki-export.apkg')
orig.export_anki_package(out_path=anki_export, limit=None, options=ExportAnkiPackageOptions(
    with_scheduling=True, with_deck_configs=True, with_media=True, legacy=False))
summary['anki_export'] = {'path': anki_export, 'bytes': os.path.getsize(anki_export)}
summary['problems'] = problems
summary['lossless'] = not problems
orig.close()
new.close()
print(json.dumps(summary, ensure_ascii=False, indent=1))
