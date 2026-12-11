import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeExtensionWarning } from '../../src/main/extension-warnings';
import { describeStall } from '../../src/main/stall-report';

test('KEY-620: an Electron extension warning becomes one short line with the extension name', () => {
  const text = "Warnings loading extension at C:\\x\\extensions\\a89151cc:\n  Manifest version 2 is deprecated, and support will be removed in 2025. See https://developer.chrome.com/x for details.\n  Permission 'contextMenus' is unknown or URL pattern is malformed.\n  Permission 'privacy' is unknown or URL pattern is malformed.\n";
  const s = summarizeExtensionWarning(text, () => 'uBlock Origin');
  assert.ok(s);
  assert.equal(s.line, '[baglib:extensions] uBlock Origin: Electron lacks contextMenus, privacy; Manifest V2 (harmless).');
  // The same warning from a second session gives the same key, so it is printed once.
  assert.equal(summarizeExtensionWarning(text, () => 'uBlock Origin')!.key, s.key);
  assert.equal(summarizeExtensionWarning('Something else', () => null), null);
  // Without a readable name the folder name is used; unexpected lines are kept.
  const odd = summarizeExtensionWarning("Warnings loading extension at C:\\x\\hb:\n  Permission 'identity' is unknown.\n  Some new warning.\n", () => null)!;
  assert.equal(odd.line, '[baglib:extensions] hb: Electron lacks identity; Some new warning. (harmless).');
});

test('KEY-620: the freeze line says whether BagLib was busy or waiting', () => {
  assert.match(describeStall(4700, ['search:get-fts-stats'], 4500, 30), /BagLib was busy itself; BagLib used 4500 ms.*computer 30% busy\)\. Requests running: search:get-fts-stats$/u);
  assert.match(describeStall(4700, [], 200, 97), /waiting: the computer was too busy/u);
  assert.match(describeStall(4700, [], 50, 20), /waiting \(a lock, the disk or another program\); BagLib used 50 ms of processor time, computer 20% busy\)\.$/u);
  assert.doesNotMatch(describeStall(500, [], 0, null), /computer/u);
});
