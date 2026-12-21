"""KEY-688: English test pages for the OCR scenario benchmark.

Pages are rendered at 300 dpi from the user's real English PDFs (they carry a text layer), then made scan-like
with the benchmark's own degradation. The PDF's own text for that page is the ground truth. Outputs go to
.baglib-data/ocr-gt-en (never committed). Run with the PDF engine Python.
"""
import json, subprocess, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "ocr-benchmark"))
import benchmark  # noqa: E402
POPPLER = next((ROOT / ".baglib-data" / "pdf-engine" / "poppler").rglob("pdftoppm.exe")).parent
OUT = ROOT / ".baglib-data" / "ocr-gt-en"
REAL = ROOT / "tests" / "real-files" / "pdf" / "en" / "text-layer"
BOOKS = {
    "newsci": (REAL / "New Scientist International Edition - 19_November_2016.pdf", [8, 20, 36, 44], "magazine, columns"),
    "lyrics": (REAL / "Why lyrics last_ evolution, cognition, and Shakesp.pdf", [25, 60, 110, 150, 200], "book prose"),
}
(OUT / "pages").mkdir(parents=True, exist_ok=True)
manifest = []
for key, (pdf, pages, layout) in BOOKS.items():
    for number in pages:
        page_id = f"{key}_p{number}"
        stem = OUT / "pages" / f"{page_id}_clean"
        subprocess.run([str(POPPLER / "pdftoppm.exe"), "-f", str(number), "-l", str(number), "-r", "300", "-gray", "-png", "-singlefile", str(pdf), str(stem)], check=True)
        benchmark.scan_like(stem.with_suffix(".png"), OUT / "pages" / f"{page_id}.png", number)
        stem.with_suffix(".png").unlink()
        text = subprocess.run([str(POPPLER / "pdftotext.exe"), "-f", str(number), "-l", str(number), "-enc", "UTF-8", str(pdf), "-"], capture_output=True, check=True).stdout.decode("utf-8")
        (OUT / f"{page_id}.txt").write_text(text, encoding="utf-8")
        manifest.append({"id": page_id, "book": pdf.name, "page": number, "layout": layout, "kind": "rendered-scan-like"})
        print(page_id, len(text.split()), "words")
(OUT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
