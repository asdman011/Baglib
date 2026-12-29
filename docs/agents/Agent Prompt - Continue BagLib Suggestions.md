# Continue BagLib: the design suggestions, the keyboard and version one

Paste this whole page into a new Claude Code session (any account) opened in `D:\Ammar\Projects\Baglib\repo\Baglib`. It was written on 29 December 2026 by the session that did the work so far. Where this page and the code differ, the code is right: this page is background, and `git log`, `CURRENT_TASK.md` and the board show what happened since.

## Your job, in the user's words

> "I want you to go through all the suggestions that you got. And I want you to go through them and fix them. Important ones by one. And I want you to use anti-gravity, like for small ones that you won't tackle […]. So yeah, start with the most important things and with the better designs, right?"

> "Anything that requires maybe some approval from me, then you wait on them. But if there is any of the 271 that are still open doesn't require anything, you will work on them."

> "touch is not the right time for it, so go ahead and optimize with using the app keyboard alone with familiar combinations for each app and screen"

So: every open suggestion that needs no decision is approved. Version one ships on **30 December 2026**. Many changes a day before a release are a risk, so work in small batches, each tested, committed and pushed. Go on from one task to the next without asking.

## Read first, in this order

1. `AGENTS.md` (the rules; above all: how to report, designs live in one place, clean up, Git, Jira, definition of done).
2. The newest 150 lines of `CURRENT_TASK.md` and `IMPLEMENTATION_PLAN.md`, the end of `docs/agent-ops/board.md` (local only), `git status`.
3. `docs/design/README.md`, `docs/design/decisions.md`, `DESIGN.md`.
4. `docs/design/suggestions.md`: every suggestion still open. Its first line says none is built before a yes: that yes was given on 29 December (see decisions.md).

## The designs and the artifacts

BagLib is drawn in 28 designs: every screen as it is now, in English and Arabic, with suggestions beside it. A suggestion has a code such as `SUN-04`.

- On this computer everything is in `docs/design/`: `outlines/<key>.md` (the words), `canvases/<key>` and `previews/<key>` (the pages and pictures, never in Git), `designs.json` (links, versions, the user's answers).
- `node docs/design/tools/design.mjs find SUN-04` prints the words and the paths of the pictures. **Look at the pictures**: those ending in `-better` show what to build, and the design is followed exactly.
- The same pages are artifacts on claude.ai (links below). Those of 00 to 21 are private to the account that made them. "One note box" is also open to anyone with this link: https://claude.ai/artifact/2PyCLc42ji4bCHtbJGXgbg. **Try the link first.** If it opens, you see exactly what the user sees. If it does not, that is expected: say so once, and use the local copy.
- **The local copy is complete** (checked 29 December): every page with its words, pictures and links. All 73,638 links between pages and designs have their target. A page links to the next one with `href="<page>.dc.html"` inside a design, and with the artifact's address (`#artboard-…` or `#page-…`) to another design: find the key by that address in `designs.json` and open the same page in `canvases/<that key>/`. To see a page, look at its picture in `previews/<key>/`; a `.dc.html` opened by itself in a browser does not draw, because the drawing program belongs to the artifact.
- After a change to a design you cannot send: run `design.mjs tosend <key> "what changed (KEY-…, agent)"` and say in the handoff that the artifact is still to be sent. This holds only until your own set exists (next part).
- If you are signed in to the account that owns them: `get_artifact`, then in `docs/agent-ops/design-atlas` run `bash tools/list.sh <key>`, send that list with `publish_files` (mode patch, base_version, one call at a time per artifact, at most 256 files, everything under `project/`). Then `design.mjs done <key> <version>`, `save <key>`, `check`, and in the atlas folder `node tools/files.mjs ../../design/canvases/<key> sent`. If the online version is newer than the record, read it first: the user may have changed it.
- New pictures only of the screens a change really touched, never of a whole area. A new window or feature gets its own page (`docs/design/pages/<key>.json`, `design.mjs page <key>`), with a real picture in both languages.
- Several designs are marked late: `design.mjs check` names them. Retake the touched screens once at the end of a batch, not after each change.
- To build the pages again: `node <area>.mjs x` in the atlas folder, from the captures in `.baglib-data/atlas-shots/<area>` (keep these). Built suggestions go into `repaired.json` and `shown.json` there, and first into "answers" in `designs.json`. `node map.mjs` rebuilds the map.

| Design | Key | Artifact |
|---|---|---|
| 00 Map | `map` | https://claude.ai/artifact/S79Nwv34rDwT9YD8Be6DJP |
| 01 Foundation | `foundation` | https://claude.ai/artifact/HS5FQF8jwqkuhnbBH7LfC2 |
| 02 Library | `library` | https://claude.ai/artifact/Lv4hca9Dg4AtY5sLoYY6iC |
| 03 Add material | `add` | https://claude.ai/artifact/7R6yMCY9A6jiXSdYfHAJUC |
| 03b Scan and paper books | `scan` | https://claude.ai/artifact/3jCgBB1BaKUtfwuWspK2R8 |
| 04 Top bar, tabs and menus | `top` | https://claude.ai/artifact/RUNwdGsD8wLeoJrppEBDBh |
| 05 Home | `home` | https://claude.ai/artifact/RBQ3spxRD6fe8GPyhBT78D |
| 06 Reader | `reader` | https://claude.ai/artifact/3gqSwwixgGwtiXoGY9JvFw |
| 07 PDF tools | `pdf` | https://claude.ai/artifact/MYPcXFj6A55D2prRMY2ose |
| 08 Quran | `quran` | https://claude.ai/artifact/4MEM6C9DoqEC4XBd4ZELjj |
| 09 Sunnah | `sunnah` | https://claude.ai/artifact/K9g48TLV4QrxcQPXzp6CAY |
| 10 Poetry | `poetry` | https://claude.ai/artifact/WQAvZy3VGx5t3PqWAB7bmN |
| 11 Notes | `notes` | https://claude.ai/artifact/Krf79USCaWUnsu7TuN8VNU |
| 12 Review | `review` | https://claude.ai/artifact/4WoXPWwa1K7dcXtukEtC8j |
| 13 Lectures | `lectures` | https://claude.ai/artifact/HgMGJpLWoHv7mZge11vavo |
| 14 Pathways | `path` | https://claude.ai/artifact/35JVCrjHrZYZhsCQUwDa4R |
| 14b Pathway steps | `step` | https://claude.ai/artifact/TFQ3j3UPNtZiqyknZGA5HH |
| 15 Tasks | `tasks` | https://claude.ai/artifact/7EGs494q4Ui3Vf3R6Vx2m5 |
| 16 Statistics | `stats` | https://claude.ai/artifact/W6YmtPHJpdsjywR5oBjuzW |
| 17 Feed | `feed` | https://claude.ai/artifact/18SvaYVTbD2sSjbfx3jH5p |
| 18 Search and dictionary | `search` | https://claude.ai/artifact/DmTHzhRoaikKRbcxrQNevV |
| 19 Prayer and Islamic studies | `prayer` | https://claude.ai/artifact/RsT5XGnnjyQdKBaGqAF4fz |
| 20 Settings | `settings` | https://claude.ai/artifact/KeNVjpW8vQ3ZT5FCwqdLDF |
| 21 First start and tours | `first` | https://claude.ai/artifact/LPnXH3YsSHDQWiQyNAvAfk |
| A Notes screen and design identity | `notes-identity` | https://claude.ai/artifact/Mqf21pDyzP6BLvoG2Hnbuc |
| B One note box, the drawn highlighter and the lectures | `note-box` | https://claude.ai/artifact/UPQZtyJXqBmXhvuLZYAJY7 |
| C Reader layout options | `reader-layouts` | https://claude.ai/artifact/8z7LrSmaLkMhh9Vf92zD8h |
| D Pathways, first redesign | `pathways-first` | https://claude.ai/artifact/MHg4A1NsZbhvtv4T16wMtQ |

## Make your own set of the designs (the user said yes on 29 December 2026)

If the links above do not open for you, build the 28 designs again in your account, from the copies on this computer. The user then sees, clicks and changes them there. Everything is in the copies: pages, words, pictures, links. Your set becomes the main one; the first account's stays online as an old copy. Leave it alone.

1. **Try one small design first**: `reader-layouts` (4 files). Create, send, open it, compare it with its picture in `previews/`. Go on only when it looks and works right. This way of sending made the first set, but it has not been tried from a second account.
2. Create one empty artifact for each design: `create_from_type` with the type "Design" (`list_types` shows its slug) and the title that `node docs/design/tools/own-set.mjs list` prints. Note each at once: `own-set.mjs add <key> <slug> <url>`. It is kept in `docs/design/own-set.json`: commit that file.
3. When all 28 are noted, run `own-set.mjs make all`. It writes the pages to `.baglib-data/own-set/` with every link between designs changed to your addresses, and the lists of files to send. Nothing in `canvases/` changes. (Checked with made-up addresses on 29 December: all 79,181 links lead somewhere, none to the first set except one to the open "One note box" page.)
4. For each design send `.baglib-data/own-set/<key>/.send-1.json`, then `.send-2.json` if there is one, with `publish_files`: mode patch, `base_version` from the answer before, one call at a time for each artifact. Then `own-set.mjs sent <key>`. Sending can stop at any design and go on later: `list` and `make` show what is left.
5. Open Home, Reader and Map and press a few links, also from one design to another. Three links on the Map lead to older pages of the first account and will not open: that is known.
6. Leave them private, and give the user the list of links. Some pictures show pages of the user's real books, so nothing is ever made public.

**From then on:** change a page in `canvases/<key>/`, then `design.mjs done <key>` and `save <key>`, `own-set.mjs make <key>`, send what it lists, `own-set.mjs sent <key>`. If the user changed a page online, read it first and bring the change into `canvases/` (with the first set's addresses, as the other pages there have). `tosend` is no longer needed. Before all this, take the new pictures (`docs/agents/Designs That Need New Pictures.md`) or send the old ones first and only the changed pages later; both work.

## Where it stands (29 December 2026, afternoon)

The work stopped at a clean point: everything below "Done" is tested, seen live in English and Arabic unless it says otherwise, committed and pushed. Saving from the new foot of a PDF tool was not pressed live. **Do not check or build it again.** `answers` in `docs/design/designs.json` names every suggestion that is built.

**Done**
- KEY-948 (evergreen main button, deep red delete), KEY-923 (removing words from long PDFs is faster), KEY-952 (everything with the keyboard; press ?), KEY-950 and KEY-951 (small ones of Home, Tasks, Quran), KEY-953 and KEY-954 (39 small ones in the Library, Add material, Sunnah, Poetry).
- KEY-956, the important ones: RDR-07, 09, 12, 24 · PTH-03, 04 · TSK-01, 03 · PDF-09, 20 · QRN-04 · HOM-05 · LEC-01 · FST-03, 05, 06.
- Found and repaired on the way: PDF tools no longer refuse to work after BagLib has written a mark into the same open file; "Undo" of an unsaved change no longer goes back to an older saved file.

**Not looked at live yet** (tests pass): the card that an empty library shows (FST-06: the test profile still held two sample books), and that the steps of a pathway really stand on their days in Tasks after "Give the steps these dates".

**Still to do, in this order**
1. **KEY-946** (PDF-21): words that belong apart are joined in the Word copy and in easy reading. `editionPages` (`src/main/services/pdf-editor/edition-text.ts`) and `src/shared/utils/pdf-page-text.ts` already read the right spaces and the comparison uses them. The converter (`export-docx`, about line 2041 of `stirling.ts`) and `PdfReflowModal` do not. Wanted: easy reading uses the same reading; the finished .docx gets missing spaces back only where the letters match exactly, never a changed letter; English files stay byte for byte the same; no noticeable slowdown. Measure the joined lines of the Arabic test book before (80 of 240) and after. `.baglib-data/key946-tmp` holds earlier probes: delete it when this is done.
2. **KEY-868** (a link to a person opens a small window) is committed, but not looked at live and has no page: look at it in both languages, then add its page and pictures to the Notes design (`docs/design/pages/notes.json`, `design.mjs page notes`), then Jira Done.
3. **KEY-955**, small ones of Review: REV-11, 04, 03, 06, 05, 14, 08, 10, 12, 15 to 19. The brief is `docs/agent-ops/reports/KEY-955.antigravity.prompt.txt`. Nothing is edited yet. Neon's quota comes back about 18:00.
4. **The designs are late**: `design.mjs check` names 20; what changed in each: `docs/agents/Designs That Need New Pictures.md`. Take new pictures of the touched screens only, both languages, then send the artifacts (or mark them `tosend`).
5. More for Antigravity, one area at a time: Notes (NOT-08, 10, 11, 13, 16, 18, 19, 20) · Feed, Search, Prayer (FED-05, 06, SEA-07, 08, PRA-08 and the small ones) · Lectures and Pathways · Settings, Statistics, First start, Top bar.
6. Medium ones for Claude: QRN-03, 06 · SUN-02, 03, 06 · BYN-04, 05 · NOT-03, 07 · STA-02, 04 · PRA-03 · SET-02.
7. **After the release** (large rebuilds, a risk the day before): REV-07, STA-03, TSK-06, SET-03, 04, PDF-10, SEA-05, FED-07.

**The test kit**: `bash docs/agent-ops/build-staged.sh` builds what is staged into `.baglib-data/atlas-app`; `restart.sh` in the kit starts two hidden copies. For PDF tools set `BAGLIB_PDF_PYTHON`, `BAGLIB_OCR_PYTHON` (the `venv` python) and `BAGLIB_STIRLING_JAR` (`.baglib-data/pdf-engine/stirling/Stirling-PDF-server.jar`), and copy `java`, `poppler`, `tesseract`, `tessdata`, `ocr-best` and `ghostscript` from `.baglib-data/pdf-engine` into the same place in `atlas-app`. Both were deleted at the end of the last session.

**Wait for the user (never build these on your own):** RDR-25 (three reading aids without a button) · PDF-14 (the second kind of notes) · PRA-06 (four things nobody can reach) · FND-10 (Baglib or BagLib) · anything against `decisions.md` · any new dependency or download · KEY-873 (the user presses the test links).
**Parked:** KEY-949, an identity for every screen. The user: "make it for later. Like don't ever start on it or think about it right now. Not even after version one until we like have a very close look."
**Not now:** touch. The phone camera and the athan were checked by the user.

## Working with Antigravity

Small and simple tasks go to it, in the background; Claude reviews, tests and commits. No new Claude sessions for this.

- The common text of a brief is `docs/agent-ops/reports/_suggestions-rules.txt`. A brief = that text + "YOUR TASK: KEY-xxx" + the outline, the codes, the folder, the limits, saved as `docs/agent-ops/reports/KEY-xxx.antigravity.prompt.txt`. Two runs never share a folder.
- Start it in PowerShell, in the background:
  `powershell -NoProfile -ExecutionPolicy Bypass -File docs\agent-ops\agy-run.ps1 -Key KEY-xxx -PromptFile docs\agent-ops\reports\KEY-xxx.antigravity.prompt.txt -Models gemini-4-neon-high -NoWatch`
- When the quota of Neon has ended: `-Models claude-opus-5-5-medium`, one small repair per run. It is used up quickly.
- It cannot change artifacts and must not commit.

## Checks and commits

- Both type checks: `node node_modules/typescript/bin/tsc --noEmit`, and the same with `-p src/renderer/tsconfig.json`. Builds: `npx --no-install next build src/renderer` and `npx --no-install tsup`. Tests: `node scripts/test-runner.js <files>`, large runs in parts at the same time.
- Look at a change live in both languages, in hidden windows with a throwaway profile. The kit is `docs/agent-ops/design-atlas/scripts/atlas-live/`; it needs a copy of the built app in `.baglib-data/atlas-app`, deleted afterwards. Mute before testing the athan.
- Other agents work in the same folder. Stage only your own files. For the two locale files: `node docs/agent-ops/stage-words.cjs key1 key2 -removedKey` stages only your words.
- `CURRENT_TASK.md` may hold another session's unfinished lines: never commit, reset or stash them. Write your entry in `.baglib-data/e.md`, then `bash docs/agent-ops/finish.sh .baglib-data/e.md "KEY-xxx: title" "the screens"` writes the handoff, commits what is staged and pushes to `feature/library-domain`.
- Every entry and commit names the screens (`design.mjs screens <words>`). Every task has a Jira key, a label and an epic (the designs: KEY-867), and goes to Done after the push.
- Never use a bare `python`: `.baglib-data/pdf-engine/venv/Scripts/python.exe -I`.

## Never

- Open or change the user's real BagLib data (`AppData/Roaming/baglib`), or stop programs you did not start: the user may run the app from this folder.
- Commit pictures of real files, `tests/real-files`, `extensions/`, secrets or large files. Pictures with real pages go only into private artifacts.
- Force-push, rebase, stash, reset or switch branches, delete user data, or run the installer or packaging without a clear yes.
- Enter passwords, sign out, buy, send or publish anything for the user.

## Talking to the user

Plain everyday English and short: what you did, what they will notice, what you checked, what is open, at most one question. No file names or technical words. At the end, list what waits for their yes.
