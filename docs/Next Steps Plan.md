# Next steps (2026-11-29)

Written by Claude Code after the KEY-155, 166, 202, 204, 487, 488 and 496 to 500 work. Order is by value for the user, not by size.

## 1. Needs the user (nothing can be done before)
| What | Why | Time |
|---|---|---|
| Read aloud (KEY-155): listen to Alba and Anna; add an Arabic voice in Windows and listen | Sound cannot be judged by an agent | 10 min |
| QUL (KEY-488): sign in once, then say "test the six kinds" | Their current files need an account; the local copies are used first | 5 min |
| Backups (KEY-64): one real Google sign-in; registrations for Microsoft and Dropbox | Only the owner can register an app | 10 to 30 min |
| App lock (KEY-500): turn it on once with Windows Hello | Windows Hello is never called in tests | 2 min |
| Decisions: KEY-168 reflections, KEY-171 a part-of-speech source, KEY-252 a munasabah source, KEY-210 the 100 ms target, KEY-493 the desktop rule | Product or source choices | |
| KEY-257 and KEY-461: a Coursera account; KEY-213: a real microphone | Their own account and device | |
| Installed build: one permission covers KEY-166, 202, 204, 210, 230, 485, 497 | New worker files must be in it: `backup-worker`, `anki-package-worker` | 1 h, agent |

## 2. Agents can do next, without a decision
1. **Auto-redaction with boxes the user confirms (KEY-501, uncommitted).** Built and unit-tested (`assets/pdf-editor/find_text.py`, operation `find-text`, the redact panel); still needs a live run of the panel in Arabic and English. Suggested agent: Antigravity.
2. Redacted files are still large: 113.5 MB became 90 MB of a 14.6 MB magazine. A lower picture resolution would be a decision for the user. Suggested agent: Claude Code.

Done on 2026-11-29 (KEY-501): sender checks, pauses at start, read-aloud speed, brackets in Arabic PDFs. KOReader: the user wants no more work on it.

## 3. Reminders the user asked for
KEY-431 (study notes in the AFFiNE editor) and KEY-406 (keep one or both modes for editing source text).

## How it was checked
Each item done today has a live script in `scripts/` that runs off-screen in a throwaway profile: `read-aloud-live`, `pdf-hub-live`, `pdf-redact-live`, `snapshot-live`, `ko-sync-live`, `app-lock-live`, `quran-views-live`. `tests/database/sql-statements.test.ts` checks every fixed SQL statement against the schema.
