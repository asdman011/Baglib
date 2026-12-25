# Notes screen and app identity

Status: **drawn, waiting for the user's word** (2026-12-25). Nothing below is built except the canvas fix (KEY-715 follow-up).
Drawing: https://claude.ai/artifact/Mqf21pDyzP6BLvoG2Hnbuc

## What the user asked for

One identity for the whole app, in the simplicity of the notes; one tidy menu wherever they right-click; no duplicates; a notes screen without a stack of bars; a source written as a normal citation after a dash; and a list of notes that shows the ayah and the name of its surah. Also one small tweak with a large effect from the briefs.

## What was found (checked in the code and on the running screen, 1440 × 900)

| Finding | Where |
| --- | --- |
| Five rows stand above the first written line, which begins about 290 pixels down: the app's bar, the notes header, the title, tags and book, record and picture | `NotesOverviewView`, `NoteEditorPane` |
| The assistant has three doors on the screen: the header, the note's ⋯ menu and the round button | same |
| Notes save themselves, and there is also a Save button and a Saved pill | `NoteEditorPane` |
| Lists is a tab at the top and also a folder in every section | since KEY-817 |
| A note's source is stored as `[[target\|label]]` and the block editor shows it as typed. The side panel writes the label `1:4`, without the surah's name | `NoteSidePanel`, `studyLinkText` |
| A card repeats its source up to three times: badge, title and first words | the notes list |
| Poet, title and text of a linked passage can already be looked up | `previewStudyTarget` |
| Menus are built apart: the ayah's is new (KEY-817); hadith, poetry, books and notes have their own lists, names and order | `context-actions.ts`, `SunnahChapterView`, `PoetryReader` |
| A line takes its side from its first letter (`dir="auto"`) | editor patch 0001 |

## The identity

- **The source speaks, you answer in the margin.** Source text is in Amiri, the user's words and every control in Tajawal, titles in Reem Kufi.
- **A dash says where a text came from**, in amber, and amber means nothing else: `— Al-Fatihah 1:4`, `— al-Mutanabbi`, `— al-Faruqi, Al Tawhid, p. 31`. Pressing it opens the source.
- **Evergreen is the one main action** on a screen.
- **One bar on every screen:** its name, search, sort and filter, one action, ⋯.
- **One menu everywhere,** always in four groups: open, keep, take, the rest. It follows the ayah menu the user approved in KEY-817.

## The notes screen

- Folders, list and note begin on the same line; the bars end about 105 pixels down instead of 255.
- The list has no cards: the passage and its source on one line, then the note's title and first words.
- Export, import, details, duplicate and the assistant are in ⋯. Record and picture are in the `/` menu. Save is gone (Ctrl+S still saves). Lists is one place, under the folders.

## From the briefs

**Brief 179** (writing notes that mix Arabic and English): a line takes its side from most of its words, not its first letter. The per-line direction and its Ctrl+Shift override exist already; only the rule changes. Also read: 033 (a quick note that remembers its page: larger, needs an inbox).

## Building it

1. Citations: store the link as now, so nothing is lost and old notes change by themselves; draw it as a dash and a name in the editor, the list, copies and exports.
2. The list and the bars.
3. The line's side.
4. The one menu for hadith, poetry, books and notes.
5. The other screens' bars: after version one.

## Risks

- The block editor is a vendored build: showing a link as a citation needs a numbered patch or an inline node like the one voice notes use, never an edit under `vendor/`.
- Links must stay readable to export, backlinks, folders and search, which all read `[[…]]`.
- No database change and no new dependency are expected.
