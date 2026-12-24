"""Copies of the real PDFs, ten-page slices of them, and slices given what the real books lack
(forms, notes, scripts, blank pages, damage), so every PDF tool has something true to work on."""
import sys, os, io, shutil, zipfile, subprocess, json
import cv2, pikepdf, docx, openpyxl, pptx, pymupdf
from PIL import Image
from pikepdf import Name, Dictionary, Array, String

repo, work, keytool = sys.argv[1:4]
os.makedirs(work, exist_ok=True)
real = os.path.join(repo, 'tests', 'real-files')
at = lambda name: os.path.join(work, name)

def find(folder, start):
    base = os.path.join(real, *folder.split('/'))
    return os.path.join(base, next(f for f in os.listdir(base) if f.startswith(start)))

BOOKS = {
    'azzam': (find('pdf/ar/text-layer', 'الدفاع'), 3), 'sakran': (find('pdf/ar/text-layer', 'مآلات'), 40),
    'newsci': (find('pdf/en/text-layer', 'New Sci'), 9), 'lyrics': (find('pdf/en/text-layer', 'Why'), 30),
    'muaw': (find('pdf/ar/scanned-image-only', 'تفسير'), 5), 'tahafut': (find('pdf/ar/scanned-image-only', 'تهافت'), 60),
    'muhaddith': (find('pdf/ar/scanned-image-only', 'شرح'), 50),
}
json.dump({key: value[0] for key, value in BOOKS.items()}, open(at('originals.json'), 'w', encoding='utf8'), ensure_ascii=False)
for key, (source, first) in BOOKS.items():
    shutil.copyfile(source, at(f'{key}.pdf'))
    shutil.copyfile(source, at(f'{key}-copy2.pdf'))
    with pikepdf.open(source) as pdf, pikepdf.new() as out:
        out.pages.extend(pdf.pages[first:first + 10])
        out.save(at(f'{key}-s.pdf'))

def qr(text):
    image = cv2.QRCodeEncoder.create().encode(text)
    image = cv2.resize(cv2.copyMakeBorder(image, 4, 4, 4, 4, cv2.BORDER_CONSTANT, value=255), None, fx=8, fy=8, interpolation=cv2.INTER_NEAREST)
    return cv2.imencode('.png', image)[1].tobytes()

# The magazine stored sideways and upside down, for numbers on its dark pages
with pikepdf.open(at('newsci-s.pdf')) as pdf:
    for index, page in enumerate(pdf.pages): page.rotate((90, 180, 270)[index % 3], relative=True)
    pdf.save(at('newsci-turned.pdf'))
# Cropped pages and sheets whose corner is not at zero, some of them sideways
with pikepdf.open(at('newsci-s.pdf')) as pdf:
    for index, page in enumerate(pdf.pages):
        if index < 5: page.obj.CropBox = Array([40, 100, 500, 700])
        else: page.obj.MediaBox = page.obj.CropBox = Array([-50, -30, 575.3, 756.7])
        page.rotate(90 * (index % 4), relative=True)
    pdf.save(at('newsci-cut.pdf'))

for key in ('lyrics', 'azzam'):
    src = at(f'{key}-s.pdf')
    # Form fields
    doc = pymupdf.open(src)
    for name, kind, value, rect in (('reader', pymupdf.PDF_WIDGET_TYPE_TEXT, 'FILLED-VALUE-77', (60, 60, 260, 84)), ('agree', pymupdf.PDF_WIDGET_TYPE_CHECKBOX, True, (60, 100, 76, 116))):
        w = pymupdf.Widget(); w.field_name, w.field_type, w.field_value, w.rect = name, kind, value, pymupdf.Rect(rect)
        doc[0].add_widget(w)
    doc.save(at(f'{key}-form.pdf'))
    # The same form, locked against typing
    with pikepdf.open(at(f'{key}-form.pdf')) as pdf:
        for field in pdf.Root.AcroForm.Fields: field.Ff = int(field.get('/Ff', 0)) | 1
        pdf.save(at(f'{key}-formlocked.pdf'))
    # Highlight, note and a link
    doc = pymupdf.open(src); page = doc[1]
    page.add_highlight_annot(pymupdf.Rect(80, 120, 260, 150)); page.add_text_annot((90, 200), 'NOTE-TEXT-88')
    page.insert_link({'kind': pymupdf.LINK_URI, 'from': pymupdf.Rect(80, 300, 200, 320), 'uri': 'https://example.com/baglib'})
    doc.save(at(f'{key}-notes.pdf'))
    # Script, attached file, metadata and a link
    with pikepdf.open(at(f'{key}-notes.pdf')) as pdf:
        js = lambda code: pdf.make_indirect(Dictionary(S=Name.JavaScript, JS=String(code)))
        pdf.Root.OpenAction = js("app.alert('BAGLIB-SCRIPT-99');")
        pdf.Root.Names = Dictionary(JavaScript=Dictionary(Names=Array([String('start'), js("var hidden = 'BAGLIB-SCRIPT-98';")])))
        pdf.attachments['secret.txt'] = b'ATTACHED-SECRET-97'
        with pdf.open_metadata() as meta: meta['dc:title'] = 'XMP-TITLE-96'
        pdf.docinfo['/Author'] = 'INFO-AUTHOR-95'
        pdf.save(at(f'{key}-active.pdf'))
    # Blank pages after pages 3 and 6
    with pikepdf.open(src) as pdf:
        size = pdf.pages[0].mediabox
        for index in (3, 7): pdf.add_blank_page(page_size=(float(size[2]), float(size[3]))); pdf.pages.insert(index, pdf.pages[-1]); del pdf.pages[-1]
        pdf.save(at(f'{key}-blank.pdf'))
    # A divider sheet after page 4, the way scans are separated
    doc = pymupdf.open(src); sheet = doc.new_page(4, 595, 842)
    sheet.insert_image(pymupdf.Rect(150, 200, 450, 500), stream=qr('https://github.com/Stirling-Tools/Stirling-PDF')); doc.save(at(f'{key}-divider.pdf'))
    # Page 2 turned
    with pikepdf.open(src) as pdf:
        for page in pdf.pages: page.rotate(90, relative=True)
        pdf.save(at(f'{key}-turned.pdf'))
    # Locked by other software: both passwords, and one that only limits use
    for name, user in (('locked', 'open-1234'), ('limited', '')):
        with pikepdf.open(src) as pdf: pdf.save(at(f'{key}-{name}.pdf'), encryption=pikepdf.Encryption(user=user, owner='owner-5678', R=6, allow=pikepdf.Permissions(extract=False, print_highres=False, print_lowres=False)))
    # Damaged: the index at the end of the file is gone
    data = open(src, 'rb').read(); cut = data.rfind(b'startxref'); open(at(f'{key}-damaged.pdf'), 'wb').write(data[:cut])
    # A short overlay sheet
    doc = pymupdf.open(); sheet = doc.new_page(width=300, height=300); sheet.draw_rect(pymupdf.Rect(20, 20, 120, 60), color=(1, 0, 0), fill=(1, 0, 0)); sheet.insert_text((20, 100), 'OVERLAY-94', fontsize=20); doc.save(at('overlay.pdf'))

# A real table, as a spreadsheet would print it
doc = pymupdf.open(); page = doc.new_page(); rows = [['Book', 'Pages', 'Year'], ['Lyrics', '240', '2012'], ['Azzam', '45', '1984'], ['Sakran', '359', '2014']]
for r, row in enumerate(rows):
    for c, cell in enumerate(row): box = pymupdf.Rect(60 + c * 150, 100 + r * 30, 210 + c * 150, 130 + r * 30); page.draw_rect(box); page.insert_text((box.x0 + 8, box.y0 + 20), cell, fontsize=12)
doc.save(at('table.pdf'))

# Other kinds of file, from real text and real pictures
epub = os.path.join(real, 'epub', 'en', next(f for f in os.listdir(os.path.join(real, 'epub', 'en')) if f.startswith('Why Would')))
with zipfile.ZipFile(epub) as zf:
    names = [n for n in zf.namelist() if n.endswith(('.xhtml', '.html'))]; big = max(names, key=lambda n: zf.getinfo(n).file_size)
    open(at('en.html'), 'wb').write(zf.read(big)[:0] or zf.read(sorted(names, key=lambda n: zf.getinfo(n).file_size)[len(names) // 2]))
AR = ['الحمد لله رب العالمين والصلاة والسلام على رسول الله', 'هذا كتاب في لغة المحدث وفيه أبواب كثيرة', 'قال المؤلف رحمه الله: العلم قبل القول والعمل']
EN = ['Why lyrics last is a study of verse and attention', 'The second paragraph speaks about Shakespeare and pattern', 'Sonnets reward the reader who returns to them']
for lang, lines in (('ar', AR), ('en', EN)):
    d = docx.Document(); d.add_heading(lines[0]); [d.add_paragraph(x) for x in lines[1:]]; t = d.add_table(2, 2); t.cell(0, 0).text = lines[1].split()[0]; t.cell(1, 1).text = '4711'; d.save(at(f'{lang}.docx'))
    b = openpyxl.Workbook(); [b.active.append([x, i * 11]) for i, x in enumerate(lines, 1)]; b.active.column_dimensions['A'].width = 90; b.save(at(f'{lang}.xlsx'))
    p = pptx.Presentation(); s = p.slides.add_slide(p.slide_layouts[1]); s.shapes.title.text = lines[0]; s.placeholders[1].text = '\n'.join(lines[1:]); p.save(at(f'{lang}.pptx'))
    open(at(f'{lang}.txt'), 'w', encoding='utf8').write('\n'.join(lines)); open(at(f'{lang}.csv'), 'w', encoding='utf8').write('\n'.join(f'{x},{i * 11}' for i, x in enumerate(lines, 1)))
    open(at(f'{lang}.md'), 'w', encoding='utf8').write(f'# {lines[0]}\n\n{lines[1]}\n\n- {lines[2]}\n\n| a | b |\n|---|---|\n| 4711 | 4712 |\n')
    open(at(f'{lang}.eml'), 'w', encoding='utf8', newline='\r\n').write(f'From: scholar@baglib.local\nTo: reader@baglib.local\nSubject: {EN[0]}\nDate: Sun, 09 Nov 2026 12:00:00 +0200\nMIME-Version: 1.0\nContent-Type: text/plain; charset=UTF-8\nContent-Transfer-Encoding: 8bit\n\n' + '\n'.join(lines))
open(at('ar.html'), 'w', encoding='utf8').write('<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><body><h1>' + AR[0] + '</h1>' + ''.join(f'<p>{x}</p>' for x in AR[1:]) + '</body></html>')
for lang in ('ar', 'en'):
    base = os.path.join(real, 'cover-photos', lang)
    for i, f in enumerate(sorted(os.listdir(base))[:3]): shutil.copyfile(os.path.join(base, f), at(f'photo-{lang}-{i}.jpg'))
Image.new('RGB', (200, 120), (220, 0, 0)).save(at('red.png'))

for kind, name in (('PKCS12', 'signer.p12'), ('JKS', 'signer.jks')):
    if not os.path.exists(at(name)): subprocess.run([keytool, '-genkeypair', '-alias', 'baglib', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '5', '-dname', 'CN=Baglib Test', '-storetype', kind, '-keystore', at(name), '-storepass', 'testpass', '-keypass', 'testpass'], check=True, capture_output=True)
from cryptography.hazmat.primitives.serialization import pkcs12, Encoding, PrivateFormat, NoEncryption
key, cert, _ = pkcs12.load_key_and_certificates(open(at('signer.p12'), 'rb').read(), b'testpass')
open(at('signer.crt'), 'wb').write(cert.public_bytes(Encoding.PEM)); open(at('signer.key'), 'wb').write(key.private_bytes(Encoding.PEM, PrivateFormat.TraditionalOpenSSL, NoEncryption()))
print(len(os.listdir(work)), 'files ready')
with pymupdf.open(at('newsci-s.pdf')) as pdf:  # the picture the reader's picture tools work on
    page = pdf[0]; box = pymupdf.Rect(page.get_image_info()[0]['bbox']) & page.rect; json.dump([int(value) for value in box], open(at('first-image.json'), 'w'))
