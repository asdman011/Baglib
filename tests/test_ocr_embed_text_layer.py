import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

import pikepdf
import pymupdf
import pypdfium2

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "assets" / "pdf-editor"))
import baglib_marks


def _make_image_only_pdf(path: Path, width: float = 595.0, height: float = 842.0) -> None:
    doc = pymupdf.open()
    doc.new_page(width=width, height=height)
    doc.save(str(path))
    doc.close()


def _make_text_pdf(path: Path, text: str = "Existing native text layer") -> None:
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    page.insert_text((72, 100), text, fontsize=14)
    doc.save(str(path))
    doc.close()


class TestOcrEmbedTextLayer(unittest.TestCase):
    def test_arabic_word_order_positions_and_no_duplicates(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            src = tmp / "ar_scan.pdf"
            out1 = tmp / "ar_out1.pdf"
            out2 = tmp / "ar_out2.pdf"
            payload_path = tmp / "payload.json"
            _make_image_only_pdf(src, 595.0, 842.0)

            # Image dimensions 595x842 (1:1 with PDF points for exact box assertion)
            # RTL line: "العلم" (rightmost) then "نور" (leftmost)
            payload = {
                "items": [],
                "bookmarks": [],
                "ocrPages": [
                    {
                        "pageNumber": 1,
                        "width": 595,
                        "height": 842,
                        "text": "العلم نور",
                        "lines": [
                            {
                                "text": "العلم نور",
                                "bbox": {"x": 250, "y": 100, "width": 160, "height": 24},
                                "words": [
                                    # Intentionally provide in reverse order to verify RTL sorting
                                    {"text": "نور", "bbox": {"x": 250, "y": 100, "width": 50, "height": 24}},
                                    {"text": "العلم", "bbox": {"x": 330, "y": 100, "width": 80, "height": 24}},
                                ],
                            }
                        ],
                        "words": [
                            {"text": "نور", "bbox": {"x": 250, "y": 100, "width": 50, "height": 24}},
                            {"text": "العلم", "bbox": {"x": 330, "y": 100, "width": 80, "height": 24}},
                        ],
                    }
                ],
            }
            payload_path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")

            baglib_marks.write(str(src), str(out1), str(payload_path))

            # Verify invisible render mode 3 is in content stream
            with pikepdf.open(out1) as pdf:
                raw_stream = b"".join(
                    s.read_bytes() for s in pdf.pages[0].obj.Contents
                ) if isinstance(pdf.pages[0].obj.Contents, pikepdf.Array) else pdf.pages[0].obj.Contents.read_bytes()
                self.assertIn(b"3 Tr", raw_stream)

            # Verify PyMuPDF extraction & positions within a few points
            doc = pymupdf.open(str(out1))
            try:
                text = doc[0].get_text("text")
                self.assertIn("العلم", text)
                self.assertIn("نور", text)
                self.assertLess(text.index("العلم"), text.index("نور"))

                words = doc[0].get_text("words")
                by_word = {w[4]: w for w in words}
                self.assertIn("العلم", by_word)
                self.assertIn("نور", by_word)
                self.assertAlmostEqual(by_word["نور"][0], 250.0, delta=4.0)
                self.assertAlmostEqual(by_word["العلم"][0], 330.0, delta=20.0)
                self.assertAlmostEqual(by_word["العلم"][1], 100.0, delta=8.0)
            finally:
                doc.close()

            # Verify pypdfium2 extraction order
            pdoc = pypdfium2.PdfDocument(str(out1))
            try:
                tp = pdoc[0].get_textpage()
                extracted = tp.get_text_range()
                tp.close()
                self.assertIn("العلم", extracted)
                self.assertIn("نور", extracted)
                self.assertLess(extracted.index("العلم"), extracted.index("نور"))
            finally:
                pdoc.close()

            # Repeat save on out1 must be a no-op (no duplicate text)
            baglib_marks.write(str(out1), str(out2), str(payload_path))
            doc2 = pymupdf.open(str(out2))
            try:
                words2 = doc2[0].get_text("words")
                self.assertEqual(len([w for w in words2 if w[4] == "العلم"]), 1)
                self.assertEqual(len([w for w in words2 if w[4] == "نور"]), 1)
            finally:
                doc2.close()

    def test_english_word_order_and_positions(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            src = tmp / "en_scan.pdf"
            out = tmp / "en_out.pdf"
            payload_path = tmp / "payload.json"
            _make_image_only_pdf(src, 595.0, 842.0)

            payload = {
                "items": [],
                "bookmarks": [],
                "ocrPages": [
                    {
                        "pageNumber": 1,
                        "width": 595,
                        "height": 842,
                        "text": "Knowledge begins here",
                        "lines": [
                            {
                                "text": "Knowledge begins here",
                                "bbox": {"x": 72, "y": 140, "width": 240, "height": 20},
                                "words": [
                                    {"text": "here", "bbox": {"x": 250, "y": 140, "width": 60, "height": 20}},
                                    {"text": "Knowledge", "bbox": {"x": 72, "y": 140, "width": 100, "height": 20}},
                                    {"text": "begins", "bbox": {"x": 180, "y": 140, "width": 62, "height": 20}},
                                ],
                            }
                        ],
                        "words": [
                            {"text": "here", "bbox": {"x": 250, "y": 140, "width": 60, "height": 20}},
                            {"text": "Knowledge", "bbox": {"x": 72, "y": 140, "width": 100, "height": 20}},
                            {"text": "begins", "bbox": {"x": 180, "y": 140, "width": 62, "height": 20}},
                        ],
                    }
                ],
            }
            payload_path.write_text(json.dumps(payload), encoding="utf-8")

            baglib_marks.write(str(src), str(out), str(payload_path))

            doc = pymupdf.open(str(out))
            try:
                text = doc[0].get_text("text")
                self.assertIn("Knowledge", text)
                self.assertIn("begins", text)
                self.assertIn("here", text)
                self.assertLess(text.index("Knowledge"), text.index("begins"))
                self.assertLess(text.index("begins"), text.index("here"))

                words = {w[4]: w for w in doc[0].get_text("words")}
                self.assertAlmostEqual(words["Knowledge"][0], 72.0, delta=4.0)
                self.assertAlmostEqual(words["begins"][0], 180.0, delta=4.0)
                self.assertAlmostEqual(words["here"][0], 250.0, delta=4.0)
            finally:
                doc.close()

    def test_noop_on_page_with_existing_text_layer(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            src = tmp / "has_text.pdf"
            out = tmp / "has_text_out.pdf"
            payload_path = tmp / "payload.json"
            _make_text_pdf(src, "Native text already present")

            payload = {
                "items": [],
                "bookmarks": [],
                "ocrPages": [
                    {
                        "pageNumber": 1,
                        "width": 595,
                        "height": 842,
                        "text": "Duplicate OCR should not appear",
                        "words": [
                            {"text": "Duplicate", "bbox": {"x": 72, "y": 200, "width": 90, "height": 20}},
                        ],
                    }
                ],
            }
            payload_path.write_text(json.dumps(payload), encoding="utf-8")

            baglib_marks.write(str(src), str(out), str(payload_path))

            doc = pymupdf.open(str(out))
            try:
                text = doc[0].get_text("text")
                self.assertIn("Native text already present", text)
                self.assertNotIn("Duplicate", text)
            finally:
                doc.close()

    def test_real_arabic_tahafut_p50_preserves_word_spaces(self):
        real_pdf = Path(__file__).resolve().parents[1] / "tests" / "real-files" / "pdf" / "ar" / "scanned-image-only" / "تهافت الفلاسفة.pdf"
        if not real_pdf.exists():
            self.skipTest("Real Arabic fixture not present")
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            copy_pdf = tmp / "tahafut-copy.pdf"
            out_pdf = tmp / "tahafut-embedded.pdf"
            payload_path = tmp / "payload.json"
            shutil.copy2(real_pdf, copy_pdf)

            payload = {
                "items": [],
                "bookmarks": [],
                "ocrPages": [
                    {
                        "pageNumber": 50,
                        "width": 951,
                        "height": 1393,
                        "text": "وإذا كانت هذه الآراء",
                        "lines": [
                            {
                                "text": "وإذا كانت هذه الآراء",
                                "bbox": {"x": 450, "y": 170, "width": 320, "height": 34},
                                "words": [
                                    {"text": "وإذا", "bbox": {"x": 700, "y": 170, "width": 70, "height": 34}},
                                    {"text": "كانت", "bbox": {"x": 615, "y": 170, "width": 75, "height": 34}},
                                    {"text": "هذه", "bbox": {"x": 540, "y": 170, "width": 65, "height": 34}},
                                    {"text": "الآراء", "bbox": {"x": 450, "y": 170, "width": 80, "height": 34}},
                                ],
                            }
                        ],
                        "words": [
                            {"text": "وإذا", "bbox": {"x": 700, "y": 170, "width": 70, "height": 34}},
                            {"text": "كانت", "bbox": {"x": 615, "y": 170, "width": 75, "height": 34}},
                            {"text": "هذه", "bbox": {"x": 540, "y": 170, "width": 65, "height": 34}},
                            {"text": "الآراء", "bbox": {"x": 450, "y": 170, "width": 80, "height": 34}},
                        ],
                    }
                ],
            }
            payload_path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")

            baglib_marks.write(str(copy_pdf), str(out_pdf), str(payload_path))

            doc = pymupdf.open(str(out_pdf))
            try:
                p50_text = doc[49].get_text("text")
                self.assertIn("وإذا كانت هذه", p50_text)
            finally:
                doc.close()

            pdoc = pypdfium2.PdfDocument(str(out_pdf))
            try:
                tp = pdoc[49].get_textpage()
                p50_pdfium = tp.get_text_range()
                tp.close()
                self.assertIn("وإذا كانت هذه", p50_pdfium)
            finally:
                pdoc.close()


if __name__ == "__main__":
    unittest.main()
