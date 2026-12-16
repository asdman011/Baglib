# Notes sorting and grouping per area (KEY-705)

Status: **plan only, phase 2** (not version one). Research by Claude Code with Gemini 4 Neon (Thinking High, Search Google on), 2026-12-16. Requested by the user on 2026-12-16.

## The request

Each area of Notes sorts and groups notes in its own way, without one area's choice changing another's. There is also one choice that applies to every area.

- **Quran:** by surah (today), Makki / Madani, subject, tags.
- **Poetry:** by poet (done in KEY-703), by era (Jahili, Islamic, Umayyad, Abbasid…).
- **Library:** by author, editor, subject and similar fields.
- **Any area:** by the year a note was written ("Quran · 2025", "Quran · 2026"), so old imported notes keep their real date and don't mix with new ones.

## What BagLib already has (checked in the code)

| Need | Already there |
|---|---|
| Makki / Madani per surah | Quran reader surah list carries `revelationPlace` and `revelationOrder` (`src/shared/types/quran.ts`, `QuranPassage.surahs`). |
| Ayah subjects | The `ayah-topics` Quran resource pack with `ayahTopics`, `searchTopics` and `topics` (`src/shared/types/quran.ts`, `quran-reader.ts`). The pack is optional and has to be installed. |
| Poet era in historical order | `poets.era` in the poetry pack. `src/shared/word-history.ts` already ranks the eras (Jahili → Mukhadramun → Early Islam → Umayyad → … → Modern) with their spelling variants. |
| Poet per poem | `usePoemPoets` + `NotesFiling.poets` (KEY-703). |
| Note dates | `knowledge.created_at` / `updated_at`. Note restore keeps the saved `createdAt` (`study-notes.ts`). **Unverified:** whether every import path (Markdown, Obsidian, Word, CSV) keeps the file's original date. |
| Folder tree | `src/shared/notes-tree.ts` builds the tree from targets. Grouping is a read projection: a note is never moved. |
| Remembered UI state | The settings store (per-area choices can live there). No database change is needed for the choices themselves. |

## What others do (sources)

- **Global sort only is the classic complaint.**
  - Obsidian's core file explorer sorts the whole vault one way. Per-folder sort has been asked for since 2020 ([forum](https://forum.obsidian.md/t/per-folder-sort-settings/395)). The Custom File Explorer Sorting plugin fills the gap with a spec per folder ([repo](https://github.com/SebastianMC/obsidian-custom-sort)), and its releases list start-up races and slowdowns from patching the explorer.
  - Zotero users have asked since 2009 for each collection to remember its own sort ([thread](https://forums.zotero.org/discussion/9196/add-to-collection-on-import-plus-remember-sort-order-by-collection), checked; the thread itself does not state that sorting is global).
  - Bear users miss per-tag sort ([reddit](https://www.reddit.com/r/bearapp/comments/1b9ibcr/bear_appreciation_post_after_a_long_time_trying/)).
- **Per-folder or per-view memory is what people praise.**
  - Apple Notes has a global default plus a per-folder override for sort and "group by date" ([Apple](https://support.apple.com/en-eg/guide/iphone/ipha61270292/ios)).
  - Notion keeps group and sort per database view ([Notion](https://www.notion.com/help/boards)), but views pile up: users with 50+ views can't organise the list ([reddit](https://www.reddit.com/r/Notion/comments/qod365/grouping_in_views/)). Groups can't be sorted by size ([reddit](https://www.reddit.com/r/Notion/comments/18qlxbc/seriouslyhow_to_sort_groups_by_their_count/)).
  - Capacities groups by a date at year or month level and sorts groups by name, by size or manually ([docs](https://docs.capacities.io/reference/group-by), checked).
- **Dates on imported notes are the common trap.**
  - Obsidian's explorer uses file times, which a copy or sync overwrites ([forum](https://forum.obsidian.md/t/wrong-date-created-property/26645)).
  - Notion's "Created time" is the moment the row was added, so users keep a separate date field ([Notion guide](https://www.notion.com/help/guides/three-key-databases-for-teams-and-how-to-use-them)).
  - Zotero separates the publication date from "Date Added", which helps undo a bad bulk import ([forum](https://forums.zotero.org/discussion/107495/ruined-collection-with-imports)).
  - Bear's importers offer "keep original dates" ([Bear FAQ](https://bear.app/faq/import-your-notes/), checked).
- **Mixing real folders with saved searches confuses people.** Converting an Apple Notes folder to a Smart Folder moves its notes out ([Apple](https://support.apple.com/guide/iphone/use-smart-folders-iphc43adabc2/ios)). Calibre's tag browser cycles through 5 states per click ([manual](https://manual.calibre-ebook.com/sub_groups.html)).
- **Speed:** Dataview spikes CPU on large vaults ([issue](https://github.com/blacksmithgu/obsidian-dataview/issues/1280)), and Notion lags on large linked views ([reddit](https://www.reddit.com/r/Notion/comments/jpe0ha/do_hidden_elements_in_a_database_slow_it_down/)).
- **Islamic and poetry tools.**
  - Al-Diwan lists poets by era, and its eras overlap: Andalusian spans Umayyad to Mamluk, and Mukhadramun bridges Jahili and Early Islam ([aldiwan](https://www.aldiwan.net/poets-antiquity)).
  - Shamela orders authors by Hijri death year ([shamela](https://shamela.ws/)).
  - No Quran app was found with user-chosen grouping of personal notes. Gemini marked these "NO SOURCE FOUND", so this is unverified.
- **Data (licences, for information).**
  - Tanzil metadata gives Makki/Madani and revelation order (CC BY 3.0, [tanzil](https://tanzil.net/docs/quran_metadata)). BagLib already has these fields.
  - QSAC tags every ayah with 1–5 themes (CC BY 4.0 data, MIT scripts; LLM-assisted with human review; [repo](https://github.com/dev-ahmadbilal/quran-semantic-annotation-corpus), checked). It is an option if the installed topics pack is too thin.
  - The Quranic Arabic Corpus topic index is GPL ([licence](https://corpus.quran.com/license.jsp)).

Gemini listed 13 unsourced items, mostly how Quran apps and Calibre treat imported dates. They are kept as unverified and not relied on.

## What fits BagLib, and what doesn't

**Fits:**
- One remembered choice per area, with that area's own sensible default and a "back to default" action.
- Grouping is a projection over the existing tree code, so notes never move.
- Groups follow scholarly order (surah 1–114, revelation order, era rank, Hijri death year), not A–Z.

**Doesn't fit:**
- Notion-style unlimited saved views: too many options.
- A free query builder.
- Copying the GPL corpus or scraped poetry datasets: we already have our own packs.
- Deep nesting beyond one group plus one sub-group.

## Recommended path

**Phase 1: the choices and the "by year" group (no new data)**
1. A small "Group by" menu at the head of each area's folder list. Each area remembers its choice in the settings store under `notes.grouping.<area>`.
2. Options per area:
   - Quran: surah (default), Makki/Madani, revelation order, year.
   - Poetry: poet (default), era, year.
   - Library: book (default), author, year.
   - Sunnah, lectures and courses: their current order (default), year.
3. Era groups follow `eraRank`. Unknown eras come last.
4. A "Group all areas by year" switch. While it is on, it overrides each area's choice without erasing it; switching it off brings each area's own choice back.
5. A sort for the groups themselves: natural order, name, or number of notes.

**Phase 2: dates you can trust**
1. Check every notes import path for whether it keeps the original date. Where one doesn't, read the date from the note's front matter or from the file.
2. Let the user correct a note's "written on" date.
3. Year groups use the written date. A Hijri year option uses the app's existing Hijri calendar.
4. Possible database change: a separate `imported_at` field only if the user wants to tell imported notes apart. Otherwise none.

**Phase 3: subjects and tags**
1. Quran grouping by subject from the installed ayah-topics pack. A note with several subjects shows under each, with a small "also in N" mark.
2. Grouping by the note's own tags in every area.
3. Library grouping by editor or subject, using fields already on Work and Edition.

## Risks and how this plan avoids known failures

- **Sort resetting:** the choice is stored once per area and read on start-up, without patching any component.
- **Too many options:** a fixed short list per area, at most one group plus one sub-group.
- **Imported notes landing in today's year:** handled by Phase 2 before the "by year" group is promoted.
- **Overlapping eras and several subjects per ayah:** a note shows in each group it belongs to, with a mark so the count isn't confusing.
- **Speed:** groups are built from the notes already loaded. The tree code is pure and tested. Above ~10k notes, compute the counts in SQL.

## Decisions

1. **Decided by the user (2026-12-16):** year groups offer **both Hijri and Gregorian**, with a switch between them.
2. **Decided by the user (2026-12-16):** the "group all by year" switch lives **in Notes** (at the folder list), not in Settings.
3. **Open:** Quran subjects from the installed ayah-topics pack only, or also bundle QSAC (CC BY 4.0, a download, so it needs a yes)? Decide when Phase 3 starts.

The full research record (sources, findings per app, unsourced items) is also in the Jira task KEY-705, so it can be reviewed or reproduced at implementation time.

Database: no change is needed for Phases 1 and 3. Phase 2 may add one optional field, recorded here as the choice to make then.
