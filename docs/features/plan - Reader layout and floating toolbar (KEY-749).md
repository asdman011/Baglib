# Reader layout and floating toolbar (KEY-749)

Requested by the user on 2026-12-19. Claude Code wrote this plan.

The user's view: the reader feels dull next to the in-app browser. The full-screen mode is not truly full screen, and the top bar takes too much room. They want:
- a floating, draggable tool dock, like the one in the new Adobe Acrobat;
- its ⋯ menu to offer "Customize toolbar" and "Reset position";
- a Customize window where the user drags any tool the app offers into their toolbar.

Design options are on the canvas "BagLib reader: layout options", the claude.ai artifact 8z7LrSmaLkMhh9Vf92zD8h. It is private to the user.
- **A.** A slim 40 px top bar plus a floating dock. The canvas version can be tried out: drag the dock, open its ⋯ menu, customize the toolbar, enter full screen.
- **B.** True full screen.
- **C.** Reading mode: no top bar, only a bottom pill.

## What exists in BagLib today (verified in code)

- `ReaderHeader.tsx` / `ZenTopBar.tsx` hold every control in the top bar. `FullPageBookReader.tsx` keeps `focusMode` as React state.
- Focus mode ("zenModePurePage", F11) only hides BagLib's own bars. Nothing calls `BrowserWindow.setFullScreen` or `requestFullscreen`, so the window frame and taskbar stay. That is why it doesn't feel full.
- PDF tools are listed in `pdf-tool-catalogue.ts` (annotate, organize, convert, OCR, security…). The Customize window can draw its "all tools" list from it instead of a second list.

## Research (Claude, web search; Gemini in the browser was signed out)

- **Adobe Acrobat, new experience.**
  - A floating vertical toolbar that you drag by its top handle.
  - The ⋯ menu holds Customize toolbar, Reset position and Reset toolbar.
  - The position is kept across files and restarts.
  - Sources: https://www.adobe.com/learn/acrobat/web/customize-toolbar, https://community.adobe.com/questions-9/adobe-acrobat-customize-the-quick-toolbar-and-workspace-1284527
  - Known complaint: the floating bar covers the page, and some tools can't be hidden. Several users switched back to the classic layout. Source: https://community.adobe.com/t5/acrobat-discussions/how-do-i-move-the-quick-actions-toolbar-in-acrobat-pro-2022-003-20281-on-a-mac/td-p/13385589/page/8
  - Users also dislike panels that open by themselves and promotional banners. Source: https://community.adobe.com/questions-12/adobe-acrobat-reader-distraction-free-reading-and-managing-pop-ups-and-panels-1551308
- **WPS PDF.**
  - A one-click Read mode that hides all menus.
  - A floating bar for zoom, layout and background colour.
  - Esc or Quit leaves.
  - Sources (WPS's own pages, promotional): https://www.wps.com/academy/how-to-view-a-pdf-file-in-full-screen-quick-tutorials-1861826, https://www.wps.com/office-quick-solution/pdf-troubleshooting/how-to-add-view-settings-or-read-mode-to-the-bottom-toolbar-in-pdf/
- **Microsoft Edge PDF.**
  - Its full-screen mode hides the browser and the toolbar, and fits the page to the screen.
  - An older complaint: in normal full screen, the PDF toolbar was covered.
  - Sources: https://winaero.com/microsoft-edge-now-supports-full-screen-view-in-pdf-reader-allows-hiding-annotations, https://techcommunity.microsoft.com/t5/discussions/better-full-screen-mode/m-p/2398341
- **PDF Expert.** A tap toggles the toolbars, and the page uses the full height. Users ask other apps to copy this. Source: https://forums.zotero.org/discussion/93087/ios-beta-feature-request-hide-menus-while-scrolling-in-pdf-reader

## What BagLib takes from this

1. **True full screen.**
   - Full screen calls the window's real full screen (main-process IPC → `BrowserWindow.setFullScreen`), and also hides BagLib's bars.
   - Bars come back when the pointer touches the top edge. Esc leaves.
   - A one-time hint is shown for 2 s.
   - This fixes the main complaint and is small.
2. **Slim top bar** (option A): 40 px, with only back, title, page, zoom, search, panel and full screen. Everything else moves to the dock or the ⋯ menu.
3. **Floating dock.**
   - It is dragged by its handle. Its position is kept per user, not per book, and is clamped to the window.
   - Its ⋯ menu offers Customize toolbar, Reset position and "Fade while I read".
   - Acrobat's known failure is a dock that covers the page. To avoid it:
     - the default spot is beside the page, not over it;
     - the dock fades to about 45 % while you read;
     - it snaps to an edge when it is dropped near one.
4. **Customize toolbar.**
   - Tools are grouped (Basics, Mark up, Draw, Study, Page).
   - The user drags a tool into "Your toolbar" or presses +, reorders by dragging or with ↑, removes with ✕, and can use Reset toolbar.
   - **Every** tool can be removed, which avoids the Acrobat complaint.
   - Keyboard reachable.
   - Stored in settings.
5. **Reading mode** (option C): an optional layout for long reading. A bottom pill holds the page slider, zoom, layout and Tools; a click in the margin toggles it.
6. RTL: the dock's default side and the menus mirror in Arabic, using logical properties. The tool names go in translations.ts.

## Timing

Version one ships on 30 Dec 2026.
- **Recommended for v1:** step 1, real full screen. It is small and fixes the main complaint.
- **The rest, after the user picks A or C:**
  - steps 2–4 are about 2–3 days with tests and ar/en checks;
  - this is a large change to the reader, which everything else uses.

## Decisions for the user

- Which layout: A, C, or A with C as an option.
- Whether steps 2–4 go into v1 or right after it.

## Gemini research (Neon High, Search on, 2026-12-19)

Two chats: "PDF Reader UI Design" (complete) and "PDF Reader UI Research" (cut off in section 6). Gemini marked 11 items as unsourced.

Claude checked two of its sources:
- Xodo 2026.3.0 moved to one task-grouped top bar (Home / Document / Pages / Convert / Comment / Secure) and kept a Classic fallback: https://support.apryse.com/support/solutions/articles/35000327722-getting-started-with-the-new-toolbar-in-xodo-pdf-studio-2026-3-0-
- Zotero's reader has an "unlocked" mode, where selecting text shows a small popover, and a "locked" mode for repeated marking: https://www.zotero.org/support/pdf_reader

Main findings:
- **Two levels.** The best apps separate a Read mode (chrome hidden inside the window) from true Full Screen (F11, OS-level, Esc to leave; nothing visible, or an optional thin progress line). Examples: Acrobat Ctrl+H / Ctrl+L, Foxit, PDF-XChange, SumatraPDF.
- **Acrobat's floating bar.** The worst complaint is that it can't be hidden or docked, and it covers zoomed pages. People went back to the Classic UI. PDF Expert (iPad) snaps its toolbar to an edge, and Okular docks its toolbar with a × to close it.
- **Customize.** The easiest designs are drag-and-drop with search (PDF-XChange) or whole toolsets (PDF Expert). Dual lists with Add/Remove buttons (Acrobat, Foxit, Xodo) work but are slow. No tool should be locked.
- **Clutter.** Selecting text shows a popover (Zotero, Apple Books) and saves most toolbar clicks. Tools are grouped by task (PDF Expert, Xodo 2026), and the rest are disclosed step by step.
- **RTL.**
  - Mirror the toolbar order, side panels, arrows and progress bars. Don't mirror numbers or magnifier/clock icons. Source: Material bidirectionality, https://m2.material.io/design/usability/bidirectionality.html
  - Keep the book's reading direction separate from the UI direction (Okular's rtl_page_layout).
- **Unverified ideas, kept as ideas:**
  - a Ctrl+K command palette for all tools;
  - shortcuts by physical key (KeyboardEvent.code), so Arabic keyboards work too;
  - a two-step Esc.

## The user's choices (2026-12-19, after seeing the canvas)

- Keep all three layouts.
  - **A**, the slim bar with the floating dock, is the everyday reader.
  - **C**, the bottom pill, is an option the user can switch on.
  - **B**, true full screen, opens only with F11 or a "Full view" button in A's bar and in C's pill.
- **The top bar of A.** The book title goes out of the bar. Task buttons replace it, on the same single row, not a second row as in Acrobat:
  - **Menu** (this replaces "All tools").
  - Edit, Convert and similar task buttons.
- **Menu opens a side panel, as in Acrobat:**
  - first section: Open, Open recent, Create, Combine files;
  - second section: Save, Save as, Save as other, Export a PDF, Protect with password;
  - then every tool, grouped.
- The whole layout mirrors in Arabic.
- Before building, the user wants Claude to confirm it has understood all this.

## What was built (Claude Code, 2026-12-19)

- **Full view (layout B).** F11 or the Full view button puts the window in true full screen (the HTML Fullscreen API on the whole page) and the reader covers the app's tab strip too. Leaving full screen by any route (Esc, F11, the button) brings the bars back. `libs/reader/window-full-screen.ts`.
- **The slim bar (layout A).** No book title (it is on the app's tab). One row: Back, ☰ Menu, Edit, Organize, Convert, then page and zoom, then search, side panel, reading mode and Full view (F11). The bar is 44 px instead of 56 px. When the bar is narrower than 760 px only the Menu button stays; Edit, Organize and Convert are reached inside it. `ReaderHeader.tsx`.
- **The Menu panel.** Menu opens the PDF tool panel with the file section (Open recent files, New blank document, Combine files), then Save & export (Save, Save as another format, Export a copy, Protect with password), then all the tools. Edit, Organize and Convert open the same panel at their own group only; a search there still looks through every tool. Each entry opens something BagLib already had: recent books from the reading activity, the blank-document window, the tools hub at Merge or Add password, the Convert group, the export dialog. `ReaderFileMenu.tsx`, `PdfToolDirectory.tsx` (`onlySection`, `prefix`), `PdfWorkstationPanel.tsx` (`onOpenTools`, `toolsSection`).
- **"Open…" is not in the Menu yet.** BagLib opens files by adding them to the Library; an "open a file without adding it" path does not exist and would be new behaviour. Open recent covers the common case. Recorded as an open point.
- **The floating tool dock.** The markup tools left the top bar for a vertical dock beside the page on the start side (mirrored in Arabic). It drags by its handle, stays inside the reading area, snaps to an edge when dropped near one, and remembers its place, tools, fading and hiding on this computer. Its ⋯ menu: Customize toolbar, Reset position, Fade while I read, Keyboard shortcuts, Hide toolbar. A hidden dock comes back from the reader's ⋯ menu (Show toolbar) or with Alt+M. Customize lists the tools in the dock and the other tools; drag a tool in or press +, drag to reorder or use ↑, ✕ to remove, Reset toolbar; no tool is locked. `ReaderToolDock.tsx`, `libs/reader/tool-dock.ts`.
- **Reading mode (layout C), optional.** The book-with-lines button in the bar swaps the top bar and the dock for a small bar at the foot of the page: Library, previous/next and a page slider, zoom, Tools (back to the bar with the Menu open), Full view, and ✕. Esc leaves it too. `ReaderReadingPill.tsx`.
- **KEY-828 (the user, 2026-12-26):** by default the dock stands at the window's edge on the start side (left in English, right in Arabic), so the room beside the page is free for comments. Dropped right beside the page, on either side, it sticks to it and follows its edge while zooming; where zooming leaves no room it waits at the window's edge. Dropped anywhere else, also over the page, it stays. Reset position brings it back to the edge.
- **Storage:** the dock's settings are in the renderer's local storage under `baglib.reader.toolDock.v1`. No database change.
