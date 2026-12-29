"""Page work the engine gets wrong, done on the PDF itself. Checked on real books in scripts/pdf-output-live.

    page_tools.py prepare   <in> <out>               the pages as seen: margins cut off earlier are really gone, notes and filled boxes become part of the page
    page_tools.py crop      <in> <out> <options>     cuts pages to a box, or to their content
    page_tools.py text      <in> <out> <options>     a text stamp or watermark, with joined Arabic letters in reading order
    page_tools.py image     <in> <out> <options>     puts a picture on pages, measured on the page as seen
    page_tools.py colors    <in> <out> <options>     recolours paper and ink; the text stays text
    page_tools.py size      <in> <out> <options>     splits into parts that stay under a size
    page_tools.py front     <in> <out> <options>     the pages before the first chapter; writes nothing when there are none
    page_tools.py overlay   <in> <out> <options>     lays the pages of another file over these, as the pages are seen
    page_tools.py words     <in> <out> <options>     writes new words where old ones were taken out
    page_tools.py sample    <in> <out> <options>     paper and ink colour, type size and typeface at given places, as JSON
    page_tools.py details   <in> <out> <options>     brings the second record of title and author in step with the first
    page_tools.py clean     <in> <out> <options>     removes attached files and scripts wherever they are
    page_tools.py notes     <in> <out> <options>     gives notes back to pages that lost them
    page_tools.py merge     <in> <out> <options>     joins files, with their contents lists
    page_tools.py web       <in> <out>               arranges the file for reading while it downloads
    page_tools.py facts     <in> <out>               what a person would want to know about the file, as JSON
    page_tools.py scripts   <in> <out>               every script in the file, wherever it hides, as JSON

Options are a JSON file. A password comes in BAGLIB_PDF_PASSWORD. Errors end in BAGLIB_ERROR:<code>.
"""
import io
import json
import math
import os
import re
import sys
import unicodedata
import zipfile
from pathlib import Path

import pikepdf
from pikepdf import Array, Dictionary, Name, String

sys.path.insert(0, str(Path(__file__).parent))
from redact_pages import rotation_of, visible_box  # noqa: E402


class ToolError(Exception):
    pass


def open_pdf(path, change=False):
    try:
        document = pikepdf.open(path, password=os.environ.get("BAGLIB_PDF_PASSWORD", ""))
    except pikepdf.PasswordError as error:
        raise ToolError("encrypted") from error
    if change and document.is_encrypted and not document.owner_password_matched and not document.allow.modify_other:
        document.close()
        raise ToolError("permission-denied")
    return document


def open_unlocked(path):
    """For tools whose result is a new file: a locked book must not lose its lock on the way."""
    document = open_pdf(path)
    if document.is_encrypted:
        document.close()
        raise ToolError("encrypted")
    return document


def save(document, output, **more):
    """A locked file stays locked with the same passwords."""
    document.save(output, encryption=bool(document.is_encrypted), **more)


def chosen_pages(spec, total):
    """"all", "1,3,5-9", "7-", "odd", "even" to page numbers; pages the book does not have are left out."""
    text = str(spec if spec not in (None, "") else "all").replace(" ", "").lower()
    if text == "all":
        return list(range(1, total + 1))
    found = []
    for part in text.split(","):
        if part == "all":
            found.extend(range(1, total + 1))
        elif part in ("odd", "2n+1", "2n-1"):
            found.extend(range(1, total + 1, 2))
        elif part in ("even", "2n"):
            found.extend(range(2, total + 1, 2))
        else:
            match = re.fullmatch(r"(\d+)(?:(-)(\d*))?", part)
            if not match:
                raise ToolError("invalid-request")
            first = int(match[1])
            last = int(match[3] or total) if match[2] else first
            found.extend(range(first, min(last, total) + 1))
    return sorted({page for page in found if 1 <= page <= total})


class Seen:
    """One page as a reader sees it: origin at its lower left corner, rotation applied."""

    def __init__(self, page):
        self.x0, self.y0, self.x1, self.y1 = visible_box(page)
        self.turn = rotation_of(page)
        wide, high = self.x1 - self.x0, self.y1 - self.y0
        self.width, self.height = (high, wide) if self.turn in (90, 270) else (wide, high)

    @property
    def matrix(self):
        return {0: (1, 0, 0, 1, self.x0, self.y0), 90: (0, 1, -1, 0, self.x1, self.y0),
                180: (-1, 0, 0, -1, self.x1, self.y1), 270: (0, -1, 1, 0, self.x0, self.y1)}[self.turn]

    def rect(self, x, y, width, height):
        a, b, c, d, e, f = self.matrix
        points = [(a * u + c * v + e, b * u + d * v + f) for u, v in ((x, y), (x + width, y + height))]
        xs, ys = sorted(p[0] for p in points), sorted(p[1] for p in points)
        return [xs[0], ys[0], xs[1], ys[1]]


def numbers(values):
    return " ".join(f"{value:.5f}".rstrip("0").rstrip(".") if value else "0" for value in values)


def draw(document, page, commands, resources, behind=""):
    """Adds drawing after the page's own content, which is boxed in so its settings cannot leak into ours."""
    own = page.obj.get("/Resources")
    if own is None:
        node = page.obj
        while own is None and "/Parent" in node:
            node = node.Parent
            own = node.get("/Resources")
    own = Dictionary(own) if own is not None else Dictionary()
    for kind, items in resources.items():
        merged = Dictionary(own.get(kind, Dictionary()))
        for key, value in items.items():
            # A name taken by an earlier drawing keeps its picture, words or font; this one gets a name of its own.
            name, count = key, 1
            while name in merged:
                count += 1
                name = f"{key}x{count}"
            if name != key:
                commands, behind = (re.sub(re.escape(key) + r"(?=\s)", name, part) for part in (commands, behind))
            merged[name] = value
        own[kind] = merged
    page.contents_add(pikepdf.Stream(document, f"{behind}\nq\n".encode()), prepend=True)
    page.contents_add(pikepdf.Stream(document, f"\nQ\n{commands}\n".encode()))
    page.obj.Resources = own


# --- prepare and crop ---------------------------------------------------------------------------------------------------
def prepare(source, output):
    with open_unlocked(source) as document:
        if any("/Annots" in page.obj for page in document.pages):
            try:
                document.generate_appearance_streams()
            except Exception:
                pass
            document.flatten_annotations("screen")
        for page in document.pages:
            box = visible_box(page)
            media = [float(value) for value in page.mediabox]
            if "/Annots" in page.obj:
                del page.obj["/Annots"]
            if box == media and box[0] == box[1] == 0:
                continue
            x0, y0, x1, y1 = box
            page.contents_add(pikepdf.Stream(document, f"q 1 0 0 1 {numbers((-x0, -y0))} cm {numbers((x0, y0, x1 - x0, y1 - y0))} re W n\n".encode()), prepend=True)
            page.contents_add(pikepdf.Stream(document, b"\nQ\n"))
            page.obj.MediaBox = Array([0, 0, x1 - x0, y1 - y0])
            page.obj.Rotate = rotation_of(page)
            for key in ("/CropBox", "/TrimBox", "/BleedBox", "/ArtBox"):
                if key in page.obj:
                    del page.obj[key]
            # An inherited crop box would come back through the page tree.
            page.obj.CropBox = page.obj.MediaBox
        save(document, output)


def content_box(picture):
    """The box around what is printed on a rendered page; single specks of a scan do not count."""
    from PIL import ImageFilter, ImageOps
    ink = ImageOps.invert(picture.convert("L")).point(lambda value: 255 if value > 24 else 0)
    return ink.filter(ImageFilter.MedianFilter(3)).getbbox() or ink.getbbox()


def crop(source, output, options):
    automatic = str(options.get("autoCrop", "false")).lower() == "true"
    with open_pdf(source, True) as document:
        pages = chosen_pages(options.get("pageNumbers"), len(document.pages))
        rendered = None
        if automatic:
            import pypdfium2
            rendered = pypdfium2.PdfDocument(source, password=os.environ.get("BAGLIB_PDF_PASSWORD") or None)
        for number in pages:
            page = document.pages[number - 1]
            seen = Seen(page)
            if automatic:
                scale = 1.5
                picture = rendered[number - 1].render(scale=scale).to_pil()
                found = content_box(picture)
                if not found:
                    continue
                edge = 8
                left, top = max(0, found[0] / scale - edge), max(0, found[1] / scale - edge)
                right, bottom = min(seen.width, found[2] / scale + edge), min(seen.height, found[3] / scale + edge)
                box = (left, seen.height - bottom, right - left, bottom - top)
            else:
                x, y = float(options.get("x", 0)), float(options.get("y", 0))
                width, height = min(float(options.get("width", seen.width)), seen.width - x), min(float(options.get("height", seen.height)), seen.height - y)
                if width < 1 or height < 1:
                    raise ToolError("invalid-request")
                box = (x, y, width, height)
            cut = Array([round(value, 4) for value in seen.rect(*box)])
            page.obj.MediaBox = cut
            page.obj.CropBox = cut
            for key in ("/TrimBox", "/BleedBox", "/ArtBox"):
                if key in page.obj:
                    del page.obj[key]
        save(document, output)


def scale(source, output, options):
    """Makes the pages' content larger or smaller; every page keeps its own size."""
    by = float(options.get("scaleFactor", 1))
    with open_pdf(source, True) as document:
        for page in document.pages:
            seen = Seen(page)
            x, y = (seen.x0 + seen.x1) / 2, (seen.y0 + seen.y1) / 2
            page.contents_add(pikepdf.Stream(document, f"q {numbers((by, 0, 0, by, x * (1 - by), y * (1 - by)))} cm\n{numbers((seen.x0, seen.y0, seen.x1 - seen.x0, seen.y1 - seen.y0))} re W n\n".encode()), prepend=True)
            page.contents_add(pikepdf.Stream(document, b"\nQ\n"))
            for note in page.obj.get("/Annots", []):
                for key in ("/Rect", "/QuadPoints", "/Vertices", "/L", "/CL"):
                    if key in note:
                        note[key] = Array([round(float(value) * by + (x if index % 2 == 0 else y) * (1 - by), 4) for index, value in enumerate(note[key])])
                if "/InkList" in note:
                    note.InkList = Array([Array([round(float(value) * by + (x if index % 2 == 0 else y) * (1 - by), 4) for index, value in enumerate(line)]) for line in note.InkList])
        save(document, output)


def upright(source, output, options):
    """Turns pages back that a converter turned by itself."""
    with open_pdf(source) as document, open_pdf(options["original"]) as original:
        for page, old in zip(document.pages, original.pages):
            page.obj.Rotate = rotation_of(old)
        save(document, output)


# --- text and pictures ---------------------------------------------------------------------------------------------------
ARABIC = re.compile(r"[\u0590-\u08ff\ufb1d-\ufefc]")


def color_of(value, fallback="#6b7280"):
    text = str(value or fallback).lstrip("#")
    if not re.fullmatch(r"[0-9a-fA-F]{6}", text):
        text = fallback.lstrip("#")
    return [int(text[index:index + 2], 16) / 255 for index in (0, 2, 4)]


def written(runs, size, x, baseline, fonts):
    """Shaped words as drawing commands. Letters on one height are shown together, so that the words can be found and copied."""
    commands = []
    for key, font, glyphs, _ in runs:
        fonts["/" + key] = font.resource
        row, height, pen = [], None, 0.0
        close = lambda: commands.append(" ".join(row) + "] TJ ET") if row else None
        for gid, original, position, _ in glyphs:
            at, lift = x + position.x_offset * size / font.upem, position.y_offset
            if lift != height:
                close()
                row, height, pen = [f"BT /{key} {numbers((size,))} Tf 1 0 0 1 {numbers((at, baseline + lift * size / font.upem))} Tm ["], lift, at
            elif abs(at - pen) > size / 1000:
                row.append(numbers(((pen - at) * 1000 / size,)))
                pen = at
            row.append(f"<{font.cid(gid, original):04X}>")
            pen += font.font["hmtx"][font.order[gid]][0] * size / font.upem
            x += position.x_advance * size / font.upem
        close()
    return commands


def text(source, output, options):
    from baglib_marks import TextAppearances
    lines = [line for line in re.split(r"\r\n|\r|\n|\\n", str(options.get("text", ""))) if line.strip()]
    if not lines:
        raise ToolError("invalid-request")
    size = min(400.0, max(4.0, float(options.get("fontSize", 40))))
    angle = float(options.get("rotation", 0))
    opacity = min(1.0, max(0.02, float(options.get("opacity", 0.5))))
    color = numbers(color_of(options.get("customColor")))
    tile = options.get("tile") is True
    with open_pdf(source, True) as document:
        writer = TextAppearances(document)
        shaped = []
        for line in lines:
            rtl = bool(ARABIC.search(line))
            runs = writer.shaped(line, rtl)
            if any(gid == 0 for _, _, glyphs, _ in runs for gid, original, _, _ in glyphs if original.strip()):
                raise ToolError("unsupported")
            shaped.append((line, runs))
        ascent = max(font.font["hhea"].ascent / font.upem for font in writer.fonts.values())
        descent = max(-font.font["hhea"].descent / font.upem for font in writer.fonts.values())
        leading = ascent + descent
        plain_width = max(writer.width(runs, 1) for _, runs in shaped)
        plain_height = leading * len(shaped)
        fonts = {}
        ops = [f"{color} rg"]
        baseline = plain_height - ascent
        for line, runs in shaped:
            x = (plain_width - writer.width(runs, 1)) / 2
            ops.append(f"/Span << /ActualText <{(chr(0xFEFF) + line).encode('utf-16-be').hex().upper()}> >> BDC")
            ops.extend(written(runs, 1, x, baseline, fonts))
            ops.append("EMC")
            baseline -= leading
        label = document.make_indirect(pikepdf.Stream(document, "\n".join(ops).encode()))
        label.Type, label.Subtype = Name.XObject, Name.Form
        label.BBox = Array([-0.1, -0.2, plain_width + 0.1, plain_height + 0.2])
        label.Resources = Dictionary(Font=Dictionary(fonts))
        writer.finish()
        state = document.make_indirect(Dictionary(Type=Name.ExtGState, ca=opacity, CA=opacity))
        cos, sin = math.cos(math.radians(angle)), math.sin(math.radians(angle))
        for number in chosen_pages(options.get("pageNumbers"), len(document.pages)):
            page = document.pages[number - 1]
            seen = Seen(page)
            # A label wider than the page would lose its first and last letters, so it is made to fit.
            own = size
            span = (abs(cos) * plain_width + abs(sin) * plain_height, abs(sin) * plain_width + abs(cos) * plain_height)
            own = min(own, seen.width * 0.94 / span[0], seen.height * 0.94 / span[1])
            wide, high = span[0] * own, span[1] * own
            centers = []
            if tile:
                step_x, step_y = wide + float(options.get("widthSpacer", 50)), high + float(options.get("heightSpacer", 50))
                step_x, step_y = max(step_x, 20.0), max(step_y, 20.0)
                columns, rows = max(1, math.ceil(seen.width / step_x)), max(1, math.ceil(seen.height / step_y))
                if columns * rows > 2000:
                    raise ToolError("invalid-request")
                for row in range(rows):
                    for column in range(columns):
                        centers.append((seen.width / 2 + (column - (columns - 1) / 2) * step_x, seen.height / 2 + (row - (rows - 1) / 2) * step_y))
            else:
                x, y = options.get("overrideX"), options.get("overrideY")
                if x is not None and y is not None and float(x) >= 0 and float(y) >= 0:
                    centers.append((float(x) + wide / 2, float(y) + high / 2))
                else:
                    share = {"small": 0.02, "medium": 0.035, "large": 0.05, "x-large": 0.075}.get(str(options.get("customMargin", "medium")), 0.035)
                    margin = share * (seen.width + seen.height) / 2
                    place = min(9, max(1, int(options.get("position", 5)))) - 1
                    across, down = place % 3, place // 3
                    centers.append(((margin + wide / 2, seen.width / 2, seen.width - margin - wide / 2)[across],
                                    (seen.height - margin - high / 2, seen.height / 2, margin + high / 2)[down]))
            commands = [f"q {numbers(seen.matrix)} cm /BagLibFade gs"]
            for cx, cy in centers:
                a, b, c, d = own * cos, own * sin, -own * sin, own * cos
                e = cx - (a * plain_width + c * plain_height) / 2
                f = cy - (b * plain_width + d * plain_height) / 2
                commands.append(f"q {numbers((a, b, c, d, e, f))} cm /BagLibLabel Do Q")
            commands.append("Q")
            draw(document, page, "\n".join(commands), {"/XObject": {"/BagLibLabel": label}, "/ExtGState": {"/BagLibFade": state}})
        save(document, output)


def in_reading_order(runs, size, x, baseline, fonts):
    """Shaped words as drawing commands, letter after letter as they are read: Arabic sentences are then copied whole."""
    commands = []
    for key, font, glyphs, offset in runs:
        fonts["/" + key] = font.resource
        for gid, original, position, cluster in glyphs:
            at = (x + position.x_offset * size / font.upem, baseline + position.y_offset * size / font.upem)
            commands.append((offset + cluster, position.x_advance == 0, f"BT /{key} {numbers((size,))} Tf 1 0 0 1 {numbers(at)} Tm <{font.cid(gid, original):04X}> Tj ET"))
            x += position.x_advance * size / font.upem
    return [command for _, _, command in sorted(commands, key=lambda item: item[:2])]


def write(source, output, options):
    """Words written in a box on the page, wrapped at its width, each paragraph in the direction of its first letter."""
    from baglib_marks import TextAppearances
    with open_pdf(source, True) as document:
        writer = TextAppearances(document)
        drawings = []
        for edit in options.get("edits") or []:
            words = str(edit.get("text", "")).replace("\r\n", "\n").replace("\r", "\n").replace("\t", "    ").strip("\n")
            number = int(edit.get("page", 1))
            if not words.strip() or not 1 <= number <= len(document.pages):
                raise ToolError("invalid-request")
            page = document.pages[number - 1]
            seen = Seen(page)
            size = min(144.0, max(5.0, float(edit.get("fontSize") or 12)))
            box = edit.get("rect")
            if box:
                left, top, right, bottom = max(0.0, box[0]), max(0.0, box[1]), min(seen.width, box[2]), min(seen.height, box[3])
            else:
                left, top, right, bottom = seen.width * 0.08, seen.height * 0.06, seen.width * 0.92, seen.height * 0.96
            # So much as one letter must fit in the box.
            if right - left < size or bottom <= top:
                raise ToolError("text-does-not-fit")
            lines = []
            for paragraph in words.split("\n"):
                strong = next((unicodedata.bidirectional(letter) for letter in paragraph if unicodedata.bidirectional(letter) in ("L", "R", "AL")), None)
                chosen = edit.get("direction")
                rtl = chosen == "rtl" if chosen in ("rtl", "ltr") else strong in ("R", "AL")
                for line in writer.lines(paragraph, rtl, right - left, size):
                    line = line.strip()
                    runs = writer.shaped(line, rtl) if line else []
                    if any(gid == 0 and original.strip() for _, _, glyphs, _ in runs for gid, original, _, _ in glyphs):
                        raise ToolError("letters-missing")
                    lines.append((line, rtl, runs))
            shapes = [font for _, _, runs in lines for _, font, _, _ in runs]
            ascent = max(font.font["hhea"].ascent / font.upem for font in shapes) * size
            descent = max(-font.font["hhea"].descent / font.upem for font in shapes) * size
            if (ascent + descent) * len(lines) > bottom - top + size * 0.5:
                raise ToolError("text-does-not-fit")
            fonts, ops, baseline = {}, [f"{numbers(color_of(edit.get('color'), '#111111'))} rg"], seen.height - top - ascent
            for line, rtl, runs in lines:
                room = right - left - writer.width(runs, size)
                side = edit.get("alignment")
                x = left + (room / 2 if side == "center" else room if (side == "end") != rtl else 0)
                if line:
                    ops.append(f"/Span << /ActualText <{(chr(0xFEFF) + line).encode('utf-16-be').hex().upper()}> >> BDC")
                    ops.extend(in_reading_order(runs, size, x, baseline, fonts))
                    ops.append("EMC")
                baseline -= ascent + descent
            drawings.append((page, seen, ops, fonts))
        if not drawings:
            raise ToolError("invalid-request")
        writer.finish()
        for page, seen, ops, fonts in drawings:
            form = document.make_indirect(pikepdf.Stream(document, "\n".join(ops).encode()))
            form.Type, form.Subtype = Name.XObject, Name.Form
            form.BBox = Array([0, 0, seen.width, seen.height])
            form.Resources = Dictionary(Font=Dictionary(fonts))
            draw(document, page, f"q {numbers(seen.matrix)} cm /BagLibWriting Do Q", {"/XObject": {"/BagLibWriting": form}})
        save(document, output)


def image(source, output, options):
    from PIL import Image, ImageOps
    with Image.open(options["image"]) as opened:
        picture = ImageOps.exif_transpose(opened)
        has_alpha = "A" in picture.getbands() or "transparency" in picture.info
        rgba = picture.convert("RGBA")
    with open_pdf(source, True) as document:
        stream = pikepdf.Stream(document, rgba.convert("RGB").tobytes())
        stream.update(Dictionary(Type=Name.XObject, Subtype=Name.Image, Width=rgba.width, Height=rgba.height, ColorSpace=Name.DeviceRGB, BitsPerComponent=8))
        if has_alpha:
            mask = pikepdf.Stream(document, rgba.getchannel("A").tobytes())
            mask.update(Dictionary(Type=Name.XObject, Subtype=Name.Image, Width=rgba.width, Height=rgba.height, ColorSpace=Name.DeviceGray, BitsPerComponent=8))
            stream.SMask = document.make_indirect(mask)
        placed = document.make_indirect(stream)
        total = len(document.pages)
        wanted = chosen_pages("all" if str(options.get("everyPage", "false")).lower() == "true" else options.get("page", 1), total)
        if not wanted:
            raise ToolError("invalid-request")
        for number in wanted:
            page = document.pages[number - 1]
            seen = Seen(page)
            x, y = max(0.0, float(options.get("x", 0))), max(0.0, float(options.get("y", 0)))
            box = options.get("rect")
            if box:
                # A box drawn on the page as shown, from its top left corner.
                x, y, room = max(0.0, box[0]), max(0.0, seen.height - box[3]), (box[2] - box[0], box[3] - box[1])
            else:
                room = (float(options.get("width") or rgba.width), float(options.get("height") or rgba.height))
            if x >= seen.width or y >= seen.height:
                raise ToolError("invalid-request")
            # As large as the box drawn for it, or its own size; never past the edge, never stretched.
            room = (min(room[0], seen.width - x), min(room[1], seen.height - y))
            scale = min(room[0] / rgba.width, room[1] / rgba.height)
            if box:
                x, y = x + (room[0] - rgba.width * scale) / 2, y + (room[1] - rgba.height * scale) / 2
            draw(document, page, f"q {numbers(seen.matrix)} cm {numbers((rgba.width * scale, 0, 0, rgba.height * scale, x, y))} cm /BagLibPicture Do Q", {"/XObject": {"/BagLibPicture": placed}})
        save(document, output, compress_streams=True)


def overlay(source, output, options):
    with open_pdf(source, True) as document, pikepdf.open(options["overlay"]) as drawn:
        for page, sheet in zip(document.pages, drawn.pages):
            if not sheet.obj.Contents.read_bytes().strip():
                continue
            form = document.copy_foreign(sheet.as_form_xobject())
            draw(document, page, f"q {numbers(Seen(page).matrix)} cm /BagLibDrawing Do Q", {"/XObject": {"/BagLibDrawing": form}})
        save(document, output)


# --- new words for old ------------------------------------------------------------------------------------------------------
def spelled(font, words, near=0):
    """The words in the book's own type: codes and widths, or nothing when a letter is missing from the file.
    One type can hold two sets of letters, such as small capitals; `near` is a code of the set to use."""
    if "/ToUnicode" not in font:
        return None
    try:
        table = font.ToUnicode.read_bytes().decode("latin-1")
    except pikepdf.PdfError:
        return None
    codes, wide = {}, font.get("/Subtype") == "/Type0"
    letters = lambda value: bytes.fromhex(value if len(value) % 4 == 0 else value.zfill(4)).decode("utf-16-be", "replace")
    for block in re.findall(r"beginbfchar(.*?)endbfchar", table, re.S):
        for code, value in re.findall(r"<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>", block):
            codes.setdefault(letters(value), []).append(int(code, 16))
    for block in re.findall(r"beginbfrange(.*?)endbfrange", table, re.S):
        for low, high, value in re.findall(r"<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>", block):
            for step in range(min(int(high, 16) - int(low, 16) + 1, 256)):
                codes.setdefault(chr(int(value, 16) + step) if len(value) <= 4 else "", []).append(int(low, 16) + step)
    if any(char not in codes for char in words):
        return None
    chosen = [min(codes[char], key=lambda code: abs(code - near)) for char in words]
    kind = Type(font)
    if not kind.known or not wide and any(not kind.widths.get(code) for code in chosen):
        return None
    sizes = [kind.width(code) for code in chosen]
    return "".join(f"{code:04X}" if wide else f"{code:02X}" for code in chosen), sum(sizes)


class Type:
    """What one font of the book says about its codes: how long they are and how far each one moves."""

    def __init__(self, font):
        self.font, self.known, self.wide = font, False, font.get("/Subtype") == "/Type0"
        self.widths, self.rest, self.unit = {}, 0.0, 0.001
        if self.wide:
            if font.get("/Encoding") not in ("/Identity-H",):
                return
            base = font.DescendantFonts[0]
            table = list(base.get("/W", []))
            while table:
                start, after = int(table.pop(0)), table.pop(0)
                if isinstance(after, Array):
                    self.widths.update({start + step: float(value) for step, value in enumerate(after)})
                else:
                    value = float(table.pop(0))
                    self.widths.update({code: value for code in range(start, min(int(after), start + 70000) + 1)})
            self.rest = float(base.get("/DW", 1000))
        else:
            listed = font.get("/Widths")
            if listed is None:
                return
            first = int(font.get("/FirstChar", 0))
            self.widths = {first + step: float(value) for step, value in enumerate(listed)}
            described = font.get("/FontDescriptor")
            self.rest = float(described.get("/MissingWidth", 0)) if described is not None else 0.0
            if font.get("/Subtype") == "/Type3":
                self.unit = float(font.FontMatrix[0])
        self.known = True

    def codes(self, data):
        return [(data[at:at + 2], int.from_bytes(data[at:at + 2], "big")) for at in range(0, len(data), 2)] if self.wide else [(bytes([code]), code) for code in data]

    def width(self, code):
        return self.widths.get(code, self.rest) * self.unit


def times(a, b):
    return (a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5])


WHOLE = (1.0, 0.0, 0.0, 1.0, 0.0, 0.0)


class Eraser:
    """Takes single letters out of a page's own text and leaves every other letter where it was."""

    def __init__(self, document, places):
        self.document, self.places, self.types = document, places, {}
        self.found = [None] * len(places)

    def at(self, x, y):
        for index, (x0, y0, x1, y1) in enumerate(self.places):
            if x0 <= x <= x1 and y0 <= y <= y1:
                return index
        return None

    def meet(self, kind, code, whole, words):
        """Every drawn sign on the way: its font and code, where it stands, and the spans that say what it reads as."""

    def pass_by(self):
        """Called for words that cannot be followed, because their font does not say how wide its letters are."""

    def type_of(self, resources, name):
        font = (resources.get("/Font") or Dictionary()).get(str(name)) if resources is not None else None
        if font is None:
            return None
        key = font.objgen if font.is_indirect else id(font)
        if key not in self.types or key[0:1] == (0,):
            self.types[key] = Type(font)
        return self.types[key]

    def run(self, holder, resources, matrix, depth=0):
        """The new drawing commands of a page or a form, or nothing when no letter of it was taken out."""
        state = dict(ctm=matrix, type=None, size=0.0, space=0.0, word=0.0, stretch=1.0, lead=0.0, rise=0.0)
        kept, place, line, changed, made, spans = [], WHOLE, WHOLE, False, [], []

        def show(pieces):
            nonlocal place, changed
            kind, size_ = state["type"], state["size"]
            out, taken = [], False
            for piece in pieces:
                if not isinstance(piece, (pikepdf.String, bytes)):
                    place = times((1, 0, 0, 1, -float(piece) / 1000 * size_ * state["stretch"], 0), place)
                    out.append(piece)
                    continue
                data = bytes(piece)
                if kind is None or not kind.known:
                    self.pass_by()
                    return None
                held = b""
                for raw, code in kind.codes(data):
                    step = kind.width(code) * size_ + state["space"] + (state["word"] if raw == b" " else 0)
                    whole = times((size_ * state["stretch"], 0, 0, size_, 0, state["rise"]), times(place, state["ctm"]))
                    self.meet(kind, code, whole, [kept[span][0][1] for span in spans if span is not None])
                    middle = kind.width(code) / 2
                    index = self.at(middle * whole[0] + 0.25 * whole[2] + whole[4], middle * whole[1] + 0.25 * whole[3] + whole[5])
                    if index is None:
                        held += raw
                    else:
                        taken = True
                        if held:
                            out.append(pikepdf.String(held))
                            held = b""
                        out.append(-step * 1000 / size_ if size_ else 0)
                        first = self.found[index]
                        if first is not None:
                            first["codes"].append(code)
                        else:
                            self.found[index] = dict(font=kind.font, size=math.hypot(whole[2], whole[3]), origin=(whole[4], whole[5]), codes=[code], upright=abs(whole[1]) < 1e-3 * abs(whole[0] or 1))
                    place = times((1, 0, 0, 1, step * state["stretch"], 0), place)
                if held:
                    out.append(pikepdf.String(held))
            if taken:
                changed = True
                for span in spans:
                    if span is not None and "/ActualText" in kept[span][0][1] if span is not None and len(kept[span][0]) > 1 and isinstance(kept[span][0][1], Dictionary) else False:
                        words = Dictionary({key: value for key, value in kept[span][0][1].items() if key != "/ActualText"})
                        kept[span] = ([kept[span][0][0], words], kept[span][1])
            return out if taken else None

        for item in pikepdf.parse_content_stream(holder):
            operands, name = list(item.operands), str(item.operator)
            if name == "INLINE IMAGE":
                kept.append(item)
                continue
            if name == "q":
                made.append(dict(state))
            elif name == "Q" and made:
                state = made.pop()
            elif name == "cm":
                state["ctm"] = times([float(value) for value in operands], state["ctm"])
            elif name == "BT":
                place = line = WHOLE
            elif name == "Tf":
                state["type"], state["size"] = self.type_of(resources, operands[0]), float(operands[1])
            elif name in ("Tc", "Tw", "TL", "Ts"):
                state[{"Tc": "space", "Tw": "word", "TL": "lead", "Ts": "rise"}[name]] = float(operands[0])
            elif name == "Tz":
                state["stretch"] = float(operands[0]) / 100
            elif name in ("Td", "TD"):
                if name == "TD":
                    state["lead"] = -float(operands[1])
                place = line = times((1, 0, 0, 1, float(operands[0]), float(operands[1])), line)
            elif name == "Tm":
                place = line = tuple(float(value) for value in operands)
            elif name == "T*":
                place = line = times((1, 0, 0, 1, 0, -state["lead"]), line)
            elif name in ("BDC", "BMC"):
                spans.append(len(kept) if name == "BDC" else None)
            elif name == "EMC" and spans:
                spans.pop()
            elif name in ("Tj", "TJ", "'", '"'):
                before = []
                if name in ("'", '"'):
                    if name == '"':
                        state["word"], state["space"] = float(operands[0]), float(operands[1])
                        before = [([operands[0]], pikepdf.Operator("Tw")), ([operands[1]], pikepdf.Operator("Tc"))]
                    place = line = times((1, 0, 0, 1, 0, -state["lead"]), line)
                    before.append(([], pikepdf.Operator("T*")))
                shown = show(list(operands[0]) if name == "TJ" else [operands[-1]])
                if shown is not None:
                    kept.extend(before)
                    kept.append(([Array(shown)], pikepdf.Operator("TJ")))
                    continue
            elif name == "Do" and depth < 6 and resources is not None:
                form = (resources.get("/XObject") or Dictionary()).get(str(operands[0]))
                if form is not None and form.get("/Subtype") == "/Form":
                    inner = times([float(value) for value in form.get("/Matrix", Array(WHOLE))], state["ctm"])
                    drawn = self.run(form, form.get("/Resources", resources), inner, depth + 1)
                    if drawn is not None:
                        # Other pages may show the same form, so this page gets a copy of its own.
                        own = pikepdf.Stream(self.document, drawn)
                        for key, value in form.items():
                            if key not in ("/Length", "/Filter", "/DecodeParms"):
                                own[key] = value
                        listed = Dictionary(resources.XObject)
                        fresh = f"/BagLibForm{len(listed)}"
                        while fresh in listed:
                            fresh += "x"
                        listed[fresh] = self.document.make_indirect(own)
                        resources.XObject = listed
                        kept.append(([Name(fresh)], pikepdf.Operator("Do")))
                        changed = True
                        continue
            kept.append((operands, item.operator))
        return pikepdf.unparse_content_stream(kept) if changed else None


def erase(document, number, places):
    """Takes the letters inside the places out of the page. Places are in the page's own measures."""
    page = document.pages[number - 1]
    eraser = Eraser(document, places)
    own = page.obj.get("/Resources")
    if own is None:
        node = page.obj
        while own is None and "/Parent" in node:
            node = node.Parent
            own = node.get("/Resources")
    own = Dictionary(own) if own is not None else Dictionary()
    drawn = eraser.run(page, own, WHOLE)
    if drawn is not None:
        page.obj.Contents = document.make_indirect(pikepdf.Stream(document, drawn))
        page.obj.Resources = own
    return eraser.found


PAGE_NUMBER = re.compile(rb"\s*Q\s+(BT\s+/\S+ ([\d.]+) Tf\s+/DeviceRGB cs\s+)([\d. ]+?)( sc\s+)(-?[\d.]+) (-?[\d.]+)( Td\s+(.+?) Tj\s+ET)\s*", re.S)
MARGIN_SHARES = {"small": 0.02, "medium": 0.035, "large": 0.05, "x-large": 0.075}


def number(source, output, options):
    """Puts the engine's page numbers where a reader sees that place. The engine counts from the whole sheet as it is
    stored, so on a turned page its number lies on a side edge, and on a cropped one it can fall in the hidden margin.
    A black number becomes white where the page behind it is dark."""
    import pypdfium2
    share = MARGIN_SHARES.get(str(options.get("customMargin", "medium")), MARGIN_SHARES["medium"])
    place = min(9, max(1, int(options.get("position", 8)))) - 1
    starts = lambda wide, high: ((share * wide, wide / 2, wide - share * wide)[place % 3], (high - share * high, high / 2, share * high)[place // 3])
    rendered = pypdfium2.PdfDocument(source, password=os.environ.get("BAGLIB_PDF_PASSWORD") or None)
    with open_pdf(source, True) as document:
        for index, page in enumerate(document.pages):
            contents = page.obj.get("/Contents")
            last = contents[-1] if isinstance(contents, Array) and len(contents) else contents
            found = PAGE_NUMBER.fullmatch(last.read_bytes()) if isinstance(last, pikepdf.Stream) else None
            if not found:
                continue
            opening, size, color, painted, x, y, shown, label = found.groups()
            left, bottom, right, top = (float(value) for value in page.mediabox)
            seen = Seen(page)
            stored, wanted = starts(right - left, top - bottom), starts(seen.width, seen.height)
            x, y, size = float(x) - left - stored[0] + wanted[0], float(y) - bottom - stored[1] + wanted[1], float(size)
            if options.get("black") and color.split() == [b"0", b"0", b"0"]:
                around = [max(0, edge) for edge in (x, y - size * 0.25, seen.width - x - size * 0.6 * max(1, len(label) - 2), seen.height - y - size)]
                shades = rendered[index].render(scale=1, crop=around).to_pil().convert("L")
                # A number already standing there is well under half of the place.
                if sum(shades.histogram()[:100]) > shades.width * shades.height * 0.6:
                    color = b"1 1 1"
            last.write(b"Q\nq " + numbers(seen.matrix).encode() + b" cm\n" + opening + color + painted + numbers((x, y)).encode() + shown + b"\nQ\n")
        save(document, output)


def words(source, output, options):
    """Takes the old words out of the book and writes the new ones in their place.
    Items: {place: [page, left, top, right, bottom] as shown, text, free}; an empty text only takes away, and a free one
    may run past its place, as at the end of a line."""
    import pypdfium2
    from baglib_marks import TextAppearances
    key = os.environ.get("BAGLIB_PDF_PASSWORD") or None
    between = Path(output).with_name("erased.pdf")
    pages = {}
    for item in options["items"]:
        pages.setdefault(item["place"][0], []).append(item)

    def look(rendered, item):
        number, left, top, right, bottom = item["place"]
        if look.last[0] != (id(rendered), number):
            look.last = ((id(rendered), number), rendered[number - 1].render(scale=3).to_pil().convert("RGB"))
        picture = look.last[1]
        area = picture.crop((max(0, int(left * 3)), max(0, int(top * 3)), min(picture.width, int(right * 3) + 1), min(picture.height, int(bottom * 3) + 1)))
        counted = sorted(area.getcolors(area.width * area.height), reverse=True)
        paper = counted[0][1]
        far = lambda color: sum(abs(a - b) for a, b in zip(color, paper))
        ink = max((color for count, color in counted if count > 1), key=far, default=(0, 0, 0))
        return paper, ink, sum(count for count, color in counted if far(color) > 150)
    look.last = (None, None)

    def goes_on(item):
        """Whether the old word was the beginning of a longer one, as in "pattern" and "patterns"."""
        number, _, top, right, bottom = item["place"]
        if goes_on.last[0] != number:
            goes_on.last = (number, before[number - 1].get_textpage())
        seen = Seen(document.pages[number - 1])
        a, b, c, d, e, f = seen.matrix
        u, v = right + (bottom - top) * 0.2, seen.height - (top + bottom) / 2
        at = goes_on.last[1].get_index(a * u + c * v + e, b * u + d * v + f, 1.5, 3)
        return at is not None and goes_on.last[1].get_text_range(at, 1).isalpha()
    goes_on.last = (None, None)

    before = pypdfium2.PdfDocument(source, password=key)
    looks = {id(item): look(before, item) for items in pages.values() for item in items}
    with open_pdf(source, True) as document:
        taken = {}
        for number, items in pages.items():
            seen = Seen(document.pages[number - 1])
            places = [seen.rect(left, seen.height - bottom, right - left, bottom - top) for _, left, top, right, bottom in (item["place"] for item in items)]
            for item, first in zip(items, erase(document, number, places)):
                taken[id(item)] = first
        document.save(between, encryption=bool(document.is_encrypted))
        after = pypdfium2.PdfDocument(str(between), password=key)
        writer, count = TextAppearances(document), 0
        for number, items in pages.items():
            page = document.pages[number - 1]
            seen = Seen(page)
            a, b, c, d, e, f = seen.matrix
            for item in items:
                _, left, top, right, bottom = item["place"]
                paper, ink, dark = looks[id(item)]
                first, commands, fonts = taken[id(item)], [f"q {numbers(seen.matrix)} cm"], {}
                # A word in a scanned picture, or in type nobody can read, is still there: paper goes over it.
                if look(after, item)[2] > dark * 0.4:
                    commands.append(f"{numbers([value / 255 for value in paper])} rg {numbers((left, seen.height - bottom, right - left, bottom - top))} re f")
                if item["text"]:
                    commands.append(f"{numbers([value / 255 for value in ink])} rg")
                    room, height = right - left, bottom - top
                    baseline, size_ = seen.height - bottom + height * 0.25, height * 0.8
                    if first and seen.turn == 0 and first["upright"]:
                        baseline, size_ = first["origin"][1] - seen.y0, first["size"]
                    own = spelled(first["font"], item["text"], sorted(first["codes"])[len(first["codes"]) // 2]) if first and not ARABIC.search(item["text"]) else None
                    if own:
                        # The same type; squeezed a little when the new words are longer than the old.
                        wide = own[1] * size_
                        squeeze = min(1.08, room / wide) if wide and not item.get("free") else 1.0
                        size_, stretch = (size_ * max(squeeze / 0.8, 0.5), 80) if squeeze < 0.8 else (size_, squeeze * 100)
                        # Room left over goes where it is not seen: before a word that goes on, after any other.
                        start = right - own[1] * size_ * stretch / 100 if not item.get("free") and goes_on(item) else left
                        fonts["/BagLibOwn"] = first["font"]
                        commands.append(f"BT /BagLibOwn {numbers((size_,))} Tf {numbers((stretch,))} Tz 1 0 0 1 {numbers((start, baseline))} Tm <{own[0]}> Tj ET")
                    else:
                        rtl = bool(ARABIC.search(item["text"]))
                        runs = writer.shaped(item["text"], rtl)
                        if any(gid == 0 for _, _, glyphs, _ in runs for gid, char, _, _ in glyphs if char.strip()):
                            raise ToolError("unsupported")
                        size_ = size_ if item.get("free") else min(size_, room / max(writer.width(runs, 1), 0.01))
                        x = right - writer.width(runs, size_) if rtl else left
                        commands.extend((in_reading_order if rtl else written)(runs, size_, x, baseline, fonts))
                commands.append("Q")
                if len(commands) == 2:
                    continue
                # Each place gets its own names, since one page can hold several of the book's types.
                count += 1
                joined, named = "\n".join(commands), {}
                for name, value in fonts.items():
                    joined = joined.replace(f"{name} ", f"{name}{count} ")
                    named[f"{name}{count}"] = value
                draw(document, page, joined, {"/Font": named})
        writer.finish()
        save(document, output)


def cover(source, output, options):
    """Takes the words at the places out of the pages and lays a box over each. With "find", tells instead on which pages
    something can still be seen there afterwards, as on a scan: those cannot be covered this way."""
    import numpy
    import pypdfium2
    pages = {}
    for item in options["items"]:
        pages.setdefault(item["place"][0], []).append(item["place"][1:])
    ink = color_of(options.get("color"), "#000000")
    with open_pdf(source, True) as document:
        for number, boxes in pages.items():
            page = document.pages[number - 1]
            seen = Seen(page)
            shown = [(left, seen.height - bottom, right - left, bottom - top) for left, top, right, bottom in boxes]
            erase(document, number, [seen.rect(*box) for box in shown])
            if not options.get("find"):
                drawn = "\n".join(f"{numbers(box)} re f" for box in shown)
                draw(document, page, f"q {numbers(seen.matrix)} cm {numbers(ink)} rg\n{drawn}\nQ", {})
        if not options.get("find"):
            return save(document, output)
        between = Path(output).with_name("covered.pdf")
        document.save(between, encryption=bool(document.is_encrypted))
    rendered, left_over = pypdfium2.PdfDocument(str(between), password=os.environ.get("BAGLIB_PDF_PASSWORD") or None), []
    for number, boxes in pages.items():
        picture = rendered[number - 1].render(scale=3).to_numpy()[:, :, :3]
        for left, top, right, bottom in boxes:
            # The outermost points belong to the neighbours; the box covers them, but no word is there.
            area = picture[max(0, int(top * 3) + 3):int(bottom * 3) - 2, max(0, int(left * 3) + 3):int(right * 3) - 2].astype(int)
            # A few dark dots are the edge of a neighbour, such as a hyphen; the smallest letter leaves many more.
            if area.size and (numpy.abs(area - numpy.median(area.reshape(-1, 3), axis=0)).max(axis=2) > 40).sum() > 6:
                left_over.append(number)
                break
    Path(output).write_text(json.dumps(left_over), encoding="utf-8")


# --- colours ---------------------------------------------------------------------------------------------------------------
SCHEMES = {"WHITE_TEXT_ON_BLACK": ("#000000", "#ffffff"), "BLACK_TEXT_ON_WHITE": ("#ffffff", "#000000"), "YELLOW_TEXT_ON_BLACK": ("#000000", "#ffff00"), "GREEN_TEXT_ON_BLACK": ("#000000", "#00ff00")}


def colors(source, output, options):
    """Lays tinted sheets over the page whose blending turns ink into one colour and paper into another."""
    mode = options.get("replaceAndInvertOption", "HIGH_CONTRAST_COLOR")
    if mode == "FULL_INVERSION":
        layers = [("Difference", [1, 1, 1])]
    elif mode == "GRAYSCALE":
        layers = [("Color", [0.5, 0.5, 0.5])]
    else:
        paper, ink = (options.get("backGroundColor"), options.get("textColor")) if mode == "CUSTOM_COLOR" else SCHEMES.get(options.get("highContrastColorCombination"), SCHEMES["WHITE_TEXT_ON_BLACK"])
        paper, ink = color_of(paper, "#ffffff"), color_of(ink, "#000000")
        turned = [1.0 if p < i else 0.0 for p, i in zip(paper, ink)]
        low, high = [min(p, i) for p, i in zip(paper, ink)], [max(p, i) for p, i in zip(paper, ink)]
        layers = [("Color", [0.5, 0.5, 0.5]), ("Difference", turned),
                  ("Multiply", [(h - l) / (1 - l) if l < 1 else 0 for l, h in zip(low, high)]), ("Screen", low)]
    with open_pdf(source, True) as document:
        states = {f"/BagLibBlend{index}": document.make_indirect(Dictionary(Type=Name.ExtGState, BM=Name("/" + blend), ca=1, CA=1)) for index, (blend, _) in enumerate(layers)}
        for page in document.pages:
            x0, y0, x1, y1 = visible_box(page)
            sheet = f"{numbers((x0, y0, x1 - x0, y1 - y0))} re f"
            commands = "\n".join(f"q /BagLibBlend{index} gs {numbers(color)} rg {sheet} Q" for index, (_, color) in enumerate(layers))
            draw(document, page, commands, {"/ExtGState": states}, behind=f"q 1 1 1 rg {sheet} Q")
            page.obj.Group = Dictionary(Type=Name.Group, S=Name.Transparency, CS=Name.DeviceRGB, I=True)
        save(document, output)


# --- splitting and joining ---------------------------------------------------------------------------------------------------
def part(document, first, last):
    with pikepdf.new() as made:
        made.pages.extend(document.pages[first:last])
        for key in ("/ViewerPreferences", "/PageLayout", "/Lang"):
            if key in document.Root:
                held = document.Root[key]
                made.Root[key] = made.copy_foreign(held if held.is_indirect else document.make_indirect(held)) if isinstance(held, (Dictionary, Array, pikepdf.Stream)) else held
        made.remove_unreferenced_resources()
        data = io.BytesIO()
        made.save(data, object_stream_mode=pikepdf.ObjectStreamMode.generate)
        return data.getvalue()


def size(source, output, options):
    match = re.fullmatch(r"\s*(\d+(?:\.\d+)?)\s*(KB|MB|GB|B)?\s*", str(options.get("splitValue", "")), re.I)
    if not match or float(match[1]) <= 0:
        raise ToolError("invalid-request")
    limit = float(match[1]) * {"B": 1, "KB": 1024, "MB": 1024 ** 2, "GB": 1024 ** 3}[(match[2] or "MB").upper()]
    with open_unlocked(source) as document:
        total, first, parts, guess = len(document.pages), 0, [], None
        while first < total:
            # Widen or narrow from the last part's length until one page more would be too big.
            good, good_data, bad = 0, None, total - first + 1
            trial = min(total - first, guess or max(1, round(total * limit / max(1, os.path.getsize(source)))))
            while bad - good > 1:
                data = part(document, first, first + trial)
                if len(data) <= limit:
                    good, good_data = trial, data
                    trial = min(bad - 1, max(good + 1, int(good * limit / len(data))))
                else:
                    bad = trial
                    trial = max(good + 1, min(bad - 1, int(bad * limit / len(data))))
            if not good:
                # One page is over the limit by itself: it still has to go somewhere.
                good, good_data = 1, part(document, first, first + 1)
            parts.append(good_data)
            first += good
            guess = good
    write_parts(output, parts, options.get("name"))


def write_parts(output, parts, name):
    stem = re.sub(r'[\\/:*?"<>|\x00-\x1f]', " ", str(name or "part")).strip() or "part"
    digits = len(str(len(parts)))
    with zipfile.ZipFile(output, "w", zipfile.ZIP_STORED) as archive:
        for index, data in enumerate(parts, 1):
            archive.writestr(f"{stem} - {index:0{digits}d}.pdf", data)


def front(source, output, options):
    level = int(options.get("level", 0))
    with open_pdf(source) as document:
        starts = []

        def walk(items, depth):
            for item in items:
                page = page_of(document, item)
                if page is not None:
                    starts.append(page)
                if depth < level:
                    walk(item.children, depth + 1)
        with document.open_outline(max_depth=50) as outline:
            walk(outline.root, 0)
        if starts and min(starts) > 0:
            Path(output).write_bytes(part(document, 0, min(starts)))


def page_of(document, item):
    target = item.destination
    if target is None and item.action is not None and item.action.get("/S") == "/GoTo":
        target = item.action.get("/D")
    if isinstance(target, (String, Name)) or isinstance(target, str):
        named = document.Root.get("/Names", Dictionary()).get("/Dests")
        try:
            target = pikepdf.NameTree(named)[str(target)] if named is not None and not isinstance(target, Name) else document.Root.get("/Dests", Dictionary()).get(target)
        except KeyError:
            return None
        if isinstance(target, Dictionary):
            target = target.get("/D")
    try:
        return pikepdf.Page(target[0]).index
    except Exception:
        return None


def merge(first, output, options):
    from pikepdf import OutlineItem
    files, titles, listed = [first, *options.get("more", [])], options.get("titles", []), str(options.get("generateToc", "false")).lower() == "true"
    with pikepdf.new() as joined:
        starts = []
        for file in files:
            with open_unlocked(file) as document:
                starts.append((len(joined.pages), outline_of(document)))
                joined.pages.extend(document.pages)
        with joined.open_outline() as outline:
            for index, (start, items) in enumerate(starts):
                own = [copy_item(item, start) for item in items]
                if listed:
                    top = OutlineItem(titles[index] if index < len(titles) else f"{index + 1}", start)
                    top.children.extend(own)
                    outline.root.append(top)
                else:
                    outline.root.extend(own)
        joined.save(output)


def outline_of(document):
    def read(items):
        return [(item.title, page_of(document, item), read(item.children)) for item in items]
    try:
        with document.open_outline(max_depth=20) as outline:
            return read(outline.root)
    except Exception:
        return []


def copy_item(item, start):
    title, page, children = item
    made = pikepdf.OutlineItem(title, None if page is None else start + page)
    made.children.extend(copy_item(child, start) for child in children)
    return made


# --- details, cleaning and notes ---------------------------------------------------------------------------------------------
def details(source, output, options):
    with open_pdf(source, True) as document:
        if str(options.get("deleteAll", "false")).lower() == "true":
            if "/Metadata" in document.Root:
                del document.Root["/Metadata"]
        else:
            with document.open_metadata(set_pikepdf_as_editor=False) as record:
                for key in ("dc:title", "dc:creator", "dc:description", "pdf:Keywords", "dc:subject", "xmp:CreatorTool", "pdf:Producer"):
                    if key in record:
                        del record[key]
                record.load_from_docinfo(document.docinfo, delete_missing=False, raise_failure=False)
        save(document, output)


def is_script(value):
    return isinstance(value, Dictionary) and value.get("/S") == "/JavaScript"


def clean(source, output, options):
    wanted = lambda name: str(options.get(name, "true")).lower() == "true"
    with open_pdf(source, True) as document:
        root = document.Root
        if wanted("removeEmbeddedFiles"):
            for holder in [root, *(page.obj for page in document.pages)]:
                if "/AF" in holder:
                    del holder["/AF"]
            if "/Names" in root and "/EmbeddedFiles" in root.Names:
                del root.Names["/EmbeddedFiles"]
            for page in document.pages:
                if "/Annots" in page.obj:
                    page.obj.Annots = Array([item for item in page.obj.Annots if item.get("/Subtype") != "/FileAttachment"])
        if wanted("removeJavaScript"):
            if "/Names" in root and "/JavaScript" in root.Names:
                del root.Names["/JavaScript"]
            for item in document.objects:
                if isinstance(item, Dictionary):
                    for key in ("/AA", "/OpenAction", "/A", "/Next"):
                        value = item.get(key)
                        if key == "/AA" and isinstance(value, Dictionary) and any(is_script(value[name]) for name in list(value.keys())) or is_script(value):
                            del item[key]
        if str(options.get("removeMetadata", "false")).lower() == "true" and "/Info" in document.trailer:
            del document.trailer["/Info"]
        if str(options.get("removeXMPMetadata", "false")).lower() == "true" and "/Metadata" in root:
            del root["/Metadata"]
        save(document, output)


def notes(source, output, options):
    """`source` is the engine's result; the file it was made from still has the notes."""
    with open_pdf(source) as document, open_pdf(options["original"]) as original:
        if len(document.pages) == len(original.pages):
            for page, before in zip(document.pages, original.pages):
                if "/Annots" in before.obj and len(before.obj.Annots) and not len(page.obj.get("/Annots", Array())):
                    held = []
                    for item in before.obj.Annots:
                        if not item.is_indirect:
                            item = original.make_indirect(item)
                        # Notes point back at their page, which must not bring the old page along.
                        for key in ("/P", "/Parent", "/Popup", "/IRT", "/Dest", "/A"):
                            if key in item and not (key == "/A" and item.A.get("/S") == "/URI"):
                                del item[key]
                        if item.get("/Subtype") not in ("/Widget", "/Popup"):
                            held.append(document.copy_foreign(item))
                    if held:
                        page.obj.Annots = Array(held)
        save(document, output)


def web(source, output):
    with open_pdf(source) as document:
        save(document, output, linearize=True)


# --- telling -------------------------------------------------------------------------------------------------------------------
def readable(value):
    """Old Windows programs wrote Arabic titles in their own alphabet, which reads as accented Latin letters."""
    words = str(value or "").strip()
    accented = sum(0xC0 <= ord(char) <= 0xFF for char in words)
    if accented >= 3 and all(ord(char) < 0x2200 for char in words):
        try:
            arabic = words.encode("cp1252").decode("cp1256")
            if sum("\u0600" <= char <= "\u06ff" for char in arabic) >= accented * 0.8:
                return arabic
        except (UnicodeEncodeError, UnicodeDecodeError):
            pass
    return words


def moment(value):
    match = re.match(r"(?:D:)?(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?", str(value or ""))
    if not match:
        return None
    year, month, day, hour, minute = (int(item) if item else None for item in match.groups())
    return f"{year:04d}-{month or 1:02d}-{day or 1:02d}" + (f" {hour:02d}:{minute or 0:02d}" if hour is not None else "")


def every_script(document):
    found, seen = [], set()

    def add(where, action, page=None):
        if not is_script(action):
            return
        code = action.get("/JS")
        code = code.read_bytes().decode("utf-8", "replace") if isinstance(code, pikepdf.Stream) else str(code)
        if (where, page, code) not in seen:
            seen.add((where, page, code))
            found.append({"where": where, **({"page": page} if page else {}), "code": code[:20000]})

    def actions(where, holder, page=None):
        if isinstance(holder, Dictionary):
            for key in holder.keys():
                add(where, holder[key], page)
    root = document.Root
    add("open", root.get("/OpenAction"))
    actions("document", root.get("/AA"))
    names = root.get("/Names", Dictionary()).get("/JavaScript")
    if names is not None:
        for action in pikepdf.NameTree(names).values():
            add("document", action)
    for number, page in enumerate(document.pages, 1):
        actions("page", page.obj.get("/AA"), number)
        for item in page.obj.get("/Annots", []):
            add("button", item.get("/A"), number)
            actions("button", item.get("/AA"), number)
    return found


def opening(rendered):
    """The first words of the book, for one without a title anywhere."""
    for index in range(min(3, len(rendered))):
        lines = [" ".join(line.split()) for line in rendered[index].get_textpage().get_text_range().splitlines()]
        line = next((line for line in lines if sum(char.isalpha() for char in line) > 3), None)
        if line:
            return line if len(line) <= 70 else line[:70].rsplit(" ", 1)[0]
    return ""


def heading(rendered):
    """The words set largest on the first page that has any, which is where a book writes its title."""
    from pypdfium2 import raw
    for index in range(min(3, len(rendered))):
        page = rendered[index].get_textpage()
        lines, sizes = [], []
        for at in range(page.count_chars()):
            char = page.get_text_range(at, 1)
            if char in "\r\n":
                lines.append([])
                continue
            left, bottom, right, top = page.get_charbox(at)
            height = raw.FPDFText_GetFontSize(page.raw, at)
            # Some books write tiny type and enlarge it, so the size on the page counts.
            height = max(height, top - bottom) if height > 2 else (top - bottom) * 1.4
            if not lines:
                lines.append([])
            lines[-1].append((char, height))
            if char.strip():
                sizes.append(height)
        if len(sizes) < 3:
            continue
        largest, usual = 0, sorted(sizes)[len(sizes) // 2]
        kept = [("".join(char for char, _ in line).strip(), sorted(size for char, size in line if char.strip())) for line in lines]
        kept = [(words, held[len(held) // 2]) for words, held in kept if held and sum(char.isalpha() for char in words) > 1]
        largest = max((size for _, size in kept), default=0)
        if largest < usual * 1.2:
            continue
        first = next(number for number, (_, size) in enumerate(kept) if size >= largest * 0.95)
        title = []
        for words, size in kept[first:]:
            if size < largest * 0.75:
                break
            title.append(words)
        return re.sub(r"\s+", " ", " ".join(title))[:200]
    return ""


def facts(source, output):
    with open_pdf(source) as document:
        info = {str(key)[1:]: value for key, value in document.docinfo.items()}
        sizes = {}
        for page in document.pages:
            seen = Seen(page)
            key = (round(seen.width), round(seen.height))
            sizes[key] = sizes.get(key, 0) + 1
        fields = document.Root.get("/AcroForm", Dictionary()).get("/Fields", Array())

        def leaves(items, inherited=None):
            for field in items:
                kind = field.get("/FT", inherited)
                children = [child for child in field.get("/Kids", []) if "/T" in child]
                if children:
                    yield from leaves(children, kind)
                else:
                    yield kind, field
        fields = list(leaves(fields))
        pictures, fonts, marked = set(), set(), 0
        for page in document.pages:
            marked += sum(item.get("/Subtype") not in ("/Link", "/Widget", "/Popup") for item in page.obj.get("/Annots", []))
            stack, visited = [page.resources if "/Resources" in page.obj or "/Parent" in page.obj else None], set()
            while stack:
                held = stack.pop()
                if held is None:
                    continue
                for font in held.get("/Font", Dictionary()).values() if isinstance(held.get("/Font"), Dictionary) else []:
                    fonts.add(re.sub(r"^/(?:[A-Z]{6}\+)?", "", str(font.get("/BaseFont", "/"))))
                for item in held.get("/XObject", Dictionary()).values() if isinstance(held.get("/XObject"), Dictionary) else []:
                    if item.objgen in visited:
                        continue
                    visited.add(item.objgen)
                    if item.get("/Subtype") == "/Image":
                        pictures.add(item.objgen)
                    elif item.get("/Subtype") == "/Form":
                        stack.append(item.get("/Resources"))
        import pypdfium2
        rendered = pypdfium2.PdfDocument(source, password=os.environ.get("BAGLIB_PDF_PASSWORD") or None)
        total = len(document.pages)
        looked = sorted({round(index * (total - 1) / 11) for index in range(12)}) if total > 1 else [0]
        written = sum(len(rendered[index].get_textpage().get_text_range().strip()) > 20 for index in looked)
        allow = document.allow
        result = {
            "pages": total, "bytes": os.path.getsize(source), "version": str(document.pdf_version),
            "title": readable(info.get("Title")), "heading": heading(rendered), "opening": opening(rendered), "author": readable(info.get("Author")), "subject": readable(info.get("Subject")), "keywords": readable(info.get("Keywords")),
            "creator": readable(info.get("Creator")), "producer": readable(info.get("Producer")), "created": moment(info.get("CreationDate")), "modified": moment(info.get("ModDate")),
            "first": [round(value, 2) for value in rendered[0].get_size()],
            "sizes": [{"width": key[0], "height": key[1], "pages": count} for key, count in sorted(sizes.items(), key=lambda entry: -entry[1])[:5]],
            "text": "all" if written == len(looked) else "some" if written else "none",
            "chapters": sum(1 for _ in flat(outline_of(document))), "pictures": len(pictures), "fonts": sorted(name for name in fonts if name)[:60], "notes": marked,
            "fields": sum(kind != "/Sig" for kind, _ in fields), "signatures": sum(kind == "/Sig" and "/V" in field for kind, field in fields),
            "attachments": len(document.attachments), "scripts": len(every_script(document)), "encrypted": document.is_encrypted,
            "limits": [name for name, allowed in (("print", allow.print_lowres), ("copy", allow.extract), ("change", allow.modify_other), ("comment", allow.modify_annotation)) if document.is_encrypted and not allowed],
        }
    Path(output).write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")


def flat(items):
    for item in items:
        yield item
        yield from flat(item[2])


def scripts(source, output):
    with open_pdf(source) as document:
        Path(output).write_text(json.dumps({"scripts": every_script(document)}, ensure_ascii=False, indent=1), encoding="utf-8")


def picture(source, output, options):
    """One page as it is seen, with its notes and form fields."""
    import pypdfium2
    document, number = pypdfium2.PdfDocument(source, password=os.environ.get("BAGLIB_PDF_PASSWORD") or None), int(options.get("page", 1))
    if not 1 <= number <= len(document):
        raise ToolError("invalid-request")
    document.init_forms()
    document[number - 1].render(scale=float(options.get("dpi", 96)) / 72).to_pil().convert("RGB").save(output, format="PNG")


def main(arguments):
    command, source, output, *rest = arguments
    if command in ("prepare", "web", "facts", "scripts"):
        return globals()[command](source, output)
    if command in ("crop", "text", "write", "picture", "image", "colors", "size", "details", "clean", "notes", "merge", "front", "overlay", "words", "cover", "scale", "upright", "number"):
        return globals()[command](source, output, json.loads(Path(rest[0]).read_text(encoding="utf-8")))
    raise ToolError("invalid-request")


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except ToolError as error:
        print(f"BAGLIB_ERROR:{error}", file=sys.stderr)
        sys.exit(2)
    except pikepdf.PasswordError:
        print("BAGLIB_ERROR:encrypted", file=sys.stderr)
        sys.exit(2)
