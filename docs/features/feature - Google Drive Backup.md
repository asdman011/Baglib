# Feature: Google Drive backup and the advanced-user option (KEY-64)

Implemented 2026-11-29 by Claude Code. The earlier part of KEY-64 (catalog export, health, search rebuild) is in `Advanced Settings.md`.

## What the user gets

- **Sync and backup → Google Drive** (also Settings → "Google Drive backups"): sign in, back up now, list, restore, cancel, disconnect.
- **Advanced tools → Advanced user** (off by default, setting `advanced.user.v1`): a reading-only SQL console, resetting the library, and the kept libraries. The main process also refuses these while the option is off. The earlier tools on that page stay visible to everyone.

## Sign-in

- Desktop OAuth in the system browser: PKCE (S256), state, loopback redirect on 127.0.0.1 with a free port. It is the sign-in already used by the PDF cloud tools (`cloud-oauth.ts`), with its own vault slot `google-backup`.
- Scope: only `drive.file`. Google shows BagLib the files BagLib made and nothing else. The PDF tools keep their own, separate sign-in.
- The client ID is in `src/shared/drive-backup.ts`. It is public.
- **Client secret.** Google's token endpoint may ask for one even for a desktop client. It is never in the repository: the user types it in the panel's "Google setup". It is kept in the encrypted vault and is never returned to the renderer. Without it, the error names exactly this.
- Tokens and the secret are encrypted with the operating system's storage (`safeStorage`). Plain-text storage is refused.
- Disconnecting revokes the permission at Google (best effort) and removes the tokens. An ended sign-in is forgotten, and the panel asks to sign in again.

## The backup file

A ZIP, written and read in streams (`zip-file.ts`, Node's zlib, under 4 GB), with:

- `baglib.db`: a copy made with SQLite's backup API, without secrets, vacuumed, integrity-checked;
- `card-media`, `manuscript-assets`, `boards`, `note-voice`, `covers`, `lecture-shots`, `lecture-transcripts`;
- `manifest.json`: schema number, sizes and a SHA-256 for every file.

Not in it: book files, recordings, downloaded data; `private.*` settings, the app lock, the Coursera account, and every password, key or token field in any setting. BagLib adds no encryption of its own; the panel says so.

Upload is resumable (8 MB parts; it asks Drive how much arrived after a drop, up to four tries), and the stored size and MD5 are compared with the local file. The free space is checked before sending. BagLib never deletes a backup.

## Restore

1. Download: size and MD5 from Drive, then the SHA-256 stored with the file.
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

- `tests/services/drive-backup.test.ts` and `sql-console.test.ts`, against a stand-in for Google (`tests/helpers/fake-google.ts`).
- `scripts/drive-backup-live` (Arabic and English, 1280 and 480 px, real files, throwaway profile): four starts of the app covering backup, restore, reset and put back.

## Not verified

- A real Google sign-in and a real Drive. The user must do this in their own browser. Until then these are assumptions from Google's documentation: that this client needs (or does not need) the secret, that the Drive API is on for its project, and that the consent screen allows the user's account (an unverified app in testing mode allows only listed test users and ends the sign-in after 7 days).
- The restart button in an installed build (`app.relaunch` is replaced in the live run). In development the app may have to be started again by hand.
- Libraries near the 4 GB limit.
