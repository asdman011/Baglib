"""Makes printed pages look photographed, and puts them in a PDF without any text (KEY-803).

usage: photograph.py out.pdf cover.jpg lang title author page1.png page2.png ...
"""
import io, sys
import numpy as np
import pikepdf
from PIL import Image, ImageFilter
from pikepdf import Dictionary, Name

out, cover, lang, title, author, *pages = sys.argv[1:]
rng = np.random.default_rng(798)  # the same dust every time, so the file only changes when the words do


def photograph(path, index):
    page = Image.open(path).convert("L")
    page = page.rotate([0.35, -0.5, 0.45, -0.3][index % 4], resample=Image.BICUBIC, fillcolor=255).filter(ImageFilter.GaussianBlur(0.55))
    ink = 1 - np.asarray(page, dtype=np.float32) / 255
    height, width = ink.shape
    across = np.linspace(0, 1, width)[None, :]
    if lang == "ar":
        across = 1 - across  # the shadow of the binding is on the other side
    light = 1 - 0.16 * np.exp(-across * 14) - 0.03 * np.linspace(0, 1, height)[:, None]
    grain = Image.fromarray(rng.integers(0, 256, (height // 3, width // 3), dtype=np.uint8)).resize((width, height), Image.BICUBIC)
    light = light + (np.asarray(grain, dtype=np.float32) / 255 - 0.5) * 0.035
    paper = np.array([244, 236, 217], dtype=np.float32)
    print_ = np.array([44, 38, 34], dtype=np.float32)
    colour = (paper * (1 - ink[..., None]) + print_ * ink[..., None]) * light[..., None]
    return Image.fromarray(np.clip(colour, 0, 255).astype(np.uint8))


with pikepdf.new() as pdf:
    for index, path in enumerate(pages):
        picture = photograph(path, index)
        data = io.BytesIO()
        picture.save(data, "JPEG", quality=62, optimize=True)
        width, height = picture.size
        points = (width * 72 / 200, height * 72 / 200)
        image = pdf.make_stream(data.getvalue(), Type=Name.XObject, Subtype=Name.Image, Width=width, Height=height, ColorSpace=Name.DeviceRGB, BitsPerComponent=8, Filter=Name.DCTDecode)
        page = pdf.add_blank_page(page_size=points)
        page.Resources = Dictionary(XObject=Dictionary(Im0=image))
        page.Contents = pdf.make_stream(b"q %.3f 0 0 %.3f 0 0 cm /Im0 Do Q" % points)
        if index == 0:
            picture.resize((480, round(480 * height / width)), Image.LANCZOS).save(cover, quality=84)
    pdf.docinfo["/Title"] = title
    pdf.docinfo["/Author"] = author
    pdf.Root.Lang = pikepdf.String(lang)
    pdf.Root.ViewerPreferences = Dictionary(DisplayDocTitle=True, Direction=Name.R2L if lang == "ar" else Name.L2R)
    pdf.save(out, deterministic_id=True)
