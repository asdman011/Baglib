"""Puts a clean, invisible text line under every drawn line of the teaching book (KEY-798).

Chromium's own Arabic text layer comes back in pieces and out of order, so the letters are first turned into shapes
(Ghostscript) and the words are written again here, one run per line, in the order PDF readers expect.
Books that select properly already (redraw false) only get their title and contents.
usage: text_layer.py shapes.pdf lines.json out.pdf
"""
import json, re, sys
import pikepdf
from pikepdf import Dictionary, Name, Array

shapes, lines_file, out = sys.argv[1:4]
data = json.load(open(lines_file, encoding="utf-8"))


def visual(text, rtl):
    """Left-to-right drawing order. Latin words and digits inside an Arabic line keep their own order."""
    if not rtl:
        return text
    return re.sub(r"[A-Za-z0-9٠-٩][A-Za-z0-9٠-٩ ]*[A-Za-z0-9٠-٩]|[A-Za-z0-9٠-٩]", lambda m: m.group(0)[::-1], text[::-1])


with pikepdf.open(shapes) as pdf:
    to_unicode = pdf.make_stream(
        b"/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /Adobe-Identity-UCS def /CMapType 2 def "
        b"1 begincodespacerange <0000> <FFFF> endcodespacerange "
        b"100 beginbfrange\n" + b"".join(b"<%02X00> <%02XFF> <%02X00>\n" % (h, h, h) for h in range(100)) + b"endbfrange "
        b"endcmap CMapName currentdict /CMap defineresource pop end end")
    descriptor = pdf.make_indirect(Dictionary(Type=Name.FontDescriptor, FontName=Name.BaglibText, Flags=4, FontBBox=Array([0, -200, 500, 800]), ItalicAngle=0, Ascent=800, Descent=-200, CapHeight=700, StemV=80))
    descendant = pdf.make_indirect(Dictionary(Type=Name.Font, Subtype=Name.CIDFontType2, BaseFont=Name.BaglibText, CIDSystemInfo=Dictionary(Registry=pikepdf.String("Adobe"), Ordering=pikepdf.String("Identity"), Supplement=0), FontDescriptor=descriptor, DW=500, CIDToGIDMap=Name.Identity))
    font = pdf.make_indirect(Dictionary(Type=Name.Font, Subtype=Name.Type0, BaseFont=Name.BaglibText, Encoding=Name("/Identity-H"), DescendantFonts=Array([descendant]), ToUnicode=to_unicode))
    for page, lines in zip(pdf.pages, data["pages"] if data["redraw"] else []):
        box = [float(v) for v in page.mediabox]
        width, height = box[2] - box[0], box[3] - box[1]
        ops = [b"q BT 3 Tr"]
        for line in lines:
            text = visual(line["text"], line["rtl"])
            size = line["h"] * height * 0.72
            stretch = 100 * line["w"] * width / (len(text) * size * 0.5)
            x, y = box[0] + line["x"] * width, box[3] - (line["y"] + line["h"] * 0.76) * height
            ops.append(b"/BgT %.3f Tf %.3f Tz 1 0 0 1 %.3f %.3f Tm <%s> Tj" % (size, stretch, x, y, text.encode("utf-16-be").hex().encode()))
        ops.append(b"ET Q")
        page.contents_coalesce()
        # The page's own drawing may leave its scale behind, so it is closed before the text is written.
        page.Contents = pdf.make_stream(b"q\n" + page.Contents.read_bytes() + b"\nQ\n" + b"\n".join(ops))
        page.add_resource(font, Name.Font, Name("/BgT"))
    with pdf.open_metadata() as meta:
        meta["dc:title"] = data["title"]
        meta["dc:creator"] = [data["author"]]
        meta["dc:language"] = [data["lang"]]
    pdf.docinfo["/Title"] = data["title"]
    pdf.docinfo["/Author"] = data["author"]
    pdf.Root.Lang = pikepdf.String(data["lang"])
    pdf.Root.ViewerPreferences = Dictionary(DisplayDocTitle=True, Direction=Name.R2L if data["lang"] == "ar" else Name.L2R)
    # Contents: one entry a page.
    with pdf.open_outline() as outline:
        outline.root.extend(pikepdf.OutlineItem(title, index) for index, title in enumerate(data["titles"]))
    pdf.remove_unreferenced_resources()
    pdf.save(out, compress_streams=True, recompress_flate=True, object_stream_mode=pikepdf.ObjectStreamMode.generate, deterministic_id=True)
