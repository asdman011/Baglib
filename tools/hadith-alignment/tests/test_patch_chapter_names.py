import json
import sqlite3

from patch_chapter_names import darimi_kitabs, plan_darimi

TOC = [
    {'pid': 2, 'title': 'المقدمة', 'page': '153'},
    {'pid': 744, 'title': '١ - كتاب الطهارة', 'page': '513'},
    {'pid': 1393, 'title': '٢ - كتاب الصلاة', 'page': '755'},
    {'pid': 2008, 'title': 'أبواب العيدين', 'page': '997'},
    {'pid': 2031, 'title': '٣ - من كتاب الزكاة', 'page': '1005'},
]


def database(rows):
    db = sqlite3.connect(':memory:')
    db.execute('CREATE TABLE hadiths(id INTEGER PRIMARY KEY,book_key TEXT,Hadith_number TEXT,Shamela_Page TEXT,Chapter_Number TEXT,Chapter_Arabic TEXT)')
    db.executemany("INSERT INTO hadiths VALUES (?,'SunanDarimi',?,?,?,?)", rows)
    return db


def test_kitabs_keep_numbering_and_fold_unnumbered_parts():
    kitabs = darimi_kitabs(TOC)
    assert [(k['number'], k['title']) for k in kitabs] == [(0, 'المقدمة'), (1, 'كتاب الطهارة'), (2, 'كتاب الصلاة'), (3, 'من كتاب الزكاة')]
    assert [k['page'] for k in kitabs] == [153, 513, 755, 1005]


def test_rows_follow_printed_page_not_a_misnumbered_hadith_number():
    db = database([
        (1, '671', '497', '', ''),
        (2, '672', '499', '', ''),
        (3, '674', '', '', ''),     # no page, number overlaps two kitabs
        (4, '675', '506', '', ''),
        (5, '676', '513', '1', '1 - كِتَابٌ الطَّهَارَةِ'),
        (6, '672', '532', '', ''),  # misnumbered row inside Taharah
        (7, '1700', '1010', '2', '2 - كِتَابُ الصَّلَاةِ'),  # page after Eid parts belongs to Zakat
    ])
    existing = {1: '1 - كِتَابٌ الطَّهَارَةِ', 2: '2 - كِتَابُ الصَّلَاةِ'}
    changes, unresolved, _ = plan_darimi(db, darimi_kitabs(TOC), existing)
    by_id = {identity: (number, title, method) for identity, number, title, _, method in changes}
    assert unresolved == []
    assert by_id[1][:2] == ('0', 'المقدمة')
    assert by_id[3] == ('0', 'المقدمة', 'same_kitab_as_both_neighbouring_rows')
    assert by_id[6][:2] == ('1', '1 - كِتَابٌ الطَّهَارَةِ')
    assert by_id[7][:2] == ('3', '3 - من كتاب الزكاة')
    assert 5 not in by_id  # already correct, left untouched


def test_dry_run_writes_nothing(tmp_path, monkeypatch, capsys):
    import patch_chapter_names as patch
    sources = tmp_path / 'sources'
    (sources / 'shamela-toc').mkdir(parents=True)
    (sources / 'hadith-json-v1.2.0').mkdir()
    (sources / 'shamela-toc' / '21795-kitab-starts.json').write_text(json.dumps(TOC, ensure_ascii=False), encoding='utf-8')
    (sources / 'hadith-json-v1.2.0' / 'malik.json').write_text(json.dumps({'chapters': [{'id': 1, 'arabic': 'كتاب وقوت الصلاة', 'english': 'The Times of Prayer'}]}, ensure_ascii=False), encoding='utf-8')
    path = tmp_path / 'db.sqlite'
    db = sqlite3.connect(path)
    db.execute('CREATE TABLE hadiths(id INTEGER PRIMARY KEY,book_key TEXT,Hadith_number TEXT,Shamela_Page TEXT,Chapter_Number TEXT,Chapter_Arabic TEXT,Chapter_English TEXT)')
    db.execute("INSERT INTO hadiths VALUES (1,'SunanDarimi','1','153','','',''),(2,'MuwattaMalik','1','','1','1 - كِتَابُ وُقُوتِ الصَّلَاةِ','')")
    db.commit(); db.close()
    before = path.read_bytes()
    monkeypatch.setattr('sys.argv', ['patch', '--database', str(path), '--sources', str(sources)])
    patch.main()
    assert path.read_bytes() == before
    assert 'Dry run' in capsys.readouterr().out
