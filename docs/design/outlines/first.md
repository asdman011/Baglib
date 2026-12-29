# 21 · First start and tours

<!-- Written by docs/design/tools/design.mjs. Do not edit by hand: answers go into designs.json, words into the design itself. -->

What someone new sees: the welcome, the first book, the first steps on Home, and the guides of the places.

- **State:** drawn; suggestions wait · Jira KEY-940
- **Design:** https://claude.ai/artifact/LPnXH3YsSHDQWiQyNAvAfk (private to the user) · saved 2026-12-29, version 1798513555-cb07
- **The app has changed since; not shown here yet:** KEY-956: first book says close, not post; empty library offers to add a book; list of guides in Support
- **Pictures:** 189. A name in `this form` is a picture: `docs/design/previews/first/<name>.webp`. Its page is `docs/design/canvases/first/<name>.dc.html`, and online it is `<design>#artboard-<name>`.
- **Names:** `…-now` is the app as it is, `…-was` how it looked before a suggestion was built, `…-better` the drawn suggestion that is still open, `ar-…` the Arabic interface.
- **Not tried:** The installation itself, a person who has never seen BagLib, a touch screen, everything with the keyboard alone

## Suggestions

### FST-01 · The guide of Pathways cannot go on

Broken · Small work · **Repaired on 28 December 2026** · `fst-w-stop-now` `ar-fst-w-stop-now`

- How it was: It waits for the first step of the new pathway, but a new pathway has none since yesterday. “Take me back” finds nothing either.
- Now: The guide shows “Add step”, lets you write the first one, and then goes on.
- Gain: You come to the end.

### FST-02 · Without the PDF tools a message covers “Show answer”

Broken · Small work · **Repaired on 28 December 2026** · `fst-recall-now` `ar-fst-recall-now`

- How it was: Who leaves the PDF tools out while installing sees “PDF engine unavailable” at the bottom of every page, for good. Here it lies on the button that is needed next.
- Now: What was left out on purpose is not reported. A real fault stands in the corner and can be closed.
- Gain: The button can be pressed.

### FST-03 · The page says “post it”, but nothing can be posted

Confusing · Small work · **Built on 29 December 2026 (KEY-956)** · `fst-post-was` `fst-post-now` `ar-fst-post-was` `ar-fst-post-now`

- How it was: The third line of the page tells you to post your answer. That button is gone since the new note box: everything is kept by itself. The guide says “Close it” at the same time.
- Now: The page says: “Write your answer, and close it. It is kept.”
- Gain: Page and guide say the same.

### FST-05 · The guide explains books that are not there yet

Confusing · Small work · **Built on 29 December 2026 (KEY-956)** · `fst-l-offer-was` `fst-l-offer-now` `ar-fst-l-offer-was` `ar-fst-l-offer-now`

- How it was: It comes in the empty library. It shows how to search among no books, and says “Press Read to open one. Its three dots have everything else”, where there are none.
- Now: In the empty library it only shows how to add books. The rest comes when the first book is there.
- Gain: You try each thing when you have it.

### FST-06 · “No thanks” cannot be taken back

Confusing · Small work · **Built on 29 December 2026 (KEY-956)** · `fst-n-offer-was` `fst-n-offer-now` `ar-fst-n-offer-was` `ar-fst-n-offer-now`

- How it was: Each of the nine small guides is offered once. After that it can be found nowhere again. Only the first book can be opened again, from the settings and from “Support”.
- Now: A list of the guides on the page “Support”, with what you have done.
- Gain: You learn a place when you need it.

### FST-04 · The guide begins behind an open window

Untidy · Small work · **Waiting for the user** · `fst-over-now` `ar-fst-over-now`

- Now: If the details of a book are open when you start the guide, they stay on top and cover half of the first page.
- Change: Whatever lies over the page closes when a guide begins.
- Gain: You see what the guide talks about.

## Scenarios

### The first start

- **The welcome** · `fst-wel-now` `ar-fst-wel-now` · FND-10
  - FND-10 here: “Baglib” or “BagLib”: one spelling is still to be chosen.
  - One question only: read the first book, or go straight in. Language and light or dark can be chosen at once. It says how long it takes and that nothing leaves the computer.
- **Home after “Skip it”** · `fst-home-now` `ar-fst-home-now` · HOM-04
  - The first steps wait here, with the book beside them. The cross takes them away.
  - HOM-04 here: How it was: The prayer times are those of Makkah, and nobody asked where you live.
- **The empty library** · `fst-lib-now` `ar-fst-lib-now`
  - Two clear ways: add books, or read the first book.
- **Home after the book** · `fst-steps-now` `ar-fst-steps-now`
  - Four parts are ticked. Only your own books are left.

### Your first book

- **Turn the page** · `fst-turn-now` `ar-fst-turn-now`
  - The rest of the window is darker, so that the arrow is easy to find.
- **Mark this line** · `fst-mark-now` `ar-fst-mark-now`
  - You do it yourself. The card stands beside the page and covers nothing.
- **Choose a colour** · `fst-colour-now` `ar-fst-colour-now`
  - The whole line is taken, also when you stop a letter too early.
- **It is marked** · `fst-marked-now` `ar-fst-marked-now`
  - It says what a mark can do.
- **Mark the answer** · `fst-card-now` `ar-fst-card-now`
  - The second part: a line you want to remember.
- **Make a card** · `fst-cardButton-now` `ar-fst-cardButton-now`
  - It points at the right button among many.
- **Write a question** · `fst-question-now` `ar-fst-question-now`
  - Who has no idea lets the guide write one.
- **Save it** · `fst-cardSave-now` `ar-fst-cardSave-now`
  - It says when BagLib will ask.
- **Every place opens from here** · `fst-places-now` `ar-fst-places-now`
  - The most important button of BagLib, explained in one line.
- **Open Review** · `fst-review-now` `ar-fst-review-now`
  - All places are seen once.
- **Your cards are here** · `fst-decks-now` `ar-fst-decks-now`
  - Your own card is already there.
- **Try to remember** · `fst-recall-now` `ar-fst-recall-now` · FST-02
  - First think, then look.
- **How was it?** · `fst-rate-now` `ar-fst-rate-now`
  - Four answers, and what they do.
- **That is all there is to it** · `fst-reviewed-now` `ar-fst-reviewed-now`
  - The way back to the book is one press.
- **Mark the question** · `fst-write-now` `ar-fst-write-now`
  - The third part.
- **Write a comment** · `fst-comment-now` `ar-fst-comment-now`
  - It names the picture on the button.
- **Write your answer** · `fst-answer-now` `ar-fst-answer-now`
  - A few words, or an example.
- **Close it** · `fst-post-was` `fst-post-now` `ar-fst-post-was` `ar-fst-post-now` · FST-03
  - It says that your words are already kept.
- **The tools of the reader** · `fst-tools-now` `ar-fst-tools-now`
  - Three buttons for later, without a lesson about each.
- **Search everything** · `fst-find-now` `ar-fst-find-now`
  - The key and the field.
- **Type a word** · `fst-type-now` `ar-fst-type-now`
  - The card stands beside the search window.
- **Press this result** · `fst-choose-now` `ar-fst-choose-now`
  - It chooses the place you marked at the beginning.
- **There it is** · `fst-found-now` `ar-fst-found-now`
  - You are back at the first line.
- **Now your own books** · `fst-own-now` `ar-fst-own-now`
  - The last page shows the places and opens “Add books”.

### Leaving and coming back

- **You went another way** · `fst-lost-now` `ar-fst-lost-now`
  - The guide notices it, waits, and offers to take you back.
- **The welcome again** · `fst-again-now` `ar-fst-again-now`
  - It can be opened again from the settings.
- **Started from another window** · `fst-over-now` `ar-fst-over-now` · FST-04

### Library, Notes, Quran

- **Library: the offer** · `fst-l-offer-was` `fst-l-offer-now` `ar-fst-l-offer-was` `ar-fst-l-offer-now` · FST-05, FST-06
  - A small card in the corner, once. It covers nothing and takes nothing from your typing.
  - FST-06 here: A list of the guides on the page “Support”, with what you have done. Gain: You learn a place when you need it. How it was: Who says no does not find the guide again.
- **Add your books** · `fst-l-add-now` `ar-fst-l-add-now`
  - The first step fits.
- **Find a book** · `fst-l-search-now` `ar-fst-l-search-now` · FST-05
  - FST-05 here: In the empty library it only shows how to add books. The rest comes when the first book is there. Gain: You try each thing when you have it. How it was: There is nothing to find yet.
- **Your books are here** · `fst-l-book-now` `ar-fst-l-book-now` · FST-05
  - FST-05 here: In the empty library it only shows how to add books. The rest comes when the first book is there. Gain: You try each thing when you have it. How it was: It speaks about “Read” and three dots, which are not there yet.
- **Notes: the offer** · `fst-n-offer-was` `fst-n-offer-now` `ar-fst-n-offer-was` `ar-fst-n-offer-now` · FST-06
  - The same small card.
- **A new note** · `fst-n-new-now` `ar-fst-n-new-now`
  - It points at the button.
- **Find a note** · `fst-n-find-now` `ar-fst-n-find-now`
  - Short and right.
- **What you marked is here too** · `fst-n-marks-now` `ar-fst-n-marks-now`
  - It explains the connection with the books.
- **Quran: the offer** · `fst-q-offer-now` `ar-fst-q-offer-now`
  - The same small card.
- **Go to any surah** · `fst-q-where-now` `ar-fst-q-where-now`
  - It says that your place is kept.
- **Choose how to read** · `fst-q-modes-now` `ar-fst-q-modes-now`
  - Mushaf or verse by verse.
- **Press a verse** · `fst-q-verse-now` `ar-fst-q-verse-now`
  - The words of the Quran stay uncovered.

### Planner, Review, Pathways

- **Planner: the offer** · `fst-p-offer-now` `ar-fst-p-offer-now`
  - The same small card.
- **Write a task** · `fst-p-write-now` `ar-fst-p-write-now`
  - An example is one press away.
- **Keep it** · `fst-p-add-now` `ar-fst-p-add-now`
  - It understands “tomorrow” by itself.
- **Open the task** · `fst-p-open-now` `ar-fst-p-open-now`
  - You press its name yourself.
- **Put it in My Day** · `fst-p-day-now` `ar-fst-p-day-now`
  - My Day is explained in one line.
- **Done? Tick it** · `fst-p-done-now` `ar-fst-p-done-now`
  - You see where finished tasks go.
- **Your weeks** · `fst-p-cal-now` `ar-fst-p-cal-now`
  - Hijri and Gregorian days.
- **Review: the offer** · `fst-c-offer-now` `ar-fst-c-offer-now`
  - The same small card.
- **A deck to practise on** · `fst-c-deck-now` `ar-fst-c-deck-now`
  - Four example cards, so that nothing of yours is needed.
- **Start** · `fst-c-study-now` `ar-fst-c-study-now`
  - It says which cards come.
- **Make a card of your own** · `fst-c-add-now` `ar-fst-c-add-now`
  - It goes on when you wish.
- **A question and its answer** · `fst-c-write-now` `ar-fst-c-write-now`
  - You may also close the window.
- **Find any card** · `fst-c-browse-now` `ar-fst-c-browse-now`
  - Short.
- **Keep the example or not** · `fst-c-end-now` `ar-fst-c-end-now`
  - You are asked. Nothing is left behind without your wish.
- **Pathways: the offer** · `fst-w-offer-now` `ar-fst-w-offer-now`
  - The same small card.
- **A new pathway** · `fst-w-new-now` `ar-fst-w-new-now`
  - It points at the button.
- **Give it a name** · `fst-w-name-now` `ar-fst-w-name-now` · FST-01
  - FST-01 here: The guide shows “Add step”, lets you write the first one, and then goes on. Gain: You come to the end. How it was: “A ready plan is chosen for you above.” The plan stands below, and “Later” is chosen. Picture: It already shows the repaired screen. The one from before was not kept.
- **Create it** · `fst-w-create-now` `ar-fst-w-create-now`
  - The card stands beside the window.
- **Add the first step** · `fst-w-stop-now` `ar-fst-w-stop-now` · FST-01
- **Write the step** · `fst-w-write-now` `ar-fst-w-write-now`
  - The card stands under the field. “Write one for me” fills it in.
- **Finish a step** · `fst-w-step-now` `ar-fst-w-step-now`
  - The next step stands large at the top; its button is the one shown.
- **Back to all pathways** · `fst-w-back-now` `ar-fst-w-back-now`
  - It shows the way back, not only the way in.
- **Courses are here too** · `fst-w-courses-now` `ar-fst-w-courses-now`
  - The end: where online courses live. “Done” closes the guide.

### Sunnah, Poetry, Feed

- **Sunnah: the offer** · `fst-s-offer-now` `ar-fst-s-offer-now`
  - The same small card.
- **Go to any book** · `fst-s-where-now` `ar-fst-s-where-now`
  - Book and chapter in one place.
- **Where to search** · `fst-s-scope-now` `ar-fst-s-scope-now`
  - You choose it yourself.
- **Type a word** · `fst-s-word-now` `ar-fst-s-word-now`
  - An example is one press away.
- **Open a hadith** · `fst-s-open-now` `ar-fst-s-open-now`
  - It waits until you press one.
- **Study it** · `fst-s-study-now` `ar-fst-s-study-now`
  - The panel opens beside the text.
- **Keep it** · `fst-s-keep-now` `ar-fst-s-keep-now`
  - The star.
- **There is more** · `fst-s-more-now` `ar-fst-s-more-now`
  - It ends without a long lesson.
- **Poetry: the offer** · `fst-b-offer-now` `ar-fst-b-offer-now`
  - The same small card.
- **Bring the poems** · `fst-b-setup-now` `ar-fst-b-setup-now`
  - It says that this happens once.
- **While they are unpacked** · `fst-b-wait-now` `ar-fst-b-wait-now`
  - It says what it is waiting for.
- **Type a word** · `fst-b-word-now` `ar-fst-b-word-now`
  - An example is one press away.
- **Open a poem** · `fst-b-poem-now` `ar-fst-b-poem-now`
  - It waits for you.
- **Mark a verse** · `fst-b-verse-now` `ar-fst-b-verse-now`
  - A mark, as in a book.
- **The panel** · `fst-b-panel-now` `ar-fst-b-panel-now`
  - The end.
- **Feed: the offer** · `fst-f-offer-now` `ar-fst-f-offer-now`
  - The same small card.
- **Start** · `fst-f-start-now` `ar-fst-f-start-now`
  - Sources are already chosen.
- **Press an article** · `fst-f-article-now` `ar-fst-f-article-now`
  - It waits until articles are there.
- **Read** · `fst-f-read-now` `ar-fst-f-read-now`
  - The article stays free.
- **Keep it for later** · `fst-f-later-now` `ar-fst-f-later-now`
  - You press it yourself.
- **Add a source** · `fst-f-source-now` `ar-fst-f-source-now`
  - The end.

### A small window

- **The welcome** · `fst-z-wel-now` `ar-fst-z-wel-now`
  - Everything fits.
- **Choose a colour** · `fst-z-col-now` `ar-fst-z-col-now`
  - The card finds a free place.
- **Write a question** · `fst-z-q-now` `ar-fst-z-q-now`
  - Card and window stand side by side.
- **Press this result** · `fst-z-ch-now` `ar-fst-z-ch-now`
  - The card stands under what it points at.

## Other pages

### Overview

- Overview · `Main`
