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
