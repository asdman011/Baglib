# Next steps (2026-11-29)

Written by Claude Code after the KEY-155, 166, 202, 204, 487, 488 and 496 to 500 work. Order is by value for the user, not by size.

## 1. Needs the user (nothing can be done before)
| What | Why | Time |
|---|---|---|
| Read aloud (KEY-155): listen to Alba and Anna; add an Arabic voice in Windows and listen | Sound cannot be judged by an agent | 10 min |
| QUL (KEY-488): sign in once, then say "test the six kinds" | Their current files need an account; the local copies are used first | 5 min |
| Backups (KEY-64): one real Google sign-in; registrations for Microsoft and Dropbox | Only the owner can register an app | 10 to 30 min |
| KOReader (KEY-498): one real device or server, one PDF and one EPUB | Built from KOReader's source, tried on a stand-in only | 10 min |
| App lock (KEY-500): turn it on once with Windows Hello | Windows Hello is never called in tests | 2 min |
| Decisions: KEY-168 reflections, KEY-171 a part-of-speech source, KEY-252 a munasabah source, KEY-210 the 100 ms target, KEY-493 the desktop rule | Product or source choices | |
| KEY-257 and KEY-461: a Coursera account; KEY-213: a real microphone | Their own account and device | |
| Installed build: one permission covers KEY-166, 202, 204, 210, 230, 485, 497 | New worker files must be in it: `backup-worker`, `anki-package-worker` | 1 h, agent |

## 2. Agents can do next, without a decision
1. **Auto-redaction that works on any page.** The engine refuses pages it cannot verify (47 of 240 in one book). Find the words with BagLib's own text positions, show the boxes for the user to confirm, then redact them as boxes. Never without the user seeing the boxes. Suggested agent: Claude Code (it knows the redaction code).
2. **Check the sender of every call to the main process.** 23 of the IPC files do not; pages inside BagLib (clips, courses) have no bridge today, so this is a second line of defence. Wrap registration in one place and run every live harness. Suggested agent: Codex, with review.
3. **KOReader position on opening.** A further position on the server changes the progress but does not move the page. Offer "go to page N" as a notice; map xpointers to chapters. Suggested agent: Codex.
4. **Read aloud speed.** A new speed starts with the next sentence. Suggested agent: Antigravity.
5. **Size of redacted files.** 14.6 MB became 113.5 MB. Recompress the page images after the check, then check again. Suggested agent: Antigravity.
6. **Brackets in Arabic PDF lines** can come out mirrored. Suggested agent: Antigravity.
7. **A pause of 0.8 s** on the first setting written after start, on the user's library. Find out which setting. Suggested agent: Codex.

## 3. Reminders the user asked for
KEY-431 (study notes in the AFFiNE editor) and KEY-406 (keep one or both modes for editing source text).

## How it was checked
Each item done today has a live script in `scripts/` that runs off-screen in a throwaway profile: `read-aloud-live`, `pdf-hub-live`, `pdf-redact-live`, `snapshot-live`, `ko-sync-live`, `app-lock-live`, `quran-views-live`. `tests/database/sql-statements.test.ts` checks every fixed SQL statement against the schema.
