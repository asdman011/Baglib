"""KEY-827: a page of a saved copy as another PDF program draws it, and the highlights that program finds on it."""
import json
import sys

import fitz

with fitz.open(sys.argv[1]) as document:
    page = document[int(sys.argv[2]) - 1]
    page.get_pixmap(dpi=110).save(sys.argv[3])
    print(json.dumps([{"type": mark.type[1], "by": mark.info["title"], "opacity": round(mark.opacity, 2), "note": mark.info["content"], "corners": len(mark.vertices or [])} for mark in page.annots()]))
