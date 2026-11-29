// KEY-504: search in the text of the books. Uses a copy of a library database given in BAGLIB_KEY504_DB; the books are
// only read, in place. A copy of a real file stands for the book that is opened. Needs the dev server on port 3000.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import electron from 'electron';

const data = path.resolve('.baglib-data');
const source = path.resolve(process.env.BAGLIB_KEY504_DB);
assert.ok(source.startsWith(data + path.sep), 'a copy under .baglib-data');
const directory = fs.mkdtempSync(path.join(data, 'KEY-504-live-'));
const evidence = path.join(data, 'KEY-504-evidence');
fs.mkdirSync(evidence, { recursive: true });
fs.mkdirSync(path.join(directory, 'data'));
fs.copyFileSync(source, path.join(directory, 'data', 'baglib.db'));
const real = path.resolve('tests/real-files/pdf/en/text-layer');
fs.copyFileSync(path.join(real, fs.readdirSync(real).find(name => name.includes('lyrics'))), path.join(directory, 'opened.pdf'));
fs.writeFileSync(path.join(directory, 'queries.json'), JSON.stringify(['التأمين', 'التأمين الإسلامي', '"المعيار الشرعي"', 'جهاد', 'الجهاد', 'صلاة', 'الله', 'بسم الله الرحمن الرحيم', 'قرارات وتوصيات', 'محجوب', 'Quran', "Qur'an", 'ḥadīth', 'hadith', 'the', 'freedom AND equality', '"categorical imperative"', 'χρειας', '286', 'شكسبير OR Shakespeare']));
// The book that is opened is added to the copy, with the file copied above.
const add = `const D=require('better-sqlite3');const db=new D(process.argv[1]);db.prepare("INSERT INTO work (id,title,work_type_id) VALUES ('opened','KEY504 lyrics','wt-book')").run();db.prepare("INSERT INTO edition (id,work_id) VALUES ('eo','opened')").run();db.prepare("INSERT INTO source (id,edition_id,source_type) VALUES ('so','eo','file')").run();db.prepare("INSERT INTO file_source_detail (source_id,file_path,file_format) VALUES ('so',?,'PDF')").run(process.argv[2]);db.close();`;
const added = spawnSync(electron, ['-e', add, path.join(directory, 'data', 'baglib.db'), path.join(directory, 'opened.pdf')], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8', windowsHide: true });
assert.equal(added.status, 0, added.stderr);
const env = { ...process.env, BAGLIB_DATA_DIR: directory, BAGLIB_KEY504_DIR: directory, BAGLIB_KEY504_EVIDENCE: evidence, BAGLIB_KEY504_OPENED: 'opened' };
delete env.ELECTRON_RUN_AS_NODE;
const code = await new Promise(resolve => {
  const child = spawn(electron, ['scripts/search-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion'], { env, stdio: 'inherit', windowsHide: true });
  const timeout = setTimeout(() => spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }), 1_500_000);
  child.once('exit', value => { clearTimeout(timeout); resolve(value ?? 1); });
});
const resolved = path.resolve(directory);
assert.equal(path.dirname(resolved), data);
assert.ok(path.basename(resolved).startsWith('KEY-504-live-'));
try { fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (error) { console.error(String(error)); }
console.log(JSON.stringify({ code, profileDeleted: !fs.existsSync(resolved) }));
process.exit(code);
