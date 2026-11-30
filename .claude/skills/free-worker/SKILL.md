---
name: free-worker
description: Delegate a bounded coding or read-only research task in this repo to OpenCode running a verified FREE cloud model (OpenCode Zen), then review its diff independently before anything is kept. Use when the user or the orchestrator asks to "delegate", "use the free worker", "use OpenCode", or to offload a well-specified implementation, refactor, test-writing or code-reading task without spending paid tokens. Never use it for commits, pushes, Jira, schema or dependency changes, Electron/live runs, or anything needing user approval.
---

# Free worker (OpenCode + free cloud models)

OpenCode is an execution layer only. Claude Code stays responsible for planning, git, the board, Jira, review and the final report. This skill adds no new rules: `AGENTS.md` (via `CLAUDE.md`), `docs/agent-ops/orchestrator.md`, the board and the commit-lock protocol still apply in full. A delegated agent never gets an approval that Claude Code itself does not have.

## What is installed (verified 2026-11-13)

- OpenCode CLI v2.3.0, `npm install -g @opencode/cli`, user-level (no admin). Executable: `%APPDATA%\npm\node_modules\@opencode\cli\bin\opencode.exe` (`opencode` on PATH).
- Global config `~/.config/opencode/opencode.jsonc` with:
  - default model `opencode/deepseek-v4.1-flash-free`, sharing disabled;
  - a `readonly` agent (no edits, no shell) and a step cap on `build`;
  - hard-deny `policies` that no project config and no `--auto` can loosen. They block all `git`/`gh`, chained or nested shells (`&&`, `;`, `$(…)`, `bash`, `powershell`), destructive file commands, installs and downloads (`npm install`, `npx`, `curl`…), Electron, dev, build and live scripts, the bare full `npm test`, and secrets (`.env`, `*.pem`, `*.key`, `opencode auth`).
  - edit denies for `AGENTS.md`, `CLAUDE.md`, `CURRENT_TASK.md`, `IMPLEMENTATION_PLAN.md`, `docs/agent-ops/**`, `.claude/**`, `package*.json`, `tests/real-files/**`, plus no web fetch or search and no paths outside the working directory.
- Helper: `.claude/skills/free-worker/run-worker.mjs`. It handles model fallback, timeouts, bounded retries, JSON event capture and summaries, a zero-cost check, a check that the run stayed in the right directory, and temporary worktrees.

**Three traps the helper handles. Never call `opencode run` by hand for edits.**
0. **Any `opencode` command run without `--standalone` while workers are running can clone them.** It starts the background service, which finds the sessions still running in the shared database, says "The server restarted", and resumes each one: a second agent then does the same task at the same time and overwrites files. This happened on 2026-11-13: a GLM worker's twin rewrote a file after Claude's review and left a bug behind. The helper now passes `--standalone` to its `session export` check as well. While any worker runs, don't run `opencode models`, `session list` or other plain `opencode` commands. After parallel runs, re-check each file's timestamp against the run's end before reviewing, and check the session export for a "server restarted" message.
1. OpenCode identifies a project by its git history. Through the shared background service, a run started inside a git worktree **edits the main checkout instead**: seen twice in testing. The helper always passes `--standalone`.
2. OpenCode takes its directory from the `PWD` environment variable, not the process's working directory, so the helper sets `PWD` to `--cwd`. After each run it reads the session's recorded directory (`opencode session export`). It exits with code **5** (`outcome: "escaped"`) if the directory is not `--cwd`, or if any edit path falls outside it.

**Other notes:**
- OpenCode downloads ripgrep from GitHub by itself on first use (already done: `~/.cache/opencode/bin/rg.exe`).
- Commands like `opencode models` start a background service that holds about 500–700 MB of RAM. Stop it afterwards with `opencode service stop`; the helper does not need it.

No account, API key or payment method is configured, and none is needed for the free models. Never run `opencode auth login`, never add a provider key, and never pick a model without the `-free` suffix (except `big-pickle`). The helper refuses non-free ids. If the user ever wants a paid provider, that is their decision and their sign-in.

## Free models

All are OpenCode Zen models (provider id `opencode`). They need no login and cost $0, and they are "free for a limited time", so the list changes. Re-check with `opencode models` and the Zen docs (https://opencode.ai/docs/zen/) when a model disappears.

| Model id | Probe result (edit + shell + denies) | Data use (Zen docs) | Use for BagLib code |
|---|---|---|---|
| `opencode/deepseek-v4.1-flash-free` | pass, 25 s | zero retention, no training | **primary** |
| `opencode/glm-5.3-flash-free` | pass, 12 s | zero retention, no training | **quota fallback 1** |
| `opencode/minimax-m3.1-flash-free` | pass, 10 s | zero retention, no training | **quota fallback 2** |
| `opencode/longcat-2.5-free` | see below | not retained/trained; hosted in China; **100 req/day** | only if the user accepts |
| `opencode/beam-free` | see below | no training, kept 30 days | only if the user accepts |
| `opencode/big-pickle`, `iceman-free`, `mimo-v2.6-flash-free`, `flint-40b-free`, `inkling-2-small-free` | see below | data may be retained and **used for training** | no (toy tasks only) |
| `opencode/nemotron-3.5-lightning-free`, `nemotron-3.5-super-vl-free` | see below | NVIDIA trial terms: logged; "do not submit personal or confidential data" | no |

Probe results for every model are in `docs/agent-ops/reports/free-worker-setup.md`. That file is local only.

**Verdict for BagLib work (honest, from limited evidence):**
- **DeepSeek V4.1 Flash Free** is the only model tested on real BagLib tasks:
  - a read-only code investigation: accurate, verified against the source;
  - a small helper plus tests in a worktree, and one correction round: correct, clean, and it noticed a real edge case;
  - clean tool calls throughout.

  Worth using for bounded, well-specified slices.
- **GLM-5.3-Flash and MiniMax M3.1 Flash** each did one real BagLib task on 2026-11-13 (board snapping and mind-map layout). MiniMax's was correct. GLM's needed a bug fix (a y snap wiped out the x snap), though a cloned run caused part of that. DeepSeek's two tasks the same day were the cleanest. They are quota fallbacks only (see the standard below).
- All three are "flash" tier models: expect weaker multi-file reasoning than Codex or Claude, so use them for narrow tasks with exact file lists and strong tests. Not for cross-cutting features, architecture, RTL/visual work or anything you would not review line by line.
- The other nine are **not worth using for BagLib code**:
  - Big Pickle, Iceman, MiMo, Flint and Inkling may retain your code and **train on it**;
  - Nemotron runs under NVIDIA's logged trial terms;
  - Flint also fumbled its edit-tool calls;
  - LongCat (100 requests a day, China-hosted) and Beam (kept 30 days) are acceptable only with the user's explicit OK.
- Every free model is a limited-time promotion with unpublished quotas. Plan for one to disappear or start returning 429 at any time.

The only published limit is LongCat's 100 requests a day. Others are unpublished; users report a shared limit that returns HTTP 429 `FreeUsageLimitError`. One run uses many requests (one per tool step).

## Workflow

### 1. Decide whether to delegate

Delegate only a task that is:
- bounded: one feature slice, a refactor, tests, or a read-only investigation;
- testable with focused test files;
- confined to files no other agent or session holds. Check `docs/agent-ops/board.md` and `git status`.

Keep these here:
- anything needing user approval (schema, dependency, download, destructive action, commit, push);
- Electron or live UI verification;
- Jira and board updates;
- work needing secrets.

If the task is a board task, claim and checkpoint it on the board yourself, as the orchestrator. The worker never touches the board.

### 2. Write the implementation prompt

Write `prompt.md` in the scratchpad (never in the repo) containing:
- **Goal**: one or two sentences of user-visible behaviour.
- **Files**: the exact files to edit or create, and the files to read first (relevant contracts, i18n file `src/renderer/translations.ts`, nearby tests).
- **Constraints** specific to the task:
  - i18n keys for Arabic and English;
  - logical CSS properties;
  - no new entities, fields or dependencies;
  - nothing outside the listed files without saying so.
- **Acceptance criteria**, numbered and checkable.
- **Tests**: the focused command(s), e.g. `npm test -- tests/services/foo.test.ts`. Never the full suite.
- Anything already decided, so the worker does not re-decide it.

The helper prepends a fixed worker contract: one task only, no git, no protected files, no installs or Electron, i18n rules, and a closing `REPORT` block. That contract overrides `AGENTS.md`'s continuous-work and commit sections, which OpenCode would otherwise read automatically.

### 3. Pick where it runs

- **Read-only task:** run in the main checkout with `--agent readonly`. It cannot edit or use the shell.
- **Implementation task:** always in a temporary worktree, so the shared checkout, where Codex or other sessions may be editing, is never touched:
  ```bash
  node .claude/skills/free-worker/run-worker.mjs worktree-create fw-<short-name>
  ```
  - The worktree lands in `../Baglib-free-worker/<name>`, outside the repo.
  - It uses a detached HEAD, so no branch is created.
  - It shares `node_modules` through a junction (no install, no download).
  - It starts from `HEAD`, so other agents' uncommitted files are not in it. If the task depends on uncommitted work, say so in the prompt and copy only the needed files in, or wait until that work is committed.
- **Parallel work:** one worktree per worker, with disjoint file sets. Never two workers, or a worker and another agent, on the same files. Mind machine load: free-model runs are cloud-side and light, but run the focused tests one worktree at a time, and never while an Electron app run is active (`tasklist | grep -i electron`).

### 4. Launch

Run it in the background, since a run can take minutes:

```bash
node .claude/skills/free-worker/run-worker.mjs run --cwd "<worktree or repo path>" --prompt-file "<scratchpad>/prompt.md" --out "<scratchpad>/fw-<name>" --agent build --timeout 900 --retries 1
```

- **Standard (set by the user, 2026-11-13): DeepSeek first, always.** Every delegation, parallel ones included, starts on `opencode/deepseek-v4.1-flash-free`. GLM, then MiniMax, are used **only when DeepSeek hits a quota or rate limit**. Don't spread parallel workers across models, and don't pass `--models` to change the order for normal work. Use `--models` only when the user asks, or to keep running on a fallback once DeepSeek's quota is known to be spent.
- Timeouts kill the whole process tree.
- **`FreeUsageLimitError` is shared by every free model.** It was measured on 2026-11-13: after about 170 requests and roughly 400k input tokens across two sessions that day, DeepSeek, GLM and MiniMax all refused at once, each with `retryAfterMs` of about 3.5 hours. So the helper stops at once with `outcome: "free-limit"` and records `freeLimitResetsAt`; it does not burn calls on the other models. Partial edits from the cut-off run are kept for review. Plan big batches around this budget: roughly 15–20 small worker tasks per window.
- A different per-model quota or rate-limit error (a plain 429) switches to the next model at once.
- A hang, an error or an empty result retries the same model `--retries` times, then **stops** (exit 2) for Claude to look at. It does not move to another model, because the fallbacks are for quota only.
- A timeout after edits stops and returns the partial work for review instead of starting over on another model.
- The output directory holds `prompt.md`, raw `events-*.jsonl`, `stderr-*.txt` and `summary.json`. The summary records `modelUsed`, `attempts`, the tools called, `edits`, `denied`, `cost`, tokens, `finalText` and `report`.
- Exit codes:
  - 0: finished;
  - 2: every model failed;
  - 4: **non-zero cost seen** (stop, tell the user, do not retry);
  - 5: **escaped**, meaning the run edited outside `--cwd`. Stop, compare `git status` in the main checkout with what you saved before the run, remove only the worker's own new files, and report it.
- Save `git status --porcelain` of the main checkout before every implementation run, so an escape is easy to spot. Other agents change it too, so compare file by file, not wholesale.
- Focused tests: the repo runner (`npm test -- <file>`) uses Electron in node mode. While an Electron app run is active, give the worker `node --import tsx --test <file>` instead, which works for pure tests.

### 5. Review independently. Never trust the worker's report.

1. Read `summary.json`:
   - `cost` must be `0` and `modelUsed` must be a free id;
   - check `denied` (attempts to break the rules are a red flag);
   - check `report`.
2. Inspect the real changes yourself: `git -C <wt> status --short`, `git -C <wt> diff`, and `git -C <wt> ls-files --others --exclude-standard` for new files. Compare them with the files you allowed.
3. Review the diff the way you would review Codex's work:
   - the acceptance criteria;
   - correctness and edge cases;
   - i18n (no hard-coded strings; Arabic and English keys);
   - RTL with logical properties;
   - architecture (Work → Edition → Source, no new entities or fields);
   - no stray files and no secrets.
4. Run the focused tests yourself in the worktree, serially. Run type or lint checks only when the machine is free.

### 6. Corrections

If changes are needed, write a numbered fix list. Run it again in the same worktree, so the worker sees its own previous edits: a new `prompt.md` that says "previous attempt left these problems: 1… 2…". Allow at most 2 correction rounds. After that, fix it yourself or report it as blocked. Never let the worker loop unbounded.

### 7. Bring the result back and present it

1. Once the diff passes review, export it with `git -C <wt> diff > <scratchpad>/fw-<name>.patch`, including new files. Run `git -C <wt> add -N <new files>` first, so they show in the diff; that only touches the temporary worktree's index.
2. Before applying, check that the target files are not modified in the main checkout (`git status --short -- <files>`). If any are, stop and coordinate.
3. Apply with `git apply --check` first, then `git apply`, in the main checkout. That edits files only; it does not commit.
4. Remove the worktree: `node .claude/skills/free-worker/run-worker.mjs worktree-remove fw-<name>`. It removes the `node_modules` junction first, then the worktree.
5. Report to the user:
   - what changed and why;
   - the model used and its attempts;
   - the tests you ran and their results;
   - your review findings;
   - the remaining risks.

   Committing and pushing then follow the normal `AGENTS.md` rules, with the user's approval as required. Attribute the work honestly: the worker wrote it, and Claude reviewed and applied it.

## Switching models when a quota runs out

- Automatic: on a 429 or quota error, and only then, the helper moves from DeepSeek to GLM, then MiniMax.
- Manual, only while DeepSeek's quota is spent: pass `--models opencode/glm-5.3-flash-free,opencode/minimax-m3.1-flash-free` and go back to the default once it resets. Keep `"model"` in `~/.config/opencode/opencode.jsonc` set to DeepSeek.
- If all three zero-retention models are exhausted, stop and tell the user. Offer LongCat or Beam, with their data terms, only if the user agrees. Never fall back to a training-on-data or paid model by yourself.
- List what is currently available with `opencode models`. Free ids end in `-free`.

## Troubleshooting

- **A run prints nothing and hits the timeout.** `opencode run` reads piped stdin and waits for it to end. The helper spawns it with stdin closed. When calling it by hand from a script, add `< /dev/null`.
- **A piped or redirected command is blocked** (`… 2>&1 | tail`): that is the hard deny on redirects and pipes into shells. Workers run one plain command per call; the contract says so.
- **`permission.rejected: This non-interactive run cannot ask`** means a shell command needed approval in a run without `--auto` (the readonly agent, by design).
- **`Blocked by configuration policy`** means a hard deny worked. If a legitimate command is blocked, tell the user rather than loosening the policy yourself.
- Sessions are stored in `~/.local/share/opencode/opencode.db`. Runs are created `--archived`, and `opencode session list` / `delete` manage them.
