"""What a PDF holds outside and on its pages. Usage: look.py file word..."""
import json
import sys
import unicodedata

import pikepdf
import pypdfium2 as pdfium

path, words = sys.argv[1], sys.argv[2:]


def plain(text):
    return "".join(char for char in unicodedata.normalize("NFKC", text).casefold() if not unicodedata.combining(char))


def strings(obj, seen, found):
    if isinstance(obj, pikepdf.String):
        found.append(str(obj))
    elif isinstance(obj, (pikepdf.Dictionary, pikepdf.Stream, pikepdf.Array)):
        if obj.objgen != (0, 0):
            if obj.objgen in seen:
                return
            seen.add(obj.objgen)
        for value in obj if isinstance(obj, pikepdf.Array) else [value for key, value in obj.items()]:
            strings(value, seen, found)


sys.setrecursionlimit(20000)
with pikepdf.open(path) as pdf:
    with pdf.open_outline() as outline:
        titles, pending = [], list(outline.root)
        while pending:
            item = pending.pop(0)
            titles.append(item.title)
            pending.extend(item.children)
    found, seen = [], set()
    strings(pdf.trailer, seen, found)
    xmp = pdf.Root.Metadata.read_bytes().decode("utf8", "replace") if "/Metadata" in pdf.Root else ""
    info = {key: str(value) for key, value in pdf.docinfo.items()}
    tagged = "/StructTreeRoot" in pdf.Root
document = pdfium.PdfDocument(path)
pages = [document[index].get_textpage().get_text_range() for index in range(len(document))]
print(json.dumps({
    "pages": len(pages), "titles": titles, "info": info, "tagged": tagged,
    "hidden": {word: sum(plain(word) in plain(text) for text in [*found, xmp]) for word in words},
    "onPages": {word: [number + 1 for number, text in enumerate(pages) if plain(word) in plain(text)] for word in words},
    "empty": sum(not text.strip() for text in pages),
}))
