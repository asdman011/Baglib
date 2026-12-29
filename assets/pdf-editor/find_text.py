"""Finds words in a PDF and gives the box of every place they stand, for a person to look at before a redaction.

find_text.py <source> <terms.json> <report.json>
terms: literals, patterns (regular expressions), wholeWord, caseSensitive, padding (points). Boxes are on the page as it is shown,
in points from its top left corner, as the box redaction takes them. Nothing is changed.
"""
import ctypes
import functools
import json
import math
import os
import re
import subprocess
import sys
import threading
import unicodedata

import pikepdf
from pikepdf import Name
import pypdfium2
import pypdfium2.raw as pdfium

from page_tools import WHOLE, Eraser
from redact_pages import RedactionError, inherited, open_pdf, password, rotation_of, visible_box

MAX_MARKS = 5000
# A long file is read by several helpers at once, each its own pages (KEY-923).
PAGES_EACH, HELPERS = 20, max(1, min(6, (os.cpu_count() or 2) // 2))
FOLD = str.maketrans({"آ": "ا", "أ": "ا", "إ": "ا", "ٱ": "ا", "ى": "ي", "ک": "ك", "ی": "ي", "ھ": "ه", "ہ": "ه"})
ARABIC = re.compile("[ء-يٮ-ۓݐ-ݿﭐ-﷿ﹰ-ﻼ]")
LATIN = re.compile("[A-Za-z0-9٠-٩۰-۹]")


@functools.lru_cache(8192)
def folded(char, cased=False):
    """The letters a drawn sign stands for; none for marks, tatweel and control signs."""
    value = unicodedata.normalize("NFKC", char)
    value = (value if cased else value.casefold()).translate(FOLD)
    value = "".join(item for item in value if unicodedata.category(item) not in ("Mn", "Cf", "Cc") and item != "ـ")
    return "".join(value.split()) if not char.isspace() else " "


def searched(text, cased=False):
    """Text as it is looked for: folded, with one space between words, and the sign each letter comes from."""
    letters, places = [], []
    for char, place in text:
        if char.isspace() or char == "\u0000":
            if letters and letters[-1] != " ":
                letters.append(" ")
                places.append(None)
            continue
        for item in folded(char, cased):
            letters.append(item)
            places.append(place)
    return "".join(letters), places


def literal(text, cased=False):
    return searched([(char, None) for char in text], cased)[0].strip()


def characters(page):
    """Every sign of a page with its box (left, bottom, right, top); none for signs that are not drawn."""
    textpage = page.get_textpage()
    raw = textpage.raw
    found = []
    left, right, bottom, top = (ctypes.c_double() for _ in range(4))
    x, y = ctypes.c_double(), ctypes.c_double()
    loose, matrix = pdfium.FS_RECTF(), pdfium.FS_MATRIX()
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
        # Some files draw a joined letter, such as "Th", over a space of their own: that space parts nothing. A slanted
        # letter only leans over the space after it.
        last, origin_of_last = (found[-1]["box"], found[-1]["origin"]) if found else (None, None)
        if char == " " and box is not None and last is not None and abs(box[1] + box[3] - last[1] - last[3]) < last[3] - last[1] and last[0] < box[0] and box[2] <= last[2] and len(found) > 1 and found[-2]["origin"] == origin_of_last and found[-1]["char"].isalpha():
            char = ""
        # Which way the line runs; pdfium's own angle takes slanted letters for a turned line.
        known = bool(pdfium.FPDFText_GetMatrix(raw, index, ctypes.byref(matrix)))
        angle = round(math.atan2(matrix.b, matrix.a), 2) if known else 0.0
        tall = math.hypot(matrix.c, matrix.d) if known else 1.0
        slant = (matrix.a * matrix.c + matrix.b * matrix.d) / (abs(matrix.a * matrix.d - matrix.b * matrix.c) or 1) if known else 0.0
        found.append({"char": char, "box": box, "origin": origin, "split": split, "angle": angle, "slant": slant, "size": pdfium.FPDFText_GetFontSize(raw, index) * tall, "unknown": pdfium.FPDFText_HasUnicodeMapError(raw, index) == 1})
    textpage.close()
    # A space at the very place of the letter after it is a leftover of a joined sign, not a gap between words.
    for sign, after in zip(found, found[1:]):
        if sign["char"] == " " and sign["box"] is not None and sign["origin"] == after["origin"] and after["char"].isalpha():
            sign["char"] = ""
    return found


class Walker(Eraser):
    """The signs of a page whose own letters are written beside them (ActualText), which pdfium leaves out when the font
    cannot spell those letters itself."""

    def __init__(self, document, resources):
        super().__init__(document, [])
        self.resources, self.met, self.span, self.partly = resources, [], None, False

    def pass_by(self):
        self.partly = True

    def meet(self, kind, code, whole, words):
        said = one = None
        for span in words:
            held = span
            if isinstance(span, pikepdf.Name):
                span = (self.resources.get("/Properties") or {}).get(str(span))
            if isinstance(span, pikepdf.Dictionary) and "/ActualText" in span:
                said, one = str(span["/ActualText"]), held
        # A letter and its mark can be two signs under one text.
        if one is not None and one is self.span:
            self.met[-1][1].append((kind, code, whole))
        else:
            self.met.append((said, [(kind, code, whole)]))
        self.span = one


def spelling(font):
    """What the font says each of its codes reads as."""
    codes, table = {}, font.get("/ToUnicode")
    if not isinstance(table, pikepdf.Stream):
        return codes
    table = table.read_bytes().decode("latin1")
    letters = lambda value: bytes.fromhex(value if len(value) % 4 == 0 else value.zfill(4)).decode("utf-16-be", "ignore")
    for block in re.findall(r"beginbfchar(.*?)endbfchar", table, re.S):
        codes.update((int(code, 16), letters(value)) for code, value in re.findall(r"<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>", block))
    for block in re.findall(r"beginbfrange(.*?)endbfrange", table, re.S):
        for low, high, value, listed in re.findall(r"<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(?:<([0-9a-fA-F]+)>|\[(.*?)\])", block, re.S):
            low, high = int(low, 16), min(int(high, 16), int(low, 16) + 65535)
            if listed:
                codes.update((low + step, letters(item)) for step, item in enumerate(re.findall(r"<([0-9a-fA-F]*)>", listed)[:high - low + 1]))
            elif first := letters(value):
                codes.update((code, first[:-1] + chr(min(ord(first[-1]) + code - low, 0x10FFFF))) for code in range(low, high + 1))
    return codes


def signs_at(said, whole, width, unknown=False):
    """Letters drawn as one sign, each with its share of the place."""
    x, y, right, share, found = whole[4], whole[5], bool(ARABIC.search(said)), width / len(said), []
    slant = (whole[0] * whole[2] + whole[1] * whole[3]) / (abs(whole[0] * whole[3] - whole[1] * whole[2]) or 1)
    for step, char in enumerate(said):
        at = share * (len(said) - 1 - step if right else step)
        corners = [(whole[0] * u + whole[2] * v + x, whole[1] * u + whole[3] * v + y) for u in (at, at + share) for v in (-0.2, 0.8)]
        box = [min(a for a, _ in corners), min(b for _, b in corners), max(a for a, _ in corners), max(b for _, b in corners)]
        found.append({"char": char, "box": box, "origin": (round(x, 2), round(y, 2)), "split": False, "angle": round(math.atan2(whole[1], whole[0]), 2), "slant": slant, "size": math.hypot(whole[2], whole[3]), "unknown": unknown})
    return found


def doubtful(sides):
    """Whether the text of a page and its fonts tell of different Arabic letters too often to trust either. In sound
    files they differ on up to three letters of a hundred, in files whose text slipped beside its signs on ten and more."""
    if len(sides) < 2:
        return False
    near, asked, apart = {}, 0, 0
    for sign in sides[0]:
        if sign["origin"] is not None:
            for letter in folded(sign["char"]):
                near.setdefault(round(sign["origin"][1] / 3), []).append((sign["origin"][0], letter))
    for sign in sides[1]:
        letters = folded(sign["char"]) if sign["origin"] is not None and ARABIC.search(sign["char"]) else ""
        if not letters:
            continue
        (x, y), row, reach = sign["origin"], round(sign["origin"][1] / 3), (sign["size"] or 10) * 0.3
        asked += 1
        apart += not any(abs(at - x) < reach and letter in letters for step in range(-2, 3) for at, letter in near.get(row + step, ()))
    return asked >= 10 and apart > asked * 0.05


def one_alef(signs):
    """Many Arabic books draw the name of God as an alef and then one sign that is said to hold the alef again: with both,
    the word would never be found."""
    for index in range(1, len(signs) - 3):
        name = signs[index:index + 4]
        if signs[index - 1]["char"] == "\u0627" and [sign["char"] for sign in name] == list("\u0627\u0644\u0644\u0647") and name[0]["box"] is not None and all(sign["box"] == name[0]["box"] for sign in name):
            name[0]["char"] = "\u0640"
    return signs


def both_readings(document, page, signs):
    """The signs of a page as its text says they read, and once more as its fonts say they look. The two differ in some
    printed files whose text stands beside the wrong signs: one is what a person sees, the other what a copy gives."""
    contents = page.obj.get("/Contents")
    resources = inherited(page, "/Resources") or pikepdf.Dictionary()
    streams = list(contents) if isinstance(contents, pikepdf.Array) else [contents] if contents is not None else []
    streams += [form for form in (resources.get("/XObject") or {}).values() if form.get("/Subtype") == "/Form"]
    named = any(isinstance(item, pikepdf.Dictionary) and "/ActualText" in item for item in (resources.get("/Properties") or {}).values())
    if not named and not any(b"/ActualText" in stream.read_bytes() for stream in streams):
        return [signs]
    walker = Walker(document, resources)
    walker.run(page, resources, WHOLE)
    known = {}
    for index, sign in enumerate(signs):
        if sign["origin"] is not None and sign["box"] is not None:
            known.setdefault((round(sign["origin"][0]), round(sign["origin"][1])), []).append(index)

    def pdfium_at(x, y, size):
        reach = int(size * 0.3) + 1
        around = [index for a in range(-reach, reach + 1) for b in (-1, 0, 1) for index in known.get((round(x) + a, round(y) + b), ())]
        if not around:
            return None
        best = min(around, key=lambda index: math.dist(signs[index]["origin"], (x, y)))
        return signs[best] if math.dist(signs[best]["origin"], (x, y)) < size * 0.35 else None

    only_marks = lambda text: bool(text) and all(is_mark(ch) for ch in text)
    names, actual_signs, drawn_signs = {}, [], []

    def reads(kind, code):
        """What a code reads as by its font: by its own table, or by the usual one of plain Latin letters."""
        if id(kind) not in names:
            names[id(kind)] = spelling(kind.font)
        char = names[id(kind)].get(code, "")
        plain = kind.font.get("/Subtype") in (Name.Type1, Name.TrueType, Name.MMType1) and kind.font.get("/Encoding", Name.WinAnsiEncoding) == Name.WinAnsiEncoding
        return char or (bytes([code]).decode("cp1252", "ignore") if plain and 0x20 <= code <= 0xFF else "")

    def as_drawn(drawn):
        """Letters without a hidden text of their own. One its font does not name is asked of pdfium, never dropped."""
        for kind, code, whole in drawn:
            hit = None if names[id(kind)].get(code) else pdfium_at(whole[4], whole[5], math.hypot(whole[2], whole[3]) or 10.0)
            if hit is not None and hit["char"].strip():
                yield from signs_at(hit["char"], whole, kind.width(code), hit["unknown"])
            elif char := reads(kind, code):
                yield from signs_at(char, whole, kind.width(code))
            else:
                yield from signs_at("\ufffd", whole, kind.width(code), True)

    for said, drawn in walker.met:
        own = [(reads(kind, code), whole, kind.width(code)) for kind, code, whole in drawn]
        for char, whole, width in own:
            if char:
                drawn_signs.extend(signs_at(char, whole, width))
        text = (said or "").replace("\ufeff", "")
        if said is None:
            actual_signs.extend(as_drawn(drawn))
        elif text and len(own) > 1 and not ARABIC.search(text) and "".join("".join(char for char, _, _ in own).split()) == "".join(text.split()):
            # A whole line, or more than one, under one text that says what the letters say: each stands where it is drawn.
            left = list(text)
            for char, whole, width in own:
                while left and left[0].isspace() and not char.isspace():
                    actual_signs.extend(signs_at(left.pop(0), whole, 0.0))
                if char.isspace():
                    while left and left[0].isspace():
                        left.pop(0)
                else:
                    del left[:len(char)]
                actual_signs.extend(signs_at(char, whole, width) if char else [])
        elif text:
            # Chromium emits vowel marks before the base glyph inside ActualText, and pdfium attaches ActualText
            # to the mark or scrambles coordinates under a scale matrix. Pick the widest non-mark glyph on the line.
            base = [item for item in drawn if not only_marks(names[id(item[0])].get(item[1], ""))] or drawn
            kind, code, whole = max(base, key=lambda item: item[0].width(item[1]))
            size = math.hypot(whole[2], whole[3]) or 1.0
            same = [item for item in base if item[0].width(item[1]) > 0 and abs(item[2][5] - whole[5]) < size * 0.1 and abs(item[2][0] - whole[0]) < 1e-3 and abs(item[2][1] - whole[1]) < 1e-3]
            if len(same) > 1 and whole[1] == 0 and whole[0] > 0:
                left_x = min(item[2][4] for item in same)
                right_x = max(item[2][4] + item[2][0] * item[0].width(item[1]) for item in same)
                actual_signs.extend(signs_at(text, [whole[0], whole[1], whole[2], whole[3], left_x, whole[5]], (right_x - left_x) / whole[0]))
            else:
                actual_signs.extend(signs_at(text, whole, kind.width(code)))
    if not actual_signs:
        return [signs]
    # Words in a font that lists no widths were passed by: only pdfium's own reading holds them.
    return [actual_signs, drawn_signs, signs] if walker.partly else [actual_signs, drawn_signs]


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


def placed(signs, words, gather=None):
    """The drawn letters by where they stand, line by line, whatever order the file or pdfium has them in. Each letter: its
    beginning and end along the line, its size, and the signs of it; two letters drawn as one share a beginning.
    With `gather`, letters that stand a little higher or lower and fill a hole in a line belong to it: a vowelled letter is
    often placed by its mark. Where two lines have room for it, "file" takes the one of its neighbours in the file and
    "height" the nearer one. "beside" keeps a raised letter of a slanted hand in the line of the letter before it, where the
    line of the next column stands at its height."""
    lines = []
    for index, sign in enumerate(signs):
        box, origin, angle = sign["box"], sign["origin"], sign["angle"]
        if box is None or origin is None or not sign["char"].strip():
            continue
        cos, sin = math.cos(angle), math.sin(angle)
        along = [x * cos + y * sin for x in (box[0], box[2]) for y in (box[1], box[3])]
        across = [y * cos - x * sin for x in (box[0], box[2]) for y in (box[1], box[3])]
        start, base = origin[0] * cos + origin[1] * sin, origin[1] * cos - origin[0] * sin
        # Slanted letters lean over the space beside them; they are measured upright.
        ends = min(along) - sign["slant"] * (min(across) - base), max(along) - sign["slant"] * (max(across) - base)
        size = sign["size"] if sign["size"] > 1 else max(1.0, max(across) - min(across))
        close = [item for item in lines[-60:] if item["angle"] == angle and abs(item["base"] - base) < max(1.0, min(size, item["size"]) * 0.25)]
        same = next((item for item in close if index - item["letters"][-1]["signs"][-1] <= 2), None) if gather == "beside" else None
        line = same or min(close, key=lambda item: abs(item["base"] - base), default=None)
        if line is None:
            line = {"angle": angle, "base": base, "size": size, "letters": []}
            lines.append(line)
        line["letters"].append({"start": start, "from": min(ends), "to": max(ends), "size": size, "signs": [index]})
    if gather:
        lines.sort(key=lambda item: -len(item["letters"]))
        for at in range(len(lines) - 1, 0, -1):
            line, left = lines[at], []
            for letter in line["letters"]:
                homes = []
                for other in lines[:at]:
                    if not other["letters"] or other["angle"] != line["angle"] or abs(other["base"] - line["base"]) > other["size"] * 0.8:
                        continue
                    free = not any(item["start"] != letter["start"] and item["from"] + (item["to"] - item["from"]) * 0.25 < letter["start"] + 0.1 < item["to"] - (item["to"] - item["from"]) * 0.25 for item in other["letters"])
                    # Its neighbours in the file tell between two lines that both have room for it.
                    beside = min((abs(item["start"] - letter["start"]) for item in other["letters"] if abs(item["signs"][0] - letter["signs"][0]) < 16), default=math.inf)
                    if free and min(item["from"] for item in other["letters"]) - other["size"] < letter["start"] < max(item["to"] for item in other["letters"]) + other["size"]:
                        homes.append((beside > other["size"] * 3 if gather == "file" else 0, abs(other["base"] - line["base"]), other))
                (min(homes, key=lambda home: home[:2])[2]["letters"] if homes else left).append(letter)
            line["letters"] = left
    apart = []
    for line in lines:
        joined, letters = [], []
        for letter in sorted(line["letters"], key=lambda item: item["start"]):
            last = joined[-1] if joined else None
            if last is not None and letter["start"] - last["start"] < 0.05:
                last["signs"].extend(letter["signs"])
                last["from"], last["to"] = min(last["from"], letter["from"]), max(last["to"], letter["to"])
            else:
                joined.append(letter)
        for letter in joined:
            # A vowel mark has a share in the place of its letter, but is not read.
            letter["marked"] = any(is_mark(signs[index]["char"]) for index in letter["signs"])
            letter["signs"] = [index for index in letter["signs"] if folded(signs[index]["char"]).strip()]
            last = letters[-1] if letters else None
            if not letter["signs"]:
                continue
            # Drawn twice to look bold: read once, and both are taken out since they lie on one place.
            if last is not None and letter["start"] - last["start"] < letter["size"] * 0.05 and signs[last["signs"][0]]["char"] == signs[letter["signs"][0]]["char"] and abs(last["to"] - letter["to"]) < letter["size"] * 0.08:
                continue
            # Two columns side by side are two lines; adjacent words on a justified line are not.
            gap = letter["from"] - last["to"] if last is not None else 0
            span = abs(words[letter["signs"][0]] - words[last["signs"][0]]) if last is not None else 0
            if gap > letter["size"] * 1.5 and span > 2 or gap > letter["size"] * 0.6 and not letter["marked"] and not last["marked"] and span > 3:
                apart.append(letters)
                letters = []
            letters.append(letter)
        if letters:
            apart.append(letters)
    # pdfium shares out the place of a joined sign among its letters in the order they are read.
    for letters in apart:
        for letter in letters:
            letter["signs"].sort(key=lambda index: -signs[index]["box"][0])
    return sorted(apart, key=lambda letters: min(index for letter in letters for index in letter["signs"]))


# Letters that never join the next one, so that a little room may follow them inside a word.
APART = re.compile("[ءآأؤإاٱةدذرزوىڈژۇۆۈۋەے]")


def by_place(signs, lines, words, joined=True, rtl=None, middle=False):
    """The lines as they are read: Arabic from the right, and the words of the other script the other way within them. Gives
    (letter, sign, room before it, whether a word can begin there). `joined`: the letters of a sign that stands for two as
    they are shared out, or the other way; `rtl`: the direction of lines in two scripts, else that of most of their letters;
    `middle`: letters by their middle, for fonts that tuck one letter under the next."""
    text = []
    for line in lines:
        pieces = []
        for letter in sorted(line, key=lambda item: item["from"] + item["to"]) if middle else line:
            chars = [signs[index]["char"] for index in letter["signs"]]
            arabic = any(ARABIC.match(char) for char in chars)
            order = letter["signs"] if joined or not arabic else letter["signs"][::-1]
            # The sign of «لله» is shared out as «هلل».
            if "".join(folded(signs[index]["char"]) for index in order) == "هلل":
                order = order[::-1]
            pieces.append((letter, "a" if arabic else "l" if any(char.isalnum() for char in chars) else "-", order))
        arabic, latin = (sum(kind == wanted for _, kind, _ in pieces) for wanted in "al")
        right = arabic > latin if rtl is None or not arabic or not latin else rtl
        if right:
            pieces.reverse()
        # What is written the other way: from its first letter to its last.
        other, at = "l" if right else "a", 0
        while at < len(pieces):
            if pieces[at][1] == other:
                last = end = at
                while end < len(pieces) and pieces[end][1] in (other, "-"):
                    last = end if pieces[end][1] == other else last
                    end += 1
                pieces[at:last + 1] = pieces[at:last + 1][::-1]
                at = last
            at += 1
        before = None
        for letter, _, order in pieces:
            room = 99.0 if before is None else (max(letter["from"], before["from"]) - min(letter["to"], before["to"])) / min(letter["size"], before["size"])
            # The place given for a vowelled letter can be that of its mark alone, which is narrow.
            loose = before is not None and (letter["marked"] or before["marked"])
            new = room > (0.17 if before is None or not ARABIC.match(text[-1][0]) or APART.match(folded(text[-1][0])[-1:]) else 0.07) or words[order[0]] != words[text[-1][1]]
            for index in order:
                text.append((signs[index]["char"], index, room * 0.4 if loose else room, new))
                room, new = 0.0, False
            before = letter
    # «ة» only ever ends a word, however narrow the space after it.
    for at in range(1, len(text)):
        if text[at - 1][0] in "ةﺓﺔ" and text[at][2] > 0.03 and ARABIC.match(text[at][0]):
            text[at] = (*text[at][:3], True)
    return text


def place_readings(signs):
    if not any(ARABIC.match(sign["char"]) for sign in signs):
        return
    # The words as the stream parts them; a vertical jump also starts a new word when a stream omits line breaks.
    words, word, prev = [], 0, None
    for sign in signs:
        if sign["char"].isspace():
            word += 1
        elif sign["origin"] is not None:
            if prev is not None and abs(sign["origin"][1] - prev[0]) > max(2.0, min(sign["size"], prev[1]) * 0.5):
                word += 1
            prev = (sign["origin"][1], sign["size"])
        words.append(word)
    seen = set()
    # Only the letters under a vowel mark are set at heights of their own.
    ways = [None, "file", "height"] if any(is_mark(sign["char"]) for sign in signs) else [None]
    heights = sorted({round(sign["origin"][1], 1): sign["size"] for sign in signs if sign["origin"] is not None and ARABIC.match(sign["char"])}.items())
    if any(0.5 < after - before < size * 0.25 for (before, size), (after, _) in zip(heights, heights[1:])):
        ways.append("beside")
    for gather in ways:
        lines = placed(signs, words, gather)
        kinds = [[(any(ARABIC.match(signs[index]["char"]) for index in letter["signs"]), any(signs[index]["char"].isalnum() for index in letter["signs"])) for letter in line] for line in lines]
        mixed = any((True, True) in line and (False, True) in line for line in kinds)
        tucked = any(before["from"] + before["to"] > after["from"] + after["to"] for line in lines for before, after in zip(line, line[1:]))
        shared = any(len(letter["signs"]) > 1 for line in lines for letter in line)
        for middle in (False, True) if tucked else (False,):
            for rtl in (None, True, False) if mixed else (None,):
                for joined in (True, False) if shared else (True,):
                    text = by_place(signs, lines, words, joined, rtl, middle)
                    order = tuple(index for _, index, _, _ in text)
                    if order not in seen:
                        seen.add(order)
                        yield text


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


def backwards(signs, places):
    """Whether Arabic letters stand from the left: «ال» of a word that was turned round, taken for «لا»."""
    starts = [signs[place]["origin"] for place in places if place is not None and ARABIC.match(signs[place]["char"]) and signs[place]["origin"] is not None and not signs[place]["angle"]]
    steps = [after[0] - before[0] for before, after in zip(starts, starts[1:]) if abs(after[1] - before[1]) < 1]
    return sum(step > 0.05 for step in steps) > sum(step < -0.05 for step in steps)


def matches(signs, literals, patterns, whole, cased=False):
    """Every place found: its signs, and how it is read there."""
    found = {}

    def add(text, places):
        chosen = frozenset(place for place in places if place is not None)
        if chosen and chosen not in found:
            at = [index for index, (_, place) in enumerate(text) if place in chosen]
            found[chosen] = " ".join(unicodedata.normalize("NFKC", "".join(char for char, _ in text[at[0]:at[-1] + 1])).split())[:80]

    placed_texts = list(place_readings(signs))
    for text in placed_texts:
        letters, places, rooms, begins = [], [], [], []
        for char, place, room, new in text:
            for item in folded(char, cased).replace(" ", ""):
                letters.append(item)
                places.append(place)
                rooms.append(room)
                begins.append(new)
                room, new = 0.0, False
        letters = "".join(letters)
        for item in literals:
            # Looked for without its spaces, since how wide they are differs from font to font.
            plain, spaces = item.replace(" ", ""), {at - count for count, at in enumerate(at for at, char in enumerate(item) if char == " ")}
            at = letters.find(plain)
            while at >= 0:
                end = at + len(plain)
                torn = any(rooms[step] > 0.35 for step in range(at + 1, end) if step - at not in spaces)
                inside = whole and (at > 0 and not begins[at] and letters[at - 1].isalnum() and plain[0].isalnum() or end < len(letters) and not begins[end] and letters[end].isalnum() and plain[-1].isalnum())
                if not torn and not inside:
                    add([(letters[step], places[step]) if step - at not in spaces else (" " + letters[step], places[step]) for step in range(at, end)], places[at:end])
                at = letters.find(plain, at + 1)
    spaced = ([piece for char, place, _, new in text for piece in ([(" ", None)] if new else []) + [(char, place)]] for text in placed_texts) if patterns else ()
    for text in (*readings(signs), *spaced):
        letters, places = searched(text, cased)
        for item in literals:
            at = letters.find(item)
            while at >= 0:
                end = at + len(item)
                inside = whole and (at > 0 and letters[at - 1].isalnum() and item[0].isalnum() or end < len(letters) and letters[end].isalnum() and item[-1].isalnum())
                if not inside and not backwards(signs, places[at:end]):
                    add(text, places[at:end])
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
                        add(text, where[match.start():match.end()])
    unique = []
    for item in sorted(found, key=lambda value: (-len(value), sorted(value))):
        if not any(item <= other for other in unique):
            unique.append(item)
    return [(item, found[item]) for item in sorted(unique, key=min)]


@functools.lru_cache(8192)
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


def covered(box, others):
    """Whether other boxes on the same line already lie over this one from end to end."""
    slack, at = (box[3] - box[1]) * 0.15, box[0]
    for left, low, right, high in sorted(others):
        if left <= at + slack and right > at and (low < (box[1] + box[3]) / 2 < high or box[1] < (low + high) / 2 < box[3]):
            at = right
    return at >= box[2] - slack


def places(sides, literals, patterns, whole, cased, padding):
    """The boxes of every match and how it reads, each place once."""
    found = []
    for signs in sides:
        before = [box for boxes, _ in found for box in boxes]
        for chosen, text in matches(signs, literals, patterns, whole, cased):
            boxes = rectangles(signs, with_marks(signs, chosen), padding)
            if not before or not all(covered(box, before) for box in boxes):
                found.append((boxes, text))
                continue
            # The same place, seen by the other reading: a letter or a vowel mark at its edge that only one of them
            # knows belongs to it.
            for box in boxes:
                room = (box[3] - box[1]) * 0.4
                for other in before:
                    if min(box[2], other[2]) - max(box[0], other[0]) > room and other[1] < (box[1] + box[3]) / 2 < other[3]:
                        other[0], other[2] = min(other[0], max(box[0], other[0] - room)), max(other[2], min(box[2], other[2] + room))
    return found


def shown(box, visible, rotation, unit):
    """From the page as stored to the page as shown, from its top left corner."""
    width, height = visible[2] - visible[0], visible[3] - visible[1]
    left, right = max(0, box[0] - visible[0]), min(width, box[2] - visible[0])
    top, bottom = max(0, visible[3] - box[3]), min(height, visible[3] - box[1])
    if right <= left or bottom <= top:
        return None
    rect = {0: [left, top, right, bottom], 90: [height - bottom, left, height - top, right], 180: [width - right, height - bottom, width - left, height - top], 270: [top, width - right, bottom, width - left]}[rotation]
    return [round(value * unit, 2) for value in rect]


def pictured(page):
    """The share of the page its largest picture takes, and whether any text on it is meant to be seen."""
    width, height = page.get_size()
    largest, seen = 0.0, False
    for item in page.get_objects(max_depth=4):
        if item.type == pdfium.FPDF_PAGEOBJ_IMAGE:
            left, bottom, right, top = item.get_bounds()
            largest = max(largest, max(0, min(right, width) - max(left, 0)) * max(0, min(top, height) - max(bottom, 0)) / (width * height or 1))
        elif item.type == pdfium.FPDF_PAGEOBJ_TEXT:
            seen = seen or pdfium.FPDFTextObj_GetTextRenderMode(item.raw) not in (pdfium.FPDF_TEXTRENDERMODE_INVISIBLE, pdfium.FPDF_TEXTRENDERMODE_CLIP)
    return largest, seen


def find(source, terms_file, report):
    with open_pdf(source) as document:
        count = len(document.pages)
    parts = min(HELPERS, math.ceil(count / PAGES_EACH))
    if parts < 2:
        found = search(source, terms_file, 1, count)
    else:
        edges = [round(count * part / parts) for part in range(parts + 1)]
        pages = [(first + 1, last) for first, last in zip(edges, edges[1:])]
        files = [f"{report}.{part}" for part in range(parts)]
        # A helper lives as long as the pipe it reads from: when this process is stopped, they all stop.
        helpers = []
        try:
            for (first, last), file in zip(pages, files):
                helpers.append(subprocess.Popen([sys.executable, *(["-I"] if sys.flags.isolated else []), os.path.abspath(__file__), source, terms_file, file, str(first), str(last)],
                                                stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)))
            said = [None] * parts
            def listen(at):
                said[at] = helpers[at].stderr.read()
            readers = [threading.Thread(target=listen, args=(at,), daemon=True) for at in range(parts)]
            for reader in readers:
                reader.start()
            for reader in readers:
                reader.join()
            for at, helper in enumerate(helpers):
                if helper.wait():
                    sys.stderr.write(said[at].decode("utf8", "replace"))
                    sys.exit(helper.returncode)
        finally:
            for helper in helpers:
                if helper.poll() is None:
                    helper.kill()
        found = {"marks": [], "noText": [], "unsure": [], "limited": False}
        for file in files:
            with open(file, encoding="utf8") as handle:
                part = json.load(handle)
            for name in ("marks", "noText", "unsure"):
                found[name] += part[name]
            if part["limited"] or len(found["marks"]) > MAX_MARKS:
                found["marks"], found["limited"] = found["marks"][:MAX_MARKS], True
                break
    no_text, unsure = found["noText"], found["unsure"]
    with open(report, "w", encoding="utf8") as handle:
        json.dump({"marks": found["marks"], "pages": count, "noText": no_text[:500], "noTextCount": len(no_text), "unsure": unsure[:500], "unsureCount": len(unsure), "limited": found["limited"]}, handle)


def search(source, terms_file, first, last):
    """What is found on these pages, counted from 1, the last one included."""
    with open(terms_file, encoding="utf8") as handle:
        terms = json.load(handle)
    cased = bool(terms.get("caseSensitive"))
    literals = sorted({literal(item, cased) for item in terms.get("literals", [])} - {""})
    try:
        patterns = [re.compile(item, re.IGNORECASE) for item in terms.get("patterns", [])]
    except re.error as error:
        raise RedactionError("invalid-request", str(error)) from error
    if not literals and not patterns:
        raise RedactionError("no-redactions")
    padding = 0.75 + min(30.0, max(0.0, float(terms.get("padding") or 0)))
    # `unsure`: pages where words can stand that the search cannot read, so that nobody takes them for searched.
    marks, no_text, unsure, limited = [], [], [], False
    document = open_pdf(source)
    geometry = []
    for page in list(document.pages)[first - 1:last]:
        unit = inherited(page, "/UserUnit")
        geometry.append((visible_box(page), rotation_of(page), float(unit) if unit is not None else 1))
    reader = pypdfium2.PdfDocument(source, password=password() or None)
    try:
        for number, (visible, rotation, unit) in enumerate(geometry, first):
            page = reader[number - 1]
            raw = characters(page)
            sides = [one_alef(signs) for signs in both_readings(document, document.pages[number - 1], raw)]
            largest, seen = pictured(page)
            page.close()
            written = any(sign["box"] is not None and not sign["char"].isspace() for signs in sides for sign in signs)
            # A scan, with or without the text a program guessed from it, letters the file gives no meaning for, or
            # letters it gives two meanings for.
            if largest > (0.05 if not written else 0.5) and not seen or sum(sign["unknown"] for sign in raw) > 2 or sum(sign["unknown"] for sign in sides[0]) > 2 or doubtful(sides):
                unsure.append(number)
            if not written:
                no_text.append(number)
                continue
            for match, (boxes, text) in enumerate(places(sides, literals, patterns, bool(terms.get("wholeWord")), cased, padding)):
                for box in boxes:
                    rect = shown(box, visible, rotation, unit)
                    if rect is not None:
                        marks.append({"page": number, "rect": rect, "text": text, "match": match})
            if len(marks) > MAX_MARKS:
                marks, limited = marks[:MAX_MARKS], True
                break
    finally:
        reader.close()
        document.close()
    return {"marks": marks, "noText": no_text, "unsure": unsure, "limited": limited}


def helper(source, terms_file, report, first, last):
    """One of several: it ends as soon as nobody holds the other end of its input any more."""
    def watch():
        sys.stdin.buffer.read()
        os._exit(1)
    threading.Thread(target=watch, daemon=True).start()
    found = search(source, terms_file, int(first), int(last))
    with open(report, "w", encoding="utf8") as handle:
        json.dump(found, handle)
    sys.stderr.flush()
    os._exit(0)


if __name__ == "__main__":
    try:
        (helper if len(sys.argv) > 4 else find)(*sys.argv[1:6])
    except (RedactionError, pikepdf.PasswordError) as error:
        sys.stderr.write(f"BAGLIB_ERROR:{getattr(error, 'code', 'encrypted')}\n{error}\n")
        sys.exit(3)
