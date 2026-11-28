# quran.com study (KEY-487, KEY-488, KEY-489, KEY-490)

Agent: Claude Code, 2026-11-28. Method: hands-on use of the public site, signed out, in the desktop app's browser at 1280 px, on Al-Fatihah in Arabic and English. No code, artwork or text was copied. BagLib's version uses its own components, icons and installed packs.

## Verified: the reader

- **Top bar.** Surah picker at the start; page, juz and hizb in the middle; the view switch and a settings gear at the end. A progress line runs under the bar. Everything mirrors in Arabic.
- **Views.** Verse by verse, and Reading, which splits into Arabic and Translation. The choice is in the URL (`readingMode=verse-by-verse | arabic | translation`).
- **Surah card.** Name, short description, Listen, Info, and either an Arabic/Translation switch (Reading) or the translation picker (verse by verse).
- **Verse by verse.** For each verse:
  - reference, play and save at the start; copy, share, note and "…" at the end;
  - the Arabic, then the translation with footnote markers;
  - a row of study tabs.
- **Hovering a word.** It changes colour.
  - Reading view: a small "…" sits above it, with the word's translation beside it in English. The Arabic interface shows only "…", because its word-by-word language defaults to none.
  - Verse by verse: the word's translation shows as a chip that opens the verse window.
- **The "…" menu.** More, play from the word, save verse, take a note, repeat verse. It opens below the button and lines up with its end.
- **Verse window (More).** A centred window, 1024 px wide. From top to bottom:
  1. surah and verse pickers, previous and next, pin and compare, close;
  2. the verse's own actions;
  3. a word strip with meaning, transliteration and previous/next word;
  4. the Arabic with the chosen word coloured, then the translation;
  5. the tabs Tafsirs, Lessons, Reflections, Answers, Hadith and Related content.

  Each tab has its own URL. The tafsir tab has a font-size control, a language picker and one chip per tafsir. The window's own "…" menu holds pin and compare, advanced copy, translations, translation feedback, an embed widget and settings.
- **Settings drawer.** Three tabs, each with a live preview:
  - Arabic: script style, font, font size, reciter;
  - Translation;
  - Word by word: language, what a click does, what hovering shows, what appears under each word, font size.
- **Clipping.** Nothing was cut off at 1280 px in either language.

Not studied: signed-in features (collections, reading goals, streaks, notes sync), the phone layouts, and the Lessons, Reflections and Answers content.

## What BagLib has now (KEY-487)

| quran.com | BagLib |
| --- | --- |
| View switch | `QuranReadingModes` in the reader header, remembered in `quran.readingMode.v1` |
| Verse by verse, translation reading | `QuranVerseList` (20 verses at a time, loads while scrolling, keeps the place between views) |
| Word "…" and meaning chip | `QuranWordActions`, on the mushaf page and in verse by verse |
| Verse window | `QuranVerseWindow`: tafsir (a chip per installed tafsir), translations, word meanings, grammar, topics, similar verses, hadith, notes |
| Play from the word, repeat verse | `QuranAudioPlayer` `request`; the word start uses the recitation's segments and falls back to the start of the verse |

Differences, on purpose:
- The word card that used to open by itself after 0.8 s on a mushaf word now opens from the "…" menu, so it does not cover the page.
- A single click on a mushaf word still opens the ayah inspector, and right-click the full menu.
- The Hadith tab is a text match on the verse's opening words, and says so. BagLib has no scholarly verse-to-hadith links yet.
- Word meanings on a mushaf page appear only when the page's word equals the script's word at that position. Warsh gets no Hafs meanings.

Not done: pin and compare two verses, advanced copy, an embed widget, script and font settings with a live preview, and choosing what a click on a word does. Lessons, Reflections and Answers have no installed resource.

## MCP servers (KEY-489)

Verified:
- `https://mcp.quran.ai` answers an anonymous MCP `initialize` call over Streamable HTTP (server `quran.ai` 1.1.79).
- Its tools, as listed by the connector in this session: verse text, translations, tafsir, search in each, word morphology, concordance and paradigm, and the edition list. It returned 10 Quran text editions and 20 tafsirs.
- The server's software licence, QFGPL-1.0 (March 2026), is non-commercial copyleft. It says it does not cover the translations and tafsirs, which stay their authors' property.

Implemented (KEY-489, 2026-11-29, option C of KEY-493 chosen by the user): `services/quran/quran-online.ts`, the verse window's quran.ai tab and an optional source in the study assistant. Off by default, read-only, results in memory only.

Verified: the protocol needs `initialize`, then the `mcp-session-id` header on each call; results come as `structuredContent`; a `fetch_grounding_rules` nonce stops the rules from being repeated (about 30 KB per answer); bursts are answered with "busy".

Open: the exact rate limits, and the terms for showing each translation or tafsir inside another app.

## QUL downloads (KEY-488)

Verified without an account on `translation/193`: all eight download buttons point to `/users/sign_in`, none to a file. BagLib's bundled catalogue (546 entries) matches this.

Verified signed in (the user signed in, 2026-11-28): the buttons become `/resources/<category>/<32 hex>/download`. On `translation/193` they were the same on two loads. Without the session the same link redirects to `/users/sign_in`.

Conclusion: a shared database of these links cannot replace signing in. BagLib instead keeps the sign-in (`persist:baglib-qul`, lasting as QUL's "Remember me" allows) and reads the links from the page at download time. The earlier note that the sign-in was lost on closing is superseded.

Verified since: tafsir/507 downloaded in BagLib with the user's account and shown by the reader. Headers read on 2026-11-29: one file of each category is a small zip on `s3.us-east-1.wasabisys.com`; `recitation/957` returns a server error on QUL.

Not verified: downloads of the other categories, and whether the paths are the same for other accounts.

The QUL FAQ says resources vary in copyright status and asks people to check each resource's licence.

## Quran Foundation content APIs (KEY-493)

Source: api-docs.quran.foundation (connected-apps, developer-terms, quickstart, content-apis), 2026-11-29, read through a fetch summary. Re-read the terms before building.

- Content by scope: Quran text, translations, tafsirs, audio, hadith, metadata, answers, reflections, and qira'at. Pre-live holds only surahs 1 and 2.
- The content client secret must stay on a server; browser and mobile apps must not embed it. Desktop apps are not named (assumption: the same rule).
- Content may be kept at most 1 week unless synced through Content Sync. Recitations may be kept offline when the user asks.
- No redistribution in a public repository, package or data file. The Quran text stays unmodified, and each source is credited by name.
- No AI training; retrieval inside the app is treated separately, with verbatim quotes and labelled AI text.

Not verified: rate limits, word-by-word and script endpoints. Options and a recommendation are in KEY-493.

## Phone apps (KEY-490)

Requested by the user: before BagLib's phone version is designed, study quran.com's Android and iOS apps.
