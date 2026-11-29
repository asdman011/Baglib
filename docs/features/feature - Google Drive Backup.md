# Feature: cloud backup and the advanced-user option (KEY-64)

Implemented 2026-11-29 by Claude Code. The earlier part of KEY-64 (catalog export, health, search rebuild) is in `Advanced Settings.md`.

## What the user gets

- **Sync and backup → Cloud backup** (also Settings → "Cloud backup"): Google Drive, OneDrive, Dropbox and Nextcloud. Sign in with a button, back up now, list, restore, cancel, disconnect.
- **Manual connection** (the earlier Cloud storage tab): WebDAV, S3, Box, SMB, SFTP, and connections typed in earlier.
- **Advanced tools → Advanced user** (off by default, setting `advanced.user.v1`): a reading-only SQL console, resetting the library, the kept libraries, and the registration fields of the backup providers. The main process also refuses these while the option is off.

## Sign-in: a small browser window

Nobody types a provider's password or token into BagLib.

- `sign-in-window.ts` opens a small window (520 x 720) of the user's own default browser, with their normal profile, so saved passwords and autofill work. Never an Electron window: Google refuses those, and saved passwords are not there.
- Which browser: Electron's `getApplicationInfoForProtocol('https://')` on Windows. Edge, Chrome, Brave, Vivaldi and Chromium are started with `--app` (argument array, no shell). Any other browser, any other system, or a failed start gets a normal tab.
- **Verified 2026-11-29** with Edge on a throwaway profile: a browser that is already running ignores `--window-size` (the window came up at the size of the last one, 1200 x 800). So the window first loads a page of ours on 127.0.0.1 (unguessable address, half a minute, strict CSP) that resizes itself and then goes to the provider. That gave 520 x 720 with Edge already running. The provider's address is therefore not on the command line either.
- Only https pages of Google, Microsoft and Dropbox, and the Nextcloud host the user typed, are ever opened.
- After sign-in the window shows "You can close this window" (Arabic or English) and BagLib comes forward. While waiting, BagLib offers "Open again" and "Cancel".
- The PDF cloud tools use the same window.

| Provider | Sign-in | Permission | Needs |
|---|---|---|---|
| Google Drive | OAuth, PKCE, 127.0.0.1 (any port) | `drive.file`: BagLib's own files | the client ID in the code; maybe a secret (below) |
| OneDrive | OAuth, PKCE, `http://localhost` (any port) | `Files.ReadWrite.AppFolder`: BagLib's folder | a registration |
| Dropbox | OAuth, PKCE, no secret, `http://localhost:43820` | an "App folder" app: BagLib's folder | a registration |
| Nextcloud | Login Flow v2; the server gives an app password | all the user's files; BagLib uses one folder | only the server's address |

- Tokens and app passwords are in the encrypted vault (`safeStorage`; plain-text storage is refused), in slots of their own, with renewal (Microsoft's rotated refresh tokens included). An ended sign-in is forgotten and the panel asks again. Disconnecting revokes at Google, Dropbox and Nextcloud; Microsoft has no address for that.
- **Box:** its documentation (read 2026-11-29) shows the token exchange only with a client secret and does not mention PKCE. An app on a user's computer cannot keep a secret, so no Box sign-in is offered; the panel says so. WebDAV, S3 and KOReader have no browser sign-in.
- **Google's client secret:** the field appears only after Google refused for lack of it, or in the advanced-user option. The secret is never in the repository and never returned to the renderer.
- **No application ID:** OneDrive and Dropbox say that sign-in is not set up yet; there is nothing to type. An advanced user can enter an ID in the panel; for everybody, put it into `BACKUP_APP_IDS` in `src/shared/drive-backup.ts`.
- **Connections typed in earlier** are untouched. Finding: the old token connector for Google Drive, Dropbox, OneDrive and Box, and SMB and SFTP, has never been able to store a file (`GenericCloudProvider` returns false for every transfer); it can only test. The manual tab now says so and its backup buttons are off there. Nextcloud, WebDAV and S3 typed in earlier work as before.

### Registrations only BagLib's owner can make

**Microsoft (OneDrive)**
1. Open entra.microsoft.com → App registrations → New registration. Name: BagLib.
2. Account types: any organizational directory **and personal Microsoft accounts**.
3. Redirect URI: platform **Public client/native (mobile & desktop)**, address `http://localhost/baglib-oauth`.
4. API permissions → Microsoft Graph → Delegated: `Files.ReadWrite.AppFolder` and `offline_access`.
5. Authentication → Allow public client flows: Yes. No secret is needed.
6. Copy the **Application (client) ID**.

**Dropbox**
1. Open dropbox.com/developers/apps → Create app → Scoped access → **App folder**. Name: BagLib (must be unique).
2. Permissions: `account_info.read`, `files.metadata.read`, `files.content.read`, `files.content.write` → Submit.
3. Settings → Redirect URIs: `http://localhost:43820/baglib-oauth`. Allow public clients (PKCE): Allow.
4. Copy the **App key** (not the secret).

**Google** (registered already): the Drive API on, and the user's account among the test users while the app is in testing. **Nextcloud, Box:** nothing.

## The backup file

A ZIP, written and read in streams (`zip-file.ts`, Node's zlib, under 4 GB), with:

- `baglib.db`: a copy made with SQLite's backup API, without secrets, vacuumed, integrity-checked;
- `card-media`, `manuscript-assets`, `boards`, `note-voice`, `covers`, `lecture-shots`, `lecture-transcripts`;
- `manifest.json`: schema number, sizes and a SHA-256 for every file.

Not in it: book files, recordings, downloaded data; `private.*` settings, the app lock, the Coursera account, and every password, key or token field in any setting. BagLib adds no encryption of its own; the panel says so.

Uploads go in parts of about 8 MB. After a drop the provider is asked how much arrived (up to four tries). The stored file is compared with the local one: MD5 (Google), Dropbox's content hash, SHA-256 where OneDrive gives it, the size at Nextcloud. The free space is checked before sending. BagLib never deletes a backup.

Google keeps the facts of a backup (schema, books, annotations, SHA-256) as file properties. The others keep them in the file's name, `BagLib 2026-11-29 09-12-33 v61 b6 n0 <start of the SHA-256>.zip`, so the list needs no other file. A renamed file is no longer listed.

## Restore

1. Download: size and checksum from the provider, then the SHA-256 recorded with the file.
2. Check: every ZIP entry is one the manifest names, under a known folder, with its size and SHA-256; unsafe names are refused; a backup of a newer schema is refused.
3. Rehearse: the database copy is opened, integrity-checked, migrated to this version and checked again. The device's own sign-ins, keys and app lock are put into it.
4. Only then is it left in `data/pending-database/`. Nothing is replaced yet, and it can still be cancelled.
5. At the next start, before anything opens the database, the current library (with its WAL) moves to `data/kept-databases/` and the new one takes its place. If it cannot be opened, the old one goes back. A cut-off start continues at the next one.
6. Files beside the database are added only where missing; existing ones are never overwritten.

Why at a restart: several services keep the open database for the life of the app. The older local snapshot restore swaps it while they run; that code was not changed.

## Reset

"Reset" is the same swap with no prepared file: a new library gets the migrations and the seed at the next start. The user types a word to confirm. The old library is kept, and "Put back" prepares it (copied, checked, rehearsed) for another restart.

## SQL console

One statement, in its own process, against a read-only connection. Accepted: SELECT, WITH, VALUES, EXPLAIN and information PRAGMAs that SQLite itself reports as reading and returning rows. 500 rows, 2,000 characters a cell, 15 seconds, and a Stop button that ends the process.

KEY-64 says "direct SQL query console"; writing statements were left out on purpose, because one mistaken statement could destroy the library.

## Verified

- `tests/services/{drive-backup,cloud-backup,sign-in-window,sql-console,pdf-cloud}.test.ts`, against stand-ins (`tests/helpers/fake-google.ts`, `fake-clouds.ts`).
- `scripts/drive-backup-live` (Arabic and English, 1280 and 480 px, real files, throwaway profile): four starts of the app covering every provider, the manual forms, backup, restore, reset and put back. The browser is replaced there; harness runs can never start the user's browser.

## Not verified

- A real sign-in with any provider, and real Drive, OneDrive, Dropbox and Nextcloud storage.
- The small window as BagLib itself starts it in the user's own profile. The way it is made was measured with a throwaway Edge profile only; Chrome and Brave were not tried.
- Microsoft's pages disagree on whether `Files.ReadWrite.AppFolder` is enough for work and school accounts. Dropbox's documentation names `localhost`, so that is what is used. An answer to `localhost` reaches BagLib's IPv4 listener through the browser's own fallback.
- The restart button in an installed build (`app.relaunch` is replaced in the live run). In development the app may have to be started again by hand.
- Libraries near the 4 GB limit.
