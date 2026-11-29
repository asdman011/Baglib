import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { backupLibrary, titles } from '../helpers/backup-library';
import { FakeDropbox, FakeNextcloud, FakeOneDrive } from '../helpers/fake-clouds';
import { pendingDatabase } from '../../src/main/database/pending-database';
import { backupFailure } from '../../src/main/services/sync/drive-backup';
import { backupName, parseBackupName } from '../../src/main/services/sync/backup-remote';
import { nextcloudServer } from '../../src/main/services/sync/nextcloud-remote';
import { BACKUP_APP_IDS, type BackupProvider } from '../../src/shared/drive-backup';

const code = (expected: string) => (error: unknown) => { assert.equal(backupFailure(error), expected); return true; };
const SERVER = 'https://cloud.example.invalid/nc';
const kinds = [['microsoft', () => new FakeOneDrive()], ['dropbox', () => new FakeDropbox()], ['nextcloud', () => new FakeNextcloud(SERVER)]] as const;
type Fake = FakeOneDrive | FakeDropbox | FakeNextcloud;
const ready = (app: ReturnType<typeof backupLibrary>, provider: BackupProvider) => { if (provider !== 'nextcloud') { app.options.advanced = true; app.cloud.setAppId(provider, 'stand-in-app'); app.options.advanced = false; } };

for (const [provider, make] of kinds) {
  test(`${provider}: sign-in, backup, list, restore at the next start and disconnect`, async t => {
    const fake: Fake = make(), app = backupLibrary(t, fake);
    ready(app, provider);
    app.addBook('w1', 'عِلْمُ الحديث');
    // Larger than two parts, so the upload is really done in parts; a drop, a lost answer and a server fault on the way.
    fs.mkdirSync(path.join(app.root, 'covers'));
    fs.writeFileSync(path.join(app.root, 'covers', 'big.jpg'), randomBytes(18 * 1024 * 1024));
    assert.equal((await app.cloud.connect(provider, 'ar', SERVER)).connected, true);
    fake.partFailures = provider === 'nextcloud' ? ['drop', 502] : ['drop', 'late', 503];
    const item = await app.cloud.backup(provider, () => {});
    assert.deepEqual([item.books, item.tooNew, fake.files.size], [1, false, 1]);
    const list = await app.cloud.list(provider);
    assert.equal(list.account.email, 'reader@example.invalid');
    assert.deepEqual(list.items.map(entry => entry.id), [item.id]);
    // Another file in the same folder is not taken for a backup.
    fake.files.set('other', { id: provider === 'dropbox' ? 'id:other' : 'other', name: 'notes.zip', bytes: Buffer.from('x'), at: '' });
    assert.equal((await app.cloud.list(provider)).items.length, 1);
    app.addBook('w2', 'later');
    // Damaged on the way back: refused, nothing prepared.
    const stored = [...fake.files.values()][0], good = stored.bytes;
    stored.bytes = Buffer.concat([good.subarray(0, -5), Buffer.alloc(5, 7)]);
    await assert.rejects(app.cloud.restore(provider, item.id, () => {}), code('damaged'));
    assert.equal(pendingDatabase(app.dataDir), null);
    stored.bytes = good;
    assert.equal((await app.cloud.restore(provider, item.id, () => {})).pending?.kind, 'restore');
    assert.deepEqual(titles(app.db), ['عِلْمُ الحديث', 'later']);
    app.restart();
    assert.deepEqual(titles(app.db), ['عِلْمُ الحديث']);
    assert.equal(app.cloud.status(provider).connected, true, 'the sign-in stays');
    // No token or app password in readable form anywhere in the settings.
    const settings = JSON.stringify(app.db.prepare('SELECT value FROM app_settings').all()), tokens = app.vault.read(`${provider}-backup`).tokens!;
    assert.ok(!settings.includes(tokens.access) && !(tokens.refresh && settings.includes(tokens.refresh)));
    assert.equal((await app.cloud.disconnect(provider)).connected, false);
    if (!(fake instanceof FakeOneDrive)) assert.equal(fake.revoked, true);
    await assert.rejects(app.cloud.backup(provider, () => {}), code('not-connected'));
    assert.deepEqual(fs.readdirSync(path.join(app.root, 'temp')), []);
  });

  test(`${provider}: cancelled, offline, full, ended sign-in and an answer that never comes`, async t => {
    const fake: Fake = make(), app = backupLibrary(t, fake);
    ready(app, provider);
    if (provider !== 'nextcloud') { fake.browser = 'deny'; await assert.rejects(app.cloud.connect(provider, 'en', SERVER), code('cancelled')); }
    fake.browser = 'ignore';
    const waiting = app.cloud.connect(provider, 'en', SERVER);
    await new Promise(resolve => setTimeout(resolve, 60));
    assert.equal(app.cloud.status(provider).signingIn, true);
    const before = fake.opened.length;
    await app.cloud.reopen(provider);
    assert.equal(fake.opened.length, before + 1);
    assert.equal(fake.opened.at(-1), fake.opened.at(-2), 'the same page is shown again');
    await assert.rejects(app.cloud.connect(provider, 'en', SERVER), code('busy'));
    app.cloud.cancel(provider);
    await assert.rejects(waiting, code('cancelled'));
    await assert.rejects(app.cloud.reopen(provider), code('invalid-request'));
    fake.browser = 'accept';
    fake.offline = true;
    await assert.rejects(app.cloud.connect(provider, 'en', SERVER), code('offline'));
    fake.offline = false;
    await app.cloud.connect(provider, 'en', SERVER);
    fake.partFailures = [507];
    await assert.rejects(app.cloud.backup(provider, () => {}), code('drive-full'));
    fake.partFailures = [];
    if (fake instanceof FakeNextcloud) fake.quota = fake.usage + 10; else fake.limit = fake.usage + 10;
    await assert.rejects(app.cloud.backup(provider, () => {}), code('drive-full'));
    if (fake instanceof FakeNextcloud) { fake.quota = -3; assert.equal((await app.cloud.list(provider)).account.limitBytes, null, 'no limit'); } else fake.limit = 1e12;
    fake.offline = true;
    await assert.rejects(app.cloud.list(provider), code('offline'));
    fake.offline = false;
    assert.equal(fake.files.size, 0);
    if (fake instanceof FakeNextcloud) { assert.equal(fake.unfinished, 0); fake.revokeOutside(); }
    else {
      fake.expireAccess();
      await app.cloud.list(provider); // Renewed by itself.
      fake.expireAccess(); fake.refreshValid = false;
    }
    await assert.rejects(app.cloud.list(provider), code('sign-in-expired'));
    assert.equal(app.cloud.status(provider).connected, false);
  });
}

test('without an application ID there is no sign-in; only an advanced user can enter one, and another ID ends the sign-in', async t => {
  const fake = new FakeOneDrive(), app = backupLibrary(t, fake);
  assert.deepEqual([BACKUP_APP_IDS.microsoft, BACKUP_APP_IDS.dropbox], ['', '']);
  assert.equal(app.cloud.status('microsoft').configured, false);
  assert.equal(app.cloud.status('google').configured, true);
  assert.equal(app.cloud.status('nextcloud').configured, true);
  await assert.rejects(app.cloud.connect('microsoft', 'ar'), code('not-configured'));
  assert.deepEqual(fake.opened, []);
  assert.throws(() => app.cloud.setAppId('microsoft', 'x'), code('invalid-request'));
  app.options.advanced = true;
  assert.throws(() => app.cloud.setAppId('microsoft', 'a b'), code('invalid-request'));
  assert.throws(() => app.cloud.setSecret('microsoft', 'x'), code('invalid-request'));
  app.cloud.setAppId('microsoft', 'one');
  fake.hideAccount = true; fake.giveHash = false;
  await app.cloud.connect('microsoft', 'ar');
  assert.equal((await app.cloud.list('microsoft')).account.limitBytes, null, 'works without the account details');
  await app.cloud.backup('microsoft', () => {});
  assert.equal(app.cloud.setAppId('microsoft', 'one').connected, true);
  assert.equal(app.cloud.setAppId('microsoft', 'two').connected, false);
  fake.scopeLess = true;
  await assert.rejects(app.cloud.connect('microsoft', 'ar'), code('permission-denied'));
});

test('Nextcloud: addresses, a server that is not one, and answers that point elsewhere', async t => {
  for (const [typed, clean] of [['cloud.example.invalid', 'https://cloud.example.invalid'], [' https://c.example/nc/ ', 'https://c.example/nc'], ['https://c.example/index.php/apps/files', 'https://c.example'], ['https://c.example/nc/remote.php/dav/files/me/', 'https://c.example/nc']]) assert.equal(nextcloudServer(typed), clean);
  for (const bad of ['', 'http://c.example', 'https://me:pw@c.example', 'ftp://c.example', 'https://c.example/?a=1', 'nothing', 'javascript:alert(1)', 5]) assert.throws(() => nextcloudServer(bad), code('bad-server'), String(bad));
  const fake = new FakeNextcloud(SERVER), app = backupLibrary(t, fake);
  fake.installed = false;
  await assert.rejects(app.cloud.connect('nextcloud', 'ar', SERVER), code('bad-server'));
  fake.installed = true;
  fake.claims = { login: 'https://evil.example/login' };
  await assert.rejects(app.cloud.connect('nextcloud', 'ar', SERVER), code('sign-in-failed'));
  fake.claims = { login: 'http://cloud.example.invalid/nc/login' };
  await assert.rejects(app.cloud.connect('nextcloud', 'ar', SERVER), code('sign-in-failed'));
  assert.deepEqual(fake.opened, [], 'no other address is ever opened');
  fake.claims = { server: 'https://evil.example' };
  await assert.rejects(app.cloud.connect('nextcloud', 'ar', SERVER), code('sign-in-failed'));
  fake.claims = {};
  assert.equal((await app.cloud.connect('nextcloud', 'ar', SERVER)).server, SERVER);
});

test('a connection typed in earlier is left as it was by the new sign-ins', async t => {
  const fake = new FakeNextcloud(SERVER), app = backupLibrary(t, fake);
  const old = { provider: 'nextcloud', nextcloud: { url: SERVER, username: 'me', password: 'kept' }, dropbox: { token: 'kept-too' } };
  app.settings.set('cloud_storage_config', old);
  await app.cloud.connect('nextcloud', 'en', SERVER);
  await app.cloud.disconnect('nextcloud');
  assert.deepEqual(app.settings.get('cloud_storage_config'), old);
});

test('the name of a backup says what the list needs', () => {
  const facts = { sha256: 'a'.repeat(64), schema: 61, books: 6, notes: 0, app: '0.1.0' };
  const name = backupName(new Date('2026-11-29T09:12:33Z'), facts);
  assert.equal(name, 'BagLib 2026-11-29 09-12-33 v61 b6 n0 aaaaaaaaaaaaaaaa.zip');
  assert.deepEqual(parseBackupName(name), { createdAt: '2026-11-29T09:12:33Z', facts: { sha256: 'a'.repeat(16), schema: 61, books: 6, notes: 0, app: '' } });
  for (const other of ['notes.zip', name + '.part', name.replace('v61', 'v'), '../' + name]) assert.equal(parseBackupName(other), null);
});
