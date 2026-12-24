# Product adoption and guided tours

Epic KEY-792. Written 2026-12-24 by Claude Code. The user asked for guided tours with step-by-step tooltips, built with React Joyride, in place of the two guides of KEY-669 and KEY-670.

- **Tool:** React Joyride 3.2.0, MIT. Dependency approved by the user (2026-12-24). Rights: cleared by the user (2026-12-24).
- **Research:** Gemini was signed out in the browser pane, so this used web search and Joyride's own documentation.
- **Full research, code analysis, layout ideas and phases:** [Brief 173 in Confluence](https://baglib.atlassian.net/wiki/spaces/SD/pages/6324287) (2026-12-24). This file keeps what an implementer needs.
- **Status:** plan written. The build of list A waits for the user's answer; the user asked for the plan "before anything".
- Labels: **[docs]** the tool's own documentation; **[vendor]** a company that sells tours, measured on its own customers; **[study]** a usability study; **[unverified idea]** no source.

## 1. What was found

| Finding | Source |
|---|---|
| Shorter tours are finished more often. Median completion: 73% for 1–2 steps, 38% for 3–5, 25% for 6–8, 8% for 9 or more. | [vendor] [Produktly 2026](https://produktly.com/research/saas-onboarding-benchmarks-2026) |
| A second vendor sees the same direction with a smaller gap: 28% for 2–3 steps, 22.5% for 4–6, 13.7% for 7 or more. | [vendor] [UserGuiding](https://userguiding.com/our-data) |
| Tours that people open themselves are finished far more often than tours that open alone: 69% against 23% (Produktly), 49.3% against 16.7% (UserGuiding). Part of this gap is that people who open a tour are already interested. | [vendor] same pages |
| In a test with 70 people on four mobile apps, people who read the tutorial first did not succeed more often or faster, and they rated the tasks as harder. Help at the moment of need is advised instead. | [study] [Nielsen Norman Group](https://www.nngroup.com/articles/mobile-tutorials/) |
| Joyride 3 works with React 16.8 to 19. It has a focus trap, Escape, a custom tooltip, targets given by a function, and waits for a target, then reports it missing. | [docs] [react-joyride.com](https://react-joyride.com/docs/getting-started) |
| Joyride's documentation does not mention right-to-left or arrow keys. BagLib adds both. | [docs], checked by reading |

The percentages are vendors' own numbers. They are used for direction, not as targets. Earlier research on RevisionDojo, Duolingo and Coursera is in `feature - Onboarding and Motivation.md`.

### What a new user meets today (measured on commit 3ff263d4, clean profile, English and Arabic)

- Eight setup screens come before anything can be read.
- Home shows "Start your library" while the Library shows four starter books. They are records without a file or cover (`src/main/database/seed/books.json`); Read opens an empty reader page with "Checking text layer…". The two real PDFs in `samples/books` are seeded in development runs only (`src/main/database/index.ts:58`), so developers never see this.
- All 20 places are behind the nine-dot button. The Library has no add button outside "More". Seven screens show no name at the top.
- One place or action often has several names (Dashboard / الرئيسية; Notes log / Notes Log / Notes; at least eight labels for making a card; BagLib 113 strings, Baglib 23).
- The command palette can't open Statistics, Editor, Boards, Islamic Studies or Support.

## 2. What this means for BagLib

- **Offer, don't force.** The first time a screen opens, a small card offers its tour. It does not cover the screen, dim it or take the focus. Only a brand-new user gets something that opens alone: the welcome tour, whose first card can be dismissed with one click.
- **3 to 5 steps**, each about one real button and why it helps.
- **Once.** An offer is saved as shown when it appears. Leaving the screen or saying no is an answer; it is not asked again.
- **Always there.** Settings, the command search and Support can play any tour again.
- **The welcome tour ends in an action:** adding the first books.
- **Setup is not lost.** The old guide also chose the language, theme and folder, and started the import. The welcome tour points at the language and theme buttons and opens the import. The folder and the pack status are in Settings, as before.

## 3. The tours

| Tour | Steps (settled while building, against the real screens) | Starts | Ends with |
|---|---|---|---|
| Welcome (Home) | 4: launcher; search; the Quran card; add books | by itself, once, brand-new user only | adding the first books |
| Reader | 4: turn a page; mark a line; make a card; side panel | offer | a line really marked |
| Library | 4: add; search and filter; a book's menu; lists | offer | a book added or opened |
| Notes | 3: new note; folders; find it again | offer | a first note |
| Review cards | 3: add a card; turn it over; rate it | offer | one card reviewed |
| Quran | 4: choose a sura; reading view; the panel; your place is kept | offer | the page to come back to |
| Sunnah, Feed, Planner | 3 each | offer | one real action |

The first six come first; the last three only if time allows before 30 December. Quran memorisation is not mentioned (KEY-775).

## 4. How it is built

- `src/shared/tours.ts`: which tours exist, their steps, when a tour is due, what is saved. No React; tested alone.
- `src/renderer/components/tours/TourHost.tsx`: the offer card, and starting a tour. Small; in the app frame.
- `src/renderer/components/tours/TourPlayer.tsx`: React Joyride and BagLib's own tooltip. Loaded only when a tour starts.
- Steps point at existing `data-*` marks, and at `data-tour` marks where a button had none.
- Hidden tabs stay mounted, so the same button can exist twice. The tour picks the one that can be seen.
- A step whose button is not on the screen (add-on off, EPUB instead of PDF, empty library) is left out before the tour starts, so "2 of 4" is always true.
- The saved state stays in the existing setting `onboarding.v1` (new field `tours`). No database change. `seen` still means "do not open the welcome by itself", so existing profiles and the live checks behave as before.
- `react-joyride` is a development dependency: the built screens already contain it, so the installer does not carry a second copy.

## 5. Risks

- **Tours age.** They point at real buttons. A test checks that every mark a tour uses still exists in the source, so a removed button fails the tests.
- **A tour during a dialog.** The offer waits while a dialog is open.
- **Clicks on the highlighted button** could open something under the tour. They are blocked while a tour runs.

## 6. Phases

| Phase | What | Jira |
|---|---|---|
| A. Before 30 December | take the old guides out, with a restorable copy | KEY-793 |
| A | the tours above | KEY-794 |
| A (waits for the user's yes) | first-day fixes: books without a file, visible Add books, plain names, search finds every screen | KEY-797 |
| B. First after the release | your first book, and first steps on Home | KEY-798 |
| B | empty screens that teach | KEY-799 |
| C. Then | the same first row on every screen, "?" in one corner, "Show me" in search | KEY-800 |
| C | pinned places in the tabs row; Home opens on where you stopped | KEY-801 |
| D. Later | tours for the remaining screens; "What's new"; three starting desks | KEY-795, KEY-796, KEY-706 |

Decisions the user still has to make: list A in version one; the installer carrying two small books (under 1 MB); pinned places, since the sidebar was removed (KEY-522); the new names, above all "Review" for the cards; BagLib or Baglib.

[unverified idea] A local, private count of which tours are finished, shown only to the user.

## 7. The old guides

Not taken out yet. When KEY-793 is done, the exact copy and the restore steps will be in `archive/onboarding-guides-2026-12/`.
