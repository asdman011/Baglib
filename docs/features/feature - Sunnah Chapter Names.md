# Sunnah chapter names

Done on 2026-11-05 by Claude Code, at the user's request to fill missing Sunnah pieces and chapter names from the archived datasets or from online. The user approved the downloads below and asked for the merged database to be patched in place, with a backup in the archive folder.

## What was missing

Measured in `tools/hadith-alignment/data/output/sunnah_merged_quranlab_v1.sqlite` before the patch. Empty values include the literal `nan`.

| Book | Rows | Problem |
|---|---:|---|
| Sunan al-Darimi | 3,562 | Only 4 chapter groups. 674 rows had no kitab, and kitabs 1, 2 and 16 held rows from about 20 other kitabs. No English. |
| Muwatta Malik | 1,832 | No English kitab names. |
| Musnad Ahmad | 28,129 | Chapters follow the Arnaut edition's volumes; about 40 are the title page «مسند الإمام أحمد بن حنبل (». Small groups of junk records numbered 1–164 come from front matter. No sections, no English. |
| Ibn Majah | 4,402 | 3,691 rows without a bab name. |
| Tirmidhi | 4,209 | 1,525 without a bab name. |
| Bukhari | 7,345 | 833 without a bab name. Many of these are bare «باب» headings in the book itself. |
| Nasai | 5,680 | 593 without a bab name. |
| Muslim | 7,314 | 113 without a bab name. |

## Archives checked first

None of them had the missing names:

- **LK-Hadith-Corpus.** The archived copy in `_archive_datasets/LK-Hadith-Corpus` has `nan` in the same rows: 3,691 in Ibn Majah, 1,525 in Tirmidhi and 832 in Bukhari. The gap comes from the corpus.
- **QuranLab snapshot.** No chapter or bab names; only book numbers.
- **Open-Hadith-Data.** Text only.
- **Sunnah.com website archive.** Only sample data: 11 Bukhari books.
- **Shamela page cache.** The cache the merged database was built from is no longer on disk.

## Sources downloaded

Both are stored read-only under `D:\Ammar\Projects\Baglib\_archive_datasets\online-2026-11-05\`.

- **`hadith-json-v1.2.0/`**, from AhmedBaset/hadith-json at tag v1.2.0, scraped from sunnah.com. The repository has no licence file; the user confirmed dataset rights.

    | File | Bytes | SHA-256 starts |
    |---|---:|---|
    | darimi.json | 3,054,859 | 45ec3ac9 |
    | malik.json | 3,266,656 | cce1c43c |
    | ahmed.json | 2,377,018 | d889aedc |

- **`shamela-toc/`**, Shamela book pages for Darimi (21795), Ibn Majah (1198) and Ahmad (25794). It also holds the 25 Darimi kitab start pages, about 1.1 MB in total. `21795-kitab-starts.json` lists each kitab with its Shamela page id and printed page.

## What was filled

`tools/hadith-alignment/patch_chapter_names.py` does a dry run by default and needs `--apply` to write.

- **Darimi: the Muqaddima plus 23 kitabs, Arabic from Shamela.**
    - Each row goes to the kitab whose printed start page is at or before the row's `Shamela_Page`. The edition numbers pages continuously across its four volumes.
    - The 148 rows without a page use the hadith-number range of the paged rows. Hadith 674 falls where two ranges overlap, so it takes the kitab of both neighbouring rows.
    - 2,539 rows changed and none were left unresolved. A misnumbered «672» on page 532 correctly goes to Taharah.
    - The vocalized titles already present for kitabs 1, 2 and 16 are kept. «أبواب العيدين» is listed beside the kitabs in Shamela but stays inside kitab 2.
    - Darimi has no English kitab names in any source checked, so English stays empty and the reader shows the Arabic.
- **Muwatta: all 61 English kitab names from hadith-json.**
    - They are matched by number after checking the Arabic title.
    - One title differs: sunnah.com calls book 45 «Madina», while ours reads «كتاب الجامع». The sunnah.com English is used as given.
- **Provenance.** Every changed row gets a `field_provenance_json` block with its source, record and method. `source_registry` gains `shamela-toc:21795` and `hadith-json:malik`, and `merge_metadata.chapter_names_patch` records the counts.
- **Search index.** The full-text index is updated for Darimi's new chapter names.

## Backup

`_archive_datasets/sunnah-backups/sunnah_merged_quranlab_v1.before-2026-11-05-names.sqlite`, SHA-256 `8e42c68db36b8c185d46811e123cefbeeac3777d04207f6065c48f35922e9d3f`, the same as the database before the patch. To roll back, copy it over `tools/hadith-alignment/data/output/sunnah_merged_quranlab_v1.sqlite`.

## Verification

- **Database checks:** SQLite integrity_check returns `ok`, and foreign_key_check finds no violations. All 3,562 Darimi rows are still present. Searching the chapter field for «الأشربة» finds 48 rows, which is that kitab's size.
- **Tests:** `tests/test_patch_chapter_names.py` has three tests covering kitab parsing, page-over-number assignment, the neighbour rule, and a dry run that writes nothing. The alignment tool's full suite passes, 147 tests.
- **Live check:** `scripts/sunnah-names-live` ran on a throwaway profile with the real main process, preload and dev renderer. Results are in `.baglib-data/sunnah-names-live-vhNf1Q`.
    - **Arabic RTL:** Darimi lists 24 chapters from المقدمة to فضائل القرآن.
    - **English LTR:** the Muwatta lists "The Times of Prayer", "Purity", "Prayer" and the rest.
    - **Screenshots:** inspected for both.

## Second pass: Shamela page text — 2026-11-05

The user supplied a Hugging Face token and approved downloading the nine books from `mhaamh19/shamela_books_text_full`, at revision `ca46969f02a2e310d50f486472e47504f1d49b89`.

- **How it was downloaded.** Only each book's row groups were read; the 7.9 GB dataset was not downloaded whole. Sizes were read from Parquet footers first.
- **Ahmad was confirmed separately.** It was the only book over 5 MB, about 25 MB to download, so the user approved it separately.
- **Where it is stored.** `_archive_datasets/online-2026-11-05/shamela-pages/` holds one file per book, with SHA-256 hashes in `manifest.json`:

    | Book | Shamela id | Pages | Stored |
    |---|---|---:|---:|
    | Bukhari | 1681 | 11,218 | 2.1 MB |
    | Muslim | 1727 | 7,499 | 2.2 MB |
    | Abu Dawud | 1726 | 7,211 | 1.2 MB |
    | Tirmidhi | 1435 | 6,468 | 1.2 MB |
    | Nasai | 829 | 8,323 | 1.1 MB |
    | Ibn Majah | 1198 | 5,912 | 0.8 MB |
    | Muwatta | 1699 | 2,645 | 0.5 MB |
    | Darimi | 21795 | 4,844 | 0.7 MB |
    | Ahmad | 25794 | 23,384 | 14.0 MB |

- **The token** was passed only as an environment variable and is not stored in any file.

### Bab names: `patch_bab_names.py` and `src/shamela_bab_match.py`

Hadith numbers differ between these editions and the corpus; for example, Ibn Majah's Taharah starts at 267 in Shamela. So rows are matched by text: rare five-word sequences vote for a Shamela hadith, and a match needs at least 4 votes and twice the runner-up. The bab is the heading above that hadith.

Headings are recognised with zero-width marks, "(n)" numbers, «سورة …» tafsir titles, and Muslim's heading-and-hadith on one line. Only empty `Section_Arabic` values are written.

Three guards decide when a fill is skipped:

- the heading is more than 30 hadiths above the hadith;
- an unrecognised standalone line sits between the heading and the hadith, because some Bukhari babs have no «باب», such as «قَوْلُ اللهِ تَعَالَى {...}»;
- the hadith is in Bukhari's Kitab al-Tafsir, where later surahs are headed only by their opening words.

Results:

| Book | Missing before | Filled | Missing after | Estimated error |
|---|---:|---:|---:|---:|
| Ibn Majah | 3,691 | 3,412 | 279 | 1.5% |
| Tirmidhi | 1,525 | 1,196 | 329 | 1.7% |
| Bukhari | 833 | 234 | 599 | 2.9% |

- **Estimated error** is measured on rows that already had a name: matched rows whose Shamela bab shares few words with the existing one. Some of Bukhari's count is the LK corpus being off; for example, hadiths 54–55 belong under «باب ما جاء أن الأعمال بالنية».
- **Bukhari's remaining gaps:** many of Bukhari's remaining 599 are bare «باب» headings in the book itself.
- **Muslim, left out:** Shamela titles Muslim's babs on another scheme, so about 9% of comparable rows name a different bab. Only 12 fills would have mixed the two schemes.
- **Nasai, left out:** Shamela's Nasai follows a different bab order. Only 908 of 4,662 comparable rows agreed.
- **Spot checks:** 16 random fills from Bukhari and Tirmidhi were checked by hand and were right. The first version wrongly gave Bukhari 4677 and 4936 a Surat al-Ma'ida heading, and those are now excluded.

### Musnad Ahmad takhrij notes and grades: `patch_ahmad_notes.py` and `src/ahmad_notes.py`

The Ahmad rows were built from these same pages, but footnotes were attached per page, not per hadith. That left 19,959 hadiths without notes, and 6,039 of the 8,170 older notes start with the tail of the previous hadith's note («1. = …»).

- **How notes are paired.** The new parser follows each hadith's own markers «(1)», «(2)» to the matching note, and accepts both «1. text» and «(1) text» footnotes. «=» continues the previous page's last note. Index volumes after 45 are skipped.
- **Check against existing notes.** It agrees with 2,013 of 2,085 comparable existing notes. Several of the 72 differences are the old notes being wrong; for example, 1405's old note is a biography note about al-Zubayr.
- **Matching rows.** Rows are keyed by the edition's hadith number, because Ahmad repeats hadiths and text alone picks the wrong copy. Text is used only as a check: three of the first eight words must appear.
- **What was filled.** 19,339 notes, with `Arabic_Comment`, `Arabic_Tafseel`, Shamela volume and page, and the commentary fields as in the existing rows. Also 6,617 grades, using the pipeline's own `extract_standardized_hadith_grade`.
- **Not filled.** 361 rows have no note on their page, 227 failed the text check and 32 have an unreadable number.
- **Ahmad after:** 620 hadiths without notes (was 19,959) and 2,180 without grades (was 8,797).
- **No new rulings rows.** No `grading_judgments` rows were added, so the new grades show as the record's grade, not in the scholars' rulings list.
- **Darimi.** Darimi's 148 missing notes were tried with the same parser, but no rows passed the text check, so nothing was filled.

### Older Ahmad notes replaced

The user approved this on 2026-11-05, and it was run with `patch_ahmad_notes.py --replace-continuations`. Of the 6,039 older notes that began with the previous hadith's continuation («1. = …»):

- **Notes:** 5,990 were replaced by the hadith's own note, and 49 were skipped.
- **Grades read from the old text:** 1,100 were reset from the hadith's own note, with the note read line by line so a leading «(n)» or a variant-reading line does not hide the grade. For example, 19459 was ضعيف and is now صحيح, which is what its note says.
- **Grades cleared:** 68 grades were cleared because the hadith's own note states none.
- **Grades kept:** 456 grades from other sources were kept.
- **Ahmad after:** 1,596 hadiths without a grade, down from 2,180.
- **Backup:** `…before-2026-11-05-ahmad-replace.sqlite`, `3ce4642f…`.
- **Live check:** passed again (`.baglib-data/sunnah-names-live-QDHiAx`); Ahmad's group 24 has 477 of 490 hadiths graded.

### Reader fix

- **The bug.** `src/main/services/sunnah/research-corpus.ts` printed the source's literal «nan» as a section number; 6,426 rows have it.
- **The fix.** `num()` now uses the same empty-value test as titles.
- **Regression test.** Added in `tests/services/sunnah-research.test.ts`.

### Backups

All are in `_archive_datasets/sunnah-backups/`. Each one's SHA-256 matched the database at the moment it was copied.

- `…before-2026-11-05-names.sqlite`, `8e42c68d…`: the original.
- `…before-2026-11-05-babs.sqlite`, `5ec6f14e…`: after the chapter names.
- `…before-2026-11-05-ahmad-notes.sqlite`, `4defb79c…`: after the bab names.

### Verification

- **Database checks:** integrity check `ok` and no foreign-key violations after each patch.
- **Tests:**
    - The hadith tool's suite: 150 passed, including `tests/test_shamela_fill.py`.
    - The app's Sunnah tests: 19 passed.
    - `tsc` is clean, and the main process was rebuilt.
- **Live check:** `scripts/sunnah-names-live` in Arabic and English (`.baglib-data/sunnah-names-live-REhLYr`).
    - Ibn Majah's kitab 1 has 25 of 400 hadiths without a bab.
    - Tirmidhi's kitab 1 has none without a bab.
    - Ahmad's group 24 has 486 of 490 hadiths with notes and 463 with grades.
    - The bab headings show no «nan».
    - Screenshots inspected.

## Still missing

- **Bab names still missing:**
    - Nasai (593) and Muslim (113): the Shamela editions use a different bab order or titling, see above.
    - Ibn Majah 279, Tirmidhi 329 and Bukhari 599: weak matches and skipped rows.
- **49 older Ahmad notes** still start with the previous hadith's tail. They are mostly front-matter junk rows that fail the text check.
- **Musnad Ahmad chapters.** The user noted that Ahmad is arranged by Companion, so it needs no babs or chapters. Its chapter labels are still the volume title pages, and a few front-matter junk records remain. hadith-json's English for 1,359 Ahmad hadiths was downloaded but not imported, because the reader would show it without attribution.
- **English for Darimi.** None of the sources checked has an English translation of Darimi.
- **Duplicated chapter numbers.** Chapter headings show the number twice, for example «1 1 - كتاب…». This happens because stored Arabic titles start with their number, and it was there before this patch in every collection.
