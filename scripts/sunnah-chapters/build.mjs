// KEY-740: writes the chapter counts the installer ships next to the hadith corpus (see electron-builder.yml).
//   node scripts/sunnah-chapters/build.mjs [corpus.sqlite] [out dir]
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const root = path.resolve(import.meta.dirname, '../..');
const corpus = path.resolve(process.argv[2] || path.join(root, 'tools/hadith-alignment/data/output/sunnah_merged_quranlab_v1.sqlite'));
const outDir = path.resolve(process.argv[3] || path.join(root, '.baglib-data/sunnah-chapters'));
if (!fs.existsSync(corpus)) { console.log(`[sunnah-chapters] No corpus at ${corpus}; nothing to write.`); process.exit(0); }
const out = path.join(outDir, path.basename(corpus).replace(/\.sqlite$/i, '') + '.chapters.json');
const electron = createRequire(import.meta.url)('electron');
const result = spawnSync(electron, [path.join(root, 'node_modules/tsx/dist/cli.mjs'), path.join(import.meta.dirname, 'write.ts'), corpus, out], {
  stdio: 'inherit', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, timeout: 300_000,
});
process.exit(result.status ?? 1);
