"""Unit tests for the parts of the Waraqa worker that need no OCR run (KEY-688)."""

import importlib.util
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ASSETS = Path(__file__).resolve().parents[1] / "assets" / "ocr"
sys.path.insert(0, str(ASSETS))
spec = importlib.util.spec_from_file_location("waraqa_worker", ASSETS / "waraqa_worker.py")
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)


class SplitWords(unittest.TestCase):
    def test_arabic_words_run_from_the_right_edge_in_reading_order(self):
        words = worker.split_words("قال الإمام", (100, 10, 210, 40), right_to_left=True)
        self.assertEqual([w["text"] for w in words], ["قال", "الإمام"])
        first, second = (w["bbox"] for w in words)
        self.assertEqual(first["x"] + first["width"], 210)
        self.assertLess(second["x"] + second["width"], first["x"])
        self.assertEqual(second["x"], 100)
        self.assertTrue(all(w["bbox"]["y"] == 10 and w["bbox"]["height"] == 30 for w in words))

    def test_english_words_run_from_the_left_edge(self):
        words = worker.split_words("a page", (0, 0, 60, 10), right_to_left=False)
        self.assertEqual(words[0]["bbox"]["x"], 0)
        self.assertGreater(words[1]["bbox"]["x"], words[0]["bbox"]["x"] + words[0]["bbox"]["width"])

    def test_blank_line_has_no_words(self):
        self.assertEqual(worker.split_words("   ", (0, 0, 10, 10), True), [])


class Unrotate(unittest.TestCase):
    def test_upright_pages_keep_their_boxes(self):
        self.assertEqual(worker.unrotate((1, 2, 3, 4), 0, 100, 50), (1, 2, 3, 4))

    def test_turned_pages_map_back_inside_the_original_image(self):
        for rotation in (90, 270):
            x0, y0, x1, y1 = worker.unrotate((10, 20, 30, 25), rotation, 100, 50)
            self.assertTrue(0 <= x0 < x1 <= 100 and 0 <= y0 < y1 <= 50, (rotation, x0, y0, x1, y1))


class Language(unittest.TestCase):
    def test_chosen_language_is_kept(self):
        self.assertEqual(worker.resolve_language("ar-SA", Path("x.png"), Path(".")), "ar")
        self.assertEqual(worker.resolve_language("en", Path("x.png"), Path(".")), "en")

    def test_only_a_latin_page_goes_to_tesseract(self):
        for detected, expected in (("eng", "en"), ("ara", "ar"), ("ara+eng", "ar")):
            with mock.patch.object(worker.tesseract_worker, "detect_language", return_value=detected):
                self.assertEqual(worker.resolve_language("auto", Path("x.png"), Path(".")), expected)


class EngineInfo(unittest.TestCase):
    def test_missing_models_are_named(self):
        with tempfile.TemporaryDirectory() as folder:
            info = worker.get_engine_info(Path(folder))
        self.assertEqual(info["id"], "waraqa")
        self.assertFalse(info["isDownloaded"])
        self.assertEqual(worker.find_missing_models(Path(folder)), list(worker.MODEL_FILES))

    def test_threads_stay_between_one_and_four(self):
        for cores in (1, 2, 4, 16, 64):
            with mock.patch.object(worker.os, "cpu_count", return_value=cores):
                self.assertTrue(1 <= worker.default_threads() <= 4)


if __name__ == "__main__":
    unittest.main()
