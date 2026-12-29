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
- The same pages are artifacts on claude.ai (links below). They are private to the account that made them. **If your account cannot open or change them, that is expected**: use the local copies, and after a change run `design.mjs tosend <key> "what changed (KEY-…, agent)"` and say in the handoff that the artifact is still to be sent. Do not make new copies of them.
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

## Where it stands

Use `answers` in `docs/design/designs.json` and `git log` as the truth. On 29 December, done and pushed: evergreen is the one main button and delete is deep red (KEY-948: FND-04, FND-05), words leave long PDFs two to four times faster (KEY-923), a link to a person in a note opens a small window (KEY-868).

**Running in Antigravity when this was written:** KEY-950 (small ones of Home and Tasks), KEY-951 (small ones of the Quran). Their reports land in `docs/agent-ops/reports/KEY-950.md` and `KEY-951.md`. Their changes are not committed: read the diff, test, look at it live, write the answers, commit, Jira Done. If a report is missing and nothing changes any more, continue the run or finish it yourself.

**Still to do**
1. KEY-946 (PDF-21): words that belong apart are joined in the Word copy and the easy reading view. `editionPages` in `src/main/services/pdf-editor/edition-text.ts` and `src/shared/utils/pdf-page-text.ts` already give the right spaces; the converter in `stirling.ts` (export-docx) and the reading view do not use them. The test book had 80 of 240 lines joined.
2. KEY-952: everything with the keyboard alone. All shortcuts live in `src/renderer/components/actions/shortcuts.ts`; the list (press ?) is drawn from it.
3. The important suggestions, for Claude: RDR-07, 09, 12, 24 · PDF-09, 10, 20 · QRN-03, 04, 06 · SUN-02, 03, 06 · BYN-04, 05 · NOT-03, 07 · REV-03, 04, 05, 07, 08, 11, 14 · LEC-01 · PTH-03, 04 · TSK-01, 03, 06 · STA-02 to 04 · FED-05 to 07 · SEA-05, 07, 08 · PRA-03, 08 · SET-02 to 04 · FST-03, 05, 06 · HOM-05.
4. The small ones, for Antigravity, one area at a time and at most two areas together: Library and Add material (LIB-03, 06, 08, 09, 10, 12, 17, 18, 20, 21, 24 to 27; ADD-01 to 06, 08) · Notes and Review (NOT-08, 10, 11, 13, 16, 18, 19, 20; REV-06, 10, 12, 15 to 19) · Sunnah and Poetry (SUN-04, 05, 07, 09, 11, 13, 15, 17, 18, 19; BYN-03, 07, 09, 10, 11, 13, 14, 15, 17) · Lectures and Pathways · Feed, Search, Prayer, Settings, First start and Top bar.
5. The rest of `suggestions.md`, medium ones first where the user would notice them most.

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
