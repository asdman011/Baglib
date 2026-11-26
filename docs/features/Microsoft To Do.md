# Microsoft To Do

## 2026-11-13 investigation — Codex

Installed Microsoft.Todos 2.178.8571.0 was discovered through Get-AppxPackage. REA inspected the installed x64 Todo.exe resource tree, evidence `ev_05a9577e2db5b66ccd250e02c9c28fdf9b882cfd2fb9d19e32a2c43ba10589df`, SHA-256 `accdb054af899acb7f9bebdb8e9effb1e04148856207587fd7093ed83aba289f`. NETNATIVEBUILDINFO, version and manifest resources are present. Runtime UI, menu callbacks, internal task/list data structures and keyboard behavior remain unverified. REA’s native UI observation provider supports macOS, and the inspected Windows session cannot capture this app through that route. No app data or authentication state was read or changed.

The user’s screenshot description in the KEY-341 task specifies lists/groups, four quick-add menus, Enter and Ctrl+Enter, three panes and a calendar popup. BagLib implements these explicit requirements through its existing planner storage and notifications boundaries. Detailed evidence, assumptions, trade-offs and architecture mapping are maintained in [Tasks (To Do model)](feature%20-%20Tasks%20(To%20Do%20model).md).

## 2026-11-13 review correction - Codex

REA re-inspected the installed Todo.exe resource tree with unchanged evidence ev_05a9577e2db5b66ccd250e02c9c28fdf9b882cfd2fb9d19e32a2c43ba10589df. Windows native UI remains unsupported by the available macOS observation provider. The dispatch clarifies the screenshot requirements. Quick-add uses a single compact row with list/due/reminder/repeat triggers and one anchored menu at a time. Escape and outside pointer presses dismiss menus. Repeat choices are buttons, with custom fields inside the menu. Due weekdays and reminder times align at the trailing edge. Plain sidebar rows preserve filtering and group management. This corrects the earlier expanded-panel interpretation. BagLib runtime verification is recorded in the task report. No To Do runtime behavior is claimed.

## 2026-11-26 layout study for KEY-474 — Claude

**Method.** REA `inspect_desktop_application` on the installed package `Microsoft.Todos_2.179.8901.0_x64__8wekyb3d8bbwe`. It is a UWP .NET Native app with no XBF layout files; its UI names live in `resources.pri` (about 1 MB), so the UTF-16 strings in that file were extracted with PowerShell. The user declined screen access to the running app, so nothing was observed at runtime and no task, list or setting of the user's was read or changed.

**Verified from the resource strings**
- The sidebar has a wide state and a compact state, with a hamburger button that switches between them.
- The list and the details are a SplitView: the details pane opens beside the list, not below it.
- A Suggestions pane belongs to My Day.
- The details pane runs in this order: title, importance, steps, My Day, reminder, due date, recurrence, files, notes.
- The "clean up incomplete tasks" offer is a `SkipToLatestInstanceBanner` inside the details pane, with a close button. It is not above the task list.

**Hypotheses (not verified).** The exact widths at which the sidebar collapses are compiled into code, not stored in the strings. The general idea also comes from the user's own report: the sidebar shrinks by itself when the window narrows, and both side panes stay put while the tasks scroll. BagLib's widths were chosen to fit its own shell. Per the user's description, To Do's details pane floats over the list when the window is very narrow; that is a hypothesis.

**What BagLib does (KEY-474)**
- **Fixed sides.** The Planner is one fixed-height row. The lists pane, the task list and the edit pane each scroll on their own, so the lists and the edit pane never move when the tasks scroll. The lists sit at the inline start and the edit pane at the inline end: left and right in English, mirrored in Arabic. They never stack.
- **The lists collapse to a rail** with a hamburger, My Day, Important, All and each list's icon. This happens below 760 px of Planner width, or below 1000 px while the edit pane is open. In the rail, the hamburger opens the full lists pane over the tasks; picking a list or clicking outside closes it. At full width the hamburger hides the lists by hand.
- **The edit pane floats** over the tasks at the inline-end edge below 640 px of Planner width.
- **Clean-up moves into the edit pane** of a missed repeating task:
  - "Skip to current task" moves that task on;
  - "Skip missed dates for all tasks (N)" moves every missed repeating task in the view;
  - a close button hides the offer.

**Open.** Measure To Do's real collapse widths if the user later allows screen access.

## 2026-11-26 hands-on study for KEY-478 — Claude

**Method.** I had screen access to the running To Do 2.179.8901.0 on Windows at 96 DPI, so window pixels equal BagLib CSS pixels. I worked only in a list I created, named "BagLib test", and deleted it at the end. None of the user's lists or tasks were changed. I resized the window precisely with Win32 `MoveWindow`. Everything below was observed at runtime.

### Layout and resizing
- **Wide (window about 800 px or more).** The sidebar is about 260–290 px wide and holds the account, search, smart lists, groups, lists and "New list". The task list fills the rest.
- **Narrow (window below about 790 px).** The sidebar disappears completely: there is no icon rail, only a ☰ button above the list title (tooltip "Navigation (Ctrl+1) / Expand sidebar"). ☰ slides the full sidebar over the tasks and dims them. Escape or clicking outside closes it.
- **The details pane** is about 330–360 px wide and full height. It opens beside the list, and the list gets squeezed: at 950 px the task titles wrap word by word, and the sidebar does not collapse earlier because the pane is open.
- **Below about 930 px with details open**, the details pane floats over the dimmed task list at the inline-end edge. The sidebar stays if the window is at least about 790 px. Clicking the dimmed list closes the floating pane.
- **Escape** closes the details pane and moves focus to quick-add.
- **Flyout menus** float above everything, even past the window edge. Nothing clips them.

### Task list
- New tasks are added at the **top** of the list.
- **Starring** a task (from its star or "Mark as important") moves it to the top.
- **Completing** a task moves it into a collapsible "Completed N" section below the open tasks. The task gets a filled check and strikethrough.
- **The row** shows a circle (a check appears on hover), the title, and a meta line: "My Day", steps "0 of 2", due date (red when overdue), the repeat icon, and "Note". The star sits at the end.
- **Right-click menu:** Add to My Day (Ctrl+T), Mark as important, Mark as completed (Ctrl+D), Due today, Due tomorrow, Pick a date, Move task to… ›, Delete task (Delete).
- **The list count** in the sidebar counts open tasks only.

### Quick add (bottom)
- The placeholder teaches typing dates in plain words ("Pay utilities bill by Friday 6pm"). A one-time tip confirms that due dates and reminders are parsed from the title.
- While typing, three icons sit at the end: due date, reminder, repeat. A chosen value shows as text, for example "Tomorrow" or "Daily".
- **Due menu:** Today, Tomorrow, Next week (each with its weekday), Pick a date.
- **Reminder menu:** Later today 7:00 PM, Tomorrow 9:00 AM, Next week 9:00 AM, Pick a date & time.
- **Repeat menu:** Daily, Weekdays, Weekly, Monthly, Yearly, Custom.
- Enter adds the task and keeps focus for the next one.

### Details pane
- **Cards, in order:**
  1. title, with circle and star, plus steps and "Add step"/"Next step";
  2. Add to My Day;
  3. one grouped card with Remind me, Due, Repeat;
  4. Assign to;
  5. Add file;
  6. Add note.
- **Autosave.** There is no Save button: every change saves at once.
- **Footer:** "Created … ago" and a trash button.
- A set value turns accent-coloured, with ✕ to clear it. An overdue due date is red.
- **Steps:** Enter adds a step and leaves a new empty step line ready. Each step has a ⋮ menu.
- **"Pick a date"** opens a month calendar with ▲/▼ month arrows, the week starting on the locale's first day, and today marked. It has Cancel and Save.
- **Due today** puts the task in My Day automatically.

### Clean up incomplete tasks
This was seen for real, by setting a daily task's due date to 6 days ago.
- An amber card appears inside the details pane, directly under the Remind/Due/Repeat card.
- Its title is "Clean up incomplete tasks", with the text "You haven't marked some of your recurring tasks complete. Do you want to remove incomplete tasks and skip to the current task?". It has one right-aligned button, "Skip to current task", and no close button.
- **Skip** moves the due date to today's occurrence, so the task joins My Day, and removes the card. A toast "Task skipped for 6 days", with ✕, shows at the bottom of the pane.
- No clean-up banner appears above the task list.

### List ⋯ menu
- **Items:** Rename list; Move list to… ›; Sort by ›; Theme; Print list; Email list; Pin to Start; Delete list.
- **Sort by:** Importance, Due date, Added to My Day, Alphabetically, Creation date. Picking one adds a chip under the title, "↓ Sorted by importance ✕": the arrow flips the order, and ✕ returns to manual order. There is no "Manual" item in the menu.
- **Theme** is a grid of 14 colours and 9 photos. A theme fills the **whole task area** behind semi-transparent rows, not just the header. The menu stays open, so you can preview themes live.
- **Delete list** asks for confirmation: "\"…\" will be permanently deleted."

### Not covered
Assign to, Add file, Email, Pin to Start, Move list, groups and drag-reordering were not exercised. Suggestions were seen only when the app opened: a right pane with Later, Earlier and Recently added sections, each task with a ＋. Arabic UI was not checked, because the app runs in the user's English locale.

### BagLib now matches (KEY-478, 2026-11-26)
- **Narrow lists (< 790 px):** lists hide completely behind a ☰ button above the list title (no icon rail); ☰ slides the full lists pane over dimmed tasks; Escape, outside click, or picking a list closes it; `Ctrl+1` toggles the pane; lists do not collapse early when the edit pane is open.
- **Edit pane (~340 px):** floats at the inline-end edge over the dimmed task list below 930 px (outside click closes); Escape closes it and focuses quick-add.
- **Task order & sections:** new tasks and starred tasks go to the top in manual order; completed tasks sit in a collapsible "Completed (N)" section remembered per list; sidebar counts count open tasks only.
- **Task context menu & shortcuts:** right-click menu with Add to My Day (`Ctrl+T`), Mark as important, Mark as completed (`Ctrl+D`), Due today/tomorrow/Pick a date, Move task to… submenu, and Delete (`Delete`), clamped/flipped inside the window.
- **Quick-add menus:** Due (Today/Tomorrow/Next week with weekday + Pick a date), Reminder (Later today 19:00, Tomorrow 09:00, Next week 09:00, Pick date & time), Repeat (Daily/Weekdays/Weekly/Monthly/Yearly/Custom), chosen values shown as text next to icons, focus returns to title after picking.
- **Edit pane:** card order (title+circle+star+steps, My Day, grouped Reminder/Due/Repeat, list, notes, then More fields); 400 ms debounced autosave with `expectedUpdatedAt` conflict handling and no Save button; `"Created … ago"` (`Intl.RelativeTimeFormat`) + delete in footer; accent-colored set values with ✕ to clear (red when overdue); Enter in step keeps new empty step focused; due today adds to My Day.
- **Clean-up card:** directly under Reminder/Due/Repeat, To Do's wording, right-aligned "Skip to current task" + secondary "Skip missed dates for all tasks (N)", no close button, `"Task skipped for N days"` toast at bottom of pane.
- **Sort chip:** `"↓ Sorted by <name> ✕"` under list title with direction toggle and clear-to-manual, persisted with direction in `planner.sort.v1` (backward-compatible); Manual removed from menu.
- **Themes & Delete list:** theme fills the whole centre task area behind semi-transparent rows; ⋯ menu stays open when picking a theme; delete list confirms with `"\"{name}\" will be permanently deleted."`.
