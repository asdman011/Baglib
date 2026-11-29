"""Splits the pages being redacted out of a PDF, puts the engine's redacted pages back, and proves nothing else survived.

prepare: writes a temporary PDF of the chosen pages, upright and starting at the origin, and reports their geometry.
merge:   replaces those pages in a copy of the source, then reopens the result and verifies it.
scrub:   removes the redacted text from what a PDF keeps outside its pages (bookmarks, properties, XMP, notes,
         form values, tags), then reopens the result and verifies it.
Any doubt ends in a BAGLIB_ERROR, because a weaker redaction must never be returned silently.
"""
import hashlib
import io
import json
import os
import pathlib
import re
import sys
import time
import unicodedata
import zlib

import pikepdf
from pikepdf import Array, Dictionary, Name, Stream, String

SIZE_TOLERANCE = 1.0


class RedactionError(Exception):
    def __init__(self, code, detail=""):
        super().__init__(detail or code)
        self.code = code


def password():
    return os.environ.get("BAGLIB_PDF_PASSWORD", "")


def open_pdf(path):
    try:
        return pikepdf.open(path, password=password())
    except pikepdf.PasswordError as error:
        raise RedactionError("encrypted") from error


def inherited(page, key):
    node = page.obj
    while node is not None:
        if key in node:
            return node[key]
        node = node.get("/Parent")
    return None


def box_of(page, key):
    value = inherited(page, key)
    return [float(item) for item in value] if value is not None else None


def visible_box(page):
    media = box_of(page, "/MediaBox")
    crop = box_of(page, "/CropBox") or media
    left, right = sorted((media[0], media[2]))
    bottom, top = sorted((media[1], media[3]))
    crop_left, crop_right = sorted((crop[0], crop[2]))
    crop_bottom, crop_top = sorted((crop[1], crop[3]))
    box = [max(left, crop_left), max(bottom, crop_bottom), min(right, crop_right), min(top, crop_top)]
    if box[2] <= box[0] or box[3] <= box[1]:
        return [left, bottom, right, top]
    return box


def rotation_of(page):
    value = inherited(page, "/Rotate")
    return int(value) % 360 if value is not None else 0


def has_applied_signature(document):
    form = document.Root.get("/AcroForm")
    if form is None:
        return False
    pending = list(form.get("/Fields", []))
    while pending:
        field = pending.pop()
        if field.get("/FT") == Name.Sig and "/V" in field:
            return True
        pending.extend(field.get("/Kids", []))
    return False


def page_list(argument):
    return [int(item) for item in json.loads(argument)]


def prepare(source, pages, temporary, report):
    with open_pdf(source) as document:
        if has_applied_signature(document):
            raise RedactionError("signed-document-locked")
        total = len(document.pages)
        if not pages or any(page < 1 or page > total for page in pages):
            raise RedactionError("invalid-request")
        geometry = []
        with pikepdf.new() as output:
            for number in pages:
                page = document.pages[number - 1]
                box = visible_box(page)
                width, height = box[2] - box[0], box[3] - box[1]
                unit = inherited(page, "/UserUnit")
                geometry.append({"page": number, "width": width, "height": height, "rotation": rotation_of(page), "userUnit": float(unit) if unit is not None else 1})
                resources = inherited(page, "/Resources")
                output.pages.append(page)
                copy = output.pages[-1]
                if resources is not None and "/Resources" not in copy.obj:
                    copy.obj.Resources = output.copy_foreign(document.make_indirect(resources))
                copy.contents_coalesce()
                if box[0] or box[1]:
                    copy.contents_add(f"1 0 0 1 {-box[0]} {-box[1]} cm\n".encode("ascii"), prepend=True)
                copy.obj.MediaBox = Array([0, 0, width, height])
                for key in ("/CropBox", "/BleedBox", "/TrimBox", "/ArtBox", "/Rotate", "/UserUnit", "/Annots", "/Thumb", "/B", "/StructParents", "/AA"):
                    if key in copy.obj:
                        del copy.obj[key]
            output.save(temporary)
    with open(report, "w", encoding="utf8") as handle:
        json.dump({"total": total, "pages": geometry}, handle)


def stream_digests(obj, found, seen):
    """Adds the content of a stream and everything its resources draw."""
    if isinstance(obj, Array):
        for item in obj:
            stream_digests(item, found, seen)
        return
    if not isinstance(obj, (Stream, Dictionary)):
        return
    identity = obj.objgen
    if identity != (0, 0):
        if identity in seen:
            return
        seen.add(identity)
    if isinstance(obj, Stream):
        found.add(hashlib.sha256(obj.read_raw_bytes()).hexdigest())
        try:
            found.add(hashlib.sha256(obj.read_bytes()).hexdigest())
        except pikepdf.PdfError:
            pass
    resources = obj.get("/Resources")
    if resources is not None:
        for key in ("/XObject", "/Pattern", "/Font"):
            for item in (resources.get(key) or {}).values() if resources.get(key) is not None else ():
                stream_digests(item, found, seen)


def page_digests(page):
    found = set()
    seen = set()
    contents = page.obj.get("/Contents")
    if contents is not None:
        stream_digests(contents, found, seen)
    resources = inherited(page, "/Resources")
    if resources is not None:
        for key in ("/XObject", "/Pattern", "/Font"):
            group = resources.get(key)
            if group is not None:
                for item in group.values():
                    stream_digests(item, found, seen)
    return found


def content_digest(page):
    found = hashlib.sha256()
    contents = page.obj.get("/Contents")
    for stream in ([] if contents is None else contents if isinstance(contents, Array) else [contents]):
        found.update(stream.read_bytes())
    return found.hexdigest()


def covered_annotation(annotation, boxes, box):
    rect = annotation.get("/Rect")
    if rect is None:
        return True
    left, right = sorted((float(rect[0]), float(rect[2])))
    bottom, top = sorted((float(rect[1]), float(rect[3])))
    for item in boxes:
        box_left = box[0] + item["x"]
        box_top = box[3] - item["y"]
        if left < box_left + item["width"] and right > box_left and bottom < box_top and top > box_top - item["height"]:
            return True
    return False


def remove_fields(document, removed):
    form = document.Root.get("/AcroForm")
    if form is None or not removed:
        return

    def keep(fields):
        kept = Array()
        for field in fields:
            if field.objgen in removed:
                continue
            kids = field.get("/Kids")
            if kids is not None:
                field.Kids = keep(kids)
                if not len(field.Kids) and "/T" in field and field.get("/FT") is not None:
                    continue
            kept.append(field)
        return kept

    form.Fields = keep(form.get("/Fields", Array()))


def outline_titles(document):
    with document.open_outline() as outline:
        titles = []
        pending = list(outline.root)
        while pending:
            item = pending.pop()
            titles.append(item.title)
            pending.extend(item.children)
    return sorted(titles)


def replace_page(document, engine, page, redacted, boxes, removed):
    box = visible_box(page)
    width, height = box[2] - box[0], box[3] - box[1]
    media = [float(item) for item in redacted.mediabox]
    if abs((media[2] - media[0]) - width) > SIZE_TOLERANCE or abs((media[3] - media[1]) - height) > SIZE_TOLERANCE:
        raise RedactionError("redaction-unverified", "engine changed a page size")
    redacted.contents_coalesce()
    body = redacted.obj.Contents.read_bytes()
    prefix = f"q 1 0 0 1 {box[0] - media[0]} {box[1] - media[1]} cm\n".encode("ascii")
    resources = redacted.obj.get("/Resources")
    page.obj.Contents = document.make_stream(prefix + body + b"\nQ\n")
    page.obj.Resources = document.copy_foreign(engine.make_indirect(resources)) if resources is not None else Dictionary()
    page.obj.MediaBox = Array(box)
    page.obj.CropBox = Array(box)
    for key in ("/BleedBox", "/TrimBox", "/ArtBox", "/Thumb", "/PieceInfo", "/Metadata", "/StructParents", "/B", "/Group", "/LastModified", "/SeparationInfo"):
        if key in page.obj:
            del page.obj[key]
    annotations = page.obj.get("/Annots")
    if annotations is not None:
        kept = Array()
        for annotation in annotations:
            if covered_annotation(annotation, boxes, box):
                removed.add(annotation.objgen)
                parent = annotation.get("/Parent")
                if parent is not None and len(parent.get("/Kids", [])) <= 1:
                    removed.add(parent.objgen)
            else:
                kept.append(annotation)
        page.obj.Annots = kept


COMPACT_SECONDS = 60
MEAN_DIFFERENCE = 2.5
DARKEST = 48


def compact_images(document, page, boxes, until):
    """Stores the picture of a redacted page smaller. It is read again: it must look the same, and the boxes stay black."""
    try:
        from PIL import Image, ImageChops, ImageStat
    except ImportError:
        return 0
    resources = page.obj.get("/Resources")
    images = resources.get("/XObject") if resources is not None else None
    if images is None or len(images) != 1 or time.monotonic() > until:
        return 0
    name, item = next(iter(images.items()))
    if item.get("/Subtype") != Name.Image or item.get("/BitsPerComponent") != 8 or item.get("/ColorSpace") not in (Name.DeviceRGB, Name.DeviceGray):
        return 0
    if any(key in item for key in ("/SMask", "/Mask", "/Decode", "/Metadata")) or item.get("/Filter") == Name.DCTDecode:
        return 0
    size = (int(item.Width), int(item.Height))
    mode = "RGB" if item.ColorSpace == Name.DeviceRGB else "L"
    data = item.read_bytes()
    if len(data) != size[0] * size[1] * len(mode):
        return 0
    before = Image.frombytes(mode, size, data)
    picture = before
    if mode == "RGB":
        red, green, blue = before.split()
        if max(ImageChops.difference(red, green).getextrema()[1], ImageChops.difference(red, blue).getextrema()[1]) <= 6:
            picture = green
    space = Name.DeviceRGB if picture.mode == "RGB" else Name.DeviceGray
    held = io.BytesIO()
    picture.save(held, "JPEG", quality=88, subsampling=0, optimize=True)
    choices = [(held.getvalue(), Name.DCTDecode)]
    if picture.mode == "L":
        choices.append((zlib.compress(picture.tobytes(), 6), Name.FlateDecode))
    packed, kind = min(choices, key=lambda choice: len(choice[0]))
    if len(packed) > len(item.read_raw_bytes()) * 0.8:
        return 0
    after = Image.open(io.BytesIO(packed)) if kind == Name.DCTDecode else Image.frombytes(picture.mode, size, zlib.decompress(packed))
    after = after.convert(before.mode)
    if max(ImageStat.Stat(ImageChops.difference(before, after)).mean) > MEAN_DIFFERENCE:
        return 0
    visible = visible_box(page)
    across, down = size[0] / (visible[2] - visible[0]), size[1] / (visible[3] - visible[1])
    grey = after.convert("L")
    for box in boxes:
        area = (int(box["x"] * across) + 4, int(box["y"] * down) + 4, int((box["x"] + box["width"]) * across) - 4, int((box["y"] + box["height"]) * down) - 4)
        if area[2] > area[0] and area[3] > area[1] and grey.crop(area).getextrema()[1] > DARKEST:
            return 0
    stream = document.make_stream(packed)
    stream.Type = Name.XObject
    stream.Subtype = Name.Image
    stream.Width, stream.Height = size
    stream.BitsPerComponent = 8
    stream.ColorSpace = space
    stream.Filter = kind
    images[name] = stream
    return 1


def verify(output, original, pages, rasterized, forbidden, expected):
    with open(output, "rb") as handle:
        raw = handle.read()
    if raw.count(b"%%EOF") != 1:
        raise RedactionError("redaction-unverified", "more than one file revision")
    with open_pdf(output) as result:
        if len(result.pages) != len(expected):
            raise RedactionError("redaction-unverified", "page count changed")
        for number, (facts, page) in enumerate(zip(expected, result.pages), 1):
            box = visible_box(page)
            if rotation_of(page) != facts["rotation"] or any(abs(a - b) > SIZE_TOLERANCE for a, b in zip(box, facts["box"])):
                raise RedactionError("redaction-unverified", f"page {number} geometry changed")
            if number not in pages and content_digest(page) != facts["content"]:
                raise RedactionError("redaction-unverified", f"page {number} content changed")
            if number in pages and rasterized:
                resources = page.obj.get("/Resources", Dictionary())
                if resources.get("/Font") is not None and len(resources.Font):
                    raise RedactionError("redaction-unverified", f"page {number} still has fonts")
                for item in (resources.get("/XObject") or {}).values() if resources.get("/XObject") is not None else ():
                    if item.get("/Subtype") != Name.Image:
                        raise RedactionError("redaction-unverified", f"page {number} still draws a form")
        if rasterized:
            for item in result.objects:
                if isinstance(item, Stream):
                    digests = {hashlib.sha256(item.read_raw_bytes()).hexdigest()}
                    try:
                        digests.add(hashlib.sha256(item.read_bytes()).hexdigest())
                    except pikepdf.PdfError:
                        pass
                    if digests & forbidden:
                        raise RedactionError("redaction-unverified", "original page data survived")
        if outline_titles(result) != original["outline"]:
            raise RedactionError("redaction-unverified", "bookmarks changed")
        return {"pages": len(result.pages), "redacted": len(pages)}


def merge(source, temporary, pages, boxes_json, rasterized, output, report):
    boxes = json.loads(pathlib.Path(boxes_json).read_text(encoding="utf8") if boxes_json.endswith(".json") else boxes_json)
    with open_pdf(source) as document, pikepdf.open(temporary) as engine:
        if has_applied_signature(document):
            raise RedactionError("signed-document-locked")
        if len(engine.pages) != len(pages):
            raise RedactionError("redaction-unverified", "engine changed the page count")
        expected = [{"box": visible_box(page), "rotation": rotation_of(page), "content": content_digest(page)} for page in document.pages]
        chosen = set(pages)
        forbidden = set()
        for number in pages:
            forbidden |= page_digests(document.pages[number - 1])
        for number, page in enumerate(document.pages, 1):
            if number not in chosen:
                forbidden -= page_digests(page)
        forbidden.discard(hashlib.sha256(b"").hexdigest())
        original = {"outline": outline_titles(document)}
        removed = set()
        until = time.monotonic() + COMPACT_SECONDS
        compacted = 0
        for position, number in enumerate(pages):
            own = [box for box in boxes if box["page"] == position + 1]
            replace_page(document, engine, document.pages[number - 1], engine.pages[position], own, removed)
            if rasterized:
                compacted += compact_images(document, document.pages[number - 1], own, until)
        remove_fields(document, removed)
        # Tagged content and XFA hold their own copies of page text, outside anything drawn on the page.
        for key in ("/StructTreeRoot", "/MarkInfo"):
            if rasterized and key in document.Root:
                del document.Root[key]
        form = document.Root.get("/AcroForm")
        if rasterized and form is not None and "/XFA" in form:
            del form["/XFA"]
        document.save(output, encryption=document.is_encrypted, object_stream_mode=pikepdf.ObjectStreamMode.generate)
    outcome = verify(output, original, chosen, rasterized, forbidden, expected)
    outcome["compacted"] = compacted
    with open(report, "w", encoding="utf8") as handle:
        json.dump(outcome, handle)


REMOVED_TITLE = "\u25a0\u25a0\u25a0"
TEXT_KEYS = ("/Contents", "/RC", "/Subj", "/Alt", "/ActualText", "/E", "/Title", "/TU", "/V", "/DV", "/T")


def plain(text):
    """Letters and digits only: spacing, points and punctuation differ between a page and a bookmark."""
    return "".join(char for char in unicodedata.normalize("NFKC", text).casefold() if char.isalnum() and char != "\u0640")


def matcher(terms):
    literals = {plain(item) for item in terms.get("literals", [])} - {""}
    phrases = {plain(item) for item in terms.get("phrases", [])} - {""}
    try:
        patterns = [re.compile(item, re.IGNORECASE) for item in terms.get("patterns", [])]
    except re.error as error:
        raise RedactionError("invalid-request", str(error)) from error

    def matches(text):
        value = plain(text)
        if not value:
            return False
        if any(item in value for item in literals):
            return True
        # Text read from under a box: short pieces ("and", a page number) must be the whole text. A bookmark that is
        # part of a redacted passage is as revealing as one that contains it.
        if any(item == value or (len(item) >= 6 and item in value) or (len(value) >= 6 and value in item) for item in phrases):
            return True
        return any(pattern.search(text) for pattern in patterns)

    return matches


def strings_of(value):
    if isinstance(value, String):
        yield str(value)
    elif isinstance(value, Array):
        for item in value:
            if isinstance(item, String):
                yield str(item)


def hidden_text(document, matches):
    """Every (container, key) outside the page contents whose text matches."""
    found = []
    seen = set()
    pending = [document.trailer]
    while pending:
        obj = pending.pop()
        if isinstance(obj, (Dictionary, Stream, Array)) and obj.objgen != (0, 0):
            if obj.objgen in seen:
                continue
            seen.add(obj.objgen)
        if isinstance(obj, Array):
            pending.extend(item for item in obj if isinstance(item, (Dictionary, Stream, Array)))
        elif isinstance(obj, (Dictionary, Stream)):
            for key in list(obj.keys()):
                value = obj[key]
                if key in TEXT_KEYS and any(matches(text) for text in strings_of(value)):
                    # A field's /T is the name the form works by; an annotation's or a tag's is text.
                    if not (key == "/T" and (obj.get("/FT") is not None or obj.get("/Kids") is not None or obj.get("/Parent") is not None)):
                        found.append((obj, key))
                if isinstance(value, Stream) and key in ("/RC", "/V", "/Metadata") and matches(value.read_bytes().decode("utf-8", "replace")):
                    found.append((obj, key))
                elif isinstance(value, (Dictionary, Stream, Array)):
                    pending.append(value)
    info = document.trailer.get("/Info")
    if info is not None:
        for key in list(info.keys()):
            if any(matches(text) for text in strings_of(info[key])) and (info, key) not in found:
                found.append((info, key))
    return found


def scrub(source, terms_file, output, report):
    with open(terms_file, encoding="utf8") as handle:
        matches = matcher(json.load(handle))
    with open_pdf(source) as document:
        if has_applied_signature(document):
            raise RedactionError("signed-document-locked")
        removed = {"bookmarks": 0, "notes": 0, "fields": 0, "other": 0}
        gone = set()
        for obj, key in hidden_text(document, matches):
            subtype = obj.get("/Subtype")
            if key == "/Title" and (obj.get("/Dest") is not None or obj.get("/A") is not None or obj.get("/Parent") is not None):
                obj.Title = String(REMOVED_TITLE)
                removed["bookmarks"] += 1
            elif obj.get("/FT") is not None or (subtype == Name.Widget and key in ("/V", "/DV", "/TU")):
                if key in obj:
                    del obj[key]
                for widget in [obj, *(obj.get("/Kids") or [])]:
                    for name in ("/AP", "/MK"):
                        if name in widget:
                            del widget[name]
                removed["fields"] += 1
            elif subtype is not None and obj.get("/Rect") is not None:
                gone.add(obj.objgen)
                popup = obj.get("/Popup")
                if popup is not None:
                    gone.add(popup.objgen)
                for name in (*TEXT_KEYS, "/AP"):
                    if name in obj:
                        del obj[name]
                removed["notes"] += 1
            elif key in obj:
                del obj[key]
                removed["other"] += 1
        if gone:
            for page in document.pages:
                annotations = page.obj.get("/Annots")
                if annotations is not None:
                    page.obj.Annots = Array([item for item in annotations if item.objgen == (0, 0) or item.objgen not in gone])
        document.save(output, encryption=document.is_encrypted, object_stream_mode=pikepdf.ObjectStreamMode.generate)
    with open_pdf(output) as result:
        if hidden_text(result, matches):
            raise RedactionError("redaction-unverified", "the redacted text is still kept outside the pages")
    with open(report, "w", encoding="utf8") as handle:
        json.dump(removed, handle)


def main():
    action = sys.argv[1]
    try:
        if action == "prepare":
            prepare(sys.argv[2], page_list(sys.argv[3]), sys.argv[4], sys.argv[5])
        elif action == "merge":
            merge(sys.argv[2], sys.argv[3], page_list(sys.argv[4]), sys.argv[5], sys.argv[6] == "true", sys.argv[7], sys.argv[8])
        elif action == "scrub":
            scrub(sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5])
        else:
            raise RedactionError("invalid-request")
    except RedactionError as error:
        sys.stderr.write(f"BAGLIB_ERROR:{error.code}\n{error}\n")
        sys.exit(3)


if __name__ == "__main__":
    main()
