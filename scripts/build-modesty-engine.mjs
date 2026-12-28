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
// KEY-740: the engine calls loadLiteRt() without the threads or jspi options, so LiteRT only ever loads the plain
// (relaxed SIMD) build or its compat fallback. The threaded and JSPI builds (~25 MB) are not shipped.
const unused = /_(threaded|jspi)_internal\./;
for (const f of fs.readdirSync(wasm)) {
  if (unused.test(f)) { fs.rmSync(path.join(out, 'wasm', f), { force: true }); continue; }
  fs.copyFileSync(path.join(wasm, f), path.join(out, 'wasm', f));
}

// Every main build runs this file last, `npm run dev` too, which does not run the other steps of tsup.config.ts (KEY-908).
await import('./build-pdf-text-reader.js');
