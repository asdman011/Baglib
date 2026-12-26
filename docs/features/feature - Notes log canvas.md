# Notes log canvas (KEY-715, part 2)

Status: option A built, 2026-12-17, Claude Code (chosen by Ammar the same day). Part 1 (the slash menu lists resources in the notes log) shipped in `edb4a89c`.

## The request
- **Ammar, 2026-12-16 and 17:** keep the notes log as the one place for notes and move the Editor's canvas into it.
- Don't remove the separate notes editor yet.

## What exists today (verified in the code)
- **Notes log.**
  - Each note is Markdown in `study_note_detail.content`.
  - It is edited in the shared BlockSuite frame (`QuickNoteFrameHost`, `?mode=quicknote`), which writes Markdown back through `onMarkdownChange`.
  - The frame's quick-note session already has `setMode('edgeless')`, zoom and `snapshot()`, so the canvas view itself loads fine in the notes log's frame.
- **Editor ("notes-editor", `ResearchEditorView`).**
  - Manuscripts are kept as BlockSuite **snapshots** (`manuscript_document`, migration 029), with `primary_mode` page or edgeless.
  - The canvas is the same document's edgeless view: frames, shapes, connectors, mind maps, "arrange sources", kanban.
- **The problem.** Markdown can hold the text but not the canvas: shapes, positions, connectors and frames would be lost on the next save.

## Options
| | How | Good | Risk |
|---|---|---|---|
| **A. One note, two views (recommended)** | Add an optional `canvas_snapshot` (and `canvas_hash`) to `study_note_detail` with a migration. A note gets a Page/Canvas switch. The Markdown is still written on every change, so search, export, history and links keep working; the snapshot is kept only once the canvas has been used. On open, if the Markdown changed outside the canvas (hash differs), the text blocks are reloaded from the Markdown and the canvas-only elements kept. | One place for notes, as asked. Same model as AFFiNE (page and edgeless are views of one doc). | Keeping text and canvas in step needs care and tests. About 2 days. |
| B. Separate canvas items in the notes log | A canvas is its own entry in the notes list (a manuscript underneath), linked to notes, as in Obsidian's `.canvas` files that reference notes. | No change to how notes are saved; reuses the Editor's storage. | Two kinds of entries in one list; less "one note". |
| C. Wait | Ship v1 with the Editor's canvas as is; build A after release. | No risk 13 days before shipping. | The merge waits. |

## Recommendation
- Build **A**, behind the switch, after the v1 bug fixes due this week, since it touches how notes are saved.
- If time runs short before 29 December, ship C and keep A as the first post-release task.

## Decision needed from Ammar
A, B or C. The database change for A needs no approval, since it only adds fields.

## Built (2026-12-17, option A)
- **Storage.** Migration 043 adds `study_note_canvas` (snapshot, markdown hash, mode). The canvas is kept beside the note, not in `study_note_detail`, so note history, search and export are untouched.
- **Switch.** A Page/Canvas switch in the note's header, with the Editor's icons. It is off for a note that has not been saved yet. The canvas fills the pane, with AFFiNE's own canvas tool bar.
- **Saving.** Once the canvas has been used, every change (also a moved shape) keeps the snapshot after 0.8 s, and once more when the note is closed.
- **Text stays text.** In both views the note's Markdown is its page only: canvas-only text boxes, shape labels and drawings are left out, and page-only notes are kept. Before this the adapter wrote different text in the canvas view.
- **Changed elsewhere.** If the Markdown's hash differs when the note opens (edited on Today, restored from history, imported), the page text is rebuilt from the Markdown and the drawing is kept.
- **Not carried over:** the Editor's own top-bar canvas tools (arrange sources, task board, linked boards). Text only on the canvas is not searched or exported.
- **Verified live (EN light, AR dark):** switch, draw, saved snapshot, clean Markdown, reopen as canvas with the drawing, outside text change with the drawing kept, back to page.

## KEY-776: every Editor feature, checked in the notes log (2026-12-22, Claude Code)
Each feature of the Editor's top bar, canvas bar and side panels was compared with the notes log. The live check `scripts/key776-notes-log-live` ran off-screen in Arabic and English.

| Editor feature | Notes log before | Now |
|---|---|---|
| Title, rename | yes (title field) | same |
| Page / Canvas switch | yes (KEY-715) | same |
| Star, personal lists | yes (star/list chips) | same |
| Details: info, references, backlinks | yes (details window) | same |
| History, restore | yes (details → history) | same |
| Delete | yes | same |
| Import | yes (notes list) | same |
| Export Markdown, Word | yes | same |
| Export PDF | no | **added**: the block editor's HTML printed in a hidden, script-free window |
| Export web page (HTML) | no | **added**: one page in the reading direction, scripts stripped |
| Duplicate | no | **added**: same text, tags, book and folders; the copy opens |
| Templates | no | **added**: the Editor's four templates add their headings to the note |
| Slash menu: sources, Quran, hadith, poetry, dictionary, people, Wikipedia | yes (KEY-715 part 1) | same |
| Voice recording | yes | same |
| AI assistant, explain-back, make cards | yes | same |
| Canvas: fit to screen, zoom | no | **added** (canvas view only) |
| Canvas: arrange sources, undo | no | **added** |
| Canvas: task board (kanban) | no | **added** |
| Canvas: link a board from the Boards screen | no | not brought over: it is tied to a manuscript id; notes would need their own link (later, if wanted) |
| Outline rail (jump to heading) | no | brought over later, KEY-836 below |
| Presentation mode | no | brought over later as "Show only the note", KEY-836 below |
| Chapters, manuscript kinds, default view | n/a | not needed: these belong to manuscripts, not notes |

**Noticed, not changed:** the task board's own column names ("No Status", "Todo", "In Progress", "Kanban View") come from the block editor in English, also in Arabic. This matches the Editor today.

## KEY-836: what was still missing before the Editor can go (2026-12-26, Claude Code)
The user wants one place for notes and asked for certainty before the Editor is deleted. Every Editor feature was compared again, and a note was made in every place of the app and read in Notes, in both languages. **The Editor is not deleted; the user says when.**

| Editor feature | In Notes before | Now |
|---|---|---|
| Cards, colours, centred lines, videos, web cards, live notes that stay after the note is closed | lost: a note was rebuilt from its Markdown | **kept**: when Markdown cannot hold a note, its whole document is kept beside it (`study_note_canvas`, no new table), also after the text is changed elsewhere |
| Citations with numbers, footnote list, contents, bibliography, citation style | not shown | **added**; the settings are kept in the note's own document |
| Outline rail (jump to a heading) | no | **added** (`NoteOutline`) |
| Link a note or a source on the canvas | no | **added** (`CanvasLinkPicker`); the canvas moves to what was added |
| Live notes inside a note | drawn as code | **added** |
| "Send to manuscript" from an ayah, a hadith, a verse, a book | only to the Editor | "Add to a note…", Notes first, the Editor as the second tab until it goes |
| A passage dragged from the Quran, the Sunnah or a poem | a card in Notes; in the small note box only words, without the source | **fixed**: the box keeps the source too |
| Presentation (hides the side list) | no | **added**: "Show only the note" |
| Documents written in the Editor | only there | **"Bring in from the Editor"** (Notes ⋯ menu) copies each written chapter with its drawings and recordings; several chapters become a folder; nothing is taken from the Editor |

**Faults found on the way and fixed:** see the handoff in `CURRENT_TASK.md`. The largest: every table in a note was drawn as a verse card (rows 775 px high), because a card's style said `td` and BlockSuite puts such styles on the whole page; and Arabic tables began on the left (patch `0013-table-side.patch`).

## KEY-837: the Notes Editor is removed (2026-12-27, Claude Code)
The user said to remove it. Notes is the one place for writing.

- **Gone:** the Editor's screen, its place in the menu and the app launcher, its command, its export and import, its search results, its assistant page and its settings. A tab that was left on it opens Notes.
- **Stays, on purpose:** the block editor itself (`research-editor/`, the add-on "Note editor"), because Notes writes with it; its whole-document mode in `research-editor/app/src/main.ts`, which nothing opens any more; the manuscript tables and files (`manuscripts:list` and `manuscripts:documents` only read them), so that older documents can still be brought in, exported and backed up. Dropping the tables needs the user's yes.
- **Found while removing it, and moved to Notes** (KEY-836 had missed these three):
  - *The assistant's page tools.* Beside an open note the assistant reads the note and up to 12 sources it links to, works on the chosen words (rewrite, translate, outline, review), and puts its answer at the end of the note, marked as made by AI.
  - *Old study boards.* They could only be reached through the Editor. "Bring in older boards and documents" makes each one a note with a canvas, under the same id, so links to a board still work. The menu item is there only while something is not a note yet.
  - *Attached files.* A note keeps any file up to 100 MB (drop, paste, or "/" → Attachment), not only pictures. The note's text names the file with 📎; the file itself is in the note's whole document. The small note box beside a page keeps pictures only, and says so.
- **Also:** a note that is only drawn is no longer listed under "empty".
- **Live checks:** `scripts/notes-everywhere-live/features.cjs` (older boards and documents, a real PDF attached) and `assistant.cjs`. The one-off checks that went through the Editor were deleted with it.


**Live checks:** `scripts/notes-everywhere-live/` (`forms`, `rich`, `places text|media`, `features`, `tables`, `loss`, `drag`), each `en` and `ar`, about a minute.

**Ideas taken from the briefs:** two study templates, Cornell and comparison (048); filters for notes without a link, with a broken link, and empty (201); a quick note begun while a book is read belongs to that book (033). Left out: unlinked mentions (007), which needs an index of its own.
