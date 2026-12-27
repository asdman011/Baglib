import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isAppPage } from '../../src/main/ipc/app-frame';

// 2026-12-27: the installed app's pages are app://-/, and they were never told that the Quran had been set up.
test('the installed app, a local file and development are BagLib\'s own pages; others are not', () => {
  for (const url of ['app://-/', 'app://-/?widget=planner', 'file:///C:/baglib/index.html', 'http://localhost:3000', 'http://localhost:3000/?widget=search']) assert.ok(isAppPage(url), url);
  for (const url of ['', 'about:blank', 'app://other/', 'https://qul.tarteel.ai/', 'http://localhost:30001/', 'https://app//-/']) assert.ok(!isAppPage(url), url);
});

test('a change in the Quran is told to every one of BagLib\'s own pages', () => {
  const source = fs.readFileSync('src/main/ipc/quran.ts', 'utf8');
  assert.match(source, /isAppPage\(window\.webContents\.getURL\(\)\)\) window\.webContents\.send\('quran:changed'\)/u);
});
