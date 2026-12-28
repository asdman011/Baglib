# 11 · Notes

<!-- Written by docs/design/tools/design.mjs. Do not edit by hand: answers go into designs.json, words into the design itself. -->

Your own words: writing, folders, finding, comments, lists, taking notes out.

- **State:** drawn; suggestions wait · Jira KEY-912
- **Design:** https://claude.ai/artifact/Krf79USCaWUnsu7TuN8VNU (private to the user) · saved 2026-12-28, version 1798474662-b3fa
- **The app has changed since; not shown here yet:** NOT-01 and NOT-02 are repaired (28 December 2026); the pictures still show the app before it
- **Pictures:** 195. A name in `this form` is a picture: `docs/design/previews/notes/<name>.webp`. Its page is `docs/design/canvases/notes/<name>.dc.html`, and online it is `<design>#artboard-<name>`.
- **Names:** `…-now` is the app as it is, `…-better` the drawn suggestion, `ar-…` the Arabic interface.
- **Not tried:** A real microphone, choosing files in the windows of Windows, the share window of Windows, answers of an AI, dragging a source into a note, the board of tasks on the canvas, an installed dictionary, a touch screen, everything with the keyboard alone.

## Suggestions

### NOT-01 · A note on a book can lose its title and its tags

Broken · Small work · **Repaired on 28 December 2026 (KEY-913)** · `not-home-01-now` `not-home-01-better` `ar-not-home-01-now` `ar-not-home-01-better`

- Now: When BagLib has just started and the newest note belongs to a book, it opens with its first words as the title and without tags. Its own title was “Unity of knowledge”, with the tag “method”. As soon as you change a word, the wrong title is saved and the tags are gone. It came three times out of three.
- Change: The note opens only when it has been read in full.
- Gain: What you wrote stays as you wrote it.

### NOT-02 · A button in this bar erases the words you chose

Broken · Small work · **Repaired on 28 December 2026 (KEY-914)** · `not-words-02-now` `not-words-02-better` `ar-not-words-02-now` `ar-not-words-02-better`

- Now: The last button before the three dots turns the words into a second document. BagLib has no second documents, so the words are not saved.
- Change: The button goes away, in the bar, in the “/” menu and behind “[[”.
- Gain: No press can take your words.

### NOT-03 · The “/” menu hides what BagLib is best at

Confusing · Medium work · **Waiting for the user** · `not-write-02-now` `not-write-02-better` `ar-not-write-02-now` `ar-not-write-02-better`

- Now: Of about 60 commands you see three. They begin with “Attachment”, “PDF” and “Link”. Ayah, hadith, poem and book come last. About 45 names are only in English, also in the Arabic app.
- Change: Three small groups, all to be seen: from your library, write, add. In your language, with the short word to type.
- Gain: An ayah in your note with one press.

### NOT-04 · Nine signs without names, some only in English

Confusing · Medium work · **Waiting for the user** · `not-words-01-now` `not-words-01-better` `ar-not-words-01-now` `ar-not-words-01-better`

- Now: The names of the signs are only in English, also in the Arabic app. BagLib’s own colours for highlighting are not there.
- Change: What you use when you study: bold, five highlight colours, comment, link. The rest behind the three dots.
- Gain: The same colours as in your books.

### NOT-06 · Looking for «النيات» does not bring the famous hadith first

Confusing · Medium work · **Waiting for the user** · `not-write-06-now` `not-write-06-better` `ar-not-write-06-now` `ar-not-write-06-better`

- Now: The first two results are from Musnad Ahmad. Sahih al-Bukhari 1 is not among the first ones. The window has the plain grey style of another program and an old scroll bar.
- Change: The two Sahihs first, only the words of the hadith, and its name in amber. Enter puts it into the note.
- Gain: You find the hadith you mean.

### NOT-07 · Details: a small window full of technical words

Confusing · Medium work · **Waiting for the user** · `not-know-01-now` `not-know-01-better` `ar-not-know-01-now` `ar-not-know-01-better`

- Now: It covers the note. The names of its parts break into three lines. Inside stand “Backlinks”, “Use surviving tags and collections…”, “Restore pre-undo version”, “bytes: 26262081”. Comments are hidden behind one more fold.
- Change: A panel beside the note with three parts: linked notes, comments, older versions.
- Gain: You read the note and its comments together.

### NOT-08 · Three boxes all say “All notes”

Confusing · Small work · **Waiting for the user** · `not-find-05-now` `not-find-05-better` `ar-not-find-05-now` `ar-not-find-05-better`

- Now: Show, Tag and Author all say “All notes”. “Book-attached notes” then opens a second box, and all notes stay in the list until you use it. “Open questions” takes the list away and shows settings and a trash instead.
- Change: Each box says what it is about: any tag, any book, any author. What is not finished stands below, with its number.
- Gain: You see what each choice will do.

### NOT-11 · The message speaks of “unavailable sources”

Confusing · Small work · **Waiting for the user** · `not-state-01-now` `not-state-01-better` `ar-not-state-01-now` `ar-not-state-01-better`

- Now: “Unavailable source: study notes · Unavailable source: library and knowledge notes” in a box over the whole width. Three old notes stay below it, under wrong titles.
- Change: One sentence: they are still on your computer. And “Try again”.
- Gain: You are not afraid for your notes.

### NOT-19 · A folder is gone at one press

Confusing · Small work · **Waiting for the user** · `not-fold-05-now` `not-fold-05-better` `ar-not-fold-05-now` `ar-not-fold-05-better`

- Now: “Words and terms” has gone at one press. BagLib does not ask, does not say so, and offers no way back. The notes themselves stay. After deleting a note there is an “Undo”.
- Change: The same small message as for a note, with “Undo”.
- Gain: A wrong press costs nothing.

### NOT-05 · An ayah in the text looks unlike an ayah above it

Untidy · Medium work · **Waiting for the user** · `not-write-05-now` `not-write-05-better` `ar-not-write-05-now` `ar-not-write-05-better`

- Now: A green card and an underlined “1:5”. You decided that a dash and a name in amber say where a text is from: “— Al-Fatihah 1:5”. The same card carries hadiths, verses and passages from books.
- Change: The same passage as at the top of a note: Amiri, the amber line, the name of the surah.
- Gain: You know at once what is the Quran and what is yours.

### NOT-09 · Lists still have the old look

Untidy · Medium work · **Waiting for the user** · `not-lists-01-now` `not-lists-01-better` `ar-not-lists-01-now` `ar-not-lists-01-better`

- Now: Amber frames, though amber is for sources only. Eight chips, five of them with “0”. Ayah and hadith in small letters on one line, and three buttons with frames.
- Change: The same three panes as the notes: the lists, and what is in one, in Amiri with its source.
- Gain: It reads like a page, not like a table.

### NOT-10 · Nothing found is said twice

Untidy · Small work · **Waiting for the user** · `not-find-03-now` `not-find-03-better` `ar-not-find-03-now` `ar-not-find-03-better`

- Now: The list and the page beside it both say that there is nothing, each with a “New note” button. The note you had open is gone.
- Change: One sentence in the list, “Look everywhere”, and the open note stays.
- Gain: You do not lose your place.

### NOT-12 · Raw signs and bright blue in your text

Untidy · Small work · **Waiting for the user** · `not-note-01-now` `not-note-01-better` `ar-not-note-01-now` `ar-not-note-01-better`

- Now: A box to remember shows its sign “[!tip]” instead of a box. Bullets, numbers and ticks are bright blue, a colour that BagLib has nowhere else.
- Change: A real box, and bullets and ticks in the green of BagLib.
- Gain: Your page looks finished.

### NOT-13 · The options for Word push the whole page down

Untidy · Small work · **Waiting for the user** · `not-out-04-now` `not-out-04-better` `ar-not-out-04-now` `ar-not-out-04-better`

- Now: A box across the whole screen, above the notes. PDF, web page and Markdown have no options at all.
- Change: One window for all four: what it is for, page size, contents.
- Gain: One way to take a note out.

### NOT-14 · The recorder is a box in a box

Untidy · Small work · **Waiting for the user** · `not-write-12-now` `not-write-12-better` `ar-not-write-12-now` `ar-not-write-12-better`

- Now: A frame in a frame, “0:00”, an empty pill without a name, and a select box, while nothing is being recorded yet.
- Change: One line: a red button, the microphone, and whether it is also written down.
- Gain: You press and speak.

### NOT-15 · The canvas looks like another program

Untidy · Medium work · **Waiting for the user** · `not-note-07-now` `not-note-07-better` `ar-not-note-07-now` `ar-not-note-07-better`

- Now: In the dark theme the canvas is black and grey, while BagLib is dark blue. The tools are small coloured pictures of pens and paper, and their names are only in English.
- Change: The colours of BagLib, plain signs, and names in your language.
- Gain: You feel that you are still in your note.

### NOT-16 · A long title is cut off, also in the open note

Untidy · Small work · **Waiting for the user** · `not-note-05-now` `not-note-05-better` `ar-not-note-05-now` `ar-not-note-05-better`

- Now: The title ends in “…” even in the open note, where there is room below it. You can only read the rest by moving through it.
- Change: The title goes on in a second line.
- Gain: You read what you wrote.

### NOT-18 · A “/” you gave up stays as a note

Untidy · Small work · **Waiting for the user** · `not-write-03-now` `ar-not-write-03-now`

- Now: If you type “/” or “/quran” and then change your mind, a note called “/quran” stays in your list.
- Change: A note that holds nothing else is not kept.
- Gain: Your list holds only what you wrote.

### NOT-20 · An empty title above the title you wrote

Untidy · Small work · **Waiting for the user** · `not-note-03-now` `not-note-03-better` `ar-not-note-03-now` `ar-not-note-03-better`

- Now: The note begins with a heading, “Plan for chapter three”, and the list uses it as the title. The page still shows a grey “Title of the note” above it.
- Change: The first heading becomes the title, and stands there once.
- Gain: No empty line at the top.

### NOT-17 · “[[” does not offer your own notes

Idea · Medium work · **Waiting for the user** · `not-write-09-now` `not-write-09-better` `ar-not-write-09-now` `ar-not-write-09-better`

- Now: Many people know “[[” from other programs. BagLib opens a small English window that only offers to create an “Untitled” document, and that leads to the loss in NOT-02.
- Change: “[[” lists your notes while you type.
- Gain: Your notes grow together.

## Scenarios

### Opening and folders

- **Opening Notes** · `not-home-01-now` `not-home-01-better` `ar-not-home-01-now` `ar-not-home-01-better` · NOT-01
  - The three panes you approved: folders, notes, and the open note with its passage and its source.
- **After the start: a title of your own is lost** · `not-home-02-now` · NOT-01
  - NOT-01 here: The title in the list and the one in the note are not the same any more.
- **All folders open** · `not-fold-01-now` `ar-not-fold-01-now`
  - The books, the surahs and your own folders in one tree.
- **A folder of your own** · `not-fold-02-now` `ar-not-fold-02-now`
  - Folders inside folders. The search says where it looks.
- **The menu of a folder** · `not-fold-03-now` `ar-not-fold-03-now`
  - New folder inside, rename, move, delete.
- **The menu of a fixed folder** · `not-fold-03b-now`
  - Quran, Sunnah and Library can only be moved.
- **A new folder** · `not-fold-04-now` `ar-not-fold-04-now`
  - You write its name where it will stand.
- **A folder is deleted** · `not-fold-05-now` `not-fold-05-better` `ar-not-fold-05-now` `ar-not-fold-05-better` · NOT-19

### An open note

- **A note on an ayah** · `not-note-01-now` `not-note-01-better` `ar-not-note-01-now` `ar-not-note-01-better` · NOT-12
- **A note on a hadith** · `not-note-02-now` `ar-not-note-02-now`
  - Its place, title, tag and source, then your words.
- **A note with a table** · `not-note-03-now` `not-note-03-better` `ar-not-note-03-now` `ar-not-note-03-better` · NOT-20
- **A long note** · `not-note-04-now` `ar-not-note-04-now`
  - The small lines at the edge are the headings. Press one to go there.
- **A very long title, and 273 notes** · `not-note-05-now` `not-note-05-better` `ar-not-note-05-now` `ar-not-note-05-better` · NOT-16
  - Opens as fast as with ten notes, and only draws the rows you see.
- **Only the note** · `not-note-06-now` `ar-not-note-06-now`
  - Folders and list step aside.
- **The canvas** · `not-note-07-now` `not-note-07-better` `ar-not-note-07-now` `ar-not-note-07-better` · NOT-15
- **The canvas in the other theme** · `not-note-08-now` `ar-not-note-08-now` · NOT-15
  - NOT-15 here: Black and grey instead of dark blue.

### Writing

- **A new note** · `not-write-01-now` `ar-not-write-01-now`
  - Ready to write at once. It goes into the folder you are in.
- **The menu behind “/”** · `not-write-02-now` `not-write-02-better` `ar-not-write-02-now` `ar-not-write-02-better` · NOT-03
- **Looking for “/qu”** · `not-write-03-now` `ar-not-write-03-now` · NOT-03, NOT-18
  - NOT-03 here: “Inline equation” and “Equation” come before the Quran.
- **Choosing an ayah** · `not-write-04-now` `ar-not-write-04-now` · NOT-06
  - NOT-06 here: A window in the plain grey style of another program. Before you type it says “No results”.
- **The ayah in your note** · `not-write-05-now` `not-write-05-better` `ar-not-write-05-now` `ar-not-write-05-better` · NOT-05
- **Choosing a hadith** · `not-write-06-now` `not-write-06-better` `ar-not-write-06-now` `ar-not-write-06-better` · NOT-06
- **The hadith in your note** · `not-write-07-now` `ar-not-write-07-now` · NOT-05
  - NOT-05 here: The green card again. The number 6655 stands in it twice.
- **Choosing verses** · `not-write-07b-now` · NOT-06
  - NOT-06 here: The poem of Imru’ al-Qays is not first for «قفا نبك» here either.
- **No dictionary yet** · `not-write-08-now` `not-write-08-better` `ar-not-write-08-now` `ar-not-write-08-better` · NOT-06
  - NOT-06 here: It says “Search failed”. The truth is that no dictionary has been added.
- **A person** · `not-write-08b-now`
  - The name becomes a link to the page of this scholar.
- **Linking to another note** · `not-write-09-now` `not-write-09-better` `ar-not-write-09-now` `ar-not-write-09-better` · NOT-17
- **Templates** · `not-write-10-now` `ar-not-write-10-now`
  - Six, each with one line that says what it is for.
- **A template is used** · `not-write-11-now` `ar-not-write-11-now`
  - It says so, and you can write at once.
- **A voice note** · `not-write-12-now` `not-write-12-better` `ar-not-write-12-now` `ar-not-write-12-better` · NOT-14

### Chosen words

- **The bar over chosen words** · `not-words-01-now` `not-words-01-better` `ar-not-words-01-now` `ar-not-words-01-better` · NOT-04
- **“Create Linked Doc” takes your words away** · `not-words-02-now` `not-words-02-better` `ar-not-words-02-now` `ar-not-words-02-better` · NOT-02
- **After opening the note again** · `not-words-03-now` `ar-not-words-03-now` · NOT-02
  - NOT-02 here: “Deleted doc” stands where your words were. An earlier version can be brought back under Details.
- **Colours** · `not-words-04-now` `not-words-04-better` `ar-not-words-04-now` `ar-not-words-04-better` · NOT-04
  - NOT-04 here: 18 colours as a list of English words.
- **Coloured** · `not-words-05-now` `ar-not-words-05-now`
  - The colour is still there when you open the note again, and later.

### The menu of a note

- **The menu of the open note** · `not-menu-01-now` `ar-not-menu-01-now`
  - The one menu you approved, in four groups.
- **Right-click in the list** · `not-menu-02-now` `ar-not-menu-02-now`
  - The same menu.
- **Save to lists** · `not-menu-03-now` `ar-not-menu-03-now` · NOT-01
  - NOT-01 here: The title above is the wrong one from the start.
  - Starred, your lists, or a new one.
- **Add to a folder** · `not-menu-04-now` `ar-not-menu-04-now`
  - With the way to it: “Sunday lesson › Chapter three”.
- **Export** · `not-menu-05-now` `ar-not-menu-05-now`
  - PDF, web page, Word and Markdown.
- **More actions** · `not-menu-06-now` `ar-not-menu-06-now`
  - Picture, voice, templates, details, explain it back.
- **A note is deleted** · `not-menu-07-now` `ar-not-menu-07-now`
  - No question, but “Undo”.

### Searching and sorting

- **Searching** · `not-find-01-now` `ar-not-find-01-now`
  - Looks in titles, text and tags.
- **A tag** · `not-find-02-now`
  - Found by its tag.
- **Nothing found** · `not-find-03-now` `not-find-03-better` `ar-not-find-03-now` `ar-not-find-03-better` · NOT-10
- **No notes yet** · `not-find-04-now` `not-find-04-better` `ar-not-find-04-now` `ar-not-find-04-better` · NOT-10
  - NOT-10 here: The same twice. It does not show how notes begin.
- **Sort and filter** · `not-find-05-now` `not-find-05-better` `ar-not-find-05-now` `ar-not-find-05-better` · NOT-08
- **With one tag** · `not-find-06-now` `ar-not-find-06-now`
  - The choice stands under the search, with its own ×.
- **“Open questions and follow-up”** · `not-find-07-now` `not-find-07-better` `ar-not-find-07-now` `ar-not-find-07-better` · NOT-08
  - NOT-08 here: No notes any more, but “versions: 9 · bytes: 15574” and “Knowledge trash”.
- **“Book-attached notes”** · `not-find-08-now` `ar-not-find-08-now` · NOT-08
  - NOT-08 here: A second box, and still all notes.
- **“With a link that leads nowhere”** · `not-find-09-now` · NOT-02
  - NOT-02 here: It finds nothing, although this note has lost its words to such a link.

### Details, comments and older versions

- **Linked notes** · `not-know-01-now` `not-know-01-better` `ar-not-know-01-now` `ar-not-know-01-better` · NOT-07
- **Changes and comments** · `not-know-02-now` `ar-not-know-02-now` · NOT-07
  - NOT-07 here: You chose this part, and get one line to open.
- **A comment** · `not-know-03-now` `not-know-03-better` `ar-not-know-03-now` `ar-not-know-03-better` · NOT-07
  - NOT-07 here: The comment is small, the technical lines are many.
- **The note shows it** · `not-know-03b-now`
  - A small number in the list says that a comment is open.
- **Open questions** · `not-know-04-now` `ar-not-know-04-now` · NOT-07
  - NOT-07 here: Settings and a trash instead of your questions.
- **An older version** · `not-know-06-now` `not-know-06-better` `ar-not-know-06-now` `ar-not-know-06-better` · NOT-07
  - NOT-07 here: The whole text in a tiny box with its signs. What changed is not shown.
- **Explain it back** · `not-know-05-now` `ar-not-know-05-now`
  - First your own words, then the comparison. No answer was asked for.

### Lists

- **Your lists** · `not-lists-01-now` `not-lists-01-better` `ar-not-lists-01-now` `ar-not-lists-01-better` · NOT-09
- **A new list** · `not-lists-02-now` `ar-not-lists-02-now` · NOT-09
  - NOT-09 here: The main button is amber here, elsewhere it is green.
- **Right-click on a list** · `not-lists-03-now`
  - Move it up or down.
- **Lists of the Quran** · `not-lists-04-now` `ar-not-lists-04-now` · NOT-09
  - NOT-09 here: The same lists in a third look.

### Bringing in and taking out

- **More options** · `not-out-01-now` `ar-not-out-01-now`
  - Export, import, settings.
- **All notes** · `not-out-02-now` `ar-not-out-02-now`
  - In folders like here, or in one file.
- **Bringing in** · `not-out-03-now` `ar-not-out-03-now` · FND-10
  - FND-10 here: “Baglib” here, “BagLib” elsewhere.
- **One note as a Word file** · `not-out-04-now` `not-out-04-better` `ar-not-out-04-now` `ar-not-out-04-better` · NOT-13

### Waiting, faults, sizes and settings

- **Notes could not be read** · `not-state-01-now` `not-state-01-better` `ar-not-state-01-now` `ar-not-state-01-better` · NOT-11
- **Loading** · `not-state-02-now` `not-state-02-better` `ar-not-state-02-now` `ar-not-state-02-better` · NOT-01
  - NOT-01 here: The notes under the grey bars have wrong titles and can already be opened.
- **Changed in two places** · `not-state-03-now` `ar-not-state-03-now`
  - Nothing is lost. You choose which text stays, and the other one is in the older versions.
- **A smaller window** · `not-size-01-now` `ar-not-size-01-now`
  - All three panes fit.
- **The smallest window** · `not-size-02-now` `ar-not-size-02-now` · QRN-21
  - QRN-21 here: The button of the assistant lies on the end of the last line.
  - Only the note, with a way back to the list.
- **The list in the smallest window** · `not-size-03-now` `ar-not-size-03-now`
  - Then the list, and from there the folders.
- **A large screen** · `not-size-04-now` `ar-not-size-04-now`
  - The lines of the note do not get too long.
- **In the other theme** · `not-state-05-now` `ar-not-state-05-now`
  - English in the dark theme, Arabic in the light one.
- **“Settings for this screen”** · `not-state-06-now` `ar-not-state-06-now`
  - Opens the settings of Notes.

## Other pages

### Overview

- Overview · `Main`
