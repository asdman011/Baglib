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
