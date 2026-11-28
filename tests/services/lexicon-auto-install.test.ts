import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { migrations } from '../../src/main/database/migrations';
import { runMigrations } from '../../src/main/database/migrator';
import { findLexiconPack, needsLexiconPack, settleLexiconPack } from '../../src/main/services/dictionary/lexicon-auto-install';
import { ARABIC_LEXICON_SPECS } from '../../src/main/services/dictionary/arabic-lexicons';
import { DictionaryService } from '../../src/main/services/dictionary/dictionary.service';

const open = () => { const db = new Database(':memory:'); runMigrations(db, migrations); return db; };
const add = (db: Database.Database, id: string) => db.prepare(`INSERT INTO dictionaries (id, title, format, source_path, source_lang, target_lang, entry_count, is_enabled, created_at) VALUES (?, 'x', 'arabic-lexicons', 'x', 'ar', 'ar', 1, 1, 'x')`).run(id);

test('KEY-494: the pack is found beside the app, then in the profile', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lexicon-auto-'));
  const app = path.join(root, 'app'), profile = path.join(root, 'profile');
  assert.equal(findLexiconPack(app, profile), null);
  const second = path.join(profile, 'dictionaries', 'arabic_lexicons-main.zip');
  fs.mkdirSync(path.dirname(second), { recursive: true });
  fs.writeFileSync(second, 'x');
  assert.equal(findLexiconPack(app, profile), second);
  const first = path.join(app, 'repos', 'arabic_lexicons-main.zip');
  fs.mkdirSync(path.dirname(first), { recursive: true });
  fs.writeFileSync(first, 'x');
  assert.equal(findLexiconPack(app, profile), first);
  fs.rmSync(root, { recursive: true, force: true });
});

test('KEY-494: it runs once; an interrupted import is repeated and a removed pack stays removed', () => {
  const db = open();
  assert.equal(needsLexiconPack(db), true);
  add(db, 'arlex-lisan');
  assert.equal(needsLexiconPack(db), true, 'a partial import is completed');
  settleLexiconPack(db, 'installed');
  assert.equal(needsLexiconPack(db), false);
  db.close();

  const removed = open();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lexicon-auto-'));
  new DictionaryService(removed, path.join(dir, 'pack')).removeArabicLexiconsPack();
  assert.equal(needsLexiconPack(removed), false);
  removed.close();
  fs.rmSync(dir, { recursive: true, force: true });

  const full = open();
  for (const spec of ARABIC_LEXICON_SPECS.filter(item => item.table !== null)) add(full, spec.id);
  assert.equal(needsLexiconPack(full), false, 'an earlier complete import counts');
  full.close();
});
