// KEY-661 live check runner: fetches a fresh BBC article URL from BBC RSS, then runs Electron off-screen
// in both Arabic (RTL) and English (LTR) with throwaway profiles under .baglib-data/.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import { rendererAnswers } from '../lib/renderer.mjs';

const data = fs.realpathSync('.baglib-data');
const evidence = path.join(data, 'KEY-661-live', new Date().toISOString().replace(/[:.]/g, '-'));
fs.mkdirSync(evidence, { recursive: true });

// Fetch one live BBC article URL from the official RSS feed so the test never hits a stale link.
const rssRes = await fetch('https://feeds.bbci.co.uk/news/rss.xml');
assert.equal(rssRes.status, 200, 'BBC RSS feed reachable');
const rssXml = await rssRes.text();
const match = rssXml.match(/<link>(https:\/\/www\.bbc\.(?:com|co\.uk)\/news\/articles\/[^<]+)<\/link>/i);
assert.ok(match && match[1], 'found a live BBC article URL in RSS');
const articleUrl = match[1].replace(/\?.*$/, '');
console.log('Live BBC article URL:', articleUrl);

let renderer;
let server;
if (!(await rendererAnswers())) {
  renderer = next({ dev: true, quiet: true, dir: path.resolve('src/renderer'), hostname: '127.0.0.1', port: 3000 });
  await renderer.prepare();
  server = http.createServer(renderer.getRequestHandler());
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(3000, '127.0.0.1', resolve);
  });
}

let failed = 0;
try {
  for (const lang of (process.env.BAGLIB_LIVE_LANGS || 'ar,en').split(',')) {
    const directory = fs.mkdtempSync(path.join(data, `feed-save-page-live-${lang}-`));
    const env = {
      ...process.env,
      BAGLIB_DATA_DIR: directory,
      BAGLIB_LIVE_DIR: directory,
      BAGLIB_LIVE_EVIDENCE: evidence,
      BAGLIB_LIVE_LANG: lang,
      BAGLIB_LIVE_ARTICLE_URL: articleUrl,
      BAGLIB_REGISTER_PROTOCOL: '0',
      BAGLIB_DEV_URL: 'http://localhost:3000',
    };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.BAGLIB_LIVE_VISIBLE;

    const code = await new Promise((resolve) => {
      const child = spawn(
        electron,
        ['scripts/feed-save-page-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion'],
        { env, stdio: 'inherit', windowsHide: true },
      );
      const timeout = setTimeout(
        () => spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }),
        180_000,
      );
      child.once('exit', (value) => {
        clearTimeout(timeout);
        resolve(value ?? 1);
      });
    });
    failed ||= code;

    const resolved = path.resolve(directory);
    assert.equal(path.dirname(resolved), data);
    try {
      fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    } catch (error) {
      console.error(String(error));
    }
  }
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (renderer) await renderer.close().catch(() => {});
}

console.log('evidence:', evidence);
process.exit(failed ? 1 : 0);
