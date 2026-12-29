// The design folder. Run from anywhere in the repository:
//   node docs/design/tools/design.mjs save [key ...]   writes the outlines, the lists and the changed pictures (all designs, or the named ones)
//   node docs/design/tools/design.mjs find SUN-04      shows one suggestion with its pictures; also takes the name of a page, or words
//   node docs/design/tools/design.mjs screens hadith   the screens with these words in their name, as they are written in the handoff
//   node docs/design/tools/design.mjs check            says what is missing or out of date; ends with 1 when something is
//   node docs/design/tools/design.mjs touched [commit] names the designs that your changes belong to (since the commit, or what is not pushed yet)
//   node docs/design/tools/design.mjs picture <key> <page> <file.png>   puts a new picture of the app in place of the one the page shows
//   node docs/design/tools/design.mjs page <key>             makes the interactive pages of new screens from docs/design/pages/<key>.json
//   node docs/design/tools/design.mjs late <key> "words"      the app has changed and this design does not show it yet
//   node docs/design/tools/design.mjs tosend <key> "words"    the design here is right, the artifact online is not yet
//   node docs/design/tools/design.mjs done <key> [version]    clears "late"; with the new version of the artifact also "tosend". Without a version it also says: I looked, and nothing the user sees has changed
// Hand-written: designs.json, README.md, decisions.md. Written by this file: outlines/, suggestions.md, the table in README.md, previews/index.html.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync, spawnSync } from 'node:child_process'; import { createRequire } from 'node:module';
const require = createRequire(import.meta.url), { stamp, isNote } = require('./stamp.cjs');
const root = path.resolve(import.meta.dirname, '..'), repo = path.resolve(root, '../..'), at = (...p) => path.join(root, ...p);
const read = f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'), json = f => JSON.parse(read(f)), has = f => fs.existsSync(f);
const { designs, answers } = json(at('designs.json')), [task = 'check', ...rest] = process.argv.slice(2), problems = [];
const put = (f, t) => { if (task === 'check') { if (!has(f) || read(f) !== t) problems.push(`${path.relative(repo, f).replace(/\\/g, '/')} is out of date: run "save"`); } else if (!has(f) || read(f) !== t) fs.writeFileSync(f, t); };
/** The pictures and pages are not in Git. In a worktree they are found in the main folder. */
const store = has(at('canvases')) ? root : (() => { try { const main = execFileSync('git', ['worktree', 'list', '--porcelain'], { cwd: repo, encoding: 'utf8' }).match(/^worktree (.*)$/m)[1]; const d = path.join(main, 'docs', 'design'); return has(path.join(d, 'canvases')) ? d : null; } catch { return null; } })();
const pages = key => store && path.join(store, 'canvases', key), plain = s => s.replace(/<(style|script|svg)[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\{ \{/g, '{{').replace(/\s+/g, ' ').trim();
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s, stop = s => /[.!?…][”"]?$/.test(s) ? s : s + '.', LEVEL = ['broken', 'confusing', 'untidy', 'idea'];

/** What a note says: one entry for each number in it. */
function note(key, name) {
  const f = path.join(pages(key), name + '.dc.html'); if (!has(f)) return [];
  const t = read(f).split('<x-dc>')[1] ?? '';
  return t.split(/<div style="margin-top: \d+px; padding-top: \d+px; border-top/).slice(1).map(b => {
    const line = l => plain(b.match(new RegExp(`<strong[^>]*>${l}: ?</strong>([\\s\\S]*?)</p>`))?.[1] ?? ''), tags = [...b.split('<p')[0].matchAll(/<(?:span|strong)[^>]*>([^<]*)<\/(?:span|strong)>/g)].map(m => plain(m[1]).replace(/^· /, '')).filter(x => x && !/^\d+$/.test(x));
    return { code: tags.find(x => /^[A-Z]{3}-\d+$/.test(x)), tags, now: line('Now'), change: line('Change'), gain: line('You gain'), more: [...b.matchAll(/<p[^>]*><strong[^>]*>([^<]*)<\/strong>([\s\S]*?)<\/p>/g)].map(m => [plain(m[1]), plain(m[2])]).filter(([l]) => !/^(Now|Change|You gain):?$/.test(l)) };
  });
}
function look(d) {
  const dir = pages(d.key), c = json(path.join(dir, 'canvas.json')), name = f => f.replace('.dc.html', ''), boards = Object.fromEntries(Object.entries(c.boards).map(([f, b]) => [name(f), b]));
  const facts = [path.join(dir, '.facts.json'), path.join(dir, '..', '_' + d.key + 'now', '.facts.json')].filter(has).map(f => json(f))[0];
  let sugg = facts ? facts.sugg.map(s => ({ ...s, page: s.row })) : [];
  if (d.key === 'foundation') { const seen = new Set(); for (const n of Object.keys(boards).filter(n => /^fnd-.*-note$/.test(n))) for (const i of note(d.key, n)) if (i.code && !seen.has(i.code)) { seen.add(i.code); sugg.push({ code: i.code, level: i.tags.find(t => LEVEL.includes(t.toLowerCase()))?.toLowerCase(), effort: i.tags.find(t => /^(Small|Medium|Large)$/.test(t)), state: cap(i.tags.at(-1)), wrong: cap(i.now), change: cap(i.change), gain: cap(i.gain), page: n.replace(/-note$/, '') }); } }
  sugg = sugg.map(s => ({ ...s, state: answers[s.code] ?? s.state.replace(' at once', '').replace('for you', 'for the user'), short: s.short ?? s.wrong.split(/[.;:] /)[0] })).sort((a, b) => a.code.localeCompare(b.code));
  return { d, c, boards, facts, sugg };
}
const pics = (l, p) => ['', 'ar-'].flatMap(a => ['-was', '-now', '-better'].map(x => a + p + x)).filter(n => l.boards[n]);
function outline(l) {
  const { d, c, boards, facts, sugg } = l, out = [], used = new Set(), count = Object.keys(boards).filter(n => !isNote(n, c.boards)).length;
  out.push(`# ${d.no} · ${d.name}`, '', '<!-- Written by docs/design/tools/design.mjs. Do not edit by hand: answers go into designs.json, words into the design itself. -->', '', stop(d.about), '',
    `- **State:** ${d.state}${d.jira ? ` · Jira ${d.jira}` : ''}`, `- **Design:** ${d.url} (private to the user)${d.version ? ` · saved ${d.saved}, version ${d.version}` : ` · saved ${d.saved}`}`,
    ...(d.plan ? [`- **Plan:** [${path.basename(d.plan, '.md')}](${encodeURI('../../../' + d.plan)})`] : []), ...(d.note ? [`- **Note:** ${d.note}`] : []),
    ...(d.late ? [`- **The app has changed since; not shown here yet:** ${d.late}`] : []), ...(d.toSend ? [`- **Right here, but not in the artifact online yet:** ${d.toSend}`] : []),
    `- **Pictures:** ${count}. A name in \`this form\` is a picture: \`docs/design/previews/${d.key}/<name>.webp\`. Its page is \`docs/design/canvases/${d.key}/<name>.dc.html\`, and online it is \`<design>#artboard-<name>\`.`,
    ...(facts ? ['- **Names:** `…-now` is the app as it is, `…-was` how it looked before a suggestion was built, `…-better` the drawn suggestion that is still open, `ar-…` the Arabic interface.'] : []), ...(d.notTried ? [`- **Not tried:** ${d.notTried}`] : []), '');
  if (sugg.length) { out.push('## Suggestions', ''); for (const lv of LEVEL) for (const s of sugg.filter(s => s.level === lv)) out.push(`### ${s.code} · ${stop(s.short).replace(/\.$/, '')}`, '', `${cap(s.level)} · ${s.effort ?? '?'} work · **${s.state}** · ${pics(l, s.page).map(n => `\`${n}\``).join(' ')}`, '', ...(/^(Built|Repaired)/.test(s.state) ? [`- How it was: ${s.wrong}`, ...(s.change ? [`- Now: ${s.change}`] : [])] : [`- Now: ${s.wrong}`, ...(s.change ? [`- Change: ${s.change}`] : [])]), ...(s.gain ? [`- Gain: ${s.gain}`] : []), ''); }
  if (facts) { out.push('## Scenarios', ''); for (const g of facts.rows) { out.push(`### ${g.name}`, ''); for (const r of g.rows) {
    const p = pics(l, r.id); [...p, r.id + '-note', 'ar-' + r.id + '-note'].forEach(n => used.add(n)); out.push(`- **${r.name}** · ${p.map(n => `\`${n}\``).join(' ')}${r.codes.length ? ' · ' + r.codes.join(', ') : ''}`);
    for (const i of note(d.key, (boards[r.id + '-note'] ? '' : 'ar-') + r.id + '-note')) { const s = sugg.find(s => s.code === i.code); if (s && s.page === r.id) continue; const words = [i.now, i.change && 'Change: ' + i.change, i.gain && 'Gain: ' + i.gain, ...i.more.map(m => m.join(' '))].filter(Boolean).join(' '); if (words) out.push(`  - ${i.code ? i.code + ' here: ' : i.tags[0] && !/^Good/.test(i.tags[0]) ? i.tags[0] + ': ' : ''}${words}`); }
  } out.push(''); } }
  const left = Object.entries(boards).filter(([n]) => !used.has(n) && !isNote(n, c.boards) && !/^link-[ab]$/.test(n)), order = (c.pages.length ? c.pages : [{ id: undefined, name: 'Pages' }]), caps = Object.values(c.notes ?? {}).filter(n => n.kind === 'title1');
  const twin = n => ['ar-' + n, n + 'Ar', n + '-ar'].find(x => boards[x]), arabic = n => /^ar-/.test(n) && boards[n.slice(3)] || /(Ar|-ar)$/.test(n) && boards[n.replace(/(Ar|-ar)$/, '')];
  if (left.length) out.push(facts ? '## Other pages' : '## Pages', '');
  for (const p of order) { const mine = left.filter(([n, b]) => (b.page ?? order[0].id) === p.id && !arabic(n)); if (!mine.length) continue; if (order.length > 1) out.push(`### ${p.name}`, '');
    const row = b => caps.filter(k => k.page === p.id && k.y <= b.y).sort((a, z) => z.y - a.y)[0]?.text; let last; for (const [n, b] of mine.sort((a, z) => (a[1].y - z[1].y) || (a[1].x - z[1].x))) { const r = row(b); if (r && r !== last) { out.push(`${last ? '\n' : ''}**${r.replace(/^[\d٠-٩]+\s+/, '')}**`, ''); last = r; } out.push(`- ${b.title.replace(/^(NOW|BETTER) · /, (_, w) => (w === 'NOW' ? 'Now: ' : 'Better: '))} · \`${n}\`${twin(n) ? ` \`${twin(n)}\`` : ''}`); } out.push(''); }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}
const open = s => /^Waiting|^your decision/i.test(s.state);
function lists(all) {
  const s = all.flatMap(l => l.sugg.map(x => ({ ...x, key: l.d.key, area: l.d.name }))), w = s.filter(open), line = x => `- **${x.code}** · ${x.effort ?? '?'} · ${stop(x.short)} [${x.area}](outlines/${x.key}.md)`;
  put(at('suggestions.md'), ['# Suggestions', '', '<!-- Written by docs/design/tools/design.mjs. Do not edit by hand: answers go into designs.json. -->', '', `${w.length} suggestions wait for the user. None is built before the user says yes. The full words and the pictures of each are in the outline behind its link.`, '',
    ...LEVEL.flatMap(lv => { const x = w.filter(i => i.level === lv); return x.length ? [`## ${cap(lv)} (${x.length})`, '', ...x.map(line), ''] : []; }), `## Answered, repaired or recorded as a bug (${s.length - w.length})`, '', ...s.filter(x => !open(x)).map(x => `- **${x.code}** · ${stop(x.short)} ${x.state} [${x.area}](outlines/${x.key}.md)`)].join('\n') + '\n');
  const table = ['| No. | Design | What it shows | State | Numbers | Outline | Artifact |', '| --- | --- | --- | --- | --- | --- | --- |', ...designs.map(d => { const l = all.find(l => l.d === d), n = l?.sugg.filter(open).length; return `| ${d.no} | ${d.name} | ${d.about} | ${d.state} | ${d.prefix ? `${d.prefix}-… (${n} wait)` : ''} | [${d.key}](outlines/${d.key}.md) | [open](${d.url}) |`; })].join('\n');
  const r = read(at('README.md')), m = /(<!-- designs -->\n)[\s\S]*?(<!-- \/designs -->)/; if (!m.test(r)) throw new Error('README.md has lost the two marks around its table of designs'); put(at('README.md'), r.replace(m, (_, a, b) => a + table + '\n' + b));
}
/** A page for the browser: every picture with its name. Lies beside the pictures, outside Git. */
function gallery(all) {
  const e = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  fs.writeFileSync(path.join(store, 'previews', 'index.html'), `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>BagLib designs</title><style>body{margin:0;background:#efece4;color:#2c221a;font:16px/1.5 "Segoe UI",Tahoma,sans-serif}header{position:sticky;top:0;z-index:1;display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;padding:12px 24px;background:#f8f6f0;border-bottom:1px solid #dcd4c3}h1{margin:0;font-size:20px}input{font:inherit;padding:6px 12px;border:1px solid #dcd4c3;border-radius:10px;min-width:260px}nav a{margin-inline-end:10px;color:#1e3e2b}section{padding:20px 24px}h2{margin:12px 0;font-size:22px}.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:16px}figure{margin:0;background:#fff;border:1px solid #dcd4c3;border-radius:12px;overflow:hidden}figure img{display:block;width:100%;height:190px;object-fit:cover;object-position:top}figcaption{padding:8px 12px;font-size:14px}code{color:#6e5e4f;user-select:all}[hidden]{display:none}</style><header><h1>BagLib designs</h1><input id="q" type="search" placeholder="Name, number or words" aria-label="Search"><nav>${all.map(l => `<a href="#${l.d.key}">${e(l.d.no)} ${e(l.d.name)}</a>`).join('')}</nav></header>${all.map(l => { const titles = Object.fromEntries((l.facts?.rows ?? []).flatMap(g => g.rows.map(r => [r.id, `${r.name} ${r.codes.join(' ')}`]))); return `<section id="${l.d.key}"><h2>${e(l.d.no)} · ${e(l.d.name)}</h2><div class="g">${Object.entries(l.boards).filter(([n]) => !isNote(n, l.c.boards)).map(([n, b]) => { const base = n.replace(/^ar-/, '').replace(/-(was|now|better)$/, ''), t = titles[base] ? `${titles[base]} · ${n.match(/-(was|better)$/)?.[1]?.replace('was', 'how it was') ?? 'now'}${/^ar-/.test(n) ? ' · Arabic' : ''}` : b.title; return `<figure data-t="${e((n + ' ' + t).toLowerCase())}"><a href="${l.d.key}/${n}.webp"><img loading="lazy" src="${l.d.key}/${n}.webp" alt=""></a><figcaption>${e(t)}<br><code>${n}</code></figcaption></figure>`; }).join('')}</div></section>`; }).join('')}<script>q.oninput=()=>{const w=q.value.toLowerCase().split(/\\s+/);for(const f of document.querySelectorAll('figure'))f.hidden=!w.every(x=>f.dataset.t.includes(x));for(const s of document.querySelectorAll('section'))s.hidden=!s.querySelector('figure:not([hidden])')}</script></html>`);
}
/** The colours in DESIGN.md are those of the app. */
function colours() {
  const css = read(path.join(repo, 'src/renderer/app/globals.css')), md = read(path.join(repo, 'DESIGN.md')).split('\n---\n')[0], sets = [...css.matchAll(/--color-canvas-val: #[\s\S]*?--color-focus-val: #\w+/g)].slice(0, 2);
  ['light', 'dark'].forEach((mode, i) => { const block = md.split(`\n  ${mode}:\n`)[1]?.split(/\n {0,2}\S/)[0] ?? ''; for (const [, n, v] of block.matchAll(/^ {4}([\w-]+): "(#\w+)"/gm)) { const real = sets[i][0].match(new RegExp(`--color-${n}-val: (#\\w+)`))?.[1]; if (real !== v) problems.push(`DESIGN.md: ${mode} ${n} is ${v}, the app has ${real}`); } });
}
if (task === 'find') {
  const q = rest.join(' ').toLowerCase(), hit = []; if (!q) { console.log('find what? A number (SUN-04), a page (sun-find-01-now) or words.'); process.exit(1); }
  for (const d of designs) { const f = at('outlines', d.key + '.md'); if (!has(f)) continue; const parts = read(f).replace(/^[\s\S]*?\n## /, '\n## ').split(/\n(?=##+ |\*\*|- (?!(?:How it was|Now|Change|Gain): ))/); for (const p of parts) if (q.split(/\s+/).every(w => p.toLowerCase().includes(w)) && !/^\s*## /.test(p)) hit.push([d, p.trim(), p.toLowerCase().startsWith('### ' + q + ' ') ? 0 : 1]); }
  hit.sort((a, b) => a[2] - b[2]); for (const [d, p] of hit.slice(0, 12)) { console.log(`\n[${d.no} ${d.name}] ${p}`); for (const [, n] of p.matchAll(/`((?:ar-)?[A-Za-z][\w-]*)`/g)) { const f = store && path.join(store, 'previews', d.key, n + '.webp'); if (f && has(f)) console.log('  picture: ' + f.replace(/\\/g, '/')); } if (q in Object.fromEntries(Object.keys(answers).map(k => [k.toLowerCase(), 1]))) console.log('  the user answered: ' + answers[q.toUpperCase()]); }
  console.log(hit.length ? (hit.length > 12 ? `\n${hit.length - 12} more; use more words` : '') : 'nothing found'); process.exit(hit.length ? 0 : 1);
}
/** Every screen of a design with its own name and identifier: what stands under "Scenarios" and "Pages" of its outline. */
const screensOf = d => { const f = at('outlines', d.key + '.md'); if (!has(f)) return []; const seen = new Set(), out = []; let part = '';
  for (const l of read(f).split('\n')) { if (/^## /.test(l)) part = ''; if (/^### /.test(l)) part = l.slice(4); const m = l.match(/^- \*\*(.+?)\*\*[^`]*`([A-Za-z][\w-]*)`/) ?? l.match(/^- (?:Now: )?([^*`]+?) · `([A-Za-z][\w-]*)`/); if (!m || /:$|^(How it was|Better|Change|Gain): /.test(m[1]) || m[2] === 'Main') continue;
    const id = m[2].replace(/^ar-/, '').replace(/-(was|now|better)$/, ''); if (!seen.has(id)) { seen.add(id); out.push({ part, name: m[1], id }); } }
  return out; };
if (task === 'screens') {
  const q = rest.join(' ').toLowerCase().split(/\s+/).filter(Boolean), hit = designs.flatMap(d => screensOf(d).map(s => `BagLib ${d.no} · ${d.name} › ${s.part ? s.part + ' › ' : ''}${s.name} (\`${s.id}\`)`)).filter(l => q.every(w => l.toLowerCase().includes(w)));
  console.log(hit.slice(0, 40).join('\n') || 'nothing found; try "find", or fewer words'); if (hit.length > 40) console.log(`${hit.length - 40} more; use more words`); process.exit(hit.length ? 0 : 1);
}
/** Entries of CURRENT_TASK.md from 30 December 2026 on that do not name the screens they changed, or name one that no design has. */
function unnamed() {
  const f = path.join(repo, 'CURRENT_TASK.md'); if (!has(f)) return []; const ids = new Set(designs.flatMap(d => screensOf(d).map(s => s.id))), out = [];
  for (const e of read(f).split(/\n(?=#{2,3} )/).slice(0, 80)) { const head = e.split('\n')[0], day = head.match(/20\d\d-\d\d-\d\d/)?.[0]; if (!day || day < '2026-12-30') continue;
    const line = e.match(/^[-*]? ?\*\*Screens:?\*\*:?(.*(?:\n {2,}.*)*)/m)?.[1]; if (!line?.trim()) { out.push(`does not name its screens: ${head.slice(0, 110)}`); continue; }
    const wrong = [...line.matchAll(/\(`([\w-]+)`\)/g)].map(m => m[1]).filter(id => !ids.has(id)); if (wrong.length) out.push(`names screens that no design has (${wrong.join(', ')}): ${head.slice(0, 90)}`); }
  return out;
}
/** Designs whose code was changed after their "now" pictures were made, and that nobody has marked. */
function newer() {
  const out = []; for (const d of designs) { const since = Math.max(Number(String(d.version ?? '').slice(0, 10)) || 0, d.looked ?? 0); if (!d.code || !since || d.late || d.toSend) continue; let log = '';
    try { log = execFileSync('git', ['-c', 'core.quotepath=off', 'log', `--since=@${since + 1}`, '--format=#%h %s', '--name-only', '--', 'src', 'research-editor'], { cwd: repo, encoding: 'utf8' }); } catch { continue; }
    const hits = log.split(/^#/m).slice(1).filter(c => c.split('\n').slice(1).some(f => f && !/\.test\.|\/vendor\//.test(f) && new RegExp(d.code, 'i').test(f))).map(c => c.split('\n')[0].slice(0, 70)); if (hits.length) out.push(`${d.key}: ${hits.slice(0, 4).join(' | ')}${hits.length > 4 ? ` and ${hits.length - 4} more` : ''}`); }
  return out;
}
/** New files of the interface, from 29 December 2026 on, that belong to no design: most likely a new screen without a page. */
function unshown() {
  let log = ''; try { log = execFileSync('git', ['-c', 'core.quotepath=off', 'log', '--since=2026-12-29T03:00:00+02:00', '--diff-filter=A', '--format=', '--name-only', '--', 'src/renderer/components', 'src/renderer/app'], { cwd: repo, encoding: 'utf8' }); } catch { return []; }
  return [...new Set(log.split('\n'))].filter(f => /\.tsx$/.test(f) && !/\.test\./.test(f) && has(path.join(repo, f)) && !designs.some(d => d.code && new RegExp(d.code, 'i').test(f)));
}
/** One design is one line of designs.json, so that two agents seldom change the same line. */
function write(key, change) {
  const f = at('designs.json'), t = fs.readFileSync(f, 'utf8'), nl = t.includes('\r\n') ? '\r\n' : '\n', lines = t.split(nl), i = lines.findIndex(l => l.includes(`"key": "${key}"`));
  if (i < 0) { console.log(`no design is called ${key}; there are: ${designs.map(d => d.key).join(', ')}`); process.exit(1); }
  const comma = /,\s*$/.test(lines[i]) ? ',' : '', d = JSON.parse(lines[i].replace(/,\s*$/, '')); change(d);
  lines[i] = '    { ' + Object.entries(d).filter(([, v]) => v !== undefined).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(', ') + ' }' + comma; fs.writeFileSync(f, lines.join(nl)); return d;
}
const add = (old, words) => old ? `${old}; ${words}` : words, today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
if (task === 'touched') {
  const git = (...a) => { try { return execFileSync('git', ['-c', 'core.quotepath=off', ...a], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').filter(Boolean); } catch { return []; } };
  const files = [...new Set([...git('diff', '--name-only', rest[0] ?? 'HEAD'), ...git('ls-files', '--others', '--exclude-standard'), ...(rest[0] ? [] : git('diff', '--name-only', '@{upstream}...HEAD'))])].filter(f => /^(src|research-editor)\/|^DESIGN\.md$/.test(f) && !/\.test\.|\/vendor\//.test(f));
  const of = f => designs.filter(d => d.code && new RegExp(d.code, 'i').test(f)), hits = new Map(); for (const f of files) for (const d of of(f)) hits.set(d, [...(hits.get(d) ?? []), f]);
  for (const [d, l] of hits) console.log(`${d.no} ${d.name} (${d.key}): ${l.slice(0, 4).join(', ')}${l.length > 4 ? ` and ${l.length - 4} more` : ''}`);
  const free = files.filter(f => /^src\/renderer\/(components|app)\//.test(f) && !of(f).length); if (free.length) console.log(`no design shows these yet: ${free.slice(0, 6).join(', ')}${free.length > 6 ? ` and ${free.length - 6} more` : ''}`);
  if (hits.size) console.log('Name the screens you changed in the handoff ("**Screens:** …"): design.mjs screens <words> gives their names.');
  console.log(hits.size ? 'If the user can see or feel a difference on one of these screens, its design changes in the same task: docs/design/README.md, "When the app changes".' : 'Your changes belong to no design.'); process.exit(0);
}
if (task === 'picture') {
  const [key, page, file] = rest, f = store && key && page && path.join(pages(key), page + '.dc.html'); if (!file || !f || !has(f) || !has(file)) { console.log('picture <key> <page> <file.png>: the page or the file is not there'); process.exit(1); }
  const shots = [...new Set([...read(f).matchAll(/shots\/[\w.-]+/g)].map(m => m[0]))]; if (shots.length !== 1) { console.log(shots.length ? `the page shows ${shots.length} pictures: ${shots.join(', ')}` : 'the page is drawn, it shows no picture of the app: change the page itself'); process.exit(1); }
  const sharp = require('sharp'), to = path.join(pages(key), shots[0]), was = await sharp(fs.readFileSync(to)).metadata(), now = await sharp(fs.readFileSync(file)).metadata(); // read first: sharp keeps a file open on Windows
  if (was.width !== now.width || was.height !== now.height) { console.log(`the new picture is ${now.width}x${now.height}, the page needs ${was.width}x${was.height}: take it in a window of that size`); process.exit(1); }
  fs.writeFileSync(to, await sharp(fs.readFileSync(file)).webp({ quality: 82 }).toBuffer()); const same = fs.readdirSync(pages(key)).filter(x => x.endsWith('.dc.html') && read(path.join(pages(key), x)).includes(shots[0])).map(x => x.replace('.dc.html', ''));
  console.log(`${shots[0]} is new; shown by ${same.join(', ')}. Look at the marks and the words of these pages, then: design.mjs save ${key}`); process.exit(0);
}
const specs = key => { const f = at('pages', key + '.json'); return has(f) ? json(f) : []; };
if (task === 'page') {
  const [key] = rest, d = designs.find(d => d.key === key), spec = d ? specs(key) : []; if (!spec.length || !store) { console.log(!d ? `no design is called ${key}; there are: ${designs.map(d => d.key).join(', ')}` : !store ? 'the pages are not on this computer' : `write docs/design/pages/${key}.json first: docs/design/README.md, "A new screen or feature"`); process.exit(1); }
  const { writePages } = await import('./page.mjs'), wrong = await writePages({ key, dir: pages(key), spec, designs, base: repo, sharp: require('sharp') });
  console.log(wrong.length ? `nothing written:\n- ${wrong.join('\n- ')}` : `${spec.length} new screens in ${key}; now look at them: design.mjs save ${key}`); process.exit(wrong.length ? 1 : 0);
}
if (['late', 'tosend'].includes(task)) { const [key, ...w] = rest, words = w.join(' ').trim(); if (!words) { console.log(`${task} <key> "what changed (KEY-..., agent)"`); process.exit(1); } write(key, d => { const k = task === 'late' ? 'late' : 'toSend'; d[k] = add(d[k], words); }); console.log(`written; now: design.mjs save ${key}`); process.exit(0); }
if (task === 'done') { const [key, version] = rest; write(key, d => { d.late = undefined; d.looked = Math.floor(Date.now() / 1000); if (version) { d.toSend = undefined; d.version = version; d.saved = today(); } }); console.log(`written; now: design.mjs save ${key}`); process.exit(0); }
if (!['save', 'check'].includes(task)) { console.log('save, find, screens, check, touched, picture, page, late, tosend or done'); process.exit(1); }
for (const d of designs) if (!has(at('outlines', d.key + '.md')) && task === 'check') problems.push(`outlines/${d.key}.md is missing`);
if (store) {
  const all = designs.filter(d => { const ok = has(path.join(pages(d.key), 'canvas.json')); if (!ok) problems.push(`the pages of ${d.key} are not in canvases/`); return ok; }).map(look), mine = all.filter(l => !rest.length || rest.includes(l.d.key));
  if (task === 'save') { fs.mkdirSync(at('outlines'), { recursive: true }); const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    // The profile is deleted here: while the drawing program runs, Windows still holds its files. A run that hangs ends after ten minutes.
    const profile = env.BAGLIB_DESIGN_PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-design-')); const r = spawnSync(require('electron'), [path.join(import.meta.dirname, 'render.cjs'), mine.map(l => l.d.key).join(',')], { env, encoding: 'utf8', timeout: 600000 }); try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 }); } catch { console.log(`could not delete ${profile}`); } console.log((r.stdout ?? '').trim()); if (r.status !== 0) problems.push('some pictures could not be drawn'); }
  for (const l of mine) { put(at('outlines', l.d.key + '.md'), outline(l)); const rec = path.join(store, 'previews', l.d.key, '.made.json'), made = has(rec) ? json(rec) : {}, old = Object.keys(l.boards).filter(n => !isNote(n, l.c.boards) && (made[n] !== stamp(pages(l.d.key), n + '.dc.html') || !has(path.join(store, 'previews', l.d.key, n + '.webp')))); if (old.length) problems.push(`${l.d.key}: ${old.length} pictures are missing or old (${old.slice(0, 3).join(', ')}): run "save ${l.d.key}"`); }
  lists(all); if (task === 'save') gallery(all); const codes = new Set(all.flatMap(l => l.sugg.map(s => s.code))); for (const c of Object.keys(answers)) if (!codes.has(c)) problems.push(`designs.json answers ${c}, but no design has that number`);
} else console.log('The pictures and pages are not on this computer; only the text was looked at.');
if (has(path.join(repo, 'DESIGN.md'))) colours(); else problems.push('DESIGN.md is missing');
for (const f of ['README.md', 'decisions.md']) if (has(at(f))) for (const [, u] of read(at(f)).matchAll(/\]\((?!https?:|#)([^)]+)\)/g)) if (!has(path.resolve(root, decodeURI(u.split('#')[0])))) problems.push(`${f} links to ${u}, which does not exist`);
const inGit = execFileSync('git', ['ls-files', 'docs/design/previews', 'docs/design/canvases'], { cwd: repo, encoding: 'utf8' }).trim(); if (inGit) problems.push('pictures or pages are in Git and must not be: ' + inGit.split('\n').slice(0, 3).join(', '));
if (task === 'check') for (const w of newer()) console.log(`its code is newer than its "now" pictures; retake them, or say "done <key>" when nothing the user sees has changed: ${w}`);
if (task === 'check') for (const f of unshown()) console.log(`no design shows this new part of the app: ${f}. Give it a page (design.mjs page), and its folder a place in "code" of designs.json`);
if (task === 'check' && store) for (const d of designs) for (const s of specs(d.key)) if (!has(path.join(pages(d.key), s.id + '-now.dc.html'))) problems.push(`${d.key}: the page of "${s.name}" is not made: run "page ${d.key}"`);
if (task === 'check') for (const w of unnamed()) console.log('an entry of CURRENT_TASK.md ' + w);
for (const d of designs) { if (d.late) console.log(`the app has changed, the design has not: ${d.key}: ${d.late}`); if (d.toSend) console.log(`to send online: ${d.key}: ${d.toSend}`); }
console.log(problems.length ? problems.join('\n') : `${designs.length} designs, all up to date`); process.exit(problems.length ? 1 : 0);
