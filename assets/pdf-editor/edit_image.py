"""Changes one picture on one page of a PDF (KEY-508): delete, replace, rotate, flip, or put a link over it.

usage: edit_image.py SOURCE REQUEST.json OUTPUT
REQUEST: {"page": 1, "rect": [x0, y0, x1, y1], "action": "...", "image": "file", "url": "https://...", "target": 3}
The rectangle is in points on the page as it is shown, from its top left corner. The picture is found by where it is
drawn, inside forms too; a picture used elsewhere in the document stays as it is there.
"""
import io
import json
import os
import sys
import zlib

import pikepdf
from pikepdf import Array, Dictionary, Name, Operator, String

MAX_DEPTH = 12


class EditError(Exception):
    def __init__(self, code, detail=""):
        super().__init__(detail or code)
        self.code = code


def inherited(page, key):
    node = page.obj
    while node is not None:
        if key in node:
            return node[key]
        node = node.get("/Parent")
    return None


def visible_box(page):
    media = [float(item) for item in inherited(page, "/MediaBox")]
    crop = inherited(page, "/CropBox")
    crop = [float(item) for item in crop] if crop is not None else media
    left, right = sorted((media[0], media[2]))
    bottom, top = sorted((media[1], media[3]))
    box = [max(left, min(crop[0], crop[2])), max(bottom, min(crop[1], crop[3])), min(right, max(crop[0], crop[2])), min(top, max(crop[1], crop[3]))]
    return box if box[2] > box[0] and box[3] > box[1] else [left, bottom, right, top]


def multiply(m, n):
    """The matrix that applies m, then n."""
    return (m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
            m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5])


def apply(m, x, y):
    return m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]


def bounds(m):
    points = [apply(m, x, y) for x, y in ((0, 0), (1, 0), (0, 1), (1, 1))]
    return [min(p[0] for p in points), min(p[1] for p in points), max(p[0] for p in points), max(p[1] for p in points)]


def shown(rect, box, rotation):
    """A rectangle of the page as it is shown, from its top left corner."""
    width, height = box[2] - box[0], box[3] - box[1]
    points = []
    for x, y in ((rect[0] - box[0], rect[1] - box[1]), (rect[2] - box[0], rect[3] - box[1])):
        points.append({0: (x, height - y), 90: (y, x), 180: (width - x, y), 270: (height - y, width - x)}[rotation])
    return [min(points[0][0], points[1][0]), min(points[0][1], points[1][1]), max(points[0][0], points[1][0]), max(points[0][1], points[1][1])]


def pictures(owner, resources, ctm, path, found, depth=0):
    if depth > MAX_DEPTH:
        return
    stack = []
    objects = resources.get("/XObject") if resources is not None else None
    for index, instruction in enumerate(pikepdf.parse_content_stream(owner)):
        operator = str(instruction.operator)
        if operator == "q":
            stack.append(ctm)
        elif operator == "Q":
            if stack:
                ctm = stack.pop()
        elif operator == "cm":
            ctm = multiply(tuple(float(item) for item in instruction.operands), ctm)
        elif operator == "INLINE IMAGE":
            found.append({"path": path + [index], "ctm": ctm, "bounds": bounds(ctm)})
        elif operator == "Do" and objects is not None:
            target = objects.get(str(instruction.operands[0]))
            if target is None:
                continue
            kind = target.get("/Subtype")
            if kind == Name.Image:
                found.append({"path": path + [index], "ctm": ctm, "bounds": bounds(ctm)})
            elif kind == Name.Form:
                matrix = tuple(float(item) for item in target.get("/Matrix", [1, 0, 0, 1, 0, 0]))
                pictures(target, target.get("/Resources", resources), multiply(matrix, ctm), path + [index], found, depth + 1)


def size_of(ctm):
    return (ctm[0] ** 2 + ctm[1] ** 2) ** 0.5 or 1, (ctm[2] ** 2 + ctm[3] ** 2) ** 0.5 or 1


def embed(document, filename):
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = 200_000_000
    with open(filename, "rb") as handle:
        data = handle.read()
    with Image.open(io.BytesIO(data)) as image:
        width, height = image.size
        if image.format == "JPEG" and image.mode in ("L", "RGB") and not image.getexif().get(274, 1) > 1:
            space = Name.DeviceGray if image.mode == "L" else Name.DeviceRGB
            stream = document.make_stream(data)
            stream.stream_dict = Dictionary(Type=Name.XObject, Subtype=Name.Image, Width=width, Height=height, ColorSpace=space, BitsPerComponent=8, Filter=Name.DCTDecode)
            return stream, width, height
        from PIL import ImageOps
        image = ImageOps.exif_transpose(image)
        width, height = image.size
        alpha = None
        if image.mode in ("RGBA", "LA") or "transparency" in image.info:
            image = image.convert("RGBA")
            channel = image.getchannel("A")
            if channel.getextrema()[0] < 255:
                alpha = document.make_stream(zlib.compress(channel.tobytes(), 6))
                alpha.stream_dict = Dictionary(Type=Name.XObject, Subtype=Name.Image, Width=width, Height=height, ColorSpace=Name.DeviceGray, BitsPerComponent=8, Filter=Name.FlateDecode)
        colours = image.convert("RGB")
        stream = document.make_stream(zlib.compress(colours.tobytes(), 6))
        stream.stream_dict = Dictionary(Type=Name.XObject, Subtype=Name.Image, Width=width, Height=height, ColorSpace=Name.DeviceRGB, BitsPerComponent=8, Filter=Name.FlateDecode)
        if alpha is not None:
            stream.SMask = alpha
        return stream, width, height


def wrapped(matrix, instruction):
    return [pikepdf.ContentStreamInstruction([], Operator("q")), pikepdf.ContentStreamInstruction([round(value, 6) for value in matrix], Operator("cm")),
            instruction, pikepdf.ContentStreamInstruction([], Operator("Q"))]


def centred(fx, fy, matrix=(1, 0, 0, 1, 0, 0)):
    """`matrix` in the unit square, then a share of it, in its middle."""
    return multiply(matrix, (fx, 0, 0, fy, (1 - fx) / 2, (1 - fy) / 2))


def own_resources(resources):
    copy = Dictionary(dict(resources)) if resources is not None else Dictionary()
    copy.XObject = Dictionary(dict(copy.get("/XObject", {})))
    return copy


def fresh(objects, base):
    number = 1
    while f"/{base}{number}" in objects:
        number += 1
    return f"/{base}{number}"


def changed(document, owner, resources, path, change):
    """New content and resources of `owner` in which the instruction at `path` is changed."""
    instructions = list(pikepdf.parse_content_stream(owner))
    index = path[0]
    instruction = instructions[index]
    mine = own_resources(resources)
    if len(path) == 1:
        instructions[index:index + 1] = change(instruction, mine)
    else:
        old = mine.XObject[str(instruction.operands[0])]
        content, inner = changed(document, old, old.get("/Resources", resources), path[1:], change)
        form = document.make_stream(content)
        entries = {key: value for key, value in old.stream_dict.items() if key not in ("/Length", "/Filter", "/DecodeParms")}
        form.stream_dict = Dictionary(entries)
        form.Resources = inner
        name = fresh(mine.XObject, "BagLibForm")
        mine.XObject[name] = form
        instructions[index] = pikepdf.ContentStreamInstruction([Name(name)], Operator("Do"))
    used = {str(item.operands[0]) for item in instructions if str(item.operator) == "Do"}
    for name in [key for key in mine.XObject.keys() if key not in used]:
        if path and len(path) == 1 and str(instruction.operator) == "Do" and name == str(instruction.operands[0]):
            del mine.XObject[name]
    return pikepdf.unparse_content_stream(instructions), mine


def has_applied_signature(document):
    form = document.Root.get("/AcroForm")
    pending = list(form.get("/Fields", [])) if form is not None else []
    while pending:
        field = pending.pop()
        if field.get("/FT") == Name.Sig and "/V" in field:
            return True
        pending.extend(field.get("/Kids", []))
    return False


def edit(source, request, output):
    try:
        document = pikepdf.open(source, password=os.environ.get("BAGLIB_PDF_PASSWORD", ""))
    except pikepdf.PasswordError as error:
        raise EditError("encrypted") from error
    with document:
        if has_applied_signature(document):
            raise EditError("signed-document-locked")
        number, rect, action = int(request["page"]), [float(item) for item in request["rect"]], request["action"]
        if number < 1 or number > len(document.pages) or len(rect) != 4:
            raise EditError("invalid-request")
        page = document.pages[number - 1]
        box, rotation = visible_box(page), int(inherited(page, "/Rotate") or 0) % 360
        found = []
        pictures(page, inherited(page, "/Resources"), (1, 0, 0, 1, 0, 0), [], found)

        def distance(item):
            return max(abs(a - b) for a, b in zip(shown(item["bounds"], box, rotation), rect))
        # The last of those drawn at the same place is the one that is seen.
        best = min(reversed(found), key=distance, default=None)
        tolerance = max(2.5, 0.01 * max(rect[2] - rect[0], rect[3] - rect[1]))
        if best is None or distance(best) > tolerance:
            raise EditError("unsupported", "the picture was not found")
        width, height = size_of(best["ctm"])
        before = len(found)

        if action == "link":
            area = [round(value, 2) for value in best["bounds"]]
            link = Dictionary(Type=Name.Annot, Subtype=Name.Link, Rect=Array(area), Border=Array([0, 0, 0]), F=4)
            if request.get("url"):
                link.A = Dictionary(S=Name.URI, URI=String(str(request["url"])))
            else:
                target = int(request.get("target") or 0)
                if target < 1 or target > len(document.pages):
                    raise EditError("invalid-request")
                link.Dest = Array([document.pages[target - 1].obj, Name.Fit])
            annotations = list(page.obj.get("/Annots", []))
            page.obj.Annots = Array([*annotations, document.make_indirect(link)])
        else:
            if action == "replace":
                stream, iw, ih = embed(document, request["image"])
                share = min(width / iw, height / ih)

                def change(_, resources):
                    name = fresh(resources.XObject, "BagLibPicture")
                    resources.XObject[name] = stream
                    return wrapped(centred(iw * share / width, ih * share / height), pikepdf.ContentStreamInstruction([Name(name)], Operator("Do")))
            elif action == "delete":
                def change(_, resources):
                    return []
            elif action in ("rotate-right", "rotate-left"):
                turn = (0, -1, 1, 0, 0, 1) if action == "rotate-right" else (0, 1, -1, 0, 1, 0)
                share = min(width / height, height / width)

                def change(instruction, resources):
                    return wrapped(centred(height * share / width, width * share / height, turn), instruction)
            elif action in ("flip-horizontal", "flip-vertical"):
                def change(instruction, resources):
                    return wrapped((-1, 0, 0, 1, 1, 0) if action == "flip-horizontal" else (1, 0, 0, -1, 0, 1), instruction)
            else:
                raise EditError("invalid-request")
            content, resources = changed(document, page, inherited(page, "/Resources"), best["path"], change)
            page.obj.Contents = document.make_stream(content)
            page.obj.Resources = resources
            # A page's small picture shows it as it was.
            if "/Thumb" in page.obj:
                del page.obj["/Thumb"]
        document.remove_unreferenced_resources()
        document.save(output, encryption=document.is_encrypted, object_stream_mode=pikepdf.ObjectStreamMode.generate)
    with pikepdf.open(output, password=os.environ.get("BAGLIB_PDF_PASSWORD", "")) as result:
        page = result.pages[number - 1]
        left = []
        pictures(page, inherited(page, "/Resources"), (1, 0, 0, 1, 0, 0), [], left)
        if len(left) != before - (1 if action == "delete" else 0):
            raise EditError("invalid-output", "the page does not have the pictures it should have")


def main():
    try:
        with open(sys.argv[2], encoding="utf8") as handle:
            request = json.load(handle)
        edit(sys.argv[1], request, sys.argv[3])
    except EditError as error:
        sys.stderr.write(f"BAGLIB_ERROR:{error.code}\n{error}\n")
        sys.exit(3)


if __name__ == "__main__":
    main()
