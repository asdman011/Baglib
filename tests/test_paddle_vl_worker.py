"""Unit tests for pure layout/preprocessing/post-cleaning helpers in paddle_vl_worker."""

import importlib.util
import sys
import unittest
from pathlib import Path
import numpy as np

WORKER = Path(__file__).resolve().parents[1] / "assets" / "ocr" / "paddle_vl_worker.py"
spec = importlib.util.spec_from_file_location("paddle_vl_worker", WORKER)
worker = importlib.util.module_from_spec(spec)
sys.modules["paddle_vl_worker"] = worker
spec.loader.exec_module(worker)


class PaddleLayoutTests(unittest.TestCase):
    def test_split_tall_row_breaks_at_blank_valley(self):
        ink = np.zeros((1000, 1000), dtype=bool)
        ink[50:150, 100:900] = True
        ink[600:700, 100:900] = True
        parts = worker.split_tall_row(ink, (100, 50, 900, 700), max_pixels=450_000)
        self.assertGreater(len(parts), 1)
        self.assertEqual(parts[0][1], 50)
        self.assertEqual(parts[-1][3], 700)

    def test_blocks_from_rows_caps_pixel_area(self):
        rows = [(0, y * 100, 1000, y * 100 + 80) for y in range(10)]
        blocks = worker.blocks_from_rows(rows, max_pixels=450_000)
        self.assertGreater(len(blocks), 1)
        for block in blocks:
            r0 = block["rows"][0]
            r1 = block["rows"][-1]
            area = (max(r[2] for r in block["rows"]) - min(r[0] for r in block["rows"])) * (r1[3] - r0[1])
            self.assertLessEqual(area, 450_000)

    def test_clean_output_strips_bidi_and_normalizes_nfc(self):
        raw = "\u200fالسَّلَامُ\u200e عَلَيْكُمْ"
        self.assertEqual(worker.clean_output(raw), "السَّلَامُ عَلَيْكُمْ")


if __name__ == "__main__":
    unittest.main()
