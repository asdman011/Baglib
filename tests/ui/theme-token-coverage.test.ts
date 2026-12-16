// KEY-704: every colour name a stylesheet or component asks for must be defined by the theme, so no screen
// falls back to a hard-coded dark grey in the light theme (the research editor sidebar did).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const globals = fs.readFileSync('src/renderer/app/globals.css', 'utf8');
const defined = new Set([...globals.matchAll(/(--color-[a-z0-9-]+)\s*:/g)].map(m => m[1]));

function files(dir: string, ext: RegExp, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { if (entry.name !== '.next' && entry.name !== 'node_modules') files(full, ext, out); }
    else if (ext.test(entry.name)) out.push(full);
  }
  return out;
}

test('every var(--color-*) used by renderer stylesheets is defined in the theme', () => {
  const missing: string[] = [];
  for (const file of files('src/renderer/components', /\.css$/)) {
    const css = fs.readFileSync(file, 'utf8');
    for (const m of css.matchAll(/var\((--color-[a-z0-9-]+)/g)) if (!defined.has(m[1])) missing.push(`${path.basename(file)}: ${m[1]}`);
  }
  assert.deepEqual([...new Set(missing)], []);
});

test('the research editor colour aliases follow the theme tokens', () => {
  for (const name of ['--color-surface-panel', '--color-surface-base', '--color-surface-hover', '--color-border-subtle', '--color-text-main', '--color-text-secondary', '--color-primary-subtle']) {
    assert.ok(defined.has(name), `${name} is defined`);
  }
});
