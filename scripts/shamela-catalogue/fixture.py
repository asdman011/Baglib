"""KEY-495: a small made-up file in the dataset's shape (two row groups, dictionary pages that overflow into plain ones) for the tests.

  python -X utf8 scripts/shamela-catalogue/fixture.py   (needs pyarrow)
"""
import gzip, json, os, random, sys
import pyarrow as pa, pyarrow.parquet as pq
from build import LARGE, SMALL, pages_of

OUT = os.path.join(os.path.dirname(os.path.abspath(sys.argv[0])), '../../tests/fixtures/shamela')
os.makedirs(OUT, exist_ok=True)
random.seed(495)
letters = 'ابتثجحخدذرزسشصضطظعغفقكلمنهوي'
word = lambda: ''.join(random.choices(letters, k=random.randint(2, 7)))
sentence = lambda n: ' '.join(word() for _ in range(n))
rows = []
card = ['القسم: العقيدة', 'الكتاب : كتاب للاختبار', 'المؤلف : مؤلف', 'الناشر : دار الاختبار ، بيروت']
for book, count in (('11', 5), ('22', 900), ('33', 700), ('44', 40)):
    for i in range(count):
        volume = str(1 + i // 450) if book == '22' else '1'
        text = sentence(random.randint(5, 60)) if i % 9 else 'فراغ'
        if i % 7 == 1: text = '‌ ‌باب ' + text
        if i % 50 == 3: text = 'صدر ' + text + ' ‌ ‌فصل <وسط> & آخر'
        notes = '\n'.join(f'{n}. ({n}) {sentence(4)}' for n in range(1, 1 + i % 3)) or 'None'
        page = str(i % 450)
        if i % 450 == 0: text, notes, page = '\n'.join(' '.join(card[k:]) for k in range(4)), 'None', 'None'
        rows.append((book, None if i == 4 else volume, page, text, None if i == 2 else notes))
table = pa.table({name: pa.array([row[k] for row in rows], pa.string()) for k, name in enumerate(['book_id', 'volume_number', 'page_number', 'text', 'foot_note'])})
path = os.path.join(OUT, 'train-category-001.parquet')
pq.write_table(table, path, row_group_size=1000, compression='snappy', data_page_size=16384, dictionary_pagesize_limit=20000, write_batch_size=100, max_rows_per_page=250)
meta = pq.ParquetFile(path).metadata
groups, base = [], 0
with open(path, 'rb') as file:
    def read(at, length):
        file.seek(at)
        return file.read(length)
    for g in range(meta.num_row_groups):
        group = meta.row_group(g)
        chunks = {group.column(i).path_in_schema: group.column(i) for i in range(group.num_columns)}
        place = {name: (chunks[name].dictionary_page_offset, chunks[name].total_compressed_size) for name in chunks}
        groups.append([1, base, group.num_rows, *([place[name][0], *pages_of(read, *place[name], group.num_rows)] for name in LARGE), *(list(place[name]) for name in SMALL)])
        base += group.num_rows
books, at = [], 0
for book, count in (('11', 5), ('22', 900), ('33', 700), ('44', 40)):
    books.append([int(book), f'كتاب {book}', 'العنوان المطبوع' if book == '22' else '', 0, 0, at, count, 2 if book == '22' else 1])
    at += count
books.append([55, 'كتاب بلا نص', '', 0, -1, -1, 0, 0])
with open(os.path.join(OUT, 'catalogue.json.gz'), 'wb') as file: file.write(gzip.compress(json.dumps({'dataset': 'test/books', 'revision': 'r1', 'sections': ['العقيدة'], 'authors': [['مؤلف', 310]], 'groups': groups, 'books': books}, ensure_ascii=False).encode('utf8'), 9, mtime=0))
with open(os.path.join(OUT, 'rows.json.gz'), 'wb') as file: file.write(gzip.compress(json.dumps(rows, ensure_ascii=False).encode('utf8'), 9, mtime=0))
print([[len(g[3][2]), sum(p[2] for p in g[3][2]), len(g[4][2]), sum(p[2] for p in g[4][2])] for g in groups], os.path.getsize(path))
