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

## 2026-11-26 second hands-on pass: every remaining button — Claude

**Method.** Same as the first pass: screen access to To Do 2.179.8901.0, working only in a "BagLib test" list and a "BagLib test group" that I created and deleted afterwards. An extra "Untitled list" I created by accident was also deleted. I only read the Settings screen; no switch was changed. None of the user's lists or tasks were changed.

### Quick add
- Typing a date phrase ("tomorrow at 5pm") underlines it in the title and fills the reminder chip ("Remind me at 5:00 PM / Tomorrow"). The due date stays empty.
- By default the phrase stays in the title. This is a Settings switch, "Remove dates and times from task titles once recognized" (off); "Recognize dates and times in task titles" is on.
- **Later today** is about 3 hours from now, rounded to the hour: 7:00 PM at 15:35, 9:00 PM at 17:40.

### Details pane
- **Unset rows** read "Add step", "Add to My Day", "Remind me", "Add due date", "Repeat", "Assign to", "Add file", "Add note".
- **Add to My Day** becomes "Added to My Day" in the accent colour with ✕, and the row shows "☼ My Day".
- **Remind me → Pick a date & time** opens a month calendar plus a time row (hour, minutes, AM/PM), defaulting to the "Later today" time, with Cancel and Save.
- **Repeat**
  - Repeat → Custom opens a small popup: "Repeat every [1] [days/weeks/months/years]" with Cancel and Save. With "weeks", toggle buttons Su–Sa appear, today preselected.
  - After saving it reads "Weekly / Mon, Thu".
  - Setting any repeat also sets **Due Today** automatically.
- **Note.** It saves on blur and then shows "Updated a few moments ago" under it. The row gains a note icon.
- **Assign to** (on an unshared list) opens a dialog: "Invite some people. After they join, you'll see them here.", with "Create invitation link" and Close. This doesn't apply to BagLib.
- **Step ⋮ menu:** Mark as completed, Promote to task, Delete step. **Promote to task** turns the step into a new task at the top of the same list, with the toast "Step is promoted to task in <list> list"; the steps count updates.
- **Trash** asks "\"<title>\" will be permanently deleted." with Delete/Cancel, then closes the pane. There is no undo. Confirmation is a Settings switch, "Confirm before deleting".
- **Completing a task with the pane open** (Ctrl+D) keeps the pane open. The title is struck through, the reminder greys out, and the footer says "Completed today".
- **Escape** closes the pane and leaves focus on the list title.

### Task list
- Drag-and-drop reordering works with a slow press-move-release.
- **Ctrl+T** toggles My Day on the selected task, and **Ctrl+D** completes it.
- The **Completed** header collapses to "› Completed N".
- Clicking empty list space focuses quick-add; the details pane stays open.

### Toolbar
- **Share list** (person icon).
- **Keep on top (Alt+Up).** The main window itself shrinks to a small always-on-top window in the top-right corner, showing only the current list (☰, title, tasks, Completed, Add a task). Its button "Back to full view (Alt+Down)" restores the window in place.

### Search
Ctrl+F or the sidebar box.
- Results filter live as you type.
- The matched text is bold, and each row's meta shows the list name.
- A ⋯ menu offers "Hide completed items".
- With no matches it shows an illustration and "We searched high and low but couldn't find what you're looking for."

### Sidebar
- **List right-click menu:** Rename list (F2), Share list, Move list to… ›, Print list, Email list, Pin to Start, Duplicate list, Delete list (Delete), which confirms.
- **New list** creates "Untitled list" in rename mode; Escape keeps that name.
- **New group** (the icon beside New list) creates "Untitled group" in rename mode at the bottom.
- **Group right-click menu:** Rename group, New list, Delete group (Delete). An **empty** group is deleted without confirmation.
- **The account menu** has Manage accounts, Settings, and a Syncing status.

### Settings (read only)
- **General**, each a switch or picker:
  - Add new tasks on top;
  - Move starred tasks to top;
  - Play completion sound;
  - Confirm before deleting;
  - Auto-start with Windows;
  - Start of the week;
  - App badge;
  - Recognize dates and times in task titles;
  - Remove dates and times from task titles once recognized;
  - Pin to taskbar.
- **Theme:** Light, Dark, or Use my Windows theme.
- **Smart lists:** a show/hide switch for each of Important, Planned, Completed, All and Assigned to me; also "Auto-hide empty smart lists" and "Show 'Due Today' tasks in My Day". This last switch is why due-today tasks join My Day.
- **Notifications:** Reminders, Shared list activity.

### Keyboard shortcuts (from Settings)
| Shortcut | Action |
|---|---|
| Ctrl+N | Add a task |
| Ctrl+L | Add a list |
| Ctrl+T | Add to My Day |
| Ctrl+D | Complete task |
| Ctrl+F | Search |
| Ctrl+P | Print |
| Ctrl+1 | Open/close the sidebar in minimized mode |
| Ctrl+V | Paste files into task details |
| Ctrl+R | Sync |
| Alt+Shift+arrows | Move the selected group or list |
| Alt+Up / Alt+Down | Keep on top on / off |

### Gaps in BagLib's Planner after KEY-478
Checked against the code:
1. dates and times typed in the title are not recognised (Arabic and English);
2. there is no "Promote to task" in a step menu;
3. there is no "Duplicate list";
4. search has no "Hide completed items" and no empty-state message;
5. there is no "Completed today" footer when a completed task is open;
6. To Do's preferences have no Planner settings: new tasks on top, starred to top, confirm before deleting, completion sound, recognise dates, remove dates from title, show Due Today in My Day;
7. Ctrl+N, Ctrl+L and Ctrl+F (when the Planner is focused) and Alt+Shift+arrows for list order are missing;
8. setting a repeat does not set "Due today" when there is no due date.

These are tracked in KEY-480.
