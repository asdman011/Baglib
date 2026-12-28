# The designs of BagLib

This folder is the one place for every design. The design artifacts on claude.ai are private to the user, so other agents cannot open the links. Everything they show is here too: the same outline and the same pictures.

## Find a design

The user names a design by a number (`SUN-04`), by the name of a page (`sun-find-01-better`), or in words ("the search of the Sunnah"). One command finds all three and prints the paths of the pictures:

```
node docs/design/tools/design.mjs find SUN-04
```

Without the command: the letters before the number are in the table below, the outline behind them holds the words, and the outline names the pictures.

**Always look at the picture before you talk about a design or build it.** The words alone are not the design.

| What | Where | In Git |
| --- | --- | --- |
| Which designs there are, their links, states and answers | `designs.json`, and the table below | yes |
| The outline of a design: suggestions, scenarios, pages | `outlines/<key>.md` | yes |
| All suggestions that wait for the user | `suggestions.md` | yes |
| What the user decided about the look | `decisions.md` | yes |
| Colours, letters, sizes, and the rules for every screen | `DESIGN.md` in the main folder | yes |
| The parts in code: buttons, windows, menus | `DesignSystem.md` | yes |
| A picture of every page | `previews/<key>/<page>.webp`; open `previews/index.html` to see them all | **no** |
| The pages themselves, as HTML that can be edited | `canvases/<key>/<page>.dc.html` | **no** |

`previews/` and `canvases/` stay on this computer, because some pictures show pages of the user's real files. Never put them into Git, and never upload them anywhere (Jira, Confluence, a website). In a worktree they are missing: use those of the main folder, the first line of `git worktree list` (`find` does this by itself). A cloud agent has the outlines only, and says so.

## All designs

<!-- designs -->
<!-- /designs -->

## Build from a design

1. Read its outline, its plan if it has one, `decisions.md` and `DESIGN.md`. Look at the pictures in both languages.
2. Build only what is **approved**. A suggestion that waits is not a task. When the user says "LIB-03 yes", write it into `answers` in `designs.json` first: `"LIB-03": "Approved on 29 December 2026"`. Rejected suggestions are written there too, so that nobody brings them back.
3. Follow the drawing. When the code makes something else better, ask or say so; do not change it silently.
4. When it is built and checked, change the answer to `"Built on … (KEY-…)"`, run `save`, and compare the running screen with the picture.

## Change a design, or add one

1. A design that exists keeps its artifact, so that its link keeps working. Never delete or redraw a screen the user approved: mark it "built", "replaced by …" or "option not chosen".
2. Change the page in `canvases/<key>/`. The pages of the areas 01 to 21 are written by the scripts in `docs/agent-ops/design-atlas/` (on this computer only): change the script, not the page.
3. A new design gets an entry in `designs.json` and its pages in `canvases/<key>/`, with the `canvas.json` of the artifact.
4. Run `node docs/design/tools/design.mjs save <key>`. It writes the outline, the lists and the changed pictures.
5. Only Claude Code, signed in as the user, can change the artifact online. It reads the newest version first, because the user may have edited it by hand, and then writes the new `version` and `saved` into `designs.json`. Any other agent adds `"toSend": "what changed (date, agent)"` to the entry instead and tells the user.
6. When the user changed something online, Claude Code brings those pages back into `canvases/<key>/` and runs `save`.
7. Run `node docs/design/tools/design.mjs check` before you commit. It must say that all is up to date.

## Why it is built this way

Looked up on 28 December 2026:

- One text file with the exact colours and letters and the reasons behind them, kept with the code, so that people and agents follow the same look. The open [DESIGN.md format](https://github.com/google-labs-code/design.md/blob/main/docs/spec.md) is made for this; it is still marked alpha.
- A short rule in `AGENTS.md` that points to the design folder, in place of long rules inside it. Seen in several projects ([example](https://novelbytelabs.github.io/ArqonMaestro/development/codex-ui-ux-workflow)); a habit, not a standard.
- Pictures made by a tool are not source files and stay out of Git unless somebody plans for them ([example](https://raw.githubusercontent.com/Yeachan-Heo/gajae-code/master/docs/ui-design-visual-qa.md)). Here they also show private pages.
- Our own additions: a number for every suggestion, one name for a page everywhere (outline, picture, link), the user's answers in one file, and a check that finds what is out of date.
