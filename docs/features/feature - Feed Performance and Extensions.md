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

## Open (not done here)
- Promote to Library: offline images, feed-session downloads, note migration.
- Remote catalog cache/ETag/UI; rsshub; Unpaywall/EZproxy; FSRS from Feed; idle-sync pause; Discourse; Shorts toggle; rule editing; Feed Health view.
- RSS parsing still runs on the main process (~370 ms spread over a refresh of several feeds).
