# Pathways redesign (KEY-754)

Status: plan approved by the user on 2026-12-19 ("build all four"), building.
Agent: Claude Code. Mockups: Claude design canvas "BagLib Pathways redesign", https://claude.ai/artifact/MHg4A1NsZbhvtv4T16wMtQ

This supersedes the three-column layout in `feature - Pathways and Wave 5 Research.md` (ADR-009, KEY-306). The user called that layout "really bad" and asked for a fresh start that takes nothing from it. The data model, the outline format, templates, prerequisites, exam re-planning and the planner link all stay. Only the screen changes.

## What the user asked for (2026-12-19)

1. Build the four mockups, keeping them as clean as drawn:
   - all pathways;
   - a curriculum;
   - a research project;
   - starting a new pathway.
2. In a research project, add a **Sort** button (a dropdown) and a **Filter** button next to the All / Unread / Pinned chips.
3. On All pathways, pathways with **exams or deadlines are the featured picks**. A pathway whose **final stage is a final review**, close to its exam, becomes **the main focus**, ahead of pathways with nearer exams that are still in early stages.
4. Creating a pathway must offer a **deadline / exam date**, and a final-review last stage.
5. An **Online courses** section (Coursera for now) sits **beneath All pathways**.
6. Research first, with Gemini.

## Research (Gemini 4 Neon, High, Search Google on, 2026-12-19)

The answer was fully sourced ("Unsourced items: 0"). The links below were checked as noted.

### Choosing what to feature

- Things 3 and Todoist keep a planned date apart from a hard deadline, and show a days-left countdown for the deadline.
  https://culturedcode.com/things/support/articles/2803579/ · https://www.todoist.com/help/todoist/features/introduction-to-deadlines-in-todoist-uMqbSLM6U
- Shovel's "Time Cushion" compares the work left with the study time left, and warns when it doesn't fit.
  https://courses.shovelapp.io/lessons/how-to-plan-tasks-in-shovel/
- Falling behind should lead to a fresh plan, not a guilt wall:
  - Coursera resets deadlines after two missed ones: https://www.coursera.support/s/article/learner-000001570
  - Blueprint Prep has a "Rebalance" button: https://help.blueprintprep.com/en/articles/5702218-rebalancing-your-study-schedule
  - Duolingo has streak freezes: https://blog.duolingo.com/how-duolingo-streak-builds-habit/

### The final review phase

- Anki uses filtered decks for cramming before a test, without disturbing long-term scheduling. **Checked by Claude: confirmed.**
  https://docs.ankiweb.net/manual/filtered-decks
- A common exam-prep practice is to stop adding new cards 3–5 days before an exam. This is advice from a forum-style site, so it is treated as a practice, not as evidence.
  https://residencyadvisor.com/resources/med-school-life/when-is-it-safe-to-stop-adding-new-anki-cards-and-just-review
- Evidence for review by testing:
  - Practice testing and spacing are the highest-utility techniques (Dunlosky et al. 2013): https://mirjamglessmer.com/2022/05/15/effective-learning-techniques-for-students-currently-reading-dunlosky-et-al-2013/
  - Testing beats restudying (Roediger & Karpicke 2006): https://pubmed.ncbi.nlm.nih.gov/16507066/
- The best gap between reviews shrinks as the exam nears (Cepeda et al. 2008). This is a well-known result; Claude's page check was blocked by a cookie wall.
  https://pubmed.ncbi.nlm.nih.gov/19076480/
- A warning against all-night cramming. Spaced study beat cramming for 90% of learners, though 72% believed the opposite (Kornell 2009). Losing sleep hurts memory.
  https://web.williams.edu/Psychology/Faculty/Kornell/Publications/Kornell.2009b.pdf · https://pmc.ncbi.nlm.nih.gov/articles/PMC4989257/

### Sorting and filtering sources

- The common sort options are title, author, date, reading progress and a custom order (Zotero, Readwise Reader, Notion).
  https://www.zotero.org/support/sorting · https://docs.readwise.io/reader/docs/faqs/navigation · https://www.notion.com/help/views-filters-and-sorts
- Use chips for quick yes/no toggles and a dropdown for longer value lists. Show counts next to options, show which filters are on, and offer "Clear".
  https://m3.material.io/components/chips · https://www.pencilandpaper.io/articles/ux-pattern-analysis-enterprise-filtering
- A horizontal bar above the list works well when there are fewer than about 6–8 filter kinds.
  https://baymard.com/research-articles/horizontal-filtering-sorting-design

### Asking for a deadline

- Make the deadline optional, offer quick presets next to a calendar, and give rest days and study hours.
  https://www.nngroup.com/articles/date-input/ · https://help.blueprintprep.com/en/articles/9312646-adding-days-off-on-study-plan
- Before saving, show a feasibility check (Blueprint Prep's hours per day; Shovel's warning).
  https://help.blueprintprep.com/en/articles/5884966-setting-study-hours-per-day · https://shovelapp.io/mobile/

### External courses beside your own plans

- Show the provider's name and logo on each course; the provider owns the progress (Microsoft Viva Learning).
  https://learn.microsoft.com/en-us/viva/learning/configure-other-content-sources
- Mark links that leave the app with an outbound cue.
  https://uxpatterns.dev/patterns/navigation/link

## How it fits BagLib

What already exists, and is reused:

- **Pathways:** the API (list, get, save, add step and source, pin, done, reorder, export, templates, AI draft).
- **Prerequisites:** the API with cycle detection, plus rename and delete section.
- **Exam settings:** `pathways.exam.v1:<id>` in the settings store. It holds the date, the minutes per weekday (Friday rest by default) and the minutes per step, and drives the re-plan preview and apply.
- **Coursera:** the snapshot (`useCourseSnapshot`), `fromCourseraCourse` and `CourseCard`.
- **Other pieces:** the reading status of Library books (`readingStatus`, `readingProgress`), the study-link picker and `navigateStudyReference`.

What is added, with no schema change:

- **Exam settings:**
  - They gain `finalReview?: boolean`.
  - Research projects can now save one too; their deadline uses `examDate`.
  - The re-plan itself stays curriculum-only.
- **New setting:** `pathways.sourcesRead.v1` holds the ids of sources marked read by hand. A book counts as read when the Library marks it completed.
- **New pure model:** `src/shared/pathway-focus.ts`. It covers:
  - stages, and the lock a prerequisite puts on them;
  - study days left, the work left per day, and on pace / behind / past;
  - which pathway to feature, and why;
  - the fit check;
  - source sorting and filtering.

What does not fit, and is left out:

- Streaks, and red "overdue" alarms. BagLib's calm rule: "behind pace" is shown muted, never red.
- Stage locks, unless a prerequisite says so.

## The design

- **All pathways:**
  - A **Focus now** card features one pathway, chosen in this order:
    1. one in its final review (the last stage reached, the box ticked, the date ahead);
    2. else the nearest date;
    3. else the pathway used last.
  - In final review the card says the pathway shows review only until the exam, offers "Start review", and shows the review days left up to the exam day.
  - **Coming up** lists the other dated pathways: days left, the stage, and on pace or a little behind. Behind offers the existing re-plan.
  - **All pathways** is a card grid with All / Curricula / Research / Templates and a "Start a new pathway" card.
  - **Online courses** sits underneath, only when the Courses add-on is on. It shows Coursera cards with the provider's name; the provider owns the progress.
- **Curriculum:**
  - One column: back link, title, actions (Exam & schedule, Edit outline, More).
  - A progress band split by stage, with the exam date and the pace.
  - Next step, with "Open the source" and "Mark done".
  - The stages: done ones fold up, the current one is open, and locked ones say what they wait for.
  - "Kept with this pathway" holds pinned sources and links.
- **Research project:**
  - The question, then the writing stages, then the next step.
  - Tabs for Sources, Notes and Writing steps.
  - Sources has All / Unread / Pinned chips with counts, a **Sort** dropdown (date added, title, author, type, my order), and a **Filter** menu by type with counts and Clear.
- **New pathway:**
  - A dialog with three ways to begin: a template, my own outline, or an AI draft.
  - An optional **Exam or deadline**:
    - presets (none, 2 weeks, 1 month, 3 months, pick a date);
    - the date also shown in the Hijri calendar;
    - study days, with Friday off by default;
    - "Keep the last stage for final review";
    - a live fit line.

## Risks and how they are handled

- **Anxiety from countdowns.** Days left are shown in plain numbers and "behind" is muted, never red. Being behind offers a re-plan, not a warning.
- **Cramming.** The final review keeps rest days and the per-day minutes, and its steps are review steps (testing, not new reading). This follows the testing-effect and spacing research above.
- **Losing features from the old screen.** These all stay:
  - prerequisites, section rename and delete, step reorder, pin, export;
  - save as template, the planner link, the AI draft with its consent;
  - the course picture, deep links from Today (`PATHWAY_OPEN_EVENT`) and the `baglib:new-pathway` event.

## Decisions recorded

- No database migration. The settings store holds the final-review flag and the read marks.
- No new dependency.

## Build status (2026-12-19, Claude Code)

- Built as planned: the four screens from the approved mockups (All pathways with the focus card, Coming up and Online courses; the curriculum page; the research page with Sort and Filter; the New pathway dialog with an optional exam date or deadline).
- Kept from the old screen: prerequisites (with the cycle warning), stage rename and delete, step reorder, pin, done, remove, export, save as template, planner link, AI draft with consent, course picture, deep links from Today, "Add a source for this step", and the Coursera account and import panel (under "Account and import").
- Dropped on purpose: the Templates tab (templates now sit in the New pathway dialog) and the three-column layout.
- Checked live in Arabic and English with `node scripts/key754-live/run.mjs` (real PDFs from `tests/real-files`).
- Older live scripts that still click the old screen's buttons: curriculum-exam-live, prerequisites-live, research-ui-live, feedback-ui-live, ux-journeys-live, wave5-live, panel-resize-live, courses-card-live. They need updating before their next use.
