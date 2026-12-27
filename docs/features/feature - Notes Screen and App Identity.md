# Notes screen and app identity

Status: **built** (KEY-819, 2026-12-25), approved by the user the same day ("Build the notes screen as drawn"), with one addition of his: folders can be moved. The bars of the Library, the Quran and Poetry followed the same day (KEY-820). An earlier version of this page said they would wait until after version one; the user never asked for that.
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
5. The bars of the Library, the Quran and Poetry (KEY-820).

## Risks

- The block editor is a vendored build: showing a link as a citation needs a numbered patch or an inline node like the one voice notes use, never an edit under `vendor/`.
- Links must stay readable to export, backlinks, folders and search, which all read `[[…]]`.
- No database change and no new dependency are expected.

## As built

- **Sources:** `src/shared/note-source.ts` has the rules (what a source is called, what a note stands under, how a link is shown and written back). `source-facts.ts` reads the passage, the poet and the hadith's number, once each. A link in a note's first line and the source's words after it are shown over the text; the editor holds the rest. Notes are kept exactly as before: opening one changes nothing.
- **In the block editor** a link is its citation. It carries the link as written and the words shown, so it goes back unchanged unless the reader edits it, also from a canvas saved in the other language.
- **Found on the way:** the editor dropped every address that was not http or mail, so a citation inside a note (KEY-758) could not be opened. Patch 0012 lets BagLib's own addresses through.
- **A line's side:** `src/shared/line-side.ts` and patch 0011. As many words of each language: the first letter decides. Ctrl+Shift still sets a side by hand. It holds in the research editor too.
- **Folders:** dragged among those beside them, or "Move up / Move down" in the menu, or Alt with the arrows. Kept in `notes.folders.v1` as `order`. A folder that was never placed stays after the one it naturally follows. A folder is not moved into another one.
- **Saving:** a new note is saved at its first pause (1.2 seconds) and stays open as it is; an existing one 8 seconds after the last word, and on leaving. A draft is kept at once, as before.
- **The menu:** `one-menu.tsx`. An ayah, a hadith, a line of poetry, words in a book and a note use it. "Make a card" and "Ask the assistant" are the only names for those two actions. The bar that appears over chosen words in a book is unchanged.
- **Small differences from the drawing:** a ⋯ beside the new-folder button holds import, export and settings; five highlight colours, as BagLib has; over the canvas the passage is one line, not a card on it; a long note shrinks its title and passage to one line while it is scrolled.
- **Exports:** Word names an ayah by its surah; PDF and web page begin with the passage and its source; copying a note gives its sources in words. Markdown keeps its links, so that it can come back in.

## Limits

- Dragging was tested with the drag events a mouse makes, in a window out of sight, not by hand.
- The cards of the review keep the first-letter rule for a line's side.
- Live check: `npx electron scripts/first-book-live/main.cjs en guides=notes,bookmenu` (and `ar dark`).

## The other bars (KEY-820)

Every screen has the same bar: its name, one search, sorting and filters behind one button, one main action, and ⋯. `src/renderer/components/ui/ScreenBar.tsx` and `FilterMenu.tsx` hold the parts; use them for any new screen. A narrow bar drops words before it drops buttons, by its own width and not the window's.

- **Library.** Main action: Add books. Covers or a list, the order and "More filters" (the side panel) are behind the filter button. A second row stands only while a filter or a shelf is in use, and says it in words that a press removes. ⋯ has the other ways to add, the care of the library, sync, PDF tools, statistics, the trash and settings, in short submenus.
- **Quran.** Main action: Recite, which turns into Stop. The surah's name opens the contents. The search goes to "2:255", "kahf 10", "page 300", a bare number or a surah's name, and finds words of the ayahs and of the translation; a surah's name finds both. There is no sort or filter, because there is nothing to sort. The page bar at the bottom stays, as approved in KEY-814 and KEY-817.
- **Poetry.** Main action: Continue reading, or Open a poem before anything was read. Poems and Poets are two views of one screen with one search. Inside a poem the bar has the way back; the poem's title and its poet come into the bar once the page's own title is scrolled away.
- **Not changed:** the bars inside a book, Sunnah's row of choices (only its height), and the other screens.

## KEY-838 — The source's words and the reader's own words, 2026-12-27

The user's question: when I come back to a comment, is it easy to see what the highlight is, where it stands, and what I wrote myself?

### What was found

Asked of Gemini (with search and a source for each claim, `gemini.google.com/app/f395b7e626ff5b8d`) and checked against web searches.

- **The quotation stands first, the comment under it.** Hypothesis cards have the chosen passage at the top and the comment underneath (<https://web.hypothes.is/help/annotation-basics-in-the-hypothesis-lms-app/>). Kindle's notebook lists the highlight and puts the note directly below it (<https://www.kindleexport.com/blog/how-to-view-kindle-highlights>). Zotero's note template writes the highlight in quotation marks, then the citation, then the comment (<https://www.zotero.org/support/note_templates>).
- **The two must look different.** Readers complain when they do not: their own notes come in looking like any highlight (<https://forum.obsidian.md/t/new-plugin-kindle-highlights/17740?page=3>), the few comments drown between highlights (<https://forums.zotero.org/discussion/109639/can-notes-and-highlights-be-separately-viewed-in-left-side-bar>), and text that is cut off has to be opened one by one (<https://forums.zotero.org/discussion/124490/is-there-a-way-to-make-the-text-highlight-sticky-note-underline-comment-text-visible-at-a-glance>).
- **The colour of the highlight comes along.** Apple Books pairs a note with a highlight of the same colour (<https://www.idownloadblog.com/2020/01/22/highlights-notes-apple-books-app/>); PDF++ for Obsidian puts the quotation in a block of the highlight's colour (<https://obsidianmate.com/article/obsidian-pdf-annotation-pdf-plus>).
- **Chosen words are kept with what stands around them.** The W3C annotation model keeps the exact words with a prefix and a suffix (<https://www.w3.org/TR/annotation-model/>).
- **A comment on a page is a kind of its own.** Hypothesis keeps page notes apart, without any quoted text (<https://web.hypothes.is/help/annotation-basics-in-the-hypothesis-lms-app/>).
- **Voice.** Obsidian puts a recording into the note as a player (<https://obsidian.md/help/plugins/audio-recorder>). No source was found for spoken comments in the lists of the other apps.
- Unverified idea (ours): marking a word inside its whole ayah, hadith or verse, instead of quoting the word alone. No app was found that does this.

### What BagLib does

| Comment on | In Notes |
| --- | --- |
| a whole ayah, hadith or verse | the passage, then where it is from |
| one word, some words, a sentence | the passage with those words marked and underlined |
| words of a book | the sentence they stand in, with the words marked, in the colour of the highlight |
| a page, with nothing chosen | "Page 5 · Al Tawhid" / «صفحة ٥ · …», and nothing else |
| by voice | the same quotation, then a microphone sign and the player |

- The source's words always have a bar on their starting side, a light background and a "— source" line. The reader's words stand under the sign and words "My comment" / «تعليقي», in the interface's own letters, bold in the list.
- A note without a title of its own shows a quiet "Title of the note"; its first line no longer stands twice.
- Words are addressed by their number at the end of the passage's address: `quran:hafs:1:4#w2-3`, `sunnah:Bukhari:1:1#w3-5`, `poetry:ashaar:5:1:1#w2`, and `#t3-5` for the English of a hadith (`src/shared/passage-words.ts`). A comment on words counts for its passage: the ayah shows its sign, and the ayah's list has the comment.
- A comment in a book keeps the sentence around the words (`before`, `after` in its `location`). Earlier comments show the words alone.
- Arabic PDF pages often keep a line as small pieces in drawing order, with letters named by their shape. Chosen words and their sentence are now read in reading order (`src/renderer/utils/pdf-passage.ts`); before, the quotation came out jumbled.
- Words of a hadith, of a verse and over two ayahs can be chosen and commented on; before, a hadith forgot the chosen words and a verse could not be chosen in part.

Checked live by `scripts/notes-everywhere-live/comments.cjs` in Arabic and English, light and dark: Quran (ayah, one word, some words, over two ayahs), poetry (word, some words, two verses), Sunnah (whole hadith, a word of the chain, a word of the text, some words, a sentence, voice), books (words of a sentence, voice only, a page, an Arabic PDF, EPUB).

Known limit: in an Arabic PDF whose text is kept in drawing order, a choice that runs over several lines still follows the file's order while dragging; within a line it is right.

## KEY-839 — Words of a recording only when they are asked for, 2026-12-27

The user's request: transcribing takes long, so it must be off by default for recordings, reachable everywhere, and started by the reader; for lectures it must be a choice, asked when one or several are added.

- **Recordings.** A comment or a note keeps the sound only and is there as soon as "Stop & save" is pressed. "Transcribe" in the recorder writes the words down for this recording, also when it is pressed in the middle; the language can be changed while recording.
- **Afterwards.** A kept recording without words shows its player, the language and one button, "Transcribe", in a comment, in Notes and in every place that shows the note. It says how far it is, can be cancelled, and says so when no speech was heard. The model and "Re-transcribe" show once there are words.
- **Lectures.** After one or several are added (button, folder, dropped on Lectures or on the library) BagLib asks "Transcribe this lecture?" / "Transcribe these lectures? (N)". "Don't transcribe" is the one that Enter presses. With several, each can be left out. "Do the same from now on" keeps the answer.
- **In the background.** Chosen lectures are written down one after another while the reader works; a small note says which one and how far, can be folded, and has "Stop". One that fails does not hold up the next and is named at the end. Closing BagLib ends the round; what is done stays, the rest can be started on each lecture's page.
- **Not asked:** lectures that bring their own subtitles, lectures from YouTube, and when transcription is not installed.
- **Settings.** "Transcribe my recordings" (Notes, off) and "Transcribe new lectures" (Library: ask, always, never). Both are kept in `transcription.settings.v1` as `recordings` and `lectures`; no database change.
- **The engine does one thing at a time.** A second job waits up to ten minutes for its turn; one that is cancelled while it waits never starts.

Code: `src/renderer/libs/lecture-transcribing.ts` (question and queue), `components/lectures/LectureTranscribing.tsx`, `utils/voice-recorder.ts`, `components/notes/VoiceNoteRecorder.tsx`, `VoiceNoteBlockView.tsx`, `research-editor/app/src/blocks/voice-note.ts`, `components/layout/TranscriptionPreferences.tsx`. Checks: `tests/services/transcription-by-choice.test.ts` and `scripts/notes-everywhere-live/transcribing.cjs` (real lectures, real speech as the microphone).
