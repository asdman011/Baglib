<div align="center">

<img src="src/renderer/public/logo.png" alt="BagLib" width="120">

# BagLib · بَغْلِب

**A local-first platform for Islamic and academic reading, study and research.**

[العربية](README.ar.md) · [For reviewers](#for-reviewers) · [Vision](#vision) · [What it does](#what-it-does) · [Setup](#setup) · [Using BagLib](#using-baglib) · [Development](#development)

</div>

![The dashboard](assets/readme/dashboard.png)

## For reviewers

**Version 0.2.0 (alpha), December 2026.** This branch, `feature/library-domain`, is the working branch; `main` is behind it. BagLib is built by one developer working with AI coding agents (Claude Code, Codex, Antigravity), so the repository also holds the agents' rules and hand-off files.

Feedback that helps most: architecture and boundaries, data model, security of the Electron bridge, performance on large libraries, test quality, and the user experience in both Arabic and English.

### Where to start reading

| File or folder | Why |
|---|---|
| [AGENTS.md](AGENTS.md) | The project's rules: architecture, i18n, Git and verification gates. |
| [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md), [CURRENT_TASK.md](CURRENT_TASK.md) | What is built, what is pending, and dated notes of each change with its tests. |
| [docs/](docs) | 18 architecture decisions (`ADR-*.md`), the [data dictionary](docs/data-dictionary.md), the [design system](docs/DesignSystem.md). |
| [docs/features/](docs/features) | About 100 feature notes: research, decisions, and what was verified. |
| [src/main/index.ts](src/main/index.ts) | Electron entry: window, `app://` protocol, content security, IPC registration. |
| [src/preload/index.ts](src/preload/index.ts) | Everything the interface may ask of the main process (`window.electronAPI`). |
| [src/main/ipc](src/main/ipc), [src/main/services](src/main/services), [src/main/database](src/main/database) | Handlers, services, SQLite repositories and migrations. |
| [src/shared](src/shared) | Pure logic shared by both sides, e.g. spaced repetition in [src/shared/revision](src/shared/revision). |
| [src/renderer/components](src/renderer/components) | The interface, by area; all visible text is in [translations.ts](src/renderer/translations.ts). |
| [tests](tests) | About 490 test files (3,206 tests): unit, database and interface tests. |
| [scripts/*-live](scripts) | About 200 live checks that drive the real app off-screen with a throwaway profile. |

### Running it

Follow [Setup](#setup). Two things to know:

- **Full datasets are not in Git** (several GB, see the table under *Optional parts*), but a **sample of each is**, in [samples/](samples) (about 78 MB). A run from a fresh clone (`npm run dev`) uses them by itself, so every part has real content:
  - **Quran:** all the Hafs script packs: page fonts, text, tafsir, translations, word morphology. No Warsh, no recitation audio.
  - **Sunnah:** an-Nawawi's Forty (42 hadiths, Arabic and English).
  - **Poetry:** the ten Mu'allaqat (open Al-Bayan and install the bundled pack).
  - **Books:** four books already in the library: an-Nawawi's Forty as an Arabic PDF and as an English EPUB, and two classical scanned Arabic PDFs (Ibn Taymiyya's *Tafsir al-Mu'awwidhatayn*, al-Ghazali's *Tahafut al-Falasifa*) to try OCR.

  When the full copy is present the app uses it instead; `BAGLIB_SAMPLES_ONLY=1` forces the samples. [scripts/samples/build.mjs](scripts/samples/build.mjs) rebuilds them from the full copies, and `node scripts/samples-live/run.mjs` checks them in the running app. The installer shared with you alongside this link has all the full datasets except Quran recitation audio.
- **Tests:** `npm test` runs the whole suite in a few minutes. `KEY-355 Large Library FTS` is a timing test that can fail on a busy or slow machine; it passes when run alone.

### A live walkthrough by your coding agent

To have an agent (Claude Code, Codex or similar) show you every part of the app, give it this prompt on the Windows machine where BagLib is installed:

```text
Do a complete live walkthrough of BagLib, an installed Windows desktop app (Electron), so that I can review every part of it. Do not change any files of the app.

Setup
1. Find Baglib.exe: "%LOCALAPPDATA%\Programs\Baglib\Baglib.exe", "C:\Program Files\Baglib\Baglib.exe", or the unzipped folder.
   (From source instead: in the repository run "npm run dev:next", then in a second terminal "npm run build:main" and
   "npx electron . --remote-debugging-port=9222" with BAGLIB_DATA_DIR set to an empty folder.)
2. Close BagLib if it is running, then start it with: "<path>\Baglib.exe" --remote-debugging-port=9222
3. Drive it with Playwright: chromium.connectOverCDP('http://127.0.0.1:9222') and use the page whose URL starts with app:// (or http://localhost:3000 from source).
   If Playwright is missing, run "npm init -y" and "npm i playwright-core" in an empty folder and keep your scripts there.
4. Sample books: "<install folder>\resources\sample-books" (two Arabic PDFs, one of them scanned, an English PDF and an English EPUB).
   From source, the library already holds the four books in "samples\books", and the Quran, Sunnah and poetry screens use the samples in "samples".
5. Save a screenshot of every screen to "baglib-review" on the Desktop, named <number>-<area>-<language>.png.

Do everything twice, once in English and once in Arabic (Settings → Language). In Arabic, check the layout is right to left, nothing is clipped and diacritics read well.
1. First run: splash, dashboard, app launcher (Ctrl+B), command palette (Ctrl+K).
2. Library: import the sample books; grid and list, filters, categories, search, book details, a physical book.
3. Reader: PDF one page, two pages, scrolled, zoom, highlights, comments, search, contents, Zen mode (F11); EPUB pages, font size, highlights; OCR one page of the scanned Arabic PDF and check it becomes selectable.
4. Notes: create, link to another note and to a book passage, tags, voice and pictures, the ⋯ menu (details and references), export and import.
5. Knowledge cards (from the launcher): add a card and check each field says Front or Back, deck options, review: a new card answered "Again" must come back in the same session; "Good" twice graduates it. Browse and statistics.
6. Research: a project with sources; the research and book editor.
7. Planner and statistics.
8. Quran (pages, tafsir, translation, search, word morphology), Sunnah (search, narrator chains, gradings), Al-Bayan poetry (poet and poem search), dictionaries.
9. Global search with an Arabic word, with and without diacritics.
10. PDF tools (merge, split, OCR), lectures, offline transcription of a short audio file if available.
11. Settings: every section.
12. Watch for errors, blank screens, untranslated text, slow screens (note seconds), freezes or lost data; read DevTools console errors after each area.

Write "baglib-review\REPORT.md": per area, what works, what is broken (steps, expected, actual, screenshot), what was slow; your top 10 suggestions for the code and the user experience, by importance; and what you could not test and why.
```

### Known unfinished work

- Filtered (custom study) decks do not use the learn-ahead limit yet.
- The plain note editor shows links as written, e.g. `[[quran:hafs:1:4|1:4]]`.
- The installer is not code-signed, so Windows SmartScreen warns ("More info" → "Run anyway"). Recitation audio is an in-app download.
- No licence has been published yet (see [Rights](#rights)).

## Vision

> العلم صيدٌ والكتابة قيدُه · Knowledge is prey, and writing is its tether.

A student of knowledge reads in one program, writes notes in another, revises in a third, and searches the Quran, the Sunnah and the dictionaries in many more. The links between them are lost, and the knowledge with them.

BagLib takes its name from the Baghdad Library and its spirit from *Bayt al-Hikmah*, the House of Wisdom. It brings the whole path of learning into one place: **find a source, read it, understand it, write about it, remember it, and build on it.** Every note, card and quotation keeps its way back to the exact page, verse or hadith it came from.

It stands on these principles:

| Principle | What it means in BagLib |
|---|---|
| **Your knowledge is yours** | Your library, notes and progress live on your computer, and the core works offline. Online services are used only when you choose them. |
| **Arabic is a first language** | Arabic and English are equal. The interface works right-to-left and left-to-right, with fonts, search and dictionaries made for Arabic. |
| **Sources, not guesses** | Texts keep their references. Generated text is marked as generated, and no answer is presented as a fatwa. |
| **AI serves learning, and never replaces it** | You try first and hints come before answers. AI is optional, asks consent before sending text to an online provider, and lets you review before it writes anything. |
| **Original texts are respected** | Quran, hadith and book texts are shown as they are. Search is made flexible without changing what is stored. |
| **One connected workspace** | Books, Quran, Sunnah, poetry, lectures, notes, cards and plans link to each other. |

## What it does

### Library and reading
- Catalogue for digital and physical books, organised as **Work → Edition → Source**, with categories, tags, series, lists, loans and storage health.
- Imports PDF, EPUB, MOBI, AZW3, FB2, CBZ, TXT, HTML, DjVu and DOCX files, finds their metadata and covers, and detects duplicates.
- PDF and EPUB reader: one page, two pages or continuous scrolling, zoom from 10% to 6400% for PDF, highlights, comments, drawing, bookmarks, search and read-aloud.
- Pictures in PDF and EPUB can be selected, copied, saved, linked, added to a note or read as text; PDF pictures can also be edited and redacted.
- PDF tools: merge, split, convert, compress, sign, compare, redact, check accessibility and recognise scanned text in Arabic and English.

### Quran, Sunnah and Arabic
- Mushaf reader in Hafs and Warsh with translations, tafsirs, word meanings, roots, topics, similar verses, recitations and khatmah plans. Resources and reciters are named in Arabic and English.
- Hadith collections with chains, narrators, commentaries and links to the Quran.
- *Al-Bayan*: more than 250,000 Arabic poems with their metres, eras and poets.
- Eleven Arabic dictionaries, including *Lisān al-ʿArab*, *al-Qāmūs al-Muḥīṭ*, *al-Muʿjam al-Wasīṭ*, Lane and Hans Wehr, with lookup from any text.

### Study and memory
- Notes with links, tags, pictures, tables, formulas and voice, plus visual boards and a knowledge graph.
- Spaced repetition (FSRS) with cards from books, notes, Quran, hadith, poems, narrators and dictionaries, image occlusion, and Anki package import and export.
- Study planner with tasks, lists, repeating schedules and reminders. Gregorian and Hijri calendar, prayer times, adhan and a pause for prayer.
- Reading statistics, goals, streaks and sessions.

### Lectures and courses
- Player for local lectures with notes tied to the moment, snapshots and offline transcription.
- Coursera inside a tab: continue lectures, see what is left, and bring your course notes and snapshots into BagLib.

### Research and writing
- Pathways for research projects and curricula.
- Manuscript editor with chapters, citations, comments and version history. Exports to Word, PDF, HTML and Markdown.
- Search across your library, notes, Quran, Sunnah and poetry, and look up books in online catalogues.

### Safety
- Safe saving: an edited document is written beside the original first, with emergency recovery and version history.
- Snapshots, restore, optional cloud backup and an optional app lock.

| Quran | Sunnah |
|---|---|
| ![The Mushaf reader](assets/readme/quran.png) | ![Hadith with its chain and translation](assets/readme/sunnah.png) |

## Setup

BagLib is a Windows desktop application. It is run from source.

### Requirements

| Tool | Version | Needed for |
|---|---|---|
| Windows | 10 or 11, 64-bit | everything |
| [Node.js](https://nodejs.org) | 24 (the version used in development) | everything |
| [Git](https://git-scm.com) | any recent | getting the code |
| [Python](https://www.python.org) | 3.12 | PDF tools and text recognition only |

### 1. Get the code

```powershell
git clone https://github.com/asdman011/Baglib.git
cd Baglib
git checkout feature/library-domain
```

### 2. Install the packages

The database module must match Electron and not Node.js, so install it in three steps:

```powershell
npm install --ignore-scripts
node node_modules/electron/install.js
```

```powershell
cd node_modules/better-sqlite3
npx prebuild-install --runtime electron --target 32.2.0 --arch x64
cd ../..
```

### 3. Start BagLib

```powershell
npm run dev
```

This starts the interface on `127.0.0.1:3000`, reachable from this computer only, and opens the application window.

### 4. Optional parts

**PDF tools and text recognition.** Creates an isolated environment under `.baglib-data/pdf-engine` and downloads the engines:

```powershell
./scripts/setup-pdf-engine.ps1 -PythonExecutable "C:\path\to\python.exe"
```

**Research and note editor.** Builds the editor used by manuscripts and formatted notes:

```powershell
node research-editor/.yarn/releases/yarn-4.18.0.cjs --cwd research-editor install
npm run build:research-editor
```

**Datasets.** The Quran, Sunnah, poetry and dictionary packs are large and are not in this repository. BagLib shows which are installed; install each one from its own screen, or from files you hold. Each resource keeps the rights of its owner.

| Pack | Approximate size |
|---|---|
| Quran (without recitations) | 290 MB |
| Sunnah research database | 1.6 GB |
| Poetry | 530 MB |
| PDF tools | 1 GB or more |
| Text recognition | 240 MB |
| Transcription | 260 MB |

## Using BagLib

1. **First run.** Follow the guide to choose your language, see which packs are installed and import your first books. Books stay linked to their original files.
2. **Language and theme.** Switch Arabic/English and light/dark from the top bar at any time.
3. **Add books.** Press **+** and choose import, or drop files on the library. Add paper books by hand with their shelf.
4. **Read.** Press **Read** on a book. Select text to highlight, comment, translate, look up a word, make a card or send it to a note. Right-click a picture for its actions.
5. **Study the Quran and Sunnah.** Open them from the apps button (nine dots). Select a word or verse for its tafsir, meanings, roots and related hadiths.
6. **Look up a word.** Open **Dictionary** in the top bar, or select a word in any text.
7. **Write.** Create a note from **+**, link it to a page, verse or hadith, and open it later from either side.
8. **Remember.** Make cards from anything you read and review the due ones each day.
9. **Plan.** Set your weekly rhythm and Quran wird on the dashboard, and keep tasks in the planner.
10. **Protect your work.** Make a snapshot from the storage settings before large changes.

| Shortcut | Action |
|---|---|
| `Ctrl+K` | Search everything |
| `Ctrl+B` | Open or close the apps |
| `Ctrl+S` | Save the document |
| `Ctrl` `+` / `-` / `0` | Zoom in, out, or fit the page |
| `F11` | Zen mode |

## Development

| Command | Purpose |
|---|---|
| `npm run dev` | Run the application in development |
| `npm run build` | Build the main process and the interface |
| `npm test` | Run the test suite |
| `npm run lint` | Check the code style |
| `npm run check:vendor` | Verify the vendored editor is unchanged |

| Folder | Contents |
|---|---|
| `src/main` | Electron main process: database, services and IPC |
| `src/renderer` | Interface (Next.js and React), with all text in `translations.ts` |
| `src/preload` | The bridge between them |
| `src/shared` | Types and logic used by both |
| `research-editor` | Offline rich editor, built on BlockSuite |
| `assets` | PDF, OCR and other helper programs |
| `tests` | Unit and integration tests |
| `scripts` | Build tools and live checks that run off-screen in throwaway profiles |
| `docs` | Architecture decisions, data dictionary and feature research |

Built with Electron, Next.js, React, TypeScript, SQLite (better-sqlite3), PDF.js, foliate-js, CodeMirror, BlockSuite and ts-fsrs.

Before contributing, read [AGENTS.md](AGENTS.md), the [design system](docs/DesignSystem.md) and the [architecture decisions](docs/). Every visible text must exist in Arabic and English, and every change must be checked in both directions.

## Rights

No licence has been published for BagLib's own code. Third-party components and datasets keep their own licences; see [Legal and Licensing Risks](docs/Legal%20and%20Licensing%20Risks.md) and the [research editor's attributions](research-editor/README.md).
