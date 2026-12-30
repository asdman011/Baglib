# 09 · Sunnah

<!-- Written by docs/design/tools/design.mjs. Do not edit by hand: answers go into designs.json, words into the design itself. -->

Hadith collections, their explanations, search, lists and cards.

- **State:** drawn; suggestions wait · Jira KEY-901
- **Design:** https://claude.ai/artifact/K9g48TLV4QrxcQPXzp6CAY (private to the user) · saved 2026-12-29, version 1798513211-f1ea
- **Pictures:** 186. A name in `this form` is a picture: `docs/design/previews/sunnah/<name>.webp`. Its page is `docs/design/canvases/sunnah/<name>.dc.html`, and online it is `<design>#artboard-<name>`.
- **Names:** `…-now` is the app as it is, `…-was` how it looked before a suggestion was built, `…-better` the drawn suggestion that is still open, `ar-…` the Arabic interface.
- **Not tried:** Importing another file of collections, pages of Shamela on the web, the share window of Windows, dragging a hadith into a note, adding a hadith to a note, answers of an AI, a touch screen, everything with the keyboard alone, the copy buttons.

## Suggestions

### SUN-01 · What you write here is in no backup

Broken · Small work · **Repaired on 28 December 2026 (KEY-902)** · `sun-own-10-now` `ar-sun-own-10-now`

- How it was: It is kept only in a small store of this one computer. It is not in the backup, not in the sync, not in your notes, and the search does not find it. “Saved locally” does not say so.
- Now: Keep it in the library like every note, and bring over what is there already.
- Gain: Your thoughts on the hadiths survive a new computer.

### SUN-02 · Four places for your own words

Confusing · Medium work · **Built on 30 December 2026 (KEY-980)** · `sun-own-01-was` `sun-own-01-now` `ar-sun-own-01-was` `ar-sun-own-01-now`

- How it was: “Take a note”, “Comment”, “My comments and reflections” and “My personal commentary”. The first two open the same box, the last two lie in two parts of the panel.
- Now: One: “Write a note”. It stands in the panel under “My notes”, with a kind if you want one: reflection, question, reference.
- Gain: You know where to write, and where to find it.

### SUN-03 · The top looks different from the Quran, the Library and your notes

Confusing · Medium work · **Built on 30 December 2026 (KEY-980)** · `sun-read-01-was` `sun-read-01-now` `ar-sun-read-01-was` `ar-sun-read-01-now`

- How it was: Three wide lists of the same weight, no name of the screen, and a second row for back, next and the search. Notes, Library, Quran and Poetry have one bar.
- Now: One bar: the collection as the name, the book, “1 of 7” with the arrows, the search and one menu.
- Gain: You feel at home at once, and the hadith begins 60 points higher.

### SUN-04 · “Matches in this book” even when it looked everywhere

Confusing · Small work · **Built on 29 December 2026 (KEY-954)** · `sun-find-02-was` `sun-find-02-now` `ar-sun-find-02-was` `ar-sun-find-02-now`

- How it was: The line says “this book” for the collection and for all collections too. You see the beginning of each hadith and not the place with your word: in three of the first six it does not show at all.
- Now: Say where it looked, show the place with the word, and mark it.
- Gain: You see at a glance why a hadith was found.

### SUN-05 · Nothing found, although 17 hadiths have the word

Confusing · Small work · **Built on 29 December 2026 (KEY-954)** · `sun-find-01-was` `sun-find-01-now` `ar-sun-find-01-was` `ar-sun-find-01-now`

- How it was: The search looks in this one book only. It says “0” and leaves you there.
- Now: Say in how many hadiths of the collection it stands, with a button that shows them.
- Gain: You find what is there.

### SUN-06 · The commentary begins far down, under lines for programmers

Confusing · Medium work · **Built on 30 December 2026 (KEY-969)** · `sun-panel-01-was` `sun-panel-01-now` `ar-sun-panel-01-was` `ar-sun-panel-01-now`

- How it was: “Shamela:1673:v1:p9:s2880629”, “Automated text match score: 100% — not a correctness probability”, three buttons; and then the whole hadith again, which stands beside it.
- Now: Name of the book, author and page. The commentary begins at once. The rest is behind the “i”.
- Gain: You read Ibn Hajar where you now read numbers.

### SUN-08 · Commentary is there twice, and “Related” hides four other things

Confusing · Medium work · **Waiting for the user** · `sun-panel-10-now` `sun-panel-10-better` `ar-sun-panel-10-now` `ar-sun-panel-10-better`

- Now: Rulings, roots, similar hadiths and sources are small buttons inside “Related”, which itself opens with the commentary again.
- Change: Five plain names at the top: Commentary, Rulings, Similar, Roots, My notes.
- Gain: Everything is one press away.

### SUN-10 · “Similar hadiths 0” for a hadith that comes in fourteen places

Confusing · Medium work · **Waiting for the user** · `sun-panel-11-now` `sun-panel-11-better` `ar-sun-panel-11-now` `ar-sun-panel-11-better`

- Now: Of 571 hadiths looked at, 486 have no similar one here. It says “No hadiths match your search in this book”, though you did not search. The commentary itself names six other places of this hadith.
- Change: Show the places the commentary names, and offer to search its words in all collections.
- Gain: You find the other wordings of a hadith.

### SUN-11 · The settings of this screen lead back to this screen

Confusing · Small work · **Built on 29 December 2026 (KEY-954)** · `sun-go-09-was` `sun-go-09-now` `ar-sun-go-09-was` `ar-sun-go-09-now`

- How it was: “Settings for this screen” opens the settings, and “Configure” there only shows the Sunnah again. There is nothing to choose.
- Now: The three real choices on this page: one hadith or the whole book, English, and copying with or without the chain.
- Gain: No more going round in a circle.

### SUN-12 · Thousands of cards without a word

Confusing · Medium work · **Waiting for the user** · `sun-deck-06-now` `sun-deck-06-better` `ar-sun-deck-06-now` `ar-sun-deck-06-better`

- Now: It does not say that this makes 7,345 cards. While they are made there is no sign of it: 4,400 cards took 24 seconds here, and BagLib stood still for up to 3 seconds at a time.
- Change: The number before you press, how long it takes to learn them, and a bar while it works in the background.
- Gain: No surprise in tomorrow’s review.

### SUN-16 · Long plain lists to choose from

Confusing · Medium work · **Waiting for the user** · `sun-go-01-now` `sun-go-01-better` `ar-sun-go-01-now` `ar-sun-go-01-better`

- Now: 15 collections, up to 97 books and up to 400 hadiths, without a search. Two of the collections are work lists: “Unmatched records (QuranLab)” and “Records under review (QuranLab)”. The open list belongs to Windows and is not on this picture.
- Change: A list at the side as in the Quran: the six books first, then the others, with a field to find a book or a number. The work lists go behind one line at the end.
- Gain: Any book in two presses.

### SUN-17 · Without the collections it asks for “the LK-Hadith-Corpus ZIP”

Confusing · Small work · **Built on 29 December 2026 (KEY-954)** · `sun-state-01-was` `sun-state-01-now` `ar-sun-state-01-was` `ar-sun-state-01-now`

- How it was: Nobody knows what that is or where to get it. When the file cannot be read, the message and this welcome stand there together.
- Now: One sentence and one button. For a fault: your notes are safe, try again.
- Gain: You know what to do next.

### SUN-21 · The panel covers the hadith it explains

Confusing · Medium work · **Waiting for the user** · `sun-state-07-now` `sun-state-07-better` `ar-sun-state-07-now` `ar-sun-state-07-better`

- Now: Under about 1,200 points it lies on the Arabic text, and on the search too.
- Change: The hadith moves aside: Arabic only, beside the panel.
- Gain: You read text and commentary together.

### SUN-07 · “Beside the hadith” makes two columns of five words

Untidy · Small work · **Built on 29 December 2026 (KEY-954)** · `sun-panel-03-was` `sun-panel-03-now` `ar-sun-panel-03-was` `ar-sun-panel-03-now`

- How it was: The narrow panel is split, and one half shows the hadith once more. It stands beside the panel already.
- Now: Take the button away. A large view of the commentary takes its place.
- Gain: One button less, and lines you can read.

### SUN-09 · The sources show names of files

Untidy · Small work · **Built on 29 December 2026 (KEY-954)** · `sun-panel-13-was` `sun-panel-13-now` `ar-sun-panel-13-was` `ar-sun-panel-13-now`

- How it was: “tools/hadith-alignment/src/master_registry.py”, “row:3 · verbatim”, “Arabic_Comment, Arabic_Grade…”.
- Now: Four lines a reader understands: text, commentary, rulings, similar. The details can be copied.
- Gain: You can tell someone where it comes from.

### SUN-13 · Musnad Ahmad leaves half the page empty

Untidy · Small work · **Built on 29 December 2026 (KEY-954)** · `sun-read-06-was` `sun-read-06-now` `ar-sun-read-06-was` `ar-sun-read-06-now`

- How it was: It has no English at all. “English translation is unavailable in this corpus record” is even used as the title of the book.
- Now: The Arabic takes the whole width. One small line says it once.
- Gain: Twice the room for 28,129 hadiths.

### SUN-14 · The first subject is not a subject

Untidy · Medium work · **Waiting for the user** · `sun-go-04-now` `sun-go-04-better` `ar-sun-go-04-now` `ar-sun-go-04-better`

- Now: «مسند الإمام أحمد بن حنبل (» with 17,069 hadiths comes before Prayer: 40 parts of that book have only the title page as their name. Fasting is there several times under other titles.
- Change: Leave the nameless parts out, and join titles that mean the same.
- Gain: A list of subjects you can use.

### SUN-15 · An empty band where a bab has no name

Untidy · Small work · **Built on 29 December 2026 (KEY-954)** · `sun-read-04-was` `sun-read-04-now` `ar-sun-read-04-was` `ar-sun-read-04-now`

- How it was: Only “3” stands in it, twice in English.
- Now: No band when the source gives no name.
- Gain: No line that looks broken.

### SUN-18 · “Hadiths in this book: 0” while it loads

Untidy · Small work · **Built on 29 December 2026 (KEY-954)** · `sun-state-04-was` `sun-state-04-now` `ar-sun-state-04-was` `ar-sun-state-04-now`

- How it was: It looks as if the book were empty. The list of hadiths is blank too.
- Now: Say nothing until the number is known.
- Gain: No fright.

### SUN-19 · Five rulings fill two screens

Untidy · Small work · **Built on 29 December 2026 (KEY-954)** · `sun-panel-08-was` `sun-panel-08-now` `ar-sun-panel-08-was` `ar-sun-panel-08-now`

- How it was: Under each stands “Ruling on the hadith” and “Glossary rendering of an English label”.
- Now: One line for each scholar. Where it comes from is behind one line at the end.
- Gain: You compare them at a glance.

### SUN-20 · Chapter, Kitab and book mean the same thing here

Untidy · Small work · **Waiting for the user** · `sun-go-02-now` `sun-go-02-better` `ar-sun-go-02-now` `ar-sun-go-02-better`

- Now: “Whole chapter”, “This chapter (Kitab)”, “Hadiths in this book”. In Arabic «الكتاب الحالي (الفصل)». Below that a loose heap of buttons and the line “Research edition · Collections: 15”.
- Change: One word: book. One tidy menu with everything of this screen.
- Gain: You find a choice without trying three menus.

## Scenarios

### Reading hadiths

- **One hadith** · `sun-read-01-was` `sun-read-01-now` `ar-sun-read-01-was` `ar-sun-read-01-now` · SUN-03
- **A whole book** · `sun-read-02-now` `ar-sun-read-02-now`
  - Bab by bab, with the names in both languages. The chain is quieter than the words of the Prophet.
- **Further down the book** · `sun-read-03-now`
  - More hadiths load as you go. The bar stays.
- **A long hadith, and a bab without a name** · `sun-read-04-was` `sun-read-04-now` `ar-sun-read-04-was` `ar-sun-read-04-now` · SUN-15
- **The last hadith** · `sun-read-05-now`
  - The arrow rests. Before that it goes on into the next book by itself.
- **A collection without English** · `sun-read-06-was` `sun-read-06-now` `ar-sun-read-06-was` `ar-sun-read-06-now` · SUN-13
- **The Forty Hadith of al-Nawawi** · `sun-read-07-now` `ar-sun-read-07-now` · SUN-16
  - SUN-16 here: Collection and book have the same name, side by side.
  - Read like any other collection.
- **Pointing at a narrator** · `sun-read-08-now` `ar-sun-read-08-now`
  - The name only, and “coming soon”. You decided on 27 December to wait with the narrators, so nothing is suggested here.
- **About the texts** · `sun-read-09-was` `sun-read-09-now` `ar-sun-read-09-was` `ar-sun-read-09-now` · SUN-09
  - Says openly what is computed and that no scholar has checked it.
  - SUN-09 here: Four lines a reader understands: text, commentary, rulings, similar. The details can be copied. Gain: You can tell someone where it comes from. How it was: The words are for people who know the data: LK, Itqan, corpus.

### Choosing, options and subjects

- **Choosing a collection or a book** · `sun-go-01-now` `sun-go-01-better` `ar-sun-go-01-now` `ar-sun-go-01-better` · SUN-16
- **The reading options** · `sun-go-02-now` `sun-go-02-better` `ar-sun-go-02-now` `ar-sun-go-02-better` · SUN-20
- **The largest letters** · `sun-go-03-now`
  - Both languages grow. The place is kept.
- **Subjects** · `sun-go-04-now` `sun-go-04-better` `ar-sun-go-04-now` `ar-sun-go-04-better` · SUN-14
- **The books of a subject** · `sun-go-05-now` · SUN-14
  - SUN-14 here: Forty times the same name.
- **Finding a subject** · `sun-go-06-now` `ar-sun-go-06-now` · SUN-14
  - SUN-14 here: “fast” gives five lines: The Book of Fasting, Fasting, The Book on Fasting, Fasting again, and Holding Fast.
- **The numbers** · `sun-go-07-now` `ar-sun-go-07-now`
  - All collections with their hadiths, books and commentaries. They come in half a second when the computer has read them once.
- **More options** · `sun-go-08-was` `sun-go-08-now` · SUN-11
  - SUN-11 here: The three real choices on this page: one hadith or the whole book, English, and copying with or without the chain. Gain: No more going round in a circle. How it was: A menu with one line.
- **Settings of the Sunnah** · `sun-go-09-was` `sun-go-09-now` `ar-sun-go-09-was` `ar-sun-go-09-now` · SUN-11

### Searching

- **Looking for a word in this book** · `sun-find-01-was` `sun-find-01-now` `ar-sun-find-01-was` `ar-sun-find-01-now` · SUN-05
- **In the whole collection** · `sun-find-02-was` `sun-find-02-now` `ar-sun-find-02-was` `ar-sun-find-02-now` · SUN-04
- **In all collections** · `sun-find-03-was` `sun-find-03-now` `ar-sun-find-03-was` `ar-sun-find-03-now` · SUN-04
  - SUN-04 here: Say where it looked, show the place with the word, and mark it. Gain: You see at a glance why a hadith was found. How it was: “In this book”, but these are three collections.
- **Very many results** · `sun-find-04-now`
  - Shows the first 200 and says so.
- **Nothing found** · `sun-find-05-was` `sun-find-05-now` `ar-sun-find-05-was` `ar-sun-find-05-now` · SUN-05
  - SUN-05 here: Say in how many hadiths of the collection it stands, with a button that shows them. Gain: You find what is there. How it was: Only “0”.
- **By its number** · `sun-find-06-now` `ar-sun-find-06-now`
  - A number finds the hadith.
- **When the search fails** · `sun-find-07-was` `sun-find-07-now` · SUN-17
  - SUN-17 here: One sentence and one button. For a fault: your notes are safe, try again. Gain: You know what to do next. How it was: Speaks of importing the collections again, and has no “Try again”.

### The study panel

- **Commentary** · `sun-panel-01-was` `sun-panel-01-now` `ar-sun-panel-01-was` `ar-sun-panel-01-now` · SUN-06
- **Commentary of al-Nawawi on Muslim** · `sun-panel-02-was` `sun-panel-02-now` · SUN-06
  - Each collection has its own commentary.
  - SUN-06 here: Name of the book, author and page. The commentary begins at once. The rest is behind the “i”. Gain: You read Ibn Hajar where you now read numbers. How it was: The same lines above it.
- **“Beside the hadith”** · `sun-panel-03-was` `sun-panel-03-now` `ar-sun-panel-03-was` `ar-sun-panel-03-now` · SUN-07
- **“Compact text area”** · `sun-panel-04-now` · SUN-07
  - SUN-07 here: Take the button away. A large view of the commentary takes its place. Gain: One button less, and lines you can read. How it was: The same text in a smaller box. Nobody will miss it.
- **No commentary** · `sun-panel-05-now` `ar-sun-panel-05-now`
  - Says so, and offers the book on the web.
- **Translations** · `sun-panel-06-now` `ar-sun-panel-06-now` · SUN-08
  - SUN-08 here: The English that stands beside the panel already.
- **What stands under a hadith** · `sun-panel-07-now` `ar-sun-panel-07-now`
  - How it was judged, in one line, and a button to the scholars.
- **Rulings of scholars** · `sun-panel-08-was` `sun-panel-08-now` `ar-sun-panel-08-was` `ar-sun-panel-08-now` · SUN-19
- **More rulings** · `sun-panel-09-now`
  - Names the ruling whose scholar is unknown, and says that it may repeat another one.
- **Related** · `sun-panel-10-now` `sun-panel-10-better` `ar-sun-panel-10-now` `ar-sun-panel-10-better` · SUN-08
- **No similar hadiths** · `sun-panel-11-now` `sun-panel-11-better` `ar-sun-panel-11-now` `ar-sun-panel-11-better` · SUN-10
- **Similar hadiths** · `sun-panel-11b-now` `ar-sun-panel-11b-now`
  - With the name of the collection. It says that a program found them.
- **Roots and ayahs** · `sun-panel-12-now` `ar-sun-panel-12-now`
  - With the warning that the same root is not the same meaning.
- **Hadiths with the same root** · `sun-panel-15-now`
  - The first 30, with their places.
- **An ayah from there** · `sun-panel-16-now` `ar-sun-panel-16-now`
  - Opens the Quran at this ayah and marks it.
- **A similar hadith, opened** · `sun-panel-14-now`
  - In a tab of its own, so that your place is kept.
- **Sources** · `sun-panel-13-was` `sun-panel-13-now` `ar-sun-panel-13-was` `ar-sun-panel-13-now` · SUN-09
- **The panel cannot be read** · `sun-panel-17-now`
  - Says it, and “Try again” is there.

### Your notes, lists and cards

- **The menu of a hadith** · `sun-own-01-was` `sun-own-01-now` `ar-sun-own-01-was` `ar-sun-own-01-now` · SUN-02
- **More actions** · `sun-own-02-now` `ar-sun-own-02-now`
  - What you need less often.
- **Saving to a list** · `sun-own-03-now`
  - Starred, your lists, or a new one.
- **A new list** · `sun-own-04-now`
  - One field.
- **In a list** · `sun-own-05-now` `ar-sun-own-05-now`
  - The hadith shows the name of the list.
- **Only what is in a list** · `sun-own-06-now` `ar-sun-own-06-now`
  - One line for each hadith of the list, from every book.
- **Starred** · `sun-own-07-now`
  - A star, and a filter appears above.
- **Highlighted** · `sun-own-08-now` `ar-sun-own-08-now`
  - Only the words of the hadith are coloured, not the chain. Clear in both themes.
- **A note** · `sun-own-09-now` `ar-sun-own-09-now`
  - The note box you approved, with the place of the hadith.
- **A comment** · `sun-own-16-was` `sun-own-16-now` · SUN-02
  - SUN-02 here: One: “Write a note”. It stands in the panel under “My notes”, with a kind if you want one: reflection, question, reference. Gain: You know where to write, and where to find it. How it was: The same box as for a note.
- **My comments and reflections** · `sun-own-10-now` `ar-sun-own-10-now` · SUN-01
- **The notes part of the panel** · `sun-own-17-was` `sun-own-17-now` · SUN-02
  - SUN-02 here: One: “Write a note”. It stands in the panel under “My notes”, with a kind if you want one: reflection, question, reference. Gain: You know where to write, and where to find it. How it was: Holds copying and sharing too, but not the notes you made.
- **My personal commentary** · `sun-own-12-was` `sun-own-12-now` `ar-sun-own-12-was` `ar-sun-own-12-now` · SUN-02
  - SUN-02 here: One: “Write a note”. It stands in the panel under “My notes”, with a kind if you want one: reflection, question, reference. Gain: You know where to write, and where to find it. How it was: The better one of the two: it is in the backup and knows kinds. But it lies hidden under “Related”.
- **What is copied and shared** · `sun-own-11-now` `ar-sun-own-11-now`
  - English, chain, place, or the source only.
- **After making a card** · `sun-own-13-was` `sun-own-13-now` · QRN-16
  - QRN-16 here: How it was: “Action completed”: it does not say what was made. The repair for the Quran serves here too.
- **Memorising** · `sun-own-14-now` `ar-sun-own-14-now`
  - Hide the words little by little.
- **Explaining it back** · `sun-own-15-now`
  - You write first. Only then is it compared.

### Cards from a book

- **The menu of a book** · `sun-deck-01-now`
  - Cards from this book, or from the whole collection.
- **Cards from a book** · `sun-deck-02-now` `ar-sun-deck-02-now`
  - Three kinds of cards, and it follows the source.
- **Cards from one bab** · `sun-deck-03-now`
  - Small enough for a week.
- **Made** · `sun-deck-04-now`
  - Says how many.
- **A second time** · `sun-deck-05-now` · SUN-12
  - SUN-12 here: “Another deck already has this name.” It could offer to open that deck.
- **Cards from a whole collection** · `sun-deck-06-now` `sun-deck-06-better` `ar-sun-deck-06-now` `ar-sun-deck-06-better` · SUN-12
- **While they are made** · `sun-deck-07-now` · SUN-12
  - SUN-12 here: Only the button is paler.
- **All made** · `sun-deck-08-now`
  - Says how many.

### When something is missing, and sizes

- **No collections yet** · `sun-state-01-was` `sun-state-01-now` `ar-sun-state-01-was` `ar-sun-state-01-now` · SUN-17
- **The collections cannot be read** · `sun-state-02-was` `sun-state-02-now` `ar-sun-state-02-was` `ar-sun-state-02-now` · SUN-17
  - SUN-17 here: One sentence and one button. For a fault: your notes are safe, try again. Gain: You know what to do next. How it was: Two messages at once.
- **One book cannot be read** · `sun-state-03-was` `sun-state-03-now` `ar-sun-state-03-was` `ar-sun-state-03-now` · SUN-18
  - SUN-18 here: Say nothing until the number is known. Gain: No fright. How it was: “Hadiths in this book: 0” beside the message.
- **Loading** · `sun-state-04-was` `sun-state-04-now` `ar-sun-state-04-was` `ar-sun-state-04-now` · SUN-18
- **A large screen** · `sun-state-05-now`
  - The hadith stays in the middle, the panel at the side.
- **A smaller window** · `sun-state-06-now`
  - Everything fits.
- **A smaller window with the panel** · `sun-state-07-now` `sun-state-07-better` `ar-sun-state-07-now` `ar-sun-state-07-better` · SUN-21
- **The smallest window** · `sun-state-08-now` `ar-sun-state-08-now`
  - Arabic above, English below.
- **The smallest window with the panel** · `sun-state-09-now` · SUN-21
  - SUN-21 here: Only a strip of the hadith is left.
- **In the other theme** · `sun-state-10-now` `ar-sun-state-10-now`
  - English in the dark theme, Arabic in the light one.

## Other pages

### Overview

- Overview · `Main`
