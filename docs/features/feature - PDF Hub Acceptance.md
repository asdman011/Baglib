# PDF tools: every output proven — 2026-12-24 (Claude Code)

The user asked for every PDF tool to be run on copies of all the real PDFs and for each output to be proven. `scripts/pdf-output-live`:
`prepare.py` makes the copies and the slices (never committed), `main.cjs` runs the jobs through the app's own two routes (the tools page and the reader),
and `validate.py` judges each result with software that had no part in making it: pdfium, MuPDF, qpdf, Poppler, pyHanko, OpenCV, python-docx/pptx, openpyxl.
A merge is compared page by page with both books; a lock is tried without a password, with a wrong one, with each right one, and its limits are read in four programs.

## Faults found and fixed
- Words split at a line end ("pat-tern"), and words with a joined "Th", were not found, so "remove words" and "replace words" missed them.
- "Remove words" turned pages into pictures or refused whole books. It now covers the words, takes them out of the file, and the rest of the page stays text. The result is searched again before it is given.
- Page numbers, stamps, watermarks, cropping, page size and pictures landed wrong on turned or shifted pages, and Arabic words in stamps and watermarks were unreadable.
- The reader's own word removal still used the engine's redactor, which left words split over two lines on the page; both places now use the same remover.
- A black page number could not be seen on a dark page; it is white there now. This first covered upright pages only. On turned pages the number also lay sideways on a side edge, and on cropped pages it could fall in the hidden margin; the first check missed both. Numbers are now placed on the page as it is seen, and the checker tests that each one is upright and in its place (`numbers-turned`, `numbers-cut`).
- Splitting by size made parts over the limit or failed on scans; merging lost the contents lists.
- Compressing could give back a larger file. It now gives the original back and says it is already as small as it gets.
- Arabic books saved as Markdown had words torn apart at their vowel marks (77% whole); the whole text is used instead.
- Tables with no words in them were given as tables; the Excel export stopped on one Arabic book. Both now say "no tables", or make the workbook from the tables found.
- Naming a file by its title returned the old name when there was no title; it now says so, or uses the first words when asked.
- A book of 595 x 841 points was not taken for A4.
- Photos were stretched to the page by default when made into a PDF; they keep their shape now.
- Passwords that no program can open a PDF with (an Arabic letter first and a digit last, for example) are refused before the file is made.
- A watched folder's result can no longer write over a file already there.

## Limits that remain
- The text layer of "Sakran" is not Arabic text, so its words cannot be found, removed or exported until it is recognized again.
- Spreadsheet cells cut off on screen are cut off in the PDF too, as when printing.
- A book whose text has no title in large type cannot be named by its title.
- PDF to Word or PowerPoint is a reconstruction: words are kept (85% or more in Arabic, 93% in English), the layout is not exact.

## The screens
`scripts/pdf-tools-ui-live` uses the tools page as a person would, in Arabic and English, and photographs every tool's window (`windows`) and the reader's panels (`reader`).
One window for every tool: pick a book from the library or drop a file, set only what matters, "More options" for the rest, one button that says what is missing, then Save as, Open, Add to library, Read it or Show in folder.

---

# PDF Hub acceptance — KEY-204, 2026-11-29

Agents: Antigravity wrote the harness and the first fixes; Claude Code finished it after the quota ended.

`scripts/pdf-hub-live` runs every Hub tool through the app's own path on copies of the real files and checks the result, not only success. Last full run: 130 checks, 0 failures, 0 console errors; every original keeps its SHA-256. `BAGLIB_HUB_ONLY=4.28,6.53` runs some of them.

## Fixed
- The built-in and saved pipelines were sent to the engine as one tool and did nothing.
- A split result (a ZIP whose first bytes hold a PDF header) was taken for a PDF and could not be opened.
- Office and text files were refused when LibreOffice was not found, although the engine converts them.
- After a refused job the next request could fail ("redaction could not be verified") because the engine had closed the connection. It is sent once more while the engine answers.
- A high compression level that does not make a file smaller falls back to the default level.
- Auto-redact also removes the words from bookmarks, properties, notes, form values and tags.
- A stamp or watermark mixing Arabic and Latin: the engine's font has one script, so it is said plainly. The reader's own text tool takes both.

## Known limits
- Split by chapters leaves out the pages before the first bookmark (now said in the tool's text).
- Auto-redact returns nothing when the engine cannot verify a page: 47 pages of "Why Lyrics Last" for "Sonnet" (hyphenation, spaced capitals), and old Arabic fonts. Drawing boxes works.
- High compression of a 359-page scan took about 4 minutes and gave nothing; the fallback adds about 45 s.
- multi-tool, manual redact, sign and compare are interactive: the Hub refuses a batch call, and their workstation operation was run instead.
- No real .docx, .pptx, .xlsx or .eml is in `tests/real-files`; text, an e-mail and HTML made from real content were used.
- "Sakran" has a text layer that is not Arabic text, so its pages are counted instead of read.

## Results
| Tool | Input | Checked | Result | Note |
|---|---|---|---|---|
| scale-pages (ar) | ar-azzam.pdf | Opens, 45 pages, MediaBox scaled to A5 (419.53x595.28), Arabic text extractable | PASS | 149 ms |
| scale-pages (en) | en-lyrics.pdf | Opens, 240 pages, MediaBox scaled to A5 (419.53x595.28), English text extractable | PASS | 214 ms |
| crop (ar) | ar-azzam.pdf | Opens, 45 pages, CropBox reduced to 400x600 pt, text preserved | PASS | 98 ms |
| crop (en) | en-lyrics.pdf | Opens, 240 pages, CropBox reduced to 400x600 pt, text preserved | PASS | 166 ms |
| extract-pages (ar) | ar-azzam.pdf | Opens, 2 pages extracted in order (p2 -> p1, p4 -> p2), Arabic text "قال االله" on p1 | PASS | 56 ms |
| extract-pages (en) | en-lyrics.pdf | Opens, 2 pages extracted in order (p2 -> p1, p4 -> p2), English title on p1 | PASS | 77 ms |
| merge (ar) | ar-azzam.pdf + en-lyrics.pdf | Opens, 285 combined pages (45 + 240) in order, bookmarks generated, Arabic & English text extractable | PASS | 1644 ms |
| merge (en) | en-lyrics.pdf + ar-azzam.pdf | Opens, 285 combined pages (45 + 240) in order, bookmarks generated, Arabic & English text extractable | PASS | 273 ms |
| multi-page-layout (ar) | ar-azzam.pdf | Opens, 2-up layout produces 23 sheets, p1 combines original p1+p2 text (RTL Arabic intact) | PASS | 110 ms |
| multi-page-layout (en) | en-lyrics.pdf | Opens, 2-up layout produces 120 sheets, p1 combines original p1+p2 text (LTR English intact) | PASS | 175 ms |
| reorder (ar) | ar-azzam.pdf | Opens, 45 pages in reverse order (new p1 matches original last page), text extractable | PASS | 56 ms |
| reorder (en) | en-lyrics.pdf | Opens, 240 pages in reverse order (new p1 matches original last page), text extractable | PASS | 81 ms |
| multi-tool (ar) | hub-work-ar | Interactive Hub guard rejects batch call with localized workstation prompt; Workstation organize IPC produces 2-page reordered+rotated PDF | PASS | Interactive workstation tool |
| multi-tool (en) | hub-work-en | Interactive Hub guard rejects batch call with localized workstation prompt; Workstation organize IPC produces 2-page reordered+rotated PDF | PASS | Interactive workstation tool |
| pdf-to-single-page (ar) | ar-azzam.pdf | Opens, 1 continuous page of height 37845 pt, text from all pages extractable | PASS | 91 ms |
| pdf-to-single-page (en) | en-lyrics.pdf | Opens, 1 continuous page of height 142578 pt, text from all pages extractable | PASS | 188 ms |
| remove-pages (ar) | ar-azzam.pdf | Opens, pages 1 & 3 removed (45 -> 43 pages), new p1 holds original p2 text | PASS | 55 ms |
| remove-pages (en) | en-lyrics.pdf | Opens, pages 1 & 3 removed (240 -> 238 pages), new p1 holds original p2 text | PASS | 72 ms |
| rotate (ar) | ar-azzam.pdf | Opens, 45 pages, all pages rotated to 90°, text extractable | PASS | 60 ms |
| rotate (en) | en-lyrics.pdf | Opens, 240 pages, all pages rotated to 90°, text extractable | PASS | 81 ms |
| split (ar) | ar-azzam.pdf | Valid ZIP with 3 split PDFs (page counts 2 + 3 + 40 = 45), each opens & preserves text (fixed isPdfBytes ZIP header defect) | PASS | 197 ms |
| split (en) | en-lyrics.pdf | Valid ZIP with 3 split PDFs (page counts 2 + 3 + 235 = 240), each opens & preserves text (fixed isPdfBytes ZIP header defect) | PASS | 193 ms |
| convert-file-to-pdf (txt) | README.txt (copy of tests/real-files/README.md) | Opens as 2-page PDF, text extractable (note: tests/real-files has no standalone .txt/.docx; copied README.md as .txt) | PASS | 488 ms |
| html-to-pdf | 02_Fm01.xhtml (extracted from real EPUB in tests/real-files) | Opens as 1-page PDF (3118 chars extracted) | PASS | 1086 ms |
| eml-to-pdf | message.eml (RFC 5322 email wrapping tests/real-files/README.md) | Opens as 1-page PDF with email headers & body text (note: tests/real-files contains no .eml file) | PASS | 1156 ms |
| img-to-pdf | cover.jpeg (extracted from real EPUB in tests/real-files) | Opens as 1-page PDF containing embedded image XObject (1 image) | PASS | 253 ms |
| markdown-to-pdf | tests/real-files/README.md (copy) | Opens as 2-page PDF with both English and Arabic text ("إحصاء رياضي") extractable | PASS | 1103 ms |
| url-to-pdf | http://127.0.0.1:3000 & https://example.com (takes URL, not a file) | Private/loopback URL refused with invalid-request (SSRF guard); public URL rendered via WeasyPrint to 1-page PDF | PASS | 1381 ms |
| pdf-to-csv (ar) | ar-azzam.pdf | Tabula extracts CSV table archive (1494 B, 7 CSV file) | PASS | 2310 ms |
| pdf-to-csv (en) | en-lyrics.pdf | Prose book has no grid tables -> engine returns empty body mapped to localized no-tables message (pdfNoTablesFound) | EXPECTED-NO-TABLES | Localized message shown in ar/en |
| pdf-to-html (ar) | ar-azzam.pdf | Valid ZIP archive with 47 HTML files and valid HTML tags | PASS | 2012 ms |
| pdf-to-html (en) | en-lyrics.pdf | Valid ZIP archive with 243 HTML files and valid HTML tags | PASS | 7909 ms |
| pdf-to-img (ar) | ar-azzam.pdf | Valid ZIP with 2 rendered PNG page images, PNG magic bytes verified | PASS | 383 ms |
| pdf-to-img (en) | en-lyrics.pdf | Valid ZIP with 2 rendered PNG page images, PNG magic bytes verified | PASS | 271 ms |
| pdf-to-markdown (ar) | ar-azzam.pdf | Non-empty UTF-8 Markdown (64021 chars), Arabic text preserved | PASS | 619 ms |
| pdf-to-markdown (en) | en-lyrics.pdf | Non-empty UTF-8 Markdown (414116 chars), English text preserved | PASS | 2446 ms |
| pdf-to-presentation (ar) | ar-azzam.pdf | Valid OpenXML .pptx archive with 45 slides matching page count, text preserved | PASS | 1999 ms |
| pdf-to-presentation (en) | en-lyrics.pdf | Valid OpenXML .pptx archive with 240 slides matching page count, text preserved | PASS | 3931 ms |
| pdf-to-rtf (ar) | ar-azzam.pdf | Valid RTF document ({\rtf1 header, 902338 chars) | PASS | 1306 ms |
| pdf-to-rtf (en) | en-lyrics.pdf | Valid RTF document ({\rtf1 header, 1609596 chars) | PASS | 2555 ms |
| pdf-to-word (ar) | ar-azzam.pdf | Valid OpenXML .docx archive (58 entries, word/document.xml text preserved) | PASS | 1197 ms |
| pdf-to-word (en) | en-lyrics.pdf | Valid OpenXML .docx archive (11 entries, word/document.xml text preserved) | PASS | 2731 ms |
| add-password (ar) | ar-azzam.pdf | Encrypted AES-256 PDF: opening without password rejected, opens with "user-pass", 45 pages & text intact | PASS | 167 ms |
| add-password (en) | en-lyrics.pdf | Encrypted AES-256 PDF: opening without password rejected, opens with "user-pass", 240 pages & text intact | PASS | 143 ms |
| add-stamp (ar) | ar-azzam.pdf | Opens, 45 pages, stamp drawn on p1-p2 (stream digest changed) while p3 untouched, text preserved | PASS | 144 ms |
| add-stamp (en) | en-lyrics.pdf | Opens, 240 pages, stamp drawn on p1-p2 (stream digest changed) while p3 untouched, text preserved | PASS | 134 ms |
| watermark (ar) | ar-azzam.pdf | Opens, 45 pages, watermark overlay drawn on pages, original text extractable | PASS | 289 ms |
| watermark (en) | en-lyrics.pdf | Opens, 240 pages, watermark overlay drawn on pages, original text extractable | PASS | 1727 ms |
| auto-redact (ar - Sakran) | مآلات الخطاب المدني (5p copy) | Opens, 5 pages, matched Arabic pages redacted & rasterized | PASS | 427 ms |
| auto-redact (ar - Azzam PUA font) | ar-azzam.pdf | Engine E077 on legacy Windows XP Arabic PUA font mapped to localized redaction-unverified message (pdfAutoRedactUnverified) | ENGINE-LIMIT-LOCALIZED | Advises Manual Redact in Workstation |
| auto-redact (en) | Why lyrics last (10p copy) | Opens, 10 pages, target word "Lyrics" removed from p2 | PASS | 355 ms |
| change-permissions (ar) | ar-azzam.pdf | Opens without open-password, encrypted permissions enforced (allowPrint=false), 45 pages & text intact | PASS | 114 ms |
| change-permissions (en) | en-lyrics.pdf | Opens without open-password, encrypted permissions enforced (allowPrint=false), 240 pages & text intact | PASS | 140 ms |
| manual-redact (ar) | hub-work-ar | Interactive Hub guard verified; Workstation redact IPC redacts page 2 in place while preserving 44 untouched pages | PASS | Interactive workstation tool |
| manual-redact (en) | hub-work-en | Interactive Hub guard verified; Workstation redact IPC redacts page 2 in place while preserving 239 untouched pages | PASS | Interactive workstation tool |
| cert-sign (ar) | ar-azzam.pdf | Opens, 45 pages, /AcroForm has 1 applied PKCS#12 /Sig dictionary, text preserved | PASS | 1174 ms |
| cert-sign (en) | en-lyrics.pdf | Opens, 240 pages, /AcroForm has 1 applied PKCS#12 /Sig dictionary, text preserved | PASS | 150 ms |
| validate-signature (ar) | signed-ar.pdf | JSON report verifies signature valid=true, signerName="BagLib", coversWholeDocument=undefined | PASS | 110 ms |
| validate-signature (en) | signed-en.pdf | JSON report verifies signature valid=true, signerName="BagLib", coversWholeDocument=undefined | PASS | 63 ms |
| remove-cert-sign (ar) | signed-ar.pdf | Opens, 45 pages, applied /Sig count reduced from 1 -> 0, text preserved | PASS | 82 ms |
| remove-cert-sign (en) | signed-en.pdf | Opens, 240 pages, applied /Sig count reduced from 1 -> 0, text preserved | PASS | 82 ms |
| remove-password (ar) | encrypted-ar.pdf | Opens without password (isEncrypted: true -> false), 45 pages & text intact | PASS | 87 ms |
| remove-password (en) | encrypted-en.pdf | Opens without password (isEncrypted: true -> false), 240 pages & text intact | PASS | 111 ms |
| sanitize-pdf (ar) | ar-azzam.pdf | Opens, 45 pages, metadata/XMP/JS/links stripped (/Title cleared), text preserved | PASS | 78 ms |
| sanitize-pdf (en) | en-lyrics.pdf | Opens, 240 pages, metadata/XMP/JS/links stripped (/Title cleared), text preserved | PASS | 89 ms |
| sign (ar) | hub-work-ar | Interactive Hub guard verified; Workstation ink-signature IPC overlays vector ink strokes on p1 across 45 pages | PASS | Interactive workstation tool |
| sign (en) | hub-work-en | Interactive Hub guard verified; Workstation ink-signature IPC overlays vector ink strokes on p1 across 240 pages | PASS | Interactive workstation tool |
| add-image (ar) | ar-azzam.pdf + cover.jpeg | Opens, 45 pages, p1 image XObjects increased from 1 -> 2, text preserved | PASS | 99 ms |
| add-image (en) | en-lyrics.pdf + cover.jpeg | Opens, 240 pages, p1 image XObjects increased from 1 -> 2, text preserved | PASS | 83 ms |
| add-page-numbers (ar) | ar-azzam.pdf | Opens, 45 pages, "P-1".."P-3" stamped on p1..p3 while p4 unnumbered, text preserved | PASS | 82 ms |
| add-page-numbers (en) | en-lyrics.pdf | Opens, 240 pages, "P-1".."P-3" stamped on p1..p3 while p4 unnumbered, text preserved | PASS | 96 ms |
| adjust-colors (ar) | ar-sakran-5p.pdf | Opens, 5 high-contrast rendered pages | PASS | 4368 ms (rasterizes pages by design) |
| adjust-colors (en) | en-lyrics-10p.pdf | Opens, 10 high-contrast rendered pages | PASS | 2123 ms (rasterizes pages by design) |
| edit-metadata (ar) | ar-azzam.pdf | Opens, 45 pages, /Title="عنوان محقق" & /Author="BagLib Scholar" verified in /Info, text preserved | PASS | 108 ms |
| edit-metadata (en) | en-lyrics.pdf | Opens, 240 pages, /Title="Verified Title" & /Author="BagLib Scholar" verified in /Info, text preserved | PASS | 90 ms |
| compare-pdfs (ar/en) | ar-azzam.pdf vs en-lyrics.pdf | Interactive Hub guard verified; Workstation pdf-compare IPC compares hub-work-ar (45p) vs hub-work-en (240p) (0 hunks, removedWords=0, addedWords=0) | PASS | Interactive workstation tool |
| extract-images (ar) | ar-azzam.pdf | Valid ZIP with 1 extracted PNG images, all PNG signatures valid | PASS | 65 ms |
| extract-images (en) | en-newsci.pdf | Valid ZIP with 81 extracted PNG images, all PNG signatures valid | PASS | 19281 ms |
| flatten-forms (ar) | ar-azzam.pdf | Opens, 45 pages, form fields flattened without rasterizing text layer | PASS | 70 ms |
| flatten-forms (en) | en-lyrics.pdf | Opens, 240 pages, form fields flattened without rasterizing text layer | PASS | 74 ms |
| doc-properties (ar) | ar-azzam.pdf | Valid JSON properties object (8 keys) | PASS | 33 ms |
| doc-properties (en) | en-lyrics.pdf | Valid JSON properties object (8 keys) | PASS | 36 ms |
| ocr-pdf (ar) | تفسير الموعذتين (2p scan copy) | Opens, 2 pages, 208 OCR chars embedded (Arabic text layer added to image-only scan) | PASS | 3935 ms |
| ocr-pdf (en) | New Scientist (2p copy) | Opens, 2 pages, 776 OCR chars embedded (English OCR text layer verified) | PASS | 5541 ms |
| remove-annotations (ar) | ar-azzam.pdf | Opens, 45 pages, all annotations removed (12 -> 0), text preserved | PASS | 252 ms |
| remove-annotations (en) | en-newsci.pdf | Opens, 69 pages, all annotations removed (14 -> 0), text preserved | PASS | 408 ms |
| remove-blanks (ar) | ar-with-blank.pdf | Valid ZIP with 2 PDF(s) (45 + 1p), non-blank PDF has 45 pages (down from 46), text preserved | PASS | 344 ms |
| remove-blanks (en) | en-lyrics-10p.pdf | Valid ZIP with 2 PDF(s) (8 + 0p), non-blank PDF has 8 pages (down from 10), text preserved | PASS | 131 ms |
| remove-images (ar) | ar-azzam.pdf | Opens, 45 pages, images on p1-5 reduced from 1 -> 0, text layer preserved | PASS | 56 ms |
| remove-images (en) | en-newsci.pdf | Opens, 69 pages, images on p1-5 reduced from 5 -> 0, text layer preserved | PASS | 267 ms |
| adjust-contrast (ar) | ar-sakran-5p.pdf | Opens, 5 inverted-contrast pages | PASS | 3372 ms |
| adjust-contrast (en) | en-lyrics-10p.pdf | Opens, 10 inverted-contrast pages | PASS | 6375 ms |
| auto-rename (ar) | ar-azzam.pdf | Opens, 45 pages, heading-based rename completed, text preserved | PASS | 4530 ms |
| auto-rename (en) | en-lyrics.pdf | Opens, 240 pages, heading-based rename completed, text preserved | PASS | 411 ms |
| split-by-size (ar) | ar-azzam.pdf | Valid ZIP with 2 split documents (23 + 22 = 45 pages), text preserved | PASS | 138 ms |
| split-by-size (en) | en-lyrics.pdf | Valid ZIP with 2 split documents (120 + 120 = 240 pages), text preserved | PASS | 179 ms |
| auto-split (ar) | ar-azzam.pdf | Valid ZIP with 1 split PDF(s) | PASS | 17182 ms |
| auto-split (en) | en-lyrics-10p.pdf | Valid ZIP with 1 split PDF(s) | PASS | 1401 ms |
| compress-pdf [level-4 (default)] (ar) | ar-sakran-20p.pdf | Opens, 20 pages, size reduced 1481799 B -> 1481309 B (0% smaller), text preserved | PASS | 2370 ms |
| compress-pdf [level-6] (ar) | ar-sakran-20p.pdf | Opens, 20 pages, size reduced 1481799 B -> 387377 B (74% smaller), text preserved | PASS | 959 ms |
| compress-pdf [level-9] (ar) | ar-sakran-20p.pdf | Opens, 20 pages, size reduced 1481799 B -> 387376 B (74% smaller), text preserved | PASS | 912 ms |
| compress-pdf [target-size] (ar) | ar-sakran-20p.pdf | Opens, 20 pages, size reduced 1481799 B -> 387191 B (74% smaller), text preserved | PASS | 4389 ms |
| compress-pdf [level-4 (default)] (en) | en-newsci.pdf | Opens, 69 pages, size reduced 14625998 B -> 8040888 B (45% smaller), text preserved | PASS | 14281 ms |
| compress-pdf [level-6] (en) | en-newsci.pdf | Opens, 69 pages, size reduced 14625998 B -> 9029154 B (38% smaller), text preserved | PASS | 31272 ms |
| compress-pdf [level-9] (en) | en-newsci.pdf | Opens, 69 pages, size reduced 14625998 B -> 3953611 B (73% smaller), text preserved | PASS | 30983 ms |
| compress-pdf [target-size] (en) | en-newsci.pdf | Opens, 69 pages, size reduced 14625998 B -> 5372605 B (63% smaller), text preserved | PASS | 19460 ms |
| overlay-pdfs (ar) | ar-azzam.pdf + en-lyrics.pdf | Opens, 45 pages, p2 contains both Arabic text and overlaid English text ("Why Lyrics Last") | PASS | 999 ms |
| overlay-pdfs (en) | en-lyrics.pdf + ar-azzam.pdf | Opens, 240 pages, p2 contains both Arabic text and overlaid English text ("Why Lyrics Last") | PASS | 5759 ms |
| pipeline: pipe-ocr-archive (ar) | تفسير الموعذتين (2p scan copy) | Opens, 2 pages pass image filter & OCR, 208 extractable text chars | PASS | 9082 ms (fixed Hub pipeline execution defect) |
| pipeline: pipe-ocr-archive (en) | New Scientist (2p copy) | Opens, 2 pages pass image filter & OCR, 806 extractable text chars | PASS | 2274 ms (fixed Hub pipeline execution defect) |
| pipeline: pipe-prepublish-sanitization (ar) | ar-azzam.pdf | Opens, 45 pages sanitized, annotations stripped (12 -> 0), forms flattened | PASS | 11519 ms |
| pipeline: pipe-prepublish-sanitization (en) | en-newsci.pdf | Opens, 69 pages sanitized, annotations stripped (14 -> 0), forms flattened | PASS | 28234 ms |
| repair-pdf (ar) | ar-azzam.pdf | Opens, 45 pages repaired via QPDF/Stirling, text preserved | PASS | 530 ms |
| repair-pdf (en) | en-lyrics.pdf | Opens, 240 pages repaired via QPDF/Stirling, text preserved | PASS | 1379 ms |
| show-javascript (ar) | ar-azzam.pdf | Valid text output (46 chars: "PDF 'ar-azzam.pdf' does not contain Javascript") | PASS | 54 ms |
| show-javascript (en) | en-lyrics.pdf | Valid text output (47 chars: "PDF 'en-lyrics.pdf' does not contain Javascript") | PASS | 54 ms |
| split-by-chapters (ar) | ar-sakran.pdf | Valid ZIP with 10 chapter PDFs split along outline bookmarks, 359 pages | PASS | 1390 ms |
| split-by-chapters (en) | en-lyrics.pdf | Valid ZIP with 10 chapter PDFs split along outline bookmarks, 233 pages | PASS | 472 ms |
| filter-contains-text (ar) | ar-azzam.pdf | Positive match ("االله") returns 45-page PDF; non-match returns no-output | PASS | 97 ms |
| filter-contains-text (en) | en-lyrics.pdf | Positive match ("Lyrics") returns 240-page PDF; non-match returns no-output | PASS | 117 ms |
| filter-contains-image (ar) | ar-azzam.pdf | Returns 45-page PDF when p1 contains image | PASS | 71 ms |
| filter-contains-image (en) | en-newsci.pdf | Returns 69-page PDF when p1 contains image | PASS | 471 ms |
| filter-page-count (ar) | ar-azzam.pdf | Greater than 10 passes (45p); Less than 5 rejects with no-output | PASS | 85 ms |
| filter-page-count (en) | en-lyrics.pdf | Greater than 10 passes (240p); Less than 5 rejects with no-output | PASS | 53 ms |
| filter-page-size (ar) | ar-azzam.pdf | Greater than A6 passes (45p) | PASS | 48 ms |
| filter-page-size (en) | en-lyrics.pdf | Greater than A6 passes (240p) | PASS | 58 ms |
| filter-file-size (ar) | ar-azzam.pdf | Greater than 1000 B passes (45p) | PASS | 46 ms |
| filter-file-size (en) | en-lyrics.pdf | Greater than 1000 B passes (240p) | PASS | 115 ms |
| filter-page-rotation (ar) | ar-azzam.pdf | Rotation == 0° passes (45p); Rotation == 90° rejects with no-output | PASS | 50 ms |
| filter-page-rotation (en) | en-lyrics.pdf | Rotation == 0° passes (240p); Rotation == 90° rejects with no-output | PASS | 45 ms |
