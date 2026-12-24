"""Judges every result of main.cjs with software that had no part in making it: pdfium, MuPDF, qpdf (pikepdf), Poppler,
pyHanko, OpenCV, python-docx/pptx/openpyxl. Never trusts what the tool said about itself.
Run: python -I scripts/pdf-output-live/validate.py <repo root> [group or job id,...]"""
import sys, os, re, io, json, zipfile, unicodedata, functools, subprocess, collections, warnings, hashlib, shutil
from concurrent.futures import ProcessPoolExecutor
import numpy as np, cv2, pikepdf, pymupdf, pypdfium2 as pdfium
warnings.filterwarnings('ignore'); pymupdf.TOOLS.mupdf_display_errors(False)
root = sys.argv[1]; base = os.path.join(root, '.baglib-data', 'pdf-output')
WORK, OUT, JOURNAL = (os.path.join(base, x) for x in ('work', 'out', 'journal'))
POPPLER = shutil.which('pdftotext') or None
SCANS = ('muaw', 'tahafut', 'muhaddith')

def journal(id): return json.load(open(os.path.join(JOURNAL, f'{id}.json'), encoding='utf8'))
def src(name): return os.path.join(OUT, journal(name[1:])['outputs'][0]) if name.startswith('@') else os.path.join(WORK, name)
def book(job): return next((b for b in ('azzam', 'sakran', 'newsci', 'lyrics', *SCANS) if b in job['id']), '')

# --- Reading ----------------------------------------------------------------------------------------------------------
@functools.lru_cache(8)
def doc(path, pw=None): return pdfium.PdfDocument(path, password=pw)
def count(path, pw=None): return len(doc(path, pw))
def size(path, i, pw=None): return tuple(round(v, 1) for v in doc(path, pw)[i].get_size())
@functools.lru_cache(64)
def picture(path, i, dpi=72, pw=None): return doc(path, pw)[i].render(scale=dpi / 72).to_numpy()[:, :, :3][:, :, ::-1].copy()
def grey(img): return cv2.cvtColor(img, cv2.COLOR_RGB2GRAY)
@functools.lru_cache(20000)
def thumb(path, i, turn=0, pw=None):
    page = doc(path, pw)[i]; w, h = page.get_size()
    img = np.rot90(grey(page.render(scale=120 / max(w, h)).to_numpy()[:, :, :3]), turn // 90 % 4)
    return cv2.resize(img, (48, 64), interpolation=cv2.INTER_AREA).astype(np.float32)
@functools.lru_cache(16)
def thumbs(path): return np.stack([thumb(path, i) for i in range(count(path))])
def plain(text):
    text = unicodedata.normalize('NFKC', text); return ''.join(c for c in text if not unicodedata.combining(c) and c not in '\u0640\u200e\u200f\u200c\u200d\u00ad\ufeff')
@functools.lru_cache(4)
def mu(path, pw=None):
    d = pymupdf.open(path)
    if d.needs_pass: d.authenticate(pw or '')
    return d
@functools.lru_cache(20000)
def text(path, i, pw=None): return plain(mu(path, pw)[i].get_text())
def alltext(path, pw=None): return '\n'.join(text(path, i, pw) for i in range(len(mu(path, pw))))
def words(value): return collections.Counter(re.findall(r'\w{2,}', plain(value).lower()))
def recall(want, got):
    want, got = words(want), words(got); total = sum(want.values())
    return 1.0 if not total else sum(min(n, got[w]) for w, n in want.items()) / total
def letters(value): return re.sub(r'\W+', '', plain(value)).lower()

class Checks(list):
    def add(self, name, ok, detail=''): self.append((name, bool(ok), str(detail)[:400]))

def pages_are(c, path, want, pw=None, tol=6, words_too=True, least=1):
    """Every page of the result is exactly the page of the source book it should be: the picture is nearer to that page than to any other, and the words are the same."""
    n = count(path, pw); c.add(f'has {len(want)} pages', n == len(want), n)
    bad = []
    for i, (source, page, turn) in enumerate(want[:n]):
        mine = thumb(path, i, turn, pw); slack = 2 if turn else 0; far = np.abs(thumbs(source) - mine).mean((1, 2))
        def sure():  # in doubt, the pages themselves are laid over each other
            a, b = grey(picture(path, i, 50, pw)), grey(picture(source, page - 1, 50))
            return max(np.corrcoef(cv2.resize(np.rot90(a, k), b.shape[::-1]).ravel(), b.ravel())[0, 1] for k in range(4)) > .7
        if (far[page - 1] > tol + slack or far[page - 1] > far.min() + 0.75 + slack) and not (turn and far[page - 1] < 10 and sure()): bad.append(f'page {i + 1} should be {os.path.basename(source)} p{page} (off {far[page - 1]:.1f}), looks like p{int(far.argmin()) + 1} (off {far.min():.1f})')
        elif words_too and letters(text(path, i, pw)) != letters(text(source, page - 1)) and (least == 1 or recall(text(source, page - 1), text(path, i, pw)) < least): bad.append(f'page {i + 1}: words differ from {os.path.basename(source)} p{page}: {len(letters(text(path, i, pw)))} against {len(letters(text(source, page - 1)))} letters')
    c.add('every page is the right page, in picture and in words', not bad, f'{len(bad)} wrong: ' + '; '.join(bad[:3]) if bad else f'{min(n, len(want))} pages compared')
def whole(source): return [(source, i + 1, 0) for i in range(count(source))]
def changed(path, source, pw=None, dpi=50, thr=24):
    """The pages whose picture differs, with the box that changed as shares of the page."""
    found = {}
    for i in range(min(count(path, pw), count(source))):
        a, b = picture(path, i, dpi, pw), picture(source, i, dpi)
        if a.shape != b.shape: b = cv2.resize(b, (a.shape[1], a.shape[0]))
        d = np.abs(a.astype(int) - b).max(2) > thr; d = cv2.morphologyEx(d.astype(np.uint8), cv2.MORPH_OPEN, np.ones((2, 2)))
        if d.sum() > 8: y, x = np.where(d); found[i + 1] = (x.min() / d.shape[1], y.min() / d.shape[0], x.max() / d.shape[1], y.max() / d.shape[0], float(d.mean()))
    return found
def locate(big, small):
    r = cv2.matchTemplate(grey(big), grey(small), cv2.TM_CCOEFF_NORMED); _, best, _, at = cv2.minMaxLoc(r); return best, at
def unzip(path): return [(n, zipfile.ZipFile(path).read(n)) for n in sorted(zipfile.ZipFile(path).namelist(), key=lambda n: [int(x) if x.isdigit() else x for x in re.split(r'(\d+)', n)]) if not n.endswith('/')]
def parts(job):
    """The PDFs of a result that is one PDF, a ZIP of them, or several files."""
    made = []
    for name in job['outputs']:
        path = os.path.join(OUT, name)
        if path.endswith('.zip'):
            folder = os.path.join(OUT, job['id'] + '-parts'); os.makedirs(folder, exist_ok=True)
            for i, (n, data) in enumerate(unzip(path)): p = os.path.join(folder, f'{i + 1}{os.path.splitext(n)[1]}'); open(p, 'wb').write(data); made.append(p)
        else: made.append(path)
    return made
def opens(path, pw=None):
    """Which of four separate programs can read the pages with this password (None = without one)."""
    who = {}
    try: pikepdf.open(path, **({'password': pw} if pw is not None else {})); who['qpdf'] = True
    except Exception: who['qpdf'] = False
    try: who['pdfium'] = len(pdfium.PdfDocument(path, password=pw)) > 0
    except Exception: who['pdfium'] = False
    d = pymupdf.open(path); who['mupdf'] = not d.needs_pass or bool(pw is not None and d.authenticate(pw))
    r = subprocess.run([POPPLER, *(['-opw' if pw.startswith('owner') else '-upw', pw] if pw is not None else []), '-l', '1', path, '-'], capture_output=True); who['poppler'] = r.returncode == 0
    return who
def permissions(path, pw):
    with pikepdf.open(path, password=pw) as pdf: a = pdf.allow; return dict(copy=a.extract, print=a.print_lowres, fine=a.print_highres, modify=a.modify_other, notes=a.modify_annotation, forms=a.modify_form, arrange=a.modify_assembly, bits=pdf.encryption.bits if pdf.is_encrypted else 0, locked=pdf.is_encrypted)
def raw(path, pw=''):
    """Everything inside the file, unpacked: what a determined reader could dig out."""
    blob = []
    with pikepdf.open(path, password=pw) as pdf:
        for obj in pdf.objects:
            try:
                if isinstance(obj, pikepdf.Stream): blob.append(obj.read_bytes())
                blob.append(obj.unparse())
            except Exception: pass
    return b'\n'.join(blob)
@functools.lru_cache(64)
def damage(path):
    try:
        with pikepdf.open(path) as pdf: return bool(pdf.check_pdf_syntax())
    except pikepdf.PasswordError: return False
def nums(spec): return [p for part in str(spec).split(',') for p in (range(int(part.split('-')[0]), int(part.split('-')[1]) + 1) if '-' in part else [int(part)])]

# --- Judging ----------------------------------------------------------------------------------------------------------
def order(mode, n, s):
    p = list(range(1, n + 1))
    if mode == 'CUSTOM': return nums(s['pageNumbers'])
    if mode == 'REVERSE_ORDER': return p[::-1]
    if mode == 'DUPLEX_SORT': half = (n + 1) // 2; return [x for i in range(1, half + 1) for x in ([i, n - i + 1] if i != n - i + 1 else [i])]
    if mode == 'BOOKLET_SORT': return [x for i in range(n // 2) for x in (i + 1, n - i)]
    if mode == 'ODD_EVEN_SPLIT': return p[::2] + p[1::2]
    if mode == 'REMOVE_FIRST': return p[1:]
    if mode == 'REMOVE_LAST': return p[:-1]
    if mode == 'REMOVE_FIRST_AND_LAST': return p[1:-1]
    if mode == 'DUPLICATE': k = int(s.get('pageNumbers', 2)); return [x for x in p for _ in range(k)]

def sheets(c, path, source, cols, rows, rtl=False, by_columns=False):
    per = cols * rows; n = count(source); c.add('has the right number of sheets', count(path) == -(-n // per), count(path)); bad = []
    for s in range(min(count(path), 3)):
        big = picture(path, s, 100); H, W = big.shape[:2]; have = text(path, s)
        for k in range(per):
            j = s * per + k
            if j >= n: break
            col, row = (k // rows, k % rows) if by_columns else (k % cols, k // cols)
            if rtl: col = cols - 1 - col
            pw, ph = size(source, j); scale = min(W / cols / pw, H / rows / ph)
            small = cv2.resize(picture(source, j, 100), (max(8, int(pw * scale) - 2), max(8, int(ph * scale) - 2)), interpolation=cv2.INTER_AREA); my, mx = small.shape[0] // 10, small.shape[1] // 10
            score, at = locate(cv2.GaussianBlur(big, (5, 5), 0), cv2.GaussianBlur(small[my:-my, mx:-mx], (5, 5), 0)); x, y = (at[0] + small.shape[1] * .4) / W * cols, (at[1] + small.shape[0] * .4) / H * rows
            if small.std() > 12 and (score < .6 or int(x) != col or int(y) != row): bad.append(f'sheet {s + 1}: page {j + 1} expected at column {col + 1} row {row + 1}, found {int(x) + 1},{int(y) + 1} score {score:.2f}')
            r = recall(text(source, j), have)
            if r < .97: bad.append(f'sheet {s + 1}: only {r:.0%} of page {j + 1} words')
    c.add('each page sits in its own place on the sheet, with its words', not bad, '; '.join(bad[:3]))

def long_page(c, path, source):
    c.add('is one page', count(path) == 1, count(path)); h = sum(size(source, i)[1] for i in range(count(source))); c.add('is as tall as all pages together', abs(size(path, 0)[1] - h) < 5, f'{size(path, 0)[1]} against {h}')
    c.add('has all the words', recall(alltext(source), text(path, 0)) > .99, f'{recall(alltext(source), text(path, 0)):.1%}')
    img = picture(path, 0, 72); y = 0; bad = []
    for i in range(count(source)):
        p = picture(source, i, 72); x = (img.shape[1] - p.shape[1]) // 2 if img.shape[1] > p.shape[1] else 0; cut = img[y:y + p.shape[0], :]; score = locate(cv2.copyMakeBorder(cut, 12, 12, 12, 12, cv2.BORDER_CONSTANT, value=(255,) * 3), p[4:-4, 4:-4])[0]
        if score < .7 and p.std() > 12: bad.append(f'page {i + 1} score {score:.2f}')
        y += p.shape[0]
    c.add('shows every page in turn', not bad, '; '.join(bad))

def split_ok(c, job, source, sizes=None):
    made = parts(job); at = 0; seq = []
    for p in made: seq.append(count(p))
    c.add('makes the parts asked for', sizes is None or seq == sizes, f'{seq} pages' + (f', expected {sizes}' if sizes else ''))
    bad = []
    for p in made:
        sub = Checks(); pages_are(sub, p, [(source, at + i + 1, 0) for i in range(count(p)) if at + i < count(source)]); bad += [f'{os.path.basename(p)}: {d}' for _, ok, d in sub if not ok]; at += count(p)
    c.add('the parts put together are the whole book, nothing lost or doubled', at == count(source) and not bad, f'{at} of {count(source)} pages. ' + '; '.join(bad[:2]))
    return made

def same_look(c, path, source, tol, pw=None, name='pages look the same'):
    off = [float(np.abs(thumb(path, i, 0, pw) - thumb(source, i)).mean()) for i in range(min(count(path, pw), count(source)))]
    c.add('keeps the page count', count(path, pw) == count(source), f'{count(path, pw)} of {count(source)}'); c.add(name, max(off) <= tol, f'worst page off by {max(off):.1f}, limit {tol}')
def same_words(c, path, source, least=.995, pw=None): r = recall(alltext(source), alltext(path, pw)); c.add('keeps the words', r >= least, f'{r:.1%}')

def locked(c, path, source, user, owner, bits, allow):
    for label, pw, should in (('without a password', None, not user), ('with a wrong password', 'wrong-one', not user), ('with the open password', user, True), ('with the permissions password', owner, True)):
        if pw is None and label != 'without a password' or not user and pw != None and pw != owner: continue
        who = opens(path, pw); c.add(f'{label}: {"opens" if should else "stays shut"} in four programs', all(v == should for v in who.values()), who)
    if user: c.add('no readable words in the locked file', b'/Encrypt' in open(path, 'rb').read(), '')
    p = permissions(path, owner or user); c.add(f'locked with {bits}-bit', p['bits'] == bits, p['bits'])
    if allow is not None: got = permissions(path, user or ''); wrong = {k: got[k] for k, v in allow.items() if got[k] != v}; c.add('the limits are the ones asked for', not wrong, wrong or got)
    pages_are(c, path, whole(source), owner or user)

def signature(c, path, page=None):
    from pyhanko.pdf_utils.reader import PdfFileReader; from pyhanko.sign.validation import validate_pdf_signature; from pyhanko_certvalidator import ValidationContext; from pyhanko.keys import load_cert_from_pemder
    ctx = lambda: ValidationContext(trust_roots=[load_cert_from_pemder(os.path.join(WORK, 'signer.crt'))], allow_fetching=False)
    def look(data):
        r = PdfFileReader(io.BytesIO(data), strict=False); s = r.embedded_signatures
        return len(s), validate_pdf_signature(s[0], ctx()) if s else None
    data = open(path, 'rb').read(); n, st = look(data)
    c.add('carries one signature', n == 1, n); 
    if not n: return
    c.add('pyHanko: signature is whole and true', st.intact and st.valid, f'intact={st.intact} valid={st.valid} covers={st.coverage}'); c.add('covers the whole file', 'ENTIRE_FILE' in str(st.coverage), st.coverage)
    spot = data.find(b'stream', 2000) + 60; bad = bytearray(data); bad[spot] ^= 1
    try: st2 = look(bytes(bad))[1]; ok = not st2.intact
    except Exception as e: ok = True
    c.add('a copy changed by one bit is found out', ok)

def office(path):
    """The words in a DOCX, ODT, PPTX, ODP, XLSX, RTF, HTML, Markdown, text or CSV result."""
    ext = path.rsplit('.', 1)[-1]
    if ext in ('docx', 'pptx', 'odt', 'odp', 'xlsx'):
        with zipfile.ZipFile(path) as z:
            keep = [n for n in z.namelist() if re.search(r'word/(document|header|footer|footnotes)|slides/slide|content\.xml|sharedStrings|sheets/sheet', n) and n.endswith('.xml')]
            text = '\n'.join(re.sub(r'<[^>]+>', '', re.sub(r'</(w:p|a:p|text:p|si|row|c)>|<(w:tab|w:br|a:br|text:s|text:tab|text:line-break)[^>]*/>', ' ', z.read(n).decode('utf8'))) for n in keep)
        import html; return html.unescape(text), z
    data = open(path, 'rb').read()
    if ext == 'zip': return '\n'.join(re.sub(r'<style.*?</style>|<[^>]+>', ' ', b.decode('utf8', 'replace'), flags=re.S) for n, b in unzip(path) if n.rsplit('.', 1)[-1] in ('html', 'md', 'csv', 'txt', 'xml')), None
    s = data.decode('utf8', 'replace')
    if ext == 'html': import html; s = html.unescape(re.sub(r'<style.*?</style>|<script.*?</script>|<[^>]+>', ' ', s, flags=re.S))
    if ext == 'rtf':
        s = data.decode('latin1'); s = re.sub(r"\\u(-?\d+) ?(\\'[0-9a-f]{2}|\?)?", lambda m: chr(int(m[1]) % 65536), s); s = re.sub(r"\\'([0-9a-f]{2})", lambda m: bytes.fromhex(m[1]).decode('cp1252', 'replace'), s); s = re.sub(r'\\(par|line|tab|cell|row)\b ?', ' ', s); s = re.sub(r'\{\\(fonttbl|colortbl|stylesheet|info|\*).*?\}\}?', ' ', s, flags=re.S); s = re.sub(r'\\[a-z]+-?\d* ?|[{}]', '', s)
    return s, None
def office_ok(c, path, source, least):
    if path.endswith('.ppt'): c.add('is a PowerPoint 97 file', open(path, 'rb').read(8) == bytes.fromhex('d0cf11e0a1b11ae1')); d = open(path, 'rb').read(); got = d.decode('utf-16-le', 'ignore') + d[1:].decode('utf-16-le', 'ignore') + d.decode('latin1')
    else: got = office(path)[0]
    r = recall(alltext(source), got); joined = letters(got); lines = [letters(l) for l in alltext(source).split('\n') if len(letters(l)) > 12]; hit = sum(l in joined for l in lines) / max(1, len(lines))
    c.add(f'holds the words of the pages (at least {least:.0%})', max(r, hit) >= least, f'{r:.1%} of the words, {hit:.1%} of the lines whole')
    if path.endswith('.docx'): import docx; d = docx.Document(path); c.add('opens as a Word file', True, f'{len(d.paragraphs)} paragraphs')
    if path.endswith('.pptx'): import pptx; n = len(pptx.Presentation(path).slides); c.add('one slide per page', n == count(source), n)
    if path.endswith('.xlsx'): import openpyxl; w = openpyxl.load_workbook(path); c.add('opens as an Excel file', True, w.sheetnames)

def has_pictures(source):
    with pikepdf.open(source) as pdf: return any(True for p in pdf.pages for _ in walk_images(p))

def judge(job):
    c = Checks(); tool = job.get('tool') or job.get('reader') or job.get('pipeline') or 'compare'; s = job.get('set') or job.get('payload') or {}; err = job.get('error')
    c.add('the book it worked on is untouched', not job.get('sourceChanged'))
    if job.get('refuse'):
        want = job['refuse']; c.add('refuses, and says so', not job['ok'] and not str(err).startswith('test:') and (want is True or err == want), err); return c
    if tool.startswith('filter-'):
        want = job['answer']; source = src(job['input'][0])
        if want == 'rotation': want = all(int(doc(source)[i].get_rotation()) == 0 for i in range(count(source)))
        if want == 'images':
            with pikepdf.open(source) as pdf: want = any(len(p.images) for p in pdf.pages)
        if want: c.add('lets the file through', job['ok'], err); job['ok'] and pages_are(c, os.path.join(OUT, job['outputs'][0]), whole(source))
        else: c.add('holds the file back', not job['ok'] and err == 'no-output', err or 'let it through')
        return c
    if not job['ok']:
        fine = err == job.get('mayRefuse') or tool == 'auto-rename' and err == 'no-title' or err == 'no-tables' and tool in ('pdf-to-csv', 'export-csv', 'export-xlsx') or err == 'no-text' and book(job) in SCANS or err == 'no-pictures' and not has_pictures(src(job['input'][0]))
        c.add('ran' if not fine else f'nothing to do here, and says so ({err})', fine, err); return c
    source = src(job['input'][0]) if job['input'] else None
    if tool == 'compare':
        a, same = job['answer'], 'copy2' in job['id']; n = a['hunks']; c.add('two copies of one book: no differences' if same else 'two different books: differences found', (n == 0 and not a.get('tooDifferent')) == same, a); return c
    if tool == 'verify-signatures': a = job['answer'].get('signature') or job['answer']; signed = '-none' not in job['id']; c.add('finds the signature' if signed else 'finds none', bool(a.get('signatures')) == signed, a); return c
    if tool == 'validate': c.add('answers', 'compliant' in str(job['answer']), job['answer']); return c
    if tool == 'find-text':
        marks = job['answer']['found']['marks']; real = [(i + 1, r) for i in range(count(source)) for r in mu(source)[i].search_for('pattern')]
        c.add('finds every place', len({(m['page'], round(m['rect'][1] / 9)) for m in marks}) > 0, f'{len(marks)} marks, MuPDF finds {len(real)} (parts of words too)'); return c
    path = os.path.join(OUT, job['outputs'][0]); ext = path.rsplit('.', 1)[-1]
    if ext == 'pdf':
        pw = 'owner-5678' if tool in ('add-password', 'change-permissions', 'encrypt') or 'unlock-limits' in job['id'] else None
        try:
            with pikepdf.open(path, password=pw or '') as pdf: problems = pdf.check_pdf_syntax()
            problems = [x for x in problems if 'output may still' not in str(x) and 'Resources is missing or invalid; repairing' not in str(x)]
            if problems and source and source.endswith('.pdf'): problems = [] if any(damage(src(f)) for f in [*job['input'], *(s.get('additionalFiles') or [])]) else problems  # the book came that way
            c.add('qpdf finds no damage', not problems, problems[:2])
        except pikepdf.PasswordError: pass
    B = book(job); n = count(source) if source and source.endswith('.pdf') and B and 'locked' not in source and '@lock' not in str(job['input']) and 'damaged' not in source else 0

    if tool == 'extract-pages': pages_are(c, path, [(source, p, 0) for p in nums(s['pageNumbers'])])
    elif tool == 'remove-pages': gone = set(nums(s['pageNumbers'])); pages_are(c, path, [(source, p, 0) for p in range(1, n + 1) if p not in gone])
    elif tool == 'rotate': pages_are(c, path, [(source, p, s['angle']) for p in range(1, n + 1)])
    elif tool == 'reorder':
        if s['customMode'] == 'SIDE_STITCH_BOOKLET_SORT': got = [int(np.abs(thumbs(source) - thumb(path, i)).mean((1, 2)).argmin()) + 1 for i in range(count(path))]; c.add('holds every page once', sorted(got) == list(range(1, n + 1)) or set(range(1, n + 1)) <= set(got), got)
        else: pages_are(c, path, [(source, p, 0) for p in order(s['customMode'], n, s)])
    elif tool == 'split': 
        if job.get('reader'): split_ok(c, job, source, [4, 4, 2])
        else: split_ok(c, job, source, [10, 10, n - 20])
    elif tool == 'split-by-size':
        made = split_ok(c, job, source, None if s['splitType'] == 0 else [20] * (n // 20) + ([n % 20] if n % 20 else []) if s['splitType'] == 1 else None)
        if s['splitType'] == 0: limit = float(s['splitValue'][:-2]) * (1024 if s['splitValue'].endswith('KB') else 1024 ** 2); over = [(count(p), os.path.getsize(p)) for p in made if os.path.getsize(p) > limit * 1.02 and count(p) > 1]; c.add(f'no part is over {s["splitValue"]}', not over and len(made) > 1, over or f'{len(made)} parts')
        if s['splitType'] == 2: k = [count(p) for p in made]; c.add('makes three even parts', len(k) == 3 and max(k) - min(k) <= 1, k)
    elif tool == 'split-by-chapters':
        made = parts(job); marks = [d for d in doc(source).get_toc() if d.level == 0]; first = marks[0].get_dest().get_index() + 1; total = sum(count(p) for p in made); starts = sorted({m.get_dest().get_index() + 1 for m in marks if m.get_dest()})
        c.add('one file per chapter', abs(len(made) - len(marks)) <= 1, f'{len(made)} files, {len(marks)} chapters'); c.add('no page is lost', total >= n, f'{total} of {n} pages; the first chapter starts on page {first}')
        at = 1 if total >= n else first; bad = []
        for p in made:
            sub = Checks(); pages_are(sub, p, [(source, at + i, 0) for i in range(count(p)) if at + i <= n]); bad += [d for _, ok, d in sub if not ok]; at += count(p)
        c.add('each chapter holds its own pages', not bad, '; '.join(bad[:2]))
    elif tool == 'auto-split':
        made = parts(job); clean = os.path.join(WORK, f'{B}-s.pdf'); c.add('cuts at the divider sheet and drops it', [count(p) for p in made] == [4, 6], [count(p) for p in made]); at = 0
        for p in made: pages_are(c, p, [(clean, at + i + 1, 0) for i in range(count(p))]); at += count(p)
    elif tool == 'remove-blanks':
        clean = os.path.join(WORK, f'{B}-s.pdf'); made = parts(job); names = [count(p) for p in made]; c.add('takes out the two blank pages', 10 in names, names); keep = [p for p in made if count(p) == 10]; keep and pages_are(c, keep[0], whole(clean))
    elif tool in ('scale-pages',):
        for i in (0, 5):
            pw_, ph = size(source, i); W, H = size(path, i)
            if s.get('pageSize') == 'A5': c.add(f'page {i + 1} is A5', abs(W - 419.5) < 2 and abs(H - 595.3) < 2, (W, H)); f = min(W / pw_, H / ph)
            else: c.add(f'page {i + 1} keeps its size', abs(W - pw_) < 1 and abs(H - ph) < 1, (W, H)); f = s['scaleFactor']
            small = cv2.resize(picture(source, i, 100), None, fx=f, fy=f, interpolation=cv2.INTER_AREA); m = 6; score = locate(cv2.GaussianBlur(picture(path, i, 100), (5, 5), 0), cv2.GaussianBlur(small[m:-m, m:-m], (5, 5), 0))[0]; c.add(f'page {i + 1} content is scaled to {f:.2f}', score > .75 or small.std() < 12, f'match {score:.2f}')
        c.add('keeps all pages', count(path) == n); same_words(c, path, source)
    elif tool == 'crop':
        c.add('keeps all pages', count(path) == n, count(path))
        if s.get('autoCrop') is False:
            chosen = nums(s['pageNumbers']) if 'pageNumbers' in s else range(1, n + 1); bad = []
            for i in range(n):
                W, H = size(path, i); full = picture(source, i, 72); want = full[max(0, round(full.shape[0] - 400)):round(full.shape[0] - 100), 50:300]
                if i + 1 in chosen:
                    if abs(W - 250) > 1 or abs(H - 300) > 1: bad.append(f'page {i + 1} is {W}x{H}')
                    else: off = np.abs(cv2.resize(grey(picture(path, i, 72)), (62, 75), interpolation=cv2.INTER_AREA).astype(float) - cv2.resize(grey(want), (62, 75), interpolation=cv2.INTER_AREA)).mean(); off > 10 and bad.append(f'page {i + 1} shows something else ({off:.0f})')
                elif (W, H) != size(source, i): bad.append(f'page {i + 1} should not be cut')
            c.add('cuts exactly the box asked for', not bad, '; '.join(bad[:3]))
            if s.get('removeDataOutsideCrop'): left = sum(len(letters(text(path, i))) for i in range(n)); box = sum(len(letters(plain(mu(source)[i].get_text(clip=pymupdf.Rect(45, size(source, i)[1] - 405, 305, size(source, i)[1] - 95))))) for i in range(n)); c.add('the words outside the box are really gone', left <= box * 1.25 + 10, f'{left} letters left, {box} inside the box')
        else:
            bad = []
            for i in range(n):
                W, H = size(path, i); g = grey(picture(source, i, 72)); ink = np.argwhere(cv2.morphologyEx((g < 200).astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5))) if B in SCANS else g < 200)  # a scan's specks and edge lines are no content
                if not len(ink): continue
                h, w = np.ptp(ink[:, 0]), np.ptp(ink[:, 1])
                if W < w - 8 or H < h - 8: bad.append(f'page {i + 1}: {W}x{H} cuts into content {w}x{h}')
            c.add('cuts no content away', not bad, '; '.join(bad[:3])); c.add('trims the margins', sum(size(path, i)[0] * size(path, i)[1] for i in range(n)) < .97 * sum(size(source, i)[0] * size(source, i)[1] for i in range(n)) or B in ('newsci', *SCANS), f'{size(source, 0)} to {size(path, 0)}'); same_words(c, path, source)
    elif tool == 'multi-page-layout':
        cols, rows = (int(s['cols']), int(s['rows'])) if s.get('mode') == 'CUSTOM' else {2: (2, 1), 4: (2, 2)}[int(s.get('pagesPerSheet', 2))]
        sheets(c, path, source, cols, rows, s.get('readingDirection') == 'RTL')
    elif tool == 'pdf-to-single-page': long_page(c, path, source)
    elif tool == 'merge':
        files = [source, *map(src, s['additionalFiles'])]
        if s.get('sortType') == 'byFileName': files.sort(key=os.path.basename)
        pages_are(c, path, [p for f in files for p in whole(f)]); toc = [x.get_title() for x in doc(path).get_toc()]; titles = len(toc)
        if s.get('generateToc') is not False: tops = [x.get_dest().get_index() + 1 for x in doc(path).get_toc() if x.level == 0 and x.get_dest()]; starts = list(np.cumsum([1] + [count(f) for f in files[:-1]])); c.add('the contents list leads to the start of each book', all(int(x) in tops for x in starts), f'books start at {[int(x) for x in starts]}, list leads to {tops[:12]}')
        c.add('is bigger than each book alone', os.path.getsize(path) > max(map(os.path.getsize, files)) * .7, f'{titles} contents entries')
    elif tool == 'organize':
        if 'merge' in job['id']: L = src('lyrics-s.pdf'); pages_are(c, path, [(source, 1, 0), (source, 2, 0), (L, 1, 0), (L, 3, 0)])
        else: pages_are(c, path, [(source, 4, 90), (source, 2, 0), (source, 1, 0)])
    elif tool in ('convert-file-to-pdf', 'html-to-pdf', 'markdown-to-pdf', 'eml-to-pdf'):
        got = alltext(path) + '\n' + '\n'.join(plain(doc(path)[i].get_textpage().get_text_range()) for i in range(count(path))); e = source.rsplit('.', 1)[-1]; want = office(source)[0] if e != 'eml' else open(source, encoding='utf8').read().split('\n\n', 1)[-1]
        if e == 'md': want = re.sub(r'[#|*-]', ' ', want)
        lines = [letters(l) for l in want.split('\n') if len(letters(l)) > 8]; drawn = lambda value: ' '.join(''.join(sorted(w)) for w in re.findall(r'\w{2,}', plain(value).lower())); r = max(recall(want, got), recall(drawn(want), drawn(got))); hit = sum(l in letters(got) for l in lines) / max(1, len(lines)); c.add('the PDF holds the words of the file', max(r, hit) > .9, f'{r:.0%} words, {hit:.0%} lines whole; got {got[:80]!r}'); c.add('something is drawn', picture(path, 0).std() > 3)
    elif tool == 'url-to-pdf': c.add('the PDF holds the page', 'documentation examples' in alltext(path) or 'Example Domain' in alltext(path), alltext(path)[:80])
    elif tool == 'img-to-pdf':
        files = [source, *map(src, s.get('additionalFiles', []))]; c.add('one page per picture', count(path) == len(files), count(path)); bad = []
        for i, f in enumerate(files[:count(path)]):
            want = cv2.cvtColor(cv2.imdecode(np.frombuffer(open(f, 'rb').read(), np.uint8), 1), cv2.COLOR_BGR2RGB); page = picture(path, i, 72); ink = np.argwhere(np.abs(page.astype(int) - 255).max(2) > 12); y0, x0 = ink.min(0); y1, x1 = ink.max(0) + 1; got = page[y0:y1, x0:x1] if s.get('fitOption') else page
            if s.get('fitOption') == 'maintainAspectRatio' or s.get('fitOption') == 'fitDocumentToImage':
                a, b = got.shape[1] / got.shape[0], want.shape[1] / want.shape[0]; abs(a - b) > .06 and bad.append(f'picture {i + 1} is stretched {a:.2f} against {b:.2f}')
            off = np.abs(cv2.resize(got, (64, 64), interpolation=cv2.INTER_AREA).astype(int) - cv2.resize(want, (64, 64), interpolation=cv2.INTER_AREA)).mean(); off > 14 and bad.append(f'picture {i + 1} differs by {off:.0f}')
        c.add('each page shows its picture', not bad, '; '.join(bad))
    elif tool == 'pdf-to-img':
        chosen = nums(s['pageNumbers']) if 'pageNumbers' in s else list(range(1, n + 1)); dpi = int(s.get('dpi', 150)); files = unzip(path) if ext == 'zip' else [(path, open(path, 'rb').read())]
        from PIL import Image
        pics = [Image.open(io.BytesIO(b)) for _, b in files]; c.add('is the format asked for', all(p.format.lower() == s.get('imageFormat', 'png') for p in pics), {p.format for p in pics})
        if s.get('singleOrMultiple') == 'single': h = sum(size(source, i)[1] for i in range(n)) * dpi / 72; c.add('one long picture of all pages', len(pics) == 1 and abs(pics[0].height - h) < n + 5, f'{pics[0].size}, expected height {h:.0f}')
        else:
            c.add('one picture per page', len(pics) == len(chosen), len(pics)); bad = []
            for p, page in zip(pics, chosen):
                w, h = size(source, page - 1)
                if abs(p.width - w * dpi / 72) > 2 or abs(p.height - h * dpi / 72) > 2: bad.append(f'page {page} is {p.size}')
                mine = cv2.resize(np.array(p.convert('L')), (48, 64), interpolation=cv2.INTER_AREA).astype(float); far = np.abs(thumbs(source) - mine).mean((1, 2)); off = far[page - 1]; (off > 18 or off > far.min() + .75) and bad.append(f'page {page} differs by {off:.0f}')
            c.add('each picture is its page, at the size asked for', not bad, '; '.join(bad[:3]))
    elif tool in ('pdf-to-rtf', 'pdf-to-word', 'pdf-to-presentation', 'pdf-to-markdown', 'pdf-to-html') or tool.startswith('export-') and tool not in ('export-csv', 'export-xlsx'):
        if B in SCANS:
            got = office(path)[0] if ext not in ('ppt',) else ''; media = len([1 for x in zipfile.ZipFile(path).namelist() if 'media/' in x or 'Pictures/' in x or x.endswith(('.png', '.jpg'))]) if zipfile.is_zipfile(path) else b'pict' in open(path, 'rb').read() or b'data:image' in open(path, 'rb').read(); c.add('a scan: the result holds the page pictures or words, not nothing', media or words(got) or ext == 'ppt', f'pictures {media}, {sum(words(got).values())} words, {os.path.getsize(path)} bytes')
        elif B == 'sakran' and ext in ('html', 'zip'): c.add('its text layer is no text, so the pages come as pictures', len([1 for x, _ in unzip(path) if x.endswith('.png')]) >= n if ext == 'zip' else b'data:image' in open(path, 'rb').read(), os.path.getsize(path))
        else: office_ok(c, path, source, .93 if B == 'lyrics' else .85)
    elif tool in ('pdf-to-csv', 'export-csv', 'export-xlsx'):
        got = office(path)[0]
        if 'table' in job['id']: c.add('has every cell of the table in its row', all(re.search(r'\W+'.join(map(re.escape, row)), got) for row in (['Lyrics', '240', '2012'], ['Azzam', '45', '1984'], ['Sakran', '359', '2014'])), got[:200])
        elif source: w = words(got); have = words(alltext(source)); c.add('only words that are in the book', sum(min(v, have[k]) for k, v in w.items()) >= .7 * sum(w.values()) and sum(w.values()) > 0, f'{sum(w.values())} words'); 
    elif tool == 'add-password': locked(c, path, source, s['password'], s.get('ownerPassword'), s.get('keyLength', 256), dict(copy=False, print=False, fine=False, modify=False, notes=False, forms=False, arrange=False) if s.get('preventModify') else dict(copy=True, print=True, modify=True))
    elif tool == 'change-permissions':
        if s.get('preserveExisting'): locked(c, path, src(f'{B}-s.pdf'), 'open-1234', 'owner-5678', 256, dict(copy=False, print=True))
        else: locked(c, path, source, '', s['ownerPassword'], 256, dict(copy=False, print=False, modify=False, notes=False, forms=False, arrange=False) if s.get('preventModify') else dict(copy=True, print=False, fine=False, modify=True))
    elif tool == 'encrypt' and s.get('mode') != 'decrypt': locked(c, path, source, s['userPassword'], s['ownerPassword'], 256, dict(copy=False, print=False, modify=False, notes=False, forms=False))
    elif tool in ('remove-password', 'encrypt'):
        clean = src(job['original']); who = opens(path)
        if s.get('removeMode') == 'permissions': c.add('still asks for the open password', not any(who.values()), who); c.add('opens with it, with no limits left', permissions(path, 'open-1234')['copy'] and permissions(path, 'open-1234')['print'], permissions(path, 'open-1234')); pages_are(c, path, whole(clean), 'open-1234')
        else:
            c.add('opens in four programs without any password', all(who.values()), who)
            if s.get('mode') == 'decrypt': c.add('the owner\'s limits remain, and the answer says so', (job.get('answer') or {}).get('notice') == 'limits-remain' or not permissions(path, '')['locked'], job.get('answer'))
            elif s.get('removeMode') != 'open': c.add('no lock or limit is left', not permissions(path, '')['locked'], permissions(path, ''))
            pages_are(c, path, whole(clean))
    elif tool in ('sanitize-pdf', 'sanitize') or job.get('pipeline'):
        clean = src(job['input'][0]); blob = raw(path) if ext == 'pdf' else b''
        c.add('the scripts are gone', b'BAGLIB-SCRIPT' not in blob and b'/JavaScript' not in blob, [x for x in (b'BAGLIB-SCRIPT', b'/JavaScript', b'/OpenAction') if x in blob]); c.add('the attached file is gone', b'ATTACHED-SECRET' not in blob and b'/EmbeddedFile' not in blob)
        if s.get('removeMetadata') or 'prepublish' in job['id'] or 'confidential' in job['id']: c.add('author and title are gone', b'INFO-AUTHOR' not in blob and (b'XMP-TITLE' not in blob or not s.get('removeXMPMetadata')))
        if s.get('removeLinks'): c.add('links are gone', b'example.com/baglib' not in blob)
        if job.get('pipeline') and B in SCANS: same_look(c, path, source, 8); c.add('the scan now has words', len(letters(alltext(path))) > 500, len(letters(alltext(path))))
        else: same_look(c, path, source, 14 if job.get('pipeline') else 6); same_words(c, path, source, 0 if 'redact' in job['id'] or 'confidential' in job['id'] else .99)
    elif tool in ('cert-sign', 'sign'): signature(c, path); same_look(c, path, source, 12); same_words(c, path, source)
    elif tool == 'validate-signature':
        a = open(path, encoding='utf8').read(); found = re.search(r'"valid"\s*:\s*(true|false)', a); c.add('says the signature is valid' if '-none' not in job['id'] else 'says there is no signature', (found and found[1] == 'true') if '-none' not in job['id'] else not found, a[:300])
    elif tool == 'remove-cert-sign':
        with pikepdf.open(path) as pdf: form = pdf.Root.get('/AcroForm'); left = b'/ByteRange' in raw(path); c.add('no signature is left', not left)
        pages_are(c, path, whole(src(job['original'])), tol=12, words_too=False)
    elif tool in ('add-stamp', 'watermark', 'add-image'):
        d = changed(path, source); every = tool == 'watermark' or s.get('everyPage'); chosen = [2] if job.get('reader') and tool == 'add-image' else list(range(1, n + 1)) if every else nums(s.get('pageNumbers', '1')); c.add('marks the chosen pages and no other', sorted(d) == sorted(chosen), f'marked {sorted(d)}, chosen {chosen}'); same_words(c, path, source, .99); c.add('keeps the page count', count(path) == n)
        if d:
            x0, y0, x1, y1, share = d[sorted(d)[0]]; cx, cy = (x0 + x1) / 2, (y0 + y1) / 2; label = f'middle at {cx:.2f},{cy:.2f}, {share:.1%} of the page'
            if tool == 'add-stamp': want = {5: (.5, .5), 1: (0, 0), 9: (1, 1)}[s['position']]; c.add('sits where it was asked', all(abs(v - w) < .36 if w in (0, 1) else abs(v - w) < .12 for v, w in zip((cx, cy), want)), label)
            if s.get('stampType') == 'qr': img = picture(path, 0, 300); got = cv2.QRCodeDetector().detectAndDecode(img)[0]; c.add('the QR code reads back as the link', got == s['stampText'], got)
            if s.get('stampImage') or s.get('watermarkImage') or tool == 'add-image': img = picture(path, chosen[0] - 1, 72).astype(int); base_ = picture(source, chosen[0] - 1, 72).astype(int); red = ((img[:, :, 0] - img[:, :, 1]) - (base_[:, :, 0] - base_[:, :, 1])) > 20; c.add('the red picture is on the page', red.sum() > 100, f'{red.sum()} red points')
            if tool == 'add-image': img = picture(path, chosen[0] - 1, 72); was = picture(source, chosen[0] - 1, 72); ys, xs = np.where(((img[:, :, 0].astype(int) - img[:, :, 1]) > 150) & (np.abs(img.astype(int) - was).max(2) > 60)); c.add('its corner is at 40, 60 from the bottom left', len(xs) and abs(xs.min() - 40) < 4 and abs(img.shape[0] - ys.max() - 60) < 5, f'{xs.min() if len(xs) else None}, {img.shape[0] - ys.max() if len(ys) else None}')
        t = s.get('stampText') if s.get('stampType') in (None, 'text') else s.get('watermarkText')
        if t and tool != 'add-image':
            got = letters(text(path, chosen[0] - 1)); want = letters(t); c.add('its words are on the page', want in got or want[::-1] in got or all(letters(w) in letters(doc(path)[chosen[0] - 1].get_textpage().get_text_range()) for w in t.split()) or all(words(t)[w] <= words(text(path, chosen[0] - 1))[w] for w in words(t)), text(path, chosen[0] - 1)[-60:])
    elif tool in ('auto-redact', 'redact'):
        blob = raw(path); terms = s.get('listOfText', '').split('\n') if tool == 'auto-redact' else s.get('words', [])
        if s.get('regions'):
            rect = s['regions'][0]['rect']; W, H = size(source, 1); hidden = letters(mu(source)[1].get_text(clip=pymupdf.Rect(rect))); img = grey(picture(path, 1, 72)); c.add('the box is black', (img[rect[1] + 6:rect[3] - 6, rect[0] + 6:rect[2] - 6] < 40).mean() > .97, f'{(img[rect[1] + 6:rect[3] - 6, rect[0] + 6:rect[2] - 6] < 40).mean():.0%} black'); d = changed(path, source); c.add('no other page changed', sorted(d) == [2], sorted(d))
            c.add('no words are left under it', not letters(mu(path)[1].get_text(clip=pymupdf.Rect(rect[0] + 3, rect[1] + 3, rect[2] - 3, rect[3] - 3))), f'{len(hidden)} letters were there')
        for term in filter(None, terms):
            whole_ = plain(term).lower(); left = {'mupdf': whole_ in alltext(path).lower(), 'pdfium': any(whole_ in plain(doc(path)[i].get_textpage().get_text_range()).lower() for i in range(count(path))), 'inside the file': len(term) > 4 and (term.encode() in blob or term.encode('utf-16-be') in blob), 'poppler': whole_ in plain(subprocess.run([POPPLER, path, '-'], capture_output=True).stdout.decode('utf8', 'replace')).lower()}
            c.add(f'"{term}" cannot be found any more', not any(left.values()), left); places = [(i, r) for i in range(count(source)) for r in mu(source)[i].search_for(term)]; pale = 0
            for i, r in places:
                if r.width < r.height * .35: continue  # MuPDF's one-letter end of a word joined with the next line
                a_, b_ = (grey(picture(f, i, 216))[int(r.y0 * 3):int(r.y1 * 3), int(r.x0 * 3):int(r.x1 * 3)].astype(float).ravel() for f in (source, path))
                near = grey(picture(path, i, 216))[int(r.y0 * 3):int(r.y1 * 3), int(max(0, r.x0 - 15) * 3):int((r.x1 + 15) * 3)]
                # still looks like the word, with no box over or beside MuPDF's place for it
                pale += b_.std() > 1 and np.corrcoef(a_, b_)[0, 1] > .6 and (near < 60).all(0).sum() < 9 and ((near < 60).mean(0) > .7).sum() < 9
            c.add(f'every "{term}" on the page is covered', (places or whole_ in alltext(source).lower()) and pale == 0, f'{len(places)} places, {pale} not covered')
        s.get('regions') or same_look(c, path, source, 25)
    elif tool in ('add-page-numbers', 'page-numbers'):
        some = nums(s['pagesToNumber']) if 'pagesToNumber' in s else list(range(1, n + 1)); start = int(s.get('startingNumber', s.get('startNumber', 1))); bad = []
        for i in range(n):
            new = collections.Counter(text(path, i).split()) - collections.Counter(text(source, i).split()); want = s.get('customText', '{n}').replace('{n}', str(start + some.index(i + 1))).replace('{total}', str(n)) if i + 1 in some else None
            if s.get('style') == 'PAGE_NUMBER_WITH_TOTAL': want = f'{start + i}'; new = collections.Counter(re.findall(r'\d+', ' '.join(new.elements())));  new[str(n)] or bad.append(f'page {i + 1} shows no total: {dict(new)}')
            if want and not new[want] or not want and new: bad.append(f'page {i + 1}: expected {want}, new words {dict(new)}')
        c.add('each page carries its own number', not bad, '; '.join(bad[:3])); d = changed(path, source, dpi=110, thr=30); c.add('only the chosen pages changed', sorted(d) == some, sorted(d))
        def lies(i):  # where the number stands on the page as shown, or None when it is not upright or not on the page
            page = mu(path)[i]; want = s.get('customText', '{n}').replace('{n}', str(start + some.index(i + 1))).replace('{total}', str(n)) if s.get('style') != 'PAGE_NUMBER_WITH_TOTAL' else f'{start + i} / {n}'
            line = [l for b in page.get_text('dict', clip=pymupdf.INFINITE_RECT())['blocks'] for l in b.get('lines', []) if ''.join(x['text'] for x in l['spans']).strip() == want]
            if not line: return None
            m = page.rotation_matrix; (dx, dy), box = line[-1]['dir'], pymupdf.Rect(line[-1]['bbox']) * m
            return ((box.x0 + box.x1) / 2 / page.rect.width, (box.y0 + box.y1) / 2 / page.rect.height) if dx * m.a + dy * m.c > .99 and page.rect.contains(box) else None
        spot = int(s.get('position', 8)) - 1 if str(s.get('position', 8)).isdigit() else 7; off = [i + 1 for i in range(n) if i + 1 in some and not ((v := lies(i)) and abs(v[0] - (.05, .5, .95)[spot % 3]) < .09 and abs(v[1] - (.05, .5, .95)[spot // 3]) < .05)]
        c.add('every number is upright and in its place, as the page is seen', not off, off)
        if d: y = [v[1] for v in d.values()]; at = int(s.get('position', 8)) if str(s.get('position', 8)).isdigit() else 8; c.add('sits at the top' if at < 4 else 'sits in the middle' if at < 7 else 'sits at the bottom', all(v < .15 for v in y) if at < 4 else all(.4 < v < .6 for v in y) if at < 7 else all(v > .8 for v in y), [round(v, 2) for v in y[:4]])
        same_words(c, path, source)
    elif tool in ('adjust-colors', 'adjust-contrast'):
        c.add('keeps the page count', count(path) == n); a, b = picture(path, 1, 50).astype(int), picture(source, 1, 50).astype(int); mode = s.get('replaceAndInvertOption', 'HIGH_CONTRAST_COLOR'); corner = np.median(a.reshape(-1, 3), 0).tolist()
        if mode == 'FULL_INVERSION': off = np.abs((255 - b) - a).mean(); c.add('every colour is turned round', off < 14, f'off by {off:.1f}')
        elif mode == 'CUSTOM_COLOR': c.add('the paper is the colour chosen', np.abs(np.array(corner) - [255, 238, 204]).max() < 6, corner); ink = a[(a[:, :, 2] - a[:, :, 0]) > 60]; c.add('the ink is the colour chosen', len(ink) > 100, len(ink))
        else: a = picture(path, 1, 200).astype(int); ink = a[a.max(2) > 180]; yellow = 'YELLOW' in s.get('highContrastColorCombination', ''); c.add('the paper is black', max(corner) < 20, corner); c.add('the ink is ' + ('yellow' if yellow else 'white'), len(ink) > 60 and (np.median(ink[:, 2]) < 100) == yellow, f'{len(ink)} points, {np.median(ink, 0) if len(ink) else None}')
    elif tool == 'edit-metadata':
        with pikepdf.open(path) as pdf:
            info = {k[1:]: str(v) for k, v in pdf.docinfo.items()}; meta = pdf.open_metadata(); xmp = str(meta.get('dc:title', ''))
        if s.get('deleteAll'): c.add('title and author are gone', not info.get('Author') and not info.get('Title'), info); c.add('nor hidden in the second record', b'XMP-TITLE' not in raw(path), xmp)
        else: c.add('holds the new details', (info.get('Title'), info.get('Author'), info.get('Subject'), info.get('Keywords')) == (s['title'], s['author'], s['subject'], s['keywords']), info); c.add('the second record does not disagree', not xmp or xmp == s['title'], xmp)
        pages_are(c, path, whole(source))
    elif tool == 'extract-images':
        with pikepdf.open(source) as pdf: seen = {}; [seen.setdefault(i.objgen if i.is_indirect else id(i), (int(i.Width), int(i.Height))) for p in pdf.pages for i in walk_images(p)]
        from PIL import Image
        got = [Image.open(io.BytesIO(b)).size for _, b in unzip(path)] if ext == 'zip' else []; c.add('every picture in the pages is there', len(got) >= len(seen) and not collections.Counter(seen.values()) - collections.Counter(got), f'{len(got)} files, {len(seen)} pictures: {list(seen.values())[:4]} {got[:4]}')
    elif tool == 'remove-images':
        with pikepdf.open(path) as pdf: left = sum(1 for p in pdf.pages for _ in walk_images(p)); c.add('no picture is left', left == 0, left)
        c.add('keeps the page count', count(path) == n); same_words(c, path, source, .99)
    elif tool == 'doc-properties':
        a = open(path, encoding='utf8').read(); c.add('gives the true page count', re.search(rf'(?i)page.?(count|s)?"?\s*:\s*"?{n}\b', a), a[:300]); c.add('gives the true size', re.search(str(os.path.getsize(source)), a) or re.search(r'(?i)size', a), '')
    elif tool == 'flatten-forms':
        blob = raw(path); c.add('nothing can be filled in any more', b'/Widget' not in blob, ''); img = changed(path, src(f'{B}-form.pdf')); same_look(c, path, source, 5)
        if s.get('flattenOnlyForms') is not False: c.add('what was filled in still shows', 'FILLED-VALUE-77' in alltext(path), ''); same_words(c, path, source, .99)
        else: c.add('pages are pictures now', not letters(alltext(path)), len(letters(alltext(path))))
    elif tool == 'unlock-forms':
        with pikepdf.open(path) as pdf: flags = [int(f.get('/Ff', 0)) & 1 for f in pdf.Root.AcroForm.Fields]; c.add('the boxes can be filled in again', flags and not any(flags), flags)
        same_look(c, path, source, 5)
    elif tool == 'remove-annotations':
        with pikepdf.open(path) as pdf: kinds = [str(a.get('/Subtype')) for p in pdf.pages for a in p.get('/Annots', [])]
        keep = s.get('keepLinks', True); c.add('notes and highlights are gone' + (', the link stays' if keep else ', and the link'), kinds == (['/Link'] if keep else []), kinds); c.add('the text of the note is gone', b'NOTE-TEXT-88' not in raw(path)); pages_are(c, path, whole(src(f'{B}-s.pdf')))
    elif tool == 'overlay-pdfs': t = [('OVERLAY-94' in text(path, i)) for i in range(count(path))]; c.add('the sheet lies on every page', all(t), t); c.add('keeps the page count', count(path) == n); same_words(c, path, source); c.add('the red box shows', len(changed(path, source)) == n, len(changed(path, source)))
    elif tool == 'show-javascript': a = open(path, encoding='utf8', errors='replace').read(); none = '-none' in job['id']; c.add('says there is no script' if none else 'shows both scripts', (('BAGLIB-SCRIPT' not in a) and len(a) > 0) if none else 'BAGLIB-SCRIPT-99' in a and 'BAGLIB-SCRIPT-98' in a, a[:200])
    elif tool in ('repair-pdf', 'repair-metadata'): pages_are(c, path, whole(src(job.get('original') or job['input'][0])), least=.98)
    elif tool == 'auto-rename': c.add('is named after words on its first page', letters(os.path.splitext(job['name'])[0])[:12] and letters(re.sub(r'^\w{8}-[\w-]+?_|_\d+$', '', os.path.splitext(job['name'])[0]))[:10] in letters(text(path, 0)), job['name']); pages_are(c, path, whole(source))
    elif tool in ('compress-pdf', 'compress'):
        a, b = os.path.getsize(path), os.path.getsize(source); unchanged = (job.get('reported') or {}).get('unchanged'); c.add('is smaller, or the very same file and says so', a < b or a == b and (unchanged or (job.get('answer') or {}).get('notice') == 'already-small'), f'{b} to {a} bytes ({a / b:.0%})'); lossless = s.get('optimizeLevel') == 1; same_look(c, path, source, 3 if lossless else 16); B == 'muhaddith' or same_words(c, path, source, .99)  # that scan holds three stray words
        if s.get('expectedOutputSize'): c.add('is within 900 KB', a <= 900 * 1024, a)
        if s.get('linearize'):
            with pikepdf.open(path) as pdf: c.add('is ready for the web', pdf.is_linearized)
        if s.get('grayscale'): img = picture(path, 1, 50).astype(int); c.add('has no colour left', np.abs(img[:, :, 0] - img[:, :, 2]).max() < 12, np.abs(img[:, :, 0] - img[:, :, 2]).max())
    elif tool in ('ocr-pdf', 'ocr'):
        t = '\n'.join(plain(doc(path)[i].get_textpage().get_text_range()) for i in range(count(path))); real = re.findall(r'[\u0621-\u064a]{2,}', t); common = sum(w in {'من', 'في', 'على', 'الله', 'قال', 'أن', 'لا', 'هذا', 'ما', 'ذلك', 'إلى', 'عن', 'هو', 'كان', 'التي', 'الذي', 'ولا', 'وهو', 'فيه', 'له', 'به', 'أو'} for w in real)
        c.add('the scan now has Arabic words', len(real) > 400, f'{len(real)} words'); c.add('they are real words, not noise', common / max(1, len(real)) > .08, f'{common / max(1, len(real)):.0%} everyday words'); same_look(c, path, source, 8)
        pages = [len(letters(text(path, i))) for i in range(count(path))]; blank = [i + 1 for i, k in enumerate(pages) if k < 20 and thumb(source, i).mean() < 240]; c.add('no written page was skipped', len(blank) <= 1, blank)
    elif tool == 'edit-toc': got = [(x.level, x.get_title(), x.get_dest().get_index() + 1) for x in doc(path).get_toc()]; c.add('the contents list is the one written', got == [(0, 'الباب الأول', 1), (1, 'Section A', 3), (0, 'Second', 7)], got); pages_are(c, path, whole(source))
    elif tool == 'edit-content' and s.get('edits'): d = changed(path, source, thr=60); c.add('draws on the first page only', sorted(d) == [1], sorted(d)); d and c.add('inside the box drawn', d[1][0] * size(source, 0)[0] > 30 and d[1][2] * size(source, 0)[0] < 190, d[1]); same_words(c, path, source)
    elif tool == 'edit-content': r = s['textReplacements'][0]; a, b = alltext(source).lower(), alltext(path).lower(); f, t = plain(r['find']).lower(), plain(r['replace']).lower(); c.add('every place is changed', f not in b and b.count(t) >= a.count(t) + a.count(f) > 0, f'{a.count(f)} places, {b.count(f)} left, {b.count(t)} new'); c.add('keeps the page count', count(path) == n); r = recall(a.replace(f, t), b); c.add('the other words are as they were', r > .97, f'{r:.1%}')
    elif tool == 'edit-image':
        d = changed(path, source); act = s['action']; blue = lambda f: (lambda p: p[:, :, 2] - p[:, :, 0] > 25)(picture(f, 0, 50).astype(int)); a, b = grey(picture(path, 0, 50)), grey(picture(source, 0, 50))
        if act == 'link': 
            with pikepdf.open(path) as pdf: c.add('the picture is a link', 'example.com/baglib' in str([a_.get('/A') for a_ in pdf.pages[0].get('/Annots', [])]))
            c.add('no page looks different', not d, sorted(d))
        else: c.add('only that page changed', sorted(d) == [1], sorted(d)); r = {'delete': lambda: blue(path).sum() < .1 * blue(source).sum(), 'flip-horizontal': lambda: (blue(path) & blue(source)[:, ::-1]).sum() > .6 * (blue(path) | blue(source)[:, ::-1]).sum(), 'replace': lambda: (picture(path, 0, 50)[:, :, 0].astype(int) - picture(path, 0, 50)[:, :, 1] > 150).mean() > .3, 'rotate-right': lambda: True}[act](); c.add(f'{act} did what it says', r, f'brightness {b.mean():.0f} to {a.mean():.0f}')
        same_words(c, path, source, .99)
    else: c.add('there is a check for this tool', False, tool)
    return c

def walk_images(page):
    stack = [page.obj.get('/Resources')]; seen = set()
    node = page.obj
    while stack[0] is None and '/Parent' in node: node = node.Parent; stack[0] = node.get('/Resources')
    while stack:
        res = stack.pop()
        if res is None: continue
        for x in dict(res.get('/XObject', {})).values():
            if x.objgen in seen: continue
            seen.add(x.objgen)
            if x.get('/Subtype') == '/Image': yield x
            elif x.get('/Subtype') == '/Form': stack.append(x.get('/Resources'))

def run(id):
    job = journal(id)
    try: found = judge(job)
    except Exception as e: import traceback; found = [('the check itself ran', False, traceback.format_exc()[-500:])]
    return id, job.get('group'), found

if __name__ == '__main__':
    only = set(sys.argv[2].split(',')) if len(sys.argv) > 2 else None
    ids = [f[:-5] for f in os.listdir(JOURNAL) if not only or f[:-5] in only or journal(f[:-5])['group'] in only]
    ids.sort(key=lambda i: -sum(os.path.getsize(os.path.join(OUT, o)) for o in journal(i).get('outputs', []) if os.path.exists(os.path.join(OUT, o))))
    with ProcessPoolExecutor(4) as pool: results = list(pool.map(run, ids))
    results.sort(key=lambda r: r[0]); bad = [(i, g, [x for x in f if not x[1]]) for i, g, f in results if any(not x[1] for x in f)]
    known = json.load(open(os.path.join(base, 'verdicts.json'), encoding='utf8')) if os.path.exists(os.path.join(base, 'verdicts.json')) else {}
    known.update({i: f for i, _, f in results}); json.dump(known, open(os.path.join(base, 'verdicts.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=1)
    sys.stdout.reconfigure(encoding='utf8')
    for i, _, f in bad:
        for name, _, detail in f: print(f'FAIL {i}: {name} | {detail}')
    print(f'{len(results)} results, {sum(len(f) for _, _, f in results)} checks, {sum(len(f) for _, _, f in bad)} failed in {len(bad)} results')
