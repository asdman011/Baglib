# 12 · Review

<!-- Written by docs/design/tools/design.mjs. Do not edit by hand: answers go into designs.json, words into the design itself. -->

Cards and decks: today's cards, making cards, the list of cards, options, numbers, other ways to practise.

- **State:** drawn; suggestions wait · Jira KEY-916
- **Design:** https://claude.ai/artifact/4WoXPWwa1K7dcXtukEtC8j (private to the user) · saved 2026-12-29, version 1798513390-2393
- **Pictures:** 244. A name in `this form` is a picture: `docs/design/previews/review/<name>.webp`. Its page is `docs/design/canvases/review/<name>.dc.html`, and online it is `<design>#artboard-<name>`.
- **Names:** `…-now` is the app as it is, `…-was` how it looked before a suggestion was built, `…-better` the drawn suggestion that is still open, `ar-…` the Arabic interface.
- **Not tried:** Choosing files in the windows of Windows (bringing in from Anki, pictures), cards with sound, decks made from a dictionary, a touch screen.

## Suggestions

### REV-01 · What you typed is never compared

Broken · Small work · **Repaired on 28 December 2026 (KEY-918)** · `rev-kind-04-now` `ar-rev-kind-04-now`

- How it was: You type an answer, press “Show Answer”, and your words have vanished. Only the right answer stands there. That is the whole purpose of this kind of card.
- Now: Your words stay, with right and wrong letters in two colours, above the answer.
- Gain: You see your mistake.

### REV-02 · The list shows code in place of the text

Broken · Small work · **Repaired on 28 December 2026 (KEY-919)** · `rev-list-02-now` `ar-rev-list-02-now`

- How it was: “<div class="surah">al-Fatiha 5</div>…” stands where the ayah should be. The same for hadiths, verses, and cards with a hidden or typed word.
- Now: The plain words of the card, Arabic in Amiri.
- Gain: You recognise your cards.

### REV-03 · A card in the list cannot be opened

Confusing · Medium work · **Built on 29 December 2026 (KEY-955)** · `rev-list-01-was` `rev-list-01-now` `ar-rev-list-01-was` `ar-rev-list-01-now`

- How it was: You find a card with a mistake, press it, and nothing happens. A card can only be corrected in the moment when it comes up in a review. The boxes above take a third of the page.
- Now: Press a card and it stands beside the list: read it, correct it, open its source.
- Gain: You can put your cards in order.

### REV-04 · Nobody can know what happens to the cards

Confusing · Medium work · **Built on 29 December 2026 (KEY-955)** · `rev-decks-08-was` `rev-decks-08-now` `ar-rev-decks-08-was` `ar-rev-decks-08-now`

- How it was: “Delete the deck and unlink its cards?” In truth the cards stay, without a deck, and are never shown again. There is no way back.
- Now: Two clear choices: keep the cards in another deck, or delete them too. Deleted cards stay in the bin for 30 days.
- Gain: You do not lose cards by mistake.

### REV-05 · About 60 options, and most need an expert

Confusing · Medium work · **Built on 29 December 2026 (KEY-955)** · `rev-opt-01-was` `rev-opt-01-now` `ar-rev-opt-01-was` `ar-rev-opt-01-now`

- How it was: “Leech threshold”, “New card gather order”, “FSRS parameters: 0.212, 1.2931, …”. What nearly everybody wants, how many cards a day, stands first but has three extra buttons each. If you close the window, your changes are gone without a question.
- Now: Four options in plain words. All others behind “All options”. It says which decks change with this one, and that something is not saved yet.
- Gain: You set it up in a minute.

### REV-06 · Wrong and frightening messages

Confusing · Small work · **Built on 29 December 2026 (KEY-955)** · `rev-state-01-was` `rev-state-01-now` `ar-rev-state-01-was` `ar-rev-state-01-now`

- How it was: When cards or decks cannot be read, BagLib says “The review could not be saved”. That is not true: nothing was being saved. Here it even shows a line of code, and below it “Cards: 0, no cards match”.
- Now: One true sentence: they are still on your computer. And “Try again”.
- Gain: You do not fear for your cards.

### REV-07 · Making a card needs knowledge you cannot have

Confusing · Large work · **Waiting for the user** · `rev-add-01-now` `rev-add-01-better` `ar-rev-add-01-now` `ar-rev-add-01-better`

- Now: The window is called “New Note”. The kinds are English names in a list of twelve or more. To hide a word you must type “{{c1::word}}”. “Multiple choice” has no place for choices. For an ayah you type the ayah yourself. The deck is always the first of the alphabet, not the one you used last.
- Change: The kinds as words you know. Hide words by choosing them. Real choices. The ayah and the hadith are looked up. Your last deck. And “Save, next card”.
- Gain: A card takes ten seconds.

### REV-08 · It opens with a line of code

Confusing · Medium work · **Built on 29 December 2026 (KEY-955)** · `rev-own-01-was` `rev-own-01-now` `ar-rev-own-01-was` `ar-rev-own-01-now`

- How it was: “prop:r<0.85” is in the field, and “retrievability under 85%” above it. Nothing says how many cards you will get. “Create” is grey and does not say that a name is missing.
- Now: Four choices in words, each with its number of cards, and Start. Writing a search yourself stays possible.
- Gain: Practice for everybody.

### REV-10 · A field with “0” and nothing else

Confusing · Small work · **Built on 29 December 2026 (KEY-955)** · `rev-rev-05-was` `rev-rev-05-now` `ar-rev-rev-05-was` `ar-rev-rev-05-now`

- How it was: The window is called “Set Due Date” and shows “0”. It means days from today, but it does not say so.
- Now: Today, tomorrow, in a week, or a day from the calendar.
- Gain: You choose a day.

### REV-11 · A wrong press cannot be taken back

Confusing · Medium work · **Built on 29 December 2026 (KEY-955)** · `rev-rev-02-was` `rev-rev-02-now` `ar-rev-rev-02-was` `ar-rev-rev-02-now`

- How it was: One wrong button and the card may be gone for weeks. There is no “Undo”, and the next card is already there.
- Now: An “Undo” in the bar, and a small message after each answer.
- Gain: You answer quickly and without fear.

### REV-14 · New cards are made in seven places

Confusing · Medium work · **Built on 29 December 2026 (KEY-955)** · `rev-tools-01-was` `rev-tools-01-now` `ar-rev-tools-01-was` `ar-rev-tools-01-now`

- How it was: “Add”, “Create Deck”, “Import File”, “Filtered Deck”, and in this menu “Generate from Source”, “Biography deck” and “Vocabulary, roots & tafsir”. Beside them “Note Types” and “Source Sync”, which almost nobody needs. During a review the menu is missing.
- Now: One button “New” with everything that makes cards or decks. The rest behind the three dots.
- Gain: You find what BagLib can do for you.

### REV-12 · The small windows speak like a program

Untidy · Small work · **Built on 29 December 2026 (KEY-955)** · `rev-decks-04-was` `rev-decks-04-now` `ar-rev-decks-04-was` `ar-rev-decks-04-now`

- How it was: The field for the name is called “Deck”. The second one says “Top level (no parent)”. “Move”, “Rename” and “Delete” do not say which deck they are about.
- Now: “Name” and “Inside”. The title of each window has the name of the deck.
- Gain: You know what you are changing.

### REV-13 · A whole screen squeezed into a window

Untidy · Small work · **Waiting for the user** · `rev-num-01-now` `rev-num-01-better` `ar-rev-num-01-now` `ar-rev-num-01-better`

- Now: Two titles, “Stats” and “Statistics”, two bars to scroll inside each other, and columns with one word in a line. Most of it is about reading, not about your cards.
- Change: Only what belongs to cards: today, how much you knew, and what comes in the next days. The rest is one press away in Statistics.
- Gain: An answer at one look.

### REV-15 · English words in the Arabic app

Untidy · Small work · **Built on 29 December 2026 (KEY-955)** · `rev-list-01-was` `rev-list-01-now` `ar-rev-list-01-was` `ar-rev-list-01-now`

- How it was: “note”, “new”, “review”, “Starred”, and dates like 2026-12-28. The lists above them, to choose from, have the same words in Arabic. A deck is called رزمة on one screen and مجموعة on the next.
- Now: One word for a deck, and Arabic words and dates everywhere.
- Gain: One language.

### REV-16 · Numbers without meaning

Untidy · Small work · **Built on 29 December 2026 (KEY-955)** · `rev-rev-04-was` `rev-rev-04-now` `ar-rev-rev-04-was` `ar-rev-rev-04-now`

- How it was: “Interval 0d”, “Stability 0.00”, “Difficulty / Ease 0.00”. What you did with this card is not there.
- Now: Two sentences and your last answers: seen 3 times, forgotten once, comes back on Wednesday.
- Gain: You see what a card needs.

### REV-17 · Seven words without a question

Untidy · Small work · **Built on 29 December 2026 (KEY-955)** · `rev-rev-08-was` `rev-rev-08-now` `ar-rev-rev-08-was` `ar-rev-rev-08-now`

- How it was: “Definition, Assumption, Calculation, Recall, Reading, Method, Other” in tiny letters under the answer. Nothing says that they ask why you were wrong. They stand there before you have said whether you were right.
- Now: One question, four plain answers, and only after a mistake.
- Gain: You notice what you mix up.

### REV-19 · Ayahs are small, and texts lean to the wrong side

Untidy · Small work · **Built on 29 December 2026 (KEY-955)** · `rev-kind-05-was` `rev-kind-05-now` `ar-rev-kind-05-was` `ar-rev-kind-05-now`

- How it was: The ayah is smaller than its translation. In the Arabic app the English sentence begins with its full stop, and in the English app the Arabic hadith stands on the left.
- Now: Ayah and hadith large in Amiri, and each text in its own direction.
- Gain: You read the ayah first.

### REV-21 · The list is cut off in a small window

Untidy · Medium work · **Built on 29 December 2026 (KEY-955)** · `rev-size-03-was` `rev-size-03-now` `ar-rev-size-03-was` `ar-rev-size-03-now`

- How it was: Eight columns do not fit. The last ones are cut off, and “Words of the Quran” takes three lines. The boxes above fill half of the window.
- Now: Two lines for each card, as in the drawing of REV-03. Then nothing has to be cut.
- Gain: It works beside another window too.

### REV-09 · The screen does not say what to do today

Idea · Medium work · **Built on 29 December 2026 (KEY-955)** · `rev-decks-01-was` `rev-decks-01-now` `ar-rev-decks-01-was` `ar-rev-decks-01-now`

- How it was: You choose a deck, then press “Study Now”, then start again with the next one. No place says how much is waiting today. The numbers stand far from the names, and everything is small in the middle of an empty page.
- Now: One line at the top: 16 cards for today, about 4 minutes, Start. It takes all decks in turn. A single deck still opens as now.
- Gain: You open Review and begin.

### REV-18 · The end does not say how it went

Idea · Small work · **Built on 29 December 2026 (KEY-955)** · `rev-rev-10-was` `rev-rev-10-now` `ar-rev-rev-10-was` `ar-rev-rev-10-now`

- How it was: “Next review: 12/29/2026, 5:42:36 PM.” Not how many cards, not how many you knew, and not that another deck is waiting.
- Now: How many answers, how many known at once, what comes tomorrow, and the next deck.
- Gain: A good moment to go on or to stop.

### REV-20 · The exercises are hidden

Idea · Small work · **Built on 29 December 2026 (KEY-955)** · `rev-rev-10-was` `rev-rev-10-now` `ar-rev-rev-10-was` `ar-rev-rev-10-now`

- How it was: Matching, choosing, true or false: well made, but only in the menu behind the small wheel of a deck.
- Now: Offered here, right after new cards, and on the page of a deck.
- Gain: New words stay longer.

## Scenarios

### The decks

- **Your decks** · `rev-decks-01-was` `rev-decks-01-now` `ar-rev-decks-01-was` `ar-rev-decks-01-now` · REV-09, FND-03
  - FND-03 here: Its own buttons in the middle, not the bar that Library, Notes and Quran have since 25 December.
  - Every deck says how many cards are new, being learnt and due.
- **No decks yet** · `rev-decks-02-now` `ar-rev-decks-02-now`
  - Says how a card is made, and has the button for it.
- **While the decks are read** · `rev-decks-03-now` `ar-rev-decks-03-now`
  - Two grey lines, for a moment.
- **Many decks and a very long name** · `rev-decks-03b-now` `ar-rev-decks-03b-now`
  - In the order of the alphabet. The long name is cut off here and whole on its own page.
- **A new deck** · `rev-decks-04-was` `rev-decks-04-now` `ar-rev-decks-04-was` `ar-rev-decks-04-now` · REV-12
- **The menu of a deck** · `rev-decks-05-was` `rev-decks-05-now` `ar-rev-decks-05-was` `ar-rev-decks-05-now` · REV-20
  - Everything about one deck in one place.
  - REV-20 here: Offered here, right after new cards, and on the page of a deck. Gain: New words stay longer. How it was: “Exercises & Practice” is one of the best things here, and stands in the sixth line of a menu behind a small wheel.
- **Another name** · `rev-decks-06-was` `rev-decks-06-now` `ar-rev-decks-06-was` `ar-rev-decks-06-now` · REV-12
  - REV-12 here: “Name” and “Inside”. The title of each window has the name of the deck. Gain: You know what you are changing. How it was: The window does not say which deck.
- **Into another deck** · `rev-decks-07-was` `rev-decks-07-now` `ar-rev-decks-07-was` `ar-rev-decks-07-now` · REV-12
  - REV-12 here: “Name” and “Inside”. The title of each window has the name of the deck. Gain: You know what you are changing. How it was: “Top level (no parent)”. The deck is not named.
- **Deleting a deck** · `rev-decks-08-was` `rev-decks-08-now` `ar-rev-decks-08-was` `ar-rev-decks-08-now` · REV-04
- **After deleting it** · `rev-decks-09-was` `rev-decks-09-now` `ar-rev-decks-09-was` `ar-rev-decks-09-now` · REV-04
  - REV-04 here: Two clear choices: keep the cards in another deck, or delete them too. Deleted cards stay in the bin for 30 days. Gain: You do not lose cards by mistake. How it was: “Arabic grammar” is gone at once, without a word and without “Undo”.
- **Where its cards are now** · `rev-decks-10-now` `ar-rev-decks-10-now` · REV-04
  - REV-04 here: Two clear choices: keep the cards in another deck, or delete them too. Deleted cards stay in the bin for 30 days. Gain: You do not lose cards by mistake. How it was: Both cards are still in the list: no deck, “suspended”.
- **After a review** · `rev-decks-11-now` `ar-rev-decks-11-now`
  - The numbers are right at once, and one line says what you did today.
- **More options** · `rev-decks-12-now` `ar-rev-decks-12-now`
  - Leads to the settings of Review.

### One deck

- **The page of a deck** · `rev-deck-01-now` `ar-rev-deck-01-now`
  - What waits, and one button to start.
- **Studying more than planned** · `rev-deck-02-now` `ar-rev-deck-02-now`
  - Six ways, each in one line.
- **With a state or a tag** · `rev-deck-03-now` `ar-rev-deck-03-now`
  - Shows only what belongs to the chosen way.
- **The deck it makes** · `ar-rev-deck-03b-was` `ar-rev-deck-03b-now` · REV-15
  - REV-15 here: One word for a deck, and Arabic words and dates everywhere. Gain: One language. How it was: The name of this deck is in English: “Custom Study Session”.
- **What a deck is about** · `rev-deck-04-now` `ar-rev-deck-04-now`
  - A few words of your own.
- **A deck you have finished** · `rev-deck-05-now` `ar-rev-deck-05-now`
  - Says so, and offers more.
- **An empty deck with a long name** · `rev-deck-06-now` `ar-rev-deck-06-now`
  - The whole name is there.

### Adding cards

- **A new card** · `rev-add-01-now` `rev-add-01-better` `ar-rev-add-01-now` `ar-rev-add-01-better` · REV-07
- **Front and back** · `rev-add-02-now` `ar-rev-add-02-now`
  - You see the card while you write.
- **Multiple choice** · `rev-add-03-now` `ar-rev-add-03-now` · REV-07
  - REV-07 here: Only a front and a back. It saves an ordinary card.
- **Hiding words** · `rev-add-04-now` `ar-rev-add-04-now` · REV-07
  - REV-07 here: Nothing says how a word is hidden.
- **If you know how** · `rev-add-05-now` `ar-rev-add-05-now` · REV-07
  - REV-07 here: You have to type “{{c1::631 AH}}”.
  - Then it works, and you see the gap at once.
- **Hiding parts of a picture** · `rev-add-06-now` `ar-rev-add-06-now`
  - Drop a picture, paste it or choose it.
- **An ayah** · `rev-add-07-now` `ar-rev-add-07-now` · REV-07
  - REV-07 here: You type or paste the ayah and the surah yourself, although BagLib has the whole Quran. “Source text is protected by app settings” explains nothing.
- **After saving** · `rev-add-08-now` `ar-rev-add-08-now` · REV-07
  - REV-07 here: The window closes without a word. For the next card you begin again.

### A review from start to end

- **The question** · `rev-rev-01-now` `ar-rev-rev-01-now`
  - Calm and large. Space or a press shows the answer.
- **The answer** · `rev-rev-02-was` `rev-rev-02-now` `ar-rev-rev-02-was` `ar-rev-rev-02-now` · REV-11
  - Each of the four buttons says when the card comes back.
- **More** · `rev-rev-03-now` `ar-rev-rev-03-now`
  - All with keys for those who like them.
- **About this card** · `rev-rev-04-was` `rev-rev-04-now` `ar-rev-rev-04-was` `ar-rev-rev-04-now` · REV-16
- **Another day for a card** · `rev-rev-05-was` `rev-rev-05-now` `ar-rev-rev-05-was` `ar-rev-rev-05-now` · REV-10
- **Correcting a card** · `rev-rev-06-now` `ar-rev-rev-06-now`
  - Without leaving the review.
- **How sure are you?** · `rev-rev-07-now` `ar-rev-rev-07-now`
  - An option: you say it before you see the answer. That helps you know yourself.
- **What went wrong?** · `rev-rev-08-was` `rev-rev-08-now` `ar-rev-rev-08-was` `ar-rev-rev-08-now` · REV-17
- **The next card** · `rev-rev-09-now` `ar-rev-rev-09-now`
  - Follows at once.
- **Finished** · `rev-rev-10-was` `rev-rev-10-now` `ar-rev-rev-10-was` `ar-rev-rev-10-now` · REV-18, REV-20

### Kinds of cards

- **A hidden word** · `rev-kind-01-now` `ar-rev-kind-01-now`
  - The gap is easy to see.
- **It comes back** · `rev-kind-02-now` `ar-rev-kind-02-now`
  - In bold, with your note below.
- **Typing the answer** · `rev-kind-03-now` `ar-rev-kind-03-now`
  - A field to write in.
- **Your answer is gone** · `rev-kind-04-now` `ar-rev-kind-04-now` · REV-01
- **An ayah** · `rev-kind-05-was` `rev-kind-05-now` `ar-rev-kind-05-was` `ar-rev-kind-05-now` · REV-19
- **A hadith** · `rev-kind-06-was` `rev-kind-06-now` `ar-rev-kind-06-was` `ar-rev-kind-06-now` · REV-19
  - REV-19 here: Ayah and hadith large in Amiri, and each text in its own direction. Gain: You read the ayah first. How it was: On the left in English, although it is Arabic. The question is hardly larger than a note.

### All cards

- **The list** · `rev-list-01-was` `rev-list-01-now` `ar-rev-list-01-was` `ar-rev-list-01-now` · REV-03, REV-15
- **Ayahs and hadiths in the list** · `rev-list-02-now` `ar-rev-list-02-now` · REV-02
- **Three cards chosen** · `rev-list-03-was` `rev-list-03-now` `ar-rev-list-03-was` `ar-rev-list-03-now` · REV-03
  - Moving, tags, setting aside and deleting for many at once.
  - REV-03 here: Press a card and it stands beside the list: read it, correct it, open its source. Gain: You can put your cards in order. How it was: “Suspend”, “Unsuspend”, “Reschedule (days)”: the words are not explained.
- **Deleting them** · `rev-list-04-now` `ar-rev-list-04-now`
  - Asks first, and says how many.
- **Searching** · `rev-list-05-now` `ar-rev-list-05-now`
  - Finds Arabic words with and without their small signs.
- **Nothing found** · `rev-list-06-now` `ar-rev-list-06-now`
  - Says so in one line.
- **A search you keep** · `rev-list-07-now` `ar-rev-list-07-now`
  - Saved under a name, and can become a deck.

### All cards, new

- **A card beside the list** · `rev-list-08-now` `ar-rev-list-08-now`
  - The card as it looks in a review, its deck and its next day. Edit stands under it; if it was made from a place in BagLib, a second button opens that place.
- **Correcting it there** · `rev-list-09-now` `ar-rev-list-09-now`
  - The same window as in a review.
- **Order and filters** · `rev-list-10-now` `ar-rev-list-10-now`
  - One button for all of it. What is chosen stands in words over the list.
- **A card in the smallest window** · `rev-list-11-now` `ar-rev-list-11-now`
  - Beside the list while there is room, over it when there is not.
- **In the other theme** · `rev-list-12-now` `ar-rev-list-12-now`
  - English in the dark theme, Arabic in the light one.

### Practice

- **A deck from a search** · `rev-own-01-was` `rev-own-01-now` `ar-rev-own-01-was` `ar-rev-own-01-now` · REV-08
- **One of the three examples** · `rev-own-02-was` `rev-own-02-now` `ar-rev-own-02-was` `ar-rev-own-02-now` · REV-08
  - REV-08 here: Four choices in words, each with its number of cards, and Start. Writing a search yourself stays possible. Gain: Practice for everybody. How it was: “is:lapsed”.
- **It starts at once** · `rev-own-03-now`
  - No extra step.
- **In the list it is blue** · `rev-own-04-now`
  - So you see that its cards come from other decks.
- **Its page** · `rev-own-05-now`
  - Collect again, or give the cards back.
- **Exercises** · `rev-own-06-now` `ar-rev-own-06-now`
  - Four kinds. What needs more cards says how many are missing.
- **Matching** · `rev-own-07-now` `ar-rev-own-07-now`
  - Two columns, by mouse or keys.
- **A pair is found** · `rev-own-08-now` `ar-rev-own-08-now`
  - Steps back, so you see what is left.
- **Choosing** · `rev-own-09-now` `ar-rev-own-09-now`
  - Right and wrong are clear without colours too.
- **The result** · `rev-own-10-now` `ar-rev-own-10-now`
  - Says it plainly, and offers another round. The dates of the cards do not change.

### Tools

- **The menu** · `rev-tools-01-was` `rev-tools-01-now` `ar-rev-tools-01-was` `ar-rev-tools-01-now` · REV-14
- **From and to Anki** · `rev-tools-02-now` `ar-rev-tools-02-now`
  - Explains in two sentences what is kept.
- **Kinds of cards** · `rev-tools-03-now` `ar-rev-tools-03-now` · REV-14
  - REV-14 here: One button “New” with everything that makes cards or decks. The rest behind the three dots. Gain: You find what BagLib can do for you. How it was: Called “Note Types”. All names are English in the Arabic app too.
- **More of them** · `rev-tools-04-now`
  - The kinds of BagLib cannot be spoilt: you copy one and change the copy.
- **What changed in your sources** · `rev-tools-05-now` `ar-rev-tools-05-now` · REV-14
  - REV-14 here: One button “New” with everything that makes cards or decks. The rest behind the three dots. Gain: You find what BagLib can do for you. How it was: “Orphaned cards (0)”. In words: the text they came from is gone.
- **Cards from a book** · `rev-tools-06-now` `ar-rev-tools-06-now` · REV-14
  - REV-14 here: One button “New” with everything that makes cards or decks. The rest behind the three dots. Gain: You find what BagLib can do for you. How it was: A nearly empty window with a button that has the same name as the window.
- **Then the real window** · `rev-tools-07-now` `ar-rev-tools-07-now`
  - Makes cards from what you marked in a book, or in all books of a subject.
- **Cards about authors** · `rev-tools-08-now` `ar-rev-tools-08-now`
  - One card for each author: name, year of death, works.
- **Words, roots and tafsir** · `rev-tools-09-now` `ar-rev-tools-09-now`
  - Without a dictionary it says what to do first.
- **Kept for later** · `rev-tools-10-now` `ar-rev-tools-10-now`
  - Empty here. It says how to fill it.
- **A deck that follows a book** · `rev-tools-11-now` `ar-rev-tools-11-now`
  - New highlights become cards by themselves.
- **Into a pathway** · `rev-tools-12-now` `ar-rev-tools-12-now`
  - A deck can be a step of a pathway.

### Options of a deck

- **The window** · `rev-opt-01-was` `rev-opt-01-now` `ar-rev-opt-01-was` `ar-rev-opt-01-now` · REV-05
- **Further down** · `rev-opt-02-was` `rev-opt-02-now` `ar-rev-opt-02-was` `ar-rev-opt-02-now` · REV-05
  - REV-05 here: Four options in plain words. All others behind “All options”. It says which decks change with this one, and that something is not saved yet. Gain: You set it up in a minute. How it was: A list of 21 numbers to change by hand.
- **Sound and time** · `rev-opt-03-now` · REV-05
  - REV-05 here: Four options in plain words. All others behind “All options”. It says which decks change with this one, and that something is not saved yet. Gain: You set it up in a minute. How it was: Rarely needed.
- **Lighter days** · `rev-opt-04-now`
  - A good idea: fewer cards on Friday, for example.
- **The end** · `rev-opt-05-now` `ar-rev-opt-05-now` · REV-05
  - REV-05 here: Four options in plain words. All others behind “All options”. It says which decks change with this one, and that something is not saved yet. Gain: You set it up in a minute. How it was: “Historical retention”, “Ignore cards reviewed before”, “Learn ahead limit”.
- **Sets of options** · `rev-opt-06-now` `ar-rev-opt-06-now`
  - A set can be used by several decks.
- **Closed with a change** · `rev-opt-07-was` `rev-opt-07-now` · REV-05
  - REV-05 here: Four options in plain words. All others behind “All options”. It says which decks change with this one, and that something is not saved yet. Gain: You set it up in a minute. How it was: The new number was not saved, and nobody asked.

### Numbers

- **Statistics in a window** · `rev-num-01-now` `rev-num-01-better` `ar-rev-num-01-now` `ar-rev-num-01-better` · REV-13
- **More statistics** · `rev-num-02-now` `ar-rev-num-02-now` · REV-13
  - REV-13 here: Paces and plans for memorising, inside the window about cards.
- **Further down** · `rev-num-03-now` · REV-13
  - REV-13 here: Reading minutes and a calendar of reading.

### Faults, sizes and themes

- **The cards cannot be read** · `rev-state-01-was` `rev-state-01-now` `ar-rev-state-01-was` `ar-rev-state-01-now` · REV-06
- **The decks cannot be read** · `rev-state-02-was` `rev-state-02-now` `ar-rev-state-02-was` `ar-rev-state-02-now` · REV-06
  - REV-06 here: One true sentence: they are still on your computer. And “Try again”. Gain: You do not fear for your cards. How it was: “The review could not be saved or the card changed.”
- **The review cannot start** · `rev-state-03-now` `ar-rev-state-03-now` · REV-06
  - REV-06 here: One true sentence: they are still on your computer. And “Try again”. Gain: You do not fear for your cards. How it was: The same sentence.
- **The smallest window** · `rev-size-01-now` `ar-rev-size-01-now`
  - Everything fits.
- **A review in it** · `rev-size-02-now` `ar-rev-size-02-now` · QRN-21
  - QRN-21 here: The button of the assistant lies on “More”. “Easy” falls into a second line.
- **The list in it** · `rev-size-03-was` `rev-size-03-now` `ar-rev-size-03-was` `ar-rev-size-03-now` · REV-21
- **A large screen** · `rev-size-04-now` `ar-rev-size-04-now`
  - Nothing is stretched.
- **A review on a large screen** · `rev-size-05-now` `ar-rev-size-05-now`
  - The lines stay short.
- **The list on a large screen** · `rev-size-06-now` `ar-rev-size-06-now`
  - The columns have room here.
- **In the other theme** · `rev-state-04-now` `ar-rev-state-04-now`
  - English in the dark theme, Arabic in the light one.
- **A review in the other theme** · `rev-state-05-now` `ar-rev-state-05-now`
  - The four colours can be told apart in both.

## Other pages

### Overview

- Overview · `Main`
