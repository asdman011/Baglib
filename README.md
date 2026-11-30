<div align="center">

<img src="src/renderer/public/logo.png" alt="BagLib" width="120">

# BagLib · بَغْلِب

**A local-first platform for Islamic and academic reading, study and research.**

[العربية](README.ar.md) · [Vision](#vision) · [What it does](#what-it-does) · [Setup](#setup) · [Using BagLib](#using-baglib) · [Development](#development)

</div>

![The dashboard](assets/readme/dashboard.png)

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
