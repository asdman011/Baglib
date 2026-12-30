# 16 · Statistics

<!-- Written by docs/design/tools/design.mjs. Do not edit by hand: answers go into designs.json, words into the design itself. -->

The simple view, more statistics, plans with an end date, and the reading window of the Library and Home.

- **State:** drawn; suggestions wait · Jira KEY-928
- **Design:** https://claude.ai/artifact/W6YmtPHJpdsjywR5oBjuzW (private to the user) · saved 2026-12-29, version 1798513552-6819
- **Pictures:** 93. A name in `this form` is a picture: `docs/design/previews/stats/<name>.webp`. Its page is `docs/design/canvases/stats/<name>.dc.html`, and online it is `<design>#artboard-<name>`.
- **Names:** `…-now` is the app as it is, `…-was` how it looked before a suggestion was built, `…-better` the drawn suggestion that is still open, `ar-…` the Arabic interface.
- **Not tried:** The page while it loads or when the figures cannot be read, years of real reading, a touch screen, everything with the keyboard alone

## Suggestions

### STA-01 · Pages are called books

Broken · Small work · **Recorded as a bug: KEY-929** · `sta-log-01-was` `sta-log-01-now` `sta-log-01-better` `ar-sta-log-01-was` `ar-sta-log-01-now` `ar-sta-log-01-better`

- Now: “1188 Books” and “261 / 540 Books” are pages. The Arabic says the same.
- Change: “261 of 540 pages”, “1,188 pages”.
- Gain: The figures are true.

### STA-02 · No list of the books you read

Confusing · Medium work · **Built on 29 December 2026 (KEY-964)** · `sta-adv-14-was` `sta-adv-14-now` `ar-sta-adv-14-was` `ar-sta-adv-14-now`

- How it was: A full ring says “Uncategorized 32”, and “Books read in each period: 21” counts days, not books. Which book took your time stands nowhere here, only in a second window that the Library opens.
- Now: The books with their time and their pages, in this place. The second window goes.
- Gain: One place for your reading, with one set of figures.

### STA-03 · One page, five screens long

Confusing · Large work · **Waiting for the user** · `sta-adv-11-now` `sta-adv-11-better` `ar-sta-adv-11-now` `ar-sta-adv-11-better`

- Now: Pace, memorising, reading, books, knowledge, study and Quran stand below each other. Each title stands twice, with a line such as “Current snapshot · independent of the selected range”. The choice Simple / More, the options and the row below it all decide what is shown.
- Change: Four places in the bar: Overview, Reading, Remembering, Plans. Each fits on one screen.
- Gain: You go to your question and see the answer.

### STA-04 · The bars have no measure

Confusing · Medium work · **Built on 29 December 2026 (KEY-961)** · `sta-sim-04-was` `sta-sim-04-now` `sta-sim-04-better` `ar-sta-sim-04-was` `ar-sta-sim-04-now` `ar-sta-sim-04-better`

- How it was: No bar says how much it is, or which days it stands for. “Total 362.8” names no unit: it is six hours. You learn the rest only by opening “Chart values as text”.
- Now: A scale of minutes, dates below, the day and its minutes when you point at a bar. Hours and minutes in words.
- Gain: The chart answers a question.

### STA-05 · The same success, told twice, in the words of specialists

Confusing · Medium work · **Waiting for the user** · `sta-cat-03-now` `sta-cat-03-better` `ar-sta-cat-03-now` `ar-sta-cat-03-better`

- Now: A ring says “Review recall success 90%”, a table says “True retention 90.3%”. Below stands a comparison of cards made with the assistant, with “FSRS stability” and “lapses”, also when there is no such card.
- Change: One sentence: you remembered 9 of 10 cards. Below it young and old cards, and your aim. The comparison goes.
- Gain: You understand it without a lesson.

### STA-07 · The empty page is a row of empty boxes

Confusing · Small work · **Built on 30 December 2026 (KEY-979)** · `sta-sim-01-was` `sta-sim-01-now` `ar-sta-sim-01-was` `ar-sta-sim-01-now`

- How it was: Four noughts, a chart frame with nothing in it, and the grey line “Your journey will appear here as you record activity”. Nothing says what to do.
- Now: One sentence, and a button that opens the book you read last.
- Gain: The first visit leads to a book.

### STA-08 · Plans hide in the statistics

Untidy · Medium work · **Waiting for the user** · `sta-cat-01-now` `sta-cat-01-better` `ar-sta-cat-01-now` `ar-sta-cat-01-better`

- Now: What you do today, such as learning lines of a poem, stands between the charts. Finished plans stay among the running ones. “73.8 pages a day”, “0.1 steps a day”.
- Change: A place of its own: what each day asks of you, in whole pages, and one step a week. Finished plans are folded up.
- Gain: You see what to do today.

### STA-09 · A row of boxes for a simple question

Untidy · Small work · **Built on 30 December 2026 (KEY-979)** · `sta-pace-01-was` `sta-pace-01-now` `ar-sta-pace-01-was` `ar-sta-pace-01-now`

- How it was: The kind first, then a long pull-down list without a search, then two dates in American order. It does not say how much a day that will be before you save.
- Now: Find it by its name, choose a week, a month or a day, and read “seven pages a day” at once.
- Gain: You choose an end that you can keep.

### STA-10 · The assistant’s button covers “Show more statistics”

Untidy · Small work · **Built on 30 December 2026 (KEY-979)** · `sta-min-02-was` `sta-min-02-now` `ar-sta-min-02-was` `ar-sta-min-02-now`

- How it was: In a small window the round button lies on half of it.
- Now: The page leaves room at its side.
- Gain: Every button can be pressed.

### STA-06 · Figures with nothing to compare them with

Idea · Medium work · **Waiting for the user** · `sta-sim-04-was` `sta-sim-04-now` `sta-sim-04-better` `ar-sta-sim-04-was` `ar-sta-sim-04-now` `ar-sta-sim-04-better`

- Now: 207 pages: is that much for you?
- Change: One small line below each figure: more or less than the month before. Only said when you did as well or better.
- Gain: You see that you grow, without being told off.

## Scenarios

### The simple view

- **Before anything is read** · `sta-sim-01-was` `sta-sim-01-now` `ar-sta-sim-01-was` `ar-sta-sim-01-now` · STA-07
- **A month** · `sta-sim-04-was` `sta-sim-04-now` `sta-sim-04-better` `ar-sta-sim-04-was` `ar-sta-sim-04-now` `ar-sta-sim-04-better` · STA-04, STA-06
  - Four short facts, two charts: this is the right amount.
- **A week** · `sta-sim-06-was` `sta-sim-06-now` `ar-sta-sim-06-was` `ar-sta-sim-06-now` · STA-04
  - STA-04 here: A scale of minutes, dates below, the day and its minutes when you point at a bar. Hours and minutes in words. Gain: The chart answers a question. How it was: Seven bars, but not which day is which.
- **A year** · `sta-sim-05-was` `sta-sim-05-now` `ar-sta-sim-05-was` `ar-sta-sim-05-now` · STA-04
  - STA-04 here: A scale of minutes, dates below, the day and its minutes when you point at a bar. Hours and minutes in words. Gain: The chart answers a question. How it was: “Total 2,038.1” are 33 hours and 58 minutes.
- **The figures as text** · `sta-txt-01-was` `sta-txt-01-now` `ar-sta-txt-01-was` `ar-sta-txt-01-now` · STA-04
  - Every chart can also be read as words. That helps those who cannot see it.
  - STA-04 here: A scale of minutes, dates below, the day and its minutes when you point at a bar. Hours and minutes in words. Gain: The chart answers a question. How it was: The dates are the first day of each bar, which nothing says.

### More statistics

- **The whole page** · `sta-adv-11-now` `sta-adv-11-better` `ar-sta-adv-11-now` `ar-sta-adv-11-better` · STA-03
- **Reading** · `sta-adv-13-was` `sta-adv-13-now` `ar-sta-adv-13-was` `ar-sta-adv-13-now` · STA-03, STA-04
  - STA-03 here: “Recorded reading events and distinct pages per day” and “independent of the selected range” are words of a programmer. And the pages above do follow the range.
  - STA-04 here: A scale of minutes, dates below, the day and its minutes when you point at a bar. Hours and minutes in words. Gain: The chart answers a question. How it was: The calendar of a month is a small stamp in a wide box.
- **Books** · `sta-adv-14-was` `sta-adv-14-now` `ar-sta-adv-14-was` `ar-sta-adv-14-now` · STA-03, STA-02
  - STA-03 here: “3 completed” above, “Total 0” below: one counts always, the other only this month.
- **Knowledge** · `sta-adv-15-was` `sta-adv-15-now` `ar-sta-adv-15-was` `ar-sta-adv-15-now` · STA-04
  - STA-04 here: A scale of minutes, dates below, the day and its minutes when you point at a bar. Hours and minutes in words. Gain: The chart answers a question. How it was: Three cards in a month as three huge blocks. A sentence says it better.
- **Recall, further down** · `sta-cat-03-now` `sta-cat-03-better` `ar-sta-cat-03-now` `ar-sta-cat-03-better` · STA-05
- **Pathways** · `sta-adv-16-now` `ar-sta-adv-16-now` · STA-03
  - STA-03 here: The title is “Study journeys” here and “Pathways” everywhere else. “Exam countdown · No exam date set” helps nobody.
  - Each pathway with its steps.
- **The Quran** · `sta-adv-17-now` `ar-sta-adv-17-now` · STA-03
  - STA-03 here: “No independent memorized ayah register is available” tells of something BagLib does not have.
  - The pages of your wird, day by day.
- **Only knowledge** · `sta-cat-02-now` `ar-sta-cat-02-now`
  - The row at the top shortens the page to one subject.
- **Only reading, for a year** · `sta-cat-04-now` `ar-sta-cat-04-now`
  - A year of days at one look: the best picture of the page.

### Plans

- **End dates** · `sta-cat-01-now` `sta-cat-01-better` `ar-sta-cat-01-now` `ar-sta-cat-01-better` · STA-08
  - The bar shows what is done, the small line where you should be. Behind, on track and ahead have words, not only colours.
- **Learning by heart** · `sta-adv-12-now` `ar-sta-adv-12-now` · STA-08
  - STA-08 here: Two lines of theory stand above them each time.
  - Three buttons: again, again, new. They open the poem at the right lines.
- **A new end date** · `sta-pace-01-was` `sta-pace-01-now` `ar-sta-pace-01-was` `ar-sta-pace-01-now` · STA-09

### The reading window

- **Opened from the Library or Home** · `sta-log-01-was` `sta-log-01-now` `sta-log-01-better` `ar-sta-log-01-was` `ar-sta-log-01-now` `ar-sta-log-01-better` · STA-01, STA-02
  - STA-02 here: The books with their time and their pages, in this place. The second window goes. Gain: One place for your reading, with one set of figures. How it was: A second page of statistics, with its own colours and its own figures: “Longest reading streak”, speed and the list of books are only here. The drawing puts them into the page itself.
- **Further down** · `sta-log-02-now` `ar-sta-log-02-now`
  - The time for each book: worth keeping.

### Options and sizes

- **What is shown** · `sta-opt-01-now` `ar-sta-opt-01-now` · STA-03
  - STA-03 here: Seven switches, needed because the page is so long. With four places they are not needed.
- **Everything hidden** · `sta-opt-02-now` `ar-sta-opt-02-now`
  - Says so, and how to get it back.
- **The menu** · `sta-more-01-now` `ar-sta-more-01-now`
  - One line, as on every screen.
- **The smallest window** · `sta-min-01-now` `ar-sta-min-01-now`
  - Everything fits.
- **At its foot** · `sta-min-02-was` `sta-min-02-now` `ar-sta-min-02-was` `ar-sta-min-02-now` · STA-10
- **More statistics** · `sta-min-03-now` `ar-sta-min-03-now`
  - Two columns still work.
- **Further down** · `sta-min-04-now` `ar-sta-min-04-now`
  - Readable.
- **A large screen** · `sta-hd-01-now` `ar-sta-hd-01-now`
  - More of the page at once.
- **The simple view** · `sta-hd-02-now` `ar-sta-hd-02-now`
  - Calm.
- **In the other theme** · `sta-theme-01-now` `ar-sta-theme-01-now`
  - Everything can be read.
- **The charts** · `sta-theme-02-now` `ar-sta-theme-02-now`
  - The bars stand out in both.

## Other pages

### Overview

- Overview · `Main`
