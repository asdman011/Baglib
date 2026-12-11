# Feed and Coursera: freezes, blank browser, extensions (KEY-607, 2026-12-11)

## Verified findings (live profile and the user's own profile on disk)

1. **uBlock storage grew without limit.** `electron-chrome-extensions` (chrome-extension-api.preload.js) answers `chrome.storage.managed` with the extension's *local* storage. uBlock's `vAPI.adminStorage` copies managed storage into local storage under `cachedManagedStorage` on every start, so each start stored a copy of everything inside itself.
   - On 2026-12-11 the user's `Partitions/baglib-feed/Local Extension Settings/<uBlock id>` held 3.7 GB, with ~1 GB LevelDB tables. The Coursera session copy held 69 MB.
   - Reading that back stalls the app, and uBlock's blocking `webRequest` listener cannot answer meanwhile, so pages stay white.
   - **Fix:** `browser-namespace-post.preload.ts` replaces `storage.managed` with an empty read-only area. uBlock then overwrites `cachedManagedStorage` with `{}` itself. The live run reads back 2 bytes (`{}`).
2. **The MV3 rule shim switched uBlock off.** `dnr-shim.ts` attached `session.webRequest` handlers as soon as Bypass Paywalls Clean added session rules. Electron gives a session one request hook, so uBlock then saw no requests, and every request ran through JavaScript in the main process. `setSessionHasMv2WebRequest` existed but was never called.
   - **Fix:** `extension-loader.ts` `syncWebRequestOwner()` tells the shim when an enabled `webRequest` extension is loaded in a session. Live: uBlock blocks 25–26 requests on a BBC article, with no unprocessed request.
   - **Limit:** in a session where uBlock runs, Bypass Paywalls' declarative header rules are not applied (its content scripts still run).
3. **Coursera ran a DevTools Network listener on everything.** `attachPassiveCapture` sent an event to main for each request and received chunk (lecture video, images). **Fix:** the CDP `Fetch` domain pauses only `<origin>/api/*` and `<origin>/graphql*` responses with a JSON type and lets everything else pass.
4. **Coursera started the feed's extensions first.** `ensureBrowsingSessionReady` called `ensureFeedExtensionsReady`, loading a second copy of every extension into the feed session. Now it only registers the shared shim IPC.
5. **Clean Reader blocked the main process.** Defuddle with linkedom took ~240–300 ms on a news page. It now runs in `dist/main/feed-reader-worker.js`, falling back to in-process only where the worker is not built (unit tests).

## Measurements (scripts/feed-perf-live, off-screen, ar and en)

| Step | Main blocked before | After |
|---|---|---|
| Open built-in browser | 323 ms | 23–24 ms |
| Open article (Clean Reader) | 241–298 ms | measured in the worker run (see CURRENT_TASK) |

A fresh profile does not reproduce the user's multi-second freezes; those came from the bloated uBlock storage in the user's own profile (finding 1).

## Other gap-list fixes in this task
- A feed refresh waits for the feed session's extensions and cookies.
- The in-page selection bar, picker badge and right-click menu follow BagLib's language (Arabic RTL).
- The whole-source overview is updated in place; older duplicates go to the trash.
- Feed notes are read by a location-prefix query, not by loading the whole Library.
- MathML is kept with layout-only markup, and TeX script equations are kept as text.
- "Bypass extensions" sources open in `persist:baglib-feed-clean`, a session with no extensions.

## Follow-up (KEY-608, 2026-12-11)

### Freeze report after KEY-607 (verified / not reproduced)
- The user's log showed main-process stalls of 1515 ms and 532 ms with `feed:extract-reader×3` in flight, and 5370 ms with `search:get-fts-stats, pdf-editor:engine-status`. The "requests running" list names requests that *started* during the window, not the code that blocked, so it is not a cause.
- The live harness now records a CPU profile per step and has a cold "open article before extensions start" step. With a fresh profile, and again with a copy of the user's uBlock extension storage (958 MB, still being compacted after KEY-607), no step blocked the main process for more than ~80 ms. With the copied storage, uBlock took longer to become ready (a refresh waited 21 s), but in its own process.
- **Hypothesis (unverified):** the remaining stalls come from the user's dev profile state. The uBlock LevelDB still holds a 919 MB table from before the fix; it shrinks only as LevelDB compacts. A stale 156 MB uBlock folder (`gkgdmldlniapocidphkgelcimppkhaci`, unused since 2026-12-05) is also left in the feed partition and was not deleted.
- **Changes anyway:** cleaning stored article HTML (cached Clean Reader, YouTube and fallback paths) moved into the feed worker. RSS/Atom/JSON parsing moved into the feed worker as well (`adapters/rss-parse.ts`, no Electron imports). The feed's extensions start 1.5 s after the Feed opens, in the background, so they are running when the first article or the built-in browser opens.
- `MaxListenersExceededWarning: 11 destroyed listeners added to [WebContents]` comes from electron-chrome-extensions' `browserAction.addObserver`, which adds a `destroyed` listener each time the toolbar re-registers. It is harmless (the observer set dedupes) and was not changed.

### HaramBlur (verified)
- In the live run HaramBlur's service worker and offscreen document start, both models load ("Human/NSFW model warmed up"), its stylesheet is on the page, and it blurred 1 of 11 images on a BBC article.
- The user's own settings (read from their profile, not changed) are HaramBlur's defaults: on, blur women and explicit images, **not men**.
- It runs only in the built-in browser's session. Clean Reader and the rest of BagLib are BagLib's own pages, where no extension runs. App-wide blurring is the separate modesty-blur feature, which needs approval for a dependency and model download.
- On first install, HaramBlur opens its onboarding page as a new tab (seen in the run as a launchgood.com page).

### Old-news cleanup (new)
- Settings > Library > "Clean up old news": 1 day, 1 week, 14 days (default), 1 month, Never. Stored in the feed database's `feed_meta` (`cleanup.days`); no schema change.
- Removed: unread items older than the cutoff (published date, else fetch date). Kept: read, favourite, saved-for-later and listed items, items with a feed note, quote or highlight, and each source's 5 newest items.
- Runs when the Feed opens (at most hourly), after every refresh, and when the setting changes. A refresh does not re-add an item older than the cutoff once the source holds 5 items. Undated items that come back get a fresh fetch date (limit).

### Also added
- Source health panel (warning button with a count in the Feed sidebar): failing sources, the error, the last try, and Retry / Edit.
- Rules can be edited and switched on or off, and are described in the reader's language.

## Open (not done here)
- Promote to Library: offline images, feed-session downloads, note migration.
- Remote catalog cache/ETag/UI; rsshub; Unpaywall/EZproxy; FSRS from Feed; idle-sync pause; Discourse; YouTube Shorts toggle.


## KEY-609 (2026-12-11): HaramBlur 0.6, blank first loads, refresh article

**Verified findings:**
- HaramBlur 0.6.14 fails in Electron for two reasons:
  - content scripts have no `chrome.storage.sync` (Chromium error "sync is not available in this instance of Chrome");
  - BagLib's offscreen document (`offscreen-shim.ts`, a hidden BrowserWindow) exposes a `chrome.storage` that has only empty, non-writable `managed`/`sync` areas.
- Its offscreen detector (LiteRT, WebGPU) works once storage exists. The content script talks to it directly over `runtime.connect` ports, which Electron routes correctly.
- `identity` / Google sign-in is only for its paid tier; the free tier blurs without it.

**Fix:** `extension-compat.ts` loads such extensions from a compatibility copy whose added scripts provide the missing storage. See CURRENT_TASK.md KEY-609.

**Hypothesis (not verified):** the white first loads come from page scripts that run before blockers and cookies are ready. The one automatic retry addresses that symptom; it was not reproduced in a test run.


## KEY-613 (2026-12-11): HaramBlur in the Feed, whole article on first click, Coursera first page

**Verified findings:**
- **Saved workers persist across runs.** Chromium keeps an extension's registered service worker, and its script, in the session between runs. A worker registered before BagLib's compatibility copy existed kept starting from the saved script and failed. Renaming the worker file did not help; clearing the origin's `serviceworkers` storage before loading did. The test rebuilds this state with `BAGLIB_SEED_WITHOUT_COMPAT=1`.
- **Extensions cannot reach Clean Reader.** It is BagLib's own page, so extension content scripts never run there. The answer is a reader setting that blurs pictures until clicked, automatic while HaramBlur is on.
- **Cold-start waits.** A cold first article fetch can time out while the session starts. Coursera and the feed browser waited up to 8 s for extensions before loading anything. Now extensions start soon after launch, and a page waits at most 2.5 s.
