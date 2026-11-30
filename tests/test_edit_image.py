"""KEY-508: one picture of a PDF is changed, and nothing else. Run with the PDF engine's Python."""
import json
import pathlib
import subprocess
import sys
import tempfile
import unittest
import zlib

import pikepdf
from PIL import Image
from pikepdf import Array, Dictionary, Name

HELPER = pathlib.Path(__file__).resolve().parent.parent / "assets" / "pdf-editor" / "edit_image.py"
sys.path.insert(0, str(HELPER.parent))
import edit_image  # noqa: E402


def picture(document, colour, width=4, height=2):
    stream = document.make_stream(zlib.compress(bytes(colour) * (width * height)))
    stream.stream_dict = Dictionary(Type=Name.XObject, Subtype=Name.Image, Width=width, Height=height, ColorSpace=Name.DeviceRGB, BitsPerComponent=8, Filter=Name.FlateDecode)
    return stream


class EditImage(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.path = pathlib.Path(self.folder.name)
        self.source = self.path / "source.pdf"
        with pikepdf.new() as document:
            red = document.make_indirect(picture(document, (255, 0, 0)))
            form = document.make_stream(b"q 50 0 0 30 10 10 cm /Im1 Do Q")
            form.stream_dict = Dictionary(Type=Name.XObject, Subtype=Name.Form, BBox=Array([0, 0, 100, 100]), Matrix=Array([2, 0, 0, 2, 0, 0]), Resources=Dictionary(XObject=Dictionary(Im1=red)))
            for rotation in (0, 90):
                page = document.add_blank_page(page_size=(400, 600))
                page.obj.Resources = Dictionary(XObject=Dictionary(Im1=red, Fm1=document.make_indirect(form)))
                page.obj.Contents = document.make_stream(b"BT ET q 100 0 0 50 20 500 cm /Im1 Do Q q 1 0 0 1 100 200 cm /Fm1 Do Q")
                page.obj.Rotate = rotation
            document.save(self.source)
        self.image = self.path / "new.png"
        Image.new("RGBA", (30, 30), (0, 0, 255, 128)).save(self.image)

    def tearDown(self):
        self.folder.cleanup()

    def run_edit(self, fails=None, **request):
        (self.path / "request.json").write_text(json.dumps(request), encoding="utf8")
        output = self.path / "output.pdf"
        result = subprocess.run([sys.executable, str(HELPER), str(self.source), str(self.path / "request.json"), str(output)], capture_output=True, text=True, encoding="utf8")
        if fails:
            self.assertIn(f"BAGLIB_ERROR:{fails}", result.stderr)
            return None
        self.assertEqual(result.returncode, 0, result.stderr)
        return pikepdf.open(output)

    def found(self, document, page):
        items = []
        target = document.pages[page]
        edit_image.pictures(target, edit_image.inherited(target, "/Resources"), (1, 0, 0, 1, 0, 0), [], items)
        return [[round(value) for value in item["bounds"]] for item in items]

    def test_places(self):
        with pikepdf.open(self.source) as document:
            self.assertEqual(self.found(document, 0), [[20, 500, 120, 550], [120, 220, 220, 280]])

    def test_delete(self):
        # 20..120 across, 50..100 from the top.
        with self.run_edit(page=1, rect=[20, 50, 120, 100], action="delete") as document:
            self.assertEqual(self.found(document, 0), [[120, 220, 220, 280]])
            self.assertEqual(self.found(document, 1), [[20, 500, 120, 550], [120, 220, 220, 280]], "the other page keeps it")
            self.assertNotIn("/Im1", document.pages[0].obj.Resources.XObject)

    def test_inside_a_form(self):
        with self.run_edit(page=1, rect=[120, 320, 220, 380], action="delete") as document:
            self.assertEqual(self.found(document, 0), [[20, 500, 120, 550]])
            self.assertEqual(len(self.found(document, 1)), 2, "the form is used on the other page too")

    def test_replace_keeps_the_shape(self):
        with self.run_edit(page=1, rect=[20, 50, 120, 100], action="replace", image=str(self.image)) as document:
            self.assertEqual(self.found(document, 0)[0], [45, 500, 95, 550], "a square in the middle of the place")
            names = [key for key in document.pages[0].obj.Resources.XObject.keys() if key.startswith("/BagLibPicture")]
            self.assertIn("/SMask", document.pages[0].obj.Resources.XObject[names[0]])

    def test_rotate_flip_and_rotated_page(self):
        with self.run_edit(page=1, rect=[20, 50, 120, 100], action="rotate-right") as document:
            self.assertEqual(self.found(document, 0)[0], [58, 500, 82, 550])
        with self.run_edit(page=1, rect=[20, 50, 120, 100], action="flip-horizontal") as document:
            self.assertEqual(self.found(document, 0)[0], [20, 500, 120, 550])
        # On a page shown a quarter turned, x is the height from the bottom.
        with self.run_edit(page=2, rect=[500, 20, 550, 120], action="delete") as document:
            self.assertEqual(self.found(document, 1), [[120, 220, 220, 280]])

    def test_link(self):
        with self.run_edit(page=1, rect=[20, 50, 120, 100], action="link", url="https://example.org/") as document:
            link = document.pages[0].obj.Annots[0]
            self.assertEqual([round(float(value)) for value in link.Rect], [20, 500, 120, 550])
            self.assertEqual(str(link.A.URI), "https://example.org/")
        with self.run_edit(page=1, rect=[20, 50, 120, 100], action="link", target=2) as document:
            self.assertEqual(document.pages[0].obj.Annots[0].Dest[0].objgen, document.pages[1].obj.objgen)

    def test_refusals(self):
        self.run_edit(fails="unsupported", page=1, rect=[200, 10, 300, 40], action="delete")
        self.run_edit(fails="invalid-request", page=9, rect=[0, 0, 1, 1], action="delete")
        self.run_edit(fails="invalid-request", page=1, rect=[20, 50, 120, 100], action="burn")


if __name__ == "__main__":
    unittest.main()
