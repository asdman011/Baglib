# 03 · Add material

<!-- Written by docs/design/tools/design.mjs. Do not edit by hand: answers go into designs.json, words into the design itself. -->

Links, searching online, files, the Feed; the approved drawings, and the same screens checked in the app.

- **State:** approved and built; new suggestions wait · Jira KEY-867
- **Design:** https://claude.ai/artifact/7R6yMCY9A6jiXSdYfHAJUC (private to the user) · saved 2026-12-28, version 1798424053-d835
- **Plan:** [feature - Add Material and Document Scanner](../../../docs/features/feature%20-%20Add%20Material%20and%20Document%20Scanner.md)
- **The app has changed since; not shown here yet:** a few main buttons are evergreen (KEY-948, Claude Code); small suggestions built (KEY-953, KEY-954)
- **Pictures:** 143. A name in `this form` is a picture: `docs/design/previews/add/<name>.webp`. Its page is `docs/design/canvases/add/<name>.dc.html`, and online it is `<design>#artboard-<name>`.
- **Names:** `…-now` is the app as it is, `…-was` how it looked before a suggestion was built, `…-better` the drawn suggestion that is still open, `ar-…` the Arabic interface.
- **Not tried:** The phone camera on a real phone, reading the titles of covers and the text of scans, adding a whole playlist.

## Suggestions

### ADD-05 · A page without a title is saved as “Untitled Article”

Confusing · Small work · **Built on 29 December 2026 (KEY-953)** · `chk-site-03-was` `chk-site-03-now` `ar-chk-site-03-was` `ar-chk-site-03-now`

- How it was: This page has a heading, but no title of its own. In the Library it is called “Untitled Article”, in the Arabic app too. The message does not name it either.
- Now: It gets the heading of the page or the name of the site, and the message says which.
- Gain: You find it again.

### ADD-07 · The articles found online often have nothing to do with your words

Confusing · Medium work · **Waiting for the user** · `chk-on-02-now` `chk-on-02-better` `ar-chk-on-02-now` `ar-chk-on-02-better`

- Now: For “النية” the open journals answer with digital advertising, the constitutional council and criminal law under the pharaohs. The word stands somewhere in the text, not in the subject.
- Change: First only articles with your words in their title. One button searches inside the articles too.
- Gain: What is shown fits what you asked for.

### ADD-08 · Every fault while saving is called “There is no article to read in this page”

Confusing · Small work · **Built on 29 December 2026 (KEY-953)** · `chk-site-05-was` `chk-site-05-now`

- How it was: The page has text. What failed was the writing of the file, because two test copies wrote it at the same moment. BagLib gives the same answer to every fault.
- Now: If the page has no text, it says so. Otherwise: not saved this time, with a button to try again.
- Gain: You are not told something wrong about the page.

### ADD-01 · In the English app Arabic names stand far from their picture

Untidy · Small work · **Built on 29 December 2026 (KEY-953)** · `chk-yt-01-was` `chk-yt-01-now` `ar-chk-yt-01-was` `ar-chk-yt-01-now`

- How it was: The picture is at the left, the Arabic name at the far right. The name of the channel stands at the left again. The same happens with every Arabic result of the online search.
- Now: The name stands beside the picture, whatever its language. That is how the approved drawing shows it.
- Gain: Picture and name read as one thing.

### ADD-02 · Without internet the online search shows the same sentence for every place

Untidy · Small work · **Built on 29 December 2026 (KEY-953)** · `chk-on-05-was` `chk-on-05-now` `ar-chk-on-05-was` `ar-chk-on-05-now`

- How it was: One line for every place that is silent: “… did not answer. Try again”. They fill the end of the window, and each has its own button.
- Now: One sentence for all of them, one button, and the question whether you are connected.
- Gain: You see at once what is wrong, and one press tries them all.

### ADD-03 · Choosing a book you already have is answered with “One more was already here”

Untidy · Small work · **Built on 29 December 2026 (KEY-953)** · `chk-win-05-was` `chk-win-05-now` `ar-chk-win-05-was` `ar-chk-win-05-now`

- How it was: One file was chosen. “One more” sounds as if there were others, and the name of the book is missing.
- Now: The message says that this book is already there, names it, and offers to open it.
- Gain: You find the book you were looking for with one press.

### ADD-04 · When you choose videos, the button “Add 199 videos” is cut off

Untidy · Small work · **Built on 29 December 2026 (KEY-953)** · `chk-yt-02-was` `chk-yt-02-now` `ar-chk-yt-02-was` `ar-chk-yt-02-now`

- How it was: The button lies at the lower edge of the window, half of it outside. The list scrolls, and the window around it scrolls too.
- Now: The button stays at the bottom, always whole. Only the list scrolls.
- Gain: You always see how many videos you add, and how to add them.

### ADD-06 · A press on “Web article” or “YouTube” seems to do nothing

Idea · Small work · **Built on 29 December 2026 (KEY-953)** · `chk-win-03-was` `chk-win-03-now` `ar-chk-win-03-was` `ar-chk-win-03-now`

- How it was: Only the grey words in the box change. The button itself stays as it was, so a press looks like no answer.
- Now: The pressed button is marked, and the box shows its icon.
- Gain: You see that BagLib now waits for a link.

## Scenarios

### Checked: the window

- **Add material** · `chk-win-01-now` `ar-chk-win-01-now`
  - Exactly the drawing you approved: one box, three buttons under it, four tiles.
- **Words in the box** · `chk-win-02-now` `ar-chk-win-02-now`
  - As soon as words stand in the box, the button “Search” appears.
- **Press “Web article”** · `chk-win-03-was` `chk-win-03-now` `ar-chk-win-03-was` `ar-chk-win-03-now` · ADD-06
- **Files are added** · `chk-win-04-now` `ar-chk-win-04-now`
  - The books stand first in the Library. The message says how many there are and offers Undo.
- **The same file again** · `chk-win-05-was` `chk-win-05-now` `ar-chk-win-05-was` `ar-chk-win-05-now` · ADD-03
- **A folder is added** · `chk-win-06-now` `ar-chk-win-06-now`
  - All five files are there, and the message says that new files in the folder come by themselves.
- **Drop files on the window** · `chk-win-07-now` `ar-chk-win-07-now`
  - The window shows that you can let go. Then the same happens as with “Files”.
- **In the other theme** · `chk-win-08-now` `ar-chk-win-08-now`
  - Everything can be read in both themes.
- **The smallest window** · `chk-win-09-now` `ar-chk-win-09-now`
  - Everything fits without scrolling.
- **A large screen** · `chk-win-10-now` `ar-chk-win-10-now`
  - The window keeps its size and stands in the middle.

### Checked: links

- **The link of an article** · `chk-link-01-now` `ar-chk-link-01-now`
  - Title, site and picture are found by themselves. One button saves the clean text.
- **Saved** · `chk-link-02-now` `ar-chk-link-02-now` · LIB-22
  - The article stands first in the Library, with Undo and Open.
  - LIB-22 here: Saved articles have no cover: see the Library.
- **A page that has a PDF** · `chk-link-03-now` `ar-chk-link-03-now`
  - Two buttons: the clean text, or the file itself.
- **The link of a PDF** · `chk-link-04-now` `ar-chk-link-04-now`
  - Only the file is offered, because there is nothing else.
- **Without internet** · `chk-link-05-now` `ar-chk-link-05-now`
  - It says what is wrong and offers to try again. The link stays in the box.
- **A playlist from YouTube** · `chk-yt-01-was` `chk-yt-01-now` `ar-chk-yt-01-was` `ar-chk-yt-01-now` · ADD-01
- **Choose the videos** · `chk-yt-02-was` `chk-yt-02-now` `ar-chk-yt-02-was` `ar-chk-yt-02-now` · ADD-04, ADD-01
  - ADD-01 here: The name stands beside the picture, whatever its language. That is how the approved drawing shows it. Gain: Picture and name read as one thing. How it was: The Arabic names stand at the far right here too.
- **One video** · `chk-yt-03-now` `ar-chk-yt-03-now`
  - The same card with one button.
- **YouTube without internet** · `chk-yt-04-now` `ar-chk-yt-04-now`
  - It says what is wrong and offers to try again.

### Checked: search online

- **The results** · `chk-on-01-was` `chk-on-01-now` `ar-chk-on-01-was` `ar-chk-on-01-now` · ADD-01
  - 32 results from all places for “النية”, sorted by kind. Every one has its place and one button.
  - ADD-01 here: The name stands beside the picture, whatever its language. That is how the approved drawing shows it. Gain: Picture and name read as one thing. How it was: The Arabic names stand far from their icon.
- **Further down** · `chk-on-02-now` `chk-on-02-better` `ar-chk-on-02-now` `ar-chk-on-02-better` · ADD-07
- **Add a result** · `chk-on-03-now` `ar-chk-on-03-now`
  - The button turns into “Open”, the search stays where it was, and the message offers Undo.
- **Choose the places** · `chk-on-04-now` `ar-chk-on-04-now`
  - Each place can be switched off, and BagLib remembers it.
- **Without internet** · `chk-on-05-was` `chk-on-05-now` `ar-chk-on-05-was` `ar-chk-on-05-now` · ADD-02
- **In the other theme** · `chk-on-06-now` `ar-chk-on-06-now`
  - Everything can be read in both themes.
- **The smallest window** · `chk-on-07-now` `ar-chk-on-07-now`
  - Names, places and buttons still fit in one row.

### Checked: a site and the Feed

- **A site inside BagLib** · `chk-site-01-now` `ar-chk-site-01-now`
  - The site opens with your words already searched. One button saves, as you approved.
- **The small arrow** · `chk-site-02-now` `ar-chk-site-02-now`
  - Two ways, each with a word on how it will look.
- **Saved** · `chk-site-03-was` `chk-site-03-now` `ar-chk-site-03-was` `ar-chk-site-03-now` · ADD-05
- **How it stands in the Library** · `chk-site-04-now` · ADD-05
  - ADD-05 here: It gets the heading of the page or the name of the site, and the message says which. Gain: You find it again. How it was: “Untitled Article”: no hint what it is about.
- **Not saved** · `chk-site-05-was` `chk-site-05-now` · ADD-08
- **A download from the page** · `chk-site-06-now` `ar-chk-site-06-now`
  - The message drops down under Save, as drawn, and stays there until the file is in the Library.
- **The download is in the Library** · `chk-site-07-now` `ar-chk-site-07-now`
  - The same message now offers Undo and Open.
- **The Feed: Save** · `chk-feed-01-now` `ar-chk-feed-01-now`
  - One Save button in place of “Promote to Library”.
- **The Feed: the small arrow** · `chk-feed-02-now` `ar-chk-feed-02-now`
  - The same small menu as on a site.
- **The Feed: saved** · `chk-feed-03-now` `ar-chk-feed-03-now`
  - The same message as on a site.
- **The Feed’s browser: Save** · `chk-feed-04-now` `ar-chk-feed-04-now`
  - One Save button, not two.
- **The Feed’s browser: the small arrow** · `chk-feed-05-now` `ar-chk-feed-05-now`
  - The same small menu.
- **The Feed’s browser: saved** · `chk-feed-06-now` `ar-chk-feed-06-now`
  - The same message.

### Checked: scan and paper books

- **Scan a document** · `chk-scan-01-now` `ar-chk-scan-01-now`
  - The code for the phone, or photos from this computer.
- **The pages arrive** · `chk-scan-02-now` `ar-chk-scan-02-now`
  - Five slanting photos became five straight pages, without a press.
- **Trim or turn a page** · `chk-scan-03-now` `ar-chk-scan-03-now`
  - The edges are found by themselves. Corners, slider and turning work at once.
- **Finished** · `chk-scan-04-now` `ar-chk-scan-04-now`
  - The document stands first in the Library, with Undo and Open.
- **An unfinished scan waits** · `chk-scan-05-now` `ar-chk-scan-05-now`
  - Who closes the window finds the scan again and can go on.
- **Your paper books** · `chk-scan-06-now` `ar-chk-scan-06-now`
  - As built after your own try: the small “i” explains where the pictures of the covers come from.
- **Titles that cannot be read** · `chk-scan-07-now` `ar-chk-scan-07-now`
  - BagLib asks instead of guessing. In this test the reader of covers was not installed, so it asks for every book.

## Other pages

### Overview

- Overview · `Overview`

### English

**One window. A link needs one paste and one click**

- Add material · `Main` `ar-Main`
- A web article is pasted · `Article` `ar-Article`
- A YouTube playlist is pasted · `Playlist` `ar-Playlist`

**Search online. Many places, one list**

- Search online · `Online` `ar-Online`
- A site opened inside BagLib: one Save button · `Site` `ar-Site`
- The small arrow: as text or as PDF · `SiteSave` `ar-SiteSave`
- After Save · `SiteSaved` `ar-SiteSaved`
- A download from the page: the message drops under Save · `SiteDownload` `ar-SiteDownload`
- The download is in the library · `SiteDownloaded` `ar-SiteDownloaded`

**Files and folders. Choose them and they are in**

- After choosing files · `Library` `ar-Library`
- After choosing a folder · `Folder` `ar-Folder`

**The Feed. The same Save button, in the reader and in the browser**

- Reader: Save in place of “Promote to Library” · `FeedReader` `ar-FeedReader`
- Reader: the same small menu · `FeedReaderSave` `ar-FeedReaderSave`
- Reader: the same message · `FeedReaderSaved` `ar-FeedReaderSaved`
- Integrated browser: one Save, not two · `FeedBrowser` `ar-FeedBrowser`
- Integrated browser: the same small menu · `FeedBrowserSave` `ar-FeedBrowserSave`
- Integrated browser: the same message · `FeedBrowserSaved` `ar-FeedBrowserSaved`

### Checked in the app

- Checked in the app · `Checked`
