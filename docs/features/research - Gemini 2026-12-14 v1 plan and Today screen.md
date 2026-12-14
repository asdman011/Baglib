# Gemini research, 14 Dec 2026: v1 plan review and Today screen

Two Gemini chats, both on Neon with High thinking and Search Google turned on:

- **Chat A, the v1 plan review.** The user pasted it in themselves after three runs started by Claude failed.
- **Chat B, the Today screen.** Claude ran it.

Items Gemini marked as unsourced are kept as **unverified ideas**, following the AGENTS.md rule; only claims of fact need a source.

Claude has not opened the links yet. Chat B's links are mostly home pages, not specific articles.

Use this file whenever the Today screen (KEY-646, KEY-645, KEY-671) or the release plan is changed.

---

## A. v1 plan review: Gemini's points and how they compare with BagLib's code

Claude checked each point against the code on 14 Dec. Gemini did not know what already exists.

| Gemini's point | What BagLib already has | Verdict |
|---|---|---|
| Crash reporting, kept local (Electron `crashReporter`, `uploadToServer: false`), a rolling log and an "Open logs folder" button | No `crashReporter` anywhere in `src`. | **Real gap.** Small, and worth adding before testers. |
| Safe SQLite backups (WAL-aware, integrity check) and a schema version | There is a migrator with migrations (`src/main/database/migrator.ts`), a backup taken before migrations (`migration-backup.ts`) and a Drive backup (KEY-64). | Mostly already covered. Still to check: does the local backup copy WAL safely? |
| Uninstall keeps user data | `deleteAppDataOnUninstall: false` is set in `electron-builder.yml`. | Already covered. Test it once on a clean install. |
| Electron security baseline | The main window has `contextIsolation: true`. KEY-571 audit is locked. | Partly covered. |
| Code signing / SmartScreen | Not signed. Gemini's claims: individual Azure signing is US/Canada only; OV certificates need a hardware key. | For v1: ship unsigned, with a "More info → Run anyway" note, a SHA-256 checksum, and a submission to Microsoft. |
| Auto-update | None. | Skip in v1. At most, add a manual "Check for updates" link. |
| Known-issues list | It only appears if KEY-652 or KEY-621 are still open. | Make it always part of the release note. |
| Pack and slim **earlier** (first installer Mon 14 not Sat 19; KEY-591 slimming before dogfooding; API-key check KEY-643 first) | – | **Good order fix.** Testers must get the slimmed build I have used myself, never an untested one. |
| Freeze layout before testers; cut KEY-679 (new Settings sidebar) and the global spacing pass | – | Sound. The user decides. |
| Hide unfinished modules behind a "Labs" switch | The user decided on 13 Dec that everything already built ships visible. | Conflicts with the user's decision. Raise it with the user, but don't change it unasked. |
| Cut the per-screen guides (KEY-670), or turn them into hints in empty screens | KEY-670 is already moved to week 3, and the cut list already includes the Sunnah and review guides. | The user decides. |
| 6 testers (3 Arabic, 3 English), recruited by Sat 19; Beta 1 on Tue 22, Beta 2 on Thu 24; a 5-task script; 2 live screen-shares; a 5-question form | The plan has 3 testers from Thu 24. | Sound. Its source (NN/g: 5 users per group) is real. |
| Other risks: Arabic Windows user names in paths, 125%/150% display scaling, fonts missing if not bundled, packed build losing workers after slimming | – | Add them to the final clean-install test. |

### Gemini's revised schedule (as given, not yet agreed)

| Day | Work |
|---|---|
| Mon 14 | Remove the API key (KEY-643); security check; Labs switch; first test installer (KEY-230, KEY-621, KEY-546) |
| Tue 15 | Today screen (KEY-646, KEY-645, KEY-671) with the layout changes |
| Wed 16 | Highlight popup (KEY-651); review screen tweaks |
| Thu 17 | Fast-scroll errors (KEY-652); crash reporter, logs, "Open logs folder" |
| Fri 18 | Safe backups, schema version, export/import ZIP; uninstall check |
| Sat 19 | Onboarding against the finished screens; recruit 6 testers |
| Sun 20 | Slim the installer (KEY-591); clean install in Windows Sandbox; start dogfooding |
| Mon 21 | Dogfood; "Check for updates" link; draft known issues and SmartScreen guide |
| Tue 22 | Beta 1 to 3–4 testers; 2 live screen-shares |
| Wed 23 | Fix Beta 1 blockers |
| Thu 24 | Beta 2 to the remaining testers |
| Fri 25–Sat 26 | Dogfood; holiday buffer |
| Sun 27 | Triage; fix P0/P1 only (freeze) |
| Mon 28 | Hints in empty screens only if there are no P0 bugs; finalise known issues and the checksum |
| Tue 29 | Release candidate; submit to Microsoft; clean install, uninstall and reinstall in Windows Sandbox (Arabic and English, non-ASCII user path, 125% scaling) |
| Wed 30 | Ship |
| Thu 31 | Spare |

Note: onboarding (KEY-669) is already built, so Gemini's "onboarding before the screens" warning means it gets a re-check, not a rebuild.

### Sources Gemini gave (not yet opened by Claude)

- https://electronjs.org/docs/latest/tutorial/security
- https://electronjs.org/docs/latest/api/crash-reporter
- https://safeguard.sh/resources/blog/what-does-electron-crash-reporter-send-and-how-to-keep-it-local
- https://www.lucasaguiar.xyz/posts/sqlite-wal-corruption-guide-2026/
- https://dev.to/devboxzeroops/why-cp-appdb-backupdb-silently-corrupts-sqlite-wal-databases-and-how-to-build-encrypted-2mpk
- https://www.electron.build/docs/api/app-builder-lib.interface.windowsconfiguration/
- https://azure.microsoft.com/en-us/products/artifact-signing
- https://learn.microsoft.com/en-us/answers/questions/6055327/azure-artifact-signing-for-international-applicant
- https://www.electronforge.io/guides/code-signing/code-signing-windows
- https://www.microsoft.com/en-us/wdsi/filesubmission
- https://github.com/electron-userland/electron-builder/issues/6747
- https://github.com/electron-userland/electron-builder/issues/4383
- https://learn.microsoft.com/en-us/windows/security/application-security/application-isolation/windows-sandbox/
- https://www.nngroup.com/articles/why-you-only-need-to-test-with-5-users/
- https://www.nngroup.com/articles/usability-testing-101/

Unsourced items, as Gemini counted them: 23.

---

## B. Today screen: Gemini's advice

### What the best apps do

- **One clear next step; stats live elsewhere.** Duolingo (one highlighted lesson), Headspace and Calm (one featured session), Things 3 Today (a flat list, with "This Evening" kept apart), Sunsama (a guided, realistic daily scope), Apple Books Reading Now (one active book), Kindle (resume the current book), Quran.com (resume the last ayah), Pillars (minimal and calm).
- **Readwise's daily review** shows a finite batch, about 5 highlights, so it feels like a ritual rather than a feed.
- **Anki** is admired for its clear workload, but a large raw overdue number scares returning users.
- **Muslim Pro and Goodreads** draw complaints for crowded home screens.

### What goes wrong

- Stats tiles and weekly charts turn doing the work into watching numbers.
- Streaks rely on loss aversion; missing a day causes shame and avoidance.
- Badges and points can weaken real motivation (self-determination theory). Unverified idea: in a Quran and hadith app they also clash with sincerity (ikhlas).
- Blank "0" boxes on the first day make the app look broken. Empty states should say what goes there and offer one action (NN/g).
- Fogg's model, B = MAP: make the first step tiny (one ayah, one hadith, five cards) and give one clear prompt when the app opens.

### Recommended layout, top to bottom (unverified ideas unless marked)

1. **Top bar.**
   - Hijri and Gregorian date.
   - One quiet "+ Add book" button.
   - It replaces the four header buttons; Search and Settings move to the side rail or a Ctrl+K menu.
2. **Quran card, full width. This is the one standout element.**
   - A warmer background, about 28–32 px of padding.
   - The surah, juz and page, and the next ayah in large Uthmani script.
   - A hairline progress bar and "Continue reading" (متابعة القراءة).
3. **Hadith card, compact.**
   - Arabic text, with an optional translation toggle.
   - Collection · Book · Number · Grade.
   - "Mark read" and "Make card".
4. **Two columns.** About 65% for books (on the inline-start side) and 35% for cards; they stack below about 860 px.
   - **Books for today**, in your priority order:
     - At most 3 shown. Book 1 is large: cover, title, author, exact resume point (chapter and page), progress and "Resume".
     - Books 2–3 are single quiet rows.
     - "+ N more" link; arrows or drag to reorder.
   - **Cards due**:
     - A calm line, "12 cards · ~3 min", with review and new counts split out.
     - A big backlog shows a batch, e.g. "Review 15 cards · catch-up ready", never "312 OVERDUE".
     - Respect a daily limit (an Anki pattern, sourced).
     - Optional "gentle catch-up" that spreads overdue cards over 5–7 days.
     - A link: "4 highlights ready to turn into cards".

### Rules

- **Only one solid accent button on the screen.**
  - Start of the day: Quran "Continue reading".
  - After the Quran: Book 1 "Resume".
  - Then: "Start review".
- **Cards never change places through the day.** Only the accent moves. An evening emphasis on review could be an opt-in setting later.
- **No streaks.**
  - Finished items get a quiet tick.
  - Running totals go in a separate view ("14 days this month").
  - After a break, greet with "Welcome back / أهلاً بعودتك", with no overdue alarms.
- **Continue where you left off:** the exact page or ayah on each card.
- **Sacred text:** keep the Quran and hadith visually apart from your own books, with no gamified icons inside them.

### First day and empty states

- **No books:** the books area becomes one drop-zone card: "Build your offline library — drag PDF/EPUB here", with "Add your first book".
- **The cards panel** stays hidden until the first highlight or card exists.
- **Books but nothing due:** "All caught up — next review tomorrow", with a link to turn highlights into cards.

### RTL

- `dir` on the root element, and CSS logical properties (sourced: W3C, MDN).
- Mirror only directional icons (Material, Apple HIG).
- `<bdi dir="auto">` around titles and snippets (W3C).
- Arabic text 1–2 px larger, line-height 1.8–2.0 for vocalised text, and never italic Arabic (unverified).
- Reader arrow keys follow the book's script direction, not the interface language (unverified).

### Leave out of v1

- Stats tiles and the weekly rhythm strip.
- Streaks, heatmaps, badges and XP.
- Choosing between hadith collections on Today.
- Automatic morning/evening reordering.
- A prayer countdown.
- Cloud or AI features.

### What Claude should check before building

- Does the current review screen already apply a daily limit?
- Hiding the cards panel on day 1 conflicts with the onboarding (KEY-669), which may point at review.
- Does the 3-book limit fit the "stack of books by priority" in the plan?

### Sources Gemini gave

- https://www.nngroup.com/articles/empty-state-interface-design/
- https://docs.ankiweb.net
- https://behaviormodel.org
- https://tinyhabits.com
- https://calmtech.com
- https://selfdeterminationtheory.org
- https://www.w3.org/International/questions/qa-html-dir
- https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_logical_properties_and_values
- https://m2.material.io/usability/bidirectionality
- https://developer.apple.com/design/human-interface-guidelines/right-to-left
- https://sunnah.com
- https://quran.com
- App home pages: Readwise, Kindle, Apple Books, Goodreads, StoryGraph, RemNote, Mochi, Duolingo, Headspace, Calm, Streaks, Things, Todoist, Sunsama, Tarteel, Muslim Pro, Pillars, IslamicFinder

Unsourced items, as Gemini counted them: 29.
