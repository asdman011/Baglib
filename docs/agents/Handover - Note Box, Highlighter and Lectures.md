# Handover: note box, drawn highlighter, lectures, ayah themes

Written 2026-12-25 by Claude Code (Opus 5.6) for the next Claude Code session, which runs on the user's other account. The user moved accounts because the first one's weekly limit was nearly used up. **You continue the same work; you do not start over and you do not ask for the approval again.**

## Where things stand

- The user approved the drawing and the plan on 2026-12-25: "I want to build it". They also want it built "today", meaning as soon as possible. Version one ships on Wednesday 30 December 2026.
- **No app code has been changed for this work.** Branch `feature/library-domain`; everything done before it is pushed (last feature: KEY-820, `136b1a56`).
- `CURRENT_TASK.md` usually shows as changed in git status. Those lines are another session's. Do not commit, reset or stash them.
- No Jira tasks exist for this work yet. Creating them is your first step.

## Read these, in this order

1. `AGENTS.md`: the rules. They override habits.
2. `docs/features/feature - One Note Box, Drawn Highlighter and Lectures.md`: the request, what was found, the design, the order, the risks.
3. `docs/features/designs/note-box-highlighter-lectures/`: the source of the drawing. Build what these boards show.
4. `docs/features/feature - Notes Screen and App Identity.md`: the look every screen follows (KEY-819, KEY-820).
5. The top of `CURRENT_TASK.md` (about the first 60 lines; the file is 2 MB, never read it whole).
6. On the user's computer only: `docs/agent-ops/handover/2026-12-25-note-box/README.md`: test helpers and pictures, not in git.

## The user's request, in their words

- "I want to have the same box and the same layout … the same but personalized, of course, to every screen": books, ayah, one Quran word, a Quran highlight, a verse, one word of a verse, hadith, courses.
- "before you do anything, I want you to redesign the nodes pop-up": less empty margin, shortcuts, be creative.
- "make sure that the slash comment works from everywhere."
- The highlighter on pages without text: "that line must be straight … with the ability to change its color and its size in the same time". They want it tested in pictures.
- Lectures: no pop-up but a similar place for notes, and a much simpler screen. They called today's screen one that "only a geek" could use.
- Ayah themes in Arabic: "send it to Neon to translate it."
- "Give a picture from before and after for everything" (said for KEY-820; do it for this work as well).

## What to do

0. **The online drawing, on this account.** The user wants it to open here too. The first account's artifact is https://claude.ai/artifact/2PyCLc42ji4bCHtbJGXgbg . Try to read it. Whether or not it opens, publish a copy that this account owns: call the artifacts guide with intent `design`, create a design canvas from its type, and send the nine files of `docs/features/designs/note-box-highlighter-lectures/` (not its README) unchanged, each under `project/`. Check that all eight boards show and that writing in the note box and drawing with the highlighter work. Give the user the new link and write it in the plan. The saved files were compared with the online ones on 2026-12-25: same design.
1. **Jira** (project KEY; each task needs an existing label, a parent epic and a "Suggested agent: X. reason." line): the note box; the drawn highlighter; the lectures; the course box; the wording of the Arabic themes. Add a row for each on `docs/agent-ops/board.md`.
2. **Themes**, alongside the rest: brief Antigravity and launch it yourself with `docs/agent-ops/agy-run.ps1 -Models gemini-4-neon-high`, wait, and review. After it: 2,098 titles, the same ayahs, no Latin letters, no ayah text changed, a sample of every surah read by you, the old file kept. `repos/` is never committed, so decide how the new file reaches the app. Then the choice of language in the Quran's options.
3. **The note box**: the reader first, with the scratchpad fault repaired by removing the second view; then Quran, poetry with one word, hadith, personal comments and replies.
4. **The drawn highlighter.**
5. **The lectures.**
6. **Courses**: a trial first. The course page is a `WebContentsView` that covers BagLib's own windows; `courses:view-selection` and `embed.selection()` exist.

After each one: tests, live checks, "As built" in the plan, commit, push, handoff, Jira Done, then a short message in plain words with before and after pictures. Take the "before" pictures before you change a screen.

## Where the code is

| Part | Files |
| --- | --- |
| Reader comment | `src/renderer/components/reader/ReaderComments.tsx` (`CommentWindow`, `HoverNote`, `expand()`), `src/shared/reader-comments.ts` (place, colours, statuses) |
| The broken big view | `dashboard/QuickNoteScratchpad.tsx`, `notes/QuickNoteFrameHost.tsx`, `src/renderer/libs/quick-note-frame.ts` (`syncGeometry` puts the frame at level 71, the comment window is at 1000) |
| The light editor to use | `notes/StudyNoteEditor.tsx`, `slash-search-extension.ts`, `src/shared/note-slash-commands.ts` |
| The other note box | `notes/NoteSidePanel.tsx` (`passageNote`, event `baglib:note-panel`), `actions/passage-actions.ts` |
| Quran words and ayahs | `quran/useAyahActions.tsx`, `quran-ayah-menu.tsx` (word notes are `quran:hafs:s:a#wN`) |
| Poetry, hadith | `poetry/PoetryReader.tsx`, `SunnahChapterView.tsx` |
| Drawing on a PDF | `src/shared/pdf-markup.ts`, `reader/ReaderMarkupBar.tsx`, `reader/PdfMarkupLayer.tsx`, `reader/InkCanvasOverlay.tsx` (old free ink) |
| Lectures | `lectures/LecturesView.tsx`, `LectureTranscript.tsx`, `LectureMediaControls.tsx`, `LectureSeriesList.tsx`, `AutoTranscribeDialog.tsx`; notes link with `media:<id>:<sec>`; drafts in `lecture.note.draft.v1:<id>` |
| Ayah themes | `src/shared/quran-resource-presets.ts` (`ayah-theme/62`, `ayah-theme/ar-baglib`), `src/shared/quran-structure.ts` (`quranLocalizedSource`), `QuranReaderView.tsx` |
| Shared look | `ui/ScreenBar.tsx`, `ui/FilterMenu.tsx`, `ui/Menu.tsx`, `oneMenu` |

Component paths are under `src/renderer/components/`. Line numbers move; search by name.

## Look

Amiri is for the words of a source, Tajawal for the user's words and the interface, Reem Kufi for titles. A citation is a dash and the name, in amber `#9a4508`. Evergreen `#1e3e2b` is only for a screen's one main action. One menu everywhere. Every word on screen is in `src/renderer/locales/en.ts` and `ar.ts`.

## Limits that are easy to miss

- KEY-775: only the Quran's own memorisation and review are hidden. The general review system, cards, decks and their scheduling must not change.
- No change to OCR (KEY-230). Never OCR a file that has a text layer.
- `research-editor/vendor/` changes only through a numbered patch; after an editor change run `npm run build:research-editor`.
- Pre-commit guard (KEY-722): only the six book files in `assets/first-book` may be committed as data. Never skip the hook.
- Ask the user before a new dependency, a download over 5 MB, a destructive action, or building the installer.
- Live runs are off-screen, one Electron at a time, on a throwaway profile under `.baglib-data/`, with files from `tests/real-files/`. Those files, and pictures of them, are never committed.
- Do not write that something was postponed unless the user said so. They were annoyed when KEY-820 was put off that way.

## Checks before saying "done"

`npm run build:renderer`, `npm run build:main`, `node node_modules/typescript/bin/tsc --noEmit`, the same with `-p src/renderer/tsconfig.json`, `node scripts/test-runner.js` (3,821 of 3,821 passed on 2026-12-25), and live in Arabic and English, light and dark, wide and narrow. The comment box is used by `reader-comments-live` and by `scripts/first-book-live` (`guides=marks`); update them with it. Two eslint errors in `NotesOverviewView.tsx` are old.

## Still the user's

Reading the words of the first book and the demo books (KEY-798). KEY-812 and KEY-813 are phase two.
