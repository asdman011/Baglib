# Opening PowerPoint files (KEY-972)

Status: **research done, waits for the user's choice** (30 December 2026). Nothing was added or downloaded. Researched with Gemini (Neon, High, Google Search); sizes, versions and licences marked ✔ were read by Claude on npm or GitHub the same day.

## What BagLib has now

- `.ppt` and `.pptx` are known as a kind of material (`src/shared/material-form.ts`) but no reader opens them.
- The PDF reader (selection, search, thumbnails, notes, highlights) and `fflate`, which opens the zip inside a PPTX, are already part of the app.
- The optional PDF engine finds an installed LibreOffice (`stirling.ts`). It does not look for PowerPoint.

## The two formats

- **PPTX** (since 2007) is a zip with XML. JavaScript can draw it.
- **PPT** (before 2007) is a binary format. No JavaScript library was found that draws it; it needs PowerPoint, LibreOffice or a paid kit.

## The ways, by size added to BagLib

"Unpacked" is the npm package on disk with its source maps and every build; what ships in the app is smaller.

| Way | Added | PPT | PPTX | Licence | Arabic | Remarks |
|---|---|---|---|---|---|---|
| PowerPoint on the computer makes a PDF | 0 MB | yes | yes | the user's own Office | as in PowerPoint | Exact. Only where PowerPoint is installed. First opening takes seconds; the PDF is kept. |
| LibreOffice on the computer makes a PDF | 0 MB (its own download is about 244 MB) | yes | yes | MPL-2.0 | good, with an open bug for some Arabic slides | [bug 173587](https://bugs.documentfoundation.org/show_bug.cgi?id=173587) |
| [`@meshesha/pptxjs`](https://github.com/meshesha/PPTXjs) 2.0.0, 20 Nov 2026 ✔ | main build 0.36 MB; 5.9 MB unpacked; needs only `fflate`, already here ✔ | no | yes | MIT ✔ | right-to-left paragraphs, mixed text, a direction for files that name none ✔ (its own words) | Real text on the page, speaker notes, thumbnails in its editor, charts, SmartArt from the saved drawing, zip limits. No EMF/WMF pictures, no animations. Rewritten in November, so young. |
| [`@aared/viewer`](https://github.com/Abdo-Eid/aared) 0.1.1, 14 Oct 2026 ✔ | 3.3 MB unpacked, needs nothing else ✔ | no | yes, also XLSX and DOCX | Apache-2.0 ✔ | made for Arabic, compared with PowerPoint ✔ (its own words) | Real text, search with marks, notes. One author, 3 stars, no change since its first day ✔: a risk. |
| [`@aiden0z/pptx-renderer`](https://github.com/aiden0z/pptx-renderer) 1.4.0, 18 Oct 2026 ✔ | main build 1.3 MB, plus JSZip 0.7 MB and ECharts 57.5 MB unpacked ✔ | no | yes | Apache-2.0 ✔ | nothing said | Strongest for charts and effects; 31 open issues ✔. |
| [`pptx-preview`](https://github.com/501351981/pptx-preview) 1.0.7, Oct 2025 ✔ | 1.7 MB, plus ECharts, lodash, JSZip | no | yes | ISC on npm ✔, source not open | nothing said | Cannot be repaired by us. |
| [`pptxviewjs`](https://github.com/gptsci/pptxviewjs) 1.2.0, 2 Dec 2026 ✔ | 4.6 MB unpacked ✔ | no | yes | MIT ✔ | **fails**: it paints a picture, and the order of Arabic words can turn round | No selection, no search. |
| [`@extend-ai/react-pptx`](https://www.npmjs.com/package/@extend-ai/react-pptx) 0.8.0, 22 Dec 2026 ✔ | 20.4 MB unpacked ✔ | no | yes | MIT ✔ | yes for PPTX (measured by aared) | |
| Aspose.Slides 26.11 | 27.9 MB and a Java runtime | yes | yes | paid, from about $3,000 to ship it | not found | |
| LibreOffice inside the app (WebAssembly): [ZetaOffice](https://github.com/allotropia/zetajs) or [`@matbee/libreoffice-converter`](https://github.com/matbeedotcom/libreoffice-document-converter) 2.7.2 ✔ | about 50 MB (unverified) or 242 MB unpacked ✔ | yes | yes | MPL-2.0 ✔ | needs Arabic fonts packed with it | The only free way to read PPT with nothing installed. |
| Apryse 179 MB ✔, Nutrient 154 MB ✔ (unpacked) | | yes | yes | paid | not found | |
| ONLYOFFICE x2t | size not found | yes | yes | AGPL-3.0 | good; had to repair PPT | The licence reaches the whole app. |
| LibreOffice shipped with BagLib | 244 MB, up to 1.5 GB on disk | yes | yes | MPL-2.0 | as above | |
| Apache POI | jars and a Java runtime | yes | yes | Apache-2.0 | weak when it draws | Good only for taking out text. |

## What others did, and what went wrong

- Obsidian's [ppt-viewer](https://community.obsidian.md/plugins/ppt-viewer) tries PowerPoint, then LibreOffice, then a JavaScript viewer. The same order is recommended here. Its complaints: slow first opening, blurred pages, broken charts in the last way.
- Another [Obsidian plugin](https://github.com/emmanuek5/obsidian-powerpoint) needs LibreOffice and shows nothing without it.
- [OpenAI's Codex app](https://github.com/openai/codex/issues/43440) painted slides on a canvas and turned Arabic and Hebrew words round. So: only libraries that write real text.
- QuickLook's plugin is tied to Syncfusion's licence.

## Recommendation

1. **PowerPoint, where it is installed, makes a PDF** that opens in BagLib's own reader. 0 MB, PPT and PPTX, exact Arabic, and highlights, notes, search and cards work at once. A hidden run in the background, with a time limit, never touching a PowerPoint window that is open; the original file is never changed; the PDF is kept beside BagLib's data.
2. **LibreOffice, where it is installed, does the same** as the second choice.
3. **Neither is there: `@meshesha/pptxjs` shows PPTX.** About 0.4 MB. Before it is chosen for good, it and `@aared/viewer` are compared on the same real Arabic slides; the user's yes covers downloading both for that.
4. **PPT with neither of them:** say plainly that this old kind needs PowerPoint or LibreOffice, with a button for the file's folder. A 50 to 240 MB part only for this is not worth it now.

Speaker notes: read from the PPTX with `fflate` (no new part) and shown beside the page. For PPT they are left out in the first version.

## Risks

- PowerPoint can ask for a password or open a protected view and wait: the run is stopped after a time limit and the next way is tried.
- Slides with a missing Arabic font break lines differently in ways 2 and 3.
- Animations are lost in every way.
- A PPTX is a zip from strangers: limits for size and number of entries, no scripts, no links loaded from outside.

## The user decides

- Yes to way 1 and 2 (no new part)?
- Yes to the new dependency `@meshesha/pptxjs` (and downloading `@aared/viewer`, 3.3 MB, to compare)?
- One or two real PowerPoint files, one Arabic, for the tests: `tests/real-files` has none.

## Not verified

The size of ZetaOffice, the prices, the quality of any library with real Arabic slides: none was run here.
