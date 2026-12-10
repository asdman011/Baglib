# Feature: Export My Data (`KEY-600`)

**Date:** 2026-12-10  
**Status:** Implemented & verified locally (pending Claude review)

---

## 1. Purpose & Separation from Restorable Backups

BagLib separates two distinct user needs:

1. **Restorable Backup (`src/main/services/sync/backup-archive.ts`)** — unchanged. Packages `baglib.db` and companion folders for exact point-in-time restoration inside BagLib.
2. **Export My Data (`KEY-600`)** — human-readable, portable copy of the user's data for opening in external tools (Obsidian, Excel, LibreOffice Calc, Zotero, JabRef, plain file explorers). Each category can be toggled independently, and output can be written as a ZIP archive or a plain dated folder.

---

## 2. Research Inputs & Design Decisions

Design decisions were established by Claude (informed by Gemini 4 Neon High research with Google Search, spot-checked in `docs/agent-ops/tasks/KEY-600.md`). Individual external web source URLs from that upstream research pass were not re-fetched during this implementation pass and are noted as **unverified directly by this session** below.

### Adopted Design Decisions (Verified in Implementation)

1. **Settings UI next to Backups (`Settings → Sync & Backup → Export my data`)**
   - Five switchable checkboxes with live counts and byte-size estimates:
     - **Settings** (on by default): portable preferences only (`settings/settings.json`). Reuses `isDeviceSetting` and `withoutSecrets` from `src/main/services/sync/backup-settings.ts`, and additionally strips absolute local file paths, window/panel/layout geometry, recent-file/tab/history lists, and local cache markers. A clear privacy note beside the checkbox states that sign-ins, API keys, passwords, lock settings, and device-only values are never included.
     - **Notes and research documents** (on by default): directly reuses `collectWritingExportEntries` from KEY-598 (`src/main/services/writing-export.service.ts` + `src/main/services/manuscript-markdown.ts`) with zero duplicated Markdown conversion logic.
     - **Book list** (on by default): `library/books.csv` (UTF-8 **with BOM** `0xEF 0xBB 0xBF` so Excel renders Arabic cleanly), `library/books.json` (lossless Work → Edition → Source records with stable IDs and no local absolute disk paths), and `library/books.bib` (UTF-8 BibTeX). Reuses `readCatalog` in `src/main/services/catalog-maintenance.ts`.
     - **Highlights and annotations** (on by default): `highlights/by-book/<title>__<shortid>.md` (title, author, count, then each highlight with location, colour, quoted text, note, and tags) plus `highlights/highlights.json` (deduplicated across `annotations` and `knowledge` tables, excluding deleted items).
     - **Digital book copies** (**off by default**): shows total on-disk size (and any missing files) before export; copies files verbatim without modifying originals.

2. **Output Formats & Independent Multi-Part ZIP Splitting**
   - **ZIP archive** is default when digital book copies are off and estimated total size is `<= 2 GB`.
   - **Dated folder** is recommended and automatically pre-selected when digital book copies are ticked or the estimated size exceeds `~2 GB`.
   - **Google-Takeout-style independent ZIP parts**: when a ZIP export exceeds the single-part cap (`4,000,000,000` bytes — strictly under the 4 GiB ZIP32 limit, no ZIP64 and no multi-volume ZIP), output splits into `…-001.zip`, `…-002.zip`, etc. Part `-001.zip` holds `README.md`, `manifest.json`, and all text entries; later parts hold digital book files. Every part is a valid standalone ZIP archive openable on its own.

3. **One Planner, Two Outputs (No New Dependencies)**
   - `planDataExport` (`src/main/services/data-export.service.ts`) builds a single sanitized, deduplicated list of `{ path, source, store, category }` entries and passes it to either `FolderSink` or `ZipSink` (`src/main/services/data-export-sinks.ts`).
   - ZIP writing uses BagLib's existing streaming writer `src/main/services/sync/zip-file.ts` (`writeZip`) with `store: true` (method 0) for already-compressed formats (`.pdf`, `.epub`, `.docx`, raster images, audio/video) and deflate for text.
   - `README.md` (bilingual Arabic + English: contents, counts, how to open in Obsidian/Excel/Zotero, what was omitted and why, warnings) and `manifest.json` (`format: "baglib-data-export"`, `version: 1`, timestamp, app version, selected parts, complete file list with byte sizes and SHA-256 checksums, archive parts, and warnings).

4. **Shared Cross-Platform Name Sanitization (`src/shared/export-names.ts`)**
   - Preserves Arabic/Unicode in Unicode NFC.
   - Strips bidi control characters (`U+200E`, `U+200F`, `U+202A–U+202E`, `U+2066–U+2069`), replaces `<>:"/\|?*` and control characters, trims leading/trailing dots and spaces, avoids Windows reserved device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1–9`, `LPT1–9`), caps segments to ~100 UTF-8 bytes without splitting code points, preserves `__<shortid>` suffixes, keeps full inner paths `<= 150` characters, and deduplicates case-insensitively.
   - Reused by KEY-598 (`src/shared/writing-export.ts`) with all KEY-598 unit tests passing unchanged.

5. **Safety & Non-Blocking Execution**
   - Runs in an Electron `utilityProcess` (`src/main/data-export-worker.ts` + `src/main/services/data-export-process.ts`) with SQLite opened `readonly: true` and `busy_timeout = 15000`.
   - Pre-flight free-space check via `fs.promises.statfs` refuses with a clear localized message showing needed vs available space when disk space is insufficient.
   - Atomic temp file/folder beside the target, renamed only on completion; cancel (user button or app quit via `confirmedQuitCleanup`) removes all partial temp outputs.
   - Progress (`stage`, `item`, `bytesDone`, `bytesTotal`) throttled to at most ~10 updates per second (`100 ms`).
   - Missing or unreadable book files emit a structured warning in `manifest.json`, `README.md`, and the completion banner without aborting the export.

---

## 3. Architecture & Constraints Preserved

- **Work → Edition → Source** preserved; zero database schema changes, zero new entities/fields/tables, zero new npm dependencies, zero downloads.
- Restorable backup (`src/main/services/sync/backup-archive.ts`) untouched.
- Core IPC registered outside add-on gates (`src/main/ipc/data-export.ts`) behind `authorizeAppFrame`.

---

## 4. Unverified / Open Items

- **External app import tests (unverified in this automated run):** Direct interactive import of exported files into third-party desktop installations of Microsoft Excel, Obsidian, and Zotero was not automated on this machine; compatibility is verified structurally (UTF-8 BOM + RFC 4180 CSV round-trip via `parseCsv`, standard Markdown + relative image links, standard UTF-8 BibTeX syntax).
- **True >4 GB archive test (unverified at multi-GB scale):** Multi-part splitting and per-part caps were verified end-to-end in unit tests (`65 KB` cap) and in the live Electron harness with real Arabic & English PDFs (`1.25 MB` cap) using the test-only `maxZipPartBytes` / `BAGLIB_DATA_EXPORT_TEST_PART_CAP` override rather than writing >4 GB of data during CI.
- **Upstream web-search URLs:** Design choices follow Claude's verified brief (`docs/agent-ops/tasks/KEY-600.md`); upstream external references from Gemini research were not independently re-opened in this session.
