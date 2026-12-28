"""KEY-501: the boxes of words found in a PDF, on the page as it is shown.
Run: .baglib-data/pdf-engine/venv/Scripts/python.exe -m unittest tests.test_find_text
"""
import json
import pathlib
import sys
import tempfile
import unittest

import pikepdf
import pypdfium2
from pikepdf import Dictionary, Name

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "assets" / "pdf-editor"))
import find_text  # noqa: E402
import redact_pages  # noqa: E402

CONTENT = b"BT /F1 20 Tf 60 300 Td (Project Falcon and falconry) Tj ET BT /F1 20 Tf 60 250 Td (ends with Project) Tj 0 -24 Td (Falcon here, 2024-05-06) Tj ET"


def build(path, rotation=0, offset=(0, 0)):
    pdf = pikepdf.new()
    page = pdf.add_blank_page(page_size=(400, 400)).obj
    page.MediaBox = pikepdf.Array([offset[0], offset[1], 400 + offset[0], 400 + offset[1]])
    page.Resources = Dictionary(Font=Dictionary(F1=pdf.make_indirect(Dictionary(Type=Name.Font, Subtype=Name.Type1, BaseFont=Name.Helvetica))))
    page.Contents = pdf.make_stream(f"1 0 0 1 {offset[0]} {offset[1]} cm ".encode() + CONTENT)
    if rotation:
        page.Rotate = rotation
    pdf.add_blank_page(page_size=(400, 400))
    pdf.save(path)


class FindText(unittest.TestCase):
    def search(self, terms, rotation=0, offset=(0, 0)):
        with tempfile.TemporaryDirectory() as folder:
            folder = pathlib.Path(folder)
            build(folder / "in.pdf", rotation, offset)
            (folder / "terms.json").write_text(json.dumps(terms), encoding="utf8")
            find_text.find(str(folder / "in.pdf"), str(folder / "terms.json"), str(folder / "out.json"))
            result = json.loads((folder / "out.json").read_text(encoding="utf8"))
            reader = pypdfium2.PdfDocument(str(folder / "in.pdf"))
            result["image"] = reader[0].render(scale=2).to_pil().convert("L")
            reader.close()
            return result

    def test_words_and_whole_words(self):
        self.assertEqual(len(self.search({"literals": ["FALCON"]})["marks"]), 3)
        self.assertEqual(len(self.search({"literals": ["falcon"], "wholeWord": True})["marks"]), 2)
        self.assertEqual(self.search({"literals": ["nothing"]})["marks"], [])
        self.assertEqual(self.search({"literals": ["x"]})["noText"], [2])

    def test_a_phrase_over_two_lines_has_two_boxes(self):
        marks = self.search({"literals": ["project falcon"]})["marks"]
        self.assertEqual(len(marks), 3)

    def test_an_expression(self):
        marks = self.search({"patterns": [r"\d{4}-\d{2}-\d{2}"]})["marks"]
        self.assertEqual([mark["text"] for mark in marks], ["2024-05-06"])

    def test_nothing_of_the_word_is_left_outside_its_box(self):
        for rotation in (0, 90, 180, 270):
            for offset in ((0, 0), (50, -30)):
                result = self.search({"literals": ["Falcon and falconry", "Project"]}, rotation, offset)
                image = result["image"]
                for mark in result["marks"]:
                    image.paste(255, [int(value * 2) for value in mark["rect"]])
                # The first line is all covered now: nothing dark is left in its band of the page as stored.
                upright = image.rotate(rotation, expand=True)
                self.assertEqual(upright.crop((0, 2 * (400 - 325), 800, 2 * (400 - 292))).getextrema()[0], 255, (rotation, offset))
                self.assertLess(upright.crop((0, 2 * (400 - 272), 800, 2 * (400 - 244))).getextrema()[0], 100, "other words stay")

    def test_the_boxes_fit_the_redaction(self):
        # displayRectToPageRect in src/shared/redaction-plan.ts reads them back; here only that they lie on the page.
        for rotation in (0, 90, 180, 270):
            for mark in self.search({"literals": ["falcon"]}, rotation)["marks"]:
                left, top, right, bottom = mark["rect"]
                self.assertTrue(0 <= left < right <= 400 and 0 <= top < bottom <= 400)

    def test_bad_input(self):
        with self.assertRaises(redact_pages.RedactionError):
            self.search({"patterns": ["("]})
        with self.assertRaises(redact_pages.RedactionError):
            self.search({"literals": [" "]})

    def test_arabic_is_folded(self):
        self.assertEqual(find_text.literal("أَحْمَد"), find_text.literal("احمد"))
        self.assertEqual(find_text.literal("\ufeeb\ufeea"), "هه")
        self.assertEqual(find_text.literal("مـحـمد  علي"), "محمد علي")

    def test_the_alef_that_a_joined_sign_holds_again(self):
        # «الله» drawn as an alef and one sign said to be the whole name (KEY-895).
        sign = lambda char, box: {"char": char, "box": box}
        signs = [sign("ا", [30, 0, 33, 10]), *(sign(char, [10, 0, 30, 10]) for char in "الله"), sign(" ", [5, 0, 10, 10])]
        self.assertEqual(find_text.literal("".join(item["char"] for item in find_text.one_alef(signs))).strip(), find_text.literal("الله"))
        apart = [sign(char, [index, 0, index + 1, 10]) for index, char in enumerate("االله ")]
        self.assertEqual("".join(item["char"] for item in find_text.one_alef(apart)), "االله ")

    def test_two_readings_that_differ_are_not_trusted(self):
        line = lambda text: [{"char": char, "origin": (index * 10.0, 50.0), "size": 12} for index, char in enumerate(text)]
        self.assertFalse(find_text.doubtful([line("هذا كتاب القارئ")]))
        self.assertFalse(find_text.doubtful([line("هذا كتاب القارئ"), line("هذا كتاب القارئ")]))
        self.assertTrue(find_text.doubtful([line("هذا كتاب القارئ"), line("ذاه تابك لقارئا")]))


if __name__ == "__main__":
    unittest.main()
