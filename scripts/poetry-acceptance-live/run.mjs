// KEY-211, KEY-212, KEY-213 acceptance in the real app, on a throwaway copy of the installed poetry corpus (about 1.6 GB, deleted
// after the run). Needs the dev server on port 3000. Set BAGLIB_POETRY_ONLINE=1 to let the YouTube player load (muted).
// One English poem is added to the copy, because the installed corpus is Arabic only.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import electron from 'electron';
import { buildSync } from 'esbuild';
import { DatabaseSync } from 'node:sqlite';
import { setupThrowawayCorpus } from '../lib/corpus-copy.mjs';

const data = path.resolve('.baglib-data');
fs.mkdirSync(data, { recursive: true });
const directory = fs.mkdtempSync(path.join(data, 'KEY-211-live-'));
const evidence = path.join(data, 'KEY-211-evidence');
fs.mkdirSync(evidence, { recursive: true });
let corpus;
let code = 1;
try {
  corpus = setupThrowawayCorpus({ targetDir: directory, copyQuran: false, linkSunnah: false });
  assert.ok(corpus.poetry.available, 'Installed poetry corpus required');
  const db = new DatabaseSync(corpus.poetry.file);
  const english = ['The morning opens like a book', 'Its pages white with light', 'And every line the sparrows sing', 'Is written out of night.', 'So read it slowly to the end'];
  const poet = db.prepare("INSERT INTO poets(slug,name,name_normalized,language,era) VALUES('fixture-en','Fixture Poet','fixture poet','en','Fixture era')").run().lastInsertRowid;
  const poem = db.prepare("INSERT INTO poems(poet_id,title,title_normalized,language,layout_type,meter,theme,verse_count,verses_json,search_text_normalized) VALUES(?,'Morning','morning','en','stanza','Fixture metre',NULL,?,?,?)").run(poet, english.length, JSON.stringify(english), english.join(' ').toLowerCase()).lastInsertRowid;
  db.prepare('INSERT INTO poems_fts(rowid,title_normalized,poet_name_normalized,search_text_normalized) VALUES(?,?,?,?)').run(poem, 'morning', 'fixture poet', english.join(' ').toLowerCase());
  const bayt = db.prepare("SELECT p.id, p.title, p.verses_json AS verses, a.name AS poet FROM poems p JOIN poets a ON a.id=p.poet_id WHERE p.language='ar' AND p.layout_type='bayt' AND p.verse_count BETWEEN 8 AND 40 AND p.verses_json LIKE '%ُ%' AND length(p.title) > 5 ORDER BY p.id LIMIT 1").get();
  const untitled = db.prepare("SELECT p.id FROM poems p WHERE p.language='ar' AND trim(p.title)='' LIMIT 1").get() ?? null;
  const total = db.prepare('SELECT COUNT(*) AS n FROM poems').get().n;
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  db.close();
  // The interface's own words, so the checks press buttons by their label.
  const bundle = path.join(directory, 'labels.mjs');
  buildSync({ entryPoints: ['src/renderer/translations.ts'], bundle: true, format: 'esm', platform: 'node', outfile: bundle, logLevel: 'error' });
  const { translations } = await import(pathToFileURL(bundle).href);
  const keys = Object.keys(translations.en).filter(key => key.startsWith('bayan'));
  fs.writeFileSync(path.join(directory, 'labels.json'), JSON.stringify(Object.fromEntries(['ar', 'en'].map(lang => [lang, Object.fromEntries(keys.map(key => [key, translations[lang][key]]))]))));
  const tone = path.join(directory, 'reading.wav');
  const rate = 16000, seconds = 3, samples = rate * seconds, wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + samples * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) wav.writeInt16LE(Math.round(6000 * Math.sin(i / rate * 2 * Math.PI * 330)), 44 + i * 2);
  fs.writeFileSync(tone, wav);
  const env = { ...process.env, BAGLIB_DATA_DIR: directory, BAGLIB_KEY211_DIR: directory, BAGLIB_KEY211_EVIDENCE: evidence, BAGLIB_KEY211_FACTS: JSON.stringify({ english: Number(poem), bayt, untitled, total, tone }) };
  delete env.ELECTRON_RUN_AS_NODE;
  for (const phase of ['first', 'restart']) {
    code = await new Promise(resolve => {
      // Chromium's own fake microphone: the real recorder runs, but nothing in the room is heard.
      const child = spawn(electron, ['scripts/poetry-acceptance-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'], { env: { ...env, BAGLIB_KEY211_PHASE: phase }, stdio: 'inherit', windowsHide: true });
      const timeout = setTimeout(() => child.kill(), 420000);
      child.once('exit', value => { clearTimeout(timeout); resolve(value ?? 1); });
    });
    if (code) break;
  }
} finally {
  const cleanup = corpus?.cleanup();
  assert.equal(path.dirname(directory), data);
  assert.ok(path.basename(directory).startsWith('KEY-211-live-'));
  fs.rmSync(directory, { recursive: true, force: true });
  console.log(JSON.stringify({ cleanup, profileDeleted: !fs.existsSync(directory) }));
}
process.exit(code);
