# Plan: make BagLib start faster (KEY-739)

Status: **phases 1–7 built and measured in KEY-740, 2026-12-18 (Claude Code); results in section 8.** Phase 0's trace and phase 8 ride with KEY-621 and the first packaged build (KEY-591). Originally: plan, 2026-12-18 (Claude Code). Two research passes ran at the same time: Antigravity (Gemini 4 Neon high) audited BagLib's code, and Gemini 4 Neon (high, Google Search on) in the browser researched other apps and Electron practice with sources. Claude checked both: the code claims against the code and by measurement, the key outside links by opening them. Building waits for the user's choice in section 6.

Architecture kept as it is: Electron main process + Next.js static-export page + add-on host + better-sqlite3, and Work → Edition → Source. Nothing here swaps a framework, adds a dependency or changes the database schema.

## 1. Where the time goes today

Measured 2026-12-17 (KEY-730) with the user's real 300 MB database, from the Electron start:

| Step | Time |
|---|---|
| Main code loaded | 0.6 s |
| Window created | 0.8 s |
| Page loaded | 1.7 s |
| Home screen filled | 2.4–3.0 s |

There is also an occasional ~4.6 s freeze of the main process at start (KEY-621). After a reboot, when nothing is in the disk cache, every step is slower.

Our measuring tools already exist: `scripts/startup-timing/` (launch → main phases → window → splash gone → home ready, with a CPU profile) and `scripts/startup-freeze-live/`.

## 2. Findings, and how each was checked

Source: Antigravity (Neon high) read-only audit, `docs/agent-ops/reports/KEY-739-startup.antigravity.md`. Claude re-checked the items marked **verified** against the code and by measurement on 2026-12-18. Gains marked *estimate* are Antigravity's estimates and still have to be proven with `startup-timing`.

### A. Main process loads code it doesn't need at start — **verified**
- `dist/main/index.js` is one 8.9 MB file. When it loads, it pulls in every library used anywhere in the app, at the top of the file, before the app is ready.
- Claude measured each library in a fresh Electron-as-Node process (first run = cold disk cache, second run = warm):

  | Library | Cold | Warm | Used for |
  |---|---|---|---|
  | cheerio | 2,247 ms | 132 ms | Feed scraping |
  | linkedom | 1,310 ms | 71 ms | clipper, OPDS, Quran downloads |
  | js-mdict | 111 ms | 7 ms | dictionary files |
  | docx, pdf-parse, fflate, yauzl | 17–27 ms each | 2–16 ms | export, metadata |

  None of them is needed to show Today. Warm, that's about 0.25 s; after a reboot it can be several seconds.
- The full Arabic + English UI text (`src/renderer/translations.ts`, 1.1 MB source) is bundled into the main process for a few dozen dialog strings.
- The `defuddle` article extractor and its dependencies (~2 MB) are bundled into the main file although the Feed worker already does the extraction.
- The bundle isn't minified. Node's built-in compile cache (`module.enableCompileCache`) is **verified** to exist in BagLib's Electron 44.12.1 (Node 24.23.0) and isn't used yet.

### B. The window waits for work it doesn't need — **verified**
`createWindow()` runs only after the database, material-save recovery, planner reminders, all add-on jobs, the page filter and the storage watch have started (`src/main/index.ts`, the `app.whenReady` block). Some of these could run after the window appears.

### C. Browser sessions for Feed and Coursera open at start — **verified**
`installPageFilter()` calls `session.fromPartition()` for the Feed, clean Feed and Coursera sessions before the window exists (`src/main/ipc/modesty.ts:72`). `ContentShieldService` does the same for the Feed session (`content-shield.service.ts:164`). Each one opens a Chromium storage profile on disk even when you never open Feed or Coursera that day. This is a prime suspect for the KEY-621 freeze, but that still has to be proven with a trace.

### D. The Today screen waits, then asks for a lot at once — **verified**
- The whole Today screen shows a skeleton until the prayer-times state arrives (`HomeDashboardView.tsx:231`).
- The start splash always adds a 120 ms fade (`StartupSplash.tsx:26`).
- On first paint Today asks for: the whole library (`getAllBooks`), every highlight/note/card (`knowledge.getAll`, through the notepad's note list), the Sunnah catalogue and one chapter (opens the 1.5 GB Sunnah database and its worker) for one hadith, the Quran reader worker for one mushaf page, and a hidden Feed preview (opens the Feed database). That's about 25 requests to the main process.

### E. Smaller items — partly verified
- Prayer reminders check every **1 second** and read settings twice each time (`src/main/ipc/athan.ts:122`) — **verified**.
- Feed and Coursera ad-block extensions are warmed 4 s and 7 s after start, even if you won't open them (KEY-613) — **verified** in code; cost is an estimate.
- Four copies of the modesty-filter engine (~45 MB) sit inside the app package — **verified**. The engine picks one when the filter is first used, so this is install size only, not start-up time.
- `webPreferences.plugins: true` on the main window may be a leftover — **verified** present; whether anything needs it is unchecked.
- Legacy-note conversion and the first planner-reminder check run on every start — **checked**: both only read unless there is something to convert or deliver, so they're cheap. They can still move after the window shows (phase 3).
- The poetry worker turns on SQLite memory-mapping (`mmap_size`, `poetry-worker.ts:8`, `poetry/partition.ts:13`). Not a start-up cost, but SQLite's author advises against it (see section 3). Worth a measured check later.

### F. Already fine (no work needed)
The heavy screens (reader, PDF tools, editor, library grid) already load only when opened. The modesty models, transcription model, OCR, poetry, Shamela catalogue and PDF engine don't load at start. Migrations and the pre-migration backup do nothing on a normal start. Background maintenance is already delayed (indexer 60 s, cleanup 120 s, RSS 2 min).

Several of Gemini's recommended practices are **already in BagLib** (checked in code 2026-12-18): V8 code caching on the `app://` scheme (`codeCache: true`); no default menu (`Menu.setApplicationMenu(null)`, `index.ts:864`); native `.node` modules unpacked from the asar (`asarUnpack: **/*.node`); the Windows build is an installer (NSIS) plus a zip, not a self-extracting portable exe; the big read-only databases open read-only and the Sunnah, Quran search, poetry and library search run in workers.

## 3. What other apps do

Source: Gemini 4 Neon, Thinking High, Google Search on, 2026-12-18 (chat "Electron App Optimization"). Gemini gave links for every item but 9, which it marked "NO SOURCE FOUND". **Checked** = Claude opened the link and found the claim there. *Gemini-sourced* = link given, not opened by Claude. Antigravity's own web links were unreadable redirect links, so none of its outside claims are used.

### What other apps do
| App | What they do | Fits BagLib? | Source |
|---|---|---|---|
| Obsidian | Views stay "deferred" (not built) until shown; plugins put start-up work in an `onLayoutReady` callback that runs after the app has loaded; a built-in start-up timing screen | Yes: the same idea as starting add-on jobs after the window shows (phase 3), and as Today loading only what's on screen (phase 1) | **Checked**: https://docs.obsidian.md/plugins/guides/load-time, https://obsidian.md/changelog/2024-09-19-desktop-v1.7.2/ |
| Notion (mobile, 2023) | Checks whether migrations are needed *before* opening SQLite; caches start-up state; ~30% faster first home screen from one caching change | Migration check: already done in BagLib. Caching start-up state = phase 5 | **Checked**: https://www.notion.com/blog/notion-on-android-is-now-more-than-twice-as-fast-to-launch |
| Notion (web) | Loading the SQLite engine eagerly on first page load didn't speed it up: the engine's start cost ate the gain | A warning for phase 5: a cache must be cheaper than the thing it replaces | *Gemini-sourced*: https://www.notion.com/blog/how-we-sped-up-notion-in-the-browser-with-wasm-sqlite |
| Notion (desktop audit by 3perf) | 1,100+ modules ran before the first screen; a spinner draws attention to the wait, a layout skeleton doesn't | Supports phase 1 (Today shows its layout at once) | *Gemini-sourced*, site didn't load for Claude: https://3perf.com/blog/notion/ |
| Slack | Lazy data model; a tiny boot script starts data requests *in parallel* with loading the page code | Idea for phase 1: ask for Today's data as soon as the page starts, not after every component mounts | *Gemini-sourced*: https://slack.engineering/making-slack-faster-by-being-lazy/, https://slack.engineering/gantry-slacks-fast-booting-frontend-framework/ |
| Discord | Start loads ~700 KB of core code; voice, video and overlays load on demand | BagLib's screens already load on demand (section 2F) | *Gemini-sourced*: https://discord.com/blog/how-discord-maintains-performance-while-adding-features |
| VS Code | Forces V8 code caching and drops stale caches on upgrade; extension host in a separate utility process; moved to ES modules for start-up | Code caching: already on for `app://`. Utility process: see "not recommended" | *Gemini-sourced*: https://code.visualstudio.com/blogs/2022/11/28/vscode-sandbox, https://code.visualstudio.com/updates/v1_94 |
| Signal Desktop | Runs SQLite and migrations in a worker; shows a start-up window while the database opens; early calls wait on one "database ready" promise | Pattern for phase 3 (window first, requests wait for the database) | *Gemini-sourced*: https://github.com/signalapp/Signal-Desktop/issues/6578 |
| 1Password 8 | Heavy work in a native Rust core, thin Electron layer | Not for BagLib: rewrite | *Gemini-sourced*: https://1password.com/blog/1password-8-the-story-so-far |
| Figma | — | — | NO SOURCE FOUND |

### Electron and Node practice
- **Lazy `require` of heavy modules, defer expensive setup, bundle code, skip the default menu.** Electron's own performance guide; its example: one module took ~0.5 s to `require`, a lighter one under 50 ms. **Checked**: https://www.electronjs.org/docs/latest/tutorial/performance. → phase 2; the menu tip is already done.
- **Node's built-in compile cache** (`module.enableCompileCache`, Node 22.8+) replaces `v8-compile-cache`. *Gemini-sourced*: https://nodejs.org/en/blog/release/v22.8.0, https://nodejs.org/api/module.html. Whether it works for files inside `app.asar`: **NO SOURCE FOUND**, so it must be proven on a packaged build with `NODE_DEBUG_NATIVE=COMPILE_CACHE`. → phase 6.
- **V8 snapshots** still work and cut `require` time by >80% in one experiment, but every module that touches Node or Electron at load time has to be patched and re-patched on upgrades. *Gemini-sourced*: https://github.com/RaisinTen/electron-snapshot-experiment. → not recommended.
- **Minifying the main bundle**: no published Electron numbers (NO SOURCE FOUND). Kept in phase 6 only if `startup-timing` shows a gain.
- **Code caching on custom schemes** needs `codeCache: true`; BagLib has it. Gemini said Electron PR #53676 fixed lost caching for custom-scheme scripts; **checked**, and that's overstated: it fixed caching for *https* scripts loaded by `file://` or custom-scheme pages. It's in Electron 44.4.0, and BagLib is on 44.12.1, so nothing to do. https://releases.electronjs.org/pr/53676
- **Window early, with a matching `backgroundColor`, and the GPU process.** In Electron issue #29868, a maintainer's trace showed the Windows GPU process taking about a second to launch. Opening the window earlier lets that overlap with the database start instead of following it. **Checked**: https://github.com/electron/electron/issues/29868. → phase 3.
- **Tracing early start-up.** `contentTracing` can't start before `app.ready`, so it misses the main-file load; use Chromium's `--trace-startup` switches and open the trace in Perfetto. *Gemini-sourced*: https://www.electronjs.org/docs/latest/api/content-tracing. → phase 0, for the KEY-621 freeze.
- **SQLite `mmap_size`.** SQLite's author: "you should never use mmap", because an I/O error kills the process instead of returning an error, and it uses more CPU in user space. **Checked**: https://sqlite.org/forum/forumpost/d3c42cefa5. → don't add it anywhere; review the poetry worker's use later.
- **Read-only corpora** can be opened with SQLite's `immutable=1` URI flag to skip locking checks. *Gemini-sourced* (weak link). A small, optional extra for the Sunnah, Quran and poetry databases; they're already opened only on use.

### Windows-specific
- **Defender real-time scanning** added 1.5–3 s to an Electron app's start in issue #29868, and 20–40 s for self-extracting portable builds; excluding the folder made it go away. **Checked**: https://github.com/electron/electron/issues/29868. BagLib ships an installer, not a portable exe. BagLib is **not code-signed** yet, and signing builds reputation with SmartScreen (*Gemini-sourced*: https://learn.microsoft.com/en-us/questions/5584097/how-to-bypass-windows-defender-smartscreen-even-af). Whether signing shortens Defender's scan: NO SOURCE FOUND.
- **First-run font scan** (DirectWrite) can take seconds on first launch. *Gemini-sourced*: https://groups.google.com/a/chromium.org/g/chromium-dev/c/6ieEIc33A6w. Only the first run after install; nothing to do but measure it on the packaged build.

## 4. Recommended path

Each phase is measured before and after with `scripts/startup-timing` on a copy of the real profile, cold (after a reboot, if the user agrees) and warm. A phase that doesn't show a gain is rolled back.

| Phase | What | Expected gain (*estimate*) | Risk | Size |
|---|---|---|---|---|
| 0 | Baseline: run `startup-timing` 5× warm on the current code, and once after a reboot; add a `--trace-startup` Chromium trace (Perfetto) for KEY-621, since `contentTracing` starts too late | — | none | S |
| 1 | Show Today sooner: drop the prayer-times gate (skeleton only inside the prayer card), skip the splash fade when ready, stop the hidden Feed preview and the streak stats on mount, load notepad notes only when used; ask for Today's data as soon as the page starts (Slack's pattern) | 0.2–0.5 s to a filled Today | low | S |
| 2 | Load heavy libraries only when used (cheerio, linkedom, js-mdict, docx, pdf-parse…), keep UI text out of the main process, keep `defuddle` in the Feed worker only | 0.25 s warm, much more cold | low | M |
| 3 | Open the window earlier: create it right after the database opens, so Chromium's GPU and page processes start while the rest runs (Electron #29868 measured ~1 s for the GPU process on Windows); start material-save recovery, planner reminders, add-on jobs, the page filter and storage watch after the window shows (Obsidian's `onLayoutReady` pattern) | 0.15–0.3 s, possibly more on Windows | medium | S–M |
| 4 | Don't open the Feed/Coursera sessions at start; attach the page filter when those sessions are first used; warm ad-blockers on first use or idle | 0.15–0.4 s, maybe the KEY-621 freeze | medium | S–M |
| 5 | Cache Today's cards: keep today's hadith and the last Quran page so Today doesn't start the Sunnah and Quran workers at launch | 0.3–0.7 s on Today's cards | low | M |
| 6 | Compile cache + minify the main bundle (tiny start file calls `module.enableCompileCache`) | ~0.1–0.15 s per start | low | S |
| 7 | Small clean-ups: prayer check every 15–30 s instead of 1 s, a lighter "today's books" query, ship one modesty-engine copy (install size), check `plugins: true` | small at start; less background CPU | low | S |
| 8 | Packaged-build check (with the first packaged build, KEY-591): time a cold start of the installed app with Defender on, and the first run after install (font scan); decide on code signing | tells us what testers will see | none | S |

What's not recommended:
- Custom V8 start-up snapshots: fragile with the native SQLite module and Electron upgrades, and much less needed once the main file is small.
- Moving the database into a separate utility process (VS Code / Signal style): a large change to the architecture. Phases 2–4 attack the same freeze more cheaply. Reconsider only if the KEY-621 trace shows the database itself is the cause.
- Turning on SQLite memory-mapping anywhere new.
- Replacing Next.js or Electron.

## 5. Risks and known failures to avoid
- Loading a library lazily can move a delay to the first time you use a feature (for example, the first Feed refresh). Measure that too.
- Showing the window before the add-on jobs start means the page must handle "not ready yet" answers. The add-on host already returns `addon-disabled` errors, and IPC handlers would need to wait for the database.
- Cached Today cards must refresh when the date, language or settings change.
- Compile cache inside the packaged `app.asar` has to be proven on a real packaged build.

## 6. Decisions for the user
1. Version one or after? Phases 0, 1, 2, 6 and 7 are small and low-risk and could go into version one before the first packaged build. Phases 3–5 touch start-up order and caching and are safer after the ship, or only if testers find start-up slow. Phase 8 rides with the first packaged build.
2. May the baseline include one cold run after a reboot of your PC? It's the case your testers will hit.
3. Code signing for Windows (a paid certificate) — later, but it affects how Windows treats the app on testers' PCs.

## 7. Open checks
- Electron-builder `files` lists only five `node_modules` packages, while the main bundle loads cheerio, linkedom and others from `node_modules`. Check that the first packaged build includes them (they're production dependencies, so electron-builder should add them, but nobody has checked a packaged build yet).
- Whether the KEY-621 freeze is the Feed/Coursera session start (trace, phase 0).
- Whether Node's compile cache works inside `app.asar` (phase 6, packaged build).

## 8. Results (KEY-740, 2026-12-18, Claude Code)

Measured with `scripts/startup-timing` (`BAGLIB_RENDERER=export`, the built page as in a packaged app) on a throwaway copy of the real profile (300 MB library, Sunnah corpus, Quran packs). Warm runs, median of runs 2–4; milliseconds from process start.

| Mark | Before | After |
|---|---|---|
| Electron ready | 610 | 296 |
| Window created | 686 | 333 |
| Page ready to show | 839 | 552 |
| Splash gone | 1180 | 869 |
| Hadith of today shown | 2197 | 828 |
| Quran card shown | 2219 | 1091 |
| Today fully filled | ~2200 | **1091** |
| Requests from the page at start | 109 | 102 |

Main-file load (time to `require` the bundle, `Module._load` timed): ~370 ms → ~157 ms with lazy libraries → ~110–120 ms with the compile cache.

What each phase did:
- **1 + 5, Today.** Today's hadith and the last Quran page are remembered (`src/renderer/utils/today-card-cache.ts`) and shown on first render; the hadith is keyed by civil date, language and the two sharh settings, the Quran card refreshes in idle time. The streak stats and the hidden Raqaiq preview are asked for only when they are shown; the notepad loads its notes when it is used. Kept: the prayer-times gate (under 1 ms) and the splash fade (it overlaps a screen that is already drawn).
- **2, lazy libraries.** `src/main/lazy-libs.ts` loads cheerio, linkedom, the feed extractor, js-mdict and Readability on first use (20 call sites switched, call shapes unchanged); the Word exporters and `dns/promises` load when used. A unit test fails if a heavy library is imported at the top of a main-process module again. `defuddle` was already a dynamic import. UI text stays in main: the gain was small once the compile cache was on.
- **3, window first.** The window opens right after the database, the add-on host and the asset protocols; save recovery, planner reminders and the storage watch run after it (~45 ms moved). The page filter only listens now, so it is installed before the window.
- **4, Feed/Coursera sessions.** Nothing opens them at start any more: the page filter is added when each session is created (`session-created`), and the page filter, frame filter and content shield recognise them by their folder (`src/main/services/browser/partition-session.ts`) instead of calling `session.fromPartition`. The KEY-613 ad-blocker warm-up at 4 s / 7 s is kept: it runs after Today is filled and saves the first Feed page a wait.
- **6, compile cache.** `src/main/boot.ts` is the new entry (`package.json` `main`): it turns on Node's compile cache under the profile and writes it 8 s after start (Electron's exit skips Node's own write). Minifying was tried and **rejected**: about 10 ms slower here, and crash stacks become unreadable.
- **7, clean-ups.** The reminder check still looks at snoozes every second but does the full prayer/rhythm check once per new minute. The modesty engine ships only the two LiteRT builds it can load (plain and compat); the threaded and JSPI builds (~24 MB) are dropped. Not done: a lighter "today's books" query (no measured cost) and removing `plugins: true` (no measured cost; it may still be needed for PDFs shown inside pages).

### Installed app (phase 8, 2026-12-18, with the user's go-ahead)

Installer built with `electron-builder --win nsis` into `release/key740` (2.1 GB; the 3 December build was left in place). Timed with `scripts/startup-timing/packaged.mjs`: it starts the installed files unchanged (`release/key740/win-unpacked/Baglib.exe`, what the installer lays down) with `--user-data-dir` set to a throwaway profile, window off-screen, marks over the DevTools protocol, in ms from launch. The NSIS installer itself was not run: it would have replaced the user's own installed copy. Running the packaged exe re-points the `baglib://` link handler (HKCU) to it; the earlier value was put back after the runs.

| Case | Splash gone | Hadith | Quran | Today filled |
|---|---|---|---|---|
| Fresh profile, very first start after the build | 1558–1911 | 10778–12236 | 1891–2231 | 10778–12236 |
| Fresh profile, later starts (median) | 727 | 672 | 1015 | 1015 |
| Copy of the user's library, warm (median) | 783 | 734 | 1022 | 1022 |
| Copy of the user's library, a new day's first start (cards not cached; median) | 762 | 1452 | 1715 | 1715 |

The packaged build was checked: the entry is `boot.js`, the compile cache works (folder written in the profile), cheerio and linkedom are inside `app.asar`, and only the two used LiteRT builds ship. This closes the first open check in section 7.

Found and fixed on the way: the hadith library counts every chapter when it opens (a GROUP BY over all 73,325 hadiths, reading most of the 1.5 GB file): ~0.5 s warm and many seconds after a restart, on every new day's first start. The counts are now kept in the profile (`cachedChapterSummaries`, keyed by the file's path, size and time). A new day's first start went from 2133–2311 ms to 1452–1790 ms (hadith).

Then the first start after installing (follow-up, same day). Probing each request over CDP after pushing the files out of the OS cache found the real cause: **chapters are loaded in the hadith worker, which opened its own copy of the corpus and counted every chapter again without the saved counts** — 8–10 s when the file isn't in memory, 0.5 s when it is (so warm runs hid it). Fixes:
- The worker gets the chapter counts from the main process (`SunnahSearchProcess` takes them; `ipc/sunnah.ts` `summariesFor`).
- The installer ships the counts (`scripts/sunnah-chapters/build.mjs`, run by `npm run package`; `<corpus>.chapters.json` in resources/sunnah), used only when its stamp (size + SHA-256 of the first MiB) matches the shipped file. Profile cache bumped to v2.
- A chapter is read from its own id range (counts now carry `first_id`/`last_id`; `NOT INDEXED` keeps SQLite on the rowid range), instead of every row of its book. A test compares every 10th chapter and the one non-contiguous chapter against the old query.

Measured after the fixes: cold chapter load 8.2–10.6 s → 0.12–0.17 s. Very first start after the build: hadith 10.8–15.3 s → **4.2 s**. A new day's first start on the library copy: hadith 1.45 s → **1.14 s** (median), ~0.3 s after the splash. Background caching of tomorrow's hadith was considered and **not built**: the gap left is ~0.3 s, and on a real new day the Quran card keeps its page.

The ~3 s freeze left on the very first start was **not** the Quran setup (its unpacking already runs in a worker). With `BAGLIB_FREEZE_PROFILE=1` the packaged app's freeze monitor showed 3242 ms inside `SunnahResearchCorpus.research` on the main process: related hadiths were fetched with `ORDER BY id LIMIT 1 OFFSET n`, which walks every row before n. The corpus ids are gapless (1..73,325; 638/638 sampled links matched id = position + 1), so the corpus checks that once at open (lone MIN and MAX on the rowid, total from the chapter counts) and looks the row up by id, keeping OFFSET for a corpus with gaps. A test compares both lookups on 40 hadiths of the real corpus.

Measured after this fix, installed build, fresh profile, files out of memory: **Today filled 1354–1646 ms on the very first start** (was 10.8–15.3 s), no freeze logged.

Not covered: a cold start after a reboot, first-run font scan on another PC, and code signing.

