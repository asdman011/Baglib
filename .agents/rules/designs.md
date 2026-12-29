---
trigger: always_on
---

# Designs live in one place (set by the user, 2026-12-28)

Every design of BagLib, with its outline, its pictures and the user's decisions, is in `docs/design/`. Start at `docs/design/README.md`.

- When the user names a design (`SUN-04`, the name of a page, or a few words), run `node docs/design/tools/design.mjs find SUN-04`. Look at the pictures it names before you answer or build.
- Before visual work, read `DESIGN.md`, `docs/design/decisions.md` and the outline of that screen.
- Build only what is approved. A suggestion that waits is not a task.
- The full rule is in `AGENTS.md`, "Designs live in one place".

## After a change that can be seen

1. New pictures only of the screens the change really touches, in English and Arabic. Never retake a whole area for a small repair, and take none for a change nobody can see.
2. **You cannot change the artifacts on claude.ai**: Antigravity has no connection to them. Bring the copy in `docs/design/` up to date, then run `node docs/design/tools/design.mjs tosend <key> "what changed (KEY-…, Antigravity)"`. This step is not optional.
3. No pictures possible? `node docs/design/tools/design.mjs late <key> "what changed (KEY-…)"`. Never leave it silent.
4. Say in your report and in the handoff that the artifact online is still to be sent. Never write that it is updated. A Claude Code session sends it.
