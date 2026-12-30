// KEY-981: everything the setup of version one brings that is smaller than the full data (see build.py). Needs about 1.5 GB for a moment.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const root = path.resolve(import.meta.dirname, '../..'), out = path.join(root, '.baglib-data/setup-data');
const run = (command, args, env = {}) => { const made = spawnSync(command, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } }); if (made.status !== 0) process.exit(made.status ?? 1); };
run(path.join(root, '.baglib-data/pdf-engine/venv/Scripts/python.exe'), ['-I', 'scripts/setup-data/build.py'], { PYTHONIOENCODING: 'utf8' });
run(process.execPath, ['scripts/sunnah-chapters/build.mjs', path.join(out, 'sunnah/sunnah_merged_quranlab_v1.sqlite'), path.join(out, 'sunnah-chapters')]);
run(createRequire(import.meta.url)('electron'), ['node_modules/tsx/dist/cli.mjs', 'scripts/poetry-pack/build.mjs', path.join(out, 'poetry-source/bayan_poetry.sqlite'), path.join(out, 'poetry-pack')], { ELECTRON_RUN_AS_NODE: '1' });
fs.rmSync(path.join(out, 'poetry-source'), { recursive: true, force: true });
