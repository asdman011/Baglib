# 18 · Search and dictionary

<!-- Written by docs/design/tools/design.mjs. Do not edit by hand: answers go into designs.json, words into the design itself. -->

The search over everything, the large search window with books online, texts and phrases, the dictionary, and the card for one word while reading.

- **State:** drawn; suggestions wait · Jira KEY-934
- **Design:** https://claude.ai/artifact/DmTHzhRoaikKRbcxrQNevV (private to the user) · saved 2026-12-29, version 1798510218-25d5
- **Pictures:** 153. A name in `this form` is a picture: `docs/design/previews/search/<name>.webp`. Its page is `docs/design/canvases/search/<name>.dc.html`, and online it is `<design>#artboard-<name>`.
- **Names:** `…-now` is the app as it is, `…-was` how it looked before a suggestion was built, `…-better` the drawn suggestion that is still open, `ar-…` the Arabic interface.
- **Not tried:** The online libraries with internet, buttons that open a website, the card from Wikipedia, text recognition of scans, poems, own dictionary files, a touch screen, everything with the keyboard alone

## Suggestions

### SEA-01 · English explanations run from right to left

Broken · Small work · **Repaired on 29 December 2026 (KEY-935)** · `sea-dic-07-now` `ar-sea-dic-07-now`

- How it was: In Hans Wehr and Lane the English sentences start at the right. Brackets and commas jump to the wrong end, and the order of the words is lost.
- Now: English runs from left to right, and the Arabic words in it keep their own direction.
- Gain: The two dictionaries for English readers can be read.

### SEA-02 · «الصبر» finds nothing in the Quran

Broken · Medium work · **Repaired on 29 December 2026 (KEY-936)** · `sea-pal-02-was` `sea-pal-02-now` `ar-sea-pal-02-was` `ar-sea-pal-02-now`

- How it was: A word with «ال» finds only ayahs in which it stands exactly so. «الصبر» gives none, «بالصبر» gives four, and no word tells you that something was left out.
- Now: The beginnings و ف ب ل ك and ال make no difference.
- Gain: You can trust the search in the Quran.

### SEA-03 · Without internet it says that there is no such book

Broken · Small work · **Repaired on 29 December 2026 (KEY-937)** · `sea-hub-11-now` `ar-sea-hub-11-now`

- How it was: None of the five libraries answered. The window says “No matching books found”.
- Now: It says that they could not be reached, and offers to try again.
- Gain: You do not give up a book that exists.

### SEA-04 · “View in Library” does not go to the book

Broken · Small work · **Repaired on 29 December 2026 (KEY-937)** · `sea-hub-09-now` `ar-sea-hub-09-now`

- How it was: It only opens the Library, and you search for the book a second time.
- Now: It opens the details of this book.
- Gain: One press instead of a second search.

### SEA-14 · Some dictionaries show another word

Broken · Medium work · **Repaired on 29 December 2026 (KEY-938)** · `sea-dic-06-now` `ar-sea-dic-06-now`

- How it was: For «كتاب» one dictionary shows «تأب»: other letters, another meaning. The same for «كريم» (it shows «ريم»), «فقير» («قير»), «بلاد» («لاد») and «كلام» («لأم»). Nothing says that this is not your word.
- Now: Only entries that really belong to the word. If a dictionary has none, it is not shown.
- Gain: You never learn a wrong meaning.

### SEA-05 · “Find books” is really the search in everything

Confusing · Medium work · **Waiting for the user** · `sea-hub-01-now` `sea-hub-01-better` `ar-sea-hub-01-now` `ar-sea-hub-01-better`

- Now: Quran, Sunnah, poetry, phrases and the text of your books are behind a window called “Find books”. Six tabs, six coloured names of websites and the seconds of every search stand above the results.
- Change: It is called “Search” and has four tabs: In my books · Quran, Sunnah, poetry · Phrases · Books online.
- Gain: You find the strongest search of BagLib, and know which tab to press.

### SEA-06 · The top speaks to a programmer

Confusing · Small work · **Built on 29 December 2026 (KEY-957)** · `sea-dic-02-was` `sea-dic-02-now` `ar-sea-dic-02-was` `ar-sea-dic-02-now`

- How it was: “Instant lookup (97 ms)”, “Analyzed Morphology & Root Tokens”, “(Stem)”, “Format: StarDict, MDict, Babylon, Slob”. The name of the window stands there twice.
- Now: The word, its root, and how many dictionaries have it.
- Gain: The meaning starts at the top of the window.

### SEA-07 · Ten long articles one under the other

Confusing · Medium work · **Built on 29 December 2026 (KEY-961)** · `sea-dic-02-was` `sea-dic-02-now` `ar-sea-dic-02-was` `ar-sea-dic-02-now`

- How it was: About fourteen screens. In the English BagLib eight Arabic articles come before the first English one.
- Now: Your language first, each article folded after a few lines, with “Read on”.
- Gain: You see the meaning without scrolling.

### SEA-08 · An English word gives whole articles

Confusing · Medium work · **Built on 29 December 2026 (KEY-964)** · `sea-dic-04-was` `sea-dic-04-now` `ar-sea-dic-04-was` `ar-sea-dic-04-now`

- How it was: You type “light” and get long articles in which “light” stands somewhere. “book” brings notebook and wall socket.
- Now: First a list of the Arabic words that mean it, each with its meaning. A press opens the article.
- Gain: You find the Arabic word you were looking for.

### SEA-11 · For your own dictionary it sends you elsewhere

Confusing · Small work · **Built on 29 December 2026 (KEY-957)** · `sea-no-01-was` `sea-no-01-now` `ar-sea-no-01-was` `ar-sea-no-01-now`

- How it was: “add others under Notes, in Saved cards”: nobody looks for a dictionary there.
- Now: A second button here that chooses the file.
- Gain: No searching through Notes.

### SEA-09 · It says “No matching books found”

Untidy · Small work · **Built on 29 December 2026 (KEY-957)** · `sea-pal-05-was` `sea-pal-05-now` `ar-sea-pal-05-was` `ar-sea-pal-05-now`

- How it was: It looked in the Quran, the Sunnah, your notes and the dictionaries as well, and still speaks of books.
- Now: It says where it looked, and what you can do next.
- Gain: You know that the word is really nowhere.

### SEA-10 · The number of the ayah stands there twice

Untidy · Small work · **Built on 29 December 2026 (KEY-957)** · `sea-pal-02-was` `sea-pal-02-now` `ar-sea-pal-02-was` `ar-sea-pal-02-now`

- How it was: “Al-Kahf 18:68 … (68)”. In Arabic «٤٥ (45)» stands behind the ayah, and the word you searched is not marked.
- Now: The place once, in the digits of your language, and the word marked also in Arabic.
- Gain: You see why a line was found.

### SEA-12 · One book fills the whole list

Untidy · Medium work · **Waiting for the user** · `sea-hub-08-now` `sea-hub-08-better` `ar-sea-hub-08-now` `ar-sea-hub-08-better`

- Now: Fifty boxes, each with the same name, one for every page. A second book would stand far below.
- Change: Each book once, its pages under it, and “Show 11 more pages”.
- Gain: You see at a glance which books speak of it.

### SEA-13 · Names of surahs in the other language

Untidy · Small work · **Built on 29 December 2026 (KEY-957)** · `sea-px-06-was` `sea-px-06-now` `ar-sea-px-06-was` `ar-sea-px-06-now`

- How it was: In the English BagLib the names of the surahs here are Arabic.
- Now: The name as you see it in the Quran.
- Gain: One name for one surah.

## Scenarios

### Search everything

- **Opened with Ctrl and K** · `sea-pal-01-now` `ar-sea-pal-01-now`
  - It opens at once, on every screen, and waits for a word. What it could show while it is empty is suggested in the artifact about the top bar.
- **One word, all of BagLib** · `sea-pal-02-was` `sea-pal-02-now` `ar-sea-pal-02-was` `ar-sea-pal-02-now` · SEA-10, SEA-02
  - Quran, Sunnah, books, notes and dictionaries in one list, in less than a second. Enter opens the chosen line.
- **What can be done with a line** · `sea-pal-03-now` `ar-sea-pal-03-now`
  - Open, copy, copy with its source. The last one is what you need for a paper.
- **Copied** · `sea-act-copy-now` `ar-sea-act-copy-now`
  - A small word says that it worked.
- **Copied with its source** · `sea-act-cite-now` `ar-sea-act-cite-now` · SEA-10
  - Tried: the name and the number of the ayah come along.
- **Opened in the Quran** · `sea-act-go-now` `ar-sea-act-go-now`
  - The right page, and the ayah is marked.
- **Opened in a book** · `sea-act-books-now` `ar-sea-act-books-now`
  - The book opens at the page where the word stands.
- **All of one source** · `sea-pal-04-now` `ar-sea-pal-04-now`
  - One press, and one press back.
- **In your books** · `sea-pal-07-now` `ar-sea-pal-07-now` · SEA-12
  - SEA-12 here: One book fills the list: four times its name, once for every page.
  - The words around it, and the page.
- **A task or a setting** · `sea-pal-06-now` `ar-sea-pal-06-now`
  - Your tasks and the settings are found as well.
- **While it searches** · `sea-pal-09-now` `ar-sea-pal-09-now`
  - What is found first is shown first.
- **Nothing found** · `sea-pal-05-was` `sea-pal-05-now` `ar-sea-pal-05-was` `ar-sea-pal-05-now` · SEA-09
- **Books that were left out** · `sea-pal-08-now` `ar-sea-pal-08-now`
  - Very honest: it says which books could not be searched and why, and offers to make them searchable.
- **As a small window of its own** · `sea-win-01-now` `ar-sea-win-01-now`
  - It stays beside your work, also above other programs if you want.
- **Kept on top** · `sea-win-02-now` `ar-sea-win-02-now`
  - One press on the pin.
- **All of one source there** · `sea-win-03-now` `ar-sea-win-03-now`
  - Works in the small window as well.

### The large search window

- **Opened** · `sea-hub-01-now` `sea-hub-01-better` `ar-sea-hub-01-now` `ar-sea-hub-01-better` · SEA-05
- **Only my library** · `sea-hub-12-now` `ar-sea-hub-12-now` · SEA-05
  - SEA-05 here: This tab and the last one both search your books: one the titles, one the words.
- **A book you own** · `sea-hub-09-now` `ar-sea-hub-09-now` · SEA-04
  - It says that the book is in your library.
- **After pressing “View in Library”** · `sea-px-05-now` `ar-sea-px-05-now`
  - Since 29 December 2026 the details of this very book open.
- **Books online, nothing found** · `sea-hub-02-now` `ar-sea-hub-02-now`
  - The internet was off in this test. Since 29 December 2026 the window says which libraries did not answer, and offers to try again.
- **Without internet** · `sea-hub-11-now` `ar-sea-hub-11-now` · SEA-03
- **Choosing the websites** · `sea-px-09-now` `ar-sea-px-09-now`
  - Each can be turned off.
- **Other websites** · `sea-hub-10-now` `ar-sea-hub-10-now`
  - A good list of Arabic and English websites that open with your word.
- **In the text of my books** · `sea-hub-03-now` `ar-sea-hub-03-now`
  - It explains what it searches.
- **Before the books were read** · `sea-hub-04-now` `ar-sea-hub-04-now`
  - It says that the books must first be made searchable, with the button for it.
- **Reading the books** · `sea-idx-01-now` `ar-sea-idx-01-now`
  - It counts, and says that two are scans without text.
- **Found in the text** · `sea-hub-08-now` `sea-hub-08-better` `ar-sea-hub-08-now` `ar-sea-hub-08-better` · SEA-12
- **A page opened from there** · `sea-px-08-now` `ar-sea-px-08-now`
  - The right page of the right book.
- **Quran, Sunnah, poetry** · `sea-hub-14-now` `ar-sea-hub-14-now`
  - Ready to type.
- **Results there** · `sea-hub-05-was` `sea-hub-05-now` `ar-sea-hub-05-was` `ar-sea-hub-05-now` · SEA-10
  - Whole ayahs, not only pieces.
  - SEA-10 here: The place once, in the digits of your language, and the word marked also in Arabic. Gain: You see why a line was found. How it was: Only “18:67”, without the name of the surah, and the word is not marked.
- **Opened from there** · `sea-px-07-now` `ar-sea-px-07-now`
  - The ayah on its page.
- **Typing 2:255** · `sea-hub-13-was` `sea-hub-13-now` `ar-sea-hub-13-was` `ar-sea-hub-13-now` · SEA-09
  - It understands the number and offers to go there.
  - SEA-09 here: It says where it looked, and what you can do next. Gain: You know that the word is really nowhere. How it was: Just below it says for the Quran “No matching books found”.
- **Phrases** · `sea-hub-06-now` `ar-sea-hub-06-now`
  - What stands in one place of a phrase? A rare and useful tool, with three examples to press.
- **A phrase with a gap** · `sea-hub-07-now` `ar-sea-hub-07-now`
  - Every word that stands there, with how often.
- **One of them opened** · `sea-px-06-was` `sea-px-06-now` `ar-sea-px-06-was` `ar-sea-px-06-now` · SEA-13
  - The places themselves.
- **A phrase that is nowhere** · `sea-hub-15-now` `ar-sea-hub-15-now`
  - A clear sentence.
- **A phrase without a sign** · `sea-hub-16-now` `ar-sea-hub-16-now`
  - It explains what is missing.

### The dictionary

- **Opened** · `sea-dic-01-now` `ar-sea-dic-01-now`
  - One field, and the last words you looked up.
- **The last words** · `sea-dic-08-now` `ar-sea-dic-08-now`
  - Each can be opened again or taken away.
- **The list emptied** · `sea-px-04-now` `ar-sea-px-04-now`
  - Works.
- **An Arabic word** · `sea-dic-02-was` `sea-dic-02-now` `ar-sea-dic-02-was` `ar-sea-dic-02-now` · SEA-06, SEA-07
  - Ten dictionaries at once, from the oldest to the newest.
- **At the end** · `sea-dic-06-now` `ar-sea-dic-06-now` · SEA-14
- **One dictionary** · `sea-dic-07-now` `ar-sea-dic-07-now` · SEA-01
  - One press chooses the dictionary.
- **An English word** · `sea-dic-04-was` `sea-dic-04-now` `ar-sea-dic-04-was` `ar-sea-dic-04-now` · SEA-08, SEA-01
  - SEA-01 here: English runs from left to right, and the Arabic words in it keep their own direction. Gain: The two dictionaries for English readers can be read. How it was: The same: English from right to left. Picture: It already shows the repaired screen. The one from before was not kept.
- **A word with “the”** · `sea-dic-09-now` `ar-sea-dic-09-now`
  - «الرحمة» is understood as «رحمة».
- **Three words at once** · `sea-dic-05-now` `ar-sea-dic-05-now`
  - One tab for each word.
- **Added to revision** · `sea-dic-10-now` `ar-sea-dic-10-now`
  - The word becomes a card in Review.
- **A word that does not exist** · `sea-dic-03-was` `sea-dic-03-now` `ar-sea-dic-03-was` `ar-sea-dic-03-now` · SEA-06
  - It says clearly that no dictionary has it.
  - SEA-06 here: The word, its root, and how many dictionaries have it. Gain: The meaning starts at the top of the window. How it was: Three made-up forms of the word are offered, as if they were roots.
- **What it stands for in the Quran** · `sea-px-01-now` `ar-sea-px-01-now`
  - How the word is translated in the Quran, with how often.
- **Its family** · `sea-px-02-now` `ar-sea-px-02-now`
  - Words of the same root.
- **More of its root** · `sea-px-03-now` `ar-sea-px-03-now`
  - Tried: each opens its own article.
- **Without dictionaries** · `sea-no-01-was` `sea-no-01-now` `ar-sea-no-01-was` `ar-sea-no-01-now` · SEA-11
  - One button brings the eleven Arabic dictionaries.
- **A word without dictionaries** · `sea-no-02-was` `sea-no-02-now` `ar-sea-no-02-was` `ar-sea-no-02-now` · SEA-11
  - SEA-11 here: A second button here that chooses the file. Gain: No searching through Notes. How it was: The same words again.

### A word while reading

- **Alt and a click on a word** · `sea-card-01-now` `ar-sea-card-01-now`
  - The meaning beside the word, without leaving the page. The best way to use the dictionaries.
- **Added to revision** · `sea-card-02-now` `ar-sea-card-02-now`
  - One press, and it says so.
- **The whole article** · `sea-card-03-now` `ar-sea-card-03-now`
  - Opens the large dictionary with this word.

### Sizes and themes

- **A small window: search** · `sea-sm-01-now` `ar-sea-sm-01-now`
  - Fits.
- **A small window: the large search** · `sea-sm-02-was` `sea-sm-02-now` `ar-sea-sm-02-was` `ar-sea-sm-02-now` · SEA-10
  - Fits, the tabs take two rows.
- **A small window: dictionary** · `sea-sm-03-now` `ar-sea-sm-03-now`
  - Fits.
- **A large screen** · `sea-hd-01-now` `ar-sea-hd-01-now`
  - Keeps a good width.
- **The other theme: search** · `sea-th-01-now` `ar-sea-th-01-now`
  - Everything can be read.
- **The other theme: dictionary** · `sea-th-02-now` `ar-sea-th-02-now`
  - Everything can be read.

## Other pages

### Overview

- Overview · `Main`
