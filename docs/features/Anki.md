# Anki 26.09.4 — Desktop UX, Scheduler & Deck Options Investigation

## Investigation Context

- **Date:** 2026-12-03
- **Target Application:** Anki 26.09.4 (`d:\Program Files\Anki`)
- **Upstream Source Examined:** `anki-26.09.4.tar.gz` (extracted to conversation scratch directory)
- **REA MCP Tool Verification:** `inspect_desktop_application` executed on `d:\Program Files\Anki`
  - **Evidence ID:** `ev_bd13546e198de2edbbe02d0018f8e605e8d30d3c2863e0135418996f429a5368`
  - **Directory SHA-256:** `76db27b50c164d534315899d3ee54aa291464165ee3647190697632977534480`
  - **Files Indexed:** 4,667 files under the installed application directory
- **Live Application Runs:** Executed `d:\Program Files\Anki\Anki.exe` against an isolated scratch copy of `%APPDATA%\Anki2\User 1` (`collection.anki2`, `prefs21.db`, sync disabled during live capture) in both English LTR and Arabic RTL (`-l ar`), capturing and visually inspecting screenshots of Deck Browser, Deck Overview, Deck Options (top/middle/bottom + RTL Arabic), and Reviewer (question + answer).

---

## Verified Findings from Anki Source & Live Execution

### 1. Minimal 4-Screen Architecture
Anki isolates workflows instead of rendering cards, generators, options, and queues together on a single dashboard:
- **Top Navigation Bar (`toolbar.py`, `toolbar.scss`):** Centered horizontal bar (`Decks | Add | Browse | Stats`, plus a single subtle `Tools` overflow menu for BagLib-specific workflows such as `.apkg` package tools, note types, source sync, and domain deck builders).
- **Decks Screen / Deck Browser (`deckbrowser.py`, `deckbrowser.scss`):**
  - Displays only the collapsible deck hierarchy (`−` / `+` chevron per parent deck persisted in deck metadata), 3 aligned numeric count columns (`New` blue, `Learn` red/rose, `Due` green/emerald, muted `0`), and a single gear icon per row (`Rename`, `Options`, `Export`, plus filtered deck `Rebuild`/`Empty`).
  - Centered studied-today summary below the deck table.
  - Centered bottom action pills (`Create Deck`, `Import File`, `Filtered Deck`).
- **Deck Overview (`overview.py`, `overview.scss`, `CongratsPage.svelte`):**
  - Clicking a deck opens Deck Overview rather than throwing the user directly into review or an inline card table.
  - Shows deck title, description, 3-row count breakdown (`New`, `Learning`, `To Review`) with buried counts indicated in parentheses, alongside a prominent primary `Study Now` pill button (`Enter`).
  - When zero cards remain, displays the Congratulations message with `Custom Study` guidance and deck totals.
  - Bottom bar provides `Options`, `Custom Study`, `Unbury` (when buried cards exist), and `Description` (or `Options`, `Rebuild`, `Empty` for filtered decks).
- **Reviewer (`reviewer.py`, `reviewer-bottom.scss`):**
  - Open, centered card canvas with minimal chrome.
  - Bottom bar holds `Edit` (start), centered queue counts (`new + learn + review`, active queue underlined) above `Show Answer` before reveal or `Again / Hard / Good / Easy` with next intervals stacked above each button after reveal, and timer + `More ▾` (end).
  - Pressing `Space` or clicking `Show Answer` reveals immediately without blocking on a mandatory pre-reveal confidence prompt by default.

### 2. Deck Options (`DeckOptionsPage.svelte`, `deck_config.proto`, `choices.ts`)
- **Preset Selector & Split Save Header (`ConfigSelector.svelte`, `SaveButton.svelte`):**
  - Sticky header with `<Preset Name> — used in N decks`, actions menu (`Add`, `Clone`, `Rename`, `Remove`), and split `Save` button (`Save to All Subdecks`).
- **Daily Limits (`DailyLimits.svelte`):**
  - Per-metric segmented tabs (`Preset` | `This deck` | `Today only`) for `New cards/day` and `Maximum reviews/day`, inline amber warning when reviews < 10× new cards, plus collection-wide switches (`New cards ignore review limit`, `Limits start from top`).
- **New Cards & Lapses (`NewOptions.svelte`, `LapseOptions.svelte`):**
  - Multi-unit step strings (`s`, `m`, `h`, `d`), insertion order (`Sequential` / `Random`), leech threshold & action (`Suspend` / `Tag only`), and SM-2 graduating/easy/minimum intervals when FSRS is turned off.
- **Display Order (`DisplayOrder.svelte`):**
  - `New card gather order` (`Deck`, `Deck then random notes`, `Ascending position`, `Descending position`, `Random notes`, `Random cards`).
  - `New card sort order` (`Card template then gathered`, `Order gathered`, `Template then random`, `Random note then template`, `Random`), with `getDisabledNewSortOrders` disabling redundant sorts when gather already randomizes notes/cards.
  - `New/review order` and `Interday learning/review order` (`Mix with reviews`, `Show after reviews`, `Show before reviews`).
  - `Review sort order` across all 12 modes (adapting labels between FSRS Difficulty/Retrievability and SM-2 Ease).
- **FSRS, Burying, Audio, Timers, Auto Advance, Easy Days, Advanced:**
  - Global `FSRS` switch (falling back to SM-2 when off), per-deck desired retention tab, 21 FSRS parameters + reset + reschedule-on-save, sibling burying (`buryNew`, `buryReviews`, `buryInterdayLearning`), audio autoplay/replay flags, answer timer (`showTimer`, `stopTimerOnAnswer`, `maxTaken`), auto advance (`secondsToShowQuestion`, `secondsToShowAnswer`, `questionAction`, `answerAction`, `waitForAudio`), Easy Days (`Monday..Sunday` 3-stop sliders: Minimum / Reduced / Normal), and Advanced (`maximumInterval`, `historicalRetention`, `ignoreRevlogsBeforeDate`, SM-2 multipliers, `Next day starts at` `0..23`).

### 3. Custom Study (`customstudy.py`)
Supports 6 distinct modes:
1. Increase today's new card limit
2. Increase today's review limit
3. Review forgotten cards (`rated:N:1`)
4. Review ahead (`prop:due<=N`)
5. Preview new cards (`is:new added:N` without rescheduling)
6. Study by card state or tag (`Custom Study Session` filtered deck)

---

## Architecture & Mapping in BagLib

To preserve **Work -> Edition -> Source**, **ADR-017**, and zero database migrations:

| Anki Concept | BagLib Storage & Implementation |
| --- | --- |
| Preset extra fields (26+ keys) | `srs_preset.anki_extra` via `parseAnkiPresetExtra` / `mergeAnkiPresetExtra` (`src/shared/srs-options.ts`), preserving unknown JSON keys for lossless `.apkg` round-trips |
| Deck collapse & per-deck / today limits | `deck.anki_extra` via `parseDeckExtra` / `mergeDeckExtra` (`collapsed`, `baglibNewLimit`, `baglibReviewLimit`, `baglibNewLimitToday`, `baglibReviewLimitToday`, `baglibDesiredRetention`, `baglibEmptied`) |
| Collection-wide scheduler toggles | `app_settings` key `srs.options.v1` (`fsrsEnabled`, `newCardsIgnoreReviewLimit`, `limitsStartFromTop`, `trackSelfAssessment`, `easyDaysSpreadingEnabled`) registered in `settings-directory-model.ts` |
| Daily rollover hour (`0..23`) | Existing `srs.rolloverHour` setting parsed as `0..23` integer (`getSrsDayBounds`) |
| Easy Days Mon..Sun | `easyDaysPercentages` `[Mon..Sun]` mapped in `easyDaysToBalance` onto BagLib's Sun..Sat `DayShare[]` (`src/shared/srs-balance.ts`) |
| Filtered Deck Extra Clauses | `prop:due<=N`, `added:N`, `rated:N:G` implemented in `parseFilteredSearch` & `SrsService.evaluateFilteredDeck` |

---

## Verified vs Deferred / Limitations

- **Verified & Implemented:** 4-screen Anki flow (`Decks -> Overview -> Reviewer` + `Browse`/`Add`/`Stats`/`Tools`), collapsible deck table, full 11-section `DeckOptionsModal` with `Preset | This deck | Today only` limits, SM-2 fallback (`scheduleSm2`), Display Order sorting & queue mixing (`mixQueues`), 6-mode Custom Study, Card Info modal, Auto Advance, Audio autoplay/replay flags, bilingual AR RTL & EN LTR UI, and `.apkg` JSON key preservation.
- **Preserved BagLib Defaults:** `newCardsIgnoreReviewLimit` defaults to `true` and `newMix` defaults to `AFTER_REVIEWS` so existing BagLib parent-cap and queue-order invariants (`scheduler-parity.test.ts`) continue to hold until the user explicitly changes them in Deck Options. `trackSelfAssessment` defaults to `false` (immediate Space/Enter reveal) while remaining opt-in under Advanced Options and the Reviewer `More` menu.
- **Deferred / Not Included (No New Native Optimization Engine):** Anki's built-in Rust FSRS parameter optimizer (`Optimize` button computing weights via L-BFGS gradient descent over full revlog CSV) is not ported; users can paste or reset 21 FSRS weights directly and trigger `Reschedule cards on change`. Card Browser keeps BagLib's source/science-aware `RevisionBrowserPanel`, and `Stats` embeds BagLib's existing `StatisticsWorkspace` inside an accessible modal.
