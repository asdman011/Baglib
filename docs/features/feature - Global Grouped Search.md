# Feature: one search box for everything, results grouped by source

Date: 2026-12-08. Agent: Claude Code. Status: research and design only; nothing implemented yet. Jira: KEY-581.

This is design input. It does not authorize new database entities, fields, dependencies or downloads; anything below that would need one is marked **needs approval**.

## 1. What the user asked for

- One main search (the top-bar search) that searches the library, every dataset BagLib has or will have (Quran, Sunnah, poetry, dictionaries, notes and highlights, feed, manuscripts, lectures…) and the settings.
- Results grouped by source, under the searched word: "from the Quran", "from the Sunnah", "from your library"…
- A group with no results is not shown at all: no header, no "no results". Searching English poetry shows no Quran or Sunnah group.
- Tell the user that a book can only be searched inside if it has text: scanned PDFs need OCR first.
- Learn from how Adobe Acrobat searches a folder of hundreds of PDFs.

## 2. What BagLib already has (verified in code, 2026-12-08)

| Area | What exists | Where |
|---|---|---|
| Arabic-aware full text inside books | Yes. SQLite FTS5 table with the original text plus a folded search copy (diacritics, tatweel, alef forms, ى/ی→ي, ک→ك, ة→ه folded). Queries are folded the same way; Arabic words also match with the article and attached particles (و، ف، ب، ك، ل، ال…). A position map links folded text back to the original for highlighting. | `src/shared/utils/fts-query.ts`, `src/main/database/repositories/content-fts.repository.ts`, migration `011_book_content_fts.ts` |
| When books get indexed | A PDF is indexed when opened or already indexed; the rest of the library only when the user asks ("index all"), because the text makes the library file larger. OCR'd pages are included. | `src/main/services/search/book-indexer.ts`, `src/renderer/components/search/SearchIndexBar.tsx` (KEY-504) |
| Top-bar "Search Hub" | Searches books: titles, authors, tags, descriptions (local), online catalogs (Open Library, Google Books, Internet Archive, Gutenberg), and a full-text scope over indexed book pages. It does **not** search Quran, Sunnah, poetry, dictionaries, notes, feed or settings. | `src/renderer/components/search/SearchHubModal.tsx`, `src/main/services/search/` |
| Per-dataset searches | Separate searches already exist: Quran ayahs and topics, Sunnah (search, narrators, research), manuscripts, people, Wikipedia, poetry and dictionary queries in their services, settings directory search, command palette. | `quran:search-ayahs`, `sunnah:search`, `manuscripts:search`, `people:search`, `src/main/services/poetry/queries.ts`, `src/main/services/dictionary/`, `settings-directory-model.ts`, `CommandPalette.tsx` |
| Second normalizer | `text-normalizer.ts` (used by catalog search) also folds ة→ه, ؤ→و, ئ→ي. | `src/shared/utils/text-normalizer.ts` |

**Gap:** the pieces exist, but there is no single box that asks all of them and groups the answers.

**Caution (AGENTS.md §4):** both normalizers fold ة→ه unconditionally. The rules say to treat this cautiously. A grouped search makes false positives more visible, so the plan should check it (for example rank exact-ة matches first) rather than change it silently.

## 3. Adobe Acrobat search: reverse-engineering findings

Target: the user's install at `D:\Program Files\Adobe Acrobat Pro\Acrobat\`, read-only. Acrobat was not launched. Tools: REA `inspect_pe_imports` (Search.api `ev_f71fec84…`, Catalog.api `ev_4b9064e5…`), REA/Ghidra `search_strings` on Search.api (`ev_2c4ab14b…`, 133 rows), Python string scan of Catalog.api.

### Verified (seen in the shipped files)

1. **Two search modes.** Search.api has the classes `CIndexedFind`, `CCatalogIndexFind` (search a prebuilt index) and `CUnIndexedFind`, `CUnIndexedFindLocal`, `CUnIndexedFindRemote` (open and scan files one by one). So Acrobat can search a folder without an index, slowly, or through an index, fast.
2. **The engine is a licensed library, Onix.** Strings `Onix Create Index Mgr Failure` and its API (`ixCreateIndexManager`, `ixOpenIndex`, `ixIndexWord`, `ixIndexNumber`, `ixStartIndexingSession`, `ixAbortIndexingSession`, `ixCreateStemmer`, `ixStem8BitWord`). The stemmer works on 8-bit words (`ixStem8BitWord`, `StemmingLocale`), which points to Latin-script stemming only.
3. **Index files.** Catalog writes a `.pdx` file (`%PDX-3.2`, `PDX 2.0`) plus `index.idx` / `index1.idx` data files in a folder; "All index files must be on the same device".
4. **Text is extracted in a separate helper program.** Search.api names `AcroTextExtractor.exe` (present, 63 KB) and imports `CreateRestrictedToken` + `CreateProcessAsUserW`: the PDF text is read in a separate, locked-down process, so a broken or hostile PDF cannot crash or compromise the main app.
5. **Background, low-priority work.** `EnableBGIndexing`, `CBGIndexBuilder.cpp`, `CreateThread` + `SetThreadPriority`, a mutex `Local\AcroCatalogMutexProtectThread`.
6. **Index upkeep.** Build, Purge, Rebuild (`/purge`, `/rebuild`, `ForceRebuild`), "document needs rebuild", "must purge and rebuild", "must rebuild stemming", stale-index detection (`IDS_HAS_STALE_EBEDDED_INDEX`, `IsFreshIndex`).
7. **Index per document too.** An index can be embedded inside one PDF (`ADBE:EmbedIndex`), with valid / stale / missing states.
8. **What gets indexed.** Page level (`PageLevel`, `PagePDEContent`), include and exclude folders, stop words (`ADBE_XXXSKIPWORD_`), an "exclude numbers" option, tags, custom fields and XMP metadata.
9. **Reporting.** A completion report (`FindIndexCompletionReport`, "Indexing Started/Completed"), counters `IDS_TOTAL_PAGES_INDEXED` and `IDS_TOTAL_FILES_SKIPPED`, per-page errors (`IDS_ERROR_PROCESSINGPAGE`), an optional log.
10. **Trust.** `TrustedIndexLocations` / `DistrustedIndexLocations`.

### Hypotheses (not verified)

- No sign of Arabic-specific handling (diacritics, letter variants) in Search.api or Catalog.api. Arabic probably only matches when the PDF's text is exactly the same as the typed word. Needs a live test with an Arabic PDF to confirm.
- A scanned PDF with no text is probably just counted as "skipped" or yields no pages; no string names OCR or "no text layer" in these two plug-ins. Acrobat's OCR lives in a separate tool ("Scan & OCR").

### Unanswered

- How the unindexed folder search shows progress and per-file results (needs a live, observed session with the user's permission).
- How results are ranked.

## 4. Research from Gemini (Neon High, 2026-12-08), treated as unverified ideas

Both chats had Search Google switched on, but Gemini said live web retrieval failed, so the claims below are **NO SOURCE FOUND** unless checked. Two GitHub links seen earlier with search working (MarsoosHQ/sqlite3-arabic-phonetic-fuzzy-trigram, MIT; waleedmandour/CorpusMind, AGPL-3.0) were checked via the GitHub API.

Ideas that agree with each other and with BagLib's code:

- Grouped launchers (VS Code Quick Open, Raycast, Logos) ask each source separately, show each group as soon as it answers, cancel old queries on each keystroke, and **omit empty groups entirely**.
- Settings and commands sit in the same box as their own group.
- Separate indexes per source fit better than one big index, because each source wants its own matching (exact for Quran, prefix for dictionary headwords, passages for books).
- Text-layer check per page: count real Arabic or Latin letters versus broken characters (replacement or private-use characters, a sign of a bad font map, common in old Arabic PDFs), and whether the page is mostly an image. A page can be "has text", "needs OCR", "broken text" or blank; a book can be "searchable", "partly searchable", "needs OCR" or "broken text". Invisible OCR text (already OCR'd scans) counts as text.
- Tell the user above the results: "N books in your library have no text yet and were not searched", with a button that shows them.

## 5. Proposed design for BagLib

1. **One box, many sources.** The top-bar search sends the query to a list of search sources: Library (titles and authors), Inside books (full text), Quran, Sunnah, Poetry, Dictionaries, Notes and highlights, Feed, Manuscripts, Lectures, Settings, Commands. Each source reuses the search that already exists for it. New datasets join by adding one source.
2. **Stream and hide.** Each group appears when its source answers; slow ones never hold up fast ones. A group with zero results is never rendered. While some are still working, a small "still searching" line shows, without naming the sources.
3. **Top hits first.** Each group shows its best 3 to 5 results and "show all" opens that source's own full search. Group order: settings or commands first when the query looks like one, otherwise by best match.
4. **One normalizer.** All sources fold the query the same way (`fts-query.ts` folding), so Arabic results agree across groups. Review the ة→ه fold (rank exact matches higher).
5. **Unsearchable books.** Reuse the existing indexer. Add a per-book text check (the page classification above) and show a notice in the results: how many books were not searched because they have no text, with "show them" and "run OCR". Storing that state per book is a **needs approval** item if it needs a new field; it may fit in the existing settings/key-value storage the indexer already uses for OCR pages.
6. **Acrobat lessons to keep.** Index in the background at low priority; count files indexed and skipped; let the user rebuild; mark stale entries when a file changes. BagLib **already** reads PDF text in a separate process like AcroTextExtractor (`src/main/services/pdf-text.ts` forks `pdf-text-worker.js` as an Electron utility process, background jobs queue, user-opened books jump the queue) and already returns `isScannedImagePdf`, `avgCharsPerPage`, `totalChars`.
7. **A search window of its own (user, 2026-12-08).** Besides the top bar, the grouped search opens as a separate, always-available window (keep-on-top option), following the planner mini window pattern (`study-planner:toggle-mini`, `?widget=planner`). Each result has actions tailored to BagLib: open at the source (ayah, hadith, book page, note, setting), copy text, copy with citation, and more where a source supports it.

## 6. Decisions (user, 2026-12-08)

- Plan approved, including the items marked **needs approval**: a new field or table for per-book text status, and the text-reading helper process (which already exists; extend it rather than add another).
- Approved and wanted: the separate search window with result actions, tailored to BagLib.
- Work split: KEY-581 = grouped search + search window (implemented); KEY-582 = per-book text status (migration `042_book_text_status.ts`, `book_text_status` table keyed by `work_id`, pure classifier `src/shared/book-text-status.ts`, `BookIndexer`/`pdf-text.ts`/OCR hooks) + "N books were not searched because they have no searchable text" footer notice with **Show them**, **Run OCR** (never offered for `searchable` books), and **Index now**.

## 7. Follow-up fixes (KEY-595, user, 2026-12-10)

- **Freeze while typing (verified cause):** "Inside books" ran on the main process and `ORDER BY rank` sorted every matching page with its full text (measured 1.5 s for «الله» on a 150-book, 50k-page synthetic library; the user saw 9.5 s). Now: rank first in a CTE (`rowid, rank … LIMIT/OFFSET`), then join the page rows (~60–90 ms on the same data); the query runs in a `worker_threads` worker with its own read-only connection (`library-search-worker.ts`, `LibrarySearchProcess`), and a newer keystroke closes the older search. The lectures filter is skipped when there are no lectures (734 ms → 0). The freeze log now names the requests running during a stall and any handler that held the main process.
- **Search-window button** only next to the search box inside the popup; removed from the top bar.
- **Show all** opens that one source inside the same window (back, count, "Show more"; 50 per page through `limit`/`offset` on every provider). "Open in its own page" keeps the old hand-off. Inside books shows a real total (capped count query).
- **Highlighting** also marks the query inside longer words and close forms (English -s/-es/-ed/-ing; Arabic without «ال»), and marks have no padding, border or weight change so Arabic letters stay joined.

## 8. Open points

- Whether to keep "index the whole library only when asked" or index everything in the background (file size versus convenience). User's call.
- Live check of Acrobat with an Arabic PDF, if the user wants the hypotheses confirmed.
