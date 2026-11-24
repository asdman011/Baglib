"""Layout logic and deskew box-mapping tests for the PaddleOCR-VL worker; no model is loaded here."""
import importlib.util
import unittest
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

WORKER = Path(__file__).resolve().parent.parent / "assets" / "ocr" / "paddle_vl_worker.py"
spec = importlib.util.spec_from_file_location("paddle_vl_worker", WORKER)
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)


def page(width, height, strokes):
    pixels = np.full((height, width, 3), 255, dtype=np.uint8)
    for x0, y0, x1, y1 in strokes:
        pixels[y0:y1, x0:x1] = 0
    return Image.fromarray(pixels)


def text_rows(x0, x1, count, top=100, step=50):
    return [(x0, top + i * step, x1, top + i * step + 20) for i in range(count)]


class PlanRegionsTests(unittest.TestCase):
    def test_arabic_groups_rows_into_blocks_within_pixel_limit(self):
        # Replaced old single-line test: Arabic now groups rows into blocks <= ARABIC_MAX_BLOCK_PIXELS
        image = page(1000, 800, text_rows(100, 900, 10))
        regions = worker.plan_regions(image, arabic=True)
        self.assertGreaterEqual(len(regions), 1)
        self.assertTrue(all(r["kind"] == "block" for r in regions))
        for region in regions:
            rows = region["rows"]
            area = (max(r[2] for r in rows) - min(r[0] for r in rows)) * (rows[-1][3] - rows[0][1])
            self.assertLessEqual(area, worker.ARABIC_MAX_BLOCK_PIXELS)
        tops = [row[1] for region in regions for row in region["rows"]]
        self.assertEqual(tops, sorted(tops))

    def test_arabic_splits_tall_band_at_valley_within_pixel_limit(self):
        # Replaced old tall-figure test: tall multi-line Arabic bands split at blank valleys <= ARABIC_MAX_BLOCK_PIXELS
        ink = np.zeros((1200, 1000), dtype=bool)
        ink[50:200, 100:900] = True
        ink[1000:1150, 100:900] = True
        parts = worker.split_tall_row(ink, (100, 50, 900, 1150), max_pixels=worker.ARABIC_MAX_BLOCK_PIXELS)
        self.assertGreater(len(parts), 1)
        self.assertEqual(parts[0][1], 50)
        self.assertEqual(parts[-1][3], 1150)

    def test_latin_page_fits_blocks_inside_the_model_pixel_limit(self):
        image = page(1400, 2000, text_rows(100, 1300, 36))
        regions = worker.plan_regions(image, arabic=False)
        self.assertGreater(len(regions), 1)
        for region in regions:
            rows = region["rows"]
            area = (max(r[2] for r in rows) - min(r[0] for r in rows)) * (rows[-1][3] - rows[0][1])
            self.assertLessEqual(area, worker.MAX_BLOCK_PIXELS)

    def test_latin_columns_are_read_one_after_the_other(self):
        strokes = [(100, 40, 900, 60)] + text_rows(100, 460, 12) + text_rows(540, 900, 12)
        regions = worker.plan_regions(page(1000, 800, strokes), arabic=False)
        starts = [row[0] for region in regions for row in region["rows"]]
        self.assertEqual(starts[0], min(starts))  # the heading comes first
        columns = starts[1:]
        self.assertEqual(columns, sorted(columns))
        self.assertGreater(max(columns), 500)

    def test_blank_page_has_no_regions(self):
        self.assertEqual(worker.plan_regions(page(400, 400, []), arabic=False), [])


class OutputTests(unittest.TestCase):
    def test_words_run_right_to_left_in_arabic(self):
        lines = worker.estimate_lines("الأولى الثانية", [(100, 10, 500, 40)], rtl=True)
        first, second = lines[0]["words"]
        self.assertGreater(first["bbox"]["x"], second["bbox"]["x"])
        self.assertAlmostEqual(first["bbox"]["x"] + first["bbox"]["width"], 500, delta=1)

    def test_words_spread_over_every_row_of_a_block(self):
        rows = [(0, 0, 400, 20), (0, 30, 400, 50)]
        lines = worker.estimate_lines("one two three four five six", rows, rtl=False)
        self.assertEqual(len(lines), 2)
        self.assertEqual(" ".join(line["text"] for line in lines), "one two three four five six")

    def test_runaway_repetition_is_collapsed(self):
        self.assertEqual(worker.clean_output("17" + "1" * 80), "171")

    def test_clean_output_strips_bidi_and_normalizes_nfc(self):
        raw = "\u200fالسَّلَامُ\u200e عَلَيْكُمْ"
        self.assertEqual(worker.clean_output(raw), "السَّلَامُ عَلَيْكُمْ")

    def test_script_detection(self):
        self.assertTrue(worker.is_arabic("فإن تكن الأخرى"))
        self.assertFalse(worker.is_arabic("Egypt 2014"))


class DeskewBoxMappingTests(unittest.TestCase):
    def test_rotated_page_maps_boxes_back_to_original_coords(self):
        # Synthesize a page with a known bar, rotate it by -1.5 deg (simulating scan skew),
        # then deskew (+1.5 deg) and verify unrotate_bbox recovers the skewed-input coords.
        base = Image.new("RGB", (800, 600), "white")
        draw = ImageDraw.Draw(base)
        for y in range(100, 500, 60):
            draw.rectangle([120, y, 680, y + 16], fill="black")

        # Skewed input image (same 800x600 size, rotated -1.5 deg)
        skewed = base.rotate(-1.5, resample=Image.BICUBIC, fillcolor="white")
        # Known bounding box of the first bar on the skewed image:
        ink_skewed = worker.ink_mask(skewed)
        expected_rows = worker.find_rows(ink_skewed, arabic=False)
        self.assertGreater(len(expected_rows), 0)

        deskewed, angle, orig_size, rot_size = worker.deskew_image(skewed)
        self.assertAlmostEqual(angle, 1.5, delta=0.3)
        self.assertEqual(orig_size, (800, 600))

        rot_rows = worker.find_rows(worker.ink_mask(deskewed), arabic=False)
        lines = worker.estimate_lines("word1 word2", [rot_rows[0]], rtl=False)
        mapped = worker.unrotate_lines(lines, angle, orig_size, rot_size)
        box = mapped[0]["bbox"]

        exp_x0, exp_y0, exp_x1, exp_y1 = expected_rows[0]
        # Allow a few pixels for bounding-box rotation envelope + discrete rasterization
        self.assertLessEqual(abs(box["x"] - exp_x0), 12)
        self.assertLessEqual(abs(box["y"] - exp_y0), 12)
        self.assertGreaterEqual(box["x"], 0)
        self.assertGreaterEqual(box["y"], 0)
        self.assertLessEqual(box["x"] + box["width"], 800)
        self.assertLessEqual(box["y"] + box["height"], 600)


if __name__ == "__main__":
    unittest.main()
