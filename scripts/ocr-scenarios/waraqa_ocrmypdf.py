"""KEY-688: an OCRmyPDF engine plugin that reads with Waraqa's small line reader instead of Tesseract.

Load it with ``ocrmypdf --plugin scripts/ocr-scenarios/waraqa_ocrmypdf.py``. Each page image goes to
``waraqa_page.py --mode tesslines`` in the Waraqa venv (Tesseract finds the lines, Waraqa reads them), and the
lines come back as positioned OCR elements, so OCRmyPDF writes a normal searchable PDF (fpdf2 renderer, RTL aware).

Settings come from the environment: WARAQA_PYTHON, WARAQA_VERSION (v1 or v1-int8), WARAQA_LANG (ar or en),
WARAQA_TESSERACT, WARAQA_TESSDATA. Testing only; not part of the app.
"""
from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path

from PIL import Image

from ocrmypdf import hookimpl
from ocrmypdf.hocrtransform import BoundingBox, OcrClass, OcrElement
from ocrmypdf.pluginspec import OcrEngine, OrientationConfidence

HELPER = Path(__file__).with_name("waraqa_page.py")


class WaraqaEngine(OcrEngine):
    @staticmethod
    def version() -> str:
        return os.environ.get("WARAQA_VERSION", "v1")

    @staticmethod
    def creator_tag(options) -> str:
        return f"Waraqa {WaraqaEngine.version()} (test plugin)"

    def __str__(self) -> str:
        return f"Waraqa {self.version()}"

    @staticmethod
    def languages(options) -> set[str]:
        return {"ara", "eng"}

    @staticmethod
    def get_orientation(input_file: Path, options) -> OrientationConfidence:
        return OrientationConfidence(angle=0, confidence=0.0)

    @staticmethod
    def get_deskew(input_file: Path, options) -> float:
        return 0.0

    @staticmethod
    def supports_generate_ocr() -> bool:
        return True

    @staticmethod
    def generate_ocr(input_file: Path, options, page_number: int = 0):
        lang = os.environ.get("WARAQA_LANG", "ar")
        result = subprocess.run([
            os.environ["WARAQA_PYTHON"], str(HELPER), "--image", str(input_file), "--mode", "tesslines",
            "--version", WaraqaEngine.version(), "--lang", lang,
            "--tesseract", os.environ["WARAQA_TESSERACT"], "--tessdata", os.environ["WARAQA_TESSDATA"],
            # OCRmyPDF already runs one page per worker, so each reader stays on one thread.
            "--threads", "1",
        ], capture_output=True, check=True, env={**os.environ, "PYTHONUTF8": "1", "HF_HUB_OFFLINE": "1"})
        data = json.loads(result.stdout.decode("utf-8"))
        with Image.open(input_file) as image:
            width, height = image.size
            dpi = image.info.get("dpi", (300, 300))
            dpi = float(dpi[0] if isinstance(dpi, tuple) else dpi)
        direction = "rtl" if lang == "ar" else "ltr"
        page = OcrElement(ocr_class=OcrClass.PAGE, bbox=BoundingBox(left=0, top=0, right=width, bottom=height),
                          dpi=dpi, page_number=page_number)
        for line in data["lines"]:
            words = line["text"].split()
            if not words or "box" not in line:
                continue
            x0, y0, x1, y1 = line["box"]
            element = OcrElement(ocr_class=OcrClass.LINE, bbox=BoundingBox(left=x0, top=y0, right=x1, bottom=y1),
                                 direction=direction, language="ara" if lang == "ar" else "eng")
            # Word boxes share the line width by word length; Arabic words run from the right edge.
            total = sum(len(word) + 1 for word in words)
            cursor = 0
            for word in words:
                share = (x1 - x0) * (len(word) + 1) / total
                # The word fills its share minus one character's width, so a gap is left for the space.
                start, end = cursor, cursor + share * len(word) / (len(word) + 1)
                cursor += share
                left, right = (x1 - end, x1 - start) if direction == "rtl" else (x0 + start, x0 + end)
                element.children.append(OcrElement(ocr_class=OcrClass.WORD, text=word, direction=direction,
                                                   bbox=BoundingBox(left=left, top=y0, right=right, bottom=y1)))
            page.children.append(element)
        return page, data["text"]

    @staticmethod
    def generate_hocr(input_file: Path, output_hocr: Path, output_text: Path, options) -> None:
        raise NotImplementedError("Waraqa test engine uses generate_ocr")

    @staticmethod
    def generate_pdf(input_file: Path, output_pdf: Path, output_text: Path, options) -> None:
        raise NotImplementedError("Waraqa test engine uses generate_ocr with the fpdf2 renderer")


@hookimpl
def get_ocr_engine(options):
    return WaraqaEngine()
