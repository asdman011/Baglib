import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { isAnkiConnectPayload } from '../../src/main/ipc/anki-connect';

// KEY-568 (2026-12-07): BagLib's own windows keep the browser's same-origin protection on.

test('no BagLib window turns web security off', () => {
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(entry.name) && /webSecurity\s*:\s*false/.test(fs.readFileSync(full, 'utf8'))) offenders.push(full);
    }
  };
  walk(path.resolve('src/main'));
  assert.deepEqual(offenders, []);
});

test('the Anki bridge only passes an action name, version and parameters', () => {
  assert.equal(isAnkiConnectPayload({ action: 'version', version: 6 }), true);
  assert.equal(isAnkiConnectPayload({ action: 'addNotes', version: 6, params: { notes: [] } }), true);
  assert.equal(isAnkiConnectPayload({ action: '../x', version: 6 }), false);
  assert.equal(isAnkiConnectPayload({ action: 'version' }), false);
  assert.equal(isAnkiConnectPayload({ action: 'version', version: 6, params: [] }), false);
  assert.equal(isAnkiConnectPayload(null), false);
});
