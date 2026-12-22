import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// KEY-591: build-only tools stay out of the installed app; nothing the app runs may load them.
test('the installed app leaves out Next.js, its compiler, sharp and the icon library', () => {
  const config = fs.readFileSync('electron-builder.yml', 'utf8');
  for (const pattern of ['!node_modules/next/**', '!node_modules/@next/**', '!node_modules/sharp/**', '!node_modules/@img/**', '!node_modules/lucide-react/**']) {
    assert.ok(config.includes(`"${pattern}"`), pattern);
  }
  assert.doesNotMatch(config, /!node_modules\/@napi-rs/u, 'pdf.js in the main process may use @napi-rs/canvas');
});

test('the main process never loads the left-out packages', () => {
  const left = /(?:from\s+|import\(\s*|require\(\s*)['"](?:next|@next\/[^'"]+|sharp|lucide-react)(?:\/[^'"]*)?['"]/u;
  const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : /\.(ts|tsx|cjs|mjs|js)$/u.test(entry.name) ? [full] : [];
  });
  const offenders = [...walk('src/main'), ...walk('src/preload')].filter(file => left.test(fs.readFileSync(file, 'utf8')));
  assert.deepEqual(offenders, []);
});
