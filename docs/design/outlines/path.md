# 14 · Pathways

<!-- Written by docs/design/tools/design.mjs. Do not edit by hand: answers go into designs.json, words into the design itself. -->

A plan with its books, lectures and tasks; the sources stand beside the plan; and the same screens checked in the app.

- **State:** approved and built; new suggestions wait · Jira KEY-926
- **Design:** https://claude.ai/artifact/35JVCrjHrZYZhsCQUwDa4R (private to the user) · saved 2026-12-28, version 1798490479-4156
- **Right here, but not in the artifact online yet:** KEY-965
- **Pictures:** 228. A name in `this form` is a picture: `docs/design/previews/path/<name>.webp`. Its page is `docs/design/canvases/path/<name>.dc.html`, and online it is `<design>#artboard-<name>`.
- **Names:** `…-now` is the app as it is, `…-was` how it looked before a suggestion was built, `…-better` the drawn suggestion that is still open, `ar-…` the Arabic interface.
- **Not tried:** The draft plan by an AI, an organisation account, writing files, choosing a picture, a touch screen, Coursera with an account (tried earlier)

## Suggestions

### PTH-01 · A pathway cannot get another name

Confusing · Small work · **Built on 29 December 2026 (KEY-965)** · `chk-one-05-was` `chk-one-05-now` `ar-chk-one-05-was` `ar-chk-one-05-now`

- How it was: A spelling mistake or a changed plan stays for ever: neither here nor on the card can the name be changed. A stage can be renamed.
- Now: A pencil beside the name, and “Rename” in this menu.
- Gain: A small correction no longer means beginning again.

### PTH-02 · Without internet there is only a white page

Confusing · Small work · **Built on 30 December 2026 (KEY-971)** · `chk-cour-01-was` `chk-cour-01-now` `ar-chk-cour-01-was` `ar-chk-cour-01-now`

- How it was: Nothing says what is wrong. “Sync progress” then answers “Please sign in first”, which is not the reason.
- Now: A calm message: Coursera cannot be reached, your notes are still here, “Try again”.
- Gain: You know that it is the internet and not BagLib.

### PTH-03 · Two windows for the same exam

Confusing · Medium work · **Built on 29 December 2026 (KEY-956)** · `chk-exam-03-was` `chk-exam-03-now` `ar-chk-exam-03-was` `ar-chk-exam-03-now`

- How it was: The older one, “Exam Date & Adaptive Re-planning”, asks for minutes of each day, has blue buttons, a date in small typewriter letters and two buttons that save. What you change here also changes the other window.
- Now: One window. The only thing the old one had alone, the plan day by day, folds out below the sentence “It fits”.
- Gain: One place, one answer.

### PTH-04 · Deleting has no way back

Confusing · Medium work · **Built on 29 December 2026 (KEY-956)** · `chk-del-02-was` `chk-del-02-now` `ar-chk-del-02-was` `ar-chk-del-02-now`

- How it was: A step is gone at once; the message says only “Item removed.” For a stage or a whole pathway a grey window of the system asks. After deleting a pathway all its steps stay behind as loose tasks in “Tasks”.
- Now: The message names the step and offers “Undo”, for steps, stages and pathways. The steps of a deleted pathway leave “Tasks” with it.
- Gain: A slip costs nothing, and no traces remain.

### PTH-05 · Changing a stage or a step is hidden behind the right button

Confusing · Small work · **Built on 29 December 2026 (KEY-965)** · `chk-stage-01-was` `chk-stage-01-now` `ar-chk-stage-01-was` `ar-chk-stage-01-now`

- How it was: Renaming, moving, “opens after” and deleting come only with the right button of the mouse. Nothing on the page hints at it.
- Now: Three points at the end of each stage and each step, faint until the mouse is near. Stages can also be moved.
- Gain: You find by looking what you can do.

### PTH-09 · After the exam nothing changes

Confusing · Small work · **Built on 29 December 2026 (KEY-965)** · `chk-late-02-was` `chk-late-02-now` `ar-chk-late-02-was` `ar-chk-late-02-now`

- How it was: “The date has passed” stands in small letters, and BagLib goes on asking for the next pages as if the exam were still to come.
- Now: One question: a new date, go on without one, or is the pathway finished?
- Gain: An old plan does not lie about for ever.

### PTH-12 · What you search for appears below the edge

Confusing · Small work · **Built on 29 December 2026 (KEY-965)** · `chk-all-05-was` `chk-all-05-now` `ar-chk-all-05-was` `ar-chk-all-05-now`

- How it was: You write “algebra” at the top, and nothing seems to happen: the large card of another pathway and “Coming up” stay. The result is far below. When nothing is found, the page looks the same too.
- Now: While you search, only what fits is shown, directly under the field, with the word marked.
- Gain: You see at once whether it was found.

### PTH-13 · What you search for is cut off in the small window

Confusing · Small work · **Built on 29 December 2026 (KEY-965)** · `chk-step-08-was` `chk-step-08-now` `ar-chk-step-08-was` `ar-chk-step-08-now`

- How it was: The window stays as low as before. Under the field there is room for half a line, so “No matching results” is cut, and a list of results can only be read line by line. Nothing says that an ayah is found by its number.
- Now: The window grows, and shows notes, hadiths and a hint for ayahs below the field.
- Gain: You can choose, instead of guessing.

### PTH-06 · “Account and import” opens a grey block below the edge

Untidy · Medium work · **Waiting for the user** · `chk-cour-03-now` `chk-cour-03-better` `ar-chk-cour-03-now` `ar-chk-cour-03-better`

- Now: After pressing you see no change: a closed section appears under the cards. Open it, and the same courses stand there again, between long explanations and fields for organisations.
- Change: A window with three lines: your account, bring in the progress, from a file. What is only for organisations stays folded.
- Gain: One press shows what you asked for.

### PTH-07 · “Create pathway” slips out of sight

Untidy · Small work · **Built on 30 December 2026 (KEY-971)** · `chk-new-03-was` `chk-new-03-now` `ar-chk-new-03-was` `ar-chk-new-03-now`

- How it was: As soon as you write your own plan, take a ready one or choose a date, the window becomes longer than the screen and its button lies below the edge. Nothing shows that you have to scroll.
- Now: The button keeps its place at the foot of the window. Only the middle scrolls. Beside it stands what will be made: “2 stages, 3 steps”.
- Gain: You always see how to finish.

### PTH-08 · The name of an Arabic book stands far from its step

Untidy · Small work · **Built on 30 December 2026 (KEY-971)** · `chk-one-01-was` `chk-one-01-now` `ar-chk-one-01-was` `ar-chk-one-01-now`

- How it was: In the English interface “الورقات” flies to the other side of the line, away from “Consensus and analogy”. In the Arabic interface English names do the same.
- Now: The name of the source stands directly under the step, in every language.
- Gain: You read step and book as one thing.

### PTH-11 · Fourteen things in one bar

Untidy · Small work · **Built on 30 December 2026 (KEY-971)** · `chk-cour-01-was` `chk-cour-01-now` `ar-chk-cour-01-was` `ar-chk-cour-01-now`

- How it was: The address stands there twice, and seven buttons follow. At the lower edge runs a grey line about passwords that nobody reads.
- Now: Back, reload, the address once, “What is left”, “Note”. The rest is behind the three points. The line about passwords moves to the window of your account.
- Gain: More of the course, less of BagLib.

### PTH-10 · An empty pathway speaks of a template, but offers none

Idea · Small work · **Built on 30 December 2026 (KEY-973)** · `chk-new-08-was` `chk-new-08-now` `ar-chk-new-08-was` `ar-chk-new-08-now`

- How it was: “Add a step below, or create a new pathway from a template.” For a plan you would have to delete this pathway and begin again.
- Now: Three ways to begin, here on the page: a first step, a ready plan, or an outline.
- Gain: A pathway made in a hurry can still get a plan.

## Scenarios

### Your pathways

- **Nothing here yet** · `chk-all-00-now` `ar-chk-all-00-now`
  - One button and one card. Clear.
- **The list** · `chk-all-01-now` `ar-chk-all-01-now`
  - As you approved it: the pathway that matters now stands on top with one button, and what comes next below it.
- **All of them** · `chk-all-02-now` `ar-chk-all-02-now`
  - Each card says the next step and the days that are left.
- **Only research** · `chk-all-04-now` `ar-chk-all-04-now`
  - Two presses, nothing more.
- **Searching** · `chk-all-05-was` `chk-all-05-now` `ar-chk-all-05-was` `ar-chk-all-05-now` · PTH-12
- **Nothing found** · `chk-all-06-was` `chk-all-06-now` `ar-chk-all-06-was` `ar-chk-all-06-now` · PTH-12
  - PTH-12 here: While you search, only what fits is shown, directly under the field, with the word marked. Gain: You see at once whether it was found. How it was: “No pathway matches this search” stands at the lower edge, under another pathway.
- **The menu of a card** · `chk-all-07-now` `ar-chk-all-07-now`
  - Two lines.

### A new pathway

- **The window** · `chk-new-01-now` `ar-chk-new-01-now`
  - Short, and only the name is needed. As you approved it.
- **With a ready plan** · `chk-new-02-was` `chk-new-02-now` `ar-chk-new-02-was` `ar-chk-new-02-now` · PTH-07
  - PTH-07 here: The button keeps its place at the foot of the window. Only the middle scrolls. Beside it stands what will be made: “2 stages, 3 steps”. Gain: You always see how to finish. How it was: The button “Create pathway” is cut off at the lower edge.
- **With your own outline** · `chk-new-03-was` `chk-new-03-now` `ar-chk-new-03-was` `ar-chk-new-03-now` · PTH-07
- **The rest of it** · `chk-new-10-now` `ar-chk-new-10-now`
  - After scrolling everything is there.
- **With a draft by the assistant** · `chk-new-04-now` `ar-chk-new-04-now`
  - One field. Without a key the button stays off.
- **A date** · `chk-new-05-now` `ar-chk-new-05-now`
  - Four quick choices, or a day of your own.
- **Material from the library** · `chk-new-06-now` `ar-chk-new-06-now`
  - Covers, a search and four kinds. The number of chosen books stands on the button.
- **Two books and a month** · `chk-new-07-now` `ar-chk-new-07-now` · PTH-07
  - The Hijri date stands beside the other one.
  - PTH-07 here: The button keeps its place at the foot of the window. Only the middle scrolls. Beside it stands what will be made: “2 stages, 3 steps”. Gain: You always see how to finish. How it was: Again without its button.
- **New material** · `chk-new-09-now` `ar-chk-new-09-now`
  - The same window as in the Library.
- **It is made** · `chk-new-08-was` `chk-new-08-now` `ar-chk-new-08-was` `ar-chk-new-08-now` · PTH-10

### One pathway

- **The page** · `chk-one-01-was` `chk-one-01-now` `ar-chk-one-01-was` `ar-chk-one-01-now` · PTH-08
  - As you approved it: what comes next in green, the stages below, and the books of this step beside it.
- **The stage you are in** · `chk-one-02-was` `chk-one-02-now` `ar-chk-one-02-was` `ar-chk-one-02-now` · PTH-08
  - PTH-08 here: The name of the source stands directly under the step, in every language. Gain: You read step and book as one thing. How it was: The same in the list of steps.
- **A stage that is closed** · `chk-one-03-now` `ar-chk-one-03-now`
  - It says what opens it.
- **The end of the page** · `chk-one-04-now` `ar-chk-one-04-now`
  - Everything else in the order of the stages.
- **More** · `chk-one-05-was` `chk-one-05-now` `ar-chk-one-05-was` `ar-chk-one-05-now` · PTH-01, PTH-03
  - PTH-03 here: One window. The only thing the old one had alone, the plan day by day, folds out below the sentence “It fits”. Gain: One place, one answer. How it was: “Exam & Re-plan” stands directly under the button “Exam & schedule” and opens another window for the same date.
- **Another name** · `chk-one-09-now` `ar-chk-one-09-now`
  - In its place, with the pencil beside the name or “Rename” in the menu. An empty name is refused.
- **Saved as a template** · `chk-one-06-now` `ar-chk-one-06-now`
  - One line, and it can be chosen for the next pathway.
- **After “Mark as done”** · `chk-one-08-now` `ar-chk-one-08-now`
  - The next step takes its place at once.
- **A finished pathway** · `chk-one-07-now` `ar-chk-one-07-now`
  - “Every step is complete.” Calm, without confetti.
- **A research project** · `chk-res-01-now` `ar-chk-res-01-now`
  - With its question on top. A good difference to a curriculum.
- **Changing the question** · `chk-res-02-now` `ar-chk-res-02-now`
  - In its place, without a window.

### Steps

- **The menu of a step** · `chk-step-01-was` `chk-step-01-now` `ar-chk-step-01-was` `ar-chk-step-01-now` · PTH-05
  - All that you need.
  - PTH-05 here: Three points at the end of each stage and each step, faint until the mouse is near. Stages can also be moved. Gain: You find by looking what you can do. How it was: It comes only with the right button of the mouse.
- **One step** · `chk-step-02-now` `ar-chk-step-02-now`
  - Its material and one button.
- **Adding a source** · `chk-step-03-now` `ar-chk-step-03-now`
  - Three clear kinds.
- **From the library** · `chk-step-04-now` `ar-chk-step-04-now`
  - The books of this pathway stand first.
- **A lecture** · `chk-step-05-now` `ar-chk-step-05-now`
  - All of it, or from one minute to another.
- **From one minute to another** · `chk-step-07-now` `ar-chk-step-07-now`
  - Two fields.
- **Two books in a step** · `chk-step-06-now` `ar-chk-step-06-now`
  - Each with its own pages, or whole chapters.
- **A note, an ayah or a hadith** · `chk-step-08-was` `chk-step-08-now` `ar-chk-step-08-was` `ar-chk-step-08-now` · PTH-13
- **What is done already** · `chk-step-09-now` `ar-chk-step-09-now`
  - A finished stage unfolds with one press.
- **A new step** · `chk-step-10-now` `ar-chk-step-10-now`
  - In its place: write, Enter, and the next one.
- **A new stage** · `chk-step-11-now` `ar-chk-step-11-now`
  - The same way, at the end of the page.

### Stages

- **The menu of a stage** · `chk-stage-01-was` `chk-stage-01-now` `ar-chk-stage-01-was` `ar-chk-stage-01-now` · PTH-05
- **What must be done before** · `chk-stage-02-now` `ar-chk-stage-02-now`
  - Boxes with the other stages. It cannot be made to wait for itself.
- **Another name** · `chk-stage-03-now` `ar-chk-stage-03-now`
  - In its place.
- **Removing a step** · `chk-del-02-was` `chk-del-02-now` `ar-chk-del-02-was` `ar-chk-del-02-now` · PTH-04
- **Deleting a stage** · `chk-del-01-now` `ar-chk-del-01-now` · PTH-04
  - PTH-04 here: The message names the step and offers “Undo”, for steps, stages and pathways. The steps of a deleted pathway leave “Tasks” with it. Gain: A slip costs nothing, and no traces remain. How it was: The question comes in a grey window of the system, which cannot be photographed. The picture shows the page behind it.

### Sources

- **Adding** · `chk-src-01-now` `ar-chk-src-01-now`
  - The same three kinds as in a step.
- **Order and choice** · `chk-src-02-now` `ar-chk-src-02-now`
  - Two small lists.
- **Folded away** · `chk-src-03-now` `ar-chk-src-03-now`
  - As you approved it: a narrow edge, and the books beside their stages.
- **The menu of a source** · `chk-src-04-now` `ar-chk-src-04-now`
  - Six lines.
- **A book without a file** · `chk-src-05-now` `ar-chk-src-05-now`
  - BagLib says so and offers to add the file.

### Exam and time

- **Exam & schedule** · `chk-exam-01-now` `ar-chk-exam-01-now`
  - Says at once whether it fits: “6 steps over 34 of your study days”. Very good.
- **Its earlier exams** · `chk-exam-02-now` `ar-chk-exam-02-now`
  - Added below the date.
- **Exam & Re-plan** · `chk-exam-03-was` `chk-exam-03-now` `ar-chk-exam-03-was` `ar-chk-exam-03-now` · PTH-03
- **Its plan** · `chk-exam-04-now` `ar-chk-exam-04-now`
  - The list of days is useful. It is the part to keep.
- **The deadline of a research** · `chk-res-03-now` `ar-chk-res-03-now`
  - The same window, called “Deadline”.
- **The exam is tomorrow** · `chk-late-01-now` `ar-chk-late-01-now`
  - It says so in one line.
- **Finished after its exam** · `chk-late-03-now` `ar-chk-late-03-now`
  - It no longer stands on top.
- **The exam has passed** · `chk-late-02-was` `chk-late-02-now` `ar-chk-late-02-was` `ar-chk-late-02-now` · PTH-09
- **In the list** · `chk-late-03-now` `ar-chk-late-03-now`
  - It no longer stands on top.

### Online courses

- **Coursera without internet** · `chk-cour-01-was` `chk-cour-01-now` `ar-chk-cour-01-was` `ar-chk-cour-01-now` · PTH-02, PTH-11
- **Your courses in the list** · `chk-cour-02-now` `ar-chk-cour-02-now`
  - Progress, the next lesson and “Resume”.
- **Account and import** · `chk-cour-03-now` `chk-cour-03-better` `ar-chk-cour-03-now` `ar-chk-cour-03-better` · PTH-06
- **Notes of your courses** · `chk-cour-04-now` `ar-chk-cour-04-now`
  - Notes of Coursera and of BagLib in one place.
- **What is left** · `chk-cour-05-now` `ar-chk-cour-05-now`
  - The best part: every lesson with its minutes.
- **A note** · `chk-cour-06-now` `ar-chk-cour-06-now`
  - The same box as everywhere.
- **More** · `chk-cour-07-now` `ar-chk-cour-07-now`
  - One line only.
- **On Home** · `chk-cour-08-now` `ar-chk-cour-08-now`
  - The course you are in stands there too.
- **“Sync” without internet** · `chk-cour-09-now` `ar-chk-cour-09-now` · PTH-02
  - PTH-02 here: A calm message: Coursera cannot be reached, your notes are still here, “Try again”. Gain: You know that it is the internet and not BagLib. How it was: “Please sign in” in tiny letters on the empty page.

### Very much, sizes and themes

- **Thirteen pathways** · `chk-many-01-now` `ar-chk-many-01-now`
  - The cards stay easy to read.
- **Very long names** · `chk-many-02-now` `ar-chk-many-02-now`
  - Nothing breaks.
- **The smallest window** · `chk-min-01-now` `ar-chk-min-01-now`
  - Everything has its place.
- **One pathway in it** · `chk-min-02-now` `ar-chk-min-02-now`
  - The sources fold themselves to the edge.
- **Further down** · `chk-min-03-now` `ar-chk-min-03-now`
  - The stages keep their width.
- **A large screen** · `chk-hd-01-now` `ar-chk-hd-01-now`
  - The page stays in the middle.
- **One pathway on it** · `chk-hd-02-now` `ar-chk-hd-02-now`
  - The lines do not get longer than they should.
- **In the other theme** · `chk-theme-01-now` `ar-chk-theme-01-now`
  - Everything can be read.
- **One pathway in it** · `chk-theme-02-now` `ar-chk-theme-02-now`
  - Calm in both.

## Other pages

### Overview

- Overview · `Main`

### English

**Pathways. The sources beside the plan: four choices, then your mix at the end**

- Today: the sides are empty, the books are far below · `PathToday` `ar-PathToday`
- Choice 1: a side column, always in view (my suggestion) · `Pathway` `ar-Pathway`
- Choice 1 in a smaller window: the shelf folds to the edge · `PathSmall` `ar-PathSmall`
- Choice 2: books on one side, lectures and articles on the other · `PathSides` `ar-PathSides`
- Choice 3, closed: a narrow strip at the edge · `PathEdge` `ar-PathEdge`
- Choice 3, open: it slides in from the side · `PathDrawer` `ar-PathDrawer`
- Choice 4: in the margin, each source beside its own stage · `PathMargin` `ar-PathMargin`
- Your mix, open: the column in view, with a small button to fold it · `PathMixOpen` `ar-PathMixOpen`
- Your mix, folded: the shelf at the edge, each source beside its own stage · `PathMixFolded` `ar-PathMixFolded`

**Adding to a pathway. From your library, or new**

- Add, inside a pathway · `PathAdd` `ar-PathAdd`
- From library · `PathPick` `ar-PathPick`
- Add new, from a pathway · `PathNew` `ar-PathNew`
- Creating a pathway · replaced by the built screen · `PathCreate` `ar-PathCreate`

**New pathway, as built after your try on 28 December**

- Only a name is needed · `built-new-01-later` `ar-built-new-01-later`
- A ready plan with an exam date · `built-new-02-ready-plan` `ar-built-new-02-ready-plan`
- The same window, further down · `built-new-03-dates` `ar-built-new-03-dates`
- Your own outline · `built-new-04-outline` `ar-built-new-04-outline`
- Created: the new view · `built-new-05-made` `ar-built-new-05-made`

**A research project in the same view, as built**

- Sources beside the plan · `built-research-01-open` `ar-built-research-01-open`
- Folded to the edge · `built-research-02-folded` `ar-built-research-02-folded`
- Filter and order · `built-research-03-filter` `ar-built-research-03-filter`
- Add a note, an ayah or a hadith · `built-research-04-link` `ar-built-research-04-link`

### Checked in the app

- Checked in the app · `Checked`
