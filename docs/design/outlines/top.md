# 04 · Top bar, tabs and menus

<!-- Written by docs/design/tools/design.mjs. Do not edit by hand: answers go into designs.json, words into the design itself. -->

The list of all places, tabs, messages, the assistant, small windows.

- **State:** drawn; suggestions wait · Jira KEY-867
- **Design:** https://claude.ai/artifact/RUNwdGsD8wLeoJrppEBDBh (private to the user) · saved 2026-12-28, version 1798438153-1f11
- **The app has changed since; not shown here yet:** TOP-01, TOP-02 and TOP-03 are repaired (28 December 2026); the pictures still show the app before it
- **Pictures:** 93. A name in `this form` is a picture: `docs/design/previews/top/<name>.webp`. Its page is `docs/design/canvases/top/<name>.dc.html`, and online it is `<design>#artboard-<name>`.
- **Names:** `…-now` is the app as it is, `…-better` the drawn suggestion, `ar-…` the Arabic interface.
- **Not tried:** A real answer from an AI, dragging a tab out of the window or onto another.

## Suggestions

### TOP-01 · After a new tab, the menu of the earlier tab acts on both, and Close closes both

Broken · Small work · **Repaired on 28 December 2026; the picture shows it before** · `top-tab-04-now` `top-tab-04-better` `ar-top-tab-04-now` `ar-top-tab-04-better`

- Now: You open a new tab, then right-click the earlier one. The menu says “Tabs: 2”, although you chose none. “Close tabs (2)” closes the new tab too.
- Change: The menu acts on the tab you point at. It acts on several only if you chose several.
- Gain: You never lose a tab you did not mean.

### TOP-02 · The words on “Create group” and on “Create” for a new list cannot be seen in the light theme

Broken · Small work · **Repaired on 28 December 2026; the picture shows it before** · `top-tab-05-now` `top-tab-05-better` `ar-top-tab-05-now` `ar-top-tab-05-better`

- Now: The main button is a dark green bar without words. The words are there, in nearly the same green.
- Change: White words on green, as on every other main button.
- Gain: You see what the button does.

### TOP-03 · Without an AI the assistant says “the model is busy” and names a Google model

Broken · Small work · **Repaired on 28 December 2026; the picture shows it before** · `top-ai-02-now` `top-ai-02-better` `ar-top-ai-02-now` `ar-top-ai-02-better`

- Now: No AI is set up. Still the assistant says that the model is busy and names one of Google’s. Below it stands “Runs on this computer”. Trying again never helps.
- Change: It says that no AI is set up yet and offers the two ways, with what each means for your privacy.
- Gain: A new user knows what to do and does not wait for nothing.

### TOP-04 · Before you type, the search shows four keyboard shortcuts first

Confusing · Small work · **Waiting for the user** · `top-find-01-now` `top-find-01-better` `ar-top-find-01-now` `ar-top-find-01-better`

- Now: The first four lines are keyboard shortcuts under the name “Reader shortcuts”, one with the Arabic letter لا as a key.
- Change: First where you were last, then what you can make, then the places. The shortcuts are one line at the end.
- Gain: Ctrl+K and Enter bring you back to your book.

### TOP-05 · Searching “quran” shows four settings first and the Quran itself fifth

Confusing · Small work · **Waiting for the user** · `top-find-02-now` `top-find-02-better` `ar-top-find-02-now` `ar-top-find-02-better`

- Now: Four settings stand first. The Quran itself comes fifth, under “Commands”.
- Change: A place with exactly this name stands first and says where you left off. Then texts, then settings.
- Gain: You type a word, press Enter, and you are there.

### TOP-08 · Messages are sorted by kind, so an old finished task stands above the newest message

Confusing · Medium work · **Waiting for the user** · `top-msg-02-now` `top-msg-02-better` `ar-top-msg-02-now` `ar-top-msg-02-better`

- Now: A task finished five hours ago stands first, with two buttons that cannot be pressed. The prayer that came 12 minutes ago stands below it. Each message has a heavy green button.
- Change: The newest stands first, under “Today” and “Yesterday”. Finished ones become one quiet line. Only messages you can act on have buttons, and the buttons say what they do.
- Gain: One look tells you what is new.

### TOP-09 · In the study tools the same long sentence stands twice and the field does not say what to write

Confusing · Small work · **Waiting for the user** · `top-ai-05-now` `top-ai-05-better` `ar-top-ai-05-now` `ar-top-ai-05-better`

- Now: The long sentence under the title stands again inside the field for your question. All tasks are grey and nothing says why.
- Change: Two numbered steps: choose sources, then a task or a question. The field gives an example.
- Gain: You see where to begin.

### TOP-10 · In full screen the bar is gone and nothing says how to get it back

Confusing · Small work · **Waiting for the user** · `top-size-04-now` `top-size-04-better` `ar-top-size-04-now` `ar-top-size-04-better`

- Now: The whole bar disappears. Nothing says that it comes back at the top edge.
- Change: One line for a few seconds, the first three times.
- Gain: Nobody feels locked in.

### TOP-06 · In the list of all places two places stand alone on a row, and one name stands twice

Untidy · Small work · **Waiting for the user** · `top-place-02-now` `top-place-02-better` `ar-top-place-02-now` `ar-top-place-02-better`

- Now: Statistics and Lectures each stand alone on a row. “Islamic Studies” is the name of a group and of a place in it. “Al-Bayan (Literature)” needs two lines.
- Change: Four places side by side, one row for each group, and group names that are not names of places. All places and their colours stay.
- Gain: You find a place at a glance, and the list is shorter.

### TOP-07 · Some lines of the tab menu have no picture, so the words do not line up

Untidy · Small work · **Waiting for the user** · `top-tab-04-now` `top-tab-04-better` `ar-top-tab-04-now` `ar-top-tab-04-better`

- Now: “Duplicate” and “Close other tabs” have no picture before them. Their words begin further out than the rest.
- Change: Every line has one, in three groups: this tab, keep it, close.
- Gain: The eye runs down one edge.

## Scenarios

### Places

- **The bar at rest** · `top-place-01-now` `ar-top-place-01-now`
  - Quiet and short: the list of all places, five pinned places, one search, and at the end tabs, full screen, language and theme. The place you are in is marked.
- **The list of all places** · `top-place-02-now` `top-place-02-better` `ar-top-place-02-now` `ar-top-place-02-better` · TOP-06
- **Point at a place** · `top-place-06-now` `ar-top-place-06-now`
  - Only then the pin and, for the Quran and the Sunnah, their own search appear.
- **Make something new** · `top-place-03-now` `ar-top-place-03-now`
  - Six things to make, from every screen: books, a paper book, a note, a card, a task, a research space.
- **Pin a place** · `top-place-05-now` `ar-top-place-05-now`
  - One press, and the place stands in the bar at once. When the bar is full, the pin says so.
- **Right-click a pinned place** · `top-place-04-now` `ar-top-place-04-now`
  - Move it earlier or later, or take it out.
- **Change the language** · `top-place-07-now` `ar-top-place-07-now`
  - The whole app turns around at once, without a restart. Your open tabs stay.

### Tabs

- **Show the tabs** · `top-tab-01-now` `ar-top-tab-01-now`
  - The row of tabs can be always there, or come only when you move to the top edge.
- **Open a new tab** · `top-tab-02-now` `ar-top-tab-02-now`
  - A new tab starts with Home.
- **Point at the plus** · `top-tab-03-now` `ar-top-tab-03-now`
  - A short list appears by itself: the places you use most and the books you had open last.
- **Right-click a tab** · `top-tab-04-now` `top-tab-04-better` `ar-top-tab-04-now` `ar-top-tab-04-better` · TOP-01, TOP-07
- **Make a group of tabs** · `top-tab-05-now` `top-tab-05-better` `ar-top-tab-05-now` `ar-top-tab-05-better` · TOP-02
  - Eight colours, and a group can be folded up.
- **Save tabs as a list** · `top-tab-06-now` `top-tab-06-better` `ar-top-tab-06-now` `ar-top-tab-06-better` · TOP-02
  - TOP-02 here: The same button without words.
- **Two places side by side** · `top-tab-07-now` `ar-top-tab-07-now`
  - Two places share the window. The line between them can be moved, and each keeps its own bar.
- **Go back several steps** · `top-tab-08-now` `ar-top-tab-08-now`
  - Right-click or hold the arrow to see where you were in this tab.
- **Bring back a closed tab** · `top-tab-10-now` `ar-top-tab-10-now` · TOP-01
  - Ctrl+Shift+T brings the last closed tab back with its history.
  - TOP-01 here: Afterwards two tabs count as chosen here too.
- **Move a tab to its own window** · `top-tab-11-now` `ar-top-tab-11-now`
  - The tab opens in a second window with the same bar. Dragging it out of the row was not tried.
- **Ten tabs** · `top-tab-09-now` `ar-top-tab-09-now`
  - Ten tabs still show their names. With more the row scrolls.

### Messages

- **No messages** · `top-msg-01-now` `ar-top-msg-01-now`
  - One calm sentence, the quiet mode, and the way to the settings.
- **Several messages** · `top-msg-02-now` `top-msg-02-better` `ar-top-msg-02-now` `ar-top-msg-02-better` · TOP-08

### The assistant

- **Open the assistant** · `top-ai-01-now` `ar-top-ai-01-now` · FND-07
  - Opens beside your work and does not cover the whole screen. “Hints only” says how far it helps.
  - FND-07 here: The three lines at the bottom are written in very small letters.
- **Ask before an AI is set up** · `top-ai-02-now` `top-ai-02-better` `ar-top-ai-02-now` `ar-top-ai-02-better` · TOP-03
- **Make it larger** · `top-ai-03-now` `ar-top-ai-03-now`
  - One press gives the conversation the full height, one more brings it back.
- **Add a source** · `top-ai-04-now` `ar-top-ai-04-now`
  - Books, notes, ayahs and hadiths in one list with a search.
- **The study tools** · `top-ai-05-now` `top-ai-05-better` `ar-top-ai-05-now` `ar-top-ai-05-better` · TOP-09
- **Hide its button** · `top-ai-06-now` `ar-top-ai-06-now`
  - Right-click hides the round button. It can be shown again in the settings.

### Search and small windows

- **Search everything, before you type** · `top-find-01-now` `top-find-01-better` `ar-top-find-01-now` `ar-top-find-01-better` · TOP-04
- **Search for “quran”** · `top-find-02-now` `top-find-02-better` `ar-top-find-02-now` `ar-top-find-02-better` · TOP-05
- **Look up a word** · `top-find-03-now` `ar-top-find-03-now` · FND-04
  - Opens over the page you are on and keeps your last words. This profile has no dictionaries yet, and the window offers to add them.
  - FND-04 here: The blue “Close” is one of the five colours of main buttons.
- **The search in its own window** · `top-win-01-now` `ar-top-win-01-now`
  - A small window that stays above your other programs, for copying while you write.
- **The settings in their own window** · `top-win-02-now` `ar-top-win-02-now`
  - Stays open beside your work, so you see what a setting changes. The settings have an area of their own.

### Sizes

- **A small window** · `top-size-01-now` `ar-top-size-01-now`
  - The names of the pinned places give way to their pictures. Nothing is cut off.
- **The smallest window** · `top-size-02-now` `ar-top-size-02-now`
  - Everything stays reachable.
- **The smallest window with ten tabs** · `top-size-03-now` `ar-top-size-03-now`
  - The row of tabs scrolls, and the open tab stays in view.
- **Full screen** · `top-size-04-now` `top-size-04-better` `ar-top-size-04-now` `ar-top-size-04-better` · TOP-10
- **Full screen, at the top edge** · `top-size-05-now` `ar-top-size-05-now`
  - The bar and the tabs slide in over the page and leave again by themselves.

## Other pages

### Overview

- Overview · `Main`
