# Lectures, OCR Benchmark and Modular Install

Waves 6 and 7: KEY-255 to KEY-261, under KEY-225, KEY-226 and KEY-2. Implemented in the working tree on 2026-11-02 by Claude Code. Not committed, not pushed and not updated in Jira. No new table, migration or dependency, and nothing was downloaded.

User decisions on 2026-11-02:

- Audiobooks stay in the reader.
- KEY-257 targets Coursera through its developer API.
- KEY-258 uses printed pages only.
- Skipped OCR parts come back by rerunning the installer.

## What each ticket got

| Ticket | Done in the app | Still open |
| --- | --- | --- |
| KEY-255 | A Lectures view in the navigation that plays local MP3, M4A, MP4, MOV, MKV, WebM and others. It reads sections from the file, lets you add your own, and saves speed and position. | Audiobooks stay in the reader, by decision. MKV with codecs other than VP8, VP9, H.264 and AAC was not tried. |
| KEY-256 | **Note at this moment** writes a `media:<lecture>:<seconds>` link into a study note. **Screenshot to note** saves the frame and embeds it in the note. Following a link opens the lecture at its moment, and each lecture lists its own notes. | Screen and voice recording were not built; the ticket's done-when needs only timestamps and screenshots. |
| KEY-257 | Coursera progress through an organisation's API app. Credentials are encrypted by the operating system, and progress is shown in Pathways with links to each course. | Udemy and edX are not covered. Coursera offers no notes. Not tried against the real API: no organisation account. |
| KEY-258 | A repeatable benchmark, a page-layout choice in the reader and the Hub, and an explanation of the PaddleOCR-VL gap. | Vocalized text misses the target. No manuscripts are in the set. |
| KEY-259 | **Compare with a reference text** in the OCR inspector. **From cover photo** in the Library proposes a physical book in the usual form for review before saving. | Shamela text is pasted by hand; Baglib does not fetch it. |
| KEY-260 | Book-site mirrors live in one file, updatable from a file or from a remembered https address. The installer can skip OCR, about 240 MB. | Python and the PDF engine cannot be skipped yet. Duplicity was evaluated and not adopted. |
| KEY-261 | A concept note only, below. | Needs an architecture decision and the user's approval. |

## KEY-255 and KEY-256: lectures

- **Historical storage, superseded by KEY-342 and the KEY-347 section below.** Lectures sit outside the Work → Edition → Source library. The list is the `app_settings` row `media.lectures.v1`. Position and speed reuse migration 013's `audiobook_playback_progress`, keyed by lecture id. Screenshots are PNG files in `<userData>/lecture-shots`.
- **Sections.** These are read from MP3 ID3 CHAP frames, MP4 and M4A Nero `chpl` boxes (even when `moov` follows the media data), and Matroska `Chapters`. QuickTime chapter tracks are not read.
- **Playback.** Electron 32's own media stack plays all of these; no codec was added.
    - Verified live: MP3 (a copy of a cached recitation file with a chapter tag put in front), WebM VP9, MP4 H.264, the same MP4 renamed to MOV, and MKV H.264.
    - The served types are `.mov` as `video/mp4` and `.mkv` as `video/webm`, which Chromium accepts.
- **Bug found and fixed.** Local file addresses had the drive colon encoded (`D%3A`), which the asset protocol refuses. `localAssetUrl` in `file-path-helper.ts` now builds them for lectures, screenshot embeds and cover photos.

## KEY-257: Coursera

From dev.coursera.com, read on 2026-11-02:

- The API is for Coursera Business, Campus and Government customers. An organisation admin registers an app and gets a key and secret.
- The token comes from `POST https://api.coursera.com/oauth2/client_credentials/token` with Basic auth and `grant_type=client_credentials`, and is valid for 1800 seconds.
- `GET /ent/api/businesses.v1/{orgId}/enrollmentReports` returns `overallProgress`, `isCompleted`, `contentName`, `contentSlug`, `externalId` and `email`, with paging. There is no endpoint for notes and no individual-learner access.

Baglib reads every report page and keeps only rows whose `externalId` or `email` matches the learner. Credentials are encrypted with Electron `safeStorage` and refused when only basic text encryption exists. The page never receives them back. Development builds can point at a stand-in server through `BAGLIB_COURSERA_API`; installed builds cannot.

## KEY-258: Arabic OCR benchmark

`scripts/ocr-benchmark/benchmark.py` has three steps:

- **`build`** renders known Bukhari text from the local hadith corpus (read-only) into A4 pages at 300 DPI through WeasyPrint and Poppler. It makes four scan-like copies with rotation, blur, noise and JPEG artefacts.
- **`run --engine`** reads every page with one engine.
- **`score`** reports four measures:
    - letter error with marks, digits and punctuation removed
    - the same with digit-only rows dropped
    - word error, plus words read correctly in any order
    - for vocalized pages, error with marks kept

The set has 10 pages with ground truth: plain prose in three fonts, vocalized prose, two columns, and a verse layout. **These are synthetic print, not scans of real books, and there are no manuscripts.** The target is 10% letter error or lower on printed pages.

Letter error per page and engine. `hub-before` is OCRmyPDF with Tesseract's own segmentation and deskew, as Stirling calls it; `hub-psm6` is the new "lines" layout. PaddleOCR-VL ran on three pages only, at about 3 to 4.5 minutes each.

| Page | psm 3 | psm 4 | psm 6 | hub-before | hub-psm6 | PaddleOCR-VL |
|---|---|---|---|---|---|---|
| prose-arial | 0.7% | 0.7% | 0.7% | 0.7% | 0.7% | - |
| prose-arial-scan | 0.7% | 0.7% | 0.7% | 1.4% | 1.4% | - |
| prose-typesetting | 2.4% | 2.4% | 2.3% | 2.0% | 1.7% | - |
| prose-times | 0.7% | 0.7% | 0.7% | 0.9% | 0.9% | - |
| prose-vocalized | 20.5% | 20.1% | 17.9% | 28.3% | 14.5% | 12.2% |
| prose-vocalized-scan | 27.3% | 27.3% | 17.9% | 13.5% | 13.7% | - |
| two-column | 6.0% | 68.2% | 68.2% | 0.3% | 68.2% | - |
| two-column-scan | 0.4% | 68.4% | 68.4% | 0.4% | 68.2% | - |
| verse-layout | 57.8% | 11.2% | 1.5% | 58.3% | 3.0% | 48.1% |
| verse-layout-scan | 12.0% | 11.2% | 1.8% | 32.8% | 3.0% | 47.6% |

Findings:

- **Target met** for plain printed prose by every engine. **Missed** for vocalized text: best 12.2% (PaddleOCR-VL), Tesseract 14.5 to 28%.
- **No one page segmentation fits.** Automatic (psm 3) is the only mode that keeps two columns apart, and it fails verse. psm 6 reads verse best and wrecks two columns. Tesseract's mean word confidence could not tell them apart: it rated the scrambled two-column reading as high as the right one. So the layout is a choice the reader makes.
- **Reader default changed from psm 4 to psm 6.** psm 6 is as good or better than psm 4 on every page in this set. The OCR pill gains a **Lines / Columns** choice, stored as `ocr.layout.v1`.
- **The Hub fix.** Stirling cannot pass a page segmentation to Tesseract. The Hub's OCR tool now has a page layout option:
    - **Lines** runs OCRmyPDF directly with psm 6 (`layout-ocr.ts`), using the same tools and language data.
    - **Automatic or columns** keeps the Stirling path unchanged.
- **Hub fix, live.** On the verse page through the real pipeline, the OCR text scored 3.6% letter error (OCRmyPDF sidecar). Read back from the PDF with `pdftotext`, the text layer lists each hemistich column on its own: 62.3% in reading order, with 67.8% of words found. That is how OCRmyPDF lays out its text layer, and it applies to the Stirling path too.
- **Why PaddleOCR-VL scored 12.5% once and 25.9% the next time.** On the verse pages it read 87.8% of words in some order, the same as the best Tesseract mode, but letter error was 48%. Its output swaps hemistich order on some rows and not others, and the score depends on order. Section 10 of the OCR doc also notes invented number rows on the real page. **Unstable hemistich order plus stray digit rows explain the gap.** The original page's transcription was never saved, so that page itself could not be rescored.

## KEY-259: comparison and cover photo

- **Comparison** is word-level on normalized keys. Marks, tatweel and punctuation are ignored, and alif forms are merged. ة/ه and ى/ي stay distinct, so those reading errors still show. Both texts are shown as written and neither is changed. At most 4000 words per text are compared.
- **Cover photo.** The flow goes OCRmyPDF, then `proposeFromCover`, then the existing metadata lookup.
    - `proposeFromCover` takes the largest print as the title, joining a neighbouring line of near the same size, and takes the author after a marker such as تأليف.
    - The photo is copied into `<userData>/covers` and becomes the cover.
    - The add-book form opens filled in, as a physical book, and nothing is saved until the reader confirms.
    - Live: a rendered cover reading رياض الصالحين / تأليف: الإمام النووي was read, and the online metadata lookup then proposed «رياض الصالحين من حديث سيد المرسلين» by «الإمام أبو زكريا النووي».

## KEY-260: modular install and the mirror file

- **Mirror file.** `shared/source-urls.ts` holds the built-in list. A file imported or fetched from a user-given https address replaces it, and is stored as `sources.urls.v1`.
    - Only bare https origins are accepted: no path, login or port.
    - A stored file that stops validating falls back to the built-in list.
    - LibGen search, Anna's Archive search and the LibGen downloader all read from it.
    - **Still hard-coded:** the content shield's blocking patterns, and a few referer defaults in the downloader.
- **Installer.** A fourth checkbox on the options page: **Install text recognition (OCR) with Arabic and English data, about 240 MB**.
    - Unticked, the installer removes `pdf-engine/tesseract`, `ocr-best` and `tessdata` after copying, and saves `SkipOcr` beside the existing `SkipFileAssociations`.
    - Updates keep the choice. Rerunning the installer with the box ticked restores the folders.
    - The app already reports missing OCR and falls back to Windows OCR.
    - Python and the PDF engine stay, because other PDF tools need them.
- **Duplicity, evaluated against KEY-147.** Not adopted.
    - Duplicity is a POSIX tool built on Python and GnuPG; this claim comes from its documentation and was not tested here. It would need Cygwin or WSL on Windows.
    - Baglib already makes verified snapshot ZIPs, and Wave 4a added a verified backup before each migration.
    - Incremental encrypted backup is worth a later ticket of its own.

## KEY-261: book clubs, concept note

The board pairs book clubs with Goodreads. Baglib is local-first and has no accounts or server. Shared clubs would need at least one of:

1. A hosted service with accounts, which is new infrastructure, cost and privacy duties.
2. Peer-to-peer or shared-folder sync of a club file, which has no moderation and conflicts are hard.
3. Export and import of reading lists and notes that members exchange by any channel, with no live club.

Option 3 fits the current architecture and needs no approval beyond its UI. Options 1 and 2 need an ADR and the user's decision. Nothing is built.

## Verification

- **Live:** `scripts/wave6-live` passed in Arabic and English. It used the real main process, preload and dev renderer, a throwaway profile, media recorded by the app's own Chromium and a copied recitation MP3. Coursera ran against a local stand-in, and dialogs were stubbed.
    - Covered: all five formats, sections, speed and resume across a reload, the timestamp note, the screenshot note with its image, the jump back from the note, Coursera import with encrypted credentials, the cover photo, the mirror file, and Hub OCR with lines.
    - Latest run: `.baglib-data/wave6-live-Zf3bDq`.
    - Screenshots inspected: lectures at 1280 and 480, note screenshot, mirror panel and cover form.
- **Installer:** a throwaway build used a separate app ID, a fake file type and the cached Electron and NSIS. Its script differs only in the association list.
    - Silent install with OCR, reinstall with `SkipOcr` (OCR removed, app kept), reinstall with OCR (restored), uninstall (clean).
    - The real `.pdf` registration was unchanged.
    - The options page itself was not clicked.
- **Tests:** `tests/services/wave6.test.ts` and `tests/services/wave7.test.ts`, plus `libgen.provider.test.ts` now reading the shared list.


## KEY-347 lecture imports and study player, 2026-11-14

Codex inspected Baglib source, migration 028, the domain data dictionary, existing series contracts, timestamp note links and local Next.js client-component guidance. This entry records local implementation and executed tests. No external application was investigated for this task.

### Storage and import behavior

Lecture Works follow the approved Work ? Edition ? Source model through `SqliteWorkRepository`. The historical storage description above has been superseded. `LectureLibrary.list()` migrates legacy settings entries idempotently and uses settings for sections. Series membership uses the existing `lecture_series` and `lecture_series_item` tables, with `LectureSeriesRepository` handling assignment and order. No schema, dependencies or downloads were added.

- `LectureLibrary.add()` expands selected folders recursively, skips nested symbolic links, and retains direct parent folders. The Lectures view offers the centralized ar/en Import Folder action and accepts folder drops through the existing preload API. Individual supported files retain the existing import entry point.
- `LectureSeriesRepository.importFiles()` creates a new series for each parent folder in a multi-media import or explicitly selected folder. A single individual file stays ungrouped. Parent folders with the same basename receive distinct series, and a later import creates a fresh series. Existing series can still be selected explicitly using each item's assignment control.
- Series order uses `Intl.Collator('ar', { numeric: true, sensitivity: 'base' })` on original filenames, including Arabic-Indic digits, with a deterministic path tie-break. Canonical titles and filenames stay unchanged. Folder-derived series display names fit the existing 200-character series-name limit.
- `DigitalImportPipelineService.importFiles()` tracks newly created Work IDs and applies the same series repository logic. Skipped duplicates and existing Works updated through duplicate-resolution operations retain their memberships. `ipc/digital.ts` carries folder provenance privately within the originating webContents discovery session, including one-item folders, and clears it when a batch starts or its owner closes.
- Series creation and membership assignment share a database transaction. Empty imports and duplicate-only retries create no empty series. A cancelled batch groups its successfully created items using the original selection.

### Player and notes

- `LectureMediaControls` sets the entire control bar to `dir="ltr"` in both languages, preserving playback, skip, time, volume, speed, captions, PiP and fullscreen ordering. Labels and tooltips continue through centralized translations.
- `LecturesView.Player` exposes an auto-next checkbox only for series members, saving the existing `autoplay_next` value. The existing five-second `LectureContinueNext` countdown uses `nextSeriesLecture()` and stops at the containing series' final item. Turning auto-next off leaves the explicit next action available.
- Empty cues omit both the transcript panel and search input, as well as the overlay transcript opener. Loading subtitles remains available. Transcript-present rendering and Arabic-normalized search stay in the existing transcript component.
- Study layout contains an inline note textarea under Sections, beside media at desktop width and below media on narrow screens. Save and Ctrl+Enter use the existing `studyNotes.save`, `studyLinkText` and `lectureTarget` path, producing the same integer-second `media:<workId>:<seconds>` links as KEY-256. Save failures retain the draft and show the existing localized error. Saved notes remain listed with their seekable timestamps. Overlay layout retains the existing note action.

### Executed verification

- Focused project-runner tests passed 39/39, including nine new grouping/player regressions and the quota-tracker compatibility suite. Coverage includes folder groups, two same-name folders, repeat imports, single files, singleton folders, Arabic/Latin natural numeric ordering, series next/end boundaries, translated controls, explicit LTR and transcript-present/absent rendering.
- `scripts/lecture-series-live/run.mjs` passed two native language cases, ar/RTL and en/LTR, using copies of the real manifest-listed Arabic and English MP4s. Native folder-picker responses are supplied by the harness. It also exercised generic discovery/import IPC for a one-item folder, inline mixed-script note saving at second 3, actual media endings, enabled/disabled autoplay, series-end stopping and the ungrouped toggle omission.
- Desktop 1440 and narrow 480 screenshots are retained in `.baglib-data/KEY-347-evidence/`. Arabic desktop/mobile and English desktop screenshots were visually inspected. Ten screenshots, zero renderer errors, both original SHA-256 values unchanged, and the disposable profile and owned renderer were removed. Existing user applications were never closed.
- TypeScript and main/preload build pass. Scoped ESLint has zero errors and two pre-existing unused-variable warnings in `work.repository.ts`.
- Final full suite at concurrency two passed 2229 tests with zero failures and two pre-existing PDF TODOs. Publication receipts are recorded in `CURRENT_TASK.md` and the local KEY-347 report.

Live media coverage was Arabic/English MP4. Supported audio grouping uses generated MP3 fixtures in focused tests. The real audio corpus supplies WMA, which remains outside the existing supported lecture formats. Other codecs and formats were not freshly played in this task.


## KEY-348 library series, density and media covers, 2026-11-14

Codex inspected Baglib source after KEY-347 commit 6f9c368, including ADR-014, ADR-015, migration 028, the data dictionary, Work contracts, existing metadata readers, profile cover storage and local Next.js client guidance. This section records ordinary source implementation. No external application was investigated.

### Library entries and ordered contents

- `src/shared/library-series.ts` builds display entries before library pagination. Explicit `LectureSeriesRepository.list()` membership supplies lecture-series identity and order. Empty groups emit no entry, and active Work lookup removes trashed members. Groups show their canonical name, localized item count and the first active member's cover.
- `seriesTitle` and `volumeNumber` already exist in Work metadata and are persisted by `SqliteWorkRepository`. Lecture, podcast and video Works with those values can group without database changes. Explicit lecture membership takes precedence. Metadata groups use work type and NFC-trimmed canonical series title, then existing numeric volume ordinals, natural title order and ID tie-breaking. Absent series metadata leaves media individually accessible. Metadata names are never Arabic-search normalized for identity.
- `LibraryGridView` renders one series card or row and opens an ordered Sheet. Each item uses the existing safe Work opener. Search presents individual matching Works through the existing search normalization. Cover and bulk-selection operations continue to use real Work IDs. Pagination counts display entries, while the existing collection and navigation counts continue to count underlying Works.
- `LibrarySeriesCard` uses logical start alignment, `bdi` canonical names and relaxed line height. Arabic and English item-count wording lives in centralized translations.

### Ctrl+wheel sizing

`src/shared/library-density.ts` reuses the existing compact/comfortable/spacious grid settings and compact/normal row settings as bounded size steps. Ctrl+wheel up increases size, and down decreases size. The library root has a non-passive native wheel listener and suppresses browser zoom for those events. Plain wheel retains scrolling, and events outside the library retain their normal handling. The existing `library_view_preferences` settings payload persists both densities. No extra persisted setting is introduced.

### Media-cover fallback and lifecycle

- The bounded `media-sections.ts` tag readers now recognize ID3v2.3/v2.4 APIC and MP4/M4A covr artwork. `media-metadata.ts` checks PNG/JPEG signatures and uses `EpubCoverExtractor.persistCoverBuffer` for profile `covers/` storage. Direct lecture imports save the resulting existing `coverImage` metadata, and the digital extractor already forwards the same metadata path.
- `MediaCoverBackfill` runs a sequential background queue after Workspace book loads and import refreshes. Saved art wins, followed by embedded art. A missing video cover uses a detached muted renderer video, seeks to half its duration and draws a PNG with width capped at 640 pixels. Success, decoding errors and the 15-second timeout release the decoder. Supported audio can supply embedded art, and frame capture runs for supported video extensions.
- `MediaCoverService` validates the active Work/source and bounded PNG payload, then persists through the existing cover helper. Its transaction patches only the existing cover metadata and rereads it before writing. Concurrent user art and other metadata edits are preserved. A missing file, unsupported decoder, invalid image or storage failure leaves the existing placeholder. The queue attempts each Work/path once per mounted session, and can retry after a later app session.
- Series art is always taken from the first active item in its series order. A later member's cover does not substitute for a missing first-item cover.

### Executed verification and coverage limits

Focused regressions pass 21/21 through the project runner, covering explicit grouping/query/search/deletion, existing metadata grouping, Arabic-Indic ordinals, density bounds/settings persistence, artwork parsing, import/lazy artwork persistence, corruption fallback, midpoint capture/decoder cleanup and existing lecture import/player behavior.

The native harness `scripts/library-series-live/run.mjs` uses copies of the real manifest-listed Arabic and English MP4s in a throwaway `.baglib-data/` profile. Both language cases verify two series and one standalone Work, ordered opening, individual numeric and Arabic-normalized searches, five nonempty profile covers including a previously imported Work, native Ctrl+wheel zoom suppression, actual plain-wheel scrolling, size bounds and persistence after reload. Screenshots at 1440 and 480 are retained in `.baglib-data/KEY-348-evidence/`. Native dialogs are supplied by the harness. Original hashes are checked after each run and the disposable profile and owned renderer are removed.

Embedded art uses generated APIC/covr edge-case fixtures because the supplied real MP4s have no embedded art. New live codec coverage is MP4. Existing Matroska tag readers have no artwork attachment extraction, so such videos fall through to renderer decoding. ID3 compression/unsynchronization and additional artwork containers retain fallback behavior. Those limitations need no new schema or dependency and introduce no architectural gate.

Final validation totals are recorded in the KEY-348 CURRENT_TASK handoff and local agent report.

## KEY-260 and KEY-470, 2026-11-29 (Claude Code)

Supersedes "Python and the PDF engine cannot be skipped yet" and "still hard-coded" above.

- **Parts.** `src/shared/features.ts` is the list: Quran, Sunnah, poetry, PDF tools, OCR, transcription, editor. `tests/services/features.test.ts` keeps it in step with `installer.nsh` and `electron-builder.yml`.
- **Maintainer, once:** `node scripts/source-feed/feed.mjs init https://<host>/baglib-links.json`, then build a release. The private key stays in `<home>/.baglib/`; back it up.
- **Maintainer, each change:** edit `scripts/source-feed/links.json`, run `node scripts/source-feed/feed.mjs sign`, upload `release/source-feed.json` to that address. Installed copies take it within 12 hours.
- **Part downloads:** `feed.mjs pack` builds the ZIP files and records size and SHA-256; upload them, put the addresses in `links.json`, sign.
- **Preview videos:** put an 11-character YouTube id per part and language under `videos` in `links.json`.
- **Why signed:** parts contain programs. With the signature any ordinary host can be used, and a changed host or file installs nothing.

## KEY-688 Waraqa benchmark on real scans, 2026-12-20 (Claude Code)

**Source:** https://github.com/ieasybooks/waraqa. Package `waraqa` 0.1.2 from PyPI; models from https://huggingface.co/ieasybooks-org/waraqa. Licence Apache-2.0. Rights: cleared by the user (2026-12-16). The user approved the download on 2026-12-20.

**Install for the test:** its own venv at `.baglib-data/waraqa/venv`, created from the PDF engine Python 3.12, so the engine venv is untouched.

**Measured size on disk** (verified on this machine):

| Part | Size | Role |
|---|---|---|
| `book/layout.onnx` | 171.8 MB | Docling Heron turath layout: headings, body, footnotes, margins, columns |
| `models/v1.onnx` | 24.3 MB | the line reader (the "24 MB" in the README tagline) |
| `book/english.onnx` | 7.9 MB | Latin fallback reader |
| `book/tables.onnx` | 7.8 MB | SLANet+ tables |
| `book/couplets.onnx` | 7.7 MB | poetry couplet pairing |
| `book/lines.onnx` | 4.8 MB | PP-OCRv5 line detector |
| **Models total** | **224 MB** | |
| Python packages | 352 MB | onnxruntime, opencv-headless, numpy, pikepdf, pypdfium2, lxml and others. Several are already in the PDF engine venv, so a shared install would be smaller. |

The "24 MB" headline counts only the line reader. Whole-page OCR needs the line finder and the layout model too.

**Benchmark:** `scripts/ocr-benchmark/benchmark.py`, real set. 9 hand-checked pages from 3 scanned books in `tests/real-files/pdf/ar/scanned-image-only/`: tafsir, tahafut and the muhaddith manual (poetry). Engines `waraqa` and `waraqa-int8` were added. CPU only. Averages over 9 pages (PaddleOCR-VL over the 2 pages it has runs for):

| Engine | Letter CER | Word error | Words read | CER with marks | Seconds/page |
|---|---|---|---|---|---|
| **Waraqa v1** | **2.8%** | **5.4%** | **94.9%** | **4.3%** | 5.6 |
| Waraqa v1-int8 | 2.8% | 5.4% | 94.9% | 4.2% | 6.4 |
| Tesseract psm6 | 9.2% | 24.7% | 77.0% | 23.6% | 1.1 |
| ocrmypdf-worker (today's default) | 11.5% | 25.9% | 75.6% | 29.2% | 4.3 |
| PaddleOCR-VL (2 pages) | 11.5% | 32.7% | 67.7% | 25.1% | 280 |

- Waraqa beats every current engine on every page.
- The biggest gain is on the hard poetry manual: muhaddith_p30 is 5.0% CER, against 45.5% for the worker and 20.7% for PaddleOCR-VL.
- Reading order error is 0% except for 0.7% on one page.
- Peak memory for one page is about 1.0 GB, against about 4 GB for PaddleOCR-VL.
- INT8 gives the same accuracy with a 10 MB smaller reader, and was not faster here.

**Not tested yet:**
- the searchable-PDF output and its size (the page-image mode writes text formats only; a whole-PDF run is next);
- `--workers` speed;
- English pages.

**Decision pending with the user:** make it the Arabic default, add it as an option, or drop it.

## KEY-688 every OCR set-up, Arabic and English, 2026-12-21 (Claude Code)

**Request (user):**
- Test every scenario: full Waraqa, the small reader with both model sizes (24 MB v1 and 14 MB int8), the reader with Tesseract finding the lines, the reader inside OCRmyPDF instead of Tesseract, and English.
- Measure time, accuracy, consistency, size and processor use.
- Leave PaddleOCR-VL out as too slow.

**How it was run:**
- Scripts in `scripts/ocr-scenarios/`:
  - `build_english.py` builds the English pages;
  - `waraqa_page.py` runs the small reader three ways;
  - `waraqa_ocrmypdf.py` is the OCRmyPDF engine plugin;
  - `run.py` runs, measures and scores everything.
- Each page runs as its own process (a cold start). The whole process tree is sampled every 100 ms for CPU time, average and peak cores in use, and peak memory.
- There are two rounds, for consistency. Round 2 skipped scenarios 2 and 3, already ruled out by round 1.
- Accuracy uses the same measures as `scripts/ocr-benchmark`.
- **Test pages:**
  - Arabic: the 9 hand-checked real scans.
  - English: 9 pages of the user's two English PDFs (4 magazine pages with columns, 5 book pages), rendered at 300 dpi and degraded the benchmark's scan-like way. The PDF's own text is the truth.
- The machine has 16 logical cores. Results: `.baglib-data/ocr-scenarios/report.md` (local).

**Arabic (9 real scans):**

| Set-up | Wrong letters | Words read | Wrong w/ marks | Sec/page | Cores avg / peak | Peak memory | Same text both runs |
|---|---|---|---|---|---|---|---|
| Full Waraqa v1 | 2.8% | 94.9% | 4.3% | 4.3 | 4.8 / 8.2 | 1.07 GB | 9/9 |
| Full Waraqa int8 | 2.8% | 94.9% | 4.2% | 4.2 | 4.7 / 8.4 | 1.02 GB | 9/9 |
| Reader + own 5 MB line finder (v1/int8) | 1.6% | 95.5% | 2.8% | 43 | 13 / 16 | 1.05 GB | one round only |
| Reader + Tesseract lines (v1/int8) | 17.3% | 73.8% | 29.8% | 4.0 | 3.5 / 8.4 | 0.64 GB | 9/9 |
| OCRmyPDF + reader (v1/int8), searchable PDF | 20.3% | 71.1% (58.7% from the PDF text) | 34.8% | 7.8 | 1.0 / 3.1 | 0.71 GB | 9/9 |
| Reader alone (no line finder), 2 pages | fails (reads the page as one line) | 50% | - | 100 | 13 / 16 | 0.6 GB | - |
| BagLib OCR today | 11.5% | 75.6% | 29.2% | 4.4 | 0.9 / 1.2 | 0.18 GB | 9/9 |
| OCRmyPDF + Tesseract, searchable PDF | 13.1% | 74.7% (68.0% from the PDF text) | 31.4% | 4.4 | 0.9 / 1.1 | 0.18 GB | 9/9 |
| Tesseract psm6 alone | 9.2% | 77.0% | 23.6% | 1.2 | 0.9 / 1.1 | 0.09 GB | 9/9 |

**English (9 scan-like pages):**

| Set-up | Wrong letters | Words read | Order error | Sec/page | Cores avg / peak | Peak memory |
|---|---|---|---|---|---|---|
| BagLib OCR today | 13.0% | 97.2% | 8.0% | 4.7 | 0.9 / 1.1 | 0.20 GB |
| OCRmyPDF + Tesseract | 12.9% | 97.2% (96.9% from the PDF text) | 8.0% | 3.2 | 0.8 / 1.0 | 0.14 GB |
| Tesseract psm3 | 13.0% | 96.0% | 7.9% | 1.5 | 0.9 / 1.1 | 0.07 GB |
| Reader + Tesseract lines (Arabic reader + 8 MB English reader) | 15.2% | 88.3% | 8.0% | 8.7 | 5.8 / 9.7 | 1.15 GB |
| OCRmyPDF + reader | 15.2% | 88.9% | 8.1% | 15 | 1.0 / 4.5 | 1.2 GB |
| Full Waraqa | 31.3% | 84.8% | 15.0% | 9.2 | 5.9 / 9.2 | 1.19 GB |
| Reader + own line finder | 44.3% (3 of 9 pages over 5 min) | 53.0% | - | 55+ | 13 / 16 | 1.19 GB |

The English letter-error rates of the Tesseract set-ups are mostly magazine column order: their word reads are 96–97%.

**Findings (verified on these runs):**
- **Arabic:** full Waraqa is the clear winner. It makes about a quarter of the letter errors of BagLib today, with near-perfect diacritics, at the same time per page. Its text was identical in both rounds on every page.
- **int8 against v1:** the same accuracy within 0.3 points, about 50 MB less memory, no real speed difference, and 10 MB smaller on disk. int8 is the better choice.
- **The small reader without the big layout model does not pay off:**
  - On its own it fails.
  - With its own line finder it is the most accurate on Arabic (1.6%), but 10× slower and it saturates the whole processor. That is because without the layout model it reads every line at full size on all cores.
  - With Tesseract's lines it is worse than Tesseract alone on dense vowelled pages, because Tesseract merges two lines into one box (checked on muhaddith_p60: 18 lines read against 20 in the truth, with merged lines read as noise).
  - Inside OCRmyPDF it has the same line problem, plus some words lost when the PDF text is extracted (word boxes are estimated).
- **English:** Waraqa does not beat Tesseract. Its English reader is meant for English words inside Arabic books. BagLib today stays the best for English.
- **Processor:** Tesseract set-ups use about 1 core. Full Waraqa averages about 5 cores (peak 8 of 16) and about 1 GB, so its total CPU work per page is about 5× BagLib today's, at the same wall time per page. Its thread count can be capped, which was not measured here.
- **Searchable PDF size:** the same with either engine (the text layer is tiny next to the page image).

**Disk (verified):**
- Full Waraqa models: 224 MB (172 MB of it the layout model).
- BagLib's engine venv already has onnxruntime, numpy, Pillow and pikepdf. A built-in Waraqa would add about 126 MB of OpenCV (headless) plus pyclipper and the models.
- Tesseract with the ara and eng data is already shipped.

**Recommendation:**
- Arabic: full Waraqa with the int8 reader.
- English and mixed fallback: keep BagLib's current OCR.
- Drop the small-reader combinations.
- Next, if the user agrees: measure Waraqa with a capped thread count inside BagLib, then integrate.

## KEY-688 sizes and safe size cuts, 2026-12-21 (Claude Code)

**Waraqa's 14 MB reader (int8), from upstream** (README "Model files" table and the HF model card ieasybooks-org/waraqa, both read 2026-12-21):
- Both readers score the same: KITAB Printed-5 CER 2.22% and Al-Ghayah-50 1.07%.
- Speed: v1 1.21 s/page median, int8 1.03 s/page.
- The HF card puts int8's accuracy loss at "≤0.01% CER delta".
- int8 is per-tensor QInt8; the card does not say whether static or dynamic.
- Our 9 real Arabic pages agree: v1 2.8% / int8 2.8% CER.
- Upstream offers no smaller layout model and no flag to skip layout, tables or couplets.

**Sizes, measured:**
- **Current OCR pack** (`ocr` feature, declared 240 MB): `tesseract/` 238 MB and `ocr-best/` 27 MB.
  - Tesseract.exe needs only 27 of the folder's files (PE import walk), 116 MB. The rest is training tools, ICU, Java viewer jars, docs and an unused `tessdata/`.
  - `libtesseract-5.dll` is 96.8 MB, of which 92.7 MB is DWARF `.debug_*` sections. They are the last sections in the file and are never loaded.
  - Trimmed to the 27 files with the debug sections removed (section headers dropped, symbol table pointer cleared, SizeOfImage recomputed), the folder is 22 MB. BagLib's OCR worker then gave **byte-identical text on all 18 benchmark pages** (9 ar, 9 en) at the same speed (4.4 s/page). It ran with the original folder hidden from PATH.
  - **The pack can go from about 265 MB to about 49 MB with no change in output.**
- **Waraqa built in:**
  - The shipped PDF Python already has numpy, Pillow, onnxruntime (1.31; Waraqa was tested with 1.32) and fontTools.
  - It would add: models with the int8 reader 214.6 MB (layout 171.8, reader 14.4, english 7.9, tables 7.8, couplets 7.7, lines 4.8), opencv-python-headless about 126 MB, plus pyclipper and waraqa itself (about 3 MB). **Total about 345 MB.**
  - Waraqa uses only basic OpenCV calls (resize, threshold, contours, morphology, connected components). A smaller OpenCV is not a safe drop-in, so it is left as is.
- **Possible further cut, not yet tested:**
  - The layout model's input and output are float32, and its 172 MB matches about 43 M float32 weights.
  - Storing the weights as float16 (computed in float32, as Waraqa's own `fp16w` reader mode does) would make it about 86 MB.
  - This needs the `onnx` package (about 17 MB download) and a rerun of the benchmark to prove the output unchanged.

### Applied and tested, 2026-12-21 (Claude Code, the user said "do both")

- **Tesseract trim (KEY-771):**
  - `scripts/trim-tesseract.py` now runs in `setup-pdf-engine.ps1` and was applied to the local engine. The originals are kept in `.baglib-data/pdf-engine/tesseract-before-trim`.
  - The shipped Tesseract (exe + DLLs, per `electron-builder.yml`) drops from 160 MB to 20.7 MB. The OCR pack drops from about 193 MB to about 55 MB, with the label changed from 240 to 55 MB.
  - BagLib's worker on the trimmed engine gives byte-identical text on all 18 pages, and auto language detection works.
  - **Signatures:** UB Mannheim signs only tesseract.exe and libtesseract-5.dll. Neither signature verifies on this Windows 11 (Get-AuthenticodeSignature: UnknownError), and cutting the debug data drops it. The other 25 needed files were never signed.
- **Compact Waraqa layout model:**
  - Installed `onnx` 1.24.0 (+ ml_dtypes) in the Waraqa venv.
  - `scripts/ocr-scenarios/fp16_weights.py` stores the 222 large float32 weights as float16, each with a Cast back to float32. `layout.onnx` goes from 171.8 MB to 86.3 MB.
  - Full Waraqa (int8) with `--layout-model` set to the compact file gave **byte-identical text to the original on all 18 pages in both rounds**, with the same scores and memory.
  - Time was 4.5 s/page against 4.2 s for Arabic: within run-to-run spread, or the cast at model load (each test page loads the models afresh).
  - Built-in Waraqa would then add about 260 MB instead of about 345 MB.

## KEY-688 Waraqa built into BagLib, 2026-12-21 (Claude Code, the user said "Yes, build it")

Rights: Waraqa 0.1.2 and its models are Apache-2.0; the user chose it (cleared by the user, 2026-12-21). Its LICENSE and NOTICE ship next to the models.

**What changed**
- Waraqa is the default OCR engine (`DEFAULT_OCR_ENGINE = 'waraqa'`), listed first in the reader's OCR panel, the quick pill and the inspector, with a one-line hint in Arabic and English. A user who had saved OCRmyPDF keeps it; a retired or unreadable saved value now falls back to Waraqa.
- `assets/ocr/waraqa_worker.py` reads one page image. It uses the 14 MB int8 reader (`v1-int8`) and the fp16-stored layout model (86 MB, made by `scripts/waraqa-fp16-weights.py`; byte-identical text to the 172 MB file on all 18 benchmark pages). With `--language auto` it asks Tesseract's language check first: English pages go to the existing Tesseract worker (`engine: "ocrmypdf"` in the result), everything else to Waraqa. Line boxes come from Waraqa; word boxes are split from each line in proportion to word length (right to left for Arabic) and turned back for 90/270-degree pages. Tables come out as `{headers, rows}`. Threads: `min(4, cores/2)` (4 was fastest on this machine; more threads were slower).
- If Waraqa's packages or models are missing, `OcrService` runs the page with OCRmyPDF and returns `requestedEngine: 'waraqa'` plus the reason, so the panel shows "Waraqa is missing …; OCRmyPDF reads pages until then."
- Packaging: `setup-pdf-engine.ps1` installs `requirements-waraqa.txt` (waraqa 0.1.2, opencv-python-headless 5.1.0.95, pyclipper 1.4.0; hashes pinned, `--no-deps`) into the dev venv and the embedded Python, downloads the five models from Hugging Face at pinned commit e4832897 with pinned SHA-256, and builds the compact layout model (onnx + ml_dtypes from `requirements-model-tools.txt`, build venv only) if the pinned compact file is not already there. `electron-builder.yml` ships `pdf-engine/waraqa`; the installer's "skip OCR" option removes it too.
- Sizes shown to the user: OCR option about 180 MB (was 55 MB); PDF tools about 1.2 GB (was 1.1 GB).

**Verified**
- Benchmark scenario "W BagLib with Waraqa (auto language)", 18 real pages: Arabic 1.6% wrong letters, 4.4% wrong words, 95.9% of words read, 4.6 s a page, 2.4 cores on average (peak 4.1), about 990 MB memory. BagLib before this change: 11.5% wrong letters. English: identical to before (Tesseract), 5.6 s a page with the language check.
- Live in the real app (`scripts/waraqa-live`, off-screen, UI in Arabic and in English): the real image-only Arabic scan opened from the Library, the OCR panel showed Waraqa selected with its hint, the run button read page 1, pages 5 and 10 were read by Waraqa in about 5 s each (237 and 167 words, all boxes inside the page); an English magazine page (real New Scientist page rendered to an image-only PDF) was handed to Tesseract, 770 words in about 15 s, with the notice "Read by OCRmyPDF". No console errors. Word boxes drawn over page 10 sit on the words.
- `npm run build:renderer`, `npm run build:main`, `tsc --noEmit`, `node scripts/test-runner.js` (3735 pass), Python worker tests (22 OK).

**Not done / open**
- The hosted OCR download pack and the installer are not rebuilt; release packaging waits for the user's yes (KEY-371).
- Upstream Waraqa needs about 1 GB of memory while it reads; machines with little memory were not tested.
- Waraqa reads no language other than Arabic; mixed pages that Tesseract's check calls English go to Tesseract.
