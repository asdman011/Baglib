"""Inspects tool output files (PDF, ZIP, DOCX, PPTX, RTF, HTML, MD, CSV, TXT, JSON) for scripts/pdf-hub-live."""
import hashlib
import io
import json
import sys
import warnings
import zipfile
import pikepdf
import pypdfium2 as pdfium

warnings.filterwarnings("ignore", category=DeprecationWarning)


def has_arabic(text: str) -> bool:
    return any(
        "\u0600" <= c <= "\u06ff"
        or "\ufb50" <= c <= "\ufdff"
        or "\ufe70" <= c <= "\ufeff"
        for c in text
    )


def inspect_pdf(path: str, password: str = "") -> dict:
    wrong_pwd_rejected = False
    if password:
        try:
            with pikepdf.open(path, password=""):
                wrong_pwd_rejected = False
        except pikepdf.PasswordError:
            wrong_pwd_rejected = True

    try:
        pdf = pikepdf.open(path, password=password)
    except Exception as exc:
        return {"ok": False, "error": f"{type(exc).__name__}: {exc}"}

    pages = len(pdf.pages)
    is_encrypted = bool(pdf.is_encrypted)
    allow_print = bool(pdf.allow.print_lowres or pdf.allow.print_highres)
    rotations = [int(p.obj.get("/Rotate", 0)) % 360 for p in pdf.pages[:min(5, pages)]]
    boxes = [
        [round(float(x), 2) for x in (p.obj.get("/CropBox") or p.obj.get("/MediaBox"))]
        for p in pdf.pages[:min(5, pages)]
    ]
    outlines = len(list(pdf.open_outline().root))
    imgs_p1 = len(pdf.pages[0].images) if pages >= 1 else 0
    imgs_p1_to_5 = sum(len(p.images) for p in pdf.pages[:min(5, pages)])
    annots_total = sum(len(p.get("/Annots", [])) for p in pdf.pages)
    docinfo = {str(k): str(v) for k, v in (pdf.docinfo or {}).items()}
    p1_stream_sha = ""
    p2_stream_sha = ""
    p3_stream_sha = ""
    for idx, attr in ((0, "p1"), (1, "p2"), (2, "p3")):
        if idx < pages:
            p = pdf.pages[idx]
            p.contents_coalesce()
            raw = p.obj.Contents.read_bytes() if "/Contents" in p.obj else b""
            digest = hashlib.sha256(raw).hexdigest()[:16]
            if idx == 0:
                p1_stream_sha = digest
            elif idx == 1:
                p2_stream_sha = digest
            else:
                p3_stream_sha = digest

    applied_sigs = 0
    acroform = pdf.Root.get("/AcroForm")
    if acroform is not None:
        pending = list(acroform.get("/Fields", []))
        while pending:
            field = pending.pop()
            if field.get("/FT") == pikepdf.Name.Sig and "/V" in field:
                applied_sigs += 1
            pending.extend(field.get("/Kids", []))

    pdf.close()

    doc = pdfium.PdfDocument(path, password=password or None)
    page_texts = {}
    for idx in sorted({0, 1, 2, 3, min(5, max(0, pages - 1)), max(0, pages - 2), max(0, pages - 1)}):
        if 0 <= idx < pages:
            page_texts[str(idx + 1)] = doc[idx].get_textpage().get_text_range()
    doc.close()

    combined_sample = "\n".join(page_texts.values())
    return {
        "ok": True,
        "pages": pages,
        "isEncrypted": is_encrypted,
        "wrongPasswordRejected": wrong_pwd_rejected,
        "allowPrint": allow_print,
        "rotations": rotations,
        "boxes": boxes,
        "outlines": outlines,
        "imgsP1": imgs_p1,
        "imgsP1To5": imgs_p1_to_5,
        "annotsTotal": annots_total,
        "appliedSignatures": applied_sigs,
        "docinfo": docinfo,
        "p1StreamSha": p1_stream_sha,
        "p2StreamSha": p2_stream_sha,
        "p3StreamSha": p3_stream_sha,
        "pageTexts": page_texts,
        "hasArabic": has_arabic(combined_sample),
        "totalSampleChars": len(combined_sample.strip()),
    }


def inspect_archive_or_file(path: str, kind: str) -> dict:
    with open(path, "rb") as f:
        data = f.read()
    if kind in ("zip", "docx", "pptx"):
        if not zipfile.is_zipfile(io.BytesIO(data)):
            return {"ok": False, "error": "Not a valid ZIP container"}
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            names = zf.namelist()
            if kind == "docx":
                xml = zf.read("word/document.xml").decode("utf-8", errors="replace") if "word/document.xml" in names else ""
                return {"ok": "word/document.xml" in names and len(xml) > 50, "entries": len(names), "hasArabic": has_arabic(xml), "sample": xml[:300]}
            if kind == "pptx":
                slides = [n for n in names if n.startswith("ppt/slides/slide") and n.endswith(".xml")]
                xml = zf.read(slides[0]).decode("utf-8", errors="replace") if slides else ""
                return {"ok": len(slides) > 0, "slides": len(slides), "hasArabic": has_arabic(xml)}
            pdf_entries = [n for n in names if n.lower().endswith(".pdf")]
            png_entries = [n for n in names if n.lower().endswith(".png")]
            csv_entries = [n for n in names if n.lower().endswith(".csv")]
            html_entries = [n for n in names if n.lower().endswith((".html", ".htm"))]
            pdf_pages = []
            pdf_has_ar = False
            for pe in pdf_entries[:15]:
                pbytes = zf.read(pe)
                try:
                    with pikepdf.open(io.BytesIO(pbytes)) as subpdf:
                        pdf_pages.append(len(subpdf.pages))
                except pikepdf.PdfError:
                    pdf_pages.append(0)
                    continue
                subdoc = pdfium.PdfDocument(pbytes)
                if len(subdoc) > 0:
                    t = subdoc[0].get_textpage().get_text_range()
                    if len(subdoc) > 1:
                        t += "\n" + subdoc[1].get_textpage().get_text_range()
                    if has_arabic(t):
                        pdf_has_ar = True
                subdoc.close()
            png_valid = all(zf.read(pe)[:8] == b"\x89PNG\r\n\x1a\n" for pe in png_entries) if png_entries else False
            csv_text = zf.read(csv_entries[0]).decode("utf-8", errors="replace") if csv_entries else ""
            html_text = zf.read(html_entries[0]).decode("utf-8", errors="replace") if html_entries else ""
            return {
                "ok": len(names) > 0,
                "entries": len(names),
                "pdfCount": len(pdf_entries),
                "pdfPages": pdf_pages,
                "pdfTotalPages": sum(pdf_pages),
                "pdfHasArabic": pdf_has_ar,
                "pngCount": len(png_entries),
                "pngValid": png_valid,
                "csvCount": len(csv_entries),
                "csvSample": csv_text[:200],
                "htmlCount": len(html_entries),
                "htmlHasTag": "<html" in html_text.lower() or "<body" in html_text.lower() or "<div" in html_text.lower() or "<p" in html_text.lower(),
            }
    text = data.decode("utf-8", errors="replace")
    if kind == "json":
        try:
            parsed = json.loads(text)
            return {"ok": True, "parsed": parsed}
        except Exception as exc:
            return {"ok": False, "error": str(exc)}
    return {
        "ok": len(text.strip()) > 0,
        "chars": len(text),
        "hasArabic": has_arabic(text),
        "startsWithRtf": text.lstrip().startswith("{\\rtf"),
        "sample": text[:300],
    }


def make_blank_appended(src: str, dst: str):
    with pikepdf.open(src) as pdf:
        pdf.add_blank_page(page_size=(595, 841))
        pdf.save(dst)


def main():
    cmd = sys.argv[1]
    if cmd == "pdf":
        print(json.dumps(inspect_pdf(sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else "")))
    elif cmd == "file":
        print(json.dumps(inspect_archive_or_file(sys.argv[2], sys.argv[3])))
    elif cmd == "append-blank":
        make_blank_appended(sys.argv[2], sys.argv[3])
        print(json.dumps({"ok": True}))


if __name__ == "__main__":
    main()
