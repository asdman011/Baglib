# One note box, the drawn highlighter, the lectures and the Arabic ayah themes

Status: **approved by the user on 2026-12-25 ("I want to build it")**. The note box (KEY-821) the Arabic ayah themes (KEY-825) and the drawn highlighter (KEY-822) are built, see "As built"; the rest follows in the order below.
Drawing: sources in `docs/features/designs/note-box-highlighter-lectures/`; the artifact is at https://claude.ai/artifact/UPQZtyJXqBmXhvuLZYAJY7 (the first one, https://claude.ai/artifact/2PyCLc42ji4bCHtbJGXgbg, is private to the first account) (the note box, the highlighter and the lecture can be tried there).

## What the user asked for

1. One pop-up for a comment or a note, with the same look on every screen: books, Quran (ayah, word, highlight), poetry (line, word), hadith, courses. Personalised for each screen.
2. Comment on a single word, in poetry as in the Quran.
3. Redesign that pop-up first: fewer empty margins, shortcuts, and "/" working everywhere. Think again about having two views. The big one (scratchpad) does not work and AFFiNE may be too heavy for it.
4. On PDF pages without text: a highlighter that draws a straight line, with colour and thickness chosen together. Tested in pictures.
5. Lectures: a similar way to write notes, without a pop-up, and a simpler screen. Too much is under the video now.
6. Arabic ayah themes, translated by Neon through Antigravity.
7. Designs and a plan first; build only after a yes.

## What was found

### The pop-up today (tried on a real PDF)
- **The scratchpad opens empty and takes no typing.** The editor is a frame placed at level 71 (`quick-note-frame.ts`, `syncGeometry`), and the comment window is at level 1000 (`ReaderComments.tsx`), so the editor is behind its own window. Verified live. A regression, not a data loss: the words are kept.
- **It is heavy for a comment.** Pressing "expand" loads the whole AFFiNE editor (a 6.4 MB script). Measured on this computer: 0.66 s until it shows, about 42 MB more memory, one 161 ms stall, and it stays loaded. The freeze the user feels was not reproduced; this cost is its likely cause (hypothesis).
- **Little room to write.** Small view 264 × 157, about 37% for writing. Big view 460 × 419, about 35%.
- Four different boxes do this one job: the reader's comment, `NoteSidePanel` (Quran, poetry, hadith), the personal commentary, and the lecture's own field. All but the scratchpad are plain fields without "/".
- **A light editor exists already:** `StudyNoteEditor` (CodeMirror) has "/", `[[ ]]` links, live preview and Arabic lines, and writes the same Markdown that the notes log keeps and AFFiNE opens. No new dependency.
- The Quran has "Note on this word" (`quran:hafs:1:4#w1`) in the other box. Poetry has notes on a line only.

### Pages without text
- Text highlights need a text layer. "Mark an area" draws a rectangle. The old ink layer has a free highlighter, but it is not straight and not in the marks list.
- **Tested in pictures** on two of the user's scanned books (تهافت الفلاسفة, page 41; شرح لغة المحدث, page 31): a shaky line is turned into a straight one, the right row of print is found, a tilt of about half a degree is followed, and the height is taken from the print. Six lines of six. This was a separate script, not BagLib. Weak spots to handle: drawings, tables, and very dark scans, where it falls back to a plain straight line of the chosen thickness.

### Lectures today
- With the lecture list open, the page is 1,697 pixels long in a window of 852, so the transcript, the sections and the notes are out of sight while the video plays.
- Under the video: six buttons, the linked book, a notes field, sections, an add-section field, and the transcript in a small box of its own.

### Ayah themes
- **An Arabic set exists and is complete:** `ayah-themes-ar.db`, 2,098 of 2,098 themes, no English left in it. It is installed in the user's own copy since 2026-11-01. BagLib uses it when the interface is Arabic, and the English one when the interface is English.
- What is weak is the wording: it follows the English word by word («رفض بني إسرائيل الطعام السماوي» where one would say المنّ والسلوى), and many titles are too long for the margin.

### Research
Gemini was not signed in in the browser pane, so this was done with direct web searches.
- Pop-ups that open over the text make it hard to read beside the note, and their boxes are too small: https://tomcritchlow.com/2019/02/12/annotations/
- In Acrobat, highlighting a scan draws like a free pen, and people ask how to keep it straight; Ctrl or Shift is the usual answer, and OCR the usual advice: https://community.adobe.com/t5/acrobat-reader-discussions/how-to-highlight-in-straight-lines/m-p/10752550 . Firefox has the same request open: https://connect.mozilla.org/t5/ideas/drawing-on-pdfs-snap-to-straight-lines/idi-p/27131
- Coursera's "Save Note" keeps a picture and the words said: https://blog.coursera.org/ready-for-retention-presenting-a-unified-note-taking-experience/ . A redesign study says people hardly used the button and took screenshots: https://ldeleon.webflow.io/notes-redesign (one student project; weak evidence)
- A transcript one can search and press, with the video, helps moving in lectures; it was liked, but no gain in task results was measured: https://www.eecs.harvard.edu/~kgajos/papers/2014/kim-uist14-lecturescape.pdf
- Unverified ideas, used as ideas only: hold to straighten (Apple Notes), notes as dots on the timeline.

## The design

### 1. One note box
- **One view, not two.** It starts small and grows with the words. "Open in Notes" opens the full editor for pictures, tables and the canvas. The heavy editor loads only then.
- The source is the title ("— Al-Fatihah 1:4 · مَـٰلِكِ"). One helping line by screen: the root of a Quran word, the meaning of a poem's word, the narrator of a hadith. Nothing is shown when there is nothing to show.
- No Post, Cancel or Save. It is kept while it is written; Esc closes. Removing one can be undone.
- Colour, review card, voice, picture and "Open in Notes" stand in one row. Keys: `/`, Alt+1 to 5, Ctrl+Enter, Esc.
- It opens beside the words, not on them, and can be kept at the side.
- "/" works in every field where a note is written, also in replies and in lectures.
- Replies, status and "make this colour the usual one" stay, in ⋯.
- **Every comment is a note** in the Notes screen, in its folder. The words are the same in both places.

### 2. The highlighter
- One button. On a page with text it marks words; on a page without text it draws.
- Straight and fitted to the print. Shift draws at any angle. A small drawer has colour and thickness together; the wheel changes the thickness while drawing.
- A drawn line is a mark: it is in the marks list, takes a note, changes colour and can be removed. It is also saved into the PDF (changed by the user, 2026-12-26, KEY-827).

### 3. The lecture
- The video, the sentence being said in large letters, and one line to write in. Nothing else under the video.
- Beside it, one column: what is said, with the sections as its headings and your notes at their moments. A second tab has only your notes. Pressing a sentence goes to it.
- Sections and notes are on the timeline. The time of a note is taken when you begin to write.
- In ⋯: load or make the transcript again, the linked book, add the moment to a list, play the next one by itself, sections.
- In a narrow window the video stays at the top and the column scrolls under it.
- The first screen: go on where you stopped, then your series.

### 4. Arabic ayah themes
- (Done by a Claude agent instead, on the user's word, 2026-12-25.) Neon rewrites the 2,098 titles in the words of the Quran and of tafsir, and adds a short title for the margin where one is long. It sees the ayahs beside each title.
- A second database is not needed. The existing Arabic file is replaced after a check: same ayahs, same count, no English, no ayah text changed, and Claude reads a sample of every surah. The old file is kept.
- A choice in the Quran's options: themes in Arabic, in English, or as the interface.

## Order of work

1. The note box, with the repair of the scratchpad; first in the reader, then Quran, poetry (with one word), hadith, comments and replies.
2. The drawn highlighter.
3. The lectures, with the note line.
4. Courses: the box beside a course page. The page is a separate view that covers BagLib's own windows, so this needs a trial first.
- Alongside: the themes, by Neon.

## Data, dependencies, risks

- No new dependency and no download. A drawn line and a word in a poem fit in what is stored now (`location`, `[[poem:…#…]]`); no change to the database is expected.
- Comments written before stay as they are and open in the new box.
- Risk: the reader's comments are used by many live checks (`reader-comments-live`, `guides=marks`); they are updated with the box.
- Risk: fitting to the print on dark or complicated scans. It falls back to a plain straight line.
- Rights to the ayah themes: cleared by the user earlier (QUL data).

## As built

### The note box (KEY-821, 2026-12-25)
- One component, `notes/NoteBox.tsx`, for comments in books (`ReaderComments`) and for notes and personal comments on the Quran, hadith, poetry and lectures (`NoteSidePanel`). The personal comment's modal is gone.
- Words are kept 700 ms after the last key, and when the box, the window or BagLib is closed (`words-keeper.ts`). Blank words are never kept. An automatic write into the PDF waits until the box is left (`useMaterialSave`).
- Place: `shared/beside.ts`: the free margin beside the page, else under the words, else over them. On a hadith the pressed column counts as the words. The box re-chooses its place as it grows, until it is written in, moved or kept at the side.
- One helping line: root (Quran word), narrator (hadith), meaning from an installed dictionary (poem word); nothing when there is none (`note-help.ts`).
- A note on one word of a poem: target `poetry:…#w<number>`, its own colour and count. No database change.
- "/" with nothing after it offers six things; with a word it searches as before. It works in replies too.
- A picture and a recording are seen in the box (`note-media-preview.ts`). One press on the microphone records; closing the box ends the recording and keeps it.
- A comment changed in the Notes screen changes in an open book, and in an open box that is not being written in.
- Live checks: `scripts/note-box-live` (new; en/ar, dark, narrow), `reader-comments-live`, `key786-live`, `first-book-live`.

### Arabic ayah themes (KEY-825, 2026-12-25)
- All 1,049 places (2,098 rows, each stored twice) have a new title and a short one, written by a Sonnet agent with the ayahs beside it. Claude read every fourth title of each surah and the 19 the agent was unsure of; a script checked places, count and letters. No scholar has reviewed them.
- The file is `ayah-themes-ar.db` in the local Quran resources (git-ignored, shipped by the installer), with one new column, `short_theme`. The reader uses the column only where it exists. Ayahs, keywords and counts are as before.
- The margin of the Mushaf shows the short title; the study panel and the tooltip show the full one.
- An installed copy that differs from the one BagLib supplies is replaced at start (`QuranLibraryService.renew`), for the files BagLib makes itself (`…/ar-baglib`); the old copy goes only after the new one is in place.
- Quran options, under the themes switch: "Themes in": app language, English or Arabic. Kept with the other view settings (`themesIn`). Shown only when themes are installed in both languages.
- The English titles are the source's own and stay long; the margin cuts them after four lines, as before.
- Live check: `scripts/ayah-themes-live`.

### The drawn highlighter (KEY-822, 2026-12-25)
- The highlighter in the dock draws on a page whose text was read and has fewer than 8 letters, and which has no OCR result. On any other page it marks words as before.
- A drawn line is a `note` item whose location has `shape: "marker"`, two points, `thickness` (percent of the page's width) and `ratio` (page height for a width of one). No database change. It is in the marks list and the history as "Drawn highlight", and takes a note, comments, a colour and removal.
- It is written into the PDF and into exported copies since KEY-827, see below.
- Fitting (`shared/line-marker.ts`): the part of the page's picture round the stroke is read once in grey when the stroke begins. The tilt (up to about 1.4 degrees) with the sharpest rows is taken, then the row of print nearest to the hand, up to blank paper or the thin place between two close lines. Not sure (drawings, tables, dark scans): a level band of the chosen thickness.
- The drawer beside the dock is gone since KEY-830: everything is on the colour button, see below.
- The highlighter stays in the hand after a drawn line, also without the lock: a passage takes several lines.
- Also mended: a pressed shape on a page got a thick stretched frame.
- Live check: `node scripts/line-marker-live/run.mjs en|ar [dark] [narrow]`.

### The small bar of a highlight, and drawn lines in the PDF (KEY-827, 2026-12-26)
- Asked by the user with a picture: a dark bar right under the highlight with three buttons (comment, colour, delete), no blue outline, opacity, and drawn highlights saved in the PDF itself.
- `HighlightBar.tsx`, opened by `PdfMarkPopover` for marks on words and for drawn lines. It opens **only** by pressing the highlight itself: no longer after a highlight is made (KEY-651 did that), nor when a selection ends on one. The mark's other actions (make a card, the details) are in its right-click menu.
- The colour button opens the five colours, opacity and thickness. A change is drawn at once and kept 350 ms after the last move. The bar's place is measured once, so it does not move under the hand.
- Opacity and thickness are in the mark's `location` (no database change): `opacity` 0.1 to 1; `thickness` is percent of the page's width for a drawn line, and percent of the words' height (30 to 160) for a highlight on words. In books that are not PDFs a highlight has only a colour. Underline and strike-out have no thickness.
- The comment button on words begins a comment in the note box; on a drawn line it opens the line's own note in the same box (KEY-830).
- In the PDF a drawn line is a `/Highlight` annotation with four corners (so a slant stays a slant), `/CA` and an appearance in the page's own ink. A highlight on words whose opacity was never changed is written exactly as before, so no file is rewritten because of this.
- Live check: `scripts/line-marker-live`, which now also reads the saved file with another PDF program (`render.py`).

### The highlighter's colour button, pressing, slanted lines (KEY-830, 2026-12-26)
- Asked by the user. The dock's colour button opens one panel (`ToolDockInk.tsx`): colours, a sample, opacity, thickness, and on a page without text "Fit the print". It never opens by itself; a press elsewhere or Escape closes it.
- The choices are kept in `baglib.reader.marker.v1` (`opacity`, `wordOpacity`, `wordThickness` beside `size` and `fit`). A new highlight stores them in its location only when they differ from the usual ones, so files are written as before.
- With the highlighter in the hand a press (under 6 px of movement) on a mark opens it; on nothing it does nothing. On words the page's own press does the same. Escape closes the small bar before it puts the tool away.
- A stroke is level until the hand is 15 degrees off, after at least 24 px; then it is a free line, and level again under 11 degrees, so it does not flicker (`strokeIsFree`). Shift still makes it free at once. A free line is as tall as the print where it began.
- The comment of a drawn line is that line's own `noteContent`, opened in `CommentWindow`. Emptying or deleting it there takes away the words, not the line. A line with words has a small sign at its end. `commentPlace` stays null for it, so it is not listed or written to the PDF twice.

### The lectures (KEY-823, 2026-12-26)
- **One lecture:** the video, the sentence being said, and one line to write in. Beside it one column: what is said, with your notes after their sentences, or your notes alone. Everything else is in the ⋯ menu. The two layouts (study and overlay) and the list beside the player are gone.
- **The line** (`LectureNoteLine.tsx`) is the light editor, with "/" and #tags. The moment is taken at the first word and stays while the lecture plays on. Enter keeps the note. A picture of the moment stands in the line and goes into the same note. Words left without Enter become a note when the lecture is left, and a draft survives a closed window.
- **Notes** are ordinary study notes with a `[[media:…]]` link, as before. A note is shown as a card only by its own words, and is changed in place when it holds one moment; a longer note opens in Notes.
- **The timeline** is split into the sections, with a yellow pin for each note. Without sections it is one line.
- **All lectures** (`LectureHome.tsx`): the last one heard on top with its last note (or the next in the series, when that one was heard to the end), then every series with how much is heard, then lectures in no series. Search finds titles, series and what is said; a sentence opens at its moment. A lecture is moved by dragging, or by its menu.
- **Data:** no database change. The length of each lecture is a setting (`media.lecture-durations.v1`), read once from the file. The day it was last heard comes from the progress already kept.
- The text file that comes with a new lecture can be searched at once, without opening the lecture first.
- In a window under 820 px the video is at the top, then the line, then the column; the large sentence is left out, because the column shows it.
- Back and forward ten seconds and the small window moved to the ⋯ menu; the keys J, L, K, F, M, C and the arrows work as before. The sound slider shows when the pointer is on its button.
- Live check: `node scripts/lecture-page-live/run.mjs en|ar [dark] [narrow]`.

### Folded series, Show more, picture notes (KEY-831, 2026-12-26)
- The title of a series folds its lectures (`baglib.lectures.folded.v1`). A search shows what it finds in folded series too.
- A long series shows two rows, as many cards as fit the window; the next row fades out under "Show more". A list only one card longer is shown whole.
- "Picture note" is a named button in the lecture's line and in the bar over a course. On a course page the largest visible video is captured without the black at its sides (the whole page when there is none); the picture and a link to its moment (`?t=`) go into the open note of that page, or a new one.
- **Fault found and mended:** a lecture's picture was named as `![[media:…:shot|…]]`, which only the lecture page could draw; the Notes screen showed the code. A picture is now an ordinary picture of the note, after the link to its moment. Notes from before are changed once, at the first reading of the notes (`shotsAsPictures`); the old files stay and the note's history has the old text.

### The note box beside a course (KEY-824, 2026-12-26)
- **The trial:** the course page is a live view over BagLib's own windows, so a box cannot lie on it. It works beside it: the page becomes narrower (344 px), or shorter in a window under 768 px, and the box stands in the room that is left. The page stays live and a lecture plays on. This is what was built.
- One "Note" button takes the place of "Clip to note", "Page link" and "New note". It reads the words selected on the page, as before only when it is pressed, and opens the box. "What is left" and the box take turns in the same place.
- The note is an ordinary one: the page's words as a quote, then `— [page](address)`, then one's own words. So it is still found among the notes of its course. No database change.
- Earlier notes of the same page stand under the new one and go on in the same box. Notes made with the old buttons count, when nothing was written before the quote or the link.
- `placeholderBounds` hides the live page for the box, its menus and its "/" list only where they really lie on it (moved there by hand, for example); then a still picture stays, as for any window.
- Live check: `node scripts/course-note-live/run.mjs en|ar [dark] [narrow]`, against a small stand-in, not Coursera itself.
- KEY-832 (2026-12-26): a lecture video on the full screen has the whole window; while it does, the room BagLib leaves for the page is only remembered. Checked with the user's account on Coursera itself: a reading, a practice quiz (nothing chosen or submitted) and full screen, three times.
- KEY-834 (2026-12-26, the user): the Arabic ayah themes of KEY-825 are out of BagLib until a scholar has read them. The text is kept outside the app, in `.baglib-data/ayah-themes/ayah-themes-ar.for-review.db` (local). The choice of language stays in both interfaces, with Arabic greyed ("Coming soon, inshallah"). Long English themes show four lines and open on a press.
