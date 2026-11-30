import pyarrow as pa
import pyarrow.parquet as pq

from src.ahmad_notes import collect
from src.shamela_bab_match import segments


def pages(tmp_path, rows):
    columns = ['serial_number', 'volume_number', 'page_number', 'text', 'foot_note']
    table = pa.table({c: [str(r.get(c, '')) for r in rows] for c in columns})
    path = tmp_path / 'book.parquet'
    pq.write_table(table, path)
    return path


def test_headings_with_marks_numbers_and_surahs(tmp_path):
    path = pages(tmp_path, [
        {'serial_number': 1, 'text': '‌ ‌كِتَابُ الطَّهَارَةِ'},
        {'serial_number': 2, 'text': '(65) ‌ ‌ بَابٌ: الْوُضُوءُ ثَلَاثًا'},
        {'serial_number': 3, 'text': '10 - حَدَّثَنَا قُتَيْبَةُ عن مالك'},
        {'serial_number': 4, 'text': 'سُورَةُ الْحَجِّ وَقَالَ ابْنُ عُيَيْنَةَ: الْمُخْبِتِينَ'},
        {'serial_number': 5, 'text': '11 - حَدَّثَنَا الْحُمَيْدِيُّ'},
        {'serial_number': 6, 'text': 'قَوْلُ اللهِ تَعَالَى {قُلْ هُوَ الْقَادِرُ}'},
        {'serial_number': 7, 'text': '12 - حَدَّثَنِي إِبْرَاهِيمُ'},
    ])
    found = segments(path)
    assert [s['bab'] for s in found] == ['بَابٌ: الْوُضُوءُ ثَلَاثًا', 'سُورَةُ الْحَجِّ', 'سُورَةُ الْحَجِّ']
    assert [s['uncertain'] for s in found] == [False, False, True]  # a heading without باب was missed


def test_muslim_heading_on_the_same_line_as_its_hadith(tmp_path):
    path = pages(tmp_path, [{'serial_number': 1, 'text': '‌ ‌11 - بَاب الصِّدْقِ فِي الْبَيْعِ . 47 - (1532) حَدَّثَنَا مُحَمَّدُ'}])
    found = segments(path)
    assert found[0]['bab'] == 'بَاب الصِّدْقِ فِي الْبَيْعِ'
    assert found[0]['text'].lstrip().startswith('47')


def test_ahmad_notes_follow_markers_and_continuations(tmp_path):
    path = pages(tmp_path, [
        {'serial_number': 1, 'volume_number': '1', 'page_number': '10', 'text': '5 - حَدَّثَنَا وَكِيعٌ قَالَ (1). 6 - حَدَّثَنَا يَزِيدُ (2).', 'foot_note': '1. إسناده صحيح على شرط الشيخين.\n2. إسناده حسن، وأخرجه'},
        {'serial_number': 2, 'volume_number': '1', 'page_number': '11', 'text': '7 - حَدَّثَنَا عَفَّانُ (1).', 'foot_note': '1. = أبو داود (12).\n(1) إسناده ضعيف.'},
        {'serial_number': 3, 'volume_number': '46', 'page_number': '1', 'text': '8 - فهرس', 'foot_note': '1. index'},
    ])
    notes = collect(path)
    assert notes[5]['note'] == 'إسناده صحيح على شرط الشيخين.'
    assert notes[6]['note'] == 'إسناده حسن، وأخرجه أبو داود (12).'  # "=" continues the previous page's last note
    assert notes[7]['note'] == 'إسناده ضعيف.'
    assert 8 not in notes  # index volumes are skipped
