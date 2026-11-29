"""KEY-202: redacted text is removed from everything a PDF keeps outside its pages.
Run: .baglib-data/pdf-engine/venv/Scripts/python.exe -m unittest tests.test_redact_scrub
"""
import json
import pathlib
import sys
import tempfile
import unittest

import pikepdf
from pikepdf import Array, Dictionary, Name, String

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "assets" / "pdf-editor"))
import redact_pages  # noqa: E402

SECRET = "Project Falcon"
ARABIC = "مشروع الصقر"


def build(path):
    pdf = pikepdf.new()
    for _ in range(2):
        pdf.add_blank_page(page_size=(300, 400))
    page = pdf.pages[1].obj
    note = pdf.make_indirect(Dictionary(Type=Name.Annot, Subtype=Name.Text, Rect=Array([10, 10, 30, 30]), Contents=String("see project  FALCON here")))
    other = pdf.make_indirect(Dictionary(Type=Name.Annot, Subtype=Name.Text, Rect=Array([50, 10, 70, 30]), Contents=String("harmless note")))
    field = pdf.make_indirect(Dictionary(Type=Name.Annot, Subtype=Name.Widget, FT=Name.Tx, T=String("Project Falcon field"), V=String(f"{SECRET} owner"), Rect=Array([80, 10, 150, 30])))
    clean = pdf.make_indirect(Dictionary(Type=Name.Annot, Subtype=Name.Widget, FT=Name.Tx, T=String("name"), V=String("kept"), Rect=Array([160, 10, 250, 30])))
    page.Annots = Array([note, other, field, clean])
    pdf.Root.AcroForm = Dictionary(Fields=Array([field, clean]))
    tag = pdf.make_indirect(Dictionary(S=Name.Figure, P=Dictionary(), Alt=String(f"Chart of {SECRET}"), ActualText=String("kept text")))
    pdf.Root.StructTreeRoot = Dictionary(Type=Name.StructTreeRoot, K=Array([tag]))
    with pdf.open_outline() as outline:
        outline.root.append(pikepdf.OutlineItem(f"1. {SECRET} budget", 0))
        outline.root.append(pikepdf.OutlineItem("مَشْرُوع الصقر", 0))
        outline.root.append(pikepdf.OutlineItem("2. Other", 1))
    with pdf.open_metadata(set_pikepdf_as_editor=False) as meta:
        meta["dc:title"] = f"About {SECRET}"
    pdf.docinfo["/Title"] = f"About {SECRET}"
    pdf.docinfo["/Author"] = "Kept Author"
    pdf.save(path)


class ScrubTest(unittest.TestCase):
    def run_scrub(self, terms, change=None):
        with tempfile.TemporaryDirectory() as folder:
            folder = pathlib.Path(folder)
            source, output = folder / "in.pdf", folder / "out.pdf"
            build(source)
            if change:
                change(source)
            (folder / "terms.json").write_text(json.dumps(terms), encoding="utf8")
            redact_pages.scrub(str(source), str(folder / "terms.json"), str(output), str(folder / "report.json"))
            report = json.loads((folder / "report.json").read_text(encoding="utf8"))
            with pikepdf.open(output) as pdf:
                with pdf.open_outline() as outline:
                    titles = [item.title for item in outline.root]
                notes = [str(item.get("/Contents", "")) for item in pdf.pages[1].obj.Annots if item.Subtype == Name.Text]
                values = {str(item.T): str(item.get("/V", "")) for item in pdf.Root.AcroForm.Fields}
                tag = pdf.Root.StructTreeRoot.K[0]
                plain = folder / "plain.pdf"
                facts = dict(report=report, titles=titles, notes=notes, values=values, alt="/Alt" in tag, kept=str(tag.get("/ActualText", "")), info={key: str(value) for key, value in pdf.docinfo.items()}, xmp="/Metadata" in pdf.Root, pages=len(pdf.pages))
                pdf.save(plain, object_stream_mode=pikepdf.ObjectStreamMode.disable, stream_decode_level=pikepdf.StreamDecodeLevel.all, compress_streams=False)
            facts["bytes"] = plain.read_bytes()
            return facts

    def test_literal_text_is_gone_everywhere_and_the_rest_stays(self):
        facts = self.run_scrub({"literals": [SECRET, ARABIC], "patterns": []})
        self.assertEqual(facts["titles"], [redact_pages.REMOVED_TITLE, redact_pages.REMOVED_TITLE, "2. Other"])
        self.assertEqual(facts["notes"], ["harmless note"])
        self.assertEqual(facts["values"], {"Project Falcon field": "", "name": "kept"})
        self.assertFalse(facts["alt"])
        self.assertEqual(facts["kept"], "kept text")
        self.assertNotIn("/Title", facts["info"])
        self.assertEqual(facts["info"]["/Author"], "Kept Author")
        self.assertFalse(facts["xmp"])
        self.assertEqual(facts["pages"], 2)
        self.assertEqual(facts["report"], {"bookmarks": 2, "notes": 1, "fields": 1, "other": 3})
        # The only place left is the name the form field works by.
        self.assertEqual(facts["bytes"].count(SECRET.encode()), 1)

    def test_text_under_a_box(self):
        facts = self.run_scrub({"phrases": ["p r o j e c t  F a l c o n", "other", "2"]})
        self.assertEqual(facts["titles"], [redact_pages.REMOVED_TITLE, "مَشْرُوع الصقر", "2. Other"])
        facts = self.run_scrub({"phrases": ["2. Other 14"]})
        self.assertEqual(facts["titles"][2], redact_pages.REMOVED_TITLE)

    def test_patterns(self):
        facts = self.run_scrub({"literals": [], "patterns": ["f[a-z]+con"]})
        self.assertEqual(facts["titles"][0], redact_pages.REMOVED_TITLE)
        self.assertEqual(facts["notes"], ["harmless note"])

    def test_nothing_matches_changes_nothing(self):
        facts = self.run_scrub({"literals": ["unrelated words"], "patterns": []})
        self.assertEqual(facts["report"], {"bookmarks": 0, "notes": 0, "fields": 0, "other": 0})
        self.assertEqual(len(facts["notes"]), 2)

    def test_a_bad_expression_is_refused(self):
        with self.assertRaises(redact_pages.RedactionError) as caught:
            self.run_scrub({"literals": [], "patterns": ["("]})
        self.assertEqual(caught.exception.code, "invalid-request")

    def test_merge_reads_boxes_from_a_json_file(self):
        with tempfile.TemporaryDirectory() as folder:
            folder = pathlib.Path(folder)
            source, temp, boxes_file, output, report = folder / "in.pdf", folder / "temp.pdf", folder / "boxes.json", folder / "out.pdf", folder / "report.json"
            build(source)
            redact_pages.prepare(str(source), [1], str(temp), str(folder / "geometry.json"))
            boxes_file.write_text(json.dumps([{"page": 1, "x": 10, "y": 10, "width": 50, "height": 20}]), encoding="utf8")
            redact_pages.merge(str(source), str(temp), [1], str(boxes_file), False, str(output), str(report))
            self.assertEqual(json.loads(report.read_text(encoding="utf8"))["redacted"], 1)


if __name__ == "__main__":
    unittest.main()
