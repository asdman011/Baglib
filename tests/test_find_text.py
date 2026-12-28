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

    def hidden(self, content, term, tounicode=None):
        """The places and the words of a page with hidden text; F1 has its widths, F2 has none."""
        with tempfile.TemporaryDirectory() as folder:
            folder = pathlib.Path(folder)
            pdf = pikepdf.new()
            page = pdf.add_blank_page(page_size=(500, 500)).obj
            wide = Dictionary(Type=Name.Font, Subtype=Name.Type1, BaseFont=Name.Courier, FirstChar=32, LastChar=126, Widths=pikepdf.Array([600] * 95))
            if tounicode:
                wide.ToUnicode = pdf.make_stream(tounicode)
            page.Resources = Dictionary(Font=Dictionary(F1=pdf.make_indirect(wide), F2=pdf.make_indirect(Dictionary(Type=Name.Font, Subtype=Name.Type1, BaseFont=Name.Courier))))
            page.Contents = pdf.make_stream(content.encode())
            pdf.save(folder / "in.pdf")
            (folder / "terms.json").write_text(json.dumps({"literals": [term], "wholeWord": True}), encoding="utf8")
            find_text.find(str(folder / "in.pdf"), str(folder / "terms.json"), str(folder / "out.json"))
            return [[round(value) for value in mark["rect"]] for mark in json.loads((folder / "out.json").read_text(encoding="utf8"))["marks"]]

    def test_words_beside_hidden_text_are_not_passed_over(self):
        # KEY-922: a page with hidden text is read from the drawing; words it cannot follow must still be found.
        said = lambda text: "/Span <</ActualText <" + ("\ufeff" + text).encode("utf-16-be").hex() + ">>> BDC\n"
        line = lambda text, y, font="F1": f"BT /{font} 10 Tf 40 {y} Td ({text}) Tj ET\n"
        header = said("Header") + line("Header", 450) + "EMC\n"
        with self.subTest("a font that does not tell its widths"):
            self.assertEqual(len(self.hidden(header + line("Secret Falcon", 400, "F2"), "falcon")), 1)
        with self.subTest("a font whose table of letters is not complete"):
            table = b"/CIDInit /ProcSet findresource begin begincmap 1 begincodespacerange <00> <ff> endcodespacerange 2 beginbfchar <53> <0053> <65> <0065> endbfchar endcmap end"
            self.assertEqual(len(self.hidden(header + line("Secret Falcon", 400), "falcon", table)), 1)
        with self.subTest("two lines under one hidden text"):
            (left, top, right, bottom), = self.hidden(said("Project Falcon starts on Monday") + line("Project Falcon", 400) + line("starts on Monday", 380) + "EMC\n", "monday")
            self.assertTrue(95 <= left <= 101 and 135 <= right <= 141 and 105 <= top < bottom <= 126, (left, top, right, bottom))

    def test_raised_letters_stay_in_their_column(self):
        # KEY-922: in a slanted hand some letters stand higher, where the line of the next column stands.
        def sign(char, x, y):
            return {"char": char, "box": [x, y, x + 5.0, y + 10.0], "origin": (x, y), "split": False, "angle": 0.0, "slant": 0.0, "size": 10.0, "unknown": False}
        word = [sign(char, 60.0 + at * 5, 502.2 if char in "جم" else 500.0) for at, char in enumerate(reversed("الجمهور"))]
        beside = [sign(char, 300.0 + at * 5, 502.8) for at, char in enumerate(reversed("والقياس"))]
        self.assertEqual(len(find_text.matches(beside + [sign(" ", 290.0, 502.8)] + word, [find_text.literal("الجمهور")], [], True, False)), 1)

    def test_justified_wide_gap_keeps_arabic_phrase_in_order(self):
        # KEY-922: a stretched justified gap (> 1.5 * size) between adjacent RTL words drawn left-to-right
        # must not split the line into reversed chunks, while genuinely separate columns stay apart.
        def word_signs(word, start_x, y, size=14.0):
            # Drawn left-to-right in stream order (last letter leftmost, first letter rightmost).
            return [
                {"char": ch, "box": [start_x + i * 6.0, y, start_x + (i + 1) * 6.0, y + size], "origin": (start_x + i * 6.0, y), "split": False, "angle": 0.0, "slant": 0.0, "size": size, "unknown": False}
                for i, ch in enumerate(reversed(word))
            ]
        space = lambda x, y, size=14.0: {"char": " ", "box": [x, y, x + 4.0, y + size], "origin": (x, y), "split": False, "angle": 0.0, "slant": 0.0, "size": size, "unknown": False}
        # Single justified line: «العشوائي» at x=100..148, gap=42pt (= 3.0 * size), «المتغير» at x=190..232.
        justified = word_signs("العشوائي", 100.0, 500.0) + [space(150.0, 500.0)] + word_signs("المتغير", 190.0, 500.0)
        found = find_text.matches(justified, [find_text.literal("المتغير العشوائي")], [], True, False)
        self.assertEqual(len(found), 1)
        # Two columns: column 1 has several words/lines before column 2 at the same y=500 -> stay separate.
        col1 = (
            word_signs("المتغير", 260.0, 500.0) + [space(255.0, 500.0)]
            + word_signs("الاول", 260.0, 480.0) + [space(255.0, 480.0)]
            + word_signs("الثاني", 260.0, 460.0) + [space(255.0, 460.0)]
            + word_signs("الثالث", 260.0, 440.0) + [space(255.0, 440.0)]
        )
        col2 = word_signs("العشوائي", 100.0, 500.0)
        two_col = col1 + col2
        self.assertEqual(find_text.matches(two_col, [find_text.literal("المتغير العشوائي")], [], True, False), [])
        self.assertEqual(len(find_text.matches(two_col, [find_text.literal("المتغير")], [], True, False)), 1)
        self.assertEqual(len(find_text.matches(two_col, [find_text.literal("العشوائي")], [], True, False)), 1)

    def test_actual_text_base_glyph_and_scale_matrix(self):
        # KEY-922: under a scale cm matrix, ActualText spans with a shifted vowel mark drawn before the base glyph
        # must resolve from the base glyph in page coordinates and preserve inter-word spaces.
        cmap = (
            "/CIDInit /ProcSet findresource begin 12 dict begin begincmap "
            "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def "
            "/CMapName /T def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange "
            "7 beginbfchar "
            "<0001> <0020> <0002> <0650> <0003> <0628> <0004> <0633> <0005> <0645> <0006> <06BE> <0007> <0644> "
            "endbfchar endcmap CMapName currentdict /CMap defineresource pop end end"
        ).encode("ascii")
        # Drawn under 1.3x scale cm: «لله» (at x=100, with mark shifted +6pt vertically) + space + «بسم» (at x=140).
        stream = (
            b"q 1.3 0 0 1.3 0 0 cm "
            b"BT /F1 12 Tf "
            b"/Span << /ActualText <FEFF0627064406440651064E06470650> >> BDC "
            b"1 0 0 1 100 306 Tm <0002> Tj "
            b"1 0 0 1 100 300 Tm <0007> Tj "
            b"EMC "
            b"1 0 0 1 124 300 Tm <0001> Tj "
            b"/Span << /ActualText <FEFF06450650> >> BDC 1 0 0 1 132 306 Tm <0002> Tj 1 0 0 1 132 300 Tm <0005> Tj EMC "
            b"1 0 0 1 140 300 Tm <0004> Tj "
            b"1 0 0 1 148 300 Tm <0003> Tj "
            b"ET Q"
        )
        with tempfile.TemporaryDirectory() as folder:
            folder = pathlib.Path(folder)
            pdf = pikepdf.new()
            page = pdf.add_blank_page(page_size=(400, 500)).obj
            tounicode = pdf.make_stream(cmap)
            cid = pdf.make_indirect(Dictionary(
                Type=Name.Font, Subtype=Name.CIDFontType2, BaseFont=Name("/TestArabic"),
                CIDSystemInfo=Dictionary(Registry="Adobe", Ordering="UCS", Supplement=0),
                DW=600, W=pikepdf.Array([2, pikepdf.Array([800]), 7, pikepdf.Array([700])]),
            ))
            font = pdf.make_indirect(Dictionary(
                Type=Name.Font, Subtype=Name.Type0, BaseFont=Name("/TestArabic"),
                Encoding=Name("/Identity-H"), DescendantFonts=pikepdf.Array([cid]), ToUnicode=tounicode,
            ))
            page.Resources = Dictionary(Font=Dictionary(F1=font))
            page.Contents = pdf.make_stream(stream)
            source = folder / "scaled.pdf"
            pdf.save(source)
            (folder / "terms.json").write_text(json.dumps({"literals": ["بسم الله"], "wholeWord": True}), encoding="utf8")
            find_text.find(str(source), str(folder / "terms.json"), str(folder / "out.json"))
            report = json.loads((folder / "out.json").read_text(encoding="utf8"))
            self.assertEqual(len({m["match"] for m in report["marks"]}), 1)
            # Box must sit at the scaled baseline y = 500 - 300*1.3 = 110 (top around 97..115), not unscaled y=200.
            left, top, right, bottom = report["marks"][0]["rect"]
            self.assertTrue(120 <= left < right <= 215, report["marks"])
            self.assertTrue(85 <= top < bottom <= 125, report["marks"])
            # Folding also maps U+06BE / U+06C1 to ه.
            self.assertEqual(find_text.literal("لھ بھ"), "له به")


if __name__ == "__main__":
    unittest.main()
