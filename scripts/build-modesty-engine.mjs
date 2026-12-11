// KEY-624: bundle the modesty engine page (browser ESM) and copy LiteRT's WASM next to it, into dist/modesty.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'dist', 'modesty');
fs.mkdirSync(path.join(out, 'wasm'), { recursive: true });
await build({ entryPoints: [path.join(root, 'src/modesty-engine/engine.ts')], bundle: true, format: 'esm', target: 'es2022', platform: 'browser', outfile: path.join(out, 'engine.js'), logLevel: 'warning' });
fs.copyFileSync(path.join(root, 'src/modesty-engine/engine.html'), path.join(out, 'engine.html'));
const wasm = path.join(root, 'node_modules/@litertjs/core/wasm');
for (const f of fs.readdirSync(wasm)) fs.copyFileSync(path.join(wasm, f), path.join(out, 'wasm', f));
