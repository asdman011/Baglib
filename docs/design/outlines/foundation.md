# 01 · Foundation

<!-- Written by docs/design/tools/design.mjs. Do not edit by hand: answers go into designs.json, words into the design itself. -->

Colours, letters, buttons, windows, and the eight approved rules every screen follows.

- **State:** drawn; the rules are approved, the suggestions wait · Jira KEY-867
- **Design:** https://claude.ai/artifact/HS5FQF8jwqkuhnbBH7LfC2 (private to the user) · saved 2026-12-28, version 1798438157-af22
- **The app has changed since; not shown here yet:** main buttons are evergreen, Delete is deep red (KEY-948, Claude Code)
- **Pictures:** 38. A name in `this form` is a picture: `docs/design/previews/foundation/<name>.webp`. Its page is `docs/design/canvases/foundation/<name>.dc.html`, and online it is `<design>#artboard-<name>`.

## Suggestions

### FND-01 · The main button is white on white

Broken · Small work · **Repaired on 28 December 2026; the picture shows it before** · `fnd-01-now` `fnd-01-better` `ar-fnd-01-now` `ar-fnd-01-better`

- Now: The main button is white on white. Only an empty box shows.
- Change: Use the app’s own green button.
- Gain: You can find moved books again.

### FND-02 · The chosen tab is dark green on nearly black

Broken · Small work · **Repaired on 28 December 2026; the picture shows it before** · `fnd-02-now` `fnd-02-better` `ar-fnd-02-now` `ar-fnd-02-better`

- Now: The chosen tab is dark green on nearly black. Measured 1.9 to 1; words need 4.5.
- Change: The light green the app already has for words at night. 33 places in 13 windows.
- Gain: You see at once where you are.

### FND-05 · At night “Delete” is white on light red

Confusing · Small work · **Built on 29 December 2026 (KEY-948)** · `fnd-04-now` `fnd-04-better`

- Now: At night “Delete” is white on light red: 2.8 to 1, hard to read, and it glows.
- Change: A deep red with white words.
- Gain: The most dangerous button is the clearest.

### FND-08 · Review and the assistant have the same sparkles

Confusing · Small work · **Waiting for the user** · `fnd-07-now` `fnd-07-better`

- Now: Review and the assistant have the same sparkles.
- Change: Review gets a stack of cards.
- Gain: One glance is enough.

### FND-09 · Without internet this window says “Error invoking remote method…”, in English, also in the Arabic app

Confusing · Small work · **Waiting for the user** · `fnd-09-now` `fnd-09-better` `ar-fnd-09-now` `ar-fnd-09-better`

- Now: Without internet this window says “Error invoking remote method…”, in English, also in the Arabic app. Under it stands “No matching results”.
- Change: Say what happened, whether anything is lost, and what to do.
- Gain: You are never left with a riddle.

### FND-03 · Five screens have a heading of their own

Untidy · Medium work · **Waiting for the user** · `fnd-03-now` `fnd-03-better` `ar-fnd-03-now` `ar-fnd-03-better`

- Now: Five screens have a heading of their own: another letter, another size, another place. Your eye starts again on each.
- Change: The one bar you approved, with the choices these screens have now. In Statistics, “Simple”, “More statistics” and “Options” move behind the filter button.
- Gain: Every screen begins the same, and 40 to 140 more pixels for what you came for.

### FND-04 · The main button is dark green, bright green (1), orange (2), blue (3) or purple (4), with square, soft or round corners

Untidy · Medium work · **Built on 29 December 2026 (KEY-948)** · `fnd-04-now` `fnd-04-better`

- Now: The main button is dark green, bright green (1), orange (2), blue (3) or purple (4), with square, soft or round corners.
- Change: Evergreen everywhere, one shape. In a window with two actions the second is quiet.
- Gain: You always know which button moves you on.

### FND-06 · Eleven windows have 3 kinds of corners, 4 sizes of title, 2 kinds of letters, 4 sizes of the closing button (one of them framed), and 5 strengths of shade behind them

Untidy · Medium work · **Waiting for the user** · `fnd-06-now` `fnd-06-better`

- Now: Eleven windows have 3 kinds of corners, 4 sizes of title, 2 kinds of letters, 4 sizes of the closing button (one of them framed), and 5 strengths of shade behind them.
- Change: The window part the app already has: the name in Reem Kufi 18, one plain line, a closing button of 36 that is always in the same place.
- Gain: Closing never needs a look, and every window feels like BagLib.

### FND-07 · 961 places use letters under 12 pixels, mostly labels in windows

Untidy · Medium work · **Waiting for the user** · `fnd-07-now` `fnd-07-better`

- Now: 961 places use letters under 12 pixels, mostly labels in windows.
- Change: 12 is the smallest.
- Gain: Less leaning forward in long sessions.

### FND-10 · The app calls itself “Baglib” 162 times and “BagLib” 8 times in English

Untidy · Small work · **Your decision** · `fnd-09-now` `fnd-09-better` `ar-fnd-09-now` `ar-fnd-09-better`

- Now: The app calls itself “Baglib” 162 times and “BagLib” 8 times in English.
- Change: One spelling. Tell me which one is right.
- Gain: One name, one brand.

## Pages

### Overview

- Overview · `Main`

### Colours, letters, sizes

**The colours the app has now**

- Colours, light · `fnd-colours-light`
- Colours, dark · `fnd-colours-dark`

**Letters**

- Letters · `fnd-letters`

**Space, corners, shadows, icons**

- Space, corners, shadows, icons · `fnd-space`

### Parts and their states

**Drawn: change them here and every BETTER drawing follows the same rules**

- The parts, English, light · `fnd-parts` `ar-fnd-parts`

**Real: the app’s own sheet of parts, 28 December**

- Real: Buttons and chips · `fnd-real-parts` `ar-fnd-real-parts`
- Real: A window · `fnd-real-modal` `ar-fnd-real-modal`
- Real: Messages · `fnd-real-toast` `ar-fnd-real-toast`

### Approved rules

**What you have already approved**

- Approved rules · `fnd-rules`

### Where the app breaks them

**FND-01 · A button that cannot be seen**

- Now: Storage window, light · `fnd-01-now` `ar-fnd-01-now`
- Better: Storage window, light · `fnd-01-better` `ar-fnd-01-better`

**FND-02 in English, light: good as it is**

- Now: Web clipper, light · `fnd-02-now` `ar-fnd-02-now`
- Better: Web clipper, light, with the one window head · `fnd-02-better` `ar-fnd-02-better`

**FND-03 · Every screen begins the same way**

- Now: The tops of the screens · `fnd-03-now` `ar-fnd-03-now`
- Better: The one bar · `fnd-03-better` `ar-fnd-03-better`

**FND-04 · Six colours for one job**

- Now: Main buttons · `fnd-04-now`
- Better: Main buttons · `fnd-04-better`

**FND-06 · One head for every window**

- Now: The heads of eleven windows · `fnd-06-now`
- Better: The same eleven · `fnd-06-better`

**FND-07 and FND-08 · Small letters, two signs alike**

- Now: Small letters and the same sign twice · `fnd-07-now`
- Better: Nothing under 12, and each its own sign · `fnd-07-better`

**FND-09 and FND-10 · Words**

- Now: A message for programmers · `fnd-09-now` `ar-fnd-09-now`
- Better: A message for people · `fnd-09-better` `ar-fnd-09-better`
