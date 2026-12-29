# The designs that need new pictures

29 December 2026. The app has changed (commit aef178a8); the pictures in these 20 designs still show it as it was. `node docs/design/tools/design.mjs check` names the same 20.

**The task for the account that takes this over**

1. For each design below, take new "now" pictures of the screens named and of no others, in English and in Arabic (`<name>-now` and `ar-<name>-now`). The text after each name is what was approved; the app decides: when it looks different, write down what it really shows.
2. "A few main buttons evergreen": look through the "now" pictures of that design and retake only those that still show an orange, blue, purple, teal or bright green main button.
3. Bring the words beside the pictures up to date, mark the suggestion as built on its page, then `design.mjs done <key>`, `save <key>` and `check`.
4. The online designs belong to the first account. If you cannot change them, make your own set, as the handover prompt says ("Make your own set of the designs"), and send the changed pages there. Until it exists, run `design.mjs tosend <key> "what changed"`.

How pages and pictures are made: `docs/design/README.md`. What was built: `CURRENT_TASK.md`, entries of 29 December.

**Start with** Home, Reader, PDF tools, Quran, Tasks and Pathways: they changed the most to the eye. **Quickest:** Review, Feed and Prayer (button colours only).

Not late: Map (00), Scan and paper books (03b), Pathway steps (14b), Search and dictionary (18), and the older designs A to D.

## 01 · Foundation

Online: https://claude.ai/artifact/HS5FQF8jwqkuhnbBH7LfC2 · key `foundation`

- Every main button is evergreen; Delete is deep red with white words.
- **FND-04** (`fnd-04`): Evergreen everywhere, one shape. In a window with two actions the second is quiet.
- **FND-05** (`fnd-04`): A deep red with white words.

## 02 · Library

Online: https://claude.ai/artifact/Lv4hca9Dg4AtY5sLoYY6iC · key `library`

- Main buttons evergreen, Delete deep red, on every picture that shows one.
- **LIB-03** (`lib-book-01`): Pressing the cover opens the book. Pointing at it shows only the tick for choosing several.
- **LIB-06** (`lib-find-02`): The row is always there, so nothing moves. Only the number after “Starred” changes.
- **LIB-08** (`lib-book-02`): The line shows the status of today and opens the three choices.
- **LIB-09** (`lib-book-03`): The panel says “Finished”. The line about search says in plain words when it is ready.
- **LIB-10** (`lib-book-04`): The panel says who has it and since when, with “It is back” beside it. The card says “With Khalid”. The large button offers what is possible: add its pages with the phone.
- **LIB-12** (`lib-many-02`): One quiet row: the number, five common actions, “More” for the rest. Only Delete is red.
- **LIB-17** (`lib-find-01`): The cover stays clean. The line under the title says the one useful thing: how far you are, the parts, the subject, or who has the book.
- **LIB-18** (`lib-find-01`): The same calm letters as the rest of the screen.
- **LIB-21** (`lib-state-01`): Eight books in a row. The size can still be changed in the panel “Sort and filter”.
- **LIB-24** (`lib-find-01`): The list ends higher, so the last row can always be scrolled free of it.
- **LIB-25** (`lib-cat-03`): One field “Name” in the language you use. The other language can be added if you want.
- **LIB-26** (`lib-find-04`): “Search everything” with the same word already filled in.
- **LIB-27** (`lib-care-06`): It shows what is known already: books finished, books being read. Time read comes when you read inside BagLib.
- **LIB-20** (`lib-many-04`): Keys look like keys, and what belongs together stands on one line.

## 03 · Add material

Online: https://claude.ai/artifact/7R6yMCY9A6jiXSdYfHAJUC · key `add`

- A few main buttons evergreen.
- **ADD-01** (`chk-yt-01`): The name stands beside the picture, whatever its language. That is how the approved drawing shows it.
- **ADD-02** (`chk-on-05`): One sentence for all of them, one button, and the question whether you are connected.
- **ADD-03** (`chk-win-05`): The message says that this book is already there, names it, and offers to open it.
- **ADD-04** (`chk-yt-02`): The button stays at the bottom, always whole. Only the list scrolls.
- **ADD-05** (`chk-site-03`): It gets the heading of the page or the name of the site, and the message says which.
- **ADD-06** (`chk-win-03`): The pressed button is marked, and the box shows its icon.
- **ADD-08** (`chk-site-05`): If the page has no text, it says so. Otherwise: not saved this time, with a button to try again.

## 04 · Top bar, tabs and menus

Online: https://claude.ai/artifact/RUNwdGsD8wLeoJrppEBDBh · key `top`

- The window of shortcuts (press ?) shows this screen's keys first, with real key names; a few main buttons evergreen. No suggestion was built here.

## 05 · Home

Online: https://claude.ai/artifact/RBQ3spxRD6fe8GPyhBT78D · key `home`

- Main buttons evergreen, Delete deep red; fewer buttons in the quick note (`home-note-01` to `home-note-06`).
- **HOM-05** (`home-menu-02`): The window pauses: until you come back, or for a time. A link leads to the pause at every prayer.
- **HOM-04** (`home-day-01`): The card has a quiet link “Change the city”.
- **HOM-06** (`home-note-02`): A narrow menu that closes with Escape or with a press beside it, like all others.
- **HOM-07** (`home-note-01`): “Quick note”, “Save to my notes”, “Belongs to no book”. The empty box says what the first line becomes.
- **HOM-08** (`home-day-02`): The course you used last stands first. Those not begun come at the end. Your own order still counts.
- **HOM-09** (`home-day-01`): Name and author stand beside the cover, whatever their language.
- **HOM-13** (`home-day-01`): One kind of digits on the whole screen.
- **HOM-14** (`home-day-01`): Between ten at night and Fajr: “Peace be upon you”. By day the greetings stay.
- **HOM-15** (`home-note-06`): The message has a button “Open the note”.

## 06 · Reader

Online: https://claude.ai/artifact/3gqSwwixgGwtiXoGY9JvFw · key `reader`

- Main buttons evergreen, Delete deep red. The "…" menu lost its old groups, so every picture that shows that menu open is old.
- **RDR-12** (`read-menu-01`): One short list. Reading aids first, then keeping the page, then letters and file. What is on the bar is not repeated.
- **RDR-07** (`read-find-02`): Every place on the page is coloured, the chosen one strongly. Enter goes to the first result, and the list follows.
- **RDR-09** (`read-mark-01`): Colours first, then five actions with their names: Note, Card, Look up, Ask, Copy with source. The rest is under “…”.
- **RDR-24** (`read-mark-01`): “Copy with source” copies the words and their source. What BagLib does not know is left out. A short message says “Copied”.

## 07 · PDF tools

Online: https://claude.ai/artifact/MYPcXFj6A55D2prRMY2ose · key `pdf`

- The foot with "Nothing is saved yet", Save and Undo shows after every tool, so every picture taken after a tool has run is old.
- **PDF-09** (`pdf-write-02`): The tool stays open. At its foot: what was done, that nothing is saved yet, and “Save in this book”, “Save as a new file…”, “Undo”.
- **PDF-20** (`pdf-scan-07`): One card with the page, the time left and “Stop”. What was read stays.

## 08 · Quran

Online: https://claude.ai/artifact/4MEM6C9DoqEC4XBd4ZELjj · key `quran`

- Main buttons evergreen, Delete deep red.
- **QRN-04** (`qrn-win-13`): The list of surahs closes when a second column opens, and comes back afterwards.
- **QRN-02** (`qrn-rec-01`): The letters stay black. Only the ground is green, and the word gets a line under it.
- **QRN-05** (`qrn-win-07`): Show all subjects with their numbers, and the search above.
- **QRN-09** (`qrn-book-09`): Three lines that say how it is set now: wird, books, quran.ai with a switch.
- **QRN-10** (`qrn-state-01`): One sentence and one button: get the Mushaf.
- **QRN-11** (`qrn-state-02`): Say that this page could not be read, that your marks are safe, and offer to try again.
- **QRN-12** (`qrn-wird-03`): In the Quran itself no message is needed: the button of the wird gets a ring for a moment. None at all when it is finished.
- **QRN-14** (`qrn-go-04`): Say so, and offer to look in the text of the Quran.
- **QRN-16** (`qrn-ayah-08`): “Al-Baqarah 11 is now a card”, with “Show”.
- **QRN-17** (`qrn-ayah-04`): Only the five colours on the line. The name shows when you point at one.
- **QRN-18** (`qrn-book-06`): One row: search, roots or words, cards.
- **QRN-19** (`qrn-read-04`): One line under the switch: “Written in English. Arabic comes later.” Plain names for the rest.
- **QRN-20** (`qrn-read-13`): Names a reader knows: Madinah Mushaf, Al-Husary, English.
- **QRN-22** (`qrn-ayah-12`): Say that the ayah was not shared, offer to copy it, and go away by itself.

## 09 · Sunnah

Online: https://claude.ai/artifact/K9g48TLV4QrxcQPXzp6CAY · key `sunnah`

- **SUN-04** (`sun-find-02`): Say where it looked, show the place with the word, and mark it.
- **SUN-05** (`sun-find-01`): Say in how many hadiths of the collection it stands, with a button that shows them.
- **SUN-07** (`sun-panel-03`): Take the button away. A large view of the commentary takes its place.
- **SUN-09** (`sun-panel-13`): Four lines a reader understands: text, commentary, rulings, similar. The details can be copied.
- **SUN-11** (`sun-go-09`): The three real choices on this page: one hadith or the whole book, English, and copying with or without the chain.
- **SUN-13** (`sun-read-06`): The Arabic takes the whole width. One small line says it once.
- **SUN-15** (`sun-read-04`): No band when the source gives no name.
- **SUN-17** (`sun-state-01`): One sentence and one button. For a fault: your notes are safe, try again.
- **SUN-18** (`sun-state-04`): Say nothing until the number is known.
- **SUN-19** (`sun-panel-08`): One line for each scholar. Where it comes from is behind one line at the end.

## 10 · Poetry

Online: https://claude.ai/artifact/WQAvZy3VGx5t3PqWAB7bmN · key `poetry`

- **BYN-03** (`byn-read-02`): Three buttons beside the verse, in the free margin: note, copy, more.
- **BYN-07** (`byn-panel-02`): The verse, then your words. This poem first; one press for all poems.
- **BYN-09** (`byn-read-01`): One quiet line: metre, rhyme, number of verses. The addresses go behind the “i”. The bar names the poem from the beginning.
- **BYN-10** (`byn-list-03`): One button in the middle, “Show more poems”, with how many you see.
- **BYN-11** (`byn-poets-04`): One sentence, and two buttons: look in the poems, or clear the search.
- **BYN-13** (`byn-rec-01`): Three clear buttons, each with one line. The name is asked after that.
- **BYN-14** (`byn-set-01`): One sentence, one button, in the middle, like the other empty pages.
- **BYN-15** (`byn-read-06`): Only how the poem looks. Copy, share and learning go into the “…” of the poem.
- **BYN-17** (`byn-state-09`): The reading options of Poetry on a page of their own, or no such line in the menu.

## 11 · Notes

Online: https://claude.ai/artifact/Krf79USCaWUnsu7TuN8VNU · key `notes`

- A few main buttons evergreen. **New window without a page:** pressing a link to a person (@) opens a small window (KEY-868). Look at it live first, then make its page in both languages.

## 12 · Review

Online: https://claude.ai/artifact/4WoXPWwa1K7dcXtukEtC8j · key `review`

- A few main buttons evergreen. Nothing else.

## 13 · Lectures

Online: https://claude.ai/artifact/HgMGJpLWoHv7mZge11vavo · key `lectures`

- A press with the right button on a sentence offers to correct it (`lec-one-05`); a few main buttons evergreen.
- **LEC-01** (`lec-write-04`): One line says so. Press a sentence with the right button to correct it, and hear it again while you do. Corrected sentences stay when the text is made anew.

## 14 · Pathways

Online: https://claude.ai/artifact/35JVCrjHrZYZhsCQUwDa4R · key `path`

- The old second exam window is gone, so its page goes too; a few main buttons evergreen.
- **PTH-03** (`chk-exam-03`): One window. The only thing the old one had alone, the plan day by day, folds out below the sentence “It fits”.
- **PTH-04** (`chk-del-02`): The message names the step and offers “Undo”, for steps, stages and pathways. The steps of a deleted pathway leave “Tasks” with it.

## 15 · Tasks

Online: https://claude.ai/artifact/7EGs494q4Ui3Vf3R6Vx2m5 · key `tasks`

- The lists can be dragged (`tsk-list-01`, `tsk-list-07`); see also `tsk-task-08`.
- **TSK-03** (`tsk-task-01`): Each row has its name and its answer: Due · Today, Repeat · Never, List · Study.
- **TSK-01** (`tsk-path-01`): The pathway stands as one line with its next step. At the side it has a place of its own, with its name.
- **TSK-02** (`tsk-list-04`): “Save list”, “Delete list…”, and the question says what happens to its tasks. You drag a list to its place.
- **TSK-04** (`tsk-day-01`): Today, Tomorrow, Thursday, “4 days late”. One place for the star.
- **TSK-05** (`tsk-min-01`): The line has a place of its own under the list.
- **TSK-07** (`tsk-task-06`): No question. “… is deleted” with “Undo”, as in the Library.
- **TSK-08** (`tsk-day-01`): “Tasks” everywhere.
- **TSK-09** (`tsk-mini-02`): Today’s tasks stand there to be chosen, also “nothing from the list”, and 15, 25 or 50 minutes.
- **TSK-11** (`tsk-list-11`): Your word, and one press to add it as a task.

## 16 · Statistics

Online: https://claude.ai/artifact/W6YmtPHJpdsjywR5oBjuzW · key `stats`

- With nothing read yet it shows books finished and books being read (LIB-27).

## 17 · Feed

Online: https://claude.ai/artifact/18SvaYVTbD2sSjbfx3jH5p · key `feed`

- A few main buttons evergreen. Nothing else.

## 19 · Prayer and Islamic studies

Online: https://claude.ai/artifact/RsT5XGnnjyQdKBaGqAF4fz · key `prayer`

- A few main buttons evergreen. Nothing else.

## 20 · Settings

Online: https://claude.ai/artifact/KeNVjpW8vQ3ZT5FCwqdLDF · key `settings`

- The Tasks section (`set-sec-planner`), the Quran section (three lines that say how it is set) and the Sunnah section (three real choices); a few main buttons evergreen.

## 21 · First start and tours

Online: https://claude.ai/artifact/LPnXH3YsSHDQWiQyNAvAfk · key `first`

- The guides are listed under Support; the empty library offers only to add a book.
- **FST-03** (`fst-post`): The page says: “Write your answer, and close it. It is kept.”
- **FST-05** (`fst-l-offer`): In the empty library it only shows how to add books. The rest comes when the first book is there.
- **FST-06** (`fst-n-offer`): A list of the guides on the page “Support”, with what you have done.
