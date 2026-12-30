# 08 · Quran

<!-- Written by docs/design/tools/design.mjs. Do not edit by hand: answers go into designs.json, words into the design itself. -->

Reading, listening, tafsir, marks and the daily wird.

- **State:** drawn; suggestions wait · Jira KEY-899
- **Design:** https://claude.ai/artifact/4MEM6C9DoqEC4XBd4ZELjj (private to the user) · saved 2026-12-29, version 1798513209-11e3
- **Pictures:** 238. A name in `this form` is a picture: `docs/design/previews/quran/<name>.webp`. Its page is `docs/design/canvases/quran/<name>.dc.html`, and online it is `<design>#artboard-<name>`.
- **Names:** `…-now` is the app as it is, `…-was` how it looked before a suggestion was built, `…-better` the drawn suggestion that is still open, `ar-…` the Arabic interface.
- **Not tried:** The share window of Windows, downloads and sign-in at QUL, answers of quran.ai, a reminder at its hour, Warsh, a touch screen, everything with the keyboard alone, moving the marks bar, a note on one word, adding to a manuscript or asking the AI.

## Suggestions

### QRN-01 · The hadiths listed do not hold the words of the ayah

Broken · Small work · **Repaired on 28 December 2026 (KEY-900)** · `qrn-win-10-now` `ar-qrn-win-10-now`

- How it was: It promises hadiths “whose text contains the opening words of this verse”. For this ayah none of the 15 does; for Ayat al-Kursi none of 20. They only hold the same common words, scattered.
- Now: List only hadiths with the words in a row. When there is none, say so.
- Gain: You can trust the list. In a book of knowledge this matters more than a long list.

### QRN-02 · The ayah being recited is the hardest one to read

Confusing · Small work · **Built on 29 December 2026 (KEY-951)** · `qrn-rec-01-was` `qrn-rec-01-now` `ar-qrn-rec-01-was` `ar-qrn-rec-01-now`

- How it was: Its letters turn pale green on green: 2.9 to 1 at best, and 3.8 at night. The word being said is orange on green. All other ayahs are black on white.
- Now: The letters stay black. Only the ground is green, and the word gets a line under it.
- Gain: You can follow along, which is why you listen with the page open.

### QRN-03 · Nine parts, and only four can be seen

Confusing · Medium work · **Built on 30 December 2026 (KEY-978)** · `qrn-win-01-was` `qrn-win-01-now` `qrn-win-01-better` `ar-qrn-win-01-was` `ar-qrn-win-01-now` `ar-qrn-win-01-better`

- How it was: Similar ayahs, hadith, quran.ai, your notes and the subjects are outside the window. Nothing shows that there is more.
- Now: Five short names that always fit: Tafsir, Translation, Words, Related, Notes. “Related” holds subjects, similar ayahs and hadith; quran.ai stands under “More…” where the books are.
- Gain: You see at once all that is there for an ayah.

### QRN-04 · Comparing pushes the page out of sight

Confusing · Medium work · **Built on 29 December 2026 (KEY-956)** · `qrn-win-13-was` `qrn-win-13-now` `ar-qrn-win-13-was` `ar-qrn-win-13-now`

- How it was: List, small bar, window: the page has no room left. Only the coloured names of the themes can be seen.
- Now: The list of surahs closes when a second column opens, and comes back afterwards.
- Gain: The ayah and both tafsirs side by side, which is what comparing is for.

### QRN-05 · “Search all topics” first says that there are none

Confusing · Small work · **Built on 29 December 2026 (KEY-951)** · `qrn-win-07-was` `qrn-win-07-now` `ar-qrn-win-07-was` `ar-qrn-win-07-now`

- How it was: The part before it just listed four. The title stands twice.
- Now: Show all subjects with their numbers, and the search above.
- Gain: You see what there is before you must type.

### QRN-06 · Long lists of numbers in place of ayahs

Confusing · Medium work · **Built on 30 December 2026 (KEY-969)** · `qrn-win-06-was` `qrn-win-06-now` `ar-qrn-win-06-was` `ar-qrn-win-06-now`

- How it was: “2:3 2:4 2:6 2:8 …”, forty for each subject. You must open each one to know what it says.
- Now: Each place with the beginning of the ayah, four at first, then “Show all”.
- Gain: You read along the subject without leaving the page.

### QRN-08 · The page for books speaks to programmers

Confusing · Large work · **Waiting for the user** · `qrn-book-01-now` `qrn-book-01-better` `ar-qrn-book-01-now` `ar-qrn-book-01-better`

- Now: “This is a cached, partial catalog of QUL’s published listings”, “Search cached titles”, “Compatible SQLite formats appear in Read”, “Do not mix with V1/V2”. The ready sets, the easiest way, are at the very end.
- Change: Ready sets first: to read, to study, coloured pages. Then single books by kind, each with “Get” or “On this computer”.
- Gain: You get what you need in one press.

### QRN-10 · Without a Mushaf there is no button to get one

Confusing · Small work · **Built on 29 December 2026 (KEY-951)** · `qrn-state-01-was` `qrn-state-01-now` `ar-qrn-state-01-was` `ar-qrn-state-01-now`

- How it was: “Please install the Mushaf Layout package to enable Mushaf View.” The surah is called “Surah 1”, and the list is empty.
- Now: One sentence and one button: get the Mushaf.
- Gain: A new reader begins with one press.

### QRN-11 · When a page cannot be read, grey lines stay for ever

Confusing · Small work · **Built on 29 December 2026 (KEY-951)** · `qrn-state-02-was` `qrn-state-02-now` `ar-qrn-state-02-was` `ar-qrn-state-02-now`

- How it was: It looks as if it were still loading. The message speaks of free space and permissions.
- Now: Say that this page could not be read, that your marks are safe, and offer to try again.
- Gain: You are not left waiting.

### QRN-12 · The message about your wird lies on the name of the surah

Confusing · Small work · **Built on 29 December 2026 (KEY-951)** · `qrn-wird-03-was` `qrn-wird-03-now` `ar-qrn-wird-03-was` `ar-qrn-wird-03-now`

- How it was: It covers the name, the list and the way back. It also comes when the wird is already finished.
- Now: In the Quran itself no message is needed: the button of the wird gets a ring for a moment. None at all when it is finished.
- Gain: Nothing covers what you are reading.

### QRN-13 · A new khatmah asks in another way than the wird

Confusing · Medium work · **Waiting for the user** · `qrn-wird-08-now` `qrn-wird-08-better` `ar-qrn-wird-08-now` `ar-qrn-wird-08-better`

- Now: Two long forms for the same thing. This one says that prayer times are not calculated, while the wird offers “After Fajr”. Its field for days is a list, there it is five buttons.
- Change: The window of the wird, with a name on top.
- Gain: Learned once, used twice.

### QRN-15 · The Arabic app explains Arabic words in English

Confusing · Medium work · **Waiting for the user** · `qrn-win-03-now` `qrn-win-03-better` `ar-qrn-win-03-now` `ar-qrn-win-03-better`

- Now: Meanings and grammar are two long lists of the same words. In grammar “No annotation for this word” stands again and again.
- Change: One list: the word, its meaning, its root. Nothing is written where there is nothing.
- Gain: Meaning and root at one glance.

### QRN-16 · After making a card it says only “Action completed”

Confusing · Small work · **Built on 29 December 2026 (KEY-951)** · `qrn-ayah-08-was` `qrn-ayah-08-now` `ar-qrn-ayah-08-was` `ar-qrn-ayah-08-now`

- How it was: It does not say what was made or where it went.
- Now: “Al-Baqarah 11 is now a card”, with “Show”.
- Gain: You can find it again.

### QRN-22 · When sharing fails it speaks of installing

Confusing · Small work · **Built on 29 December 2026 (KEY-951)** · `qrn-ayah-12-was` `qrn-ayah-12-now` `ar-qrn-ayah-12-was` `ar-qrn-ayah-12-now`

- How it was: “Could not load this data. Check installation and resource compatibility.” It has nothing to do with that. It also stays until you close it.
- Now: Say that the ayah was not shared, offer to copy it, and go away by itself.
- Gain: You know what to do, and that nothing is broken.

### QRN-07 · The same subject stands twice

Untidy · Medium work · **Waiting for the user** · `qrn-mark-12-now` `qrn-mark-12-better` `ar-qrn-mark-12-now` `ar-qrn-mark-12-better`

- Now: Mockery and Ridicule, Lie and lying, Last Day and Last day, Warner and Warning. The text about the source fills five lines above them.
- Change: Join the doubles and correct the spelling. The source moves behind a small “i”.
- Gain: A list you can trust, with room for more of it.

### QRN-09 · The settings describe things that are gone

Untidy · Small work · **Built on 29 December 2026 (KEY-951)** · `qrn-book-09-was` `qrn-book-09-now` `ar-qrn-book-09-was` `ar-qrn-book-09-now`

- How it was: “Hafs or Warsh” and “rest days”: you decided for Hafs only, and for a wird every day. “Configure” of the first line only brings the Quran to the front.
- Now: Three lines that say how it is set now: wird, books, quran.ai with a switch.
- Gain: What you read there is true.

### QRN-14 · An empty column when no surah has that name

Untidy · Small work · **Built on 29 December 2026 (KEY-951)** · `qrn-go-04-was` `qrn-go-04-now` `ar-qrn-go-04-was` `ar-qrn-go-04-now`

- How it was: The list is simply empty.
- Now: Say so, and offer to look in the text of the Quran.
- Gain: One press more and you have it.

### QRN-17 · The five colours stand twice

Untidy · Small work · **Built on 29 December 2026 (KEY-951)** · `qrn-ayah-04-was` `qrn-ayah-04-now` `ar-qrn-ayah-04-was` `ar-qrn-ayah-04-now`

- How it was: The colours are on the line already. Pointing at it opens a second menu with their names.
- Now: Only the five colours on the line. The name shows when you point at one.
- Gain: One press, and no menu that jumps open.

### QRN-18 · The page of word counts has two rows of tools

Untidy · Small work · **Built on 29 December 2026 (KEY-951)** · `qrn-book-06-was` `qrn-book-06-now` `ar-qrn-book-06-was` `ar-qrn-book-06-now`

- How it was: The button for cards stands alone above the search, and in English the search begins at the wrong side.
- Now: One row: search, roots or words, cards.
- Gain: The list begins higher.

### QRN-19 · “Arabic” for the themes is grey and nothing says why

Untidy · Small work · **Built on 29 December 2026 (KEY-951)** · `qrn-read-04-was` `qrn-read-04-now` `ar-qrn-read-04-was` `ar-qrn-read-04-now`

- How it was: “Themes in: English, Arabic”, and Arabic is grey. That it comes later is only told to a screen reader.
- Now: One line under the switch: “Written in English. Arabic comes later.” Plain names for the rest.
- Gain: You know it is not broken.

### QRN-20 · The choices have the names of files

Untidy · Small work · **Built on 29 December 2026 (KEY-951)** · `qrn-read-13-was` `qrn-read-13-now` `ar-qrn-read-13-was` `ar-qrn-read-13-now`

- How it was: “Ligature Basd SVG Mushaf”, “English wbw transliteration”. The names are cut off as well.
- Now: Names a reader knows: Madinah Mushaf, Al-Husary, English.
- Gain: You can choose without knowing the files.

### QRN-21 · The assistant’s button lies on the text

Untidy · Small work · **Waiting for the user** · `qrn-win-01-was` `qrn-win-01-now` `qrn-win-01-better` `ar-qrn-win-01-was` `ar-qrn-win-01-now` `ar-qrn-win-01-better`

- Now: The round button covers the last lines of the tafsir, wherever you stop.
- Change: While this window is open the button stands beside it.
- Gain: Every line can be read.

### QRN-23 · The page is small and its edges are empty

Untidy · Small work · **Built on 30 December 2026 (KEY-970)** · `qrn-read-02-was` `qrn-read-02-now` `ar-qrn-read-02-was` `ar-qrn-read-02-now`

- How it was: The names of the juz and the surah stand far over the text, the page number far under it, and the text is small.
- Now: Names and number come close to the text, and the page grows into the room that is left. The text is about a quarter larger; not one letter of it changed.
- Gain: You read with less strain, and see the same page.

### QRN-24 · Scroll bars between the pages

Untidy · Small work · **Built on 30 December 2026 (KEY-970)** · `qrn-read-10-was` `qrn-read-10-now`

- How it was: Made larger, each page gets a scroll bar of its own, in the middle of the screen.
- Now: One thin line at the edge of the screen. It shows where you are and can be dragged.
- Gain: Only the Quran stands in the middle.

### QRN-25 · A strip from top to bottom for one line

Untidy · Small work · **Built on 30 December 2026 (KEY-970)** · `qrn-mark-07-was` `qrn-mark-07-now` `ar-qrn-mark-07-was` `ar-qrn-mark-07-now`

- How it was: Bookmarks, notes, highlights and lists open as a high strip, even with one line in it, and push the page aside.
- Now: A small window beside the bar, as high as what is in it. The page stays where it is.
- Gain: You look something up without losing your place.

## Scenarios

### Reading the Mushaf

- **The first time you open it** · `qrn-read-01-was` `qrn-read-01-now` `ar-qrn-read-01-was` `ar-qrn-read-01-now` · QRN-23
  - QRN-23 here: Names and number come close to the text, and the page grows into the room that is left. The text is about a quarter larger; not one letter of it changed. Gain: You read with less strain, and see the same page. How it was: The page was smaller, with empty edges.
- **A page of the Mushaf** · `qrn-read-02-was` `qrn-read-02-now` `ar-qrn-read-02-was` `ar-qrn-read-02-now` · QRN-23
- **Pointing at a word** · `qrn-read-03-now`
  - Two small buttons come above the word: its meaning, and more.
- **The options of the page** · `qrn-read-04-was` `qrn-read-04-now` `ar-qrn-read-04-was` `ar-qrn-read-04-now` · QRN-19
- **Themes of the ayahs** · `qrn-read-05-was` `qrn-read-05-now` `ar-qrn-read-05-was` `ar-qrn-read-05-now` · QRN-19
  - Ayahs of one theme share a pale colour, and the theme stands beside the page.
- **The meaning of a word under the pointer** · `qrn-read-06-now`
  - Off, English or Arabic. The menu names the book the Arabic meaning comes from.
- **About the surah** · `qrn-read-07-now` `ar-qrn-read-07-now`
  - Where it came down, its place in the order, its ayahs, and a summary. In Arabic it says that a machine made the translation.
- **About the surah, all of it** · `qrn-read-08-now`
  - Opens in place, with its headings.
- **One page at a time** · `qrn-read-09-was` `qrn-read-09-now` · QRN-23
  - QRN-23 here: Names and number come close to the text, and the page grows into the room that is left. The text is about a quarter larger; not one letter of it changed. Gain: You read with less strain, and see the same page. How it was: The page was smaller, with empty edges.
- **Larger** · `qrn-read-10-was` `qrn-read-10-now` · QRN-24
- **Full screen** · `qrn-read-11-was` `qrn-read-11-now` `ar-qrn-read-11-was` `ar-qrn-read-11-now` · QRN-23
  - QRN-23 here: Names and number come close to the text, and the page grows into the room that is left. The text is about a quarter larger; not one letter of it changed. Gain: You read with less strain, and see the same page. How it was: The page was smaller, with empty edges.
- **Pages coloured by the rules of tajwid** · `qrn-read-12-now`
  - A second Mushaf with colours. It keeps your marks.
- **What the page uses** · `qrn-read-13-was` `qrn-read-13-now` `ar-qrn-read-13-was` `ar-qrn-read-13-now` · QRN-20

### Finding a place

- **The list of surahs** · `qrn-go-01-now` `ar-qrn-go-01-now`
  - With the page where each begins.
- **The list of juz** · `qrn-go-02-now` `ar-qrn-go-02-now`
  - With the two hizbs of each.
- **Looking for a surah** · `qrn-go-03-now`
  - Finds it as you type.
- **No such surah** · `qrn-go-04-was` `qrn-go-04-now` `ar-qrn-go-04-was` `ar-qrn-go-04-now` · QRN-14
- **Going to an ayah by its number** · `qrn-go-05-now` `ar-qrn-go-05-now`
  - “2:255” gives one line. Enter opens it.
- **Going to a surah by its name** · `qrn-go-06-now`
  - Also with English spelling.
- **Looking for words** · `qrn-go-07-now` `ar-qrn-go-07-now`
  - Each ayah with its place, without the need to write the marks.
- **Going to a page** · `qrn-go-08-now`
  - A number alone means the page.
- **Nothing found** · `qrn-go-09-now`
  - Says so in two words.

### Working with an ayah

- **Pressing an ayah** · `qrn-ayah-01-was` `qrn-ayah-01-now` `ar-qrn-ayah-01-was` `ar-qrn-ayah-01-now` · QRN-23
  - QRN-23 here: Names and number come close to the text, and the page grows into the room that is left. The text is about a quarter larger; not one letter of it changed. Gain: You read with less strain, and see the same page. How it was: The page was smaller, with empty edges.
- **The menu of an ayah** · `qrn-ayah-02-now` `ar-qrn-ayah-02-now`
  - The same menu wherever an ayah stands.
- **What to recite** · `qrn-ayah-03-now`
  - This ayah, from this word, the surah, the juz, or from one ayah to another.
- **Choosing a colour in the menu** · `qrn-ayah-04-was` `qrn-ayah-04-now` `ar-qrn-ayah-04-was` `ar-qrn-ayah-04-now` · QRN-17
- **More actions** · `qrn-ayah-05-now` `ar-qrn-ayah-05-now`
  - What you need less often: word card, sharing, a card, explaining it back.
- **Choosing several words** · `qrn-ayah-06-now` `ar-qrn-ayah-06-now`
  - Draw over the words, across two ayahs if you like; the bar then works for them.
- **The card of a word** · `qrn-ayah-07-now` `ar-qrn-ayah-07-now`
  - Root, basic form and the tafsir of the ayah, with a button to keep it.
- **After making a card** · `qrn-ayah-08-was` `qrn-ayah-08-now` `ar-qrn-ayah-08-was` `ar-qrn-ayah-08-now` · QRN-16
- **Explaining it back** · `qrn-ayah-09-now` `ar-qrn-ayah-09-now` · QRN-22
  - You write first. Only then is it compared with the sources.
  - QRN-22 here: Say that the ayah was not shared, offer to copy it, and go away by itself. Gain: You know what to do, and that nothing is broken. How it was: The red message of the sharing before it is still open behind the window.
- **A comment** · `qrn-ayah-10-now`
  - The same box as for a note, at the ayah it belongs to.
- **Linking to a note you have** · `qrn-ayah-11-now`
  - Lists your notes. Here there was none, so it offers a new one.
- **When sharing does not work** · `qrn-ayah-12-was` `qrn-ayah-12-now` `ar-qrn-ayah-12-was` `ar-qrn-ayah-12-now` · QRN-22

### The window about an ayah

- **Tafsir** · `qrn-win-01-was` `qrn-win-01-now` `qrn-win-01-better` `ar-qrn-win-01-was` `ar-qrn-win-01-now` `ar-qrn-win-01-better` · QRN-03, QRN-21
- **Translation** · `qrn-win-02-now` `ar-qrn-win-02-now`
  - With the notes of the translator, folded.
- **Meanings of the words** · `qrn-win-03-now` `qrn-win-03-better` `ar-qrn-win-03-now` `ar-qrn-win-03-better` · QRN-15
- **Grammar** · `qrn-win-04-now` `ar-qrn-win-04-now` · QRN-15
  - QRN-15 here: Root, basic form and stem of each word below each other, mostly “No annotation”.
- **Other places of a root** · `qrn-win-05-was` `qrn-win-05-now` · QRN-06
  - QRN-06 here: Each place with the beginning of the ayah, four at first, then “Show all”. Gain: You read along the subject without leaving the page. How it was: Forty numbers, no words.
- **Subjects of the ayah** · `qrn-win-06-was` `qrn-win-06-now` `ar-qrn-win-06-was` `ar-qrn-win-06-now` · QRN-06
- **“Search all topics”** · `qrn-win-07-was` `qrn-win-07-now` `ar-qrn-win-07-was` `ar-qrn-win-07-now` · QRN-05
- **Searching the subjects** · `qrn-win-08-now`
  - Each with a sentence that explains it.
- **Similar ayahs** · `qrn-win-09-now` `ar-qrn-win-09-now`
  - Says how alike they are, and says when there is none.
- **Hadith** · `qrn-win-10-now` `ar-qrn-win-10-now` · QRN-01
- **quran.ai** · `qrn-win-11-now` `ar-qrn-win-11-now`
  - Off until you turn it on, and it says what it sends.
- **Your notes on the ayah** · `qrn-win-12-now` `ar-qrn-win-12-now`
  - Your own commentary, beside the others.
- **Comparing two tafsirs** · `qrn-win-13-was` `qrn-win-13-now` `ar-qrn-win-13-was` `ar-qrn-win-13-now` · QRN-04

### Verse by verse

- **The beginning** · `qrn-verse-01-now` `ar-qrn-verse-01-now`
  - One line with everything: listen, scroll by itself, about the surah, word by word, and the book under the ayahs.
- **Further down** · `qrn-verse-02-now` `ar-qrn-verse-02-now`
  - Your marks stand beside their ayah.
- **Pointing at a word** · `qrn-verse-03-now`
  - Marked in colour, meaning above it.
- **The menu here** · `qrn-verse-04-now`
  - The same as on the page.
- **Without a book** · `qrn-verse-05-now`
  - Only the ayahs, larger.
- **With another book** · `qrn-verse-06-now` `ar-qrn-verse-06-now`
  - Meanings of the rarer words under each ayah.

### Your marks

- **Saving to a list** · `qrn-mark-01-now` `ar-qrn-mark-01-now`
  - Starred is always there; a new list begins in the same small window.
- **Saved** · `qrn-mark-02-now`
  - A tick and the number.
- **A bookmark** · `qrn-mark-03-now`
  - A name if you like, and a colour.
- **The ribbon** · `qrn-mark-04-was` `qrn-mark-04-now` `ar-qrn-mark-04-was` `ar-qrn-mark-04-now` · QRN-23
  - QRN-23 here: Names and number come close to the text, and the page grows into the room that is left. The text is about a quarter larger; not one letter of it changed. Gain: You read with less strain, and see the same page. How it was: The page was smaller, with empty edges.
- **Highlighting** · `qrn-mark-05-now`
  - Five colours, one press.
- **A note** · `qrn-mark-06-now` `ar-qrn-mark-06-now`
  - The note box you approved. It saves by itself.
- **Your bookmarks** · `qrn-mark-07-was` `qrn-mark-07-now` `ar-qrn-mark-07-was` `ar-qrn-mark-07-now` · QRN-25
- **No notes yet** · `qrn-mark-08-was` `qrn-mark-08-now` · QRN-25
  - QRN-25 here: A small window beside the bar, as high as what is in it. The page stays where it is. Gain: You look something up without losing your place. How it was: It opened as a strip from top to bottom.
- **Your notes** · `qrn-mark-09-was` `qrn-mark-09-now` `ar-qrn-mark-09-was` `ar-qrn-mark-09-now` · QRN-25
  - QRN-25 here: A small window beside the bar, as high as what is in it. The page stays where it is. Gain: You look something up without losing your place. How it was: It opened as a strip from top to bottom.
- **All notes** · `qrn-mark-10-now`
  - In the order of the surahs, with a search.
- **Your highlights** · `qrn-mark-11-was` `qrn-mark-11-now` `ar-qrn-mark-11-was` `ar-qrn-mark-11-now` · QRN-25
  - QRN-25 here: A small window beside the bar, as high as what is in it. The page stays where it is. Gain: You look something up without losing your place. How it was: It opened as a strip from top to bottom.
- **Lists and subjects** · `qrn-mark-12-now` `qrn-mark-12-better` `ar-qrn-mark-12-now` `ar-qrn-mark-12-better` · QRN-07
- **Changing a bookmark** · `qrn-mark-13-now`
  - The bookmark of your wird follows your reading by itself.
- **The ayahs of a subject** · `qrn-mark-14-now` `ar-qrn-mark-14-now`
  - With their words. The other lists should look like this one.
- **A new list** · `qrn-mark-15-now`
  - One field.

### Recitation

- **Listening** · `qrn-rec-01-was` `qrn-rec-01-now` `ar-qrn-rec-01-was` `ar-qrn-rec-01-now` · QRN-02
- **Reciter, speed and more** · `qrn-rec-02-now` `ar-qrn-rec-02-now`
  - Speed, a timer for falling asleep, and keeping a surah on the computer.
- **What is recited** · `qrn-rec-03-now`
  - Ayah, surah, juz, or from one ayah to another.
- **Repeating** · `qrn-rec-04-now`
  - How often, what, and how long the pause is. Made for memorising.
- **From one ayah to another** · `qrn-rec-05-now` `ar-qrn-rec-05-now`
  - Both ends can be in different surahs.
- **No sound** · `qrn-rec-06-now` `ar-qrn-rec-06-now`
  - Says what is wrong and what helps: check the connection, or keep the surah on this computer.

### Daily wird and khatmahs

- **Setting your wird** · `qrn-wird-01-now` `ar-qrn-wird-01-now`
  - In how many days, from where, when to remind you. It works out the pages at once.
- **Set** · `qrn-wird-02-now`
  - The button now shows how far you are today.
- **The message about your wird** · `qrn-wird-03-was` `qrn-wird-03-now` `ar-qrn-wird-03-was` `ar-qrn-wird-03-now` · QRN-12
- **“Did you finish?”** · `qrn-wird-04-now` `ar-qrn-wird-04-now`
  - Yes, or keep reading.
- **Finished** · `qrn-wird-05-now`
  - The button turns green.
- **After finishing** · `qrn-wird-06-now`
  - A short du‘a, and a way back if it was a mistake.
- **Your khatmahs** · `qrn-wird-07-now` `ar-qrn-wird-07-now` · QRN-12
  - Pages, days in a row, and when you will be done.
  - QRN-12 here: In the Quran itself no message is needed: the button of the wird gets a ring for a moment. None at all when it is finished. Gain: Nothing covers what you are reading. How it was: The same message, here over the way back.
- **A new khatmah** · `qrn-wird-08-now` `qrn-wird-08-better` `ar-qrn-wird-08-now` `ar-qrn-wird-08-better` · QRN-13
- **Changing the plan** · `qrn-wird-09-now`
  - The window of the wird again.
- **Paused** · `qrn-wird-10-now`
  - Says so, and the buttons for today rest.

### Books, words and settings

- **Getting more books** · `qrn-book-01-now` `qrn-book-01-better` `ar-qrn-book-01-now` `ar-qrn-book-01-better` · QRN-08
- **What is on this computer** · `qrn-book-02-now` `ar-qrn-book-02-now` · QRN-08
  - QRN-08 here: Every small part is listed as a book of its own: Sajda, Manzil, Ruku.
- **What was downloaded** · `qrn-book-03-now`
  - A plain list.
- **Details of a book** · `qrn-book-04-now` · QRN-08
  - QRN-08 here: In words for programmers.
  - Says openly that the rights are not stated by the source.
- **Account, folder and ready sets** · `qrn-book-05-now` `ar-qrn-book-05-now` · QRN-08
  - QRN-08 here: The sets are here, below 17 pages of single books.
- **How often a word comes** · `qrn-book-06-was` `qrn-book-06-now` `ar-qrn-book-06-was` `ar-qrn-book-06-now` · QRN-18
- **The places of a root** · `qrn-book-07-now` · QRN-06
  - QRN-06 here: Each place with the beginning of the ayah, four at first, then “Show all”. Gain: You read along the subject without leaving the page. How it was: 980 places as numbers.
- **Cards from the roots** · `qrn-book-08-now`
  - The most frequent roots become cards.
- **Settings of the Quran** · `qrn-book-09-was` `qrn-book-09-now` `ar-qrn-book-09-was` `ar-qrn-book-09-now` · QRN-09
- **The wird from the settings** · `qrn-book-10-now` `ar-qrn-book-10-now`
  - The same window as in the Quran.
- **quran.ai in the settings** · `qrn-book-11-now`
  - Says what is sent and what is not kept.

### When something is missing, and sizes

- **Nothing is installed** · `qrn-state-01-was` `qrn-state-01-now` `ar-qrn-state-01-was` `ar-qrn-state-01-now` · QRN-10
- **The page cannot be read** · `qrn-state-02-was` `qrn-state-02-now` `ar-qrn-state-02-was` `ar-qrn-state-02-now` · QRN-11
- **Loading** · `qrn-state-03-now`
  - Quiet grey lines in the place of the text.
- **A large screen** · `qrn-state-04-was` `qrn-state-04-now` · QRN-23
  - QRN-23 here: Names and number come close to the text, and the page grows into the room that is left. The text is about a quarter larger; not one letter of it changed. Gain: You read with less strain, and see the same page. How it was: The page was smaller, with empty edges.
- **A small window** · `qrn-state-05-was` `qrn-state-05-now` `ar-qrn-state-05-was` `ar-qrn-state-05-now` · QRN-23
  - QRN-23 here: Names and number come close to the text, and the page grows into the room that is left. The text is about a quarter larger; not one letter of it changed. Gain: You read with less strain, and see the same page. How it was: The page was smaller, with empty edges.
- **A small window with the window of an ayah** · `qrn-state-06-now` `ar-qrn-state-06-now` · QRN-04
  - QRN-04 here: The list of surahs closes when a second column opens, and comes back afterwards. Gain: The ayah and both tafsirs side by side, which is what comparing is for. How it was: The window lies on the page and hides the ayah it speaks of.
- **A small window with your lists** · `qrn-state-07-was` `qrn-state-07-now` `ar-qrn-state-07-was` `ar-qrn-state-07-now` · QRN-04
  - QRN-04 here: The list of surahs closes when a second column opens, and comes back afterwards. Gain: The ayah and both tafsirs side by side, which is what comparing is for. How it was: Two lists side by side, and the page is as wide as a thumb.
- **In the other theme** · `qrn-state-08-now` `ar-qrn-state-08-now`
  - English in the dark theme, Arabic in the light one.
- **The window of an ayah in the other theme** · `qrn-state-09-now`
  - Clear in both themes.

## Other pages

### Overview

- Overview · `Main`
