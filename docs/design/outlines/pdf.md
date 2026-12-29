# 07 · PDF tools

<!-- Written by docs/design/tools/design.mjs. Do not edit by hand: answers go into designs.json, words into the design itself. -->

Editing, organising, converting, recognising text, signing and protecting.

- **State:** drawn; suggestions wait · Jira KEY-890
- **Design:** https://claude.ai/artifact/MYPcXFj6A55D2prRMY2ose (private to the user) · saved 2026-12-29, version 1798513556-5759
- **The app has changed since; not shown here yet:** KEY-956: reading a whole scanned book shows the page, the time left and Stop; KEY-956: a tool stays open, with save and undo at its foot
- **Pictures:** 176. A name in `this form` is a picture: `docs/design/previews/pdf/<name>.webp`. Its page is `docs/design/canvases/pdf/<name>.dc.html`, and online it is `<design>#artboard-<name>`.
- **Names:** `…-now` is the app as it is, `…-was` how it looked before a suggestion was built, `…-better` the drawn suggestion that is still open, `ar-…` the Arabic interface.
- **Not tried:** A real answer of the AI, a watched folder, a foreign signature, the check for long-term storage, a real web page as PDF, cloud, the reply, filter and export of comments, signing on paper devices, each single choice inside a tool.

## Suggestions

### PDF-01 · Arabic words that you removed “for good” are still in the file

Broken · Large work · **Repaired on 28 December 2026** · `ar-pdf-safe-03-now`

- How it was: You remove «الصفحة». Two of the four places on this page are black, the other two can still be read. In the whole book 80 of 160 stay. BagLib says “Done”. It happens in PDFs saved from a web browser, or by BagLib itself; in a real Arabic book nearly all words were found.
- Now: Every place is found. Afterwards BagLib looks again in a second way. If it is not sure about a page, it names the page and does not say “Done”.
- Gain: You can send a file without fear that a name or a number is still in it.

### PDF-02 · The first pages are covered, and there is no clear way out

Broken · Medium work · **Repaired on 28 December 2026** · `pdf-pages-01-now` `ar-pdf-pages-01-now`

- How it was: The panel lies over pages 1, 2, 9, 10, 17 … and over the first buttons. The marking tools lie over a third column. “Back”, “Menu” and × do not take the pages away; you must leave the book.
- Now: The pages take the whole window: their buttons above, “Cancel” and “Done” at the end. No panel, no marking tools.
- Gain: You can reach page 1, and you know how to get back.

### PDF-03 · “New blank document” opens squeezed into the narrow panel

Broken · Small work · **Repaired on 28 December 2026** · `pdf-file-02-now` `ar-pdf-file-02-now`

- How it was: A whole workspace with its own bars, library and small pictures is pressed into a strip as wide as a hand. The page cannot be seen, so nothing can be written.
- Now: The new page opens in the middle of the window, ready to write on, with “Add a page” and “Save…”.
- Gain: The entry does what it says.

### PDF-04 · “Add text” can never work

Broken · Medium work · **Repaired on 28 December 2026** · `pdf-write-06-now` `ar-pdf-write-06-now`

- How it was: Whatever you type, the answer is that a part like “LibreOffice or Tesseract” is missing. Nothing is missing. There is also no way to say where the text should go.
- Now: You press the place on the page and type there, with size, colour and side in a small bar. The marking tools beside the book already have such a box.
- Gain: Writing on a page works, and there is one way to do it.

### PDF-05 · Four entries lead nowhere

Broken · Small work · **Repaired on 28 December 2026** · `pdf-file-06-now` `ar-pdf-file-06-now`

- How it was: “About this file” opens an empty panel. “Crop margins” opens the pages, where nothing crops. “Recognize text in scans” scrolls to the block above it. “Repair a file” is always grey, although the error message says “run Repair a file first”.
- Now: Each opens the window that the large list already has, and that works. What cannot work is not in the list.
- Gain: No dead ends.

### PDF-06 · Replacing Arabic words changes some places and leaves others, without a word

Broken · Medium work · **Repaired on 28 December 2026** · `ar-pdf-write-03-now`

- How it was: Some places have the new words, others keep the old ones. Nothing tells you. The cause is the same as with the hidden words (PDF-01).
- Now: All places change. The answer says how many, after looking a second time.
- Gain: You can trust the result.

### PDF-07 · Two buttons are white on white

Broken · Small work · **Repaired on 28 December 2026 (KEY-896)** · `pdf-auto-01-now` `pdf-auto-01-better` `ar-pdf-auto-01-now` `ar-pdf-auto-01-better`

- How it was: “Connect Folder Inbox” and “New Custom Pipeline” cannot be read in the light theme.
- Now: The same buttons as everywhere.
- Gain: You can read them.

### PDF-08 · Comparing two Arabic editions shows the words backwards

Broken · Medium work · **Repaired on 29 December 2026 (KEY-897)** · `pdf-auto-06-now` `ar-pdf-auto-06-now`

- How it was: The places are right, but the words cannot be read: «ﺮﻄﺳ» in place of «سطر». In a real Arabic book as well.
- Now: The words read as on the page.
- Gain: You can compare two printings of a text, which was the reason for this tool.

### PDF-21 · In some Arabic PDFs words run together in the new file

Broken · Medium work · **Built on 29 December 2026 (KEY-946)** · `pdf-other-01-now` `ar-pdf-other-01-now`

- How it was: In 80 of 240 lines of the test book two words were joined, because the space between them was lost. It happens in PDFs saved from a browser. A real Arabic book came out right.
- Now: BagLib puts the space back where the page shows one.
- Gain: You do not correct every third line by hand.

### PDF-22 · A PDF with a password cannot be read. BagLib says it “may be damaged”

Broken · Medium work · **Repaired on 28 December 2026** · `pdf-safe-07-now` `ar-pdf-safe-07-now`

- How it was: BagLib never asks for the password. Right after you lock your own book, this message takes the place of the page, as if the lock had destroyed it. A locked book that you add from elsewhere shows the same. “Remove the lock” beside the book refuses the right password; only the tool in the large window works.
- Now: BagLib says that the book is locked and asks for the password. After locking, the page stays, and you are told that the password will be needed.
- Gain: You can read locked books, and you are not frightened for your own.

### PDF-09 · After every tool the panel jumps to the top, and “Save” is far below

Confusing · Medium work · **Built on 29 December 2026 (KEY-956)** · `pdf-write-02-was` `pdf-write-02-now`

- How it was: The words have changed, and the panel shows the list of tools again. Whether it worked, and where to save, stands at its very end, about 5,000 pixels further down. Only the small “Unsaved changes” above tells you that something is waiting.
- Now: The tool stays open. At its foot: what was done, that nothing is saved yet, and “Save in this book”, “Save as a new file…”, “Undo”.
- Gain: You see at once that it worked, and the next step is under your hand.

### PDF-10 · The same tools stand in two places, sorted and named differently

Confusing · Medium work · **Waiting for the user** · `pdf-find-01-now` `pdf-find-01-better` `ar-pdf-find-01-now` `ar-pdf-find-01-better`

- Now: Beside the book: 32 entries in one list of about 5,000 pixels, each with two or three lines. In the large window: 57 tools with other names and other groups. “Edit”, “Organize” and “Convert” only scroll the same list, and its title and × scroll away. Escape does not close it.
- Change: Seven groups that open and close, one line for each tool, the same names in both places. The title and × stay. “Edit”, “Organize” and “Convert” open their group. Escape closes.
- Gain: You see all groups at one glance, and what you learned in one place holds in the other.

### PDF-11 · Reading the text of a scan asks for knowledge of the machine

Confusing · Medium work · **Waiting for the user** · `pdf-scan-01-now` `pdf-scan-01-better` `ar-pdf-scan-01-now` `ar-pdf-scan-01-better`

- Now: First a choice between “Waraqa”, “OCRmyPDF” and “PaddleOCR-VL”. Then “Show Word Bounding Boxes (Debug)” and “Embed text layer in the PDF”. The whole block hides in the middle of the long list.
- Change: Two buttons: read the whole book, or this page. How long it takes stands below. Other ways of reading under “More”.
- Gain: You press once and go on reading.

### PDF-12 · Four tools in the large window only say “Close this window”

Confusing · Small work · **Waiting for the user** · `pdf-find-11-now` `pdf-find-11-better` `ar-pdf-find-11-now` `ar-pdf-find-11-better`

- Now: “Arrange pages by sight”, “Compare two files”, “Cover parts by hand” and “Sign by hand” open a window without anything to do. You must close it and look for the tool in the other list.
- Change: The window has a button that takes you there.
- Gain: One press in place of a search.

### PDF-13 · The list to edit the contents starts empty

Confusing · Medium work · **Waiting for the user** · `pdf-write-12-now` `pdf-write-12-better` `ar-pdf-write-12-now` `ar-pdf-write-12-better`

- Now: The book has 60 entries. The panel shows none of them and starts with two that BagLib guessed. “Headings append to the existing outline by default. The result is staged…”
- Change: The entries of the book, ready to rename, move and take out. One button adds the page you see.
- Gain: Correcting one wrong name takes ten seconds.

### PDF-14 · A second kind of notes that the page does not show

Confusing · Medium work · **Waiting for the user** · `pdf-write-13-now` `ar-pdf-write-13-now`

- Now: A comment written here does not appear on the page, nor under your notes. The panel says: “Threads are local, source/hash bound. Display names are unverified.” BagLib already has comments on the page, notes and questions.
- Change: Your decision: leave this entry out, or let it write into the ordinary comments of the page. I would leave it out.
- Gain: One place for what you write about a book.

### PDF-17 · The page shrinks as soon as you want to place something

Confusing · Small work · **Waiting for the user** · `pdf-write-07-now` `pdf-write-07-better` `ar-pdf-write-07-now` `ar-pdf-write-07-better`

- Now: For text, a picture, a drawing and hidden places the page becomes a small sheet of fixed size. On a large screen it fills a quarter of the height.
- Change: The page keeps its size. You move the thing itself and pull its corners.
- Gain: You see exactly where it lands.

### PDF-19 · The screen speaks to programmers

Confusing · Medium work · **Waiting for the user** · `pdf-auto-01-now` `pdf-auto-01-better` `ar-pdf-auto-01-now` `ar-pdf-auto-01-better`

- Now: “PDF Processor LIVE. Active pipelines: 6 · PDFs today: 29” on the first day, six ready sequences with English names also in Arabic, “Folder Inbox Watch” although no folder is watched, “Import Pipeline JSON”.
- Change: Three ready sequences in plain words, each with its steps and one button: “Choose a file and run”. Watching a folder is one line below.
- Gain: Several tools with one press, for everybody.

### PDF-20 · Reading a whole book cannot be stopped

Confusing · Small work · **Built on 29 December 2026 (KEY-956)** · `pdf-scan-07-was` `pdf-scan-07-now` `ar-pdf-scan-07-was` `ar-pdf-scan-07-now`

- How it was: Once it runs there is no button to stop it, although the app knows how. “1 of 42” stands three times on the screen, but not how long it will take.
- Now: One card with the page, the time left and “Stop”. What was read stays.
- Gain: You can begin with a book of 600 pages and stop at any time.

### PDF-23 · The form for a summary has eight fields

Confusing · Medium work · **Waiting for the user** · `pdf-auto-07-now` `pdf-auto-07-better` `ar-pdf-auto-07-now` `ar-pdf-auto-07-better`

- Now: “Hints only”, “Assistant task”, first and last page, your own attempt, a question “(blank for summary)”. The order does not tell what must be filled in.
- Change: Four choices, the pages, and your own words first if you like. Then “Begin”.
- Gain: You start in one step. Your own attempt still comes first, as you decided for the assistant.

### PDF-15 · Words of the workshop in the panels

Untidy · Medium work · **Waiting for the user** · `pdf-write-10-now` `pdf-write-10-better` `ar-pdf-write-10-now` `ar-pdf-write-10-better`

- Now: “Apply to working copy”, “Substitute font family”, “AES-256 (Stirling Core)”, “veraPDF”, “Certificate signatures bind bytes to a certificate”, “hash chain”, “staged”, “Debug”. The pale word proposed is “CONFIDENTIAL”, in Arabic «سري».
- Change: Plain words, and only the fields that everybody needs. The rest under “More”.
- Gain: You understand each tool without knowing how it is built.

### PDF-16 · Every saved file is called “document”

Untidy · Small work · **Waiting for the user** · `pdf-write-04-was` `pdf-write-04-now` `pdf-write-04-better`

- Now: Word file, web page or PDF: the proposal is always “document.pdf”, “document.docx”. After three of them you no longer know which is which.
- Change: The name of the book and what was done: “Introduction to Linear Algebra – numbered.pdf”.
- Gain: You find your files again.

### PDF-18 · Messages that do not fit what went wrong

Untidy · Small work · **Waiting for the user** · `pdf-other-03-now` `pdf-other-03-better` `ar-pdf-other-03-now` `ar-pdf-other-03-better`

- Now: A wrong web address is answered with “Check the page numbers”. Other places say “run Repair a file first”, which is always grey, or that LibreOffice is missing. While a tool works: “Processing page 0 of 0”, and every entry in the list says “Wait for the document…” in red.
- Change: The message says what is wrong and stands at the field. While a tool works, one line and “Stop”.
- Gain: You know what to change.

## Scenarios

### Find a tool

- **The menu beside the book** · `pdf-find-01-now` `pdf-find-01-better` `ar-pdf-find-01-now` `ar-pdf-find-01-better` · PDF-10
  - Small labels say what a tool does to your file: changes it, makes a new one, only looks.
- **A tool opens** · `pdf-find-02-now` `ar-pdf-find-02-now` · PDF-10
  - PDF-10 here: “Write on the page” opens six tabs, and the first is “Replace words”. You must find the right one a second time.
  - “Back to PDF Tools” leads back to the list.
- **Edit** · `pdf-find-03-now` `ar-pdf-find-03-now` · PDF-10
  - PDF-10 here: The list has jumped to its middle. Title and × are gone.
- **Organize** · `pdf-find-04-now` `ar-pdf-find-04-now` · PDF-10
  - PDF-10 here: The same list again, a little further down.
- **Convert** · `pdf-find-05-now` `ar-pdf-find-05-now` · PDF-10
  - PDF-10 here: The same.
  - Eight ways out of a PDF, each with one plain sentence.
- **All tools in a large window** · `pdf-find-06-now` `ar-pdf-find-06-now`
  - 57 tools with a picture, a name and one plain sentence. This is the better of the two places.
- **Search for a tool** · `pdf-find-07-now` `ar-pdf-find-07-now`
  - Finds by what you want to do: “lock” brings both password tools.
- **Nothing found** · `pdf-find-08-now` `ar-pdf-find-08-now`
  - Says so, with one button back to all tools.
- **Your favourites** · `pdf-find-09-now` `ar-pdf-find-09-now`
  - A star keeps the tools you use.
- **Choose another file** · `pdf-find-10-now` `ar-pdf-find-10-now`
  - Drop a file, or pick a book from your library.
- **A tool that sends you away** · `pdf-find-11-now` `pdf-find-11-better` `ar-pdf-find-11-now` `ar-pdf-find-11-better` · PDF-12

### The file

- **Recent files** · `pdf-file-01-now` `ar-pdf-file-01-now`
  - Opens below the entry. One press opens the book.
- **A new, empty document** · `pdf-file-02-now` `ar-pdf-file-02-now` · PDF-03
- **Put files together** · `pdf-file-03-now` `ar-pdf-file-03-now`
  - Your book is already in place, you add the others. A tick keeps a contents entry for each.
- **Save a copy with your marks** · `pdf-file-04-now` `ar-pdf-file-04-now` · FND-04
  - You choose what goes along: which marks, which pages, which colours. Your own file stays as it is.
  - FND-04 here: How it was: The green of “Export…” is not the green of the other main buttons.
- **Lock with a password** · `pdf-file-05-now` `ar-pdf-file-05-now`
  - Clear, and it says what a second password is for. What happens afterwards: see “A locked file”, PDF-22.
- **About this file, beside the book** · `pdf-file-06-now` `ar-pdf-file-06-now` · PDF-05
- **About this file, in the large window** · `pdf-file-07-now` `ar-pdf-file-07-now`
  - Everything about the file in one table, also whether its text can be searched.
- **Make the file smaller** · `pdf-file-08-now` `ar-pdf-file-08-now`
  - Says how much smaller it became, and that your file was not changed. Then: save, open, add to the library. The model for all other tools.

### Write on the page

- **Replace words** · `pdf-write-01-now` `ar-pdf-write-01-now`
  - First you say what to look for and what comes in its place. It changes the whole book, in the letters of the book.
- **Replace words: done** · `pdf-write-02-was` `pdf-write-02-now` · PDF-09
- **Replace Arabic words** · `ar-pdf-write-03-now` · PDF-06, PDF-09
  - PDF-09 here: The tool stays open. At its foot: what was done, that nothing is saved yet, and “Save in this book”, “Save as a new file…”, “Undo”. Gain: You see at once that it worked, and the next step is under your hand. How it was: The panel is back at the list, as in English.
- **Save** · `pdf-write-04-was` `pdf-write-04-now` `pdf-write-04-better` · PDF-09, PDF-16
  - You choose between a new file and this book. The old version is kept.
  - PDF-09 here: The tool stays open. At its foot: what was done, that nothing is saved yet, and “Save in this book”, “Save as a new file…”, “Undo”. Gain: You see at once that it worked, and the next step is under your hand. How it was: This is the place at the very end of the panel.
- **The word is not in the book** · `ar-pdf-write-14-now`
  - Says so, and nothing is changed.
- **Saved** · `pdf-write-05-now`
  - The save button in the bar does it too. The mark “Unsaved changes” goes away and the book shows the new words.
- **Add text** · `pdf-write-06-now` `ar-pdf-write-06-now` · PDF-04
- **Draw or sign by hand** · `pdf-write-07-now` `pdf-write-07-better` `ar-pdf-write-07-now` `ar-pdf-write-07-better` · PDF-17
- **Add a picture** · `pdf-write-08-now` `ar-pdf-write-08-now` · PDF-17
  - Afterwards the picture stands where the box was drawn, and the page has its full size again.
  - PDF-17 here: While you place it, the page is small and you see a grey box in place of the picture.
- **Number the pages** · `pdf-write-09-was` `pdf-write-09-now` `ar-pdf-write-09-was` `ar-pdf-write-09-now` · PDF-09
  - The number stands where you wanted it, also in Arabic numerals.
  - PDF-09 here: The tool stays open. At its foot: what was done, that nothing is saved yet, and “Save in this book”, “Save as a new file…”, “Undo”. Gain: You see at once that it worked, and the next step is under your hand. How it was: The numbers are there. The panel is back at the list.
- **A pale word over every page** · `pdf-write-10-now` `pdf-write-10-better` `ar-pdf-write-10-now` `ar-pdf-write-10-better` · PDF-15
  - Repeated over the page, as strong and as tilted as you choose.
- **Form fields** · `pdf-write-11-now` `ar-pdf-write-11-now`
  - One sentence and one button.
- **The contents** · `pdf-write-12-now` `pdf-write-12-better` `ar-pdf-write-12-now` `ar-pdf-write-12-better` · PDF-13
- **Comments and review** · `pdf-write-13-now` `ar-pdf-write-13-now` · PDF-14

### Arrange pages

- **All pages as small pictures** · `pdf-pages-01-now` `ar-pdf-pages-01-now` · PDF-02
  - Drag, turn, delete, empty page, split: all there, with undo.
- **Turn two pages** · `pdf-pages-02-now` `ar-pdf-pages-02-now` · PDF-02
  - You see at once what will change.
  - PDF-02 here: The pages take the whole window: their buttons above, “Cancel” and “Done” at the end. No panel, no marking tools. Gain: You can reach page 1, and you know how to get back. How it was: Three shades: the green of the chosen pages, a second green for “Apply Changes”, red for “Delete”. None is the app’s own green. Picture: It already shows the repaired screen. The one from before was not kept.
- **With the panel closed** · `pdf-pages-03-now` `ar-pdf-pages-03-now` · PDF-02
  - PDF-02 here: The pages take the whole window: their buttons above, “Cancel” and “Done” at the end. No panel, no marking tools. Gain: You can reach page 1, and you know how to get back. How it was: Only × of the panel shows the first pages. Nothing says so. The marking tools still cover the edge of the first column. Picture: It already shows the repaired screen. The one from before was not kept.
- **More page tools** · `pdf-pages-04-now` `ar-pdf-pages-04-now` · PDF-02
  - What you had not finished comes back: “Unsaved organizer changes restored”.
  - PDF-02 here: The pages take the whole window: their buttons above, “Cancel” and “Done” at the end. No panel, no marking tools. Gain: You can reach page 1, and you know how to get back. How it was: Size of the content, several pages per sheet, split into files: useful, but they stand in the panel that hides the pages. Picture: It already shows the repaired screen. The one from before was not kept.
- **Changed, not yet saved** · `pdf-pages-05-was` `pdf-pages-05-now` `ar-pdf-pages-05-was` `ar-pdf-pages-05-now` · PDF-09
  - PDF-09 here: The tool stays open. At its foot: what was done, that nothing is saved yet, and “Save in this book”, “Save as a new file…”, “Undo”. Gain: You see at once that it worked, and the next step is under your hand. How it was: Page 1 of 59: it worked. The save part is at the end of the panel.
- **Cut the edges** · `pdf-pages-06-now` `ar-pdf-pages-06-now` · PDF-05
  - PDF-05 here: Each opens the window that the large list already has, and that works. What cannot work is not in the list. Gain: No dead ends. How it was: “Crop margins” brings the pages. Nothing here cuts edges. Picture: It already shows the repaired screen. The one from before was not kept.
- **Take pages out as a file** · `pdf-pages-07-now` `ar-pdf-pages-07-now`
  - Shows by example how to write “5, 10-12”. The result stands below, with everything you can do with it.
- **Split into several files** · `pdf-pages-08-now` `ar-pdf-pages-08-now`
  - The parts come in one folder.

### Turn into other files

- **To Word** · `pdf-other-01-now` `ar-pdf-other-01-now` · PDF-10, PDF-16, PDF-21
  - PDF-10 here: The list gave each kind its own entry. Here all eight stand again as buttons, and the one you chose is among them.
  - PDF-16 here: The file is called “document.docx”. The bar says “Unsaved changes”, although the book did not change.
  - Text, headings and tables arrive in Word. So do Excel, PowerPoint, a web page, plain text.
- **No tables, no pictures** · `pdf-other-02-now` `ar-pdf-other-02-now`
  - “No tables were found in this file.” No empty file, no error.
- **A web page as a PDF** · `pdf-other-03-now` `pdf-other-03-better` `ar-pdf-other-03-now` `ar-pdf-other-03-better` · PDF-18

### Protect and sign

- **Remove words for good: find them** · `pdf-safe-01-now` `ar-pdf-safe-01-now` · PDF-17, PDF-01
  - PDF-17 here: The page is small here too.
  - In English every place is boxed on the page and stands in the list. You can take single ones out, and you must confirm before anything is deleted.
- **The words are gone** · `pdf-safe-02-was` `pdf-safe-02-now` · PDF-09
  - In English nothing is left: checked in the saved file with a second program.
  - PDF-09 here: The tool stays open. At its foot: what was done, that nothing is saved yet, and “Save in this book”, “Save as a new file…”, “Undo”. Gain: You see at once that it worked, and the next step is under your hand. How it was: The save part is again at the end.
- **Arabic words that stay readable** · `ar-pdf-safe-03-now` · PDF-01
- **The same tool in the large window** · `pdf-safe-04-now` `ar-pdf-safe-04-now` · PDF-01
  - The same result in English, in one step.
  - PDF-01 here: Every place is found. Afterwards BagLib looks again in a second way. If it is not sure about a page, it names the page and does not say “Done”. Gain: You can send a file without fear that a name or a number is still in it. How it was: It never shows you the places before it covers them. Picture: It already shows the repaired screen. The one from before was not kept.
- **What to hide** · `pdf-safe-05-now` `ar-pdf-safe-05-now` · PDF-15
  - PDF-15 here: “1-Click Regex Presets”, “Search pattern”, “Extra Padding (px)”.
  - E-mail addresses, phone and card numbers are one press each.
- **Lock with a password** · `pdf-safe-06-now` `ar-pdf-safe-06-now` · PDF-15
  - PDF-15 here: “AES-256 (Stirling Core)”. The stronger one is already chosen, so nobody needs this field.
  - Copying and printing can be forbidden.
- **A locked file** · `pdf-safe-07-now` `ar-pdf-safe-07-now` · PDF-22
- **Sign with a certificate** · `pdf-safe-08-now` `ar-pdf-safe-08-now` · PDF-15
  - PDF-15 here: “Certificate signatures bind bytes to a certificate. Destructive edits are blocked.” “PKCS#12”. “A local hash chain with an OS protected key…”
- **Signed** · `pdf-safe-09-now` `ar-pdf-safe-09-now`
  - Name and time stand at the foot of the page, and the signature is real: a second program confirms it.
- **Take out hidden data** · `pdf-safe-10-was` `pdf-safe-10-now` `ar-pdf-safe-10-was` `ar-pdf-safe-10-now` · PDF-09
  - Scripts, attached files and personal details are gone. Checked in the saved file.
  - PDF-09 here: The tool stays open. At its foot: what was done, that nothing is saved yet, and “Save in this book”, “Save as a new file…”, “Undo”. Gain: You see at once that it worked, and the next step is under your hand. How it was: Nothing in view says that it is done.
- **Check for long-term storage** · `pdf-safe-11-now` `ar-pdf-safe-11-now` · PDF-15
  - PDF-15 here: “veraPDF checks PDF/A-1b, PDF/A-2b and PDF/UA-1.” For most people: “Will this file still open in twenty years?”

### Scanned pages

- **A scanned book** · `pdf-scan-01-now` `pdf-scan-01-better` `ar-pdf-scan-01-now` `ar-pdf-scan-01-better` · PDF-11
  - It says how fast each way is and what it is good for.
- **It reads the page** · `pdf-scan-02-now` `ar-pdf-scan-02-now`
  - A small message says that it works, and you can go on. It takes about seven seconds.
- **The page is read** · `pdf-scan-03-now` `ar-pdf-scan-03-now` · PDF-11
  - “21 words”, also the marks above and below the letters.
  - PDF-11 here: What you can do with it now is not said: search, mark, copy.
- **Check the doubtful words** · `pdf-scan-04-now` `ar-pdf-scan-04-now` · PDF-11
  - PDF-11 here: “Review uncertain words” opens a workshop: engine, “Duration (ms): 7208”, “1554 × 2204”. The one doubtful word is behind the fifth of six cut tabs, and what you see first is another text.
- **Show the words on the page** · `pdf-scan-05-now` `ar-pdf-scan-05-now` · PDF-11
  - Blue boxes show what was read, and what not.
  - PDF-11 here: The button is called “(Debug)”.
- **The words are in the book** · `pdf-scan-06-now` `ar-pdf-scan-06-now` · PDF-11
  - PDF-11 here: The bar says “OCR complete · confidence unavailable”. The words are saved, but nothing says that you can search now.
- **Read the whole book** · `pdf-scan-07-was` `pdf-scan-07-now` `ar-pdf-scan-07-was` `ar-pdf-scan-07-now` · PDF-20
  - You can go on reading while it works.

### Several tools at once, comparing

- **Automations** · `pdf-auto-01-now` `pdf-auto-01-better` `ar-pdf-auto-01-now` `ar-pdf-auto-01-better` · PDF-07, PDF-19
- **Make a sequence of your own** · `pdf-auto-02-now` `ar-pdf-auto-02-now` · PDF-19
  - PDF-19 here: Each step has a field “Step options (JSON)” with {"optimizeLevel":2}. Nobody can fill it without a manual.
- **Compare two editions: where it is** · `pdf-auto-03-now` `ar-pdf-auto-03-now` · RDR-12
  - RDR-12 here: How it was: Two steps deep in the menu “…”. The card “Compare two files” in the large window does not lead here.
- **Choose the other edition** · `pdf-auto-04-now` `ar-pdf-auto-04-now` · FND-04
  - Every PDF of your library can be chosen. Differences in the vowel signs can be left out.
  - FND-04 here: How it was: “Compare” is orange. Main buttons are green everywhere else.
- **Both are the same** · `pdf-auto-05-now` `ar-pdf-auto-05-now`
  - One clear sentence.
- **The differences** · `pdf-auto-06-now` `ar-pdf-auto-06-now` · PDF-08
  - Goes from one difference to the next, and to the page in the book.
- **Summary with sources** · `pdf-auto-07-now` `pdf-auto-07-better` `ar-pdf-auto-07-now` `ar-pdf-auto-07-better` · PDF-23

### Sizes and themes

- **A small window** · `pdf-size-01-now` `ar-pdf-size-01-now` · RDR-14
  - RDR-14 here: “Convert” is cut to “Cor”.
  - The page still has more than half the width.
- **All tools in a small window** · `pdf-size-02-now` `ar-pdf-size-02-now`
  - Three in a row in place of four.
- **A large screen** · `pdf-size-03-now` `ar-pdf-size-03-now` · PDF-17
  - PDF-17 here: The page is as small as on a small screen, and three quarters of the window are empty.
- **All tools on a large screen** · `pdf-size-04-now` `ar-pdf-size-04-now`
  - More tools at one glance, nothing is stretched.
- **In the other theme** · `pdf-size-05-now` `ar-pdf-size-05-now`
  - English in the dark theme, Arabic in the light one.
- **All tools in the other theme** · `pdf-size-06-now` `ar-pdf-size-06-now`
  - Clear in both themes.
- **Automations in the other theme** · `pdf-size-07-now` `ar-pdf-size-07-now` · PDF-07
  - In the dark theme both buttons can be read.

## Other pages

### Overview

- Overview · `Main`
