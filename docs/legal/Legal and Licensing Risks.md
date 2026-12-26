# Legal and Licensing Risks

**Written:** 2026-11-24 by Claude Code, at the user's request.
**Purpose:** list every legal question raised by the tools, datasets and websites BagLib uses, in one place. It collects the concerns recorded earlier in feature docs and adds new ones found while writing this.

> **This is not legal advice.** It is an engineering inventory for a lawyer to review before any public or commercial release. Each item says where the evidence comes from:
> - **Recorded** means the repo already documented it, and the file is named.
> - **Found** means it was seen in the code on 2026-11-24.
> - **General** means it comes from general knowledge of the licence or service, not checked against the current text. Verify it.

---

## 1. Summary

| Risk | Area | Why | What to decide |
|---|---|---|---|
| 🔴 **High** | Library Genesis and Anna's Archive search and download (§2) | These are shadow libraries that distribute copyrighted books without permission. A tool built to search and download from them can expose the developer to secondary copyright liability, not only the user. | Remove them from any public or commercial build, or make them an add-on the user installs separately. |
| 🔴 **High** | AGPL code shipped in the installer: PyMuPDF/MuPDF and Ghostscript (§3) | AGPL-3.0 requires the full corresponding source of those parts. Code that imports PyMuPDF, such as `assets/pdf-editor/baglib_marks.py`, is likely a derivative work. A closed-source commercial release would need Artifex commercial licences. | Choose one: publish under AGPL-compatible terms with source offers, buy Artifex licences, or replace them (for example with pypdfium2, Apache-2.0). |
| 🟠 **Medium** | Coursera sign-in sync and the in-app Coursera tab (§4) | Coursera's Terms forbid scraping and "data extracting" by any means, and using its content for AI. | Keep the export-file import. Make the embedded Coursera behave like a browser, and keep AI tools off Coursera pages. |
| 🟠 **Medium** | Quran tafsir and translation copyrights (§5.1) | Each tafsir or translation has its own rights holder; Saheeh International and Al-Mukhtasar are bundled. | Keep the owners' written permission on file. |
| 🟠 **Medium** | Hadith datasets with share-alike or "reference only" terms (§5.2) | QuranLab translations: `commercial_ok=False`. Open-Hadith-Data: ODbL share-alike. sunnah.com scrape: no licence. | The user reported owner authorization on 2026-11-01. Keep it in writing for each source. |
| 🟠 **Medium** | Google and Microsoft sign-in for Drive and OneDrive (§6) | A public release needs verified OAuth apps. Google's restricted Drive scopes need a security assessment. | Do this before release. |
| 🟡 **Low** | GPL tools run as separate programs: Poppler, Java (§3) | Shipping them alongside BagLib is normally "aggregation", but the licence texts and source offers are still required. | Add a licence-notice screen and source-offer text. |
| 🟡 **Low** | CC BY and CC BY-SA adhan recordings (§5.4) | They need a visible credit. Edited copies (trimmed) must stay CC BY-SA. | Show the credits in About and in the sound picker. |
| 🟡 **Low** | Unofficial APIs: Mawaqit and internal Coursera endpoints (§6) | There's no public licence; they can be blocked or changed at any time. | Accept the risk, or ask for permission. |
| 🟡 **Future** | Shared "insights" between users (§7) | Hosting other people's content brings moderation and takedown duties. | Design moderation before building sharing. |

---

## 2. Shadow libraries: Library Genesis and Anna's Archive 🔴

**Found** in `src/main/ipc/metadata.ts`, `src/main/services/metadata/libgen.provider.ts`, `src/main/services/metadata/annas.provider.ts` and `src/main/services/digital/libgen-download.service.ts`:
- searching by title, ISBN, DOI or file hash;
- downloading book files;
- rotating between mirror domains (`annas-archive.gl/.pk/.gd`) when one is blocked.

Why it matters (**General**):
- Most files on these sites are copyrighted books shared without permission.
- Downloading them is infringement in most countries, including for personal use in many.
- The developer of a tool designed and promoted for this can face secondary liability (contributory infringement or "inducement").
  - Features made to get around blocking make the "designed for it" argument stronger. Mirror rotation is one.
- Anna's Archive and LibGen domains have been seized or blocked by court order in several countries. Publishers have sued shadow-library operators.
- Practical effects:
  - app stores would reject the app (Microsoft Store, Mac App Store);
  - payment processors may refuse to serve a paid product;
  - antivirus and SmartScreen reputation can suffer;
  - code-signing certificate authorities can revoke certificates for "potentially unwanted" behaviour.

**Options:**
1. Remove both providers from release builds; keep them only in a private developer build.
2. Ship BagLib without them, and allow a separate, user-installed plugin that BagLib neither distributes nor advertises.
3. Keep them, off by default with a warning. This still leaves the developer exposed. **Not recommended** for a commercial product.

**Decision (user, 2026-11-25): keep for now.** Both providers stay in the app during development. This is not a release decision: the question comes back before any public or commercial build (§8, item 1).

**Widened the same day (KEY-462):**
- BagLib now downloads directly from Anna's Archive through its free partner servers (`src/main/services/digital/annas-download.service.ts`).
- It uses only the routes the site gives free visitors:
  - it waits out any timer the site shows;
  - it never uses the members-only fast servers;
  - it never solves check pages.
- A built-in downloader still adds to the "designed for it" argument above.
- Details: `docs/features/feature - Anna's Archive Download.md`.

---

## 3. Bundled third-party tools

**Recorded:**
- `docs/engineering/pdf-workstation-setup.md` (packaged-build licence and signature table, 2026-11-24);
- `docs/features/Stirling-PDF.md` §2;
- `docs/features/PyMuPDF.md`.

The user approved the AGPL-compatible local toolchain on 2026-10-26 for **local use**. Distribution is a separate question, and the packaged build review left it open.

| Component | Licence | Shipped? | What it requires |
|---|---|---|---|
| **PyMuPDF / MuPDF** (`pymupdf`, `fitz`, `pymupdf4llm`) | **AGPL-3.0**, with a commercial licence sold by Artifex | **Yes.** Found in `.baglib-data/pdf-engine/python/Lib/site-packages`, which `electron-builder.yml` ships | Full source and licence for PyMuPDF and MuPDF. BagLib's Python files that import it (`assets/pdf-editor/baglib_marks.py`) are likely covered by AGPL too. Closed-source commercial use needs an Artifex licence. |
| **Ghostscript 10.08** | **AGPL-3.0**, with a commercial licence sold by Artifex | Yes (`pdf-engine/ghostscript`) | It runs as a separate program, which is usually aggregation. It still needs the licence text, a source offer, and an unchanged binary. |
| Poppler 26.09 | GPL-2.0 / GPL-3.0 | Yes | Separate program: licence text and source offer. |
| Stirling-PDF 3.2.2 | MIT core; **proprietary** for `app/proprietary`, `app/saas` and `engine/` | Yes (`Stirling-PDF-server.jar`) | **Recorded risk:** the default Gradle build includes proprietary code. Confirm the shipped JAR was built with `-PstirlingFlavor=core -PdisableAdditional=true`; otherwise production use without a paid licence breaks its licence. |
| Eclipse Temurin JRE 25 | GPL-2.0 with Classpath Exception | Yes | Licence text. The exception allows running non-GPL programs. |
| Tesseract 5.4 + tessdata | Apache-2.0 | Yes | Licence and NOTICE. Its signature is invalid (self-signed by Universität Mannheim), which is a signing issue, not a licence one. |
| WeasyPrint 70 | BSD-3-Clause | Yes | Licence text; unsigned. |
| whisper.cpp + `ggml-small` model | MIT (the Whisper weights are MIT too) | Yes | Licence text. |
| pikepdf, OCRmyPDF | MPL-2.0 | Yes | Licence text, plus the source of any changed MPL files. |
| pyHanko, fontTools, img2pdf, python-docx/pptx, openpyxl | MIT / BSD / LGPL (img2pdf is LGPL-3.0, **General**) | Yes | Licence texts. LGPL: the user must be able to replace the library, which a Python package allows. |
| Pillow | MIT-CMU (HPND) | Yes | Licence text. |
| uharfbuzz | Apache-2.0 | Yes | Licence and NOTICE. |
| Noto Naskh Arabic and the poetry fonts | OFL-1.1 | Yes | Keep the OFL files; the fonts may not be sold on their own. |
| Research editor (AFFiNE BlockSuite) | MIT (**Recorded**, `feature - Research Editor Plan.md`) | Yes (optional component) | Licence text. Patches go in `research-editor/patches/`. |
| PDF.js | Apache-2.0 | Yes | Licence and NOTICE. |
| Electron, Chromium, Node | MIT / BSD and others | Yes | Electron's `LICENSES.chromium.html` must ship (electron-builder includes it). |
| Pocket TTS and its voices | As stated upstream; **voices can have separate terms** (**Recorded**, `pocket-tts-integration.md`) | Check | Check each voice before shipping it. |
| Arabic Lexicons app (`wizsk/arabic_lexicons`) | GPL-3.0; the Buckwalter data is GPL-2.0 | Ideas only (**Recorded**) | Code was not copied. `aramorph.ts` is a from-scratch version. **Verify:** if BagLib ever bundles Buckwalter's `dictstems`/`tableab` files, GPL-2.0 applies to that data. |

**Release checklist for tools:**
- Add a "Third-party licences" screen in About and in the installer, listing every licence text.
- Add a written source offer for the AGPL and GPL parts, or ship their source code in the installer.
- Confirm the Stirling build is core-only.
- Make the PyMuPDF decision: comply with AGPL, buy a licence, or replace it.
- Code-sign BagLib and the unsigned tools.

---

## 4. Coursera 🟠

**Recorded** in `docs/features/feature - Course Progress Import.md` §2(c), which quotes Coursera's Terms of Use. They forbid:
- using the Services "for any form of content, data, or text scraping … through manual, mechanical, or automated means";
- using content "for text or data mining purposes, or develop[ing] or train[ing] any application … including … generative artificial intelligence".

| BagLib feature | Risk |
|---|---|
| Importing the Learner Data Report file (the user's own privacy export) | **Minimal.** The user's own data, provided by Coursera. |
| Sign-in window with read-only progress sync (KEY-257) | **Grey area.** It reads Coursera's internal endpoints with the user's session. It is user-triggered and rate-limited, but the Terms have no exception for companion apps. |
| **Full Coursera inside BagLib with BagLib's tools** (KEY-461, built 2026-11-25 in the lower-risk way below) | **Grey area; it depends on how it is built.** |
| | *Lower risk:* behaving like a browser. Pages load unchanged in their own isolated session, and the user reads and watches normally. BagLib adds its own panels beside the page: notes, planner, timers, and saving the page link. |
| | *Higher risk:* injecting scripts that change Coursera's pages, copying course content (transcripts, readings, quizzes) into BagLib automatically, saving videos for offline use, or sending course content to AI tools. The Terms forbid the last one explicitly. |
| The user's own browser extensions on the Coursera page (KEY-593, 2026-12-08): the content blocker and modesty filter the user added in Settings → Extensions | **Low.** BagLib itself still injects nothing. Extensions the user chose run on Coursera exactly as they would in the user's own browser. BagLib ships no extension and turns none on by itself. |
| Clipping a quote the user selects into a note, with a link back | Low. Short user-chosen quotes with a link are normal note-taking. Bulk copying is not. |

Also (**General**): videos are protected by DRM and copyright. BagLib must not record or download them.

---

## 5. Datasets

The user stated on 2026-11-01 that **each dataset owner has authorized the user** to use the data freely, and that statement is recorded in project memory. The entries below still list what each source says publicly, so a lawyer can check that the permissions on file cover it. **Keep each permission in writing**: an email or signed letter naming BagLib and allowing redistribution, including commercial use if BagLib will be sold.

### 5.1 Quran (QUL / Tarteel)
- **Recorded** in `docs/features/QUL.md`:
  - QUL marks some resources "copyrighted" and BagLib refuses to download those;
  - most downloads need a QUL account;
  - "the sampled pages showed no copyright-restriction notice … that is **not** clearance to redistribute or bundle".
- **Bundled in the installer:**
  - Ibn Kathir (`tafsir/22`), Saheeh International (`translation/193`) and Al-Mukhtasar (`tafsir/251`), plus the QUL script, layout and font packs;
  - Saheeh International is copyrighted by its publisher;
  - Al-Mukhtasar belongs to Tafsir Center for Quranic Studies;
  - the KFGQPC fonts come from the King Fahd Complex, under its own terms (**verify**).
- **Downloaded by the user** (for example Tabari and Arberry): the user gets these under QUL's terms with their own account. That is lower risk because BagLib does not redistribute them.
- Recitation audio (Tarteel CDN): reciters and publishers hold the rights. Streaming or caching for the user is fine; redistribution is not.

### 5.2 Hadith
| Source | Public terms (**Recorded**) | File |
|---|---|---|
| QuranLab hadith | Arabic: public domain, but **grades are © their authors**. Translations: `reference-only`, **`commercial_ok=False`**. | `docs/features/QuranLab-Hadith.md` |
| Open-Hadith-Data | **ODbL 1.0** (share-alike for derived databases) + Database Contents License | `docs/features/Open-Hadith-Data.md` |
| AhmedBaset/hadith-json (scraped from sunnah.com) | **No licence file**; the user confirmed the rights | `docs/features/feature - Sunnah Chapter Names.md` |
| LK Hadith Corpus | No licence found; imported from the user's own ZIP and not committed | `docs/features/LK-Hadith-Corpus.md` |
| Shamela-derived chapter names and commentary | Many Shamela books carry publisher or editor (*tahqiq*) rights | `docs/features/Shamela.md` |

The bundled `sunnah_merged_quranlab_v1.sqlite` (about 1.56 GB) mixes these sources. If any part is ODbL, the derived database must be offered under ODbL. If any part is `commercial_ok=False`, it cannot be sold without the owner's permission.

### 5.3 Poetry
- The arbml/ashaar dataset (Hugging Face) supplies the bundled poetry pack; its licence is **not recorded**, so verify it.
- The poetry fonts are OFL, with their licence files checked (**Recorded**, `Al-Bayan Poetry.md`).

### 5.4 Adhan audio
**Recorded** in `docs/features/feature - Adhan Recordings.md`:
- Chosen recordings:
  - CC BY 3.0 (ejaz215, freesound) needs a visible credit;
  - CC BY-SA 4.0 (Atcovi; Fraguando) needs a credit, and an edited copy must stay CC BY-SA.
- Excluded:
  - famous reciters' commercial recordings (copyrighted, no licence found);
  - Cambridge CC BY-NC-ND (non-commercial and no edits);
  - archive recordings with unclear rights.

---

## 6. Online services and APIs

| Service | Used for (**Found**) | Notes (**General** unless marked) |
|---|---|---|
| Google Books API, Open Library, Internet Archive, Goodreads links | Metadata and covers | Google Books requires attribution and limits caching. Open Library and Internet Archive ask for rate limits and a User-Agent. Borrowing books through Internet Archive is out of scope. |
| Project Gutenberg, Gutendex, Standard Ebooks, Feedbooks, ManyBooks | Public-domain book catalogues (OPDS) | Gutenberg's trademark rules apply when its header is removed; it blocks heavy automated downloads. Standard Ebooks is CC0. "Public domain" depends on the country. |
| Wikipedia / MediaWiki | Encyclopedia lookup | Text is CC BY-SA. Showing extracts needs attribution and a link. |
| Google Drive, OneDrive, Dropbox, Box, Wasabi S3 | Cloud backup | A public release needs verified OAuth apps. Google **restricted Drive scopes need a yearly security assessment (CASA)**. Microsoft asks for publisher verification. |
| OpenAI, Anthropic, Google Gemini, Google and Yandex Translate (the user's own keys) | AI and translation | The user's own account and terms. BagLib must say clearly that book text is sent to that provider. Copyrighted book text sent to AI is a privacy and terms question for the user. |
| YouTube and Vimeo | Embedding and link previews (oEmbed, `youtube-nocookie`) | Allowed under their embed terms. **Never download videos.** Lectures from YouTube have rules of their own: see §6.1. |
| Mawaqit (`mawaqit.net/api/2.0`) | Mosque prayer times | No public API licence was found. It could be blocked; ask Mawaqit before release. |
| Coursera internal endpoints | Progress sync | See §4. |
| QUL sign-in window | Downloads with the user's QUL account | Used under QUL's terms; BagLib never stores the password. |

### 6.1 Lectures that play from YouTube (KEY-835, 2026-12-26)

The user adds a public playlist; BagLib keeps names, channel and pictures, and the video plays in YouTube's own embedded player. Read for this: [required minimum functionality](https://developers.google.com/youtube/terms/required-minimum-functionality) (in full) and [developer policies](https://developers.google.com/youtube/terms/developer-policies) (III.I from item 10, III.J, III.K, III.L and the definitions were not read).

| YouTube's rule | In BagLib |
|---|---|
| No copy of the video or its sound, no offline playback (III.E.1) | Nothing is downloaded. Sound only, a transcript made from the sound and a picture of the moment are not offered. |
| An app says who it is, with an HTTPS address made of its app id (minimum functionality) | The address `https://com.baglib.app/` goes with the request. Until this change BagLib sent YouTube's own address. If the app id changes, change `APP_REFERER` with it. |
| Nothing in front of the player, at least 200×200 pixels | Notes stand on a line under it. The live check looks at the points of the player one by one. |
| No playback that cannot be seen (III.I 9) | It stops when its tab or window is hidden. |
| Advertisements are not blocked (III.I 5) | BagLib's ad blocker leaves YouTube's embedded player alone. |
| What is kept is asked again or deleted after 30 days (III.E.4) | Names and pictures are asked again after 30 days. A video that is gone keeps its lecture and the user's notes. |
| YouTube is named as the source (III.F.2) | "YouTube" stands with the series and the lecture. |
| Links to YouTube's terms and Google's privacy policy (III.A) | Both stand where a playlist is added. |
| Watching is never paid for (III.F.3) | **Keep it so:** if BagLib has a paid plan, lectures from YouTube must not be behind it. |

**Before selling BagLib, ask a lawyer about:**

- the **modesty filter**: it is the user's own choice, but over YouTube's player it covers part of the picture, which YouTube's rules do not allow;
- BagLib's own **terms and privacy policy**: they must say that YouTube's services are used, that YouTube's terms apply, and link Google's privacy policy;
- videos **made for children**: YouTube asks an app to find out which ones are and to switch tracking off for them; BagLib cannot find that out without a YouTube key.

---

## 7. Future features with legal weight

- **Shared insights or connections between users** (the "ayah galaxy" idea, `docs/features/feature - Ayah and Book Connection Galaxy (idea).md`):
  - Hosting content made by other people brings duties:
    - moderation;
    - a way to report and take down content;
    - terms of use for contributors;
    - possibly notice-and-takedown rules (DMCA in the US, the DSA in the EU).
  - For religious content, also consider who may publish what, and how to stop misleading links from spreading. The idea doc records this concern.
- **Selling BagLib:** every "non-commercial" or "reference-only" term above becomes a blocker. Each AGPL component must be complied with, licensed or replaced.
- **Privacy:**
  - BagLib stores reading data, notes and imported Coursera reports locally;
  - cloud backup and AI send data out;
  - distributing in the EU or UK brings GDPR duties (privacy notice, consent for sending data, deletion);
  - the Coursera export contains personal data, so it should stay local.

---

## 8. Before a public release

1. Decide on LibGen and Anna's Archive (§2). Kept during development on 2026-11-25; still open for release.
2. Decide on PyMuPDF/MuPDF and Ghostscript: comply with AGPL, buy a licence, or replace them (§3).
3. Confirm the Stirling JAR is core-only (§3).
4. Add a third-party licence screen and source offers (§3).
5. Keep written permissions for the bundled Quran, hadith, poetry and Shamela data (§5).
6. Verify the OAuth apps for Google and Microsoft (§6).
7. Code-sign the app and the bundled tools (`docs/engineering/pdf-workstation-setup.md`).
8. Write a privacy notice (§7).
9. Have a lawyer review this file.
