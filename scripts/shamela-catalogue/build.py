"""KEY-495: the table of Shamela books BagLib offers (assets/shamela/catalogue.json.gz).

Names, authors and sections come from an installed Shamela library (master.db, read only); the place of each book's text
comes from the public Hugging Face dataset, reading only the small columns of its 40 files (about 25 MB in all) and the
headers of its text pages, never the text itself. With the place of every page, the app asks for one book's bytes only.

  python -X utf8 scripts/shamela-catalogue/build.py M:/shamela4/database/master.db [cache folder]

Needs pyarrow (tools/hadith-alignment/.venv has it). runs.json, footers.json and pages.json of an earlier scan of the same
revision, in the cache folder, skip the network.
"""
import collections, gzip, http.client, io, json, os, shutil, sqlite3, sys, tempfile, time, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

DATASET = 'MoMonir/shamela_books_text_full'
REVISION = 'd1f17336f89195f29f2cdebb4157e3c6bd6a8c26'
FILES = 40
HERE = os.path.dirname(os.path.abspath(sys.argv[0]))
OUT = os.path.join(HERE, '../../assets/shamela/catalogue.json.gz')
NONE = {None, '', 'None'}
LARGE = ['text', 'foot_note']
SMALL = ['page_number', 'volume_number', 'book_id']


def url(n):
    return f'https://huggingface.co/datasets/{DATASET}/resolve/{REVISION}/data/train-category-{n:03d}.parquet'


def ranged(address, first, last):
    request = urllib.request.Request(address, headers={'Range': f'bytes={first}-{last}'})
    with urllib.request.urlopen(request, timeout=90) as answer:
        return answer.read(), answer.headers


class Remote(io.RawIOBase):
    def __init__(self, address):
        self.address, self.at = address, 0
        self.size = int(ranged(address, 0, 7)[1]['Content-Range'].split('/')[1])

    def seekable(self): return True
    def readable(self): return True
    def tell(self): return self.at

    def seek(self, offset, whence=0):
        self.at = offset if whence == 0 else self.at + offset if whence == 1 else self.size + offset
        return self.at

    def read(self, n=-1):
        if n < 0: n = self.size - self.at
        if n == 0: return b''
        data, _ = ranged(self.address, self.at, self.at + n - 1)
        self.at += len(data)
        return data


def scan():
    """[book, first row, rows, file, title, volumes] of every unbroken run of rows."""
    import pyarrow.parquet as pq

    def one(n):
        table = pq.ParquetFile(Remote(url(n)), pre_buffer=False).read(columns=['book_id', 'book_title', 'volume_number'], use_threads=False)
        return [table[name].to_pylist() for name in ('book_id', 'book_title', 'volume_number')]
    with ThreadPoolExecutor(4) as pool: files = list(pool.map(one, range(1, FILES + 1)))
    base, runs = 0, []
    for n, (ids, titles, volumes) in enumerate(files, 1):
        start = 0
        for i in range(1, len(ids) + 1):
            if i == len(ids) or ids[i] != ids[start]:
                runs.append([ids[start], base + start, i - start, n, titles[start], len(set(volumes[start:i]) - NONE)])
                start = i
        base += len(ids)
    return runs


def footers():
    import pyarrow.parquet as pq

    def one(n):
        meta = pq.ParquetFile(Remote(url(n)), pre_buffer=False).metadata
        groups = []
        for g in range(meta.num_row_groups):
            group = meta.row_group(g)
            chunks = {group.column(i).path_in_schema: group.column(i) for i in range(group.num_columns)}
            places = {}
            for name in LARGE + SMALL:
                chunk = chunks[name]
                assert chunk.compression == 'SNAPPY' and chunk.has_dictionary_page, name
                places[name] = [chunk.dictionary_page_offset, chunk.total_compressed_size]
            groups.append([group.num_rows, places])
        return [n, groups]
    with ThreadPoolExecutor(4) as pool: return list(pool.map(one, range(1, FILES + 1)))


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_): return None


class Thrift:
    """Just enough of the compact protocol for a page header, skipping long statistics without reading them."""
    def __init__(self, read, at): self.read, self.at, self.buffer, self.base = read, at, b'', at

    def byte(self):
        if not self.base <= self.at < self.base + len(self.buffer): self.buffer, self.base = self.read(self.at, 64), self.at
        self.at += 1
        return self.buffer[self.at - 1 - self.base]

    def varint(self):
        value = shift = 0
        while True:
            byte = self.byte()
            value |= (byte & 127) << shift
            shift += 7
            if byte < 128: return value

    def zigzag(self):
        value = self.varint()
        return (value >> 1) ^ -(value & 1)

    def struct(self):
        fields, field = {}, 0
        while True:
            head = self.byte()
            if head == 0: return fields
            field = field + (head >> 4) if head >> 4 else self.zigzag()
            kind = head & 15
            if kind in (1, 2): fields[field] = kind == 1
            elif kind == 3: fields[field] = self.byte()
            elif kind in (4, 5, 6): fields[field] = self.zigzag()
            elif kind == 8:
                length = self.varint()
                self.at += length
            elif kind == 12: fields[field] = self.struct()
            else: raise ValueError(f'kind {kind}')


def pages_of(read, offset, size, rows):
    at, end, dictionary, pages = offset, offset + size, 0, []
    while at < end:
        reader = Thrift(read, at)
        header = reader.struct()
        length = reader.at - at + header[3]
        if header[1] == 2: dictionary = length
        else:
            assert header[1] == 0 and header[5][2] in (0, 8) and header[5][3] == 3, header
            pages.append([length, header[5][1], int(header[5][2] == 8)])
        at += length
    assert at == end and sum(page[1] for page in pages) == rows, offset
    return [dictionary, pages]


def walk(task):
    """[dictionary bytes, [[bytes, rows, 1 when the page points into the dictionary], ...]] of one column of one row group."""
    n, offset, size, rows = task
    link, connection = None, None

    def read(at, length):
        nonlocal link, connection
        for attempt in range(7):
            try:
                if link is None:
                    try: urllib.request.build_opener(NoRedirect).open(url(n), timeout=60)
                    except urllib.error.HTTPError as answer:
                        if answer.code not in (301, 302, 307): raise
                        link = urllib.parse.urlsplit(answer.headers['Location'])
                    connection = http.client.HTTPSConnection(link.netloc, timeout=60)
                connection.request('GET', f'{link.path}?{link.query}', headers={'Range': f'bytes={at}-{at + length - 1}'})
                answer = connection.getresponse()
                data = answer.read()
                if answer.status == 206: return data
                raise OSError(answer.status)
            except (OSError, http.client.HTTPException):
                link = None
                time.sleep(2 ** attempt)
        raise OSError('unreachable')
    return pages_of(read, offset, size, rows)


def cached(folder, name, make):
    path = folder and os.path.join(folder, name)
    if path and os.path.exists(path):
        with open(path, encoding='utf8') as file: return json.load(file)
    value = make()
    if path:
        with open(path, 'w', encoding='utf8') as file: json.dump(value, file, ensure_ascii=False)
    return value


def index(files):
    tasks = [(n, *places[name], rows) for n, parts in files for rows, places in parts for name in LARGE]
    with ThreadPoolExecutor(8) as pool: return list(pool.map(walk, tasks))


def main():
    master, cache = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None
    runs = [[r[0], r[1], r[2], r[3], r[4], r[8] if len(r) > 8 else r[5]] for r in cached(cache, 'runs.json', scan)]
    files = cached(cache, 'footers.json', footers)
    pages = iter(cached(cache, 'pages.json', lambda: index(files)))
    # [file, first row, rows, [text offset, dictionary bytes, pages], [note offset, ...], [page offset, bytes], [volume ...], [book ...]]
    groups, row = [], 0
    for n, parts in files:
        for rows, places in parts:
            groups.append([n, row, rows, *([places[name][0], *next(pages)] for name in LARGE), *(places[name] for name in SMALL)])
            row += rows
    assert max(collections.Counter(run[0] for run in runs).values()) == 1, 'a book is split: rows would be missed'
    at = 0
    for run in runs:
        assert run[1] == at, 'the rows must follow one another'
        at += run[2]
    assert row == at
    text = {int(run[0]): run for run in runs}
    with tempfile.TemporaryDirectory() as folder:  # A copy, so nothing is written beside the user's own database.
        db = sqlite3.connect(shutil.copy(master, folder))
        sections = db.execute('SELECT category_id, category_name FROM category ORDER BY category_order').fetchall()
        people = {i: (name, death) for i, name, death in db.execute('SELECT author_id, author_name, death_number FROM author')}
        rows = db.execute('SELECT book_id, book_name, book_category, main_author FROM book WHERE NOT COALESCE(hidden, 0) ORDER BY book_id').fetchall()
        db.close()
    place = {section: position for position, (section, _) in enumerate(sections)}
    authors, known, books = [], {}, []
    for book, name, section, person in rows:
        if person in people and person not in known:
            known[person] = len(authors)
            death = people[person][1]
            authors.append([people[person][0].strip(), death if death and 0 < death < 2000 else 0])
        run = text.get(book)
        printed = run[4].strip() if run else ''
        books.append([book, name.strip(), '' if printed == name.strip() else printed, place.get(section, -1), known.get(person, -1), run[1] if run else -1, run[2] if run else 0, max(run[5], 1) if run else 0])
    missing = set(text) - {book[0] for book in books}
    assert not missing, f'{len(missing)} books of the dataset are not in this Shamela library'
    body = json.dumps({'dataset': DATASET, 'revision': REVISION, 'sections': [name for _, name in sections], 'authors': authors, 'groups': groups, 'books': books}, ensure_ascii=False, separators=(',', ':')).encode('utf8')
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'wb') as file: file.write(gzip.compress(body, 9, mtime=0))
    print(len(books), 'books,', sum(book[5] >= 0 for book in books), 'with text;', len(authors), 'authors;', len(groups), 'groups;', sum(len(group[3][2]) + len(group[4][2]) for group in groups), 'pages;', len(body), '->', os.path.getsize(OUT), 'bytes')


if __name__ == '__main__': main()
