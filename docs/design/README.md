# The designs of BagLib

This folder is the one place for every design. The design artifacts on claude.ai are private to the user, so other agents cannot open the links. Everything they show is here too: the same outline and the same pictures.

## Find a design

The user names a design by a number (`SUN-04`), by the name of a page (`sun-find-01-better`), or in words ("the search of the Sunnah"). One command finds all three and prints the paths of the pictures:

```
node docs/design/tools/design.mjs find SUN-04
```

Without the command: the letters before the number are in the table below, the outline behind them holds the words, and the outline names the pictures.

**Always look at the picture before you talk about a design or build it.** The words alone are not the design.

| What | Where | In Git |
| --- | --- | --- |
| Which designs there are, their links, states and answers | `designs.json`, and the table below | yes |
| The outline of a design: suggestions, scenarios, pages | `outlines/<key>.md` | yes |
| All suggestions that wait for the user | `suggestions.md` | yes |
| What the user decided about the look | `decisions.md` | yes |
| Colours, letters, sizes, and the rules for every screen | `DESIGN.md` in the main folder | yes |
| The parts in code: buttons, windows, menus | `DesignSystem.md` | yes |
| A picture of every page | `previews/<key>/<page>.webp`; open `previews/index.html` to see them all | **no** |
| The pages themselves, as HTML that can be edited | `canvases/<key>/<page>.dc.html` | **no** |

`previews/` and `canvases/` stay on this computer, because some pictures show pages of the user's real files. Never put them into Git, and never upload them anywhere (Jira, Confluence, a website). In a worktree they are missing: use those of the main folder, the first line of `git worktree list` (`find` does this by itself). A cloud agent has the outlines only, and says so.

## All designs

<!-- designs -->
| No. | Design | What it shows | State | Numbers | Outline | Artifact |
| --- | --- | --- | --- | --- | --- | --- |
| 00 | Map | Every area, how the user moves between them, and all suggestions that wait for an answer | kept up to date |  | [map](outlines/map.md) | [open](https://claude.ai/artifact/S79Nwv34rDwT9YD8Be6DJP) |
| 01 | Foundation | Colours, letters, buttons, windows, and the eight approved rules every screen follows | drawn; the rules are approved, the suggestions wait | FND-… (6 wait) | [foundation](outlines/foundation.md) | [open](https://claude.ai/artifact/HS5FQF8jwqkuhnbBH7LfC2) |
| 02 | Library | All books, series, lists and categories | drawn; suggestions wait | LIB-… (11 wait) | [library](outlines/library.md) | [open](https://claude.ai/artifact/Lv4hca9Dg4AtY5sLoYY6iC) |
| 03 | Add material | Links, searching online, files, the Feed; the approved drawings, and the same screens checked in the app | approved and built; new suggestions wait | ADD-… (1 wait) | [add](outlines/add.md) | [open](https://claude.ai/artifact/7R6yMCY9A6jiXSdYfHAJUC) |
| 03b | Scan and paper books | The phone as a camera, shelves, places and numbers | approved and built |  | [scan](outlines/scan.md) | [open](https://claude.ai/artifact/3jCgBB1BaKUtfwuWspK2R8) |
| 04 | Top bar, tabs and menus | The list of all places, tabs, messages, the assistant, small windows | drawn; suggestions wait | TOP-… (7 wait) | [top](outlines/top.md) | [open](https://claude.ai/artifact/RUNwdGsD8wLeoJrppEBDBh) |
| 05 | Home | What to do today, and where you left off | drawn; suggestions wait | HOM-… (3 wait) | [home](outlines/home.md) | [open](https://claude.ai/artifact/RBQ3spxRD6fe8GPyhBT78D) |
| 06 | Reader | Reading and marking PDF, EPUB and plain text | drawn; suggestions wait | RDR-… (15 wait) | [reader](outlines/reader.md) | [open](https://claude.ai/artifact/3gqSwwixgGwtiXoGY9JvFw) |
| 07 | PDF tools | Editing, organising, converting, recognising text, signing and protecting | drawn; suggestions wait | PDF-… (11 wait) | [pdf](outlines/pdf.md) | [open](https://claude.ai/artifact/MYPcXFj6A55D2prRMY2ose) |
| 08 | Quran | Reading, listening, tafsir, marks and the daily wird | drawn; suggestions wait | QRN-… (7 wait) | [quran](outlines/quran.md) | [open](https://claude.ai/artifact/4MEM6C9DoqEC4XBd4ZELjj) |
| 09 | Sunnah | Hadith collections, their explanations, search, lists and cards | drawn; suggestions wait | SUN-… (10 wait) | [sunnah](outlines/sunnah.md) | [open](https://claude.ai/artifact/K9g48TLV4QrxcQPXzp6CAY) |
| 10 | Poetry | The library of Arabic poems: finding, reading, reciting and learning them by heart | drawn; suggestions wait | BYN-… (6 wait) | [poetry](outlines/poetry.md) | [open](https://claude.ai/artifact/WQAvZy3VGx5t3PqWAB7bmN) |
| 11 | Notes | Your own words: writing, folders, finding, comments, lists, taking notes out | drawn; suggestions wait | NOT-… (18 wait) | [notes](outlines/notes.md) | [open](https://claude.ai/artifact/Krf79USCaWUnsu7TuN8VNU) |
| 12 | Review | Cards and decks: today's cards, making cards, the list of cards, options, numbers, other ways to practise | drawn; suggestions wait | REV-… (19 wait) | [review](outlines/review.md) | [open](https://claude.ai/artifact/4WoXPWwa1K7dcXtukEtC8j) |
| 13 | Lectures | Films and recordings: series, the player, what is said, notes at a moment, writing down from the sound, YouTube lists | drawn; suggestions wait | LEC-… (11 wait) | [lectures](outlines/lectures.md) | [open](https://claude.ai/artifact/HgMGJpLWoHv7mZge11vavo) |
| 14 | Pathways | A plan with its books, lectures and tasks; the sources stand beside the plan; and the same screens checked in the app | approved and built; new suggestions wait | PTH-… (11 wait) | [path](outlines/path.md) | [open](https://claude.ai/artifact/35JVCrjHrZYZhsCQUwDa4R) |
| 14b | Pathway steps | Each step, its pages or minutes, and its circle | approved and built |  | [step](outlines/step.md) | [open](https://claude.ai/artifact/TFQ3j3UPNtZiqyknZGA5HH) |
| 15 | Tasks | My Day, the lists, one task, reminders, the calendar and the small window | drawn; suggestions wait | TSK-… (2 wait) | [tasks](outlines/tasks.md) | [open](https://claude.ai/artifact/7EGs494q4Ui3Vf3R6Vx2m5) |
| 16 | Statistics | The simple view, more statistics, plans with an end date, and the reading window of the Library and Home | drawn; suggestions wait | STA-… (9 wait) | [stats](outlines/stats.md) | [open](https://claude.ai/artifact/W6YmtPHJpdsjywR5oBjuzW) |
| 17 | Feed | The sources and lists, the articles, reading one with notes and cards, adding and editing a source, rules, and what is shown when something fails | drawn; suggestions wait | FED-… (8 wait) | [feed](outlines/feed.md) | [open](https://claude.ai/artifact/18SvaYVTbD2sSjbfx3jH5p) |
| 18 | Search and dictionary | The search over everything, the large search window with books online, texts and phrases, the dictionary, and the card for one word while reading | drawn; suggestions wait | SEA-… (9 wait) | [search](outlines/search.md) | [open](https://claude.ai/artifact/DmTHzhRoaikKRbcxrQNevV) |
| 19 | Prayer and Islamic studies | The prayer times and their place, the athan and its messages, the lock at prayer, dhikr times, and the Islamic studies page with the daily wird | drawn; suggestions wait | PRA-… (7 wait) | [prayer](outlines/prayer.md) | [open](https://claude.ai/artifact/RsT5XGnnjyQdKBaGqAF4fz) |
| 20 | Settings | Every page and window of the settings: language and look, messages, space, copies, the lock, the assistant, add-ons, and what each place of BagLib lets you choose | drawn; suggestions wait | SET-… (12 wait) | [settings](outlines/settings.md) | [open](https://claude.ai/artifact/KeNVjpW8vQ3ZT5FCwqdLDF) |
| 21 | First start and tours | What someone new sees: the welcome, the first book, the first steps on Home, and the guides of the places | drawn; suggestions wait | FST-… (1 wait) | [first](outlines/first.md) | [open](https://claude.ai/artifact/LPnXH3YsSHDQWiQyNAvAfk) |
| A | Notes screen and design identity | The one bar, the one menu, the citation after a dash, and the letters; the look of the whole app comes from here | approved and built, 25 December 2026 |  | [notes-identity](outlines/notes-identity.md) | [open](https://claude.ai/artifact/Mqf21pDyzP6BLvoG2Hnbuc) |
| B | One note box, the drawn highlighter and the lectures | The same small box for notes on every screen, the drawn highlighter, and a lecture with its words beside it | approved, 25 December 2026; see its plan for what is built |  | [note-box](outlines/note-box.md) | [open](https://claude.ai/artifact/UPQZtyJXqBmXhvuLZYAJY7) |
| C | Reader layout options | Three ways to lay out the reader: toolbar, reading bar, full view | decided: the user keeps all three |  | [reader-layouts](outlines/reader-layouts.md) | [open](https://claude.ai/artifact/8z7LrSmaLkMhh9Vf92zD8h) |
| D | Pathways, first redesign | The list of pathways, a curriculum, a research pathway and starting a new one | built, then replaced in parts by 14 and 14b |  | [pathways-first](outlines/pathways-first.md) | [open](https://claude.ai/artifact/MHg4A1NsZbhvtv4T16wMtQ) |
<!-- /designs -->

## Build from a design

1. Read its outline, its plan if it has one, `decisions.md` and `DESIGN.md`. Look at the pictures in both languages.
2. Build only what is **approved**. A suggestion that waits is not a task. When the user says "LIB-03 yes", write it into `answers` in `designs.json` first: `"LIB-03": "Approved on 29 December 2026"`. Rejected suggestions are written there too, so that nobody brings them back.
3. Follow the drawing. When the code makes something else better, ask or say so; do not change it silently.
4. When it is built and checked, change the answer to `"Built on … (KEY-…)"`, run `save`, and compare the running screen with the picture.

## When the app changes

The user wants the designs to show the app as it is now, always. So every change that can be seen or felt changes its design too, in the same task, also a repair or a small one.

1. `node docs/design/tools/design.mjs touched` names the designs your changed files belong to, and `design.mjs screens <words>` gives the exact name and identifier of each screen for the line "**Screens:**" in the handoff. A screen that no design shows yet gets a page of its own: see "A new screen or feature" below.
2. Take new pictures of the screens the change really touches, **and of no others**: never a whole area for a small repair, and none at all for a change nobody can see. That is: the running app in a hidden window of the same size (most pages need 1456×939, the tool tells you), English in light colours and Arabic in dark, with made-up material in a throwaway profile.
3. `design.mjs picture <key> <page> <file.png>` puts each one in place of the old one, for example `picture sunnah sun-find-01-now new.png`. On a drawn page, change the page itself.
4. Look at the numbers on the picture and at the note beside it. A fault that is gone is no longer "Now". Write the answer into `designs.json`: `"SUN-04": "Built on 3 January 2027 (KEY-…)"`.
5. `design.mjs save <key>`, then `check`.
6. **Claude Code** sends the changed pages to the artifact, then `design.mjs done <key> <new version>`. **Antigravity, Codex and every other agent** have no connection to the artifacts and cannot change them. They must run `design.mjs tosend <key> "what changed (KEY-…, agent)"` and say in the handoff that it is still to be sent; the next Claude Code session sends it.

If new pictures are not possible in this task: `design.mjs late <key> "what changed (KEY-…)"`. The outline of that design then says at its top what it does not show yet, and `check` repeats it every time. A Claude Code session that starts work on designs clears these first.

## A new screen or feature

Whatever a user can open in BagLib has an interactive page here: a screen, a window, a menu, a new state such as "nothing here yet". For something new there is no "now" picture to replace, so make the page in the same task:

1. **Which design?** The one of its area (`design.mjs screens <words>` helps). If it fits none, add an entry to `designs.json` first, with `code`, and Claude Code makes the artifact and puts it on the map (00).
2. **Two pictures** of the running app, hidden window, made-up material: English in light colours, Arabic in dark. Take one for each state worth seeing (empty, filled, an error).
3. **The controls.** Run `docs/design/tools/controls.js` in the same window. It gives every control with its place.
4. **`docs/design/pages/<key>.json`**, a list with one entry for each screen:

   ```json
   [{ "id": "sun-own-12", "name": "Sending a hadith to a list", "does": "opens from the menu of a hadith", "task": "KEY-000",
      "en": { "picture": ".baglib-data/shots/send-en.png", "window": [1456, 939],
              "links": [{ "at": [20, 8, 90, 32], "name": "Library", "to": "library" },
                        { "at": [600, 300, 120, 36], "name": "Back", "to": "sun-read-01" },
                        { "at": [740, 300, 120, 36], "name": "Save", "say": "Keeps the hadith in the list." }] },
      "ar": { "picture": ".baglib-data/shots/send-ar.png", "window": [1456, 939], "links": [] } }]
   ```

   `to` is the identifier of a page (of this design or another one), the key of a design, or a web address. `say` is for a control that opens nothing. Every control has one of the two, in both languages (the empty list above is only to keep the example short).
5. `design.mjs page <key>` makes the pages, links them and puts them on the canvas under "New screens". It writes nothing while a picture, a language or a link is missing, and says which. Then `save <key>` and look at the pictures.
6. **The way there.** The screens that lead to the new one show its button now: take their "now" pictures again.
7. Send it, or `tosend`, as above.

The pictures stay on this computer; the words and links in `pages/` go into Git. When Claude Code draws the area anew, these pages stay.

## Change a design, or add one

1. A design that exists keeps its artifact, so that its link keeps working. Never delete or redraw a screen the user approved: mark it "built", "replaced by …" or "option not chosen".
2. Change the page in `canvases/<key>/`. The pages of the areas 01 to 21 are written by the scripts in `docs/agent-ops/design-atlas/` (on this computer only): change the script, not the page.
3. A new design gets an entry in `designs.json` (with `code`: which files of the app belong to it) and its pages in `canvases/<key>/`, with the `canvas.json` of the artifact.
4. Run `node docs/design/tools/design.mjs save <key>`. It writes the outline, the lists and the changed pictures.
5. Only Claude Code, signed in as the user, can change the artifact online. It reads the newest version first, because the user may have edited it by hand, and then writes the new `version` and `saved` into `designs.json`. Any other agent runs `design.mjs tosend <key> "what changed (KEY-…, agent)"` instead and tells the user.
6. When the user changed something online, Claude Code brings those pages back into `canvases/<key>/` and runs `save`.
7. Run `node docs/design/tools/design.mjs check` before you commit. It must say that all is up to date.
8. A second account of the user has a set of its own, made from the same `canvases/` by `tools/own-set.mjs`; its addresses are in `own-set.json` once it exists. The handover prompt in `docs/agents/` says how.

## Why it is built this way

Looked up on 28 December 2026:

- One text file with the exact colours and letters and the reasons behind them, kept with the code, so that people and agents follow the same look. The open [DESIGN.md format](https://github.com/google-labs-code/design.md/blob/main/docs/spec.md) is made for this; it is still marked alpha.
- A short rule in `AGENTS.md` that points to the design folder, in place of long rules inside it. Seen in several projects ([example](https://novelbytelabs.github.io/ArqonMaestro/development/codex-ui-ux-workflow)); a habit, not a standard.
- Pictures made by a tool are not source files and stay out of Git unless somebody plans for them ([example](https://raw.githubusercontent.com/Yeachan-Heo/gajae-code/master/docs/ui-design-visual-qa.md)). Here they also show private pages.
- Our own additions: a number for every suggestion, one name for a page everywhere (outline, picture, link), the user's answers in one file, and a check that finds what is out of date.
