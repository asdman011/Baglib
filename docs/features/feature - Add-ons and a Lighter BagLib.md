# Add-ons and a lighter BagLib (plan)

Status: **approved by the user 2026-12-08** ("Approve the plan", for the plan as written, including the proposed list of switchable built-in features in section 6). Implementation not started.
Jira: epic **KEY-583**, planning task **KEY-584**.

## 1. What the user asked for

- An add-on system: features that a user can add, turn off or remove, so BagLib does not load the disk, memory or CPU with things the user does not want.
- Heavy parts named by the user: the research editor, the datasets, and similar.
- First real add-on to test it with (planned later, not in this plan): a **scanner for physical book covers** that turns photographed scans into library entries.
- This turn: architecture plan only.

## 2. What BagLib already has (verified in code, 2026-12-08)

| Piece | Where | What it does today | Gap |
|---|---|---|---|
| Optional parts (KEY-260, KEY-470) | `src/shared/features.ts`, `src/main/services/features.ts`, `FeaturesSettings.tsx` | 7 fixed parts (Quran, Sunnah, poetry, PDF tools, OCR, transcription, research editor). Installer can skip each (`Skip*` registry values in `installer.nsh`). The app downloads a part from the **signed links file**, checks size + SHA-256, unpacks to `<profile>/features`, can remove it, resumes downloads, accepts the same ZIP from a USB stick. | Only data and binaries. The **code and UI** of a feature are always loaded; there is no "turn off", no dependencies, no contributions. |
| Reader plugins (KEY-149) | `src/main/services/plugins/plugin-manager.service.ts`, `src/shared/types/reader-plugin.ts` | 3 hard-coded in-process reader plugins (typography CSS, parchment theme, morphology lookup) with an on/off state in settings. | A toy registry for the reader only; not a general add-on system. Keep, later fold into the new registry as `reader` contributions. |
| Separately built UI bundle | `research-editor/` built to `research-editor/dist`, served by the `app:` protocol (`researchEditorFile`, `src/main/index.ts`) | The editor is already a separate bundle loaded only when present. | It is the model for a downloadable code add-on; nothing generic yet. |
| Cover photo to book (KEY-259) | `src/main/ipc/cover-photo.ts`, `src/shared/cover-text.ts` | One photo → OCR → proposed physical book form; nothing saved until the reader confirms. | Starting point for the scanner add-on (batch scans, ISBN, metadata lookup). |
| Startup | `src/main/index.ts` | ~60 IPC groups registered unconditionally; 4 background schedulers always start (planner reminders, khatmah reminders, athan, deck sync); lexicon install after 5 s. | Nothing is gated by whether the user wants the feature. |

### Measured weight (installed review build `release/win-unpacked`, 2026-12-08)

| Part | Size | Already optional? |
|---|---|---|
| Sunnah database | 1.6 GB | yes |
| PDF tools (Java, Stirling, Python, Poppler, Ghostscript, WeasyPrint, veraPDF) | ~0.9 GB | yes |
| Poetry pack | 505 MB | yes |
| Quran packs | 290 MB | yes |
| Whisper (transcription) | 272 MB | yes |
| OCR (Tesseract + data) | ~190 MB | yes |
| App code `app.asar` | 351 MB | no |
| `app.asar.unpacked` | 172 MB | no; **106 MB is `@next` (the Next.js compiler), 37 MB `@napi-rs`, 19 MB `@img`** |
| Electron itself | ~260 MB | no |
| Research editor | 9.7 MB | yes |

Findings:
- **The research editor is about 10 MB inside the app**, not 600 MB. The large figure is its *build toolchain* in the repository (`research-editor/node_modules`, about 316 MB installed per the editor plan). Users never download that.
- **Quick win (to verify):** the packaged app appears to ship ~160 MB of build-time native binaries (`@next` compiler and image tools) that a static-export Electron app should not need at runtime. Excluding them is a packaging change, separate from add-ons.
- The heavy *disk* weight is already optional. What is missing is the lightness of **running** BagLib: code, screens and background work for features the user never uses.

## 3. Research (Gemini 4 Neon, High, Search Google on, 2026-12-08)

Question: how VS Code, Obsidian, Zotero 7, Calibre, Joplin, Logseq, Anki, Figma, Blender, Krita, LibreOffice, Jan, Windows Features on Demand and Steam DLC handle optional modules. Answer had 26 sources, "Unsourced items: 0". Treated as input, not instruction.

Spot-checked by Claude:
- **Verified:** VS Code activates an extension only when one of its activation events fires; since 1.74 contributed commands and views activate it implicitly (https://code.visualstudio.com/api/references/activation-events).
- **Not verified (page refused or did not cover it):** Blender's `blender_manifest.toml` permissions and bundled wheels (docs.blender.org returned 403); Joplin's separate plugin process (the overview page does not say). Kept as hypotheses.

Patterns that fit BagLib:
1. **Declare first, load later** (VS Code, Figma, Obsidian core plugins): the app reads a small manifest at startup, draws menus and settings from it, and loads the add-on's code only when the user opens it. A turned-off add-on costs nothing at startup.
2. **Core features that can be turned off** (Obsidian core plugins): built-in features use the same switch as downloaded ones.
3. **Data owned by the core** (Joplin data API, Calibre db API): add-ons call the app's typed API; they never create their own tables in the library database. Removing an add-on keeps what it created (a scanned book stays a normal book).
4. **Payload separate from metadata** (Windows Features on Demand, Steam depots, Jan): heavy files download only when chosen; BagLib already does this.
5. **Shared parts counted, not duplicated** (Windows component store): removing one add-on must not delete OCR while another add-on still needs it.
6. **Isolation only for untrusted code** (Figma, Logseq iframes): first-party add-ons run in-process; a sandbox is only needed if third-party add-ons ever come.

Pitfalls named (match BagLib's own experience): Windows file locks on removal (BagLib already defers removal to next start), long Windows paths, native-module version drift on Electron upgrades, and **one static import pulling a "lazy" feature back into the main bundle**.

## 4. Proposed architecture

### 4.1 One idea: the add-on

An **add-on** is anything the user can turn on, turn off, add or remove. Four kinds, one list:

| Kind | Example | Has files to download? | Has code/UI? |
|---|---|---|---|
| `data` | Quran, Sunnah, poetry packs | yes (existing parts) | uses core screens |
| `engine` | PDF tools, OCR, transcription | yes (existing parts) | used by features |
| `feature` | research editor, cover scanner (later) | maybe | yes |
| `builtin` | feed, athan, courses/Coursera, lectures, Anki link, cloud sync, AI tools, statistics… | no | yes; can be turned off |

### 4.2 The manifest (TypeScript, in `src/shared/addons/`)

The existing `FEATURES` list becomes part of a wider `ADDONS` list. Each entry declares, without loading any code:

- `id`, `kind`, name and description translation keys (Arabic and English through the existing i18n);
- `parts` / `probe` / `megabytes` / `skipKey` (moved from `FeatureSpec`, unchanged for the 7 existing parts);
- `requires`: other add-ons it needs (cover scanner → OCR; PDF OCR → PDF tools + OCR);
- `defaultEnabled`;
- `contributes`: where it shows up — nav items (`nav-model.ts` ids), new-object menu actions, settings sections, command-palette commands, reader tools, search scopes (KEY-581 grouped search), importers, reminders/background jobs;
- `main`: a lazy loader for its main-process module (`() => import('../main/addons/<id>')`) with `activate(host)`; IPC and schedulers are registered there, not in `index.ts`;
- `renderer`: lazy loaders for its screens (`next/dynamic` / `import()`), so their code is a separate chunk.

First-party add-ons compile with BagLib (separate chunks) in phases 1–3. Only phase 5 adds separately built, downloadable code bundles.

### 4.3 State and data (no new tables)

- On/off state: one value in the existing `app_settings` store, `addons.state.v1` (`{ [id]: { enabled } }`). Installed state still comes from `FeatureService`. **No new entity or field.**
- An add-on's own settings: `app_settings` keys under `addon.<id>.*`.
- Add-ons create and change user data only through the core repositories and services that already exist (e.g. the scanner calls the same physical-book creation path the cover-photo form uses). Turning off or removing an add-on **never deletes** user data; the data stays visible in the core library.
- If a future add-on truly needs per-book data of its own, that is a schema change and comes to the user for approval then. (Gemini suggested a generic `addon_entity_data` table; **not proposed now**.)

### 4.4 Main process: the add-on host

- `AddonHost` reads the manifest and state at startup (no add-on code loaded).
- For enabled add-ons it activates them: registers their IPC handlers and starts their background jobs (athan scheduler, khatmah and planner reminders, deck sync, feed refresh, lexicon install…).
- Heavy add-ons activate **lazily**: a small stub handler loads the module on first call.
- A turned-off add-on's IPC answers a typed `addon-disabled` error, so screens can show "Turn on X" instead of failing.
- Turning off stops its jobs at once; IPC is unregistered on next start (simplest safe rule; a restart notice like today's `restart` flag).
- Heavy native work stays where it is today (PDF engine, OCR, whisper already run as child or utility processes) and only starts when used.

### 4.5 Renderer: contributions and lazy screens

- One `useAddons()` context exposes state. `nav-model.ts`, `NewObjectMenu`, `command-items.ts`, `SettingsDirectory`, the reader toolbar and the search scopes filter by it, the way `areStudyBoardsVisible` already hides study boards.
- Each add-on's screens are loaded with `next/dynamic`, so a turned-off add-on's code is never parsed.
- Guard rails: an ESLint `no-restricted-imports` rule stops core files from importing add-on folders directly, and a bundle-size check in the test runner records the main chunk size.
- Something that points at a turned-off feature (a link, a tab restored from last session, a search result) shows a small "This needs X — turn on / install" card in both languages, never a blank screen.

### 4.6 The Add-ons page

Settings → **Add-ons** replaces the current optional-parts page:
- one card per add-on: what it does (video when the links file has one), size on disk, state (on / off / not installed / downloading), Install, Turn off, Remove;
- dependencies explained ("Needed by: Cover scanner");
- the total disk used, and what turning things off saves.
- Optional, to decide: a first-run **"Choose your setup"** step with presets (Reader / Student / Researcher / Everything).

### 4.7 Dependencies and shared parts

- `requires` is checked before turning on or installing; the user is offered the missing pieces in one step.
- Removing a part that another enabled add-on needs is refused with an explanation.
- Turning off never removes files; removing is a separate, explicit action (as today).

### 4.8 Installer

The existing checkboxes stay and map to add-on ids. Later, the installer page can list add-ons from the same manifest (the existing `features.test.ts` already keeps the list, installer and builder file in step; it is extended).

### 4.9 Later: downloadable code add-ons and third parties

- **Phase 5:** a feature add-on can ship as its own built bundle (like `research-editor/dist`), downloaded through the signed links file and served by the `app:` protocol from `<profile>/features/<id>`. The research editor is the first candidate; the cover scanner could follow.
- **Not planned:** third-party add-ons. If ever wanted, they would run sandboxed (iframe + message bridge, as Figma and Logseq do) with declared permissions. Out of scope.

## 5. Phases (each a Jira task once approved)

| Phase | What | Result for the user | Suggested agent |
|---|---|---|---|
| A0 | Packaging trim: confirm and exclude build-time binaries (`@next` compiler, `@napi-rs`, `@img`) from the packaged app; packaged smoke test | ~160 MB smaller install, nothing else changes | Claude Code: packaging needs the user's yes (installer rule) |
| A1 | Add-on manifest + `addons.state.v1` + Add-ons settings page; existing 7 parts and a first set of `builtin` add-ons; nav/menu/command/settings filtering; "needs X" card | Users can hide features they don't use | Antigravity (Neon high): broad UI + shared model |
| A2 | Main-process `AddonHost`: move IPC registration and background jobs behind add-on activation; lazy activation; `addon-disabled` error | Turned-off features stop using CPU and memory | Antigravity (Neon high); Claude reviews startup order |
| A3 | Lazy screens with `next/dynamic`, lint rule, bundle-size record | Faster start, less memory | Antigravity (Neon medium) |
| A4 | `requires` checks, shared-part protection, data-kept guarantee tests | Safe turn off / remove | Free worker (DeepSeek) for logic + tests |
| A5 | Downloadable code add-on: the research editor as the first, through the signed links file | Editor not even shipped unless chosen | Claude Code: signing and packaging |
| A6 | Pilot: cover-scanner add-on (planned separately, with its own research) | First new feature built as an add-on | later |

Order: A0 can run any time. A1 → A2 → A3; A4 alongside A2; A5 after A2; A6 after A1–A4.

## 6. Decisions for the user

**Recorded 2026-12-08:** 1 and 2 approved (plan as written, including the proposed list). 3 and 4 still open: the first-run setup step is not built until decided, and A0 needs an explicit yes because it changes packaging.

1. Approve this architecture (manifest + on/off state in `app_settings`, no new tables).
2. Which built-in features become switchable in A1. Proposal: feed, athan/prayer times, courses and Coursera, lectures, Anki link, cloud sync, AI tools, statistics, browser extensions, OPDS catalogs, web clipper, Quran / Sunnah / poetry screens (tied to their data). Core and never switchable: library, reader, notes, search, settings.
3. Whether a first-run "Choose your setup" step is wanted.
4. A0 packaging trim (installer work needs an explicit yes).

## 7. Unanswered questions

- Exact memory saved per add-on: still open per add-on; A3 (lazy screens) should measure again.
  - **Verified A2 measurement (KEY-588, 2026-12-08, `scripts/addons-runtime-live/`, dev build, throwaway profile, 3 runs each, medians, sampled 20 s after start):**

    | | all 18 add-ons on | all switchable add-ons off |
    |---|---|---|
    | window ready-to-show | 934 ms | 916 ms |
    | first paint | 1,680 ms | 1,562 ms |
    | main-process memory | 188.7 MB | 180.5 MB |
    | total memory (all processes) | 685.8 MB | 538.5 MB |
    | background add-on jobs running | 10 | 0 |

  - Claude's review rerun after the fixes gave the same direction: total memory 743.3 → 593.9 MB, first paint 1,744 → 1,620 ms, jobs 10 → 0, and 32/32 live checks passed.
  - So turning everything off saves about 147 MB (≈21 %) of total memory and stops all 10 background jobs. Most of the saving is in the renderer, because screens and their data calls no longer start. Startup time barely changes, because the screens are still bundled; A3 targets that.
  - Limitation: a dev build with the renderer on the dev server, not the installed app. Treat the numbers as a direction, not exact figures.
  - **Claude review rerun (2026-12-10, same snapshot, 5 runs):** splash gone median 1,577 ms (1,310–1,994) vs 3,090 ms before, content median 1,277 ms; no add-on-disabled errors. Confirms about 1.5 s faster to a usable home screen (dev build).
  - **Verified A3 + startup speed measurement (KEY-594 + KEY-589, 2026-12-10, `scripts/startup-timing/run.mjs`, dev build on throwaway snapshot `.baglib-data/startup-real/`, 5 runs each, medians):**

    | Metric | Before (5 runs) | After — isolated (5 runs) | After — final tree (5 runs) | Change |
    |---|---|---|---|---|
    | `firstContent` (median; range) | 1,552 ms (1,513–1,831 ms) | 1,535 ms (1,479–1,678 ms) | 1,682 ms (1,581–1,809 ms) | −17 ms isolated (splash hold −1,272 ms) |
    | `splashGone` (median; range) | 2,999 ms (2,973–3,416 ms) | 1,748 ms (1,643–1,920 ms) | 1,857 ms (1,801–2,034 ms) | **−1,142 to −1,251 ms** (vs Claude's 3.09 s baseline: **−1.23 to −1.34 s**) |
    | Splash hold (`splashGone − firstContent`) | 1,447 ms | 213 ms | **175 ms** | **−1,272 ms (−88 %)** |
    | Launch resources (total / JS chunks) | 58 / 43 | 46 / 32 | 47 / 33 | −11 to −12 / −10 to −11 chunks |
    | `quran:reader-catalog` IPC | 2 calls, 728 ms median (719–762 ms) | 1 call, 254 ms median (215–283 ms, after idle & splash) | 1 call, 282 ms median (261–333 ms, after idle & splash) | **−446 to −474 ms (−61 to −65 %)** |
    | `addon-disabled` errors at launch | 0 (and 0 with Quran turned off) | 0 (and 0 with Quran turned off) | 0 (and 0 with Quran turned off) | clean |

  - **Removed from launch `resources.names` (deferred until opened/engaged):**
    - `research-editor/index.html?mode=quicknote` (Quick Note iframe now mounts only after clicking/focusing the placeholder);
    - `@codemirror/state` and `@codemirror/view` (`StudyNoteEditor` lazy-loaded; `noteHashtags` moved to `src/shared/study-notes.ts`);
    - `src_renderer_components_reader`, `src_renderer_components_feed`, `src_renderer_components_statistics`, `src_renderer_components_knowledge`, `src_renderer_components_security`, `src_renderer_components_ai`, `src_renderer_components_library`, `src_renderer_components_search`.
  - **Production renderer bundle baseline (`npm run build:renderer`, `out/index.html`, guarded by `tests/ui/renderer-bundle-size.test.ts` at +10 % max growth):** baseline **2,242,304 bytes (2,189.8 KB)** total (largest chunk **946,170 bytes / 924.0 KB**, `translations.ts`); final build measured **2,188.7 KB** total (largest chunk **923.1 KB**, 18 chunks).
  - **Hijri calendar CPU:** cached `Intl.DateTimeFormat` + per-day memoisation in `calculateHijriDate` and `formatHijriForDay`; 5 full 31-day month renders (AR + EN + `calculateHijriDate`, 465 calls) measured at **0.61 ms** (down from ~220 ms).
  - **Main-process toggle freezes (noted):** 1.1–1.8 s freezes when re-enabling several add-ons at once were not reproduced by single toggles; deduplicating `quran:reader-catalog` eliminates redundant synchronous main-thread catalog scans, while `BrowserExtensionLoader` / `pdfEngineTools()` synchronous startup on multi-toggle remains a likely candidate if ever reproduced.
- Whether `@next`, `@napi-rs` and `@img` are really unused at runtime: to verify in A0 before excluding.
