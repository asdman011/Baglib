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
