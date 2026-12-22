import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { runMigrations } from '../../src/main/database/migrator';
import { migrations } from '../../src/main/database/migrations';
import { AIResearchService } from '../../src/main/services/ai/ai-research.service';
import { hasPlainSecrets, openSecrets, sealSecrets, type SecretCipher } from '../../src/main/services/ai/ai-secret-store';

// A stand-in for Windows protection: reversible, and plainly not the key.
const fakeCipher = (available = true): SecretCipher => ({
  available: () => available,
  encrypt: plain => Buffer.from([...plain].reverse().join(''), 'utf8'),
  decrypt: buffer => [...buffer.toString('utf8')].reverse().join(''),
});

function freshDb() {
  const db = new Database(':memory:');
  runMigrations(db, migrations);
  return db;
}
const rawRow = (db: Database.Database) => String((db.prepare("SELECT value FROM app_settings WHERE key = 'ai_settings'").get() as { value: string }).value);

test('saving AI settings stores the keys encrypted and gives them back in plain', () => {
  const db = freshDb();
  const service = new AIResearchService(db, fakeCipher());
  service.saveSettings({ provider: 'gemini', geminiApiKey: 'AIza-secret-1', claudeApiKey: 'sk-ant-2', customApiKey: 'gsk-3', translationApiKey: 'deepl-4', apiKey: 'sk-5' });
  const row = rawRow(db);
  for (const key of ['AIza-secret-1', 'sk-ant-2', 'gsk-3', 'deepl-4', 'sk-5']) assert.ok(!row.includes(key), key);
  assert.match(row, /enc:v1:/u);
  assert.match(row, /"provider":"gemini"/u, 'everything else stays plain');
  const read = service.getSettings();
  assert.equal(read.geminiApiKey, 'AIza-secret-1');
  assert.equal(read.claudeApiKey, 'sk-ant-2');
  assert.equal(read.translationApiKey, 'deepl-4');
});

test('a row saved before encryption is encrypted the first time it is read', () => {
  const db = freshDb();
  db.prepare("INSERT INTO app_settings (key, value) VALUES ('ai_settings', ?)").run(JSON.stringify({ provider: 'claude', claudeApiKey: 'sk-ant-old' }));
  const service = new AIResearchService(db, fakeCipher());
  assert.equal(service.getSettings().claudeApiKey, 'sk-ant-old');
  assert.ok(!rawRow(db).includes('sk-ant-old'));
  assert.equal(service.getSettings().claudeApiKey, 'sk-ant-old', 'still readable after the migration');
});

test('without Windows protection the keys stay usable and are encrypted on a later start', () => {
  const db = freshDb();
  new AIResearchService(db, fakeCipher(false)).saveSettings({ geminiApiKey: 'AIza-plain' });
  assert.ok(rawRow(db).includes('AIza-plain'));
  assert.equal(new AIResearchService(db, null).getSettings().geminiApiKey, 'AIza-plain');
  new AIResearchService(db, fakeCipher()).getSettings();
  assert.ok(!rawRow(db).includes('AIza-plain'));
});

test('a key that cannot be decrypted is dropped instead of being sent as garbage', () => {
  const sealed = sealSecrets({ geminiApiKey: 'AIza-x', model: 'm' }, fakeCipher());
  assert.equal(hasPlainSecrets(sealed), false);
  const broken: SecretCipher = { available: () => true, encrypt: () => Buffer.alloc(0), decrypt: () => { throw new Error('other account'); } };
  const opened = openSecrets(sealed, broken);
  assert.equal(opened.geminiApiKey, undefined);
  assert.equal(opened.model, 'm');
  assert.equal(openSecrets(sealed, null).geminiApiKey, undefined);
});
