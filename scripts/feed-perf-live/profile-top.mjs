// Summarizes a .cpuprofile: the functions with the most self time, and the heaviest call stacks, in the main process.
import fs from 'node:fs';

const profile = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const byId = new Map(profile.nodes.map(n => [n.id, n]));
const parent = new Map();
for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
const counts = new Map();
for (const id of profile.samples) counts.set(id, (counts.get(id) ?? 0) + 1);
const dt = (profile.endTime - profile.startTime) / 1000 / profile.samples.length;
const label = n => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split(/[\\/]/).slice(-2).join('/')}:${n.callFrame.lineNumber + 1}`;
const self = new Map();
const incl = new Map();
for (const [id, c] of counts) {
  const n = byId.get(id);
  if (['(idle)', '(program)', '(garbage collector)'].includes(n.callFrame.functionName)) { self.set(n.callFrame.functionName, (self.get(n.callFrame.functionName) ?? 0) + c); continue; }
  self.set(label(n), (self.get(label(n)) ?? 0) + c);
  const seen = new Set();
  for (let cur = id; cur !== undefined; cur = parent.get(cur)) { const l = label(byId.get(cur)); if (seen.has(l)) continue; seen.add(l); incl.set(l, (incl.get(l) ?? 0) + c); }
}
const top = (m, k) => [...m].sort((a, b) => b[1] - a[1]).slice(0, k).map(([l, c]) => `${Math.round(c * dt)} ms  ${l}`).join('\n');
console.log(`total ${Math.round((profile.endTime - profile.startTime) / 1000)} ms\n--- self ---\n${top(self, 25)}\n--- inclusive ---\n${top(incl, 40)}`);
