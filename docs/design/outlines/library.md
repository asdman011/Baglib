# 02 · Library

<!-- Written by docs/design/tools/design.mjs. Do not edit by hand: answers go into designs.json, words into the design itself. -->

All books, series, lists and categories.

- **State:** drawn; suggestions wait · Jira KEY-867
- **Design:** https://claude.ai/artifact/Lv4hca9Dg4AtY5sLoYY6iC (private to the user) · saved 2026-12-29, version 1798513463-60a9
- **The app has changed since; not shown here yet:** main buttons are evergreen, Delete is deep red (KEY-948, Claude Code); the list of shortcuts (press ?) shows this screen's keys first and real key names, and there are new keys (KEY-952, Claude Code); small suggestions built (KEY-953, KEY-954)
- **Pictures:** 138. A name in `this form` is a picture: `docs/design/previews/library/<name>.webp`. Its page is `docs/design/canvases/library/<name>.dc.html`, and online it is `<design>#artboard-<name>`.
- **Names:** `…-now` is the app as it is, `…-was` how it looked before a suggestion was built, `…-better` the drawn suggestion that is still open, `ar-…` the Arabic interface.
- **Not tried:** Asking catalogues online, a real cloud copy and a real server (the test copy has no internet); renaming, adding parts and deleting inside the panel of a series.

## Suggestions

### LIB-01 · The assistant’s button covers “Deselect all”

Broken · Small work · **Repaired on 28 December 2026** · `lib-many-02-was` `lib-many-02-now` `ar-lib-many-02-was` `ar-lib-many-02-now`

- How it was: The assistant’s round button lies exactly on “Deselect all”. It cannot be pressed at all, in either language.
- Now: The assistant’s button moves up while books are selected.
- Gain: You can end the selection with the mouse.

### LIB-02 · A loan without a date shows Arabic words in the English app

Broken · Small work · **Repaired on 28 December 2026** · `lib-book-12-now` `ar-lib-book-12-now`

- How it was: Without a return date the history says “غير محدد” in the English app: the words are stored in the book’s data.
- Now: An empty date stays empty, and the screen says “No return date” in your language.
- Gain: No foreign words on your screen.

### LIB-03 · Pressing a cover does nothing

Confusing · Small work · **Built on 29 December 2026 (KEY-953)** · `lib-book-01-was` `lib-book-01-now` `ar-lib-book-01-was` `ar-lib-book-01-now`

- How it was: Pressing a cover does nothing, once or twice. Only the title under it opens the book, or “Read”, which appears when you point at the cover.
- Now: Pressing the cover opens the book. Pointing at it shows only the tick for choosing several.
- Gain: The most natural press in a library works.

### LIB-04 · “Export” saves a technical file that no reading program opens

Confusing · Medium work · **Waiting for the user** · `lib-book-02-was` `lib-book-02-now` `lib-book-02-better` `ar-lib-book-02-was` `ar-lib-book-02-now` `ar-lib-book-02-better`

- Now: “Export” asks where to save “baglib-books.json”, a file for programs. The window’s title is a line of code. Afterwards nothing says that it worked.
- Change: “Save a copy” offers the book itself, a citation, or your notes and highlights, and then says where the file is.
- Gain: You get what you were after when you pressed it.

### LIB-06 · The first star pushes every book down

Confusing · Small work · **Built on 29 December 2026 (KEY-953)** · `lib-find-02-was` `lib-find-02-now` `ar-lib-find-02-was` `ar-lib-find-02-now`

- How it was: The first star makes a new row appear above the books. Everything jumps down 46 points, and the next press lands on another book.
- Now: The row is always there, so nothing moves. Only the number after “Starred” changes.
- Gain: You can star several books one after another without missing.

### LIB-07 · Filters live in three places with changing names

Confusing · Medium work · **Waiting for the user** · `lib-find-07-now` `lib-find-07-better` `ar-lib-find-07-now` `ar-lib-find-07-better`

- Now: The filter button opens a small panel. Its “More filters” opens a rail named “Topics”, which has a list “Topics” and one more “More filters”. The size of the covers hides at the bottom of that rail.
- Change: The panel holds how it looks: covers or list, size, order. One line leads to the filters, and that place is called “Filters”.
- Gain: You look for a thing in one place only.

### LIB-08 · The menu names the next reading status as if it were the present one

Confusing · Small work · **Built on 29 December 2026 (KEY-953)** · `lib-book-02-was` `lib-book-02-now` `lib-book-02-better` `ar-lib-book-02-was` `ar-lib-book-02-now` `ar-lib-book-02-better`

- How it was: “Reading Status: Reading” is not what the book is now, but what one press turns it into.
- Now: The line shows the status of today and opens the three choices.
- Gain: You see where the book stands and choose what you mean.

### LIB-09 · A finished book says “In progress”

Confusing · Small work · **Built on 29 December 2026 (KEY-953)** · `lib-book-03-was` `lib-book-03-now` `ar-lib-book-03-was` `ar-lib-book-03-now`

- How it was: A finished book says “In progress · 100%”, and a finished paper book “In progress · 0%”. “Not indexed yet” says nothing to a reader.
- Now: The panel says “Finished”. The line about search says in plain words when it is ready.
- Gain: You can believe what the panel says.

### LIB-10 · Nothing shows that a book is lent

Confusing · Small work · **Built on 29 December 2026 (KEY-953)** · `lib-book-04-was` `lib-book-04-now` `ar-lib-book-04-was` `ar-lib-book-04-now`

- How it was: This book is with Khalid, but neither the panel nor the card says so. The large “Read” is grey, because a paper book has no file.
- Now: The panel says who has it and since when, with “It is back” beside it. The card says “With Khalid”. The large button offers what is possible: add its pages with the phone.
- Gain: You find out before you search your shelves.

### LIB-19 · A category does not say how many books it has, and “Tafsir” opens an empty Library

Confusing · Medium work · **Waiting for the user** · `lib-cat-01-now` `lib-cat-01-better` `ar-lib-cat-01-now` `ar-lib-cat-01-better`

- Now: Nothing says how many books a category has, or that pressing its name opens them. “Tafsir” opened an empty Library, although three books have the subject Tafsir: subjects and categories do not know each other. In English the Arabic name stands behind each in grey.
- Change: Each category shows its number of books, and a book with the subject Tafsir counts under Tafsir. Its tools appear when you point at it.
- Gain: The tree becomes a way to your books, not only a list of names.

### LIB-23 · The check says all 27 books “need attention”

Confusing · Medium work · **Waiting for the user** · `lib-care-04-now` `lib-care-04-better` `ar-lib-care-04-now` `ar-lib-care-04-better`

- Now: All 27 books “need attention”, because a year, an ISBN or an edition is missing. Six coloured labels stand on every book.
- Change: The window says in sentences what is missing and how much it matters. Each line leads to its books.
- Gain: You see that only four books really need you.

### LIB-25 · A new category must have an Arabic name, even in the English app

Confusing · Small work · **Built on 29 December 2026 (KEY-953)** · `lib-cat-03-was` `lib-cat-03-now` `ar-lib-cat-03-was` `ar-lib-cat-03-now`

- How it was: The Arabic name comes first and is required, also when you use BagLib in English.
- Now: One field “Name” in the language you use. The other language can be added if you want.
- Gain: Someone who knows no Arabic can add a category.

### LIB-27 · Statistics say “nothing yet” although four books are finished

Confusing · Small work · **Built on 29 December 2026 (KEY-953)** · `ar-lib-care-06-now`

- How it was: The window says “No reading statistics yet”, although four books are finished and four are being read.
- Now: It shows what is known already: books finished, books being read. Time read comes when you read inside BagLib.
- Gain: The first look is not a disappointment.

### LIB-05 · The large “Featured” card takes the place of ten books

Untidy · Medium work · **Waiting for the user** · `lib-find-01-was` `lib-find-01-now` `lib-find-01-better` `ar-lib-find-01-was` `ar-lib-find-01-now` `ar-lib-find-01-better`

- Now: The large “Featured” card shows the first book a second time and says “Reading Status” without a status. Under it only one row of five books fits.
- Change: The card goes. One quiet row stays in its place: All, Reading, Finished, Starred, and your lists. Two rows of books fit.
- Gain: You see twelve books instead of five without scrolling.

### LIB-11 · The edit window has seven button colours and a cut-off row

Untidy · Large work · **Waiting for the user** · `lib-book-05-now` `lib-book-05-better` `ar-lib-book-05-now` `ar-lib-book-05-better`

- Now: Blue, green, orange and red buttons compete. The row of kinds (2) is cut off at the edge. The field for the cover (3) shows a long line of code. A button with >_ (4) is for programmers.
- Change: One row of four tabs, the few fields most people need, everything rare under “More details”. One main button: Save.
- Gain: You find the title and the author at once and are not afraid to press something.

### LIB-12 · The bar for several books has nine actions in seven colours on two rows

Untidy · Small work · **Built on 29 December 2026 (KEY-953)** · `lib-many-02-was` `lib-many-02-now` `ar-lib-many-02-was` `ar-lib-many-02-now`

- How it was: Nine actions in seven colours fill two rows and hide the titles of the books.
- Now: One quiet row: the number, five common actions, “More” for the rest. Only Delete is red.
- Gain: You see the action you want and still see your books.

### LIB-13 · Sorted by author, one book fills half the screen

Untidy · Medium work · **Waiting for the user** · `lib-find-11-now` `lib-find-11-better` `ar-lib-find-11-now` `ar-lib-find-11-better`

- Now: Each author gets a full row. Most authors have one book, so the screen is nearly empty and you scroll through 19 rows.
- Change: Small groups stand side by side, with smaller covers.
- Gain: All authors on two screens instead of nineteen rows.

### LIB-14 · The list has a wide gap in the middle and an empty column

Untidy · Medium work · **Waiting for the user** · `lib-find-09-was` `lib-find-09-now` `lib-find-09-better` `ar-lib-find-09-was` `ar-lib-find-09-now` `ar-lib-find-09-better`

- Now: A wide gap lies between the titles and everything else. The column “Category” is empty although most books have a subject, and “Digital” stands on nearly every row.
- Change: Title and author stand together, then subject, progress, kind and date. Rows are lower: 13 books instead of 8.
- Gain: You can run down the list with your eyes and compare.

### LIB-15 · A search writes your word three times and does not look inside books

Untidy · Small work · **Waiting for the user** · `lib-find-03-now` `lib-find-03-better` `ar-lib-find-03-now` `ar-lib-find-03-better`

- Now: Your word stands three times: as the title, in the field and on a chip. A full row for turning pages stays under one single book.
- Change: The field keeps the word, the number says “1 of 27”. Under the result one line offers to look inside books and notes.
- Gain: A quiet screen, and the way to the large search when the title was not enough.

### LIB-16 · Nine controls for turning pages under the books

Untidy · Medium work · **Waiting for the user** · `lib-find-12-now` `lib-find-12-better` `ar-lib-find-12-now` `ar-lib-find-12-better`

- Now: Under the books stand nine controls: first, previous, numbers, next, last, how many, jump and Go. The number is sky blue, a colour BagLib does not use elsewhere.
- Change: The list simply goes on as you scroll. A line at the end says that this was all.
- Gain: You keep scrolling and never have to turn a page.

### LIB-17 · “New” cannot be read on dark covers, and “Digital” fills in for a missing subject

Untidy · Small work · **Built on 29 December 2026 (KEY-953)** · `lib-find-01-was` `lib-find-01-now` `lib-find-01-better` `ar-lib-find-01-was` `ar-lib-find-01-now` `ar-lib-find-01-better`

- How it was: “New” is written in tiny brown letters on the cover and cannot be read on dark ones. Books without a subject say “Digital”, which nearly all books are.
- Now: The cover stays clean. The line under the title says the one useful thing: how far you are, the parts, the subject, or who has the book.
- Gain: The covers look like covers, and the line under them tells you something.

### LIB-18 · Arabic titles under the covers are small, bold and tight

Untidy · Small work · **Built on 29 December 2026 (KEY-953)** · `lib-find-01-was` `lib-find-01-now` `lib-find-01-better` `ar-lib-find-01-was` `ar-lib-find-01-now` `ar-lib-find-01-better`

- How it was: Arabic titles under the covers are set small, bold and tight, in the letters meant for large headings.
- Now: The same calm letters as the rest of the screen.
- Gain: Arabic titles read as easily as English ones.

### LIB-20 · The list of shortcuts shows code names of keys

Untidy · Small work · **Built on 29 December 2026 (KEY-952)** · `lib-many-04-was` `lib-many-04-now` `ar-lib-many-04-was` `ar-lib-many-04-now`

- How it was: The list says ARROWUP and CONTEXTMENU and repeats the same sentence for each arrow key.
- Now: Keys look like keys, and what belongs together stands on one line.
- Gain: You learn a shortcut at a glance.

### LIB-21 · On a large screen the covers grow instead of more books fitting

Untidy · Small work · **Built on 29 December 2026 (KEY-953)** · `lib-state-01-was` `lib-state-01-now`

- How it was: A larger screen shows the same five books in a row, only larger.
- Now: Eight books in a row. The size can still be changed in the panel “Sort and filter”.
- Gain: A larger screen shows more of your library.

### LIB-24 · The assistant’s button lies on the last book

Untidy · Small work · **Built on 29 December 2026 (KEY-953)** · `lib-find-01-was` `lib-find-01-now` `lib-find-01-better` `ar-lib-find-01-was` `ar-lib-find-01-now` `ar-lib-find-01-better`

- How it was: The assistant’s round button lies on the last book and covers its “Add to list”.
- Now: The list ends higher, so the last row can always be scrolled free of it.
- Gain: Every book’s buttons can be pressed.

### LIB-22 · Books without a cover get a drawn one

Idea · Medium work · **Waiting for the user** · `lib-state-05-now` `lib-state-05-better` `ar-lib-state-05-now` `ar-lib-state-05-better`

- Now: Books without a cover are grey boxes that all look alike.
- Change: BagLib draws a simple cloth cover with the title and the author, in one of twelve quiet colours, always the same for the same book.
- Gain: You recognise a book by its colour and its title, as on a real shelf.

### LIB-26 · When nothing is found, offer the search inside books and notes

Idea · Small work · **Built on 29 December 2026 (KEY-953)** · `lib-find-04-was` `lib-find-04-now` `ar-lib-find-04-was` `ar-lib-find-04-now`

- How it was: The message is clear and offers a way back. It could also lead on.
- Now: “Search everything” with the same word already filled in.
- Gain: The word may be inside a book even when no title has it.

## Scenarios

### Find a book

- **Open the Library** · `lib-find-01-was` `lib-find-01-now` `lib-find-01-better` `ar-lib-find-01-was` `ar-lib-find-01-now` `ar-lib-find-01-better` · LIB-05, LIB-17, LIB-18, LIB-24
- **Star the first book** · `lib-find-02-was` `lib-find-02-now` `ar-lib-find-02-was` `ar-lib-find-02-now` · LIB-06
- **Search and find one book** · `lib-find-03-now` `lib-find-03-better` `ar-lib-find-03-now` `ar-lib-find-03-better` · LIB-15
- **Search and find nothing** · `lib-find-04-was` `lib-find-04-now` `ar-lib-find-04-was` `ar-lib-find-04-now` · LIB-26
- **Sort, and change the view** · `lib-find-07-now` `lib-find-07-better` `ar-lib-find-07-now` `ar-lib-find-07-better` · LIB-07
- **Open the filters** · `lib-find-08-now` `ar-lib-find-08-now` · LIB-07
  - LIB-07 here: The rail is named “Topics”, though authors, status and kind are in it too. “More filters” opens a third step inside it.
  - The numbers behind each subject and author are right, and one press filters at once.
- **One subject chosen** · `lib-find-10-now` `ar-lib-find-10-now` · LIB-07
  - LIB-07 here: The chosen subject shows three times. The drawing for “Open the filters” shows it once.
  - Five of 27 books, the chosen subject on a chip, and “Save as a shelf” right beside it.
- **See the books as a list** · `lib-find-09-was` `lib-find-09-now` `lib-find-09-better` `ar-lib-find-09-was` `ar-lib-find-09-now` `ar-lib-find-09-better` · LIB-14, LIB-08
  - LIB-08 here: The line shows the status of today and opens the three choices. Gain: You see where the book stands and choose what you mean. How it was: The status is a field here that can change by accident. In the drawing it is read, and changed with right-click.
- **Sort by author** · `lib-find-11-now` `lib-find-11-better` `ar-lib-find-11-now` `ar-lib-find-11-better` · LIB-13
- **Reach the end of the list** · `lib-find-12-now` `lib-find-12-better` `ar-lib-find-12-now` `ar-lib-find-12-better` · LIB-16

### One book

- **Point at a book and press it** · `lib-book-01-was` `lib-book-01-now` `ar-lib-book-01-was` `ar-lib-book-01-now` · LIB-03
- **Right-click a book** · `lib-book-02-was` `lib-book-02-now` `lib-book-02-better` `ar-lib-book-02-was` `ar-lib-book-02-now` `ar-lib-book-02-better` · LIB-08, LIB-04
- **Look at the details** · `lib-book-03-was` `lib-book-03-now` `ar-lib-book-03-was` `ar-lib-book-03-now` · LIB-09
- **A paper book you have lent** · `lib-book-04-was` `lib-book-04-now` `ar-lib-book-04-was` `ar-lib-book-04-now` · LIB-10
- **Edit the details** · `lib-book-05-now` `lib-book-05-better` `ar-lib-book-05-now` `ar-lib-book-05-better` · LIB-11
- **Tags and people** · `ar-lib-book-07-now` · LIB-11
  - LIB-11 here: Part of the same window: it becomes the tab “People and subjects”. Adding and removing tags worked.
- **Lend a book** · `lib-book-12-now` `ar-lib-book-12-now` · LIB-02, LIB-10
  - LIB-10 here: The panel says who has it and since when, with “It is back” beside it. The card says “With Khalid”. The large button offers what is possible: add its pages with the phone. Gain: You find out before you search your shelves. How it was: The form for a new loan stays open although the book is already away. In the drawing the present loan comes first.
- **Add to a series** · `lib-book-06-now`
  - Short and clear: choose a series, or make a new one from this book.
- **Mark a book as finished** · `lib-book-08-now` `ar-lib-book-08-now`
  - BagLib notices the finish and offers one useful next step, review cards, with an easy “Not now”.
- **Delete a book and take it back** · `lib-book-10-now` `ar-lib-book-10-now`
  - No question beforehand, but a clear “Undo” afterwards. The book goes to the trash and can also be restored from there.

### Series, lists and categories

- **Playlists and series on the shelves** · `lib-group-05-now` `ar-lib-group-05-now`
  - Changed on 28 December (KEY-927): a playlist is one card, “Playlist · 200 videos”. Books of one series stand together too, also without numbers of parts. A document, an article and a video say what they are.
- **The menu of a playlist** · `lib-group-06-now` `ar-lib-group-06-now`
  - Changed on 28 December (KEY-927): go on where you stopped, look for new videos, open it on YouTube, add parts. “Delete series” keeps the videos; “Delete with everything in it” asks first and puts them into the trash.
- **Inside a playlist, and the menu of one video** · `lib-group-10-now` `ar-lib-group-10-now`
  - Changed on 28 December (KEY-927): a long playlist can be searched, and the words of your search stay. The menu of a video says Play, Open on YouTube and Mark as finished, and nothing that belongs to books.
- **The menu of an article** · `lib-group-08-now` `ar-lib-group-08-now`
  - Changed on 28 December (KEY-927): Read, Open its web page, Mark as finished. Lending, scanning pages and “last page” are gone, because they belong to books.
- **The menu of a document** · `lib-group-07-now` `ar-lib-group-07-now`
  - Changed on 28 December (KEY-927): the same short menu, with “Open” first.
- **Show only series** · `lib-group-09-now` `ar-lib-group-09-now`
  - New on 28 December (KEY-927): one tick in the filter menu shows all your series and playlists.
- **Open a series of books** · `lib-group-02-now` `ar-lib-group-02-now`
  - Changed on 28 December (KEY-927): the parts in order, moved up and down, taken out, each with its own menu. BagLib counts the parts itself; the field “Number of parts” is gone.
- **The menu of a series of books** · `lib-group-01-now` `ar-lib-group-01-now`
  - Changed on 28 December (KEY-927): only what makes sense for a whole series.
- **Add a book to a list** · `lib-group-03-now`
  - Your lists with a tick each, and “New list…” at the end.
- **Make a new list** · `ar-lib-group-04-now` · FND-04
  - One field and two buttons.
  - FND-04 here: How it was: The main button is orange here. The Foundation makes all main buttons green.
- **The categories** · `lib-cat-01-now` `lib-cat-01-better` `ar-lib-cat-01-now` `ar-lib-cat-01-better` · LIB-19, FND-03
  - FND-03 here: This screen still has its own large blue heading. In the drawing it has the one bar of the other screens.
- **The tags** · `lib-cat-02-now` · FND-03
  - Rename, join and delete work, and each tag says how many books have it.
  - FND-03 here: The heading and the blue follow the same change as the categories.
- **Add a category** · `lib-cat-03-was` `lib-cat-03-now` `ar-lib-cat-03-was` `ar-lib-cat-03-now` · LIB-25

### Many books at once

- **Choose several books** · `lib-many-02-was` `lib-many-02-now` `ar-lib-many-02-was` `ar-lib-many-02-now` · LIB-01, LIB-12
- **Right-click the selection** · `lib-many-03-now`
  - The menu acts on all chosen books and leaves out what makes no sense for several.
- **Work with the keyboard** · `lib-many-04-was` `lib-many-04-now` `ar-lib-many-04-was` `ar-lib-many-04-now` · LIB-20
  - The shortcuts themselves all worked, also turned around in Arabic.

### Care of the library

- **The menu ⋯** · `lib-care-01-now` `ar-lib-care-01-now`
  - Everything rare in one short menu, in groups.
- **The menu “Care of the library”** · `ar-lib-care-02-now`
  - Opens on the correct side in Arabic too.
- **Storage and the health of the files** · `lib-care-03-now` `ar-lib-care-03-now` · FND-01
  - The numbers are right, and files that were moved can be found again.
  - FND-01 here: How it was: In the light theme the main button and the chosen tab cannot be seen: white on white. The drawing is in the Foundation.
- **Fill in missing details** · `lib-care-04-now` `lib-care-04-better` `ar-lib-care-04-now` `ar-lib-care-04-better` · LIB-23
- **Lock the library** · `lib-care-05-now` · FND-04
  - Says honestly that the lock does not encrypt the files.
  - FND-04 here: How it was: Purple button and icons: the only purple window in the Library.
- **Reading statistics** · `ar-lib-care-06-now` · LIB-27
- **Copies in the cloud** · `lib-care-07-now` · FND-04
  - The fields change with the kind of server. Nothing was sent: the test copy has no internet, so a real copy was not made.
  - FND-04 here: How it was: Three button colours in one row: orange, grey and green. One main button is enough.
- **Free books and your network** · `lib-care-08-now` `ar-lib-care-08-now` · FND-09
  - FND-09 here: Without internet the window says “Error invoking remote method opds:browse-catalog: TypeError: fetch failed”. Change: A plain sentence, and “Try again”. The window’s name says what it is for, not “OPDS”. Gain: You know what is wrong and what to do.
- **The trash** · `lib-care-09-now` `ar-lib-care-09-now`
  - Restore one or several books. Deleting for ever asks first.

### Sizes, themes and amounts

- **On a full HD screen** · `lib-state-01-was` `lib-state-01-now` · LIB-21
- **In a small window** · `ar-lib-state-02-now`
  - Three books in a row, nothing cut off.
- **In the smallest window** · `lib-state-03-now` `ar-lib-state-03-now`
  - Two books in a row. The bar keeps search, filter and Add books.
- **The other theme** · `lib-state-04-now` `ar-lib-state-04-now`
  - English in the dark theme: all texts can be read.
- **With 626 books** · `lib-state-05-now` `lib-state-05-better` `ar-lib-state-05-now` `ar-lib-state-05-better` · LIB-22
  - Opens in 1.7 seconds, and a search answers in 0.4 seconds.
- **With 626 books, sorted by author** · `lib-state-06-now` · LIB-13
  - LIB-13 here: The empty space of “Sort by author” weighs more here: over forty screens of scrolling.
- **An empty library** · `lib-state-07-now` `ar-lib-state-07-now`
  - One sentence, one main button, and a first book to try at once.
- **An empty library, filter open** · `lib-state-09-now`
  - Harmless: the panel opens and there is nothing to sort.

## Other pages

### Overview

- Overview · `Main`
