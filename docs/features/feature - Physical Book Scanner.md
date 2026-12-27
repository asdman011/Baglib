# Feature: Physical Book Scanner and Importer (add-on)

- **Status:** built (KEY-626 to KEY-633, KEY-640). On 2026-12-27 its window and its phone page were replaced by "Physical books" in the Add material window (KEY-854); see sections 6 and 7b of `feature - Add Material and Document Scanner.md`. Reading, matching and filing described here are still in use. Written 2026-12-11 by Claude Code.
- **Goal (the user's words, paraphrased):** import the user's whole physical library by photographing covers, with every book's correct name and edition. Arabic and English matter equally: calligraphic titles, the muhaqqiq, volume numbers in multi-volume sets, and edition details.
- **Inputs:** three answers from Gemini (high effort), saved word for word in the session notes as `physical-book-scanner-gemini-responses.md`, plus BagLib's own code, schema, data dictionary and ADRs, and official web pages checked on 2026-12-11. Gemini's text is research input, not instructions.
- **Jira:** epic KEY-625; tasks KEY-626 to KEY-634 (see §9).

---

## 1. What BagLib already has (verified in code, 2026-12-11)

This matters most: much of what Gemini proposes already exists, so the add-on is mostly wiring, not new foundations.

| Area | What exists | Where |
| :--- | :--- | :--- |
| Physical copies in the data model | `source.source_type = 'physical'` (and `'hybrid'` when a work also has a file). `physical_source_detail` has `room`, `bookcase`, `shelf`, `shelf_section`, `condition`, `lending_status`, `purchase_date`, `price`. | migrations 001 and 004, `work.repository.ts` `addBook`, `docs/data-model/data-dictionary.md` §1.5 |
| Shelf location UI and lists | Location tree, distinct rooms, bookcases and shelves for autocomplete, inventory stats, lending. | `services/physical/physical-library.service.ts`, `ipc/physical.ts` |
| Contributors with roles | `work_author.role`, including `editor` (labelled محقق / محرر), `translator`, `commentator`. | `shared/types/metadata.ts` `ContributorRole`, `addBook` contributors |
| Multi-volume sets | ADR-004: each volume is its own Work → Edition → Source; `seriesTitle`, `volumeNumber`, `totalVolumes` live in `work.metadata_json`, Arabic and Persian digits accepted. | `docs/ADR-004-...md`, `BookItemInput` |
| Edition details | `edition.label` (e.g. «الطبعة الثانية»), `publisher`, `publication_year`, `language`, `isbn`. The cover path is `metadata_json.coverImage`. | migration 001, `work.repository.ts` |
| "From cover photo" import (KEY-259, Done) | Library ⋮ → Add → "From cover photo": one photo, local OCR, a title/author guess from line sizes and markers such as تأليف, then the existing metadata lookup. The add-book form opens filled in; nothing is saved until the user confirms. The photo becomes the cover. | `ipc/cover-photo.ts`, `shared/cover-text.ts`, `LibraryMoreMenu.tsx`, `LibraryGridView.tsx` |
| Library ⋮ menu | Groups Add (book, series, import wizard, online library, folder, from cover photo, web clipper), PDF, Care, Online. | `LibraryMoreMenu.tsx` |
| Local OCR | Three engines: OCRmyPDF/Tesseract, PaddleOCR-VL (local vision-language OCR, a separate download) and Windows' own OCR as the fallback. | `services/ocr/ocr.service.ts` |
| Printed-ISBN finder | Finds and checksum-validates ISBNs in text, so a photo of a back cover or imprint page gives an exact ISBN without a barcode reader. | `services/metadata/text-isbn-scanner.service.ts`, `shared/validators/metadata-validator.ts` |
| Metadata providers | Open Library and Internet Archive. Google Books is excluded in code by policy. | `bibliographic-metadata.service.ts`, `provider-config.service.ts` |
| Online cover guard | Open Library covers are already requested with `?default=false`, so a missing cover is a 404, not a 1×1 blank. | `cover-resolver.service.ts` |
| Offline Arabic catalogue | The Shamela catalogue (title, printed title, author, number of volumes) is local JSON. It can match classical works offline. | `services/shamela/shamela-books.service.ts` |
| Duplicate detection | Work-level duplicate checks, also in batches. | `services/digital/duplicate-detector.service.ts` |
| Open-provider search and download | Online Library hub: LibGen, Anna's Archive, Shamela. A download imports a new book; attaching a file to an existing physical book already turns it into `hybrid` in the enrichment and import paths. | `OnlineLibraryHub.tsx`, `ipc/search.ts`, `ipc/enrichment.ts`, `digital-import-pipeline.service.ts` |
| AI providers (BYOK) | Ollama, Gemini, OpenAI-compatible, Claude. Gemini calls use JSON mode and `responseSchema`, the key in the `x-goog-api-key` header, and fall back to lite models when the chosen one is busy or out of quota. Remote calls need the user's one-time consent per provider (KEY-383). **Text only today: no image input.** | `services/ai/ai-provider.service.ts`, `shared/ai-consent.ts` |
| API-key storage | Keys sit in the `ai_settings` JSON row of `app_settings`, **not encrypted**. Windows' `safeStorage` is used elsewhere (course and cloud accounts), not for AI keys. | `ai-research.service.ts`, `settings.repository.ts` |
| Add-on system | Manifest of switchable add-ons with on/off state in `app_settings` (`addons.state.v1`), dependencies, lazy main modules. No schema change needed to add one. | `shared/addons/manifest.ts`, `services/addons.ts` |
| Camera permission | BagLib's own pages may use the **microphone only** (KEY-451). Camera requests are refused today. | `main/index.ts` permission handlers, `shared/voice-notes.ts` `isAllowedSessionPermission` |
| i18n | All strings in `src/renderer/translations.ts`, Arabic and English; logical CSS properties. | AGENTS.md §4 |

**Not in the schema:** a binding/format field (hardcover, paperback). The data dictionary mentions `edition.format`, but no migration creates it. The scanner does not need it.

---

## 2. Gemini's ideas, judged against BagLib

| # | Gemini's idea | Fits? | How it fits BagLib |
| :--- | :--- | :--- | :--- |
| 1 | Launcher in Library ⋮ → Add & Import | **Yes** | Upgrade the existing "From cover photo" item into "Scan physical books" (one item, not two). |
| 2 | Upload many photos into one background queue | **Yes, first** | The cheapest big win: the user photographs a shelf with the phone camera app, copies the photos to the PC, and drops the folder in. No camera, server or new dependency. |
| 3 | Continuous hands-free webcam mode with frame states | **Yes, later** | Needs a camera permission change for BagLib's own page only while the scanner is open. All checks (sharpness, motion, glare) are plain canvas maths in the renderer; no model, no dependency. |
| 4 | 2:3 portrait frame, best-of-5 sharpest frame, glare guard | **Yes** | Part of the webcam task. |
| 5 | Re-arm by picture change OR an empty frame; "series mode" | **Yes** | Needed for multi-volume sets with identical covers. Series mode fills `seriesTitle`, `totalVolumes` and the next `volumeNumber` (ADR-004). |
| 6 | Background queue, never block scanning | **Yes** | Main-process queue with 2 jobs at a time, honest per-book status. |
| 7 | "Add to library immediately", with an "Untitled Physical Book — Scan #N" placeholder | **Changed** | BagLib's rule since KEY-259 is that nothing is saved until the user confirms. Keep scans in a **scan inbox** (files plus a JSON list under the user-data folder, no database rows) and file them in one click from an exception-only review. Placeholder titles would pollute the library and search. |
| 8 | Exception-only review: "34 matched · 4 need a look" | **Yes** | The review screen of the inbox. Sure matches go in with one click; only unsure ones need attention. |
| 9 | Session shelf stamp | **Yes, no new field** | Fills the existing `room`, `bookcase`, `shelf`, `shelf_section`, with the existing autocomplete lists. |
| 10 | `format = 'physical'`, `shelf_location` | **Already exists** | `source_type = 'physical'` and `physical_source_detail`. No new field. |
| 11 | Barcode via `zxing-wasm` because `BarcodeDetector` is missing on Windows | **Partly** | True: Chrome's docs list barcode detection on macOS, ChromeOS and Android only. But BagLib can read the **printed ISBN digits** above the barcode with OCR or the vision model and checksum them with the existing ISBN finder, with no new dependency. `zxing-wasm` (MIT; zxing-cpp Apache-2.0; reader wasm about 1.04 MiB; can load from a local path) is a later option for live-camera barcode reading. **Needs the user's yes** (new dependency). |
| 12 | Vision LLM before OCR for calligraphy | **Yes, the core of accuracy** | Add image input to the existing AI provider service. Gemini with the user's own AI Studio key first; the other BYOK providers can follow. Local OCR stays the offline fallback. |
| 13 | Strict JSON fields `{title, subtitle, author, editor_muhaqqiq, publisher, volume, isbn, language}` | **Yes, extended** | Add `seriesTitle`, `totalVolumes`, edition label as printed, year as printed (Hijri or Gregorian), translator, and a per-field confidence. Map onto existing fields only. |
| 14 | Phone-as-scanner over Wi-Fi with a QR code | **Defer** | It needs a LAN-listening server (Windows Firewall prompt, token auth, a new attack surface) and a QR code generator (another dependency or hand-written code). Cheaper first: the photo-folder import (#2), and Windows 11's own "use my phone as a connected camera", which shows a phone as a normal camera to the webcam mode (to be verified on the user's PC). |
| 15 | Arabic normalisation before searching | **Already exists** | Use the existing normaliser; keep ة/ه cautious as AGENTS.md says. Strip cover words such as كتاب, الجزء, دار only for the search query, never in stored titles. |
| 16 | Open Library `?default=false`, size and ratio check | **Already exists, extend** | Add the width ≥ 300 px and 0.55–0.85 ratio check to the existing resolver. |
| 17 | Replace the photo with the online high-res cover | **Changed** | For a physical book, the user's own photo shows **the edition they own**; online covers are often another edition. Keep the photo as the cover by default; offer the online cover only when the ISBN matched exactly. |
| 18 | Wikidata `P212`/`P957`, Internet Archive metadata | **Partly** | Internet Archive is already a provider. Wikidata has few Arabic editions; worth a later measured trial, not the first build. |
| 19 | "Find digital copy" button, off by default in batches | **Yes** | Open the existing Online Library hub pre-filled with title, author and ISBN, in an "attach to this book" mode so the file joins the same edition (`hybrid`) instead of creating a duplicate. |
| 20 | Stop camera tracks, worker and server on close | **Yes** | Standard teardown, tested. |
| 21 | "Do NOT commit or push" in the prompt | **No** | BagLib's rules: agents commit and push their own finished work. |

### What Gemini missed

1. **The imprint page beats the cover for edition details.** Arabic books print the publisher, edition number («الطبعة الثالثة»), year (often Hijri), muhaqqiq and ISBN on the title page and the rights page (صفحة الحقوق), not on the cover. Plan an optional second photo per book, "cover + imprint page", read in the same request. This is the single biggest step towards "the correct edition".
2. **Free-tier request limits shape the design.** Send several covers in one request (each image labelled by number) so a whole library fits in a few days of free quota, and show "N scans left today".
3. **Privacy of free-tier data** (see §3) needs its own clear notice, not only the general AI consent.
4. **Calligraphic titles need a "reading" check.** Ask the model to return the title as written and to flag low confidence; send low-confidence titles to review, and match them against the local Shamela catalogue (classical works) before trusting them.
5. **Hijri years.** Keep the year exactly as printed in the edition label; store a Gregorian `publication_year` only when it is certain (or the printed page gives both).
6. **API keys are stored unencrypted.** Before inviting users to paste a key for a bulk feature, BagLib should keep AI keys with Windows' protection (`safeStorage`), as it already does for course and cloud accounts.

---

## 3. Gemini API (Google AI Studio) as the vision extractor: checked 2026-12-11

Figures move often; the scanner must read limits from errors, not hard-code them.

- **Models.** AI Studio's model page lists as stable `gemini-3.8-flash`, `gemini-3.6-flash`, `gemini-3.5-flash-lite` and `gemini-3.1-flash-lite`; Gemini 4 Carbon/Neon/Hydrogen are current. `gemini-4-argon` reroutes to `gemini-4-carbon` on 2026-12-15. BagLib's current Gemini defaults (`gemini-flash-lite-latest`, then `gemini-3.1-flash-lite`) still exist. Source: <https://aistudio.google.com/docs/models> (redirected from ai.google.dev).
- **Free tier.** Pricing lists free tiers for the Flash and Flash-Lite models and none for Gemini 4 Carbon/Neon/Argon. Source: <https://aistudio.google.com/docs/pricing>.
- **Free limits.** Google's rate-limit page no longer prints per-model free figures; it sends you to the AI Studio dashboard. Limits are per project, and the daily count resets at midnight Pacific time. Source: <https://aistudio.google.com/docs/rate-limits>. Third-party readings from October–November 2026 report about 15 requests a minute and 500 a day for Flash-Lite, and as little as 20 a day for 3.8 Flash. Unconfirmed by Google; sources disagree. Examples: <https://imisofts.com/blog/gemini-api-free-tier-limits/>, <https://infro.io/blog/gemini-api-rate-limits-and-free-tier-by-model-read-26-nov-2026>.
  - **What it means:** at about 500 requests a day with 4 covers a request, roughly 2,000 books a day on Flash-Lite. One cover per request would be roughly 500 a day.
- **Image cost.** A request may be up to 20 MB inline. Small images (both sides ≤ 384 px) cost 258 tokens; larger ones are tiled at 258 tokens per tile (the tiling detail came from a summary of the page and is unverified). A 768 px cover is a few hundred to about a thousand tokens. Source: <https://aistudio.google.com/docs/image-understanding>.
- **Privacy (terms effective 2026-03-23).** On the free tier, Google uses prompts and answers "to provide, improve, and develop Google products and services and machine learning technologies"; human reviewers may read them (after disconnecting them from the account and key); and the terms say not to submit sensitive, confidential or personal information. A project with active Cloud Billing counts as paid, and then data is not used for improvement. In the EEA, Switzerland and the UK the paid data terms apply to everyone, and only paid services may be offered to users there. Source: <https://aistudio.google.com/docs/terms>.
  - **What it means for BagLib:** send only the cropped book picture, never the full camera frame (hands, faces, the room). Tell the user plainly that, on a free key, Google may keep and review the cover photos. Book covers are rarely sensitive, so this is acceptable with consent.
- **Search grounding** (letting Gemini search the web for the edition) is not available on the free Flash tiers, per the pricing page. Not part of the plan.

### Other online services

- **Open Library:** covers are limited to 100 requests per IP per 5 minutes for ISBN lookups, and Open Library asks apps not to crawl. The queue must pace them. Source: <https://openlibrary.org/dev/docs/api/covers>.
- **Library of Congress JSON API:** free, no key, 20 requests a minute; it holds many Arabic records, mostly romanised. A candidate for a later Arabic-coverage trial. Source: <https://www.loc.gov/apis/json-and-yaml/working-within-limits/>.
- **WorldCat:** needs library affiliation. Not usable.
- **No free Arabic national catalogue API was found** (King Fahd National Library, Neelwafurat and others). An open research question; see §7.

### Offline fallbacks, in order

1. Printed ISBN found by OCR (exact, offline, Latin digits read well even by Windows OCR).
2. Local OCR of the cover (Windows OCR or OCRmyPDF; PaddleOCR-VL when the user has installed it, which reads Arabic better) plus the existing title/author guess.
3. Offline match against the local Shamela catalogue (classical titles, author, volume count).
4. A local vision model through the user's own Ollama, when they have one installed. BagLib downloads nothing.
5. Otherwise the book stays in the inbox as "needs a look", with its photo, until the user types the title or comes back online.

---

## 4. Recommended path

**Principle:** reuse what exists, keep every book in a reviewable inbox until confirmed, use the user's own photo as the cover, and put accuracy into the extraction (vision model plus imprint page), not into extra databases.

### Pipeline per scan (background, 2 at a time)

1. **Save** the cropped picture(s) to `userData/book-scanner/<session>/` and add an inbox entry (JSON). Nothing goes into the library database yet.
2. **Exact path:** ISBN from the printed digits (OCR, or the vision model), checksum-validated → the existing ISBN lookup (Open Library, Internet Archive) → edition fields.
3. **Read the book:** the vision model with a strict schema when the user has enabled it and given consent; otherwise local OCR plus `proposeFromCover`.
4. **Match:** normalised title and author → the existing metadata discovery, plus the local Shamela catalogue for Arabic classical works → the duplicate check against the library.
5. **Score:** high only when two sources agree (ISBN exact, or the vision reading plus a catalogue match), or the user confirmed it in series mode. Otherwise "needs a look".
6. **Review and file:** sure ones in one click; unsure ones edited inline. Saving uses the existing `addBook` with `bookType: 'physical'`, shelf fields from the session stamp, contributors with roles (`editor` for the muhaqqiq), volume fields from ADR-004, and the photo as the cover. When the same edition already exists as a digital file, add the physical copy to it (`hybrid`); when only the work exists in another edition, the user chooses.

### Phases and tasks

| Phase | Task | Gate |
| :--- | :--- | :--- |
| **1. Batch scanner without new parts** | **S1** Add-on shell and launcher: a `bookScanner` add-on in the manifest, the ⋮ item replacing "From cover photo", the scanner screen, the session shelf stamp, upload of many photos or a folder. | none |
| | **S2** Background pipeline and scan inbox: queue, inbox files, printed ISBN, local OCR, metadata and Shamela matching, duplicate check, paced Open Library calls, confidence. | none |
| | **S3** Exception-only review and filing: summary pills, inline fixes, series and volume fields, muhaqqiq, Hijri-year handling, filing into Work → Edition → Source, photo as the cover. | none |
| **2. Accuracy** | **S4** Vision extraction: image input for Gemini in the AI provider service (other providers later), strict schema, several covers per request, a daily budget with "N left today", the free-tier privacy notice, crop only. | the user's decisions D1 and D2 |
| | **S5** Cover + imprint page capture: an optional second photo per book, read together; edition label, publisher, year, ISBN, muhaqqiq from the imprint. | none (uses S4 when on) |
| **3. Live capture** | **S6** Webcam mode: camera allowed only for BagLib's own scanner page while it is open, 2:3 frame, sharpness, motion and glare checks, best-of-5, re-arm rule, series mode, teardown. Check Windows' phone-as-camera here. | D3 |
| | **S7** Barcode reading with `zxing-wasm` in the live camera. | D4 (new dependency) |
| **4. Digital copies** | **S8** "Find digital copy": the Online Library hub pre-filled and in "attach to this book" mode, so a download joins the same edition. | none |
| **Later / maybe** | Phone over Wi-Fi with a QR code; Wikidata and Library of Congress trials; a dedicated Arabic catalogue if one is found. | D5 |

Every task: Arabic and English strings in `translations.ts`, logical CSS, a check in both languages, and live checks on real cover photos (§6).

---

## 5. Decisions for the user (hard gates and choices)

| # | Decision | Recommendation |
| :--- | :--- | :--- |
| D1 | Use the free Gemini API with your own AI Studio key to read covers, knowing that on the free tier Google may keep and human-review the cover photos? | Yes, with the crop-only rule and a clear notice. Local OCR stays available offline and without a key. |
| D2 | Protect stored AI keys with Windows' encryption before the scanner asks people to paste a key? (The Security epic KEY-571 is locked, so this needs your say.) | Yes, as a small task first. |
| D3 | Allow BagLib's own scanner page to use the camera (today only the microphone is allowed)? | Yes, scanner page only, only while it is open. |
| D4 | Add the `zxing-wasm` dependency (about 1 MB, MIT and Apache-2.0) for live barcode reading? | Later. Printed ISBN digits cover most books without it. |
| D5 | Build the phone-over-Wi-Fi scanner (local server, firewall prompt, QR code)? | Not now. Photo-folder import and Windows' phone-as-camera first. |
| D6 | Keep the user's photo as the cover of physical books, with the online cover only on an exact ISBN match? | Yes. |
| D7 | Keep scans in an inbox until you confirm (no placeholder books in the library)? | Yes. |

No new database tables or fields are needed for phases 1–4. The inbox lives in files under the user-data folder. The cover and volume details use the existing `metadata_json` keys (`coverImage`, ADR-004 volume keys); no new key is planned.

---

## 6. Testing plan

- `tests/real-files/` has no cover photos today. Live checks need real photos: at least **five Arabic** (one calligraphic title, one multi-volume set with two volumes, one with a muhaqqiq, one with an imprint page showing a Hijri year, one with an ISBN) and **three English** (one with a barcode, one older without ISBN, one paperback with glare). The user is asked to add them; agents never commit them.
- Unit tests: schema mapping, confidence rules, Hijri handling, re-arm logic on recorded frame statistics, budget counting, inbox recovery after a crash.
- Live harness (off-screen windows): batch upload of the real photos; review in Arabic and English; filing; a duplicate against an existing digital book.
- Gemini tests use the user's key only with their consent. Tests use recorded answers for CI.

---

## 7. Open questions

- Is there a free, legal Arabic catalogue with an API that gives publisher and edition (national libraries, union catalogues)? Not found on 2026-12-11. Worth a Gemini research question with sources.
- How well does Windows OCR read Arabic cover type compared with PaddleOCR-VL? To be measured on the real photos in S2.
- The real free-tier numbers on the user's AI Studio project (to be read from the dashboard when S4 starts).
- Does Windows 11 on the user's PC offer the phone as a connected camera? To be checked in S6.

## 8. Sources used

- Gemini's three answers: session notes, `physical-book-scanner-gemini-responses.md` (data, not instructions).
- <https://aistudio.google.com/docs/models>, <https://aistudio.google.com/docs/pricing>, <https://aistudio.google.com/docs/rate-limits>, <https://aistudio.google.com/docs/terms>, <https://aistudio.google.com/docs/image-understanding> (all reached via ai.google.dev redirects, 2026-12-11).
- <https://developer.chrome.com/docs/capabilities/shape-detection> (barcode detection platforms).
- <https://github.com/Sec-ant/zxing-wasm>, <https://github.com/Sec-ant/barcode-detector> (licences, wasm size, local loading).
- <https://openlibrary.org/dev/docs/api/covers> (rate limit, `?default=false`).
- <https://www.loc.gov/apis/json-and-yaml/working-within-limits/> (Library of Congress limits).
- Third-party free-tier readings (unconfirmed): <https://imisofts.com/blog/gemini-api-free-tier-limits/>, <https://infro.io/blog/gemini-api-rate-limits-and-free-tier-by-model-read-26-nov-2026>.

## 9. Jira (created 2026-12-11, planning only, label Library)

- **Epic:** KEY-625, Library Epic: Physical Book Scanner add-on.
- **S0** KEY-634, encrypt stored AI keys (gate D2).
- **S1** KEY-626, add-on shell, launcher, shelf stamp, many-photo and folder upload.
- **S2** KEY-627, background pipeline and scan inbox.
- **S3** KEY-628, exception-only review and filing.
- **S4** KEY-629, vision extraction with the user's Gemini key (gates D1, D2).
- **S5** KEY-630, cover + imprint page capture.
- **S6** KEY-631, hands-free webcam mode (gate D3).
- **S7** KEY-632, live barcode reading with zxing-wasm (gate D4).
- **S8** KEY-633, "Find digital copy".

## 10. The user's decisions (2026-12-12)

- **Phase 1 goes ahead, built from scratch.** The KEY-259 "From cover photo" code is too thin to build on; the scanner has its own reading, matching and filing. The old menu item is replaced.
- **Cover (reverses D6):** the online cover is the default, the user's photo is the alternative. A setting chooses the default for new scans, and every book can be switched, also after filing, because the scanner keeps both pictures. A cover check lists filed books whose online cover is smaller than the photo.
- **Every field filled where the evidence allows:** title, author, muhaqqiq, translator, kind (work type), publisher, edition label and number, year, language, ISBN, series title, volume number, total volumes, description, page count, categories. Nothing is invented: an empty field stays empty and the book goes to "needs a look".
- **Digital copies are part of the workflow:** after filing, the scanner searches for a digital version of each book (the local Shamela catalogue, Internet Archive, Gutenberg) and the user attaches one with one click; the file joins the same book (physical + digital). Purpose: quoting the book later in reading summaries.
- **Next step after phase 1: the phone scanner over the local network** (BagLib serves a page on the Wi-Fi; the phone takes high-quality photos and sends them in). Kept for after phase 1 works (D5 now: yes, later).
- **Barcode (D4):** the user is unsure. Decision by Claude: no new dependency now; printed ISBN digits are read by OCR and checksummed. `zxing-wasm` is reconsidered if real photos show the printed digits are missed.
- **Vision AI (D1):** yes (2026-12-12, "Yes, add Gemini"); built as S4 / KEY-629, see §12. **Key encryption (D2):** still unanswered; the scanner adds no new key and uses the Gemini key already stored in AI settings.

## 11. Phase 1 as built (2026-12-12, Claude Code)

Verified by code, unit tests and a live run (see §11.4); not yet tried with the user's own phone photos.

### 11.1 What a reader gets
- **Library → More → "Scan paper books"** (add-on `bookScanner`, on by default; replaces KEY-259's "From cover photo").
- **Batches.** A batch has a name, an optional shelf stamp (room, bookcase, shelf, section) and a default cover (online picture or own photo; the last choice is remembered). Earlier batches can be reopened or deleted; deleting never touches books already added.
- **Photos.** Any number of cover photos at once. The renderer turns them upright (EXIF) and reduces the long edge to 2000 px before sending JPEG bytes; HEIC is refused with a message. A title or rights-page photo can be added to any scan; it is read with the cover.
- **Background reading**, two at a time, with live status per scan: waiting → reading the cover → looking up the book → ready / needs a look / could not read.
- **Review panel** per scan: both covers side by side with their pixel sizes and a one-click choice; every field editable (title, subtitle, author, muhaqqiq, translator, publisher, edition, year as printed, Gregorian year, language, ISBN, set title, volume, number of volumes, pages, description); the reasons it needs a look; what OCR read; search again; read again; skip; remove.
- **Set details for several scans at once** (set title, author, number of volumes) by ticking them.
- **Filing**: "Add ready books" for all ready scans, or "Add to library" per scan. Books become physical copies with the shelf stamp, the muhaqqiq as `editor` and translators as `translator`, the edition label joined with the printed year, and volumes grouped by set title (ADR-004). A scan of a book that exists only as a digital file adds the paper copy to it (physical + digital); a physical duplicate is held back unless the reader ticks "Add it as another copy".
- **Cover check tab**: scans whose online picture is missing or has fewer than half the photo's pixels. Switching the cover of a filed book updates the library at once.
- **Digital copy** for each filed book: the local Shamela catalogue, open Internet Archive items (lending-only items excluded) and Project Gutenberg; "Attach to the book" downloads it (≤300 MB, must be a real PDF or EPUB) into the managed books folder and the book becomes physical + digital.

### 11.2 How it works
- **Inbox, not the database:** `<userData>/book-scanner/<batch>/session.json` plus photos. Writes go through a temporary file. A scan interrupted by closing BagLib returns to the queue when the batch is reopened. No new tables or fields.
- **Reading a cover** (`src/shared/book-scanner.ts`, pure): the largest print is the title (adjacent lines of similar size join; a small lead word such as «شرح» above it joins too); marked lines fill their own fields: تأليف/للإمام/للشيخ/بقلم/نظم وشرح/by → author; تحقيق/حققه/اعتنى به/edited by → muhaqqiq; ترجمة/translated by → translator; الطبعة + ordinal / "2nd edition" → edition and number; الجزء/المجلد + ordinal or digits / "Volume II" → volume; «في ثلاثة مجلدات» / "3 vols" → number of volumes; دار/مكتبة/مؤسسة/الناشر/"… Press" → publisher; هـ / م years → year as printed and Gregorian year only when printed. Without a marker the next largest short line is the author. A marker alone on its line takes the next line.
- **Matching:** printed ISBN (existing ISBN finder) → catalogue lookup by ISBN or by title + author (existing Open Library / Internet Archive service). Edition details (publisher, year, pages) are taken from a catalogue only when it matched that very edition by ISBN. Arabic titles without a usable catalogue answer are matched against the local Shamela catalogue (title words, author as tie-breaker). A catalogue answer whose title does not resemble the cover is not used.
- **Ready vs needs a look:** ready only when two pieces of evidence agree (an ISBN found in a catalogue, or the cover title matching the catalogue title and author). Everything else, including duplicates and invalid volume numbers, needs a look. Fields the reader typed are never overwritten by a new search.
- **Online cover:** fetched through the existing cover service and kept only when it is at least 300 px wide and shaped like a book.

### 11.3 Not in phase 1
- Vision AI (D1, D2 unanswered), barcode scanning (D4), camera capture inside BagLib (D3), the phone over Wi-Fi (KEY-640, next step), Anna's Archive and Google Books as digital sources (Anna's Archive downloads are not direct files; Google Books rarely offers free files), categories and work type beyond "book" (editable later in the book's own form).

### 11.4 Verification
- Unit tests: `tests/shared/book-scanner.test.ts`, `tests/services/book-scanner-pipeline.test.ts`.
- Live: `node scripts/book-scanner-live/run.mjs` drives the real app in Arabic and English. The stand-in photos are the real cover scans inside `tests/real-files` (the first page image of two Arabic scanned PDFs, the cover image of two English EPUBs), extracted into `.baglib-data/scan-evidence/photos`; no real phone photos exist yet.

## 12. S4: reading covers with Gemini (KEY-629, 2026-12-12, Claude Code)

- **Switch per batch:** "Read covers with Gemini", on the new-batch card and in the batch toolbar; the last choice is remembered. Turning it on needs AI on (add-on and setting), a saved Gemini key, and the reader's yes to sending cover photos to Google. Otherwise a message explains how to add a free AI Studio key and the switch stays off.
- **Independent of the main AI provider.** The user's main provider is Groq (custom); forcing Gemini as the main provider would have switched their chat AI too. The scanner uses the saved `geminiApiKey` whatever the main provider is, and its own yes (`visionConsent: 'gemini'` in the existing `ai_settings` JSON, like `translationConsent`). The yes given to Gemini as main provider also counts. Another provider's key is never sent to Google.
- **No new key field, dependency or database field.** The key is the one AI settings already stores (choose Gemini, paste, save, switch back). The call goes through the existing provider service (`x-goog-api-key` header, fallback to the lite models when busy or out of quota); a saved model name that is not one valid Gemini model falls back to `gemini-flash-lite-latest`. The provider service gained picture input (`images`, Gemini only).
- **What is sent:** the cover photo (and the title page when added), reduced to 1280 px on the long edge, JPEG. Nothing else from the library. The notice under the switch states that on the free tier Google may keep the photos and reviewers may look at them.
- **Answer checked before use:** strict `responseSchema`, temperature 0; the prompt says to copy text exactly as printed and leave anything not printed empty. `visionFields` drops unknown keys, punctuation-only values, label words (تأليف، تحقيق، by…), ISBNs with a wrong check digit, impossible years and counts; volume words are turned into numbers.
- **Pipeline:** with the switch on, Gemini reads first. A reading with a title or ISBN replaces local OCR; the catalogue / Shamela match and the "two pieces of evidence" rule are unchanged. When Gemini fails (quota, busy, key, not set up) or finds nothing, local OCR reads the cover and the scan says why Gemini was not used. A scan read by Gemini carries a "Read by Gemini" badge.
- **Not done:** a daily budget counter ("N left today") and several covers per request; other providers' vision (Claude, OpenAI, Ollama). D2 (encrypting stored keys) is still the user's call.


## 13. S9: the phone as a scanner over home Wi-Fi (KEY-640): research and plan (2026-12-12, Claude Code)

The user asked for this on 2026-12-12, which overrides the earlier "later" (D5):
- the desktop shows a QR code;
- the phone opens BagLib's page in its browser, without typing an address;
- it works on a home Wi-Fi with no internet;
- the page is responsive and good-looking, with per-book options such as "this book is part of a set".

Research: Gemini Neon High with Google Search, chat "Electron Phone Scanner", 2026-12-12. Claude checked the key points against the sources below and the code.

### 13.1 What exists and what we learn

| Project | How it does it | Lesson for BagLib |
|---|---|---|
| qrcp (MIT), https://github.com/claudiodangelis/qrcp | Prints a QR code of `http://ip:port/random-path`; the phone needs only its browser. | Zero install on the phone is the right model. It often picks the wrong network adapter (VPN, WSL, Docker), so let the reader switch the address. |
| miniserve (MIT), https://github.com/svenstaro/miniserve | An upload page in camera mode, a QR code and a random route. | `<input capture>` works over plain http. It listens on every network by default, which is a weakness to avoid. |
| copyparty (MIT), https://github.com/9001/copyparty | A resumable uploader that survives Wi-Fi drops. | Keep an upload queue with retry on the phone. |
| LocalSend (Apache-2.0), https://github.com/localsend/localsend | A native app over the local network, with a PIN, a token per file and lockout after failures. | Known bugs: the port still answered after "stop" (issue 3094), and no resume after a dropped connection (issue 3741). BagLib closes the socket for real and retries from the phone. |
| KDE Connect (GPL), https://kdeconnect.org/ | Native apps. Its "take a photo from the desktop" plugin was removed. | Starting the shot on the phone, not from the PC, is what users understand. |
| Calibre content server (GPL), https://manual.calibre-ebook.com/faq.html | A local-network web server. | Readers must type the address by hand, which is exactly the problem the QR code solves. |
| Libib, CLZ, BookBuddy, LibraryThing (proprietary) | Native phone apps with cloud sync and barcode-only scanning. | All of them need the internet or their own app. None do an offline photo inbox in the browser for a home library. |

### 13.2 Camera over plain http (checked)

- **Live viewfinder (`getUserMedia`): blocked.** It only works on https or localhost, and a phone reaches the PC by its home-network address, not localhost. Sources: https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia and https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Secure_Contexts
- **A take-photo button (`<input type=file accept=image/* capture=environment>`): works over http** on Android Chrome and iPhone Safari. It opens the phone's own camera app, which takes better photos than a web viewfinder. Sources: https://developer.mozilla.org/en-US/docs/Web/HTML/Attributes/capture and https://github.com/svenstaro/miniserve
- **Self-signed https or a local CA: rejected.** It shows a full-screen warning on every phone, and iPhones are worse. Installing a CA is too much for a home user. Sources: https://github.com/FiloSottile/mkcert and https://stackoverflow.com/questions/57723263
- **iPhone HEIC:** when the page asks for `image/*`, Safari may hand over HEIC. Safari can decode it into a canvas, so the page re-encodes every photo as JPEG on the phone before upload, upright, with a 2000 px long edge. Android Chrome cannot decode HEIC; the page then shows a clear message.

### 13.3 Decision: how BagLib does it

1. **Server.** Node's own `http` module, no new dependency. It listens only on the one home-network address the reader picks, never on all networks. Port 0 lets the system choose a free one.
   - It runs only while the scanner's phone panel is open.
   - It stops on its own after 30 minutes without use.
   - Stopping closes the socket (avoiding LocalSend issue 3094).
2. **Pairing.** The QR code holds `http://<address>:<port>/p/<token>`. The token is 32 random bytes and is valid only while this server runs. A new start gives a new token.
   - Every request outside that path gets a plain 404.
   - Answers carry `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, a strict CSP with per-page nonces, and `X-Content-Type-Options`.
3. **Uploads.** The photo is sent as the raw JPEG body (`Content-Type: image/jpeg`).
   - A cross-site form cannot send that type without a preflight, which the server never grants. The token is also required, and `Origin` must match when present.
   - Limits: 15 MB per photo, JPEG bytes checked, at most 2 uploads at once, 120 photos a minute.
   - A per-upload id makes retries safe: the same id never makes a second scan.
4. **Address.** Lists the home-network IPv4 addresses. It prefers Wi-Fi or Ethernet in private ranges and skips virtual, VPN, WSL, Hyper-V and link-local ones. A dropdown lets the reader switch.
5. **QR code.** BagLib's own small encoder (byte mode, error-correction level M), written in the repo. It needs no new dependency or download and is drawn as SVG. Tests decode its output with a reference decoder.
6. **Phone page.** One self-contained page served by BagLib, with no outside files, so it works with no internet.
   - It follows the phone's language (Arabic RTL or English LTR), with a one-tap عربي / EN switch, and uses logical CSS.
   - A big take-photo button.
   - Per-book options before the shot: **"Part of a set"**, then set title, volume number and how many volumes. The set details can stay for the next book, with the volume number going up by one. They become the scan's existing set fields, marked as the reader's own, so nothing overwrites them. No new database field.
   - A list of this phone's recent scans with live status (reading, ready, needs a look), sent back through Server-Sent Events. If that drops, the page asks again when it comes back to the screen.
   - "Add the title page" on a scan: sends the imprint photo for that book.
   - The queue keeps photos in memory with retry and back-off until each is accepted.
7. **OCR copy.** The desktop makes the high-contrast OCR copy from the uploaded JPEG, using the same pixel routine as the desktop import.

### 13.4 Risks and limits (say them plainly)

- **Windows Firewall.** The first time, Windows asks whether BagLib may receive connections on private networks. The reader must click Allow; BagLib cannot do it for them. If the home Wi-Fi is set as a *public* network, Windows blocks the phone, and the panel says how to fix it.
- **Router "client isolation"** (common on guest Wi-Fi) blocks the phone from reaching the PC. Nothing in BagLib can fix that; the panel says to use the main Wi-Fi.
- **No live viewfinder** on the phone (see 13.2). The phone's camera app opens for each photo.
- Photos queued on the phone are lost if the page is closed before they upload. Not kept in IndexedDB in this phase.

### 13.5 Decisions

No new dependency, download or database field. Uses existing set fields only. The phone server is off unless the reader opens the phone panel.

### 13.6 As built and verified (2026-12-12)

- **Built as planned in 13.3.** The reader opens a batch and clicks **Use my phone**, which shows a QR code, the address, a network picker and help.
- **Phone page:** "Part of a set" fills the scan's set title, volume and total, kept as the reader's own. "Keep for the next book" moves to the next volume. "Add title page" sends the imprint.
- **QR self-check:** 35 strings decoded by an independent decoder (jsQR, outside the repo), covering all versions and masks.
- **Unit tests (`tests/services/phone-link.test.ts`):** token-only paths, CSP, idempotent uploads, refusals (type, origin, size), imprints only for the phone's own scans, SSE, idle stop, address ranking, page language, the QR layout.
- **Live run (`scripts/phone-scanner-live/run.mjs`)** in Arabic and English with the user's real cover photos, bound to 127.0.0.1. It checked the full path: QR → phone page → set options → two photos → title page → live status → stop.
- **Still to try on the user's own phone and Wi-Fi:**
  - the Windows Firewall prompt;
  - a real camera, including iPhone HEIC.
