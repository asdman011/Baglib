#!/usr/bin/env python3
"""Reads one page image with Waraqa (Arabic) or Tesseract (English) and prints BagLib's OCR JSON on stdout.

KEY-688. Waraqa (github.com/ieasybooks/waraqa, Apache-2.0) is an offline Arabic book OCR. On BagLib's 9
hand-checked real Arabic scans it made 2.8% letter errors against 11.5% for Tesseract, at about the same time per
page; on whole English pages Tesseract stayed better (97% of words against 85%). So this worker:

  - reads Arabic pages, and pages whose script Tesseract cannot tell, with Waraqa's full page pipeline
    (line finder, layout, couplets, tables, English words inside Arabic text);
  - hands English pages to ocrmypdf_worker.py, the engine BagLib used before, and says so in "engine".

Waraqa's models ship in <engine root>/waraqa: the 14 MB int8 reader (the same accuracy as the 24 MB one) and a layout
model stored as float16 weights (86 MB instead of 172 MB; byte-identical text on all 18 benchmark pages).
Waraqa gives line boxes, not word boxes, so each word gets a share of its line by length, from the right on
Arabic lines.
"""

import argparse
import importlib.metadata
import importlib.util
import json
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ocrmypdf_worker as tesseract_worker  # noqa: E402
from ocrmypdf_worker import WorkerError  # noqa: E402

READER_VERSION = "v1-int8"
MODEL_FILES = (f"models/{READER_VERSION}.onnx", "book/layout.onnx", "book/lines.onnx", "book/couplets.onnx", "book/english.onnx", "book/tables.onnx")
PACKAGES = ("waraqa", "cv2", "pyclipper", "onnxruntime")
ARABIC = re.compile("[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff]")
LATIN = re.compile("[A-Za-z]")


def model_root(root: Path) -> Path:
    return root / "waraqa"


def find_missing_packages(root: Path) -> list:
    missing = [name for name in PACKAGES if importlib.util.find_spec(name) is None]
    if tesseract_worker.find_tesseract(root) is None:
        missing.append("tesseract")
    return missing


def find_missing_models(root: Path) -> list:
    return [name for name in MODEL_FILES if not (model_root(root) / name).is_file()]


def get_engine_info(root: Path) -> dict:
    missing_packages = find_missing_packages(root)
    missing_models = find_missing_models(root)
    try:
        version = importlib.metadata.version("waraqa")
    except importlib.metadata.PackageNotFoundError:
        version = ""
    return {
        "id": "waraqa",
        "name": "Waraqa",
        "version": version,
        "parameters": f"Waraqa {READER_VERSION} + Tesseract 5",
        "device": "CPU",
        "modelPath": str(model_root(root)),
        "isDownloaded": not missing_models,
        "runtimeReady": not missing_packages,
        "missingPackages": missing_packages or missing_models,
        "supportedLanguages": ["ar", "en", "ar-SA", "en-US", "auto"],
    }


def default_threads() -> int:
    """Half the logical cores, at most 4: on 16 cores Waraqa then reads a page as fast as with all of them."""
    return max(1, min(4, (os.cpu_count() or 2) // 2))


def resolve_language(language: str, image: Path, root: Path) -> str:
    """"ar" or "en". Pages whose script Tesseract cannot tell (mixed or sparse) go to Waraqa, which reads both."""
    if language.lower().startswith("ar"):
        return "ar"
    if language.lower().startswith("en"):
        return "en"
    return "en" if tesseract_worker.detect_language(image, root) == "eng" else "ar"


def to_box(x0: float, y0: float, x1: float, y1: float) -> dict:
    return {"x": int(round(x0)), "y": int(round(y0)), "width": max(1, int(round(x1 - x0))), "height": max(1, int(round(y1 - y0)))}


def unrotate(box, rotation: int, width: int, height: int):
    """Maps a box on the page Waraqa turned upright back to the image as given (width x height)."""
    x0, y0, x1, y1 = box
    if rotation == 90:  # PIL ROTATE_90: (x, y) -> (y, width - x)
        return (width - y1, x0, width - y0, x1)
    if rotation == 270:  # PIL ROTATE_270: (x, y) -> (height - y, x)
        return (y0, height - x1, y1, height - x0)
    return (x0, y0, x1, y1)


def split_words(text: str, box, right_to_left: bool) -> list:
    """Gives each word a share of the line's width by its length, leaving a space-sized gap between words."""
    words = text.split()
    if not words:
        return []
    x0, y0, x1, y1 = box
    units = sum(len(word) for word in words) + len(words) - 1
    step = (x1 - x0) / max(1, units)
    result, cursor = [], 0.0
    for word in words:
        start, end = cursor, cursor + len(word) * step
        cursor = end + step
        left, right = (x1 - end, x1 - start) if right_to_left else (x0 + start, x0 + end)
        result.append({"text": word, "bbox": to_box(left, y0, right, y1)})
    return result


def read_with_waraqa(image: Path, root: Path, threads: int) -> dict:
    missing_models = find_missing_models(root)
    if missing_models:
        raise WorkerError("model-missing", missingPackages=missing_models)
    os.environ.setdefault("HF_HUB_OFFLINE", "1")
    import cv2
    from PIL import Image
    from waraqa.book.analyze import analyze_page
    from waraqa.book.convert import load_models

    cv2.setNumThreads(threads)
    models = load_models(version=READER_VERSION, model_dir=model_root(root), threads=threads)
    with Image.open(image) as picture:
        picture.load()
        width, height = picture.size
        page = analyze_page(models, "page", picture).page

    lines = []
    for line in page.in_order():
        text = tesseract_worker.clean_word(line.text)
        if not text:
            continue
        box = unrotate(line.box, page.rotation, width, height)
        right_to_left = len(ARABIC.findall(text)) >= len(LATIN.findall(text))
        words = split_words(text, box, right_to_left)
        lines.append({"text": " ".join(word["text"] for word in words), "bbox": to_box(*box), "words": words})
    tables = []
    for asset in page.assets:
        rows = [[cell.strip() for cell in row] for row in asset.cells if any(cell.strip() for cell in row)]
        if asset.label == "table" and rows:
            tables.append({"headers": rows[0], "rows": rows[1:]})
    return {"width": width, "height": height, "lines": lines, "tables": tables}


def process_image(image: Path, root: Path, language: str = "auto", page_number: int = 1, dpi: int = 300,
                  layout: str = "lines", threads: int | None = None) -> dict:
    missing_packages = find_missing_packages(root)
    if missing_packages:
        raise WorkerError("runtime-missing", missingPackages=missing_packages)
    if resolve_language(language, image, root) == "en":
        # Passing "en" on, so the Tesseract worker does not detect the script a second time.
        result = tesseract_worker.process_image(image, root, "en", page_number, dpi, layout)
        return {**result, "engine": "ocrmypdf"}

    page = read_with_waraqa(image, root, threads or default_threads())
    text = "\n".join(line["text"] for line in page["lines"])
    return {
        "pageNumber": page_number,
        "text": text,
        "markdown": text,
        "lines": page["lines"],
        "words": [word for line in page["lines"] for word in line["words"]],
        "width": page["width"],
        "height": page["height"],
        "language": "ara",
        "tables": page["tables"],
        "engine": "waraqa",
    }


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--info", action="store_true")
    parser.add_argument("--engine-root", required=True)
    parser.add_argument("--image")
    parser.add_argument("--language", default="auto")
    parser.add_argument("--page", type=int, default=1)
    parser.add_argument("--dpi", type=int, default=300)
    parser.add_argument("--layout", choices=sorted(tesseract_worker.PAGE_SEGMENTATION), default="lines")
    parser.add_argument("--threads", type=int)
    args = parser.parse_args()
    root = Path(args.engine_root)

    if args.info:
        print(json.dumps(get_engine_info(root), ensure_ascii=False))
        return
    if not args.image:
        parser.error("--image is required")
    try:
        result = process_image(Path(args.image), root, args.language, args.page, args.dpi, args.layout, args.threads)
    except WorkerError as error:
        print(json.dumps({"error": error.code, **error.details}, ensure_ascii=False))
        sys.exit(3)
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
