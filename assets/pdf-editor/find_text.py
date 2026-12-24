"""Finds words in a PDF and gives the box of every place they stand, for a person to look at before a redaction.

find_text.py <source> <terms.json> <report.json>
terms: literals, patterns (regular expressions), wholeWord, padding (points). Boxes are on the page as it is shown,
in points from its top left corner, as the box redaction takes them. Nothing is changed.
"""
import ctypes
import json
import re
import sys
import unicodedata

import pikepdf
import pypdfium2
import pypdfium2.raw as pdfium

from redact_pages import RedactionError, inherited, open_pdf, password, rotation_of, visible_box

MAX_MARKS = 5000
FOLD = str.maketrans({"آ": "ا", "أ": "ا", "إ": "ا", "ٱ": "ا", "ى": "ي", "ک": "ك", "ی": "ي"})
ARABIC = re.compile("[ء-يٮ-ۓݐ-ݿﭐ-﷿ﹰ-ﻼ]")
LATIN = re.compile("[A-Za-z0-9٠-٩۰-۹]")


def folded(char):
    """The letters a drawn sign stands for; none for marks, tatweel and control signs."""
    value = unicodedata.normalize("NFKC", char).casefold().translate(FOLD)
    value = "".join(item for item in value if unicodedata.category(item) not in ("Mn", "Cf", "Cc") and item != "ـ")
    return "".join(value.split()) if not char.isspace() else " "


def searched(text):
    """Text as it is looked for: folded, with one space between words, and the sign each letter comes from."""
    letters, places = [], []
    for char, place in text:
        if char.isspace() or char == "\u0000":
            if letters and letters[-1] != " ":
                letters.append(" ")
                places.append(None)
            continue
        for item in folded(char):
            letters.append(item)
            places.append(place)
    return "".join(letters), places


def literal(text):
    return searched([(char, None) for char in text])[0].strip()


def characters(page):
    """Every sign of a page with its box (left, bottom, right, top); none for signs that are not drawn."""
    textpage = page.get_textpage()
    raw = textpage.raw
    found = []
    left, right, bottom, top = (ctypes.c_double() for _ in range(4))
    x, y = ctypes.c_double(), ctypes.c_double()
    loose = pdfium.FS_RECTF()
    for index in range(pdfium.FPDFText_CountChars(raw)):
        code = pdfium.FPDFText_GetUnicode(raw, index)
        # pdfium's own sign for a hyphen that only splits a word at the end of a line.
        split = code == 0xFFFE
        char = "" if split else chr(code) if 0 < code < 0xD800 or 0xDFFF < code < 0xFFFE else " "
        box = None
        if pdfium.FPDFText_IsGenerated(raw, index) != 1:
            if pdfium.FPDFText_GetLooseCharBox(raw, index, ctypes.byref(loose)):
                # A font's own line height reaches into the lines above and below; the drawn letters are added whole.
                low, high = min(loose.bottom, loose.top), max(loose.bottom, loose.top)
                trim = (high - low) * 0.2
                box = [min(loose.left, loose.right), low + trim, max(loose.left, loose.right), high - trim]
            if pdfium.FPDFText_GetCharBox(raw, index, left, right, bottom, top) and right.value > left.value:
                tight = [left.value, bottom.value, right.value, top.value]
                box = tight if box is None else [min(box[0], tight[0]), min(box[1], tight[1]), max(box[2], tight[2]), max(box[3], tight[3])]
        origin = (round(x.value, 2), round(y.value, 2)) if pdfium.FPDFText_GetCharOrigin(raw, index, x, y) else None
        # Some files draw a joined letter, such as "Th", over a space of their own: that space parts nothing.
        last = found[-1]["box"] if found else None
        if char == " " and box is not None and last is not None and abs(box[1] + box[3] - last[1] - last[3]) < last[3] - last[1] and last[0] < box[0] and box[2] <= last[2] and found[-1]["char"].isalpha():
            char = ""
        found.append({"char": char, "box": box, "origin": origin, "split": split})
    textpage.close()
    return found


def lines_of(signs):
    """Drawn signs of one line together, however the file orders them."""
    lines = []
    for index, sign in enumerate(signs):
        box = sign["box"]
        if box is None or sign["char"].isspace():
            continue
        middle, height = (box[1] + box[3]) / 2, box[3] - box[1]
        line = next((item for item in reversed(lines[-60:]) if abs(item["y"] - middle) < max(1.5, min(height, item["height"]) * 0.35)), None)
        if line is None:
            line = {"y": middle, "height": height, "signs": []}
            lines.append(line)
        line["signs"].append(index)
    lines.sort(key=lambda item: -item["y"])
    return lines


def words_of(signs, line):
    """The words of a line as the file gives them: a word ends at a space, a gap, or another place."""
    words = []
    for index in line["signs"]:
        box = signs[index]["box"]
        if words:
            last = words[-1][-1]
            before = signs[last]["box"]
            gap = max(box[0], before[0]) - min(box[2], before[2])
            if index == last + 1 and gap < line["height"] * 0.25:
                words[-1].append(index)
                continue
        words.append([index])
    return words


def readings(signs):
    """The page as text in each order a word or a phrase can stand in."""
    yield [(sign["char"], index) for index, sign in enumerate(signs)]
    # A hyphen at the end of a line can also belong to the word, as in "well-known".
    if any(sign["split"] for sign in signs):
        yield [("-" if sign["split"] else sign["char"], index) for index, sign in enumerate(signs)]
    # Arabic lines drawn in pieces from the left: the words again from the right.
    text = []
    for line in lines_of(signs):
        words = words_of(signs, line)
        rtl = sum(bool(ARABIC.match(signs[index]["char"])) for word in words for index in word)
        ltr = sum(bool(LATIN.match(signs[index]["char"])) for word in words for index in word)
        words.sort(key=lambda word: min(signs[index]["box"][0] for index in word), reverse=rtl > ltr)
        for word in words:
            text.extend((signs[index]["char"], index) for index in word)
            text.append((" ", None))
    yield text
    # Some files name the letters of one joined sign backwards.
    swapped, run = [], []
    for index, sign in enumerate(signs):
        if run and (sign["origin"] is None or sign["origin"] != signs[run[0]]["origin"] or not ARABIC.match(sign["char"])):
            swapped.extend(reversed(run))
            run = []
        run.append(index)
    swapped.extend(reversed(run))
    if swapped != list(range(len(signs))):
        yield [(signs[index]["char"], index) for index in swapped]


def matches(signs, literals, patterns, whole):
    found = []
    for text in readings(signs):
        letters, places = searched(text)
        for item in literals:
            at = letters.find(item)
            while at >= 0:
                end = at + len(item)
                inside = whole and (at > 0 and letters[at - 1].isalnum() and item[0].isalnum() or end < len(letters) and letters[end].isalnum() and item[-1].isalnum())
                if not inside:
                    found.append(frozenset(place for place in places[at:end] if place is not None))
                at = letters.find(item, at + 1)
        if patterns:
            plain, where = [], []
            for char, place in text:
                for item in " " if char.isspace() else unicodedata.normalize("NFKC", char):
                    if item != " " or (plain and plain[-1] != " "):
                        plain.append(item)
                        where.append(place)
            whole_text = "".join(plain)
            for pattern in patterns:
                for match in pattern.finditer(whole_text):
                    if match.end() > match.start():
                        found.append(frozenset(place for place in where[match.start():match.end()] if place is not None))
    unique = []
    for item in sorted(set(found), key=lambda value: (-len(value), sorted(value))):
        if item and not any(item <= other for other in unique):
            unique.append(item)
    return sorted(unique, key=min)


def is_mark(char):
    return char != "" and (unicodedata.category(char) == "Mn" or "\ufe70" <= char <= "\ufe7f" or "\ufc5e" <= char <= "\ufc63")


def with_marks(signs, chosen):
    """The vowel marks written on the letters found, which are not part of what is looked for."""
    found = set(chosen)
    for index in chosen:
        for step in (-1, 1):
            at = index + step
            while 0 <= at < len(signs) and is_mark(signs[at]["char"]):
                found.add(at)
                at += step
    return found


def rectangles(signs, chosen, padding):
    """One box for every line a match stands on; a little more than the letters, for strokes outside their box."""
    boxes = []
    for index in sorted(chosen):
        box = signs[index]["box"]
        if box is None:
            continue
        height = box[3] - box[1]
        grown = [box[0] - padding, box[1] - height * 0.06 - padding, box[2] + padding, box[3] + height * 0.06 + padding]
        for other in boxes:
            middle = (grown[1] + grown[3]) / 2
            gap = max(grown[0], other[0]) - min(grown[2], other[2])
            if other[1] < middle < other[3] and gap < height * 1.5:
                other[:] = [min(other[0], grown[0]), min(other[1], grown[1]), max(other[2], grown[2]), max(other[3], grown[3])]
                break
        else:
            boxes.append(grown)
    return boxes


def shown(box, visible, rotation, unit):
    """From the page as stored to the page as shown, from its top left corner."""
    width, height = visible[2] - visible[0], visible[3] - visible[1]
    left, right = max(0, box[0] - visible[0]), min(width, box[2] - visible[0])
    top, bottom = max(0, visible[3] - box[3]), min(height, visible[3] - box[1])
    if right <= left or bottom <= top:
        return None
    rect = {0: [left, top, right, bottom], 90: [height - bottom, left, height - top, right], 180: [width - right, height - bottom, width - left, height - top], 270: [top, width - right, bottom, width - left]}[rotation]
    return [round(value * unit, 2) for value in rect]


def find(source, terms_file, report):
    with open(terms_file, encoding="utf8") as handle:
        terms = json.load(handle)
    literals = sorted({literal(item) for item in terms.get("literals", [])} - {""})
    try:
        patterns = [re.compile(item, re.IGNORECASE) for item in terms.get("patterns", [])]
    except re.error as error:
        raise RedactionError("invalid-request", str(error)) from error
    if not literals and not patterns:
        raise RedactionError("no-redactions")
    padding = 0.75 + min(30.0, max(0.0, float(terms.get("padding") or 0)))
    marks, no_text, limited = [], [], False
    with open_pdf(source) as document:
        geometry = []
        for page in document.pages:
            unit = inherited(page, "/UserUnit")
            geometry.append((visible_box(page), rotation_of(page), float(unit) if unit is not None else 1))
    reader = pypdfium2.PdfDocument(source, password=password() or None)
    try:
        for number, (visible, rotation, unit) in enumerate(geometry, 1):
            page = reader[number - 1]
            signs = characters(page)
            page.close()
            if not any(sign["box"] is not None and not sign["char"].isspace() for sign in signs):
                no_text.append(number)
                continue
            for match, chosen in enumerate(matches(signs, literals, patterns, bool(terms.get("wholeWord")))):
                order = sorted(chosen)
                # With its spaces when it stands together in the file.
                if order[-1] - order[0] < len(order) * 2 + 4:
                    order = range(order[0], order[-1] + 1)
                text = " ".join(unicodedata.normalize("NFKC", "".join(signs[index]["char"] for index in order)).split())[:80]
                for box in rectangles(signs, with_marks(signs, chosen), padding):
                    rect = shown(box, visible, rotation, unit)
                    if rect is not None:
                        marks.append({"page": number, "rect": rect, "text": text, "match": match})
            if len(marks) > MAX_MARKS:
                marks, limited = marks[:MAX_MARKS], True
                break
    finally:
        reader.close()
    with open(report, "w", encoding="utf8") as handle:
        json.dump({"marks": marks, "pages": len(geometry), "noText": no_text[:500], "noTextCount": len(no_text), "limited": limited}, handle)


if __name__ == "__main__":
    try:
        find(*sys.argv[1:4])
    except (RedactionError, pikepdf.PasswordError) as error:
        sys.stderr.write(f"BAGLIB_ERROR:{getattr(error, 'code', 'encrypted')}\n{error}\n")
        sys.exit(3)
