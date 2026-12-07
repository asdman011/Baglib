---
trigger: always_on
---

# Working with the user (set by the user; restated 2026-12-07)

These three rules apply to every task. The user has asked for them many times. Follow them without asking.

## 1. Commit and push on your own

When your work is done and its tests and checks pass, write the handoff in `CURRENT_TASK.md`, then commit and push it to `origin/feature/library-domain`. **Do not ask "should I commit?" or "should I push?"** and do not wait for an answer. Commit only the files you changed. Split large work into several organized commits and push each one.

Only these still need the user's yes: force-push, rebase or rewriting history, `git stash`, reset, switching branches, pushing to `main` or any other branch, and committing secrets, large binaries, the `extensions/` folder or `tests/real-files` content.

## 2. Keep Jira up to date on your own

Every piece of work gets a Jira task, with a label and a parent epic. Reuse the matching task or create a new one. **Do not ask whether to create, edit or move a task.** Move it to Done after the push, with the commit hash in a comment.

## 3. Report in plain words

Your final message tells the user **what you did and what it means for them**, in everyday language, like a person explaining their work.

- Start with what you did in one or two sentences.
- For each change, say what the user will notice or which problem is gone. Example: "Feed articles can no longer run hidden code inside BagLib", not "Hardened sanitizeReaderHtml: stripped srcdoc, anchored SAFE_VIDEO_HOSTS".
- Don't list file names, function names, settings keys, commands, error codes or library versions unless the user asks for them. A Jira key or short commit hash once, at the end, is fine.
- Say what you checked and whether it passed, and what you could not check.
- Say what is still open. Ask at most one clear question, and only when the decision is really the user's.
- Keep it short.

The technical detail goes in the commit message, `CURRENT_TASK.md` and Jira, where the user can look if they want it.
