# Feature: Shamela books as EPUBs (KEY-495)

**What it does.** Library → More → *Open Library & RSS* → *Al-Maktaba al-Shamela*: a table of all 8,598 Shamela books, searched by title, author or number, filtered by section. One click takes one book, makes an EPUB, saves it in Downloads and adds it to the library. *Save the table (CSV)* writes every name with its links.

## Verified findings (2026-11-29)
- `MoMonir/shamela_books_text_full`, revision `d1f17336f89195f29f2cdebb4157e3c6bd6a8c26`: public, declared Apache-2.0, 7,552,019 rows (pages), 8,538 books, 40 Parquet files, 7.8 GB. A row is a page: volume, page, text, notes, book number.
- Book numbers are Shamela's. The user's Shamela lists 8,598 books: all 8,538 are there, 60 newer ones have no text in the dataset.
- Each book is one unbroken run of rows (8,538 runs, none split), so it lies in a few neighbouring data pages.
- The dataset holds no single file for one book. Its row service refuses rows in its largest blocks (HTTP 422, at least 81 books) and limits repeated requests (429), so the app does not use it.
- Headings are marked by two zero-width non-joiners with a space between; the **end** of a heading is not marked. Nothing is guessed: a new paragraph starts there, and the contents show its first words.
- The first row is a card in which every line repeats the rest of the card; fields are cut where the next line begins.

## How it works
- `scripts/shamela-catalogue/build.py` writes `assets/shamela/catalogue.json.gz` (393 KB, no book text): names, authors and sections from `master.db` (copied, read only), the rows of each book, and the place of the 8,172 text and note pages in the files.
- `shamela-books.service.ts` asks for the byte ranges of one book at the fixed revision (4 MB pieces, 4 at once, 5 tries), decodes them (`parquet-pages.ts`: Snappy, plain and dictionary text; no dependency) and refuses the book unless every row carries its number.
- `shamela-epub.ts`: RTL EPUB 3 with NCX, volumes and headings in the contents (first heading of each file only above 5,000), printed pages as `[ج 1 ص 7]` and a page list, notes after their page. Text is kept as it is; only control characters XML cannot hold are dropped. The dataset's own number before a note that has a printed number in brackets is dropped.
- Size of one download: median 1.6 MB, 90% under 3.9 MB, largest 107.7 MB (10 books over 30 MB).
- Sent to Hugging Face: the file name and byte range. Nothing about the user.

## Limits
- The text is the dataset's (June 2025); check the printed edition before quoting. Paragraphs inside a page are often joined in the dataset.
- A newer dataset version needs the catalogue built again. If this revision is removed, downloads say the source no longer matches.
- The 60 newest books are listed without a download.
