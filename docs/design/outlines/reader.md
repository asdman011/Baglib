# 06 · Reader

<!-- Written by docs/design/tools/design.mjs. Do not edit by hand: answers go into designs.json, words into the design itself. -->

Reading and marking PDF, EPUB and plain text.

- **State:** drawn; suggestions wait · Jira KEY-867
- **Design:** https://claude.ai/artifact/3gqSwwixgGwtiXoGY9JvFw (private to the user) · saved 2026-12-29, version 1798513335-4e2d
- **Pictures:** 203. A name in `this form` is a picture: `docs/design/previews/reader/<name>.webp`. Its page is `docs/design/canvases/reader/<name>.dc.html`, and online it is `<design>#artboard-<name>`.
- **Names:** `…-now` is the app as it is, `…-was` how it looked before a suggestion was built, `…-better` the drawn suggestion that is still open, `ar-…` the Arabic interface.
- **Not tried:** The sound of reading aloud (the test copy has no voice), the Wikipedia link, some small filter and customise buttons.

## Suggestions

### RDR-01 · “Start Auto-Scroll” jumps to the last page of a PDF

Broken · Medium work · **Repaired on 28 December 2026** · `read-hear-04-now` `ar-read-hear-04-now`

- How it was: We began on page 11. About a second later the book stood on its last page. The place is lost. In an EPUB it scrolls as it should.
- Now: The page moves slowly from where you are. A small bar has pause, slower, faster and stop.
- Gain: You can read without touching anything.

### RDR-02 · Without a voice, reading aloud runs to the last page and your place is lost

Broken · Small work · **Repaired on 28 December 2026** · `read-hear-03-now` `ar-read-hear-03-now`

- How it was: We began on page 2. No voice could read, so the player counted through every sentence in silence. After four seconds the book stood on its last page. Your computer has voices for English and Japanese, none for Arabic.
- Now: The player stops at the same sentence, says why, and shows how to add a voice.
- Gain: You keep your place, and know what is missing.

### RDR-03 · Words taken from an Arabic PDF are saved with letters in the wrong order

Broken · Medium work · **Repaired on 28 December 2026** · `read-panel-04-was` `read-panel-04-now` `read-panel-04-better` `ar-read-panel-04-was` `ar-read-panel-04-now` `ar-read-panel-04-better`

- How it was: The page says «نفسها. وهذا سطر»; the saved mark says «هوذا». In a real Arabic book «العالمين» became «العاملني» and «وغيرهما» became «وغريمها». Notes, cards, quotes and the dictionary get the wrong words too.
- Now: BagLib reads the letters in their true order before it saves them.
- Gain: Your notes and cards say what the book says.

### RDR-04 · The easy reading view shows Arabic PDFs as scattered letters

Broken · Medium work · **Repaired on 28 December 2026** · `read-look-05-now` `ar-read-look-05-now`

- How it was: Every letter stands alone and the lines cannot be read. The same happens with your real Arabic book. In English the view works.
- Now: The words are joined as on the page, chapter by chapter.
- Gain: Large, calm letters for Arabic books, for which this view is most useful.

### RDR-05 · Two pages of an Arabic EPUB stand in the wrong order

Broken · Small work · **Repaired on 28 December 2026** · `ar-read-look-08-now`

- How it was: The first page stands at the left and the second at the right. An Arabic book begins at the right, and Arabic PDFs do it correctly here.
- Now: The first page at the right.
- Gain: You can read an Arabic EPUB like an open book.

### RDR-06 · In some Arabic PDFs the search says that a word is not there, although you see it

Broken · Medium work · **Repaired on 28 December 2026** · `ar-read-find-05-now`

- How it was: «القارئ» stands on this page four times, and BagLib finds nothing. It happens in PDFs saved from a web browser. In your real Arabic book the search works: we tried four words.
- Now: BagLib puts the letters together the way they are read, then searches.
- Gain: What you see on the page can be found.

### RDR-07 · The found word is not marked on the page

Confusing · Medium work · **Built on 29 December 2026 (KEY-956)** · `read-find-02-was` `read-find-02-now` `ar-read-find-02-was` `ar-read-find-02-now`

- How it was: The page opens, but nothing on it shows where the word stands. The Enter key skips the first result and shows the second, “2/120”. In a long list the chosen result scrolls out of sight.
- Now: Every place on the page is coloured, the chosen one strongly. Enter goes to the first result, and the list follows.
- Gain: You see the word at once instead of reading the page for it.

### RDR-08 · The same marks stand in two lists with two designs

Confusing · Medium work · **Waiting for the user** · `read-panel-04-was` `read-panel-04-now` `read-panel-04-better` `ar-read-panel-04-was` `ar-read-panel-04-now` `ar-read-panel-04-better`

- Now: “Marks” and “Notes” both show your highlights, notes and bookmarks. One has six choice fields and small cards, the other tabs, circles and large cards, called “Annotations & Notes Log”. Only one can export, only the other can sort.
- Change: One list called “Marks”: search, one filter, kinds, and the marks by page. Export and “put them in a note” stand at its end.
- Gain: You never look for a note in the wrong list.

### RDR-09 · The bar at selected words has 17 pictures without a word

Confusing · Medium work · **Built on 29 December 2026 (KEY-956)** · `read-mark-01-was` `read-mark-01-now` `ar-read-mark-01-was` `ar-read-mark-01-now`

- How it was: Five colours and twelve small pictures. A book, a stack, a spark, headphones: what each does shows only when the pointer rests on it. Two of them make a card, “Knowledge card” and “Make a card”.
- Now: Colours first, then five actions with their names: Note, Card, Look up, Ask, Copy with source. The rest is under “…”.
- Gain: You see what you can do, and nothing is lost.

### RDR-10 · The window “Reader Plugins” shows program code

Confusing · Small work · **Built on 29 December 2026 (KEY-967)** · `read-look-07-was` `read-look-07-now` `ar-read-look-07-was` `ar-read-look-07-now`

- How it was: Lines of code stand under each extra. The names are “Classical Turath Typography” and “Arabic Morphology Engine”, with version numbers and “Author: Baglib Core”. The switches are purple and have no name for a screen reader.
- Now: Three lines: what it is called, what it does, a switch.
- Gain: You can decide without knowing how it is made.

### RDR-11 · In a PDF most of the text settings do nothing

Confusing · Small work · **Waiting for the user** · `read-look-01-now` `read-look-01-better` `ar-read-look-01-now` `ar-read-look-01-better`

- Now: Of the window “Typography & Display” only light and contrast change a PDF. The five colours, the font, its size, the lines, the margins and the paragraphs do nothing, and nothing says so. The top of the window with its title lies under the bar. “px: 18” is the wrong way round.
- Change: For a PDF: light, contrast and empty margins, and one sentence why the letters cannot change, with a button to the easy reading view.
- Gain: Every control you see works.

### RDR-12 · The menu “…” hides the useful things behind five groups

Confusing · Medium work · **Built on 29 December 2026 (KEY-956)** · `read-menu-01-was` `read-menu-01-now` `ar-read-menu-01-was` `ar-read-menu-01-now`

- How it was: Read aloud, bookmark and lists lie two steps deep, in a group called “Study & panels”. Around 40 entries stand in five groups. Many repeat what the bar already has: pages, size, the panel, PDF tools.
- Now: One short list. Reading aids first, then keeping the page, then letters and file. What is on the bar is not repeated.
- Gain: You find “Read aloud” at the first look.

### RDR-13 · “Fit Entire Page” changes nothing you can see in an EPUB

Confusing · Medium work · **Waiting for the user** · `read-look-04-now` `read-look-04-better` `ar-read-look-04-now` `ar-read-look-04-better`

- Now: The page stays longer than the window and must be scrolled. Quietly the button puts the size of the letters and the margins back to their first values.
- Change: A page ends where the window ends: no scrolling, just turning. The letters keep your size.
- Gain: It reads like a book.

### RDR-24 · Copying the source invents an edition

Confusing · Small work · **Built on 29 December 2026 (KEY-956)** · `read-mark-01-was` `read-mark-01-now` `ar-read-mark-01-was` `ar-read-mark-01-now`

- How it was: “Copy Scholarly Citation” copies only the source, not your words. When BagLib does not know the edition, it writes “Private edition”, in Arabic «طبعة خاصة». No message says that something was copied.
- Now: “Copy with source” copies the words and their source. What BagLib does not know is left out. A short message says “Copied”.
- Gain: You can paste it into your work without correcting it.

### RDR-14 · With the panel open, an empty block stands above it and the words in the bar are cut

Untidy · Medium work · **Waiting for the user** · `read-panel-01-was` `read-panel-01-now` `read-panel-01-better` `ar-read-panel-01-was` `ar-read-panel-01-now` `ar-read-panel-01-better`

- Now: The panel pushes the bar aside. Above the panel an empty beige block is left, and in the bar “Convert” becomes “Conver”, at a smaller window “Organize” becomes “Or”.
- Change: The bar keeps its full width. The panel begins under it, with its places and one close button in one row.
- Gain: Nothing is cut, and the panel has more room.

### RDR-15 · The places of the panel have a second title, a second close button and rows that run over the edge

Untidy · Small work · **Built on 29 December 2026 (KEY-967)** · `read-panel-01-was` `read-panel-01-now` `read-panel-01-better` `ar-read-panel-01-was` `ar-read-panel-01-now` `ar-read-panel-01-better`

- How it was: “Table of Contents” breaks into two lines, and the pin at the end is cut off by the edge. Search and Notes have a title and a close button of their own under those of the panel.
- Now: Short names in one row: Chapters, Pages, Bookmarks. One title, one close button.
- Gain: Less to read before you reach your list.

### RDR-16 · Messages and lists use working names

Untidy · Small work · **Built on 29 December 2026 (KEY-967)** · `read-mark-07b-was` `read-mark-07b-now` `ar-read-mark-07b-was` `ar-read-mark-07b-now`

- How it was: After undoing, one message still says “Mark deleted. Undo” and a second one says “Undid highlight — move to trash (from Reader)”. A note is called “Comment on the page (C)”. An underline is saved as “Highlight”. The window with the reading keys is headed “Radiant Reader”.
- Now: One short message: “The highlight is back.” Each thing has one name everywhere: highlight, underline, note, bookmark.
- Gain: The app speaks like a person.

### RDR-17 · Each time BagLib saves, the buttons in the bar jump

Untidy · Small work · **Built on 29 December 2026 (KEY-967)** · `read-more-04-was` `read-more-04-now` `ar-read-more-04-was` `ar-read-more-04-now`

- How it was: “Saving to the file…” appears in the middle of the bar for two seconds and pushes the pages, the size and the search to the side. It happens after every highlight.
- Now: The save button shows a small tick. Nothing moves.
- Gain: The button you want to press stays where it is.

### RDR-18 · The marking tools stand beside a book that is not there

Untidy · Small work · **Built on 29 December 2026 (KEY-967)** · `read-more-02-was` `read-more-02-now` `ar-read-more-02-was` `ar-read-more-02-now`

- How it was: The window says clearly what happened. The toolbar stays beside it although there is nothing to mark.
- Now: Only the message and its three buttons, and one sentence that your marks are safe.
- Gain: You are not afraid for your notes.

### RDR-19 · The bar stays behind the card window

Untidy · Small work · **Built on 30 December 2026 (KEY-973)** · `read-word-01-was` `read-word-01-now` `ar-read-word-01-was` `ar-read-word-01-now`

- How it was: The bar of the selected words stays open and looks out from under the window, here and in “Knowledge card”. The window lies on the sentence the card is about.
- Now: The bar goes when a window opens, and the window stands beside the page.
- Gain: You can read the sentence while you write the question.

### RDR-20 · The head of the note box cuts off the page number

Untidy · Small work · **Built on 29 December 2026 (KEY-967)** · `read-note-02-was` `read-note-02-now` `ar-read-note-02-was` `ar-read-note-02-now`

- How it was: The line begins with the author and the title. With a longer title the end is cut, and the page number stands at the end.
- Now: The page comes first, then the title.
- Gain: You always see which page a note belongs to.

### RDR-21 · The player has colours and names of its own

Untidy · Small work · **Waiting for the user** · `read-hear-01-now` `read-hear-01-better` `ar-read-hear-01-now` `ar-read-hear-01-better`

- Now: A blue and purple button, seven small pictures without words. Two are called “Audiobook Pairing Wizard” and “Read-Along Lyrics & Highlighting”.
- Change: The green of the app. Two buttons with words: “Stop after…” and “Voice and speed”. The rest is inside them.
- Gain: You see at once how to stop and how to change the voice.

### RDR-22 · The window with the keys has five equal lines and a working name

Untidy · Small work · **Built on 29 December 2026 (KEY-967)** · `read-mark-11-was` `read-mark-11-now` `ar-read-mark-11-was` `ar-read-mark-11-now`

- How it was: “Choose the highlight colour” stands five times below each other. The list is headed “Radiant Reader”, a name nobody has seen, and runs out of the window.
- Now: One line for the five colours, and three short groups: marking, reading, file.
- Gain: All keys fit on one screen.

### RDR-23 · The choices of the search have difficult names and take four lines

Untidy · Small work · **Built on 29 December 2026 (KEY-967)** · `read-find-02-was` `read-find-02-now` `ar-read-find-02-was` `ar-read-find-02-now`

- How it was: “Normalize Diacritics & Morphology” and “Match Whole Word” break into two and three lines, and the count runs into the button “Aa”. Each result says its page twice.
- Now: The count and the arrows stand below the field. The choices are behind one button, with everyday names. The page stands once, above its results.
- Gain: More results fit on the screen.

### RDR-25 · Three finished reading aids have no button

Idea · Small work · **Waiting for the user** · `read-open-06-now` `ar-read-open-06-now`

- Now: A reading ruler, fast reading word by word, and two books side by side are built, but nothing in BagLib opens them.
- Change: Your decision: they get a place in the menu “…”, or they are taken out.
- Gain: Nothing lies unused in the app.

## Scenarios

### Open and turn pages

- **A PDF** · `read-open-01-now` `ar-read-open-01-now`
  - The page fills the window. One slim bar above, the marking tools at the side. The book opens where you stopped.
- **An EPUB book** · `read-open-02-now` `ar-read-open-02-now`
  - Paper colour, large letters. What only a PDF can do is greyed out in the bar.
- **A plain text** · `read-open-03-now` `ar-read-open-03-now`
  - Looks like a book too: the same paper, letters and tools.
- **Two pages side by side** · `read-open-04-now` `ar-read-open-04-now` · RDR-05
  - Two pages of a PDF stand like an open book, in Arabic with the first page at the right.
  - RDR-05 here: The first page at the right. Gain: You can read an Arabic EPUB like an open book. How it was: In an Arabic EPUB the two pages change places. See “Two pages of an Arabic EPUB”. Picture: It already shows the repaired screen. The one from before was not kept.
- **All pages below each other** · `read-open-05-now` `ar-read-open-05-now`
  - The page number in the bar follows as you scroll.
- **Reading mode** · `read-open-06-now` `ar-read-open-06-now` · RDR-25
  - Only the page, and a small bar at the bottom with the pages and the size.
- **Full view** · `read-open-07-now` `ar-read-open-07-now`
  - Nothing but the page. Escape brings the bars back.
- **The bar in full view** · `read-open-08-now` `ar-read-open-08-now`
  - Move the pointer to the upper edge: the bar comes back until you leave it.
- **The end of a book** · `read-open-09-now` `ar-read-open-09-now`
  - The last page says so, and that the marks stay in BagLib.

### The menus

- **The menu “…”** · `read-menu-01-was` `read-menu-01-now` `ar-read-menu-01-was` `ar-read-menu-01-now` · RDR-12
- **View and layout** · `read-menu-02-now` `ar-read-menu-02-now` · RDR-12
  - RDR-12 here: One short list. Reading aids first, then keeping the page, then letters and file. What is on the bar is not repeated. Gain: You find “Read aloud” at the first look. How it was: Everything here except the last entry is also on the bar. No tick shows which view is on.
- **Study and panels** · `read-menu-03-now` `ar-read-menu-03-now` · RDR-12
  - RDR-12 here: One short list. Reading aids first, then keeping the page, then letters and file. What is on the bar is not repeated. Gain: You find “Read aloud” at the first look. How it was: Reading aloud is the fifth entry of the second list.
- **Document and PDF tools** · `read-menu-04-now` `ar-read-menu-04-now` · RDR-12
  - The versions of the file and undoing the last change are here.
  - RDR-12 here: One short list. Reading aids first, then keeping the page, then letters and file. What is on the bar is not repeated. Gain: You find “Read aloud” at the first look. How it was: The rest is also behind the wrench on the bar.
- **Display and settings** · `read-menu-05-now` `ar-read-menu-05-now` · RDR-12
  - RDR-12 here: One short list. Reading aids first, then keeping the page, then letters and file. What is on the bar is not repeated. Gain: You find “Read aloud” at the first look. How it was: Four entries of which one, the letters, does little in a PDF. See “Letters and light in a PDF”.
- **Add to a pathway** · `read-menu-06-now` `ar-read-menu-06-now`
  - Offers your pathways, or a new one.
- **Go to a page** · `read-menu-07-now` `ar-read-menu-07-now` · RDR-12
  - RDR-12 here: One short list. Reading aids first, then keeping the page, then letters and file. What is on the bar is not repeated. Gain: You find “Read aloud” at the first look. How it was: All four are on the bar already.
- **The menu of the file** · `read-menu-08-now` `ar-read-menu-08-now`
  - Open, save and protect the file. The tools below belong to the area “PDF tools”.
- **Right-click on the page** · `read-menu-09-now` `ar-read-menu-09-now`
  - Comment, bookmark and picture first, then the work on the file.
- **The menu “…” of an EPUB book** · `read-menu-10-now` `ar-read-menu-10-now`
  - Shorter: what does not fit an EPUB is left out.

### The reading panel

- **Contents** · `read-panel-01-was` `read-panel-01-now` `read-panel-01-better` `ar-read-panel-01-was` `ar-read-panel-01-now` `ar-read-panel-01-better` · RDR-14, RDR-15
- **Small pictures of the pages** · `read-panel-02-now` `ar-read-panel-02-now`
  - You see every page and jump with one press.
- **Bookmarks** · `read-panel-03-now` `ar-read-panel-03-now`
  - Your bookmarks, with their page.
- **Marks** · `read-panel-04-was` `read-panel-04-now` `read-panel-04-better` `ar-read-panel-04-was` `ar-read-panel-04-now` `ar-read-panel-04-better` · RDR-08, RDR-16, RDR-03
  - RDR-16 here: One short message: “The highlight is back.” Each thing has one name everywhere: highlight, underline, note, bookmark. Gain: The app speaks like a person. How it was: A note is called “Comment on the page (C)”, with the letter of its key.
- **Notes** · `read-panel-05-was` `read-panel-05-now` `ar-read-panel-05-was` `ar-read-panel-05-now` · RDR-08, RDR-15
  - RDR-08 here: The same three marks as in the place “Marks”, in another design.
  - RDR-15 here: Short names in one row: Chapters, Pages, Bookmarks. One title, one close button. Gain: Less to read before you reach your list. How it was: A second title and a second close button.
- **Cards** · `read-panel-06-now` `ar-read-panel-06-now`
  - The cards made from this book, and which of them still need a question.
- **Nothing marked yet** · `read-panel-07-now` `ar-read-panel-07-now` · RDR-08
  - One sentence says how to begin, and a button starts the highlighter.
  - RDR-08 here: Six choice fields stand above a list that is still empty.

### Search in the book

- **Open the search** · `read-find-01-was` `read-find-01-now` `ar-read-find-01-was` `ar-read-find-01-now` · RDR-15
  - RDR-15 here: Short names in one row: Chapters, Pages, Bookmarks. One title, one close button. Gain: Less to read before you reach your list. How it was: Two titles and two close buttons before the field.
- **The results** · `read-find-02-was` `read-find-02-now` `ar-read-find-02-was` `ar-read-find-02-now` · RDR-07, RDR-23
- **The next result** · `read-find-03-was` `read-find-03-now` `ar-read-find-03-was` `ar-read-find-03-now` · RDR-07
  - RDR-07 here: Every place on the page is coloured, the chosen one strongly. Enter goes to the first result, and the list follows. Gain: You see the word at once instead of reading the page for it. How it was: The page is the right one. Where the word stands on it, you must find yourself.
- **Nothing found** · `read-find-04-now` `ar-read-find-04-now`
  - Says so, and what you can try.
- **A word that is on the page** · `ar-read-find-05-now` · RDR-06
- **In an EPUB book** · `read-find-06-now` `ar-read-find-06-now` · RDR-07
  - RDR-07 here: Every place on the page is coloured, the chosen one strongly. Enter goes to the first result, and the list follows. Gain: You see the word at once instead of reading the page for it. How it was: Here too the word is not marked on the page.

### Marking

- **Select words** · `read-mark-01-was` `read-mark-01-now` `ar-read-mark-01-was` `ar-read-mark-01-now` · RDR-09, RDR-24
- **Highlighted** · `read-mark-02-now` `ar-read-mark-02-now`
  - One press on a colour, and the words are coloured. BagLib writes it into the file by itself.
- **Press a highlight** · `read-mark-03-now` `ar-read-mark-03-now`
  - A small dark bar: note, colour, delete. Nothing more is needed.
- **Right-click on a highlight** · `read-mark-04-now` `ar-read-mark-04-now`
  - The same actions with their names, and “Make a card”.
- **The highlighter** · `read-mark-05-now` `ar-read-mark-05-now`
  - Hold it on and draw over the words. Escape puts it away.
- **Text and areas on the page** · `read-mark-06-now` `ar-read-mark-06-now`
  - A text box, a rectangle and an area stay where you draw them.
- **Delete a highlight** · `read-mark-07-now` `ar-read-mark-07-now`
  - It goes at once, and “Undo” stands in the message.
- **Undo** · `read-mark-07b-was` `read-mark-07b-now` `ar-read-mark-07b-was` `ar-read-mark-07b-now` · RDR-16
- **The colour of the tool** · `read-mark-08-now` `ar-read-mark-08-now`
  - Five colours with number keys, and for shapes how strong and how thick.
- **The menu of the toolbar** · `read-mark-09-now` `ar-read-mark-09-now`
  - Move it, fade it, hide it, choose its tools. All of it works.
- **Choose the tools** · `read-mark-10-now` `ar-read-mark-10-now`
  - Two columns: what is in the toolbar and what can be added.
- **The keys for reading** · `read-mark-11-was` `read-mark-11-now` `ar-read-mark-11-was` `ar-read-mark-11-now` · RDR-22

### Notes beside the text

- **A new note** · `read-note-01-now` `ar-read-note-01-now`
  - The box opens beside the page, at the height of the words, and the pointer is already in it.
- **Written** · `read-note-02-was` `read-note-02-now` `ar-read-note-02-was` `ar-read-note-02-now` · RDR-20
  - Saved while you write. “Saved” appears beside the colours.
- **Add an ayah, a hadith, a line of poetry** · `read-note-03-now` `ar-read-note-03-now`
  - The key “/” opens a short menu. It says so in the empty box.
- **Closed** · `read-note-04-now` `ar-read-note-04-now`
  - A small sign stays at the words.
- **A note anywhere on the page** · `read-note-05-now` `ar-read-note-05-now`
  - A sign on the page opens the same box.
- **Keep the note at the side** · `read-note-06-now` `ar-read-note-06-now`
  - The box moves to the corner and stays while you turn pages.
- **The menu of the note** · `read-note-07-was` `read-note-07-now` `ar-read-note-07-was` `ar-read-note-07-now` · RDR-16
  - Answer, set as done, delete.
  - RDR-16 here: One short message: “The highlight is back.” Each thing has one name everywhere: highlight, underline, note, bookmark. Gain: The app speaks like a person. How it was: “Make current properties default” means: use this colour for new notes.

### Words and cards

- **Make a card** · `read-word-01-was` `read-word-01-now` `ar-read-word-01-was` `ar-read-word-01-now` · RDR-19
- **The card is saved** · `read-word-02-now` `ar-read-word-02-now`
  - A short message, and the page stays where it was.
- **Look up a word** · `read-word-03-now` `ar-read-word-03-now`
  - Opens with your word. The window itself belongs to the area “Search and dictionary”; its difficult words are noted there.
- **Quick look: Alt and a press** · `read-word-04-now` `ar-read-word-04-now`
  - A small box with the meaning, without leaving the line. Here no dictionary is installed.
- **What BagLib knows about it** · `read-word-05-now` `ar-read-word-05-now` · RDR-19, RDR-09
  - RDR-19 here: The bar goes when a window opens, and the window stands beside the page. Gain: You can read the sentence while you write the question. How it was: The bar stands behind the window.
  - RDR-09 here: Colours first, then five actions with their names: Note, Card, Look up, Ask, Copy with source. The rest is under “…”. Gain: You see what you can do, and nothing is lost. How it was: “Knowledge card” is not a card for review. Under “…” its name could be “What BagLib knows about this”.
- **A research question** · `read-word-06-now` `ar-read-word-06-now`
  - One field, saved with the sentence.
- **Save a quote** · `read-word-07-now` `ar-read-word-07-now` · FND-04
  - Your words, a remark if you like, and a message where it went.
  - FND-04 here: How it was: Its orange button is one more colour of main buttons.

### Listen and scroll

- **Read aloud** · `read-hear-01-now` `read-hear-01-better` `ar-read-hear-01-now` `ar-read-hear-01-better` · RDR-21
- **Voice and language** · `read-hear-02-now` `ar-read-hear-02-now` · RDR-21
  - One place for the voice of each language.
  - RDR-21 here: It opens from the last of the small pictures.
- **No voice can read it** · `read-hear-03-now` `ar-read-hear-03-now` · RDR-02
- **Scroll by itself** · `read-hear-04-now` `ar-read-hear-04-now` · RDR-01

### Letters, light, easy reading

- **Letters and light in a PDF** · `read-look-01-now` `read-look-01-better` `ar-read-look-01-now` `ar-read-look-01-better` · RDR-11
- **Letters in an EPUB book** · `read-look-02-now` `ar-read-look-02-now` · RDR-11
  - Everything changes at once while you look at the page.
  - RDR-11 here: “px: 18” is the wrong way round here too.
- **Dark pages** · `read-look-03-now` `ar-read-look-03-now`
  - Five colours of paper. The text stays easy to read.
- **“Fit Entire Page” in an EPUB book** · `read-look-04-now` `read-look-04-better` `ar-read-look-04-now` `ar-read-look-04-better` · RDR-13
- **The easy reading view** · `read-look-05-now` `ar-read-look-05-now` · RDR-21, RDR-04
  - In English it works: only the text, in any size, page by page.
  - RDR-21 here: It has a green button of its own, and the name of the file in place of the title.
- **Cut off empty margins** · `read-look-06-now` `ar-read-look-06-now`
  - The page becomes larger by its white border. One press brings it back.
- **The extras of the Reader** · `read-look-07-was` `read-look-07-now` `ar-read-look-07-was` `ar-read-look-07-now` · RDR-10
- **Two pages of an Arabic EPUB** · `ar-read-look-08-now` · RDR-05

### File, versions, scans

- **Earlier versions** · `read-more-01-was` `read-more-01-now` `ar-read-more-01-was` `ar-read-more-01-now` · RDR-16
  - Every change of a mark can be taken back, one by one.
  - RDR-16 here: One short message: “The highlight is back.” Each thing has one name everywhere: highlight, underline, note, bookmark. Gain: The app speaks like a person. How it was: “Comment on the page (C) — save or edit”, and the name of a hidden folder, are working words.
- **The file of the book is gone** · `read-more-02-was` `read-more-02-now` `ar-read-more-02-was` `ar-read-more-02-now` · RDR-18
- **Text of scanned pages** · `read-more-03-now` `ar-read-more-03-now`
  - Belongs to the area “PDF tools” and is looked at there.
- **Bookmark the page** · `read-more-04-was` `read-more-04-now` `ar-read-more-04-was` `ar-read-more-04-now` · RDR-17

### Sizes and themes

- **A small window** · `read-size-01-now` `ar-read-size-01-now`
  - The bar keeps its pictures and drops the words.
- **A small window with the panel** · `read-size-02-now` `ar-read-size-02-now` · RDR-14
  - RDR-14 here: “Organize” is cut to “Or”.
  - The page still has more than half the window.
- **A large screen** · `read-size-03-now` `ar-read-size-03-now`
  - The whole page, and nothing is stretched.
- **A large screen with the panel** · `read-size-04-now` `ar-read-size-04-now` · RDR-14
  - RDR-14 here: The empty block above the panel stands here too.
- **In the other theme** · `read-size-05-now` `ar-read-size-05-now`
  - English in the dark theme, Arabic in the light one. The page of a PDF stays white, as printed.
- **An EPUB book in the other theme** · `read-size-06-now` `ar-read-size-06-now`
  - The paper keeps the colour you chose. Only the frame changes.

## Other pages

### Overview

- Overview · `Main`
