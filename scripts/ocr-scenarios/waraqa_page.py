"""KEY-688: read one page with Waraqa's small line reader, three ways (run with the Waraqa venv Python).

  alone      the reader by itself: lines are told apart by the blank rows between them
  ownlines   the reader with Waraqa's own 5 MB line finder (PaddleOCR PP-OCRv5 detector)
  tesslines  Tesseract finds the lines (its TSV line boxes, in its reading order); the reader reads each one

Every mode reads each line with the Arabic reader, then, like Waraqa's own book pipeline, asks the 8 MB English
reader about lines that look Latin and keeps whichever is more confident. Prints one JSON object: the text, the
line boxes (tesslines only), and the model-load and reading times so cold and warm cost can be told apart.
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import os
import subprocess
import sys
import time
from pathlib import Path

started = time.perf_counter()
import numpy as np  # noqa: E402
from huggingface_hub import hf_hub_download  # noqa: E402
from waraqa.ocr import Waraqa, line_crops, to_gray  # noqa: E402
from waraqa.book.english import EnglishReader, maybe_english  # noqa: E402

REPO = "ieasybooks-org/waraqa"


def tesseract_lines(image: Path, lang: str, tesseract: str, tessdata: str) -> list[tuple[int, int, int, int]]:
    env = {**os.environ, "TESSDATA_PREFIX": tessdata}
    out = subprocess.run([tesseract, str(image), "stdout", "-l", "ara" if lang == "ar" else "eng", "--psm", "3", "tsv"],
                         capture_output=True, env=env, check=True).stdout.decode("utf-8", "replace")
    boxes: dict[tuple, list[int]] = {}
    order: list[tuple] = []
    for row in csv.DictReader(io.StringIO(out), delimiter="\t", quoting=csv.QUOTE_NONE):
        if row.get("level") != "5" or not (row.get("text") or "").strip():
            continue
        key = (row["page_num"], row["block_num"], row["par_num"], row["line_num"])
        x, y, w, h = (int(row[k]) for k in ("left", "top", "width", "height"))
        if key not in boxes:
            boxes[key] = [x, y, x + w, y + h]
            order.append(key)
        else:
            b = boxes[key]
            boxes[key] = [min(b[0], x), min(b[1], y), max(b[2], x + w), max(b[3], y + h)]
    return [tuple(boxes[k]) for k in order]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--image", required=True)
    parser.add_argument("--mode", choices=["alone", "ownlines", "tesslines"], required=True)
    parser.add_argument("--version", default="v1")
    parser.add_argument("--lang", choices=["ar", "en"], default="ar")
    parser.add_argument("--tesseract")
    parser.add_argument("--tessdata")
    parser.add_argument("--threads", type=int, default=0)
    args = parser.parse_args()
    threads = args.threads or None

    reader = Waraqa(hf_hub_download(REPO, f"models/{args.version}.onnx"), threads=threads,
                    lines=hf_hub_download(REPO, "book/lines.onnx") if args.mode == "ownlines" else None)
    english = EnglishReader(hf_hub_download(REPO, "book/english.onnx"), threads=threads)
    loaded = time.perf_counter()

    gray = to_gray(args.image)
    boxes: list[tuple[int, int, int, int]] = []
    if args.mode == "tesslines":
        boxes = tesseract_lines(Path(args.image), args.lang, args.tesseract, args.tessdata)
        crops = []
        for x0, y0, x1, y1 in boxes:
            pad = max(2, round(0.25 * (y1 - y0)))
            crops.append(gray[max(0, y0 - pad):y1 + pad, max(0, x0 - pad):x1 + pad])
        recs = reader.recognize(crops, crop=True, split=False) if crops else []
    else:
        crops = line_crops(gray, True, reader.finder.detect if reader.finder else None)
        recs = reader.recognize(crops, crop=False, split=False)

    lines = []
    for index, (crop, rec) in enumerate(zip(crops, recs)):
        text = rec.text
        if maybe_english(rec.visual, rec.confidence):
            latin, confidence = english.read(crop)
            if latin and confidence > rec.confidence:
                text = latin
        entry = {"text": text}
        if boxes:
            entry["box"] = list(boxes[index])
        lines.append(entry)
    done = time.perf_counter()
    sys.stdout.buffer.write(json.dumps({
        "text": "\n".join(line["text"] for line in lines if line["text"]),
        "lines": lines,
        "loadSeconds": round(loaded - started, 3),
        "readSeconds": round(done - loaded, 3),
    }, ensure_ascii=False).encode("utf-8"))


if __name__ == "__main__":
    main()
