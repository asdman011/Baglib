# 15 · Tasks

<!-- Written by docs/design/tools/design.mjs. Do not edit by hand: answers go into designs.json, words into the design itself. -->

My Day, the lists, one task, reminders, the calendar and the small window.

- **State:** drawn; suggestions wait · Jira KEY-926
- **Design:** https://claude.ai/artifact/7EGs494q4Ui3Vf3R6Vx2m5 (private to the user) · saved 2026-12-28, version 1798490634-4ed5
- **The app has changed since; not shown here yet:** deleting with Undo, searching, dates, lists, the small timer, the name Tasks (KEY-950); KEY-956: a pathway is one line in Tasks; a task has named rows
- **Pictures:** 99. A name in `this form` is a picture: `docs/design/previews/tasks/<name>.webp`. Its page is `docs/design/canvases/tasks/<name>.dc.html`, and online it is `<design>#artboard-<name>`.
- **Names:** `…-now` is the app as it is, `…-was` how it looked before a suggestion was built, `…-better` the drawn suggestion that is still open, `ar-…` the Arabic interface.
- **Not tried:** A reminder at its hour, printing and copying a list, dragging, reminders while BagLib is closed, a touch screen, everything with the keyboard alone

## Suggestions

### TSK-01 · The steps of a pathway push your own tasks away

Confusing · Medium work · **Built on 29 December 2026 (KEY-956)** · `tsk-path-01-was` `tsk-path-01-now` `ar-tsk-path-01-was` `ar-tsk-path-01-now`

- How it was: One pathway puts its eight steps here, before everything else: 5 tasks become 13. No step says which pathway it belongs to. “Go through your cards”: which cards?
- Now: The pathway stands as one line with its next step. At the side it has a place of its own, with its name.
- Gain: Your own tasks stay in sight.

### TSK-02 · The window of a list speaks about tasks

Confusing · Small work · **Built on 29 December 2026 (KEY-950)** · `tsk-list-04-was` `tsk-list-04-now` `ar-tsk-list-04-was` `ar-tsk-list-04-now`

- How it was: “Save task” saves the list, and “Delete task” deletes the whole list. The place in the row is a number that you must guess. When you delete, the question does not say that the tasks move to “Tasks”.
- Now: “Save list”, “Delete list…”, and the question says what happens to its tasks. You drag a list to its place.
- Gain: Nobody deletes a list by mistake.

### TSK-03 · Rows without a name, and dates in American order

Confusing · Medium work · **Built on 29 December 2026 (KEY-956)** · `tsk-task-01-was` `tsk-task-01-now` `ar-tsk-task-01-was` `ar-tsk-task-01-now`

- How it was: The row with two arrows is empty: it means “repeat”. “Study” does not say that it is the list. The reminder shows “mm/dd/yyyy --:-- --”, in Arabic too.
- Now: Each row has its name and its answer: Due · Today, Repeat · Never, List · Study.
- Gain: You read it without guessing.

### TSK-06 · The calendar is a small window with empty boxes

Confusing · Large work · **Waiting for the user** · `tsk-cal-01-now` `tsk-cal-01-better` `ar-tsk-cal-01-now` `ar-tsk-cal-01-better`

- Now: Calendar, period and list are three pull-down menus. Names are cut after two words, though most of the window is empty. Finished tasks look like open ones. A task cannot be moved to another day.
- Change: The calendar takes the place of the list: week, month and year as three buttons, names that can be read, and tasks that you drag.
- Gain: You plan a week by looking at it.

### TSK-07 · Deleting cannot be taken back

Confusing · Small work · **Built on 29 December 2026 (KEY-950)** · `tsk-task-06-was` `tsk-task-06-now` `ar-tsk-task-06-was` `ar-tsk-task-06-now`

- How it was: A grey window of the system asks first. Then “Item removed.”, and the task is gone for good, with its steps and its note.
- Now: No question. “… is deleted” with “Undo”, as in the Library.
- Gain: Quicker, and safer.

### TSK-04 · Dates are figures, and the stars do not stand in one line

Untidy · Small work · **Built on 29 December 2026 (KEY-950)** · `tsk-day-01-was` `tsk-day-01-now` `ar-tsk-day-01-was` `ar-tsk-day-01-now`

- How it was: “Dec 28, 2026” is today, but nothing says so. The star of the first row stands further out than the others. Sometimes the two signs under a name have no words.
- Now: Today, Tomorrow, Thursday, “4 days late”. One place for the star.
- Gain: You see at one look what is due.

### TSK-05 · The line for a new task lies on the last tasks

Untidy · Small work · **Built on 29 December 2026 (KEY-950)** · `tsk-min-01-was` `tsk-min-01-now` `ar-tsk-min-01-was` `ar-tsk-min-01-now`

- How it was: The last rows stand half under “Add a task”, and the assistant’s button covers a star.
- Now: The line has a place of its own under the list.
- Gain: Every row can be read and pressed.

### TSK-08 · One screen, two names

Untidy · Small work · **Built on 29 December 2026 (KEY-950)** · `tsk-day-01-was` `tsk-day-01-now` `ar-tsk-day-01-was` `ar-tsk-day-01-now`

- How it was: The list of all places calls it “Planner”, the assistant and other screens call it “Tasks”.
- Now: “Tasks” everywhere.
- Gain: You find it by its name.

### TSK-10 · A menu as long as the window

Untidy · Small work · **Waiting for the user** · `tsk-list-03-now` `tsk-list-03-better` `ar-tsk-list-03-now` `ar-tsk-list-03-better`

- Now: Twelve lines, a pull-down list and twenty colours at once. “Rename list” and “Manage list” do nearly the same.
- Change: Nine lines. Order, subject, colour and printing open beside it when you need them.
- Gain: You find the line you want.

### TSK-11 · A joke in place of an answer

Untidy · Small work · **Built on 29 December 2026 (KEY-950)** · `tsk-list-11-was` `tsk-list-11-now` `ar-tsk-list-11-was` `ar-tsk-list-11-now`

- How it was: “We searched high and low but couldn’t find what you’re looking for.” It does not name your word.
- Now: Your word, and one press to add it as a task.
- Gain: A failed search still leads somewhere.

### TSK-09 · The timer waits without saying why

Idea · Small work · **Built on 29 December 2026 (KEY-950)** · `tsk-mini-02-was` `tsk-mini-02-now` `ar-tsk-mini-02-was` `ar-tsk-mini-02-now`

- How it was: “Start” is grey until a task is chosen, and nothing says so. It only counts up.
- Now: Today’s tasks stand there to be chosen, also “nothing from the list”, and 15, 25 or 50 minutes.
- Gain: Two presses, and you work.

## Scenarios

### My Day

- **Nothing yet** · `tsk-empty-01-now` `ar-tsk-empty-01-now`
  - Says so, and has the button for the first task.
- **Today** · `tsk-day-01-was` `tsk-day-01-now` `ar-tsk-day-01-was` `ar-tsk-day-01-now` · TSK-04, TSK-08
  - What you chose for today, and what you finished.
- **Suggestions** · `tsk-day-02-now` `ar-tsk-day-02-now`
  - What is late and what comes soon. One press puts it into today, nothing happens by itself.
- **Writing a new one** · `tsk-day-03-now` `ar-tsk-day-03-now`
  - Write “tomorrow” in the sentence, and the date is set. Works in Arabic with “غدًا” too.
- **Choosing a day** · `tsk-day-04-now` `ar-tsk-day-04-now`
  - Three quick answers and the calendar.

### The lists

- **All tasks, empty** · `tsk-empty-02-now` `ar-tsk-empty-02-now`
  - The same calm page.
- **All tasks** · `tsk-list-01-now` `ar-tsk-list-01-now` · TSK-04
  - TSK-04 here: Today, Tomorrow, Thursday, “4 days late”. One place for the star. Gain: You see at one look what is due. How it was: In no order that you can see: late, today and next year stand mixed. The drawing for TSK-01 sorts them by time.
- **With a pathway** · `tsk-path-01-was` `tsk-path-01-now` `ar-tsk-path-01-was` `ar-tsk-path-01-now` · TSK-01
- **After the pathway is deleted** · `tsk-path-02-now` `ar-tsk-path-02-now` · TSK-01
  - TSK-01 here: The pathway stands as one line with its next step. At the side it has a place of its own, with its name. Gain: Your own tasks stay in sight. How it was: The eight steps stay for ever as loose tasks. Deleting a pathway should ask whether its steps go too (see also PTH-04).
- **A list of your own** · `tsk-list-02-now` `ar-tsk-list-02-now` · FND-04
  - With its own colour.
  - FND-04 here: How it was: The colours here are not those of the Foundation, but you choose them yourself.
- **The menu of a list** · `tsk-list-03-now` `tsk-list-03-better` `ar-tsk-list-03-now` `ar-tsk-list-03-better` · TSK-10
- **Changing a list** · `tsk-list-04-was` `tsk-list-04-now` `ar-tsk-list-04-was` `ar-tsk-list-04-now` · TSK-02
- **A new list** · `tsk-list-05-now` `ar-tsk-list-05-now`
  - Written in its place, without a window.
- **A new group** · `tsk-list-10-now` `ar-tsk-list-10-now`
  - The same way.
- **Searching** · `tsk-list-07-now` `ar-tsk-list-07-now`
  - The word you wrote is marked, and each hit names its list.
- **Nothing found** · `tsk-list-11-was` `tsk-list-11-now` `ar-tsk-list-11-was` `ar-tsk-list-11-now` · TSK-11
- **Without the lists** · `tsk-list-08-now` `ar-tsk-list-08-now`
  - More room for the tasks.
- **With the Hijri date** · `tsk-list-09-now` `ar-tsk-list-09-now` · TSK-04
  - TSK-04 here: Today, Tomorrow, Thursday, “4 days late”. One place for the star. Gain: You see at one look what is due. How it was: The day at the top changes, but the dates of the tasks do not. The drawing shows both dates at the top, so the switch is not needed there.

### One task

- **Opening it** · `tsk-task-01-was` `tsk-task-01-now` `ar-tsk-task-01-was` `ar-tsk-task-01-now` · TSK-03
  - Beside the list, so that you keep your place.
- **Its steps** · `tsk-task-04-now` `ar-tsk-task-04-now`
  - Small steps inside a task, each with its own tick. This is the same page.
- **More fields** · `tsk-task-02-now` `ar-tsk-task-02-now`
  - Subject, importance, and a book, note, ayah or hadith that belongs to it.
- **Repeating** · `tsk-task-05-now` `ar-tsk-task-05-now`
  - Weekly stands there once you chose it.
- **The menu of a task** · `tsk-task-03-now` `ar-tsk-task-03-now`
  - Short, with the keys beside the lines.
- **Into another list** · `tsk-task-07-now` `ar-tsk-task-07-now`
  - One press.
- **Deleting it** · `tsk-task-06-was` `tsk-task-06-now` `ar-tsk-task-06-was` `ar-tsk-task-06-now` · TSK-07
- **Finishing one that repeats** · `tsk-task-08-was` `tsk-task-08-now` `ar-tsk-task-08-was` `ar-tsk-task-08-now` · TSK-07
  - TSK-07 here: No question. “… is deleted” with “Undo”, as in the Library. Gain: Quicker, and safer. How it was: The next one is made in silence: the same name now stands above and below. One line could say “It comes back next Monday”.

### Reminders and calendar

- **A reminder** · `tsk-rem-02-now` `ar-tsk-rem-02-now`
  - Later today, tomorrow, next week. “Clear reminder” is smaller and underlined, unlike its neighbours.
- **With its hour** · `tsk-rem-01-now` `ar-tsk-rem-01-now` · TSK-03
  - TSK-03 here: Each row has its name and its answer: Due · Today, Repeat · Never, List · Study. Gain: You read it without guessing. How it was: Here too the day is written in American order.
- **Repeating** · `tsk-rem-03-now` `ar-tsk-rem-03-now`
  - Every usual rhythm, and your own.
- **The month** · `tsk-cal-01-now` `tsk-cal-01-better` `ar-tsk-cal-01-now` `ar-tsk-cal-01-better` · TSK-06
- **The week** · `tsk-cal-02-now` `ar-tsk-cal-02-now` · TSK-06
  - TSK-06 here: Monday shows two tasks and says “1 task”, because one is finished. Nothing marks it as finished. The week has less room than a day of the month needs.
- **The year** · `tsk-cal-03-now` `ar-tsk-cal-03-now` · TSK-06
  - TSK-06 here: Twelve boxes, eleven of them empty. “1 Dec 2026” means the whole month.

### The small window

- **My Day on top of other windows** · `tsk-mini-01-now` `ar-tsk-mini-01-now`
  - Your day beside another program.
- **The timer** · `tsk-mini-02-was` `tsk-mini-02-now` `ar-tsk-mini-02-was` `ar-tsk-mini-02-now` · TSK-09

### Sizes and themes

- **The smallest window** · `tsk-min-01-was` `tsk-min-01-now` `ar-tsk-min-01-was` `ar-tsk-min-01-now` · TSK-05
- **With a task open** · `tsk-min-02-now` `ar-tsk-min-02-now`
  - List and task still fit beside each other.
- **A large screen** · `tsk-hd-01-now` `ar-tsk-hd-01-now`
  - More rows. The star stands far from the name.
- **In the other theme** · `tsk-theme-01-now` `ar-tsk-theme-01-now`
  - Everything can be read.

## Other pages

### Overview

- Overview · `Main`
