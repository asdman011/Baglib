# Ideas from study and research links

Date: 2026-11-30. Agent: Claude Code. This is a research note: nothing here is built, scheduled or in Jira.

**How it was made.** More than 400 page requests were made to the linked sites and their help pages, and section 5 gives the result for every link. Pages were read by helper agents and reported back; this note is written from those reports. Each idea was then checked against BagLib's code with searches, so "BagLib today" states what the code holds now. A search can miss something under another name, so confirm it again when a task is written.

**What the marks mean**
- **Size**: S (about a day), M (a few days), L (a week or more).
- **Gate**: what your rules require you to approve first. *Dependency*, *download*, *schema* or *online* (asks consent before sending).
- **Evidence**: *read* (the page was read), *search* (from search results only), *memory* (not verified).

---

## 1. Recommended, in order

| # | Idea | Why it matters for BagLib | Size | Gate |
|---|---|---|---|---|
| 1 | **Memory tuning**: spread due dates, easy days, a workload forecast, true retention | Due dates are not spread, so cards made together tend to return together, and there is no way to see what a retention target costs | M | none |
| 2 | **Dictionary search by pattern and by meaning** | Eleven dictionaries, but headword suggestions only work from the beginning of a word | M | none |
| 3 | **Saved shelves** in the library (smart filters) | The library has no saved views; the revision browser already has saved searches to copy | S | none |
| 4 | **Progressive hiding** for memorising Quran, hadith and poems | Nothing hides words step by step | M | none |
| 5 | **Scholarly metadata by DOI**: references, citing works, retraction warnings | No Crossref or OpenAlex at all; only Google Books, Open Library, Internet Archive and book sites | M | online |
| 6 | **Figure, footnote and reference preview** in PDF | Reading a paper means jumping back and forth | L | none |
| 7 | **Timelines and teacher–student trees** | Poets, narrators and scholars already have dates and teachers in the data | L | none |
| 8 | **Learn path**: measure, plan, teach, practise, with a local learning record | Fits the approved AI learning principles and the existing prerequisites and practice data | L | possible schema |
| 9 | **Study games from any deck** (match, order, sort, missing words) | One source, many exercises; nothing like it exists | M | none |
| 10 | **Theme coding of highlights** with a codebook | Thematic study of tafsir, hadith and books; tags are flat today | L | schema |
| 11 | **Calculation lines, plots, diagrams and mind maps** in notes | None of the engines is present | M | dependency |
| 12 | **Pace view** for courses, books and pathways | Shows ahead, on track or behind; none today | S | none |

My pick for the first wave is **1, 2, 3, 4 and 12**: no approval gate, all offline, and each one improves something used every day.

---

## 2. Better versions of what BagLib already has

### 2.1 Revision (FSRS)
**BagLib today.** Retention target, learning steps, burying, leeches, filtered decks and parameters per preset. `srs.ts` sets `enable_fuzz: false` everywhere. Saved FSRS parameters are used, but nothing computes them from the user's reviews. Anki's "easy days" are known only to the package reader. The forecast shows due cards only.

| Idea | Detail | From | Size | Gate |
|---|---|---|---|---|
| Spread due dates | FSRS Helper ranges: an interval of 3 days becomes 2–4, 7 becomes 5–9, 90 becomes 86–94; nothing under 3 days; learning cards never. `ts-fsrs` already has the option | FSRS Helper, Anki (read) | S | none |
| Easy days | Each weekday Normal, Reduced or Minimum, plus dates off. A natural fit for Friday, Ramadan and Eid with the Hijri calendar | Anki, FSRS Helper (read) | M | setting only |
| Take a break and catch up | "Away from … to …", then spread the backlog over chosen days | FSRS Helper (read) | M | none |
| Workload forecast | Choose a retention target and see cards and minutes a day before saving. Anki now minimises workload ÷ knowledge | fsrs4anki wiki (read) | M | none |
| True retention | First review per day, cards of at least one day, split at 21 days | Anki, FSRS Helper (read) | S | none |
| Fit to my memory | Optimise parameters from own reviews. Needs `@open-spaced-repetition/binding` (native); version 6 of ts-fsrs moves to FSRS-7 and needs a newer Node, so check before upgrading | ts-fsrs (read) | M | dependency |
| Card quality check | At save: too many facts, a list to memorise, no source, an undated changing fact. Offer "split" and "overlapping blanks" | SuperMemo's 20 rules (read in part) | M | none |
| Leech help | When a card is marked, offer rewrite, split or wait, and repeat the warning at half the threshold | Anki (read) | S | none |
| Backlog split | Ready-made filtered decks: due in the last 7 days, and older | Anki (read) | S | none |
| Case-insensitive typed answers | `{{type:ci:…}}` on import; the Arabic equivalent is ignoring diacritics and hamza forms | Anki 26.11 (read) | S | none |
| Unused and missing media check | List both; keep files whose names begin with `_` | Anki (read) | S | none |
| Safety of shared decks | Anki fixed code running from shared decks in 2026. BagLib already shows cards in a sandboxed frame with a strict content policy; add tests for hostile frames, media names and local-file links | Anki releases (read) | S | none |

### 2.2 Dictionary
**BagLib today.** MDict, StarDict, BGL, Slob and Shamela readers, user order, history, prefix suggestions, AraMorph analysis, decks from words. Meaning search exists only as a three-row fallback in one reader. DSL, EPWING, Yomitan and XDXF packages were not found.

| Idea | Detail | From | Size | Gate |
|---|---|---|---|---|
| Pattern search | `؟` one letter, `*` any run, exclude or allow letters, letter count | OneLook (read) | M | none |
| Root and pattern search | "All words of the pattern فِعالة", "all words whose root has س and ل" | OneLook, affixes.org adapted | M | none |
| Meaning → word | Type a description and get headwords, across all dictionaries. Needs an index of definitions | OneLook, Datamuse (read) | M | disk space |
| Combined | `pattern:meaning` | OneLook (read) | S after the two above | none |
| Order by closeness | Exact headword first, best matches marked, then nearby ideas; also shortest, A–Z, most common | OneLook (read) | S | none |
| Dictionary groups | "Classical", "Quran", "English", each a one-press set | GoldenDict-ng (read) | S | none |
| More formats | DSL, XDXF, EPWING, Yomitan, Kobo. PyGlossary's table is the checklist; it is GPL, so run it separately or write readers | PyGlossary, GoldenDict-ng (read) | M each | none |
| Own lookup sites | `{word}` address templates per language | calibre (read) | S | online |
| Word conjugation panel | Type any form and see the verb's table; diacritics optional | Congeegator, Verbix (read) | L | data |
| Modern Arabic–English pack | Wiktionary data: 177,029 Arabic forms. Lexicoff's finished Arabic pack is 30 MB; the raw source is 2.9 GB compressed. The ready Arabic file (828 MB) is marked for removal | kaikki, Lexicoff (read) | M | download |
| Synonym rings and senses by field | Browse by meaning, not letters | Historical Thesaurus, Visuwords (read in part) | L | data |
| Word of the day, and related idioms by word | From own dictionaries and poems | Phrase Finder, Slang (read) | S | none |
| Reading sentences by form | Find examples by tense, number or position | Fraze.it (read) | L | none |

### 2.3 Reader
**BagLib today.** In-book search with whole word and Arabic normalisation; library search with AND, OR, NOT, phrases and prefixes. PDF bookmarks resolve their destinations. Marks, comments and page tools are being changed in another session now, so nothing here should start before that lands.

| Idea | Detail | From | Size | Gate |
|---|---|---|---|---|
| Preview of "Figure 3", "[12]", footnotes | Hover shows the target even when the PDF has no links; press to jump, and back | Sioyek (read) | L | none |
| Portals | Tie a paragraph to a figure or table; a small window follows as you read | Sioyek (read) | M | setting |
| Two kinds of quick marks | One letter: lowercase for this book, uppercase for the library | Sioyek (read) | S | none |
| Nearby-words search | "Two words within 60 letters", and within this chapter | calibre (read) | S | none |
| Numbered paragraphs | Every paragraph gets a number to cite and jump to, in EPUB where pages are not fixed | calibre (read) | M | none |
| Letters on links | Press a key, type the label | calibre (read) | S | none |
| Print page numbers of EPUB in header | Where the file carries them (partly present) | calibre (read) | S | none |
| All my marks in one page | One searchable HTML file, light and dark, filtered by colour | calibre, Koodo, Anx (read) | S | none |
| Marks resurfaced | A few old highlights on the dashboard each day, spaced | Candl, Lurnby (read) | S | none |
| Side-by-side translation of a whole text | Keeps paragraph alignment | Anx, LitCharts (read/search) | L | online |
| Recording tied to handwriting | Press a stroke and hear that moment | Xournal++ (read) | L | none |
| Words known, learning, new | Colour words by how well they are known while reading | Lute (memory) | L | schema |

### 2.4 Library and files
**BagLib today.** Work → Edition → Source, collections, lists, duplicates, OPDS client and server. No saved views, no watched folder, and no import of Goodreads, RIS or BibTeX files was found (BibTeX is export only).

| Idea | Detail | From | Size | Gate |
|---|---|---|---|---|
| Saved shelves | A saved set of filters, pinned in the side bar and dashboard, with its count | Kavita, calibre (read) | S | none |
| Watched folder | New files appear in an "arrivals" list; nothing moves without a yes | Kavita, Mendeley, Audiobookshelf (read) | M | none |
| File names by template | `{series:\|\|/}{series_index:0>2} - {title}`: a separator only when there is a value. Fixed list of fields; never run as code, which is the fault in AAXtoMP3 | calibre, yt-dlp (read) | M | none |
| Metadata order and locks | Inside the file, then beside it, then its name, then online; lock a field so nothing overwrites it | Kavita, Audiobookshelf (read) | M | schema for locks |
| Import | Goodreads CSV, RIS, BibTeX, calibre `metadata.db` read-only | Candl, JabRef, COPS (read) | M | none |
| Length filter | Pages, hours: short, medium, long | PDFDrive (read) | S | none |
| Uncertain dates | "About 320 AH", "before", "unknown", sorted properly | Internet Archive schema (read) | M | schema |
| Review external changes | When a file changed outside, show each difference with accept, refuse or merge | JabRef (read) | M | none |
| One metadata line per item | Format, size, pages or hours, language, year, source | audiobook catalogues (read) | S | none |

### 2.5 Lectures and audio
**BagLib today.** Local lectures, transcription, speed and progress, audiobook pairing with chapters and timed overlays, a sleep timer. No yt-dlp.

| Idea | Detail | From | Size | Gate |
|---|---|---|---|---|
| Chapter editor | Add, name, drag; from the transcript's silences; write into the file only on request | Audiobookshelf, yt-dlp (read) | M | none |
| One file or many | Merge a series into one file with chapters, or split by chapter, with resume | Audiobookshelf, AAXtoMP3 output part (read) | M | ffmpeg presence |
| Slide follows voice | A lecture moment holds both time and PDF page | my addition | M | none |
| Bring a lecture by address | yt-dlp for sites that allow it, with naming and chapters kept. It downloads, so each site's terms apply and every download asks first | yt-dlp (read) | M | dependency, download |

### 2.6 Notes and knowledge graph
| Idea | Detail | From | Size | Gate |
|---|---|---|---|---|
| Orphans and broken links | A report of notes no one links to, and links to nothing | Foam (read) | S | none |
| Grow by relation | Choose "explains" or "taught by" and expand along it only; typed links already exist | EntiTree (read; GPL, idea only) | M | none |
| One note in several places | Already possible with folders; add it to boards and pathways | Trilium (read) | S | none |
| Compare two | `note A | note B` side by side with a shared timeline | Wiki Timeline (read) | M | none |
| Draw handwritten pages | Templates, pressure, vector layer | Xournal++, Rnote (read) | L | none |
| Slides from a note | Headings become slides; HTML and PDF, presenter notes | Slidev, Marp (read/memory) | M | dependency |
| Calendar file | Export tasks as `.ics`; none today | Helium (read) | S | none |
| Focus timer | Work and rest lengths, tied to a task; pauses for prayer. None today | LionBot, StudyToolkit (read) | S | none |
| Spelling and grammar | English: Harper (Apache-2.0, offline, WebAssembly). Arabic: needs a Hunspell dictionary or LanguageTool's local Java server | Harper, LanguageTool (read) | M | dependency |

---

## 3. New features worth designing

### 3.1 Progressive hiding (memorising)
Flippity's Cloze removes words from a text step by step, with an optional word bank. For BagLib: Quran (by word, ayah, or first letters), hadith matn, poem (by hemistich), with levels, recording on the side, and the result saved as a practice attempt. Uses existing Quran, hadith and poetry words. The text itself is never changed. *Size M.*

### 3.2 One deck, many exercises
Wordwall converts one set into another exercise and says why one is unavailable ("needs five items"). Apply to any deck: match, order the ayat, sort into groups (narrator → generation, verse → metre), missing word, true or false. Results feed the same practice history. No points shop or leaderboard. *Size M.*

### 3.3 Learn path (AI, optional)
LearnHarness: **measure** where understanding ends → **plan** a small map of what must come first → **teach** by asking for a prediction before explaining → **practise** later without naming the rule, with the smallest hint that helps. It keeps readable propositions linked to their source and, on purpose, no score of the person. BagLib has the pieces: prerequisites, practice with confidence, explain-back, learning modes. Add: a plain learning record the user can read and edit, a visible cost estimate, editable prompts. It is AGPL, so ideas only. *Size L.*

### 3.4 Thematic coding
Taguette: select, choose or make a tag, `theme.sub` gives a parent that shows its children; merge tags; "backlight" greys out everything else. CATMA: overlapping and broken-up passages, two readings in two colours, stored as positions apart from the text. Output: codebook, all passages per theme, DOCX, spreadsheet and the REFI-QDA format other research programs read. It suits *tafsīr mawḍūʿī* and hadith by subject. *Size L, needs an approved field for tag parents.*

### 3.5 Scholarly layer
- **DOI**: Crossref returns authors, container, licence, references and citation count, with no sign-up.
- **Batch and discovery**: OpenAlex gives up to 100 records a call, references, open PDF links and marks withdrawn works. It now offers a free key; the user would request it with their own email.
- **Retraction badge**: Retraction Watch data is free and updated each working day.
- **Neighbours of one paper**: what it cites, and what cites it, at one and two steps; add to a pathway. From Citation Tree, ResearchRabbit, Inciteful.
- **Citation styles**: BagLib has three (Arabic, Chicago, APA). CSL has over 10,000. The common engine, citeproc-js, is AGPL or CPAL, so it needs a licence decision. For Arabic books the existing style remains the default.

Crossref asks automated callers for an email in the address. BagLib must not send the user's email without asking; the calls can be made without it (its effect on speed: memory). *Size M for DOI and badge; L for the map.*

### 3.6 Timelines and trees
Two or three people side by side on one line of years (Wiki Timeline), a tree grown by a chosen relation (EntiTree), and words by first recorded use (Merriam-Webster's Time Traveler, search). For BagLib: who lived together, which teachers two narrators share, which poets and scholars a ruler's reign held, all from data already installed. Uncertain dates are drawn as ranges. *Size L.*

### 3.7 Theme view of a book
LitCharts shows summary, analysis and themes side by side, with a wheel of where each theme occurs (search). BagLib can draw that from the user's own highlights and tags: chapters around, themes as colours, press to read. *Size M, after 3.4.*

### 3.8 Pace
Helium compares work done with time gone: ahead, on track, behind; a threshold the user sets; and "what do I need" for the rest. For BagLib: a book with a target date, a pathway, a Coursera course, a khatmah (which has a target date already). *Size S.*

### 3.9 Offline encyclopedia
Encyclopedia 2000 and Internet-in-a-Box ship Wikipedia as tiers (220,000 articles, 7 GB). Two routes:
1. **Slob files**, which BagLib already reads. Cheapest; find whether a recent Arabic one exists.
2. **ZIM files**. The Node binding is GPL and needs a separate Windows install; its documentation refused automated reading. Do a small trial before promising it.

Show the date of the snapshot clearly. *Size S to L, download.*

### 3.10 Source reliability
Cite Unseen marks sources by category with an explicit "unknown", and says context matters. For BagLib's clips and links: the user's own labels (primary text, edited print, scholarly, news, unknown) with their own rules, shown beside citations. No automatic verdict on scholars. *Size M.*

### 3.11 Calculation and graphs in notes
- **Lines**: mathjs (Apache-2.0): units, dates, matrices, live result beside the line, `#` comments, "copy with results". Useful extras for BagLib: zakat thresholds, Hijri dates, weights and measures (mithqāl, ṣāʿ) as user-editable units.
- **Plots**: function-plot (MIT), state saved as text, exported as SVG.
- **Algebra**: Compute Engine (MIT) solves and expands but shows no steps.
- **Diagrams**: Mermaid (MIT, memory) and markmap for a note's outline as a mind map.

Avoid GeoGebra (licence for commercial use), Desmos (online key) and GPL calculators. *Size M, dependency.*

---

## 4. Not recommended

| Idea | Why not |
|---|---|
| Points, XP, leaderboards, live study rooms, social ratings | Against "knowledge, not scores"; needs accounts and servers |
| Homework answer sites, essay samples, exam predictors | They replace the learner's work |
| Plagiarism checkers | Paid services that keep what is sent. A local comparison with the user's own sources is possible later |
| University, dorm, professor, scholarship and discount sites | No use inside a library |
| Removing DRM, bypassing paywalls or trial limits, sharing stolen courses | I did not study these as features. They bring legal and malware risk to you and to anyone you give BagLib to, and add nothing to reading or study |
| Profiles of private people (Alumnius and similar) | Collecting people's data |
| Wolfram, Desmos, Omni, Symbolab inside the app | Online and closed |
| 3D museums of Wikipedia | Attractive, but little learning for the work. "Doors" between notes are covered by the graph |

You said not to worry about legality. I kept to that for reading and for borrowing ideas, but I would not build DRM or paywall bypassing.

---

## 5. Every link

**R** read · **P** read in part or thin · **S** from search results · **X** could not be read (refused, down, or empty) · **—** not opened. The last column is the verdict: the section with its idea, or none.

### Educational tools
| Link | | Verdict |
|---|---|---|
| nanoHUB | R | Typed, citable resources; none needed |
| FMHY notes, whiteboards, grammar | P | 2.6 |
| FMHY presentations, data visualisation | R | 2.6 slides; 3.11 diagrams |
| FreeForStudent | R | None |
| StudentBeans, Student Offers, temp .edu mail, dorm review document | — | None: deals, mail and reviews |
| eduVPN, BachelorStudies, Niche, TheUniGuide, Top Universities | X | None expected |
| Alumnius, RateMyDorm, RateMyProfessor | R/P | None |
| ExpertFile, ExpertiseFinder | R | None |
| Scholarship Roar, Extracurriculars, snow.day | R/P | None |
| Talem | X | None |
| Wordwall | R | 3.2 |
| Internet-in-a-Box | R | 3.9 |
| MassiveMark | R | AI answers to clean Word; BagLib exports Word already. Check Markdown tables and formulas |

### Study tools
| Link | | Verdict |
|---|---|---|
| StudyLion, Studyn, Study Together | R / R / — | Focus timer and weekly totals only (2.6) |
| StudyKit (studykit.app) | X | — |
| Studocu and its downloader | R / — | None; the downloader bypasses limits |
| Knowt | R | Mixed files into one set; BagLib's book questions cover most of it |
| Quizlet | S | 3.2; explaining a wrong answer, then new examples |
| Blooket | X | — |
| Shmoop | P | Quote index per work (3.7) |
| Bitesize, SparkNotes | X / S | 3.7 |
| OpenSyllabus | R | "Often assigned together": weak without its data |
| Coursicle | P | None |
| Helium | R | 3.8, calendar file |
| Driftly, Graded, GradesCalculator | R | Weighted groups and scales, only if grades are wanted |
| StudyKit (studytoolkit) | R | Past-paper timer with a warning: small addition to practice |
| Schoolhouse | R | None |
| MammothMemory | R | Picture mnemonic on a card: pictures exist; add a "mnemonic" field idea to 2.1 |
| Cheatography | R | One-page summary sheet from a note as a printable: small idea |
| GradesFixer | P | None |
| LearnedEasy | P | Page-keyed summaries; partly present |
| LearnHarness | R | 3.3 |
| Numerade videos, Brainly | — / X | None |
| StudyStream, Yeolpumta | P | None |
| Space Finder | R | None |
| Modern Classroom, Better Canvas | R | None |

### Research tools
| Link | | Verdict |
|---|---|---|
| Awesome Research, Scolary, KausalFlow | P / P / R | Directories; weekly link check is a good habit for BagLib's site list |
| FMHY documents, papers, paper chatbots | P | 3.5 |
| Zotero | R | Note from marks, reflowed reading, conflict windows: mostly present; search levels and "is empty" conditions for 2.4 |
| Mendeley | P | Watched folder (2.4) |
| JabRef | R | 2.4 external changes, import |
| Wolfram Alpha | P | None |
| RefSeek, MERLOT | P | None |
| Paper Trails | P | None |
| ResearchRabbit | R | 3.5 |
| Lurnby | P | 2.3 resurfacing |
| Co-STORM / STORM | X site, R code page | Named stages that can be re-run: good for long AI and import jobs |
| OpenRefine | R | Bulk metadata cleaning with preview, history and grouped spellings: strong idea for authors and publishers |
| Foam | R | 2.6 orphans |
| Scrible | P | None new |
| CATMA | R | 3.4 |
| GROBID | R | Good, but a Java server; only for many papers |
| General Index | R | 37.6 GB; none |
| Papertag | X | — |
| Taguette | R | 3.4 |
| Inciteful | S | 3.5 |
| Publish or Perish | R | None |
| Citation Tree | R | 3.5 |
| MyBib, CiteMaker, Formatically, BibGuru, CiteFast, Cite This For Me, CitationMachine | R | Completeness mark for a reference ("missing: year"): small, good |
| ZoteroBib, Scribbr | X | — |
| PlagiarismDetector, Duplichecker | R / X | None |

### Flashcards
| Link | | Verdict |
|---|---|---|
| Anki, its manual and releases | R | 2.1 |
| Anki add-ons, decks | X / — | — |
| Anki resources | R | An index only |
| AnkiDroid, AnkiWeb | R / — | Auto-show answer after a time |
| StudyCraft | R | None new |
| StudyLib | X | — |
| Flippity | R | 3.1 |
| RevisionDojo | X | The site asks AI agents to register and send details of the computer and task; I did not |
| Flashka | R | "Critical" cards, exam load: present or in 2.1 |
| NoteKnight, Flashcard Machine, Gizmo | R / R / P | Printed cards, six to a page: small |
| RemNote | P | None new |

### Calculators
| Link | | Verdict |
|---|---|---|
| WolframAlpha, Omni, PlanetCalc, vCalc, MatrixCalc | P/R | Interface ideas only |
| OpenCalc, NerdCalci, yetCalc, microMathematics | R | 3.11 line syntax |
| GeoGebra, Desmos | R/P | 3.11: avoid |
| Rink, OnlineConversion, Frink, ConvertAll | R / — / P / R | Units as an editable text file (3.11) |
| Converter Pro | — | None |
| CEmu, TI 84, CalcPlex | R | None |
| TICalc, arTIfiCE | — | None |
| numbr.dev, Math Notepad, Numla | P / P / X | 3.11 |
| Aqua Calc, Tiger Algebra | X | — |
| Qalculate, Kalker, SpeedCrunch, Numbat, QwikTape, Learnbin, Maxima | R/P | Ideas only |
| MathDF, Symbolab | R / X | None |
| PhotoMath, Mathway | — | None: solves for the learner |

### Dictionaries and thesauri
| Link | | Verdict |
|---|---|---|
| OneLook and its thesaurus | R | 2.2, the strongest here |
| Wiktionary | R | Data through kaikki (2.2) |
| Merriam-Webster, Time Traveler | X / S | 3.6 |
| GoldenDict-ng | R | 2.2 |
| NGrams | R | No Arabic corpus. BagLib's poetry and hadith could give its own use-over-time graph |
| Netspeak | X | — |
| UrbanDictionary, the Piracy Glossary, OED bypass | — | None |
| Slangit | R | None |
| Lexicoff, Congeegator, Verbix | R | 2.2 |
| Wordnik | R | None |
| OED, Cambridge, Collins, PowerThesaurus | — / X / X / X | — |
| Ozdic | R | Collocations: which words come together, from the user's own Arabic texts. Good, L |
| Moby, Historical Thesaurus | R | 2.2 |
| Phrases.org | R | 2.2 |
| EtymOnline, Lexipedia | X | — |
| StarlingDB, VisuWords | P | 2.2 |
| Phrontistery, Eunoia, Affixes, Devil's Dictionary, Feeels | R | Small ideas |
| Fraze.it | R | 2.2 |
| WordSafety | — | None |
| PyGlossary, DSL converter | R | 2.2 |

### Encyclopedias and Wikipedia tools
| Link | | Verdict |
|---|---|---|
| List of encyclopedias | R | Keep licence, access and status for every source BagLib installs |
| Wikipedia lists | P | None |
| Simple Wikipedia | R | None |
| Encyclopedia 2000 | R | 3.9 |
| Omniglot, namuwiki, Britannica, EverybodyWiki, Citizendium, Infoplease | X | — |
| Encyclopedia.com, New World, Wikitia, Refdesk, HandWiki | R | None |
| Wiki Portals, HatNote, Compend | R/P | None new |
| Reversepedia | P | Backlinks: present |
| Wikigraph, Substance | X | — |
| wik, CDPedia | R | Snapshot date and choice of size (3.9) |
| URL Shortener, WikiNearby | R/P | None |
| Cite Unseen | R | 3.10 |
| EntiTree, Wiki Timeline | R | 3.6 |
| Museum of All Things, Endless Museum | R/P | Section 4 |

### Ebooks, magazines, papers
| Link | | Verdict |
|---|---|---|
| calibre, its manual, viewer and templates | R | 2.3, 2.4 |
| BookStack | R | Reusing a block in many notes: present as embeds |
| Ubooquity, COPS, Calibre-Web | P / R / R | Read-only use of a calibre library (2.4) |
| Z-Library, Anna's Archive | S | Book lists: present. A map of all ISBNs is beautiful but not useful here |
| Library Genesis | X | BagLib has its own notes on it |
| PDFDrive | P | Length filter (2.4) |
| ReadAnyBook, Memory of the World, Zoboko | X | — |
| OpenChapter | R | Public-domain catalogue; a possible OPDS-like source, no API seen |
| IRC guide, Kindle guide, Apprentice Alf, DeDRM | — | Section 4 |
| Custom search engine, 1,800 open calibre servers | — | None: reading other people's private servers |
| DownMagaz | R | None |
| Other magazine sites (7) | X or — | None expected: the same kind of list |
| Sci-Hub | — | Section 4; open copies are found through OpenAlex (3.5) |
| Academic Torrents | P | None |

### Textbooks, courses, audiobooks
| Link | | Verdict |
|---|---|---|
| All IT eBooks | X | None |
| it-ebooks, forcoder, the Reddit guides | — | None |
| CourseBoat, FreeCourseSite, TutsNode | X | None |
| Other course sites (about 22) | — | Not opened: they republish paid courses, and many such sites carry malware. Nothing to learn for an interface |
| yt-dlp | R | 2.4, 2.5 |
| Booksonic | R | Stopped |
| AudioBookShelf | X site, R code page | 2.5 |
| Kavita | R | 2.3, 2.4 |
| AudioBook Bay | R | 2.4 metadata line |
| Tokybook | X | — |
| AudioBB, The Eye, ZAudioBooks | — | None |
| AAXtoMP3 | P (output naming only) | 2.4, 2.5 |

---

## 6. Limits of this review
- About fifty sites refused automated reading or were down, and I did not try to get round that. The ones that could matter are EtymOnline, Merriam-Webster, Quizlet, Kiwix, openZIM, Anki's add-on list and Audiobookshelf's guides. They can be read by hand in a browser if an idea depends on them.
- Long pages (FMHY, Frink, Desmos, the SuperMemo rules) were read in part; some details come from summaries.
- Licences marked *memory* must be checked before anything is added.
- No idea was tried in BagLib.
