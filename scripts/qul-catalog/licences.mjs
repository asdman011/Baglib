// KEY-488: what QUL's public Licence tab says about each resource. Text only, no sign-in, one page at a time.
// Writes src/shared/data/qul-licences.json: the notes that say something, and how many pages state nothing.
import { readFile, writeFile } from 'node:fs/promises';
import { parseHTML } from 'linkedom';

const origin = 'https://qul.tarteel.ai';
const { resources } = JSON.parse(await readFile('src/shared/data/qul-public-catalog.json', 'utf8'));
const notes = {};
const unchecked = [];
let unstated = 0;
for (const [index, resource] of resources.entries()) {
  let text = null;
  for (let attempt = 0; attempt < 2 && text === null; attempt++) {
    try {
      const response = await fetch(`${origin}${resource.sourcePath}/licence`, { signal: AbortSignal.timeout(45000), headers: { 'user-agent': 'Baglib-QUL-Catalog/1.0 (public metadata; no authentication)' } });
      if (response.ok) {
        const { document } = parseHTML(await response.text());
        const pane = document.querySelector('#resource-pane-licence');
        for (const node of pane?.querySelectorAll('script,style,svg') ?? []) node.remove();
        const value = (pane?.textContent ?? '').replace(/\s+/gu, ' ').trim().replace(/^Licen[cs]e\s*/u, '');
        if (pane && value) text = value.split(/\bChangelog\b/u)[0].trim().slice(0, 1200);
      }
    } catch { /* tried once more */ }
    await new Promise(resolve => setTimeout(resolve, 350));
  }
  if (text === null) unchecked.push(resource.id);
  else if (/^We don.t have copyright information/u.test(text)) unstated++;
  else notes[resource.id] = text;
  if (index % 100 === 99) console.log(index + 1, Object.keys(notes).length, unstated, unchecked.length);
}
await writeFile('src/shared/data/qul-licences.json', JSON.stringify({ source: `${origin}/resources/<kind>/<id>/licence`, fetchedAt: new Date().toISOString(), unstated, unchecked, notes }, null, 1) + '\n');
console.log(JSON.stringify({ notes: Object.keys(notes).length, unstated, unchecked }));
