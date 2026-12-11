import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  findWorkingRssHubUrl,
  loadRadarRules,
  matchRadarRules,
  normalizeRssHubInstance,
  resolveRssHubCandidates,
  rssHubInstances,
  rssHubRouteOf,
  type RadarRules,
} from '../../src/main/services/feed/rsshub';

// KEY-615: RSSHub feeds for sites without their own feed. Rules shaped like RSSHub's radar-rules.json.
const rules: RadarRules = {
  'github.com': {
    _name: 'GitHub',
    '.': [
      { title: 'User Repo', source: ['/:user'], target: '/github/repos/:user' },
      { title: 'Repo Issues', source: ['/:user/:repo/issues', '/:user/:repo'], target: '/github/issue/:user/:repo' },
      { title: 'File Commits', source: ['/:user/:repo/blob/:branch/*filepath'], target: '/github/file/:user/:repo/:branch/:filepath' },
    ],
  },
  'aljazeera.net': {
    _name: 'Aljazeera',
    www: [
      { title: 'News', source: ['/:category', '/'], target: '/aljazeera/arabic/:category' },
      { title: 'Official RSS', source: ['/rss', '/'], target: '/aljazeera/arabic/rss' },
    ],
  },
  'example.org': { _name: 'Fn', '.': [{ title: 'Function target', source: ['/'], target: { fn: true } }] },
};

const feedXml = '<?xml version="1.0"?><rss version="2.0"><channel><title>t</title><item><title>a</title><link>https://x/a</link></item></channel></rss>';

test('a page address maps to RSSHub routes, filling its parameters', () => {
  assert.deepEqual(matchRadarRules(rules, 'https://github.com/DIYgod').map((r) => r.route), ['/github/repos/DIYgod']);
  assert.deepEqual(matchRadarRules(rules, 'https://github.com/DIYgod/RSSHub').map((r) => r.route), ['/github/issue/DIYgod/RSSHub']);
  assert.equal(matchRadarRules(rules, 'https://github.com/a/b/blob/main/lib/x.ts')[0]?.route, '/github/file/a/b/main/lib/x.ts');
  // "www" rules; a target needing a parameter the address lacks is skipped.
  assert.deepEqual(matchRadarRules(rules, 'https://www.aljazeera.net/').map((r) => r.route), ['/aljazeera/arabic/rss']);
  assert.deepEqual(matchRadarRules(rules, 'https://aljazeera.net/news').map((r) => r.route), ['/aljazeera/arabic/news']);
  assert.equal(matchRadarRules(rules, 'https://example.org/').length, 0, 'non-text targets are ignored');
  assert.equal(matchRadarRules(rules, 'https://unknown.test/x').length, 0);
  assert.equal(matchRadarRules(rules, 'not a url').length, 0);
});

test('servers: the user\'s own first, then the public mirrors; a feed address knows its route', () => {
  assert.equal(normalizeRssHubInstance('rsshub.example.org/'), 'https://rsshub.example.org');
  assert.equal(normalizeRssHubInstance('ftp://x'), null);
  const all = rssHubInstances(['https://my.hub/', 'https://rsshub.rssforever.com']);
  assert.equal(all[0], 'https://my.hub');
  assert.equal(all.filter((s) => s === 'https://rsshub.rssforever.com').length, 1);
  assert.equal(rssHubRouteOf('https://rsshub.rssforever.com/github/repos/a?limit=5', all), '/github/repos/a?limit=5');
  assert.equal(rssHubRouteOf('https://news.example.com/rss', all), null);
});

test('a dead mirror is skipped and the next one that returns a feed is used', async () => {
  const calls: string[] = [];
  const fetcher = async (url: string) => {
    calls.push(url);
    if (url.startsWith('https://a.hub')) throw new Error('down');
    if (url.startsWith('https://b.hub')) return new Response('<html>Just a moment</html>', { status: 200, headers: { 'content-type': 'text/html' } });
    return new Response(feedXml, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
  };
  const url = await findWorkingRssHubUrl('/github/repos/a', ['https://a.hub', 'https://b.hub', 'https://c.hub'], { fetcher });
  assert.equal(url, 'https://c.hub/github/repos/a');
  assert.equal(calls.length, 3);
});

test('only routes that really return a feed are offered', async () => {
  const fetcher = async (url: string) =>
    url.includes('/github/repos/')
      ? new Response(feedXml, { status: 200, headers: { 'content-type': 'application/rss+xml' } })
      : new Response('nope', { status: 503 });
  const found = await resolveRssHubCandidates('https://github.com/DIYgod', { fetcher, instances: ['https://c.hub'], rules });
  assert.equal(found.length, 1);
  assert.equal(found[0].feedUrl, 'https://c.hub/github/repos/DIYgod');
  assert.equal(found[0].via, 'rsshub');
  assert.equal(found[0].sourceType, 'rss');
});

test('the rules are cached for a week and an old copy is used when offline', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-rsshub-'));
  const file = path.join(dir, 'rules.json');
  try {
    let calls = 0;
    const online = async () => {
      calls += 1;
      return new Response(JSON.stringify(rules), { status: 200, headers: { 'content-type': 'application/json', etag: '"v1"' } });
    };
    const now = Date.parse('2026-12-11T00:00:00Z');
    assert.ok((await loadRadarRules({ fetcher: online, file, now }))?.['github.com']);
    assert.ok(await loadRadarRules({ fetcher: online, file, now: now + 1000 }));
    assert.equal(calls, 1, 'read from the cache within a week');
    const offline = async () => { throw new Error('offline'); };
    const old = await loadRadarRules({ fetcher: offline, file, now: now + 8 * 24 * 3600 * 1000 });
    assert.ok(old?.['github.com'], 'the old copy is used when the network fails');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
