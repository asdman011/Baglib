# 05 · Home

<!-- Written by docs/design/tools/design.mjs. Do not edit by hand: answers go into designs.json, words into the design itself. -->

What to do today, and where you left off.

- **State:** drawn; suggestions wait · Jira KEY-867
- **Design:** https://claude.ai/artifact/RBQ3spxRD6fe8GPyhBT78D (private to the user) · saved 2026-12-29, version 1798510871-1c97
- **Pictures:** 79. A name in `this form` is a picture: `docs/design/previews/home/<name>.webp`. Its page is `docs/design/canvases/home/<name>.dc.html`, and online it is `<design>#artboard-<name>`.
- **Names:** `…-now` is the app as it is, `…-was` how it looked before a suggestion was built, `…-better` the drawn suggestion that is still open, `ar-…` the Arabic interface.
- **Not tried:** A hadith with a very long text, the Quran or Sunnah add-on switched off, a real Coursera course (a made-up one was used).

## Suggestions

### HOM-01 · With the prayer times switched off, Home never opens

Broken · Small work · **Repaired on 28 December 2026** · `home-start-04-now` `ar-home-start-04-now`

- How it was: Who switches off the add-on “Prayer times” sees grey bars on Home, and nothing else ever comes. It opens again only when the add-on is switched on.
- Now: Home opens without the prayer card, and the hadith takes its place.
- Gain: Home works whatever you switch off.

### HOM-02 · The assistant’s button covers a button of the quick note

Broken · Small work · **Repaired on 28 December 2026** · `home-day-02-was` `home-day-02-now` `ar-home-day-02-was` `ar-home-day-02-now`

- How it was: At the end of Home the round button lies exactly on “…” of the quick note. Who presses “…” opens the assistant. “Add a source” is half covered too.
- Now: The page ends a little lower, so nothing lies under the round button.
- Gain: Every button can be pressed.

### HOM-03 · The window for the prayer pause shows a number of our own task list

Broken · Small work · **Repaired on 28 December 2026** · `home-menu-02-was` `home-menu-02-now` `ar-home-menu-02-was` `ar-home-menu-02-now`

- How it was: The text ends with “(KEY-239 feature)”, in both languages and twice. That is a number of our own task list.
- Now: The number goes, and the sentence stands once.
- Gain: Nobody reads our working notes.

### HOM-04 · The prayer times are those of Makkah until you find the setting

Confusing · Small work · **Built on 29 December 2026 (KEY-950)** · `home-day-01-was` `home-day-01-now` `ar-home-day-01-was` `ar-home-day-01-now`

- How it was: BagLib never asks where you live. Until you find the setting, Home shows the times of Makkah, wherever you are. The card has nothing to press.
- Now: The card has a quiet link “Change the city”.
- Gain: Your prayer times are right from the first day.

### HOM-05 · The prayer pause always says “active” and has no button to pause

Confusing · Medium work · **Built on 29 December 2026 (KEY-956)** · `home-menu-02-was` `home-menu-02-now` `ar-home-menu-02-was` `ar-home-menu-02-now`

- How it was: It is called “Prayer snooze” and always says “Snooze active”. Nothing is paused, and there is no button for it.
- Now: The window pauses: until you come back, or for a time. A link leads to the pause at every prayer.
- Gain: The menu does what its name says.

### HOM-06 · The menu of the quick note closes only with the button that opened it

Confusing · Small work · **Built on 29 December 2026 (KEY-950)** · `home-note-02-was` `home-note-02-now` `ar-home-note-02-was` `ar-home-note-02-now`

- How it was: A press elsewhere does not close the menu. Only the button that opened it does, and that one lies under the assistant. The menu is as wide as the note, with one very long line.
- Now: A narrow menu that closes with Escape or with a press beside it, like all others.
- Gain: You are never stuck with an open menu.

### HOM-07 · The quick note uses technical words

Confusing · Small work · **Built on 29 December 2026 (KEY-950)** · `home-note-01-was` `home-note-01-now` `ar-home-note-01-was` `ar-home-note-01-now`

- How it was: “Quick Note Scratchpad”, “Save to Knowledge Base”, “General Research Note”, “Supports Markdown”. Nowhere else are your notes called a knowledge base. “Draft auto-saved” stands there even when nothing is written.
- Now: “Quick note”, “Save to my notes”, “Belongs to no book”. The empty box says what the first line becomes.
- Gain: You know where the note goes.

### HOM-08 · A course you have not begun stands before the one you are in

Confusing · Small work · **Built on 29 December 2026 (KEY-950)** · `home-day-02-was` `home-day-02-now` `ar-home-day-02-was` `ar-home-day-02-now`

- How it was: The card is called “Courses in progress”. It shows a course with 0 of 3 steps. The course you worked on today is hidden under “Show more”.
- Now: The course you used last stands first. Those not begun come at the end. Your own order still counts.
- Gain: One press takes you back to where you were.

### HOM-09 · In the English app the name of an Arabic book stands far from its cover

Untidy · Small work · **Built on 29 December 2026 (KEY-950)** · `home-day-01-was` `home-day-01-now` `ar-home-day-01-was` `ar-home-day-01-now`

- How it was: The cover is at the left, the name of an Arabic book at the far right. Half the card is empty between them.
- Now: Name and author stand beside the cover, whatever their language.
- Gain: Cover and name read as one thing.

### HOM-10 · The page of the Quran is too small to read, and on a large screen its end fades out

Untidy · Small work · **Built on 30 December 2026 (KEY-979)** · `home-day-05-was` `home-day-05-now` `ar-home-day-05-was` `ar-home-day-05-now`

- How it was: The text takes a bit more than half the width of the card, so its letters are tiny. Below the page the card stays empty. On a large screen the last lines fade out although there is room.
- Now: The page fills its card: larger letters, always the whole page.
- Gain: You can read your page on Home before you open the Quran.

### HOM-11 · The small day view has three names and shows “0 p”

Untidy · Small work · **Built on 30 December 2026 (KEY-971)** · `home-menu-01-was` `home-menu-01-now` `ar-home-menu-01-was` `ar-home-menu-01-now`

- How it was: The menu calls it “Companion Widget” and “Desktop Mini-Overlay”, the window itself “Daily Study & Prayer Companion”. It says “0 p” when you have no daily wird. In Arabic the same letter stands for “pages” and for “morning”.
- Now: One name everywhere: “My day at a glance”, here or in a small window. Without a wird it offers to choose one.
- Gain: You know what the menu opens and what the numbers mean.

### HOM-12 · In a small window the names of the prayers are cut off

Untidy · Small work · **Built on 30 December 2026 (KEY-971)** · `home-size-01-was` `home-size-01-now` `ar-home-size-01-was` `ar-home-size-01-now`

- How it was: “Maghrib” becomes “Magh…”, in Arabic two names are cut. In the smallest window “Save to Knowledge Base” breaks into two lines, and the next prayer slips below the hadith.
- Now: In a narrow card the five times stand below each other. The next prayer stays first in every size.
- Gain: Everything can be read at half a screen.

### HOM-13 · The Arabic Home mixes two kinds of digits

Untidy · Small work · **Built on 29 December 2026 (KEY-950)** · `home-day-01-was` `home-day-01-now` `ar-home-day-01-was` `ar-home-day-01-now`

- How it was: In the Arabic app the date, the cards and the pages have Arabic digits. The prayer times and the number of the hadith have Latin ones.
- Now: One kind of digits on the whole screen.
- Gain: The screen looks finished in Arabic.

### HOM-14 · Home says “Good evening” until four in the morning

Idea · Small work · **Built on 29 December 2026 (KEY-950)** · `home-day-01-was` `home-day-01-now` `ar-home-day-01-was` `ar-home-day-01-now`

- How it was: This picture was taken at half past three at night. Who is up before Fajr reads “Good evening”.
- Now: Between ten at night and Fajr: “Peace be upon you”. By day the greetings stay.
- Gain: The greeting fits the hour.

### HOM-15 · After saving a quick note nothing leads to it

Idea · Small work · **Built on 29 December 2026 (KEY-950)** · `home-note-06-was` `home-note-06-now` `ar-home-note-06-was` `ar-home-note-06-now`

- How it was: The message says that the note is saved. The note is gone from Home, and nothing leads to it.
- Now: The message has a button “Open the note”.
- Gain: You go on writing at once, if you want to.

## Scenarios

### Your day

- **A normal day** · `home-day-01-was` `home-day-01-now` `ar-home-day-01-was` `ar-home-day-01-now` · HOM-04, HOM-09, HOM-14, HOM-13, FND-10
  - FND-10 here: “Welcome to Baglib”: the spelling is your decision.
- **The end of the page** · `home-day-02-was` `home-day-02-now` `ar-home-day-02-was` `ar-home-day-02-now` · HOM-02, HOM-08
- **All books of today** · `home-day-03-now` `ar-home-day-03-now`
  - All books you are reading, with a bar for each. Two arrows change the order, and the first stands in the card.
- **All courses** · `home-day-04-was` `home-day-04-now` `ar-home-day-04-was` `ar-home-day-04-now` · HOM-08
  - Your own courses and those from Coursera stand in one list, and the arrows change the order.
  - HOM-08 here: The course you used last stands first. Those not begun come at the end. Your own order still counts. Gain: One press takes you back to where you were. How it was: The course not begun stands above the one with 25 percent.
- **An ordinary page of the Quran** · `home-day-05-was` `home-day-05-now` `ar-home-day-05-was` `ar-home-day-05-now` · HOM-10
- **In the other theme** · `home-day-06-now` `ar-home-day-06-now`
  - English in the dark theme and Arabic in the light one: everything can be read, and the page of the Quran changes with the theme.

### The menu of Home

- **Open the menu “…”** · `home-menu-01-was` `home-menu-01-now` `ar-home-menu-01-was` `ar-home-menu-01-now` · HOM-11
- **Pause for prayer** · `home-menu-02-was` `home-menu-02-now` `ar-home-menu-02-was` `ar-home-menu-02-now` · HOM-03, HOM-05
- **The small day view in Home** · `home-menu-03-was` `home-menu-03-now` `ar-home-menu-03-was` `ar-home-menu-03-now` · HOM-11
  - HOM-11 here: One name everywhere: “My day at a glance”, here or in a small window. Without a wird it offers to choose one. Gain: You know what the menu opens and what the numbers mean. How it was: A third name for the same thing, and “0 p” without a word of what is missing.
- **The small day view in its own window** · `home-menu-04-was` `home-menu-04-now` `ar-home-menu-04-was` `ar-home-menu-04-now` · HOM-11
  - It stays above your other programs and counts down to the next prayer.
  - HOM-11 here: One name everywhere: “My day at a glance”, here or in a small window. Without a wird it offers to choose one. Gain: You know what the menu opens and what the numbers mean. How it was: The same names and numbers, and a wide gap under the title.

### The quick note

- **Write a note** · `home-note-01-was` `home-note-01-now` `ar-home-note-01-was` `ar-home-note-01-now` · HOM-07, HOM-02
  - HOM-02 here: The page ends a little lower, so nothing lies under the round button. Gain: Every button can be pressed. How it was: The round button lies on the note here too. Picture: It already shows the repaired screen. The one from before was not kept.
- **Its menu “…”** · `home-note-02-was` `home-note-02-now` `ar-home-note-02-was` `ar-home-note-02-now` · HOM-06
- **Add a source** · `home-note-03-was` `home-note-03-now` `ar-home-note-03-was` `ar-home-note-03-now` · HOM-06
  - One field finds books, notes, ayahs and hadiths.
  - HOM-06 here: A narrow menu that closes with Escape or with a press beside it, like all others. Gain: You are never stuck with an open menu. How it was: The menu stays open while you look for a source, and covers your text.
- **The hint** · `home-note-04-now` `ar-home-note-04-now`
  - Two sentences say how the first line becomes the title and how # adds a tag.
- **Hide the buttons** · `home-note-05-now` `ar-home-note-05-now`
  - Only the text stays. BagLib remembers it.
- **Saved** · `home-note-06-was` `home-note-06-now` `ar-home-note-06-was` `ar-home-note-06-now` · HOM-15

### First start and empty

- **The first day** · `home-start-01-now` `ar-home-start-01-now` · HOM-04
  - After the welcome Home is not empty: today’s prayer, a hadith, the first page of the Quran, and five steps in your first book.
  - HOM-04 here: The card has a quiet link “Change the city”. Gain: Your prayer times are right from the first day. How it was: On the very first day the times are those of Makkah, and nobody has asked you where you live.
- **The first day, further down** · `home-start-02-now` `ar-home-start-02-now`
  - The empty card says that there is no course yet and offers the way to one.
- **No books yet, steps hidden** · `home-start-03-now` `ar-home-start-03-now` · FND-04
  - One large card says what to do first and that everything stays on your computer.
  - FND-04 here: How it was: Its blue button is one of the five colours of main buttons.
- **Prayer times switched off** · `home-start-04-now` `ar-home-start-04-now` · HOM-01

### Sizes

- **A small window** · `home-size-01-was` `home-size-01-now` `ar-home-size-01-was` `ar-home-size-01-now` · HOM-12
- **The smallest window** · `home-size-02-was` `home-size-02-now` `ar-home-size-02-was` `ar-home-size-02-now` · HOM-12
  - The cards stand in two columns, and nothing is lost.
  - HOM-12 here: In a narrow card the five times stand below each other. The next prayer stays first in every size. Gain: Everything can be read at half a screen. How it was: The next prayer stands below the hadith here.
- **The smallest window, at the end** · `home-size-03-now` `ar-home-size-03-now` · HOM-12
  - The page ends a little lower, so nothing lies under the round button.
  - HOM-12 here: In a narrow card the five times stand below each other. The next prayer stays first in every size. Gain: Everything can be read at half a screen. How it was: The words on the main button break into two lines.
- **A large screen** · `home-size-04-was` `home-size-04-now` `ar-home-size-04-was` `ar-home-size-04-now` · HOM-10
  - The cards grow with the window. Nothing is stretched.
  - HOM-10 here: The page fills its card: larger letters, always the whole page. Gain: You can read your page on Home before you open the Quran. How it was: The last line of the page fades out, although the card has room below.

## Other pages

### Overview

- Overview · `Main`
