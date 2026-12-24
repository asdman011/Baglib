# Quran screen redesign (KEY-814)

Planned and built 2026-12-24, Claude Code. The user saw a drawing and a plan, corrected it, and approved it the same day.

## What was wrong, and why (verified in the code and live)

| Problem | Cause |
| --- | --- |
| The selection looked like patches | Every word filled its own half-transparent box. The boxes overlap, so the overlaps were darker |
| "Please install…" and "Loading local resources…" between pages | The page on screen was dropped before the next one was fetched, and "no page" was read as "nothing installed" |
| Several windows with the same content | Ayah inspector, study panel and verse window each showed the ayah, its tafsir and its notes |
| The wird rested on Fridays, and did not know the khatmahs | Two separate systems, with their settings in different places |

## Decisions of the user

- Remove the ayah inspector, the bookmarks bar, the Zen button and the side note (from every screen). Keep Ctrl+Shift+N.
- Focus mode (the new name of Zen) stands at the top of the notifications. Prayer and dhikr notices leave after a whole day.
- Hafs is the default everywhere, and the release ships only Hafs. With one recitation installed it is just "Hafs".
- The Quran is read every day: no days off in the wird.
- The wird's button asks whether today's wird is finished ("Yes" or "Keep reading") and says so when it is.
- One options menu in place of "Reading options" and "More".

## From the briefs

- Brief 001: a daily portion that adjusts itself. Built: what is left is spread over the days left.
- Brief 052: keep fixed pages, never a reflowing scroll, since readers remember where on the page an ayah is. So the strip moves whole pages sideways. A choice of printed Mushaf (13, 15 or 16 lines) stays for later.
- Brief 091: tie a reminder to an event such as a prayer. Built: after Fajr, or after each prayer until its share is read. A habit strength line stays for later.
- Brief 018: guided reflection on an ayah. Later.

## How it works

- `quran-regions.ts` finds the lines of a page from its words, gives each line the room up to its neighbours, and draws what is marked as one outline under the text. Selection, highlights, bookmarks, recitation, themes and hover all use it.
- `QuranMushafStrip.tsx` holds the pages on one scrolling strip, right to left in both languages. Five pages exist at a time; `useMushafPages.ts` fetches them ahead and keeps fourteen. The page being read is the only one that can be used.
- `QuranVerseWindow.tsx` is the one window about an ayah. It stands beside the page and does not block it.
- `quran-books.ts` offers any installed tafsir, translation or word meanings under the ayahs. A tafsir is fetched when its ayah comes near, four at a time.
- The daily wird is a khatmah plan marked `daily` (setting `quran.khatmah.v1`; no database change). `wirdShare` ends the day where a manzil (7 days), a juz (30) or a hizb (60) ends while the reader is on time, and otherwise at the nearest quarter of a hizb. The boundaries are in `quran-divisions.ts`, taken from the QUL metadata and checked against its juz, hizb and manzil tables.
- Someone who had only the old wird settings keeps them until a wird is set on the new button.

The seven manzils are the division known by "فمي بشوق". Attribution of a fixed division to the Companions rests on a narration whose grading differs, so the app names the division and makes no claim about it.

## Limits

- Reminders come only while Baglib is open.
- A page counts by itself after twenty seconds on screen with the window in use. Otherwise "Yes" marks the day.
- Older live scripts written for the removed parts (`quran-views-live`, `quran-reader-live`, `quran-word-live`, `tafsir-compare-live`, `companion` parts of others) no longer match the screen. Use `scripts/first-book-live/main.cjs guides=quran,wird,quranmore`.

# Second round (KEY-817)

Built 2026-12-24 and 25 from the user's list of 25 points, which replaced the earlier requests about the screen. The page marks and the floating bar follow a drawing the user had approved.

## What was found first

| Question | Finding |
| --- | --- |
| Why a saved ayah was missing from the notes log | Saving wrote a note with nothing but a link, tagged "bookmark". It stood among the notes of its surah, nearly empty, and the lists never knew of it |
| Where the notes log differed between sections | A saved ayah was a note; a saved hadith or poem was only in the Lists tab; a book's lists only there too. Poem bookmarks and quotes are kept by the poetry reader and still show only there |
| Whether there was an Arabic book of uncommon words | Two in the QUL catalogue, neither installed: al-Muyassar fi al-Gharib (tafsir/519) and as-Siraj (tafsir/250). The user chose the first |
| The odd outline in the middle of a line | The pause sign over بَشَرٞ (3:47) stands so high that it was counted as part of the line above |
| A word's meaning on the wrong word | The drawn Mushaf counts "wa" and pause signs as words, the text does not. Meanings, word notes and the word being recited were one or more words off in the Mushaf |
| A greyed page after a far jump | The browser snapped to the nearest page that was on the strip before the page asked for was there |

## How it works

- **One menu:** `quran-ayah-menu.tsx` is the list, `useAyahActions.tsx` does the work. The Mushaf, Verse by verse and the word's button all use them. Gone from the menu: "Copy with reference" (the same as Copy), and Tafsir, Translation and the study tools (all under "More about this ayah"). Under "More actions": copy without diacritics, share, link to a note, cards, explain back, AI, manuscript, word card.
- **Words:** `mushafPage` gives each drawn word its `position` in the text (`quran-word-align.ts`), by its letters. Checked on 151 pages: 19,218 of 19,218. Stored highlights still count drawn words, as before; Verse by verse converts them.
- **Word meanings:** `quran-gharib.ts` parts al-Muyassar into words. 11,344 of its 11,359 entries land on their word; the other 15 name words that are not in their ayah, and nothing is shown for them. The file is `repos/Quran/QUL Developer Resources/2-Tafsir/al-muyassar-fi-al-gharib.db.zip` (454 KB, not committed, packed by the installer with the other QUL files). QUL lists it as "permission required, King Fahd Complex". Rights: cleared by the user (2026-12-24).
- **Notes on a word** use the target `quran:hafs:3:52#w4`. Everything that reads a note's ayah still does.
- **Lists:** saved ayahs are items of the personal lists. Ayahs saved the old way are put in Starred once (setting `quran.saved-in-lists.v1`). Their notes stay until the ayah leaves its last list; then they go to the trash. The notes log has a Lists folder in every section (`SectionLists.tsx`, `withSectionLists`).
- **Bookmarks** are in the setting `quran.bookmarks.v1`; a khatmah's follows its first unread page. No database change.
- **Reciting:** `quran-recite.ts` holds the rules, `useRecitation.ts` plays, `QuranAudioPlayer.tsx` shows. The player has a row of its own under the text.
- **The bar** has a strip of its own at the side of the text (`QuranMarksBar.tsx`), so it cannot cover anything. Its list opens as a column, and as a drawer when the reading area is under 900 pixels.
- **Subjects** come from QUL's topics dataset (CC BY 4.0), which QUL compiled from the Quranic Arabic Corpus, The Clear Quran, Quran Index and the works of Wasi Zaidi and Anwar Zehra Zaidi. The screen says so.

## Limits

- Checked with mouse and keyboard; not on a touch screen.
- In a window under about 1,000 pixels the window about an ayah lies over part of the page, as before.
- Live check: `npx electron scripts/first-book-live/main.cjs en guides=marks` (and `ar dark`).
