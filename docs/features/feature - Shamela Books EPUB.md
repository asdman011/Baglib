# Feature: Shamela books as EPUBs (KEY-495)

**What it does.** Library → More → *Open Library & RSS* → *Al-Maktaba al-Shamela*: a table of all 8,598 Shamela books, searched by title, author or number, filtered by section. One click takes one book, from the user's own Shamela when it is there, makes an EPUB, saves it in Downloads and adds it to the library. *Save the table (CSV)* writes every name with its links.

## Verified findings (2026-11-29)
- `MoMonir/shamela_books_text_full`, revision `d1f17336f89195f29f2cdebb4157e3c6bd6a8c26`: public, declared Apache-2.0, 7,552,019 rows (pages), 8,538 books, 40 Parquet files, 7.8 GB. A row is a page: volume, page, text, notes, book number.
- Book numbers are Shamela's. The user's Shamela lists 8,598 books: all 8,538 are there, 60 newer ones have no text in the dataset.
- Each book is one unbroken run of rows (8,538 runs, none split), so it lies in a few neighbouring data pages.
- The dataset holds no single file for one book. Its row service refuses rows in its largest blocks (HTTP 422, at least 81 books) and limits repeated requests (429), so the app does not use it.
- Headings are marked by two zero-width non-joiners with a space between; the **end** of a heading is not marked. Nothing is guessed: a new paragraph starts there, and the contents show its first words.
- The first row is a card in which every line repeats the rest of the card; fields are cut where the next line begins.

## Shamela 4 itself (2026-11-29, REA and the running program)

Verified with REA (shipped bytecode constants of `textmanager.pyc`; nothing executed or decompiled) and checked on screen against real pages:
- The program is Python 3.7 with Qt. `database/book/NNN/<id>.db` holds `page (id, part, page, number)` and the nested contents `title (id, page, parent)`; some books have `alias` (pages of another book printed with it). The text is in Lucene stores: `page` (`body`, `foot`), `title` (`body`), `book` (`body_store`, the card). `master.db` names a book's note groups in `meta_data.shorts`.
- Display: `\r` ends a paragraph; `<span data-type="title" id=toc-N>` is a heading; narrator links and hadith marks are hidden, their words stay; `(¬1)` is raised in the text and level in the notes; `⦗41⦘` shows as `⦗ص: 41⦘`; a line of tatweel, `===` or `___` is a rule (verse above, commentary below); `<s1>` is the name of a note group; `,` and `...` become `،` and `…`.
- Notes stand under a rule; with no body they are the page.
- Shamela hides text in angle brackets (`<أ، خ، م>` in the Muwatta's narrators) because it takes it for a mark. BagLib shows it.
- Its update service uses a key built into the program. BagLib does not use it, and does not read `S1.db`.

The dataset against Shamela's own text, in the same 11 books: the same pages in the same order, but paragraph breaks lost everywhere, note numbers after the first dropped, digits made Latin, signs written out, and in several books notes joined to the body.

Assumption: the stored form stays as in this Shamela (Lucene 9/10 stores). Another form is refused, not guessed.

## How it works
- **A book that is in the user's Shamela** (`shamela-local.ts`, read only, no network) is taken from it: every page, heading, note, nested contents and the card. A half-finished download there is refused.
- **Any other book** comes from the dataset, marked *Simplified text*: the same pages, Arabic digits and note numbers put back where the page itself shows the number; paragraph breaks and heading ends cannot be recovered. The panel offers *Open Shamela*, and notices a book downloaded there when the user comes back.
- `shamela-markup.ts` turns a page into paragraphs, headings (`h3`/`b`), raised numbers, a rule and small notes. Signs U+FD40 to U+FD4F (`﵁` and others) are written out, because BagLib's reading font lacks them.
- `shamela-epub.ts`: one `<section data-printed-page="ج ١ ص ١١٣">` per printed page, 40 to a file, nested contents, page list.
- The reader (`epub-paginator.ts`) shows such a section as one page, whatever its length, with its printed page in the footer. Other EPUBs are unchanged.
- Found on the way and fixed for every EPUB: a Quran bracket closed in another paragraph, or inside an attribute, made a chapter invalid and it was not shown (`typography.ts`).
- `scripts/shamela-catalogue/build.py` writes `assets/shamela/catalogue.json` (1.4 MB of plain JSON, no book text). The dataset is read by byte ranges at one fixed revision (`shamela-books.service.ts`, `parquet-pages.ts`) and every row is checked.

## Verified
- All 159,253 pages of the 97 books in the user's Shamela: every letter kept, all markup well formed.
- In BagLib, ar and en, against the same pages in Shamela: 1034 p. 11, 28107 5/1328 and 6/33, 6907 1/5, 22669 7/66, 1681 1/6, and the nested contents of 28107 and 1681. Al-Bukhari (11,208 pages) is made in 4 to 5 s and opens in 2.4 s; Siyar (9,721) opens in 4.9 s.

## Limits
- 8,441 books are not in this user's Shamela and come as simplified text.
- Colours (red marks, blue narrators) are not copied. Narrator pages, hadith services and images are not carried over.
- The simplified text is the dataset's (June 2025); check the printed edition before quoting.
