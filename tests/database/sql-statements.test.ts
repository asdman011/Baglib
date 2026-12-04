// Every fixed SQL statement the app prepares on its own database names tables and columns that exist.
// (KEY-497: a backup counted a table that had never existed, and the error was swallowed.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import Database from 'better-sqlite3';
import { migrations } from '../../src/main/database/migrations';
import { runMigrations } from '../../src/main/database/migrator';

// Code that reads other databases (packs, imported files), and the migrations themselves.
const OTHER = /[\\/](?:migrations|anki|feed)[\\/]|shamela|quran|sunnah|poetry|lexicon|hadith|dictionary/iu;

test('prepared statements fit the schema', () => {
  const db = new Database(':memory:');
  runMigrations(db, migrations);
  const files = (directory: string): string[] => fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? files(file) : entry.name.endsWith('.ts') ? [file] : [];
  });
  const wrong: string[] = [];
  let checked = 0;
  for (const file of files('src/main')) {
    if (OTHER.test(file)) continue;
    const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'prepare' && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) {
        try { db.prepare(node.arguments[0].text); checked++; }
        catch (error) { if (/no such (?:table|column)/u.test(String(error))) wrong.push(`${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${(error as Error).message}`); }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  db.close();
  assert.deepEqual(wrong, []);
  assert.ok(checked > 500, `${checked} statements were checked`);
});
