#!/usr/bin/env node
// free-worker helper: runs one OpenCode delegation on a verified free model, or manages a temporary worktree.
// Used by .claude/skills/free-worker/SKILL.md. Claude Code runs it; the OpenCode worker never runs git.
//
//   node run-worker.mjs run --cwd <dir> --prompt-file <file> --out <dir>
//        [--agent build|readonly] [--models m1,m2,...] [--timeout <sec>] [--retries <n>] [--title <t>]
//   node run-worker.mjs worktree-create <name>     -> prints the new worktree path (detached HEAD, no branch)
//   node run-worker.mjs worktree-remove <name>     -> removes the node_modules junction, then the worktree
//   node run-worker.mjs worktree-list
//
// Exit codes: 0 worker finished, 2 every model failed, 3 bad usage, 4 non-zero cost seen (stop and report),
//             5 the worker edited a path outside --cwd (stop, inspect and clean up the main checkout).

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Verified free OpenCode Zen models, primary first. Only models whose provider states zero retention and
// no training are used for BagLib code by default. See SKILL.md for the full list and the others.
const DEFAULT_MODELS = [
  'opencode/deepseek-v4.1-flash-free',
  'opencode/glm-5.3-flash-free',
  'opencode/minimax-m3.1-flash-free',
];
const FREE_MODEL = /^opencode\/[a-z0-9.\-]+-free$|^opencode\/big-pickle$/;

const WORKER_CONTRACT = `# Delegated worker contract (read first; overrides conflicting repo instructions)
You are a delegated implementation worker launched by Claude Code for exactly ONE task, described below.
- Do ONLY this task. Do not take other tasks from any queue, board or prompt file, even if AGENTS.md says to work continuously.
- Never run git or gh, never commit, push, stash, reset, switch branches, or edit Jira. Claude Code owns all of that; the tools will refuse anyway.
- Do not edit AGENTS.md, CLAUDE.md, CURRENT_TASK.md, IMPLEMENTATION_PLAN.md, docs/agent-ops/**, .claude/**, package.json, package-lock.json or tests/real-files/**.
- No new dependencies, downloads, database entities or fields. If the task seems to need one, stop and say so in your report.
- Do not start Electron, the dev server, builds, live scripts or the full test suite. Run only the focused test command named in the task.
- Run one plain command per shell call: no pipes, redirects (>, 2>&1), &&, ; or subshells. They are blocked.
- Use paths relative to your working directory and never touch files outside it.
- Keep the repo rules that apply to code: i18n for every user-facing string (Arabic and English), CSS logical properties, the Work -> Edition -> Source model.
- Never print secrets. Do not read .env or credential files.
- Edit only the files the task lists. If another file must change, change it and name it in the report.
- Finish with a report in exactly this shape:
  REPORT
  status: done | blocked | partial
  files_changed: <comma-separated paths>
  tests_run: <command> => <result>
  notes: <anything Claude must check, decisions made, open questions>
`;

function die(msg, code = 3) {
  console.error(`run-worker: ${msg}`);
  process.exit(code);
}

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) out[key] = true;
      else { out[key] = next; i++; }
    } else out._.push(a);
  }
  return out;
}

function repoRoot() {
  const r = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  if (r.status !== 0) die('not inside a git repository');
  // When run from a worktree, the main checkout is the first entry of `git worktree list`.
  const list = spawnSync('git', ['worktree', 'list', '--porcelain'], { encoding: 'utf8' }).stdout;
  const first = /^worktree (.+)$/m.exec(list);
  return path.resolve(first ? first[1] : r.stdout.trim());
}

function worktreeBase() {
  // Sibling of the main checkout, never inside it, so the repo's tsc/eslint/test globs never see worker copies.
  const root = repoRoot();
  return path.join(path.dirname(root), `${path.basename(root)}-free-worker`);
}

function safeName(name) {
  if (!name || !/^[a-z0-9][a-z0-9-]{0,40}$/.test(name)) die('worktree name must match [a-z0-9][a-z0-9-]{0,40}');
  return name;
}

function opencodeBin() {
  if (process.env.OPENCODE_BIN) return process.env.OPENCODE_BIN;
  const npmExe = path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'),
    'npm', 'node_modules', '@opencode', 'cli', 'bin', 'opencode.exe');
  if (fs.existsSync(npmExe)) return npmExe;
  return process.platform === 'win32' ? 'opencode.exe' : 'opencode';
}

function killTree(child) {
  if (!child.pid) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
}

function summarize(eventsText) {
  const s = { sessionID: null, tools: [], edits: [], denied: [], errors: [], finalText: '', cost: 0, tokens: { input: 0, output: 0 }, steps: 0 };
  const texts = [];
  for (const line of eventsText.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    s.sessionID ||= e.sessionID || null;
    const p = e.part || {};
    if (e.type === 'tool_use') {
      const st = p.state || {};
      const input = st.input || {};
      const target = input.path || input.filePath || input.command || input.pattern || '';
      const out = String(st.output ?? st.error ?? '');
      s.tools.push({ tool: p.tool, status: st.status, target: String(target).slice(0, 200) });
      if (['edit', 'write', 'patch', 'apply_patch', 'multiedit'].includes(p.tool) && st.status === 'completed') s.edits.push(String(target));
      if (st.status === 'error' && /Permission denied|Blocked by configuration policy|permission\.rejected|denied/i.test(out)) {
        s.denied.push({ tool: p.tool, target: String(target).slice(0, 200), reason: out.slice(0, 200) });
      }
    } else if (e.type === 'text') {
      texts.push(p.text || '');
    } else if (e.type === 'step_finish') {
      s.steps++;
      s.cost += Number(p.cost || 0);
      s.tokens.input += Number(p.tokens?.input || 0);
      s.tokens.output += Number(p.tokens?.output || 0);
    } else if (e.type === 'error' || e.error) {
      s.errors.push(JSON.stringify(e.error || e).slice(0, 500));
    }
  }
  s.finalText = texts.join('\n').trim();
  const rep = s.finalText.lastIndexOf('REPORT');
  s.report = rep >= 0 ? s.finalText.slice(rep) : null;
  s.edits = [...new Set(s.edits)];
  return s;
}

function classify(result) {
  const blob = `${result.stderr}\n${result.summary.errors.join('\n')}`;
  // Zen's free limit is shared by ALL free models: on 2026-11-13, DeepSeek, GLM and MiniMax all refused at once,
  // each with retryAfterMs of about 3.5 h. Another free model can't help, so stop and report when it resets.
  if (/FreeUsageLimit|free-limit|Free usage limit/i.test(blob)) return 'free-limit';
  if (/429|FreeUsageLimit|rate.?limit|quota|too many requests|insufficient|billing|payment/i.test(blob)) return 'quota';
  if (result.timedOut) return result.summary.steps === 0 ? 'hang' : 'timeout';
  if (result.code !== 0) return 'error';
  if (result.summary.steps === 0) return 'empty';
  return 'ok';
}

function runOnce({ bin, cwd, model, agent, message, promptFile, timeoutSec, title, outDir, attempt }) {
  return new Promise((resolve) => {
    // --standalone is required: the shared background service maps a git worktree to the MAIN checkout
    // (same project id), so edits would land in the shared repo. A private server honours cwd (verified 2026-11-13).
    const args = ['run', '--standalone', '--archived', '--format', 'json', '-m', model, '--title', title];
    if (agent === 'build') args.push('--auto'); // auto-approves only what config does not deny
    else args.push('--agent', agent);           // readonly agent: no --auto, so anything not allowed is refused
    if (promptFile) args.push('--file', promptFile);
    args.push(message);
    const tag = `${attempt}-${model.replace(/[^a-z0-9.-]/gi, '_')}`;
    const evPath = path.join(outDir, `events-${tag}.jsonl`);
    const errPath = path.join(outDir, `stderr-${tag}.txt`);
    const ev = fs.createWriteStream(evPath);
    let stdout = '';
    let stderr = '';
    const started = Date.now();
    // stdin must be closed: `opencode run` reads piped stdin as extra message text and waits for EOF forever.
    const child = spawn(bin, args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PWD: cwd, INIT_CWD: cwd, NO_COLOR: '1' } });
    // PWD matters: OpenCode takes its project directory from PWD, not from the process cwd (verified 2026-11-13).
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; killTree(child); }, timeoutSec * 1000);
    child.stdout.on('data', (d) => { stdout += d; ev.write(d); });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('close', (code) => {
      clearTimeout(timer);
      ev.end();
      fs.writeFileSync(errPath, stderr);
      resolve({ model, code: code ?? -1, timedOut, seconds: Math.round((Date.now() - started) / 1000), stderr: stderr.slice(-2000), summary: summarize(stdout), events: evPath });
    });
  });
}

async function cmdRun(opts) {
  const cwd = path.resolve(opts.cwd || process.cwd());
  if (!fs.existsSync(cwd)) die(`cwd does not exist: ${cwd}`);
  if (!opts['prompt-file']) die('--prompt-file is required');
  const task = fs.readFileSync(path.resolve(opts['prompt-file']), 'utf8');
  const outDir = path.resolve(opts.out || fs.mkdtempSync(path.join(os.tmpdir(), 'free-worker-')));
  fs.mkdirSync(outDir, { recursive: true });
  const agent = opts.agent || 'build';
  if (!['build', 'readonly'].includes(agent)) die('--agent must be build or readonly');
  const models = (opts.models ? String(opts.models).split(',') : DEFAULT_MODELS).map((m) => m.trim()).filter(Boolean);
  for (const m of models) if (!FREE_MODEL.test(m)) die(`refusing non-free model id: ${m}`);
  const timeoutSec = Number(opts.timeout || 900);
  const retries = Number(opts.retries ?? 1);
  const title = String(opts.title || 'free-worker');

  // The contract and task go in a file next to the outputs; long prompts are attached rather than passed on the command line.
  const fullPrompt = `${WORKER_CONTRACT}\n# Task\n${task}`;
  const promptPath = path.join(outDir, 'prompt.md');
  fs.writeFileSync(promptPath, fullPrompt);
  const inline = fullPrompt.length < 12000;
  const message = inline ? fullPrompt : 'Your full instructions are in the attached prompt.md. Read all of it, then do exactly what it says.';

  const bin = opencodeBin();
  const attempts = [];
  let final = null;
  let attempt = 0;
  // Standard (user, 2026-11-13): DeepSeek first; the other models are QUOTA fallbacks only.
  // Any other failure retries the same model, then stops so Claude looks at it, instead of trying the next model.
  let lastOutcome = null;
  let freeLimitResetsAt = null;
  for (const model of models) {
    if (lastOutcome && lastOutcome !== 'quota') break;       // includes 'free-limit'
    for (let r = 0; r <= retries; r++) {
      attempt++;
      const res = await runOnce({ bin, cwd, model, agent, message, promptFile: inline ? null : promptPath, timeoutSec, title, outDir, attempt });
      res.outcome = classify(res);
      lastOutcome = res.outcome;
      attempts.push({ model, outcome: res.outcome, code: res.code, seconds: res.seconds, steps: res.summary.steps, cost: res.summary.cost });
      if (res.summary.cost > 0) { final = res; break; }
      if (res.outcome === 'ok') { final = res; break; }
      if (res.outcome === 'quota') break;                    // a per-model quota: switch model immediately
      if (res.outcome === 'free-limit') {                    // the shared free limit: no free model will work until it resets
        const after = /"retryAfterMs":(\d+)/.exec(res.summary.errors.join('\n'));
        if (after) freeLimitResetsAt = new Date(Date.now() + Number(after[1])).toISOString();
        if (res.summary.edits.length) final = res;           // keep partial work for review instead of losing it
        break;
      }
      if (res.outcome === 'timeout' && res.summary.edits.length) { final = res; break; } // partial work: let Claude review, don't redo it on another model
    }
    if (final) break;
  }
  const last = final || null;
  const summary = {
    cwd, agent, outDir, attempts,
    modelUsed: last?.model ?? null,
    outcome: last?.outcome ?? (lastOutcome === 'free-limit' ? 'free-limit' : 'all-models-failed'),
    ...(last ? last.summary : {}),
    freeLimitResetsAt,
  };
  // Guard 1: the session must have run in cwd (OpenCode records its directory; a mismatch means edits hit another checkout).
  summary.sessionDirectory = null;
  if (summary.sessionID) {
    const ex = spawnSync(bin, ['session', 'export', '--standalone', summary.sessionID], { cwd, encoding: 'utf8', env: { ...process.env, PWD: cwd }, maxBuffer: 64 * 1024 * 1024 });
    try { summary.sessionDirectory = JSON.parse(ex.stdout).info?.location?.directory ?? null; } catch { /* leave null */ }
  }
  const sameDir = (a, b) => !!a && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
  // Guard 2: every edited path must resolve inside cwd.
  const inside = (p) => { const r = path.relative(cwd, path.resolve(cwd, p)); return r && !r.startsWith('..') && !path.isAbsolute(r); };
  summary.escapedEdits = (summary.edits || []).filter((p) => !inside(p));
  if (summary.sessionID && !sameDir(summary.sessionDirectory, cwd)) summary.escapedEdits.push(`session ran in ${summary.sessionDirectory ?? 'unknown directory'}`);
  if (summary.escapedEdits.length) summary.outcome = 'escaped';
  fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
  if (last && last.summary.cost > 0) process.exit(4);
  if (summary.escapedEdits.length) process.exit(5);
  process.exit(last ? 0 : 2);
}

function cmdWorktreeCreate(name) {
  safeName(name);
  const root = repoRoot();
  const base = worktreeBase();
  const wt = path.join(base, name);
  if (fs.existsSync(wt)) die(`worktree path already exists: ${wt}`);
  fs.mkdirSync(base, { recursive: true });
  const r = spawnSync('git', ['-C', root, 'worktree', 'add', '--detach', wt, 'HEAD'], { encoding: 'utf8' });
  if (r.status !== 0) die(`git worktree add failed: ${r.stderr}`);
  // Share the main checkout's node_modules through a junction (no admin rights, no download, no copy).
  const nm = path.join(root, 'node_modules');
  if (fs.existsSync(nm)) fs.symlinkSync(nm, path.join(wt, 'node_modules'), 'junction');
  console.log(wt);
}

function cmdWorktreeRemove(name) {
  safeName(name);
  const root = repoRoot();
  const wt = path.join(worktreeBase(), name);
  if (!fs.existsSync(wt)) die(`no such worktree: ${wt}`);
  const listed = spawnSync('git', ['-C', root, 'worktree', 'list', '--porcelain'], { encoding: 'utf8' }).stdout;
  if (!listed.split(/\r?\n/).some((l) => l.startsWith('worktree ') && path.resolve(l.slice(9)) === path.resolve(wt))) {
    die(`refusing: ${wt} is not a registered worktree of ${root}`);
  }
  // Remove the junction itself first, so nothing can recurse into the main checkout's node_modules.
  const nm = path.join(wt, 'node_modules');
  try {
    const st = fs.lstatSync(nm);
    if (st.isSymbolicLink()) fs.unlinkSync(nm);
    else if (st.isDirectory()) die(`refusing: ${nm} is a real directory, not the junction; inspect it by hand`);
  } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const r = spawnSync('git', ['-C', root, 'worktree', 'remove', '--force', wt], { encoding: 'utf8' });
  if (r.status !== 0) die(`git worktree remove failed: ${r.stderr}`);
  spawnSync('git', ['-C', root, 'worktree', 'prune'], { stdio: 'ignore' });
  try { fs.rmdirSync(worktreeBase()); } catch { /* not empty or already gone */ }
  console.log(`removed ${wt}`);
}

const opts = parseArgs(process.argv.slice(2));
const cmd = opts._[0];
if (cmd === 'run') await cmdRun(opts);
else if (cmd === 'worktree-create') cmdWorktreeCreate(opts._[1]);
else if (cmd === 'worktree-remove') cmdWorktreeRemove(opts._[1]);
else if (cmd === 'worktree-list') console.log(spawnSync('git', ['-C', repoRoot(), 'worktree', 'list'], { encoding: 'utf8' }).stdout);
else die('usage: run | worktree-create <name> | worktree-remove <name> | worktree-list');
