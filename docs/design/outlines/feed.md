# 17 · Feed

<!-- Written by docs/design/tools/design.mjs. Do not edit by hand: answers go into designs.json, words into the design itself. -->

The sources and lists, the articles, reading one with notes and cards, adding and editing a source, rules, and what is shown when something fails.

- **State:** drawn; suggestions wait · Jira KEY-928
- **Design:** https://claude.ai/artifact/18SvaYVTbD2sSjbfx3jH5p (private to the user) · saved 2026-12-29, version 1798508650-4f33
- **Pictures:** 117. A name in `this form` is a picture: `docs/design/previews/feed/<name>.webp`. Its page is `docs/design/canvases/feed/<name>.dc.html`, and online it is `<design>#artboard-<name>`.
- **Names:** `…-now` is the app as it is, `…-was` how it looked before a suggestion was built, `…-better` the drawn suggestion that is still open, `ar-…` the Arabic interface.
- **Not tried:** Real websites and films from the internet, hundreds of sources, the reminder for Raqa'iq, choosing the articles of a page by pointing, files with a list of sources, a touch screen, everything with the keyboard alone

## Suggestions

### FED-01 · Headings, lists and quotes look like plain text

Broken · Small work · **Repaired on 28 December 2026 (KEY-930)** · `fed-read-03-now` `ar-fed-read-03-now`

- How it was: “The man who knew every book” is a heading, “A book that nobody can find” a quote, and “Put books on one subject together” the first point of a list. Nothing shows it, and there is no space between paragraphs.
- Now: The same letters and spaces as in the reader: headings, points, quotes.
- Gain: A long article can be read.

### FED-02 · Removing a source takes your chosen articles with it, at once

Broken · Small work · **Repaired on 28 December 2026 (KEY-931)** · `fed-menu-01-now` `ar-fed-menu-01-now`

- How it was: “Remove this source?” sounds like a question, but one press removes it for good, with the articles that you gave a star, put aside or put into a list. There is no way back. Your notes stay.
- Now: A real question that says what will go. Articles that you chose stay.
- Gain: Nothing you chose is lost by one press.

### FED-03 · When something fails, the words are wrong or missing

Broken · Small work · **Repaired on 28 December 2026 (KEY-932)** · `fed-st-02-now` `ar-fed-st-02-now`

- How it was: All six sources failed. The bar says “Synced: sources (0), new (0)” and the list “No items cached yet. Click Refresh All”. Only small triangles tell the truth.
- Now: It says what happened, what you can do, and when BagLib tries again.
- Gain: You know that it is the internet, not you.

### FED-04 · The small window is see-through

Broken · Small work · **Repaired on 28 December 2026 (KEY-933)** · `fed-sub-01-now` `ar-fed-sub-01-now`

- How it was: The subjects and the articles behind them run into each other.
- Now: A solid menu above everything, as elsewhere in BagLib.
- Gain: The words can be read.

### FED-05 · Three rows of filters above the list

Confusing · Medium work · **Built on 29 December 2026 (KEY-962)** · `fed-l-01-was` `fed-l-01-now` `ar-fed-l-01-was` `ar-fed-l-01-now`

- How it was: Kind, subject and “Unread only” take the room of an article. The subjects are cut and have a scroll bar. “Unread only” stands beside “All Unread”.
- Now: One filter button. What is chosen shows as one small mark that you can take away.
- Gain: One article more on the screen, and no doubt about what you see.

### FED-06 · Two rows with eleven buttons above every article

Confusing · Medium work · **Built on 29 December 2026 (KEY-962)** · `fed-read-01-was` `fed-read-01-now` `ar-fed-read-01-was` `ar-fed-read-01-now`

- How it was: “Integrated Browser”, “Refresh article”, “Free copy”, “Mark Unread” and “Add to List” are always there, though you need them rarely.
- Now: One row: easy to read or the website itself, read later, star, notes, the article alone, and keeping it. The rest is in the menu.
- Gain: More article, less machine.

### FED-07 · Four pages with the words of a programmer

Confusing · Medium work · **Waiting for the user** · `fed-add-01-now` `fed-add-01-better` `ar-fed-add-01-now` `ar-fed-add-01-better`

- Now: “Category slug”, “OJS journal”, “Custom CSS selectors”, “OPML XML / Pack JSON”. You must know what a source is made of before you add it.
- Change: One box for any address. BagLib finds out the rest and shows what it found. A few chosen sources below it, and bringing a list from another app at the foot.
- Gain: Paste, press Follow, done.

### FED-08 · Three empty boxes and four buttons for one note

Confusing · Medium work · **Waiting for the user** · `fed-know-01-now` `fed-know-01-better` `ar-fed-know-01-now` `ar-fed-know-01-better`

- Now: “Knowledge layer”, “Whole-source overview”, “Link Baglib corpus”. A quote is to be copied into a box by hand, though you can simply select the words.
- Change: The one note box that you approved for all of BagLib: what you wrote, and one button to write more.
- Gain: A note in the Feed is like a note anywhere.

### FED-11 · The reason is written for a machine

Confusing · Small work · **Built on 29 December 2026 (KEY-958)** · `fed-he-01-was` `fed-he-01-now` `ar-fed-he-01-was` `ar-fed-he-01-now`

- How it was: “net::ERR_NAME_NOT_RESOLVED”, “HTTP 404”, “Fetch warning · failed attempts in a row: 2”.
- Now: What it means, whether it will pass by itself, and the one thing that helps.
- Gain: You know whether you must do something.

### FED-12 · A rule is a form with codes

Confusing · Medium work · **Waiting for the user** · `fed-rule-01-now` `fed-rule-01-better` `ar-fed-rule-01-now` `ar-fed-rule-01-better`

- Now: “Keyword or pattern”, “Use Regex”, “Auto Star”. A long text explains what the form does not.
- Change: One sentence that you fill in, and how many articles it would have chosen last month.
- Gain: You see at once whether it does what you want.

### FED-09 · In Arabic the name of the place is cut

Untidy · Small work · **Built on 29 December 2026 (KEY-958)** · `fed-theme-01-was` `fed-theme-01-now` `ar-fed-theme-01-was` `ar-fed-theme-01-now`

- How it was: As soon as a source has a problem, «الرافد» becomes “الرا…” and the words of the button beside it break into two lines.
- Now: The name first, and one small button with a plus.
- Gain: The head of the page stays calm.

### FED-10 · Every article has only a day

Untidy · Small work · **Built on 29 December 2026 (KEY-958)** · `fed-l-01-was` `fed-l-01-now` `ar-fed-l-01-was` `ar-fed-l-01-now`

- How it was: Five articles say “Dec 28”. In Arabic the numbers at the left are not Arabic ones.
- Now: “2 hours ago”, “Yesterday”. Arabic digits in Arabic.
- Gain: You see what is new.

## Scenarios

### The beginning

- **The first time** · `fed-f-00-now` `ar-fed-f-00-now`
  - You choose what you care about, and three are chosen already. One button starts.
- **Started without internet** · `fed-st-02-now` `ar-fed-st-02-now` · FED-03

### The list

- **Unread** · `fed-l-01-was` `fed-l-01-now` `ar-fed-l-01-was` `ar-fed-l-01-now` · FED-05, FED-10
  - Three columns: where from, what, and the article. Pictures, the first lines and a dot for unread.
- **The filter** · `fed-fil-00-now` `ar-fed-fil-00-now`
  - New since 29 December 2026: kind, subject and “Unread only” behind one button. What you choose stands under the bar in words, and one press takes it away.
- **One subject** · `fed-fil-02-was` `fed-fil-02-now` `ar-fed-fil-02-was` `ar-fed-fil-02-now` · FED-05
  - FED-05 here: One filter button. What is chosen shows as one small mark that you can take away. Gain: One article more on the screen, and no doubt about what you see. How it was: The chosen subject is half hidden at the edge.
- **Coming back later** · `fed-fil-03-was` `fed-fil-03-now` `ar-fed-fil-03-was` `ar-fed-fil-03-now` · FED-05
  - FED-05 here: One filter button. What is chosen shows as one small mark that you can take away. Gain: One article more on the screen, and no doubt about what you see. How it was: The filter is still on when you return, and “All Unread 8” above two articles is the only hint.
- **Only videos** · `fed-fil-01-now` `ar-fed-fil-01-now`
  - Quick and clear.
- **Searching for a word** · `fed-find-01-now` `ar-fed-find-01-now` · FED-03
  - FED-03 here: It says what happened, what you can do, and when BagLib tries again. Gain: You know that it is the internet, not you. How it was: There are articles about libraries, but they were read before, and the search looks only at the unread. It says “No items cached yet”. Picture: It already shows the repaired screen. The one from before was not kept.
- **A word that is nowhere** · `fed-find-02-now` `ar-fed-find-02-now` · FED-03
  - FED-03 here: It says what happened, what you can do, and when BagLib tries again. Gain: You know that it is the internet, not you. How it was: The same sentence again. Picture: It already shows the repaired screen. The one from before was not kept.
- **Everything** · `fed-all-01-now` `ar-fed-all-01-now`
  - Read articles are paler.
- **Giving a subject** · `fed-sub-01-now` `ar-fed-sub-01-now` · FED-04
- **Everything marked as read** · `fed-mark-01-now` `ar-fed-mark-01-now`
  - Since 28 December 2026 the page says “Everything is read”, and Undo brings the marks back.
- **The menu of an article** · `fed-more-01-now` `ar-fed-more-01-now`
  - Since 29 December 2026 what you need rarely stands here: read or unread, a list, getting the article again, a free copy.

### An article

- **Reading** · `fed-read-01-was` `fed-read-01-now` `ar-fed-read-01-was` `ar-fed-read-01-now` · FED-06, FED-01
  - Only the article: no advertising, no menus of the website.
  - FED-01 here: The same letters and spaces as in the reader: headings, points, quotes. Gain: A long article can be read. How it was: The first lines are there, but see further down. Picture: It already shows the repaired screen. The one from before was not kept.
- **Further down** · `fed-read-03-now` `ar-fed-read-03-now` · FED-01
- **An Arabic article** · `fed-read-02-now` `ar-fed-read-02-now` · FED-01
  - Its direction is right in both languages.
  - FED-01 here: The same letters and spaces as in the reader: headings, points, quotes. Gain: A long article can be read. How it was: The same here. Picture: It already shows the repaired screen. The one from before was not kept.
- **Words selected** · `fed-sel-01-now` `ar-fed-sel-01-now`
  - Colours, a comment, a quote and copying, right beside the words: as in the reader.
- **Notes beside it** · `fed-know-01-now` `fed-know-01-better` `ar-fed-know-01-now` `ar-fed-know-01-better` · FED-08
- **With a note** · `fed-know-02-now` `ar-fed-know-02-now` · FED-08
  - FED-08 here: Your note stands at the very bottom, in small letters.
- **About the author** · `fed-know-03-now` `ar-fed-know-03-now`
  - It says openly that nothing is known about this author.
- **Looking for a free copy** · `fed-free-01-was` `fed-free-01-now` `ar-fed-free-01-was` `ar-fed-free-01-now` · FED-06
  - FED-06 here: One row: easy to read or the website itself, read later, star, notes, the article alone, and keeping it. The rest is in the menu. Gain: More article, less machine. How it was: “No DOI was found for this article”: true for nearly every article that is not a study. The message squeezes the buttons until their words break.
- **Into a list** · `fed-add-list-now` `ar-fed-add-list-now`
  - A list with a tick.
- **Keeping it** · `fed-save-01-now` `ar-fed-save-01-now`
  - Two ways, each with a few words.
- **The article alone** · `fed-imm-01-now` `ar-fed-imm-01-now`
  - The best way to read here.
- **A lecture** · `fed-vid-01-now` `ar-fed-vid-01-now`
  - The film plays here, with a comment at its minute. Without internet it stays black, as in this test.
- **A paper** · `fed-pap-01-now` `ar-fed-pap-01-now` · FED-01
  - A long title has room.
  - FED-01 here: The same letters and spaces as in the reader: headings, points, quotes. Gain: A long article can be read. How it was: Headings are missing here too. Picture: It already shows the repaired screen. The one from before was not kept.
- **The website itself** · `fed-br-01-now` `ar-fed-br-01-now`
  - The real page inside BagLib. Pictures are covered until the modesty filter has looked at them.
- **A page that is gone** · `fed-err-01-now` `ar-fed-err-01-now`
  - Since 28 December 2026 it says so, and offers to try again or to open the website.

### Places

- **Read later** · `fed-later-01-now` `ar-fed-later-01-now`
  - One place for what you put aside.
- **With a star** · `fed-fav-01-now` `ar-fed-fav-01-now`
  - Short and clear.
- **Raqa’iq** · `fed-raq-01-now` `ar-fed-raq-01-now`
  - Soft reading in a place of its own.
- **A list of your own** · `fed-li-01-now` `ar-fed-li-01-now`
  - Two articles for one piece of work.
- **One source** · `fed-src-01-now` `ar-fed-src-01-now`
  - Everything from one place.

### Sources

- **Adding one** · `fed-add-01-now` `fed-add-01-better` `ar-fed-add-01-now` `ar-fed-add-01-better` · FED-07
- **What it found** · `fed-add-03-now` `ar-fed-add-03-now`
  - It finds the source of a plain website by itself. That is all most people need.
- **Chosen sources** · `fed-add-02-now` `ar-fed-add-02-now` · FED-07
  - FED-07 here: Long addresses, but not a word about what each one is, or its language.
  - A good choice.
- **A website without a source** · `fed-add-04-now` `ar-fed-add-04-now` · FED-07
  - FED-07 here: This can be a small link in the one box, shown only when BagLib finds nothing by itself.
- **Bringing and taking lists** · `fed-add-05-now` `ar-fed-add-05-now` · FED-07
  - FED-07 here: Five buttons, two of them twice.
- **The menu of a source** · `fed-menu-01-now` `ar-fed-menu-01-now` · FED-02
- **The question before it goes** · `fed-rem-02-now` `ar-fed-rem-02-now`
  - Since 28 December 2026 it says what will go and what stays: articles with a star, put aside, in a list or with notes stay.
- **Changing it** · `fed-edit-01-now` `ar-fed-edit-01-now` · FED-07
  - FED-07 here: Two addresses, a “category slug” and a “subject mode”: name and place would be enough, the rest under “More”.
- **Sources with problems** · `fed-he-01-was` `fed-he-01-now` `ar-fed-he-01-was` `ar-fed-he-01-now` · FED-11
- **Rules** · `fed-rule-01-now` `fed-rule-01-better` `ar-fed-rule-01-now` `ar-fed-rule-01-better` · FED-12
- **With one rule** · `fed-rule-02-now` `ar-fed-rule-02-now`
  - Rules can be turned off without losing them.

### Sizes and themes

- **The smallest window** · `fed-min-01-was` `fed-min-01-now` `ar-fed-min-01-was` `ar-fed-min-01-now` · FED-06
  - Three columns still work.
  - FED-06 here: One row: easy to read or the website itself, read later, star, notes, the article alone, and keeping it. The rest is in the menu. Gain: More article, less machine. How it was: The buttons take three rows, and their words break.
- **A large screen** · `fed-hd-01-now` `ar-fed-hd-01-now`
  - The article keeps a good width.
- **In the other theme** · `fed-theme-01-was` `fed-theme-01-now` `ar-fed-theme-01-was` `ar-fed-theme-01-now` · FED-09
  - Everything can be read.

## Other pages

### Overview

- Overview · `Main`
