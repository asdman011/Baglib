# Ideas from study and research links

Date: 2026-11-30, second round the same day. Agent: Claude Code. A research note. Ideas built since the first round, by another session, are marked **built** with their key.

**How it was made.** More than 400 page requests were made to the linked sites and their help pages, and section 5 gives the result for every link. Pages were read by helper agents and reported back; this note is written from those reports. In the second round the sites that had refused were opened in the integrated browser as an ordinary visitor, without signing in, and some documentation was read from its public source. Where a page asked to prove that the visitor is not a bot, it was not passed; another source was used. Each idea was then checked against BagLib's code with searches, so "BagLib today" states what the code holds now. A search can miss something under another name, so confirm it again when a task is written.

**What the marks mean**
- **Size**: S (about a day), M (a few days), L (a week or more).
- **Gate**: what your rules require you to approve first. *Dependency*, *download*, *schema* or *online* (asks consent before sending).
- **Evidence**: *read* (the page was read), *browser* (read in the integrated browser), *search* (from search results only), *memory* (not verified).

---

## 1. Recommended, in order

**Built since the first round:** saved shelves (KEY-517), dictionary search by shape (KEY-518), spreading of due dates with easy days (KEY-519), true retention (KEY-520), hiding words to memorise (KEY-521).

| # | Idea | Why it matters for BagLib | Size | Gate |
|---|---|---|---|---|
| 1 | **Word family and history page** (3.12) | One word: root, family, meanings, dated first use by a poet, verses, hadiths, rhymes. Every part comes from installed data | L | none |
| 2 | **Phrase search over your own corpus** (3.13) | "What word comes after X in the Quran, hadith and poetry, and how often?" No Arabic site in these lists offers it | M | none |
| 3 | **Examples with translation beside them** (3.14) | Quran and hadith translations are already aligned; nothing uses them as examples in the dictionary | M | none |
| 4 | **Memorising plan** (3.1) | The hiding window is built; the proven day plan and saved results around it are not | M | none |
| 5 | **Pace view** (3.8) | Ahead, on track or behind | S | none |
| 6 | **Meaning → word** in the dictionaries (2.2) | Shape search is built; meaning search is not | M | disk space |
| 7 | **Words you know** while reading (3.15) | Shows how hard a text is before starting, and what to learn first | L | schema |
| 8 | **Scholarly metadata by DOI**, retraction warnings (3.5) | No Crossref or OpenAlex | M | online |
| 9 | **Reference previews and portals in PDF** (2.3) | Papers and footnoted editions | L | none |
| 10 | **Timelines, teacher trees and shortest path** (3.6) | Dates, narrators and links already exist | L | none |
| 11 | **Citing a fixed text** (3.16) | Quotations stay checkable when an edition or note changes | M | possible schema |
| 12 | **Games from any deck** (3.2), **theme coding** (3.4), **learn path** (3.3), **calculation and diagrams** (3.11) | As before | M–L | see each |

My pick for the next wave is **2, 3, 4 and 5**: offline, no approval gate, and 2 and 3 become parts of 1.

---

## 2. Better versions of what BagLib already has

### 2.1 Revision (FSRS)
**BagLib at the first round.** Retention target, learning steps, burying, leeches, filtered decks and parameters per preset. `srs.ts` set `enable_fuzz: false` everywhere. Saved FSRS parameters are used, but nothing computes them from the user's reviews. Anki's "easy days" are known only to the package reader. The forecast shows due cards only.

| Idea | Detail | From | Size | Gate |
|---|---|---|---|---|
| Spread due dates (**built**, KEY-519) | FSRS Helper ranges: an interval of 3 days becomes 2–4, 7 becomes 5–9, 90 becomes 86–94; nothing under 3 days; learning cards never. `ts-fsrs` already has the option | FSRS Helper, Anki (read) | S | none |
| Easy days (**built** by weekday, KEY-519; dates off are not) | Each weekday Normal, Reduced or Minimum, plus dates off. A natural fit for Friday, Ramadan and Eid with the Hijri calendar | Anki, FSRS Helper (read) | M | setting only |
| Take a break and catch up | "Away from … to …", then spread the backlog over chosen days | FSRS Helper (read) | M | none |
| Workload forecast | Choose a retention target and see cards and minutes a day before saving. Anki now minimises workload ÷ knowledge | fsrs4anki wiki (read) | M | none |
| True retention (**built**, KEY-520) | First review per day, cards of at least one day, split at 21 days | Anki, FSRS Helper (read) | S | none |
| Fit to my memory | Optimise parameters from own reviews. Needs `@open-spaced-repetition/binding` (native); version 6 of ts-fsrs moves to FSRS-7 and needs a newer Node, so check before upgrading | ts-fsrs (read) | M | dependency |
| Card quality check | At save: too many facts, a list to memorise, no source, an undated changing fact. Offer "split" and "overlapping blanks" | SuperMemo's 20 rules (read in part) | M | none |
| Leech help | When a card is marked, offer rewrite, split or wait, and repeat the warning at half the threshold | Anki (read) | S | none |
| Backlog split | Ready-made filtered decks: due in the last 7 days, and older | Anki (read) | S | none |
| Case-insensitive typed answers | `{{type:ci:…}}` on import; the Arabic equivalent is ignoring diacritics and hamza forms | Anki 26.11 (read) | S | none |
| Unused and missing media check | List both; keep files whose names begin with `_` | Anki (read) | S | none |
| Priority and date on a card | Rule 20: mark what matters most, ask more of it, put off the rest. Rule 19: stamp facts that change with their year. Rule 13 and 17: say the same fact from two sides | SuperMemo, whole page (browser) | S | possible schema |
| When to fit parameters | Any number of reviews works now; again after the count doubles (100, 200, 400) or monthly; separate presets for unlike material | Anki FAQ (read) | S | with the dependency |
| Easiest new cards first | Put new cards in the order of how few unknown words they hold | AnkiMorphs (browser) | M | after 3.15 |
| Popular add-ons, checked | Heatmap, batch editing, stylus answers, time left, speed focus with automatic show | AnkiWeb list (browser) | S each | none |
| Safety of shared decks | Anki fixed code running from shared decks in 2026. BagLib already shows cards in a sandboxed frame with a strict content policy; add tests for hostile frames, media names and local-file links | Anki releases (read) | S | none |

### 2.2 Dictionary
**BagLib today.** MDict, StarDict, BGL, Slob and Shamela readers, user order, history, prefix suggestions, AraMorph analysis, decks from words. Meaning search exists only as a three-row fallback in one reader. DSL, EPWING, Yomitan and XDXF packages were not found.

| Idea | Detail | From | Size | Gate |
|---|---|---|---|---|
| Pattern search (**built** for `?` and `*`, KEY-518; letters and length are not) | `؟` one letter, `*` any run, exclude or allow letters, letter count | OneLook (read) | M | none |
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
| Form fields in search | `c:` `p:` `e:` before a term to say headword, reading or meaning; `-` to leave out; whole, beginning, end | MDBG (read) | S | none |
| Entry look | Part of speech, numbered senses, examples and proverbs each in its own colour; a fixed link for each headword; "less common" meanings folded; a form shows which word it is a form of ("libró: past of librar") | KBBI (read), SpanishDict, Linguee (browser) | S | none |
| Search the text of all dictionaries | Built in the background, count shown, can be switched off for a huge one | GoldenDict-ng (read) | M | disk space |
| Language rules as data | Each rule has a name, options and conditions, and a list of test words that must and must not match | Yomitan (read; GPL, idea only) | M | none |
| Recorded pronunciations by speaker and country | Forvo shows several for one Arabic word. Its reuse terms were not read, so link only | Forvo (browser) | S | online |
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
**BagLib today.** Work → Edition → Source, collections, lists, duplicates, OPDS client and server. At the first round: no saved views, no watched folder, and no import of Goodreads, RIS or BibTeX files was found (BibTeX is export only).

| Idea | Detail | From | Size | Gate |
|---|---|---|---|---|
| Saved shelves (**built**, KEY-517) | A saved set of filters, pinned in the side bar and dashboard, with its count | Kavita, calibre (read) | S | none |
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
| Where each detail came from | File name, tags inside, `desc.txt`, `reader.txt`, OPF, then online; the user sets the order; a `metadata.json` beside the item | Audiobookshelf guide (read from its source) | M | none |
| Series within a series | One item in several series with its own number, and a smaller series folded inside a larger one | Audiobookshelf guide (read) | M | possible schema |
| Lecture bundle | Video, sound only, searchable transcript, reading list and exercises as one unit; transcript search jumps to the moment | Open Yale (read) | M | none |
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
Flippity's Cloze removes words from a text step by step, with an optional word bank. For BagLib: Quran (by word, ayah, or first letters), hadith matn, poem (by hemistich), with levels, recording on the side, and the result saved as a practice attempt. Uses existing Quran, hadith and poetry words. The text itself is never changed. *Size M.* **Built in part** (KEY-521): hiding levels for the Quran, hadith and poems.

Still open, from LPCG (read from its documentation): first learning and later review are different jobs.
- **Learning**: read; repeat each line from memory; then two lines, three, up to six; stop until the next day; recite the whole and work only on the weak places; again on the third day.
- **Review**: cards that stand alone in any order, with two lines before and one to recite. BagLib's poem decks already use the previous verse as the prompt, so this can be extended to ayat and hadith with the numbers chosen by the user.
- **Voice**: record yourself and hear it after the reciter (Seedlang, browser).
- **Result** of each session saved as practice.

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

Unpaywall's address must carry the caller's email and its search closed on 18 September 2026; its own page sends people to OpenAlex (browser). Open Library allows one request a second, three when the caller is named with an email, and asks for batch search and caching (browser). Connected Papers' ordering by shared references and shared citers can be computed from OpenAlex data (browser).

Crossref asks automated callers for an email in the address. BagLib must not send the user's email without asking; the calls can be made without it (its effect on speed: memory). *Size M for DOI and badge; L for the map.*

### 3.6 Timelines and trees
Two or three people side by side on one line of years (Wiki Timeline), a tree grown by a chosen relation (EntiTree), and words by first recorded use (Merriam-Webster's Time Traveler, search). For BagLib: who lived together, which teachers two narrators share, which poets and scholars a ruler's reign held, all from data already installed. Uncertain dates are drawn as ranges. Add: **the shortest path** between two notes, two narrators or two scholars (Wikigraph, browser), a tree by importance and not only by date (Historical Tech Tree, browser), an era slider with a list that follows it (Histography, read), and **guided tours** through a large tree (OneZoom, read). *Size L.*

### 3.7 Theme view of a book
LitCharts shows summary, analysis and themes side by side, quotes sorted by theme, character or scene, timelines of characters, where each symbol appears, and a wheel of themes (browser). SparkNotes puts a plain version, quizzes and flashcards beside the same work (browser). BagLib can draw that from the user's own highlights and tags: chapters around, themes as colours, press to read. *Size M, after 3.4.*

### 3.8 Pace
Helium compares work done with time gone: ahead, on track, behind; a threshold the user sets; and "what do I need" for the rest. For BagLib: a book with a target date, a pathway, a Coursera course, a khatmah (which has a target date already). *Size S.*

### 3.9 Offline encyclopedia
Encyclopedia 2000 and Internet-in-a-Box ship Wikipedia as tiers (220,000 articles, 7 GB). Two routes:
1. **Slob files**, which BagLib already reads. Cheapest; find whether a recent Arabic one exists.
2. **ZIM files**. The Node binding and Kiwix's JavaScript reader are GPL, so a reader of our own would be needed: a header, three lists (address, title, cluster), entries, and clusters compressed with Zstandard or XZ (search). Kiwix's safe mode runs no scripts from the archive (read); BagLib should do the same. Do a small trial before promising it.

Show the date of the snapshot clearly. *Size S to L, download.*

### 3.10 Source reliability
Cite Unseen marks sources by category with an explicit "unknown", and says context matters. For BagLib's clips and links: the user's own labels (primary text, edited print, scholarly, news, unknown) with their own rules, shown beside citations. No automatic verdict on scholars. *Size M.*

### 3.11 Calculation and graphs in notes
- **Lines**: mathjs (Apache-2.0): units, dates, matrices, live result beside the line, `#` comments, "copy with results". Useful extras for BagLib: zakat thresholds, Hijri dates, weights and measures (mithqāl, ṣāʿ) as user-editable units.
- **Plots**: function-plot (MIT), state saved as text, exported as SVG.
- **Algebra**: Compute Engine (MIT) solves and expands but shows no steps.
- **Diagrams**: Mermaid (MIT, memory) and markmap for a note's outline as a mind map.

Avoid GeoGebra (licence for commercial use), Desmos (online key) and GPL calculators. *Size M, dependency.*

### 3.12 Word family and history page
Rekhta's page for کتاب (browser) is the best entry seen in either round: origin, **metre of the word**, **word family from k-t-b**, meanings, **verses with poet**, synonyms, compounds, idioms, proverbs, and **rhyming words grouped by metre**, with its sources listed. Merriam-Webster adds **first known use** and "other words of that century" (browser); Visuwords and Lexipedia draw kinds, parts, opposites (browser).
BagLib can make this for Arabic from what is installed: roots and forms (AraMorph and the dictionaries), verses by meaning and rhyme (250,000 poems), ayat and hadiths, and the **earliest poet or scholar who used the word**, by death date. Say "earliest in these sources", never "first in Arabic". *Size L.*

### 3.13 Phrase search over your own corpus
Netspeak's whole syntax, now seen (browser): `?` one word, `...` any words, `[ a b ]` compare, `#word` similar words, `{ a b c }` which order. Each answer has its count and examples. For BagLib: Quran, hadith, poetry, own books and notes; ignoring diacritics as the search does; counts by source and century. Also which words keep company (Ozdic's collocations). *Size M.*

### 3.14 Examples with translation
Linguee shows a word, then pairs of sentences from named sources marked "not reviewed" (browser). BagLib holds Arabic and English of the Quran and much hadith side by side. In the dictionary: "how translators rendered this word", grouped by rendering, each with its ayah or hadith and translator. It is a concordance, so it shows and never decides. *Size M.*

### 3.15 Words you know
Lute (read from its manual): a new word is blue; its state goes new → learning 1–5 → well known → ignored; finishing a page marks the rest known; a **root word carries its forms**, and their states can be tied together or not; terms of several words, with a sign where two overlap; a small chart on each book shows how hard its **next five pages** are, taken from a sample because the whole is slow. Language Reactor: a saved word is marked in every form everywhere (browser). AnkiMorphs: what you know is learnt from your cards (browser).
For BagLib: start from cards and look-ups already there, by lemma, for English and Arabic; never colour the Quran page by default. *Size L, schema.*

### 3.16 Citing a fixed text
The Stanford Encyclopedia (read) freezes an edition every quarter, tells readers to cite the frozen one and to check that the quotation matches it, shows "first published" and "substantive revision", and each entry has a ready citation. For BagLib: a quotation in a manuscript keeps the edition and a fingerprint of the passage; when the source changes, the quotation is marked "differs now", with both texts. For primary works: editions and translations listed under each, with "no full translation" said plainly. *Size M.*

### 3.17 Smaller ideas from the second round
- **Access and licence on every installed source**, shown to the user (awesome-math, Wikipedia's list). *S*
- **Study pack from chapters**: sections of several books and own notes in one reading path, each with its page kept (LibreTexts). Pathways nearly do this. *M*
- **Cost before starting** a large AI job, and approval of its outline (DeepTutor). Its memory is kept as plain files, each fact linked to its evidence. *S–M*
- **Search test set**: fixed questions with the passages that should be found, run at each change (DeepTutor). Useful for Arabic search. *M*
- **Start here**: ten steps in order, and "no wrong starting point" (Vietnamese Guide). Good for the first run. *S*
- **Checkpoint** after a few lessons and a larger one after a unit (Lifeprint, HowToStudyKorean). *S*
- **Session shape**: warm up, lesson, say it, review (Talk To Me In Korean). *S*
- **Colour one table by any field**: e.g. books by year, pages or progress (Ptable). *M*
- **Course record** with prerequisites, hours a week and an end date worked out (OSSU). *S, with 3.8*
- **One daily item** with archive and random (APOD): an ayah, a verse of poetry or a word from own sources. *S*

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
| Sharing a screen of strangers, pen pals, dating-like language exchange | Accounts, strangers, and no place in a local library |
| 3D museums of Wikipedia | Attractive, but little learning for the work. "Doors" between notes are covered by the graph |

You said not to worry about legality. I kept to that for reading and for borrowing ideas, but I would not build DRM or paywall bypassing.

---

## 5. Every link

**R** read · **B** read in the integrated browser · **P** read in part or thin · **S** from search results · **X** could not be read (refused, down, or empty) · **—** not opened. The last column is the verdict: the section with its idea, or none.

### Educational tools
| Link | | Verdict |
|---|---|---|
| nanoHUB | R | Typed, citable resources; none needed |
| FMHY notes, whiteboards, grammar | P | 2.6 |
| FMHY presentations, data visualisation | R | 2.6 slides; 3.11 diagrams |
| FreeForStudent | R | None |
| StudentBeans, Student Offers, temp .edu mail, dorm review document | — | None: deals, mail and reviews |
| eduVPN; BachelorStudies, Niche, TheUniGuide, Top Universities | B; X | None |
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
| StudyKit (studykit.app) | B | Study habits and "help me understand my mistake": present in practice |
| Studocu and its downloader | R / — | None; the downloader bypasses limits |
| Knowt | R | Mixed files into one set; BagLib's book questions cover most of it |
| Quizlet | B | 3.2: question kinds mixed, harder as answers are right. BagLib's mastery levels already do the second |
| Blooket | B | Game modes over one question set (3.2) |
| Shmoop | P | Quote index per work (3.7) |
| Bitesize, SparkNotes | B | 3.7; games by age: none |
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
| Numerade videos; Brainly | —; B | None |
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
| Papertag | B | Paper page linked to digital notes: a printed code per note would do it. *S* |
| Taguette | R | 3.4 |
| Inciteful | B | 3.5: start from a BibTeX file, add papers, similar ones by link prediction |
| Publish or Perish | R | None |
| Citation Tree | R | 3.5 |
| MyBib, CiteMaker, Formatically, BibGuru, CiteFast, Cite This For Me, CitationMachine | R | Completeness mark for a reference ("missing: year"): small, good |
| ZoteroBib, Scribbr | B | One box for address, ISBN, DOI, arXiv or title: do the same when adding a book |
| PlagiarismDetector, Duplichecker | R / B | None |

### Flashcards
| Link | | Verdict |
|---|---|---|
| Anki, its manual and releases | R | 2.1 |
| Anki add-ons; decks | B; — | 2.1, 3.1 |
| Anki resources | R | An index only |
| AnkiDroid, AnkiWeb | R / — | Auto-show answer after a time |
| StudyCraft | R | None new |
| StudyLib | P | None |
| Flippity | R | 3.1 |
| RevisionDojo | S | Planner that gives harder topics more time: into 3.8. The site asks AI agents to register with details of the computer, so it was not opened |
| Flashka | R | "Critical" cards, exam load: present or in 2.1 |
| NoteKnight, Flashcard Machine, Gizmo | R / R / P | Printed cards, six to a page: small |
| RemNote | B | Cards typed inside notes: `::` for a concept, `;;` for its property. A quick way to make cards in BagLib notes. *M* |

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
| Aqua Calc; Tiger Algebra | X; B | None; folded steps, "7 more steps" (3.11) |
| Qalculate, Kalker, SpeedCrunch, Numbat, QwikTape, Learnbin, Maxima | R/P | Ideas only |
| MathDF, Symbolab | R / X | None |
| PhotoMath, Mathway | — | None: solves for the learner |

### Dictionaries and thesauri
| Link | | Verdict |
|---|---|---|
| OneLook and its thesaurus | R | 2.2, the strongest here |
| Wiktionary | R | Data through kaikki (2.2) |
| Merriam-Webster, Time Traveler | B | 3.12 |
| GoldenDict-ng | R | 2.2 |
| NGrams | R | No Arabic corpus. BagLib's poetry and hadith could give its own use-over-time graph |
| Netspeak | B | 3.13 |
| UrbanDictionary, the Piracy Glossary, OED bypass | — | None |
| Slangit | R | None |
| Lexicoff, Congeegator, Verbix | R | 2.2 |
| Wordnik | R | None |
| OED, Cambridge, Collins, PowerThesaurus | — / B / X / B | Grammar pattern beside each example ("knowledge **of**"); synonyms tagged by topic |
| Ozdic | R | Collocations: which words come together, from the user's own Arabic texts. Good, L |
| Moby, Historical Thesaurus | R | 2.2 |
| Phrases.org | R | 2.2 |
| EtymOnline; Lexipedia | X; B | 3.12 |
| StarlingDB, VisuWords | P / B | 3.12 |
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
| Omniglot, namuwiki, Britannica, Infoplease; EverybodyWiki, Citizendium | B; X | Britannica: short questions at the top of an entry; none else |
| Encyclopedia.com, New World, Wikitia, Refdesk, HandWiki | R | None |
| Wiki Portals, HatNote, Compend | R/P | None new |
| Reversepedia | P | Backlinks: present |
| Wikigraph, Substance | B | 3.6 shortest path; a tuned extractor for each site |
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
| ReadAnyBook, Zoboko; Memory of the World | X; B | None; books shown by which librarian holds them |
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
| AudioBookShelf | R (code page and guides' source) | 2.5 |
| Kavita | R | 2.3, 2.4 |
| AudioBook Bay | R | 2.4 metadata line |
| Tokybook | X | — |
| AudioBB, The Eye, ZAudioBooks | — | None |
| AAXtoMP3 | P (output naming only) | 2.4, 2.5 |

### Champagne Wiki, education page (155 links)
| Link | | Verdict |
|---|---|---|
| edX, Class Central, Alison, OpenHPI, OLI, Saylor, OpenLearn | B / B / R… | Course record fields; completion rules shown (2.5, 3.17) |
| MIT OpenCourseWare, Open Yale, Gresham, Crash Course, NPTEL | R | Lecture bundle (2.5). Many are non-commercial licences |
| Khan Academy | B | Mastery levels: BagLib's are already stricter (a later recall is required) |
| OpenCulture, LearnOutLoud, Google Digital Garage | P / P / — | None |
| Course Busters, AfraTafreeh, CertCommunity, Infinite Courses, HacksNation, Online Courses Club, PimpMyMoney | — | Not opened: shared copies of paid courses (section 4) |
| Learn Anything, OSSU, Borr, P2PU, Wikiversity | R | 3.17 course record |
| DeepTutor | R | 3.3, 3.17 |
| PhET, AnimaGraffs, Information Is Beautiful, Virtual Museum guide | B / P / R / R | None |
| Stack Exchange, TED | B | None |
| Smithsonian 3D, HowStuffWorks, 360Cities | X | — |
| Matterport | — | None |
| Feynman Lectures, LibreTexts, Manim, Project Euler, OneZoom, Engineering Toolbox, iNaturalist | B / R… | 3.17 study pack; 3.6 tours; a citation ready on every page |
| 3Blue1Brown, PubChem, Radiopaedia, Space Dashboard | X or empty | — |
| WolframAlpha, Awesome Math, Ptable, ChemTube3D, KiCad, OpenRocket, FlightGear, Solar System Scope, Awesome Aerospace | R/P | 3.17 coloured table; otherwise none |
| APOD, Stellarium, NASA, NASASpaceFlight | R / — / — / — | 3.17 daily item |
| Histography, Historical Tech Tree | R / B | 3.6 |
| Stanford Encyclopedia of Philosophy | R | 3.16, the best of this page |
| Our World in Data, Worldometer | R | Source and date under every figure |
| Theoi, GodChecker, RationalWiki, CORE Econ | R / R / B / R | Person page with quoted passages and family tree: use for narrators and poets |
| Smithsonian Archives | X | — |
| Drawabox, JustinGuitar, Musicca, Instructables, TutsPlus, Character Design | B / B / R / P / R / P | "Listen to this lesson" on every page: present |
| Proko, ARRL, Lock Picking 101, Ultimate Guitar | — | None for BagLib |
| Language Transfer, Refold, Comprehensible Input Wiki, Tatsumoto | R / R / P / R | None |
| Language Reactor, Readlang, Lute manual, Yomitan, jidoujisho, AnkiMorphs | B / R… | 3.15, 2.2. Pause after each line of a lecture's subtitles and hide them until asked: *S* |
| Immersion Kit, Bunpro, Seedlang | P / B / B | Sound and picture on an example; grammar shown after a mistake |
| Forvo | B | 2.2 |
| HiNative, Tandem, Conversation Exchange, InterPals, Polyglot Club | B / R | None (section 4) |
| BBC Learning English, Many Things, EngVid, IELTS Liz, DW, 90 Day Korean, StudySpanish, TV5Monde | B / R / R / R / B / — / X / X | None |
| Pleco, MDBG, Chairman's Bao, SpanishDict, Linguee, Shabdkosh, Rekhta, Learn Sanskrit, KBBI, CantoDict | R/B | 2.2, 3.12, 3.14 |
| Tagalog.com, thai-language, Read Korean Letters, Learn Na'vi | X | — |
| HowToStudyKorean, TalkToMeInKorean, RealKana, DigMandarin, The French Tutorial, VHS, DLI Indonesian, Vietnamese Guide | R/P | 3.17 |
| Spread the Sign, ASL Dictionary, LifePrint | R | Speed beside every video |
| Toki Pona, Links from Esperanto | P | None |
| BSL Dictionary, SignSchool, Vietnamese Lessons, Urdu and Tagalog lists, French spreadsheet, Discord rooms, Google Docs | — | Not opened: more of the same kind, or chat rooms |

---

## 6. Limits of this review
- Second round: of the sites that had refused, more than thirty were read in the integrated browser. The university and school-rating sites, Talem, Symbolab, Asta, StudyLib's cards and the dead catalogue sites were not tried again or gave nothing. No signed-in account was used, and Edge was not needed (no Edge extension is connected here).
- **Not read, because the page asks the visitor to prove it is not a bot:** EtymOnline, Collins, Citizendium, Smithsonian 3D; Kiwix's catalogue and openZIM's wiki ask crawlers to stay away (their formats were read elsewhere). RevisionDojo asks AI agents to register. I do not pass such checks; you can open them in your own browser if one matters.
- **Not reachable from here:** Numla, Audiobookshelf's site, 3Blue1Brown, and several catalogue sites that are down.
- The SuperMemo rules and FMHY's education page are now read from their full text (the end of the first; FMHY's headings and learning part). Frink, Desmos, CATMA's manual and FMHY's other pages are still read in part; they only serve ideas already decided.
- Licences marked *memory* must be checked before anything is added.
- No idea was tried in BagLib by this review.
