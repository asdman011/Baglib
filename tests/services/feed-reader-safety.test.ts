import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { isSafeVideoEmbed, sanitizeReaderHtml } from '../../src/main/services/feed/reader-extract';
import { isCanonicalMove } from '../../src/main/services/feed/http-fetch';

// Review of Antigravity's feed work (2026-12-07): article HTML from any site must not run inside BagLib.

test('an iframe on a video host cannot smuggle markup through srcdoc', () => {
  const clean = sanitizeReaderHtml(
    '<iframe src="https://www.youtube.com/embed/abc" srcdoc="<script>parent.baglib</script>" name="x" allow="camera"></iframe>',
  );
  assert.ok(clean.includes('src="https://www.youtube.com/embed/abc"'));
  assert.ok(!/srcdoc|<script|name=|allow=/i.test(clean), clean);
  assert.ok(clean.includes('sandbox='), 'player frames are sandboxed');
});

test('video embeds are matched on the host, not anywhere in the address', () => {
  assert.equal(isSafeVideoEmbed('https://www.youtube-nocookie.com/embed/abc'), true);
  assert.equal(isSafeVideoEmbed('https://player.vimeo.com/video/1'), true);
  assert.equal(isSafeVideoEmbed('https://evil.example/?u=youtube.com'), false);
  assert.equal(isSafeVideoEmbed('https://evil.example/embed/abc'), false);
  assert.equal(isSafeVideoEmbed('https://youtube.com.evil.example/embed/abc'), false);
  const clean = sanitizeReaderHtml('<p>a</p><iframe src="https://evil.example/embed/x"></iframe>');
  assert.ok(!clean.includes('iframe'), clean);
});

test('script addresses hidden with tabs, newlines or entities are removed', () => {
  const clean = sanitizeReaderHtml(
    '<a href="java&#x09;script:alert(1)">a</a><a href=" jav&#10;ascript:alert(1)">b</a><a href="data:text/html,<script>1</script>">c</a><a href="https://ok.example/">d</a>',
  );
  assert.ok(!/javascript|data:text/i.test(clean.replace(/\s/g, '')), clean);
  assert.ok(clean.includes('href="https://ok.example/"'));
});

test('svg, meta refresh, base and inline styles do not survive', () => {
  const clean = sanitizeReaderHtml(
    '<svg><a xlink:href="javascript:alert(1)"><text>x</text></a></svg><meta http-equiv="refresh" content="0;url=https://evil.example"><base href="https://evil.example/"><div style="position:fixed;inset:0">cover</div>',
  );
  assert.ok(!/<svg|<meta|<base|style=/i.test(clean), clean);
  assert.ok(clean.includes('cover'), 'text is kept');
});

test('raster data images stay, svg data images go', () => {
  const clean = sanitizeReaderHtml('<img src="data:image/png;base64,AAAA"><img src="data:image/svg+xml,<svg onload=alert(1)>">');
  assert.ok(clean.includes('data:image/png;base64,AAAA'));
  assert.ok(!clean.includes('svg'), clean);
});

test('the reader never puts raw stored feed HTML or the summary into the page as markup', () => {
  const source = fs.readFileSync(path.resolve('src/renderer/components/feed/FeedReaderPane.tsx'), 'utf8');
  assert.ok(!/useState\(item\?\.contentHtml/.test(source), 'initial reader HTML must not be the stored feed HTML');
  assert.ok(!/<p>\$\{item\.summary\}/.test(source), 'the summary must be rendered as text');
});

test('only https or www moves of the same feed address are saved as the new address', () => {
  assert.equal(isCanonicalMove('http://example.com/feed', 'https://example.com/feed'), true);
  assert.equal(isCanonicalMove('https://example.com/feed', 'https://www.example.com/feed/'), true);
  assert.equal(isCanonicalMove('https://www.example.com/rss', 'https://example.com/rss'), true);
  assert.equal(isCanonicalMove('https://example.com/feed', 'https://consent.example.com/?next=feed'), false);
  assert.equal(isCanonicalMove('https://example.com/feed', 'https://example.com/login'), false);
  assert.equal(isCanonicalMove('https://example.com/feed', 'https://cdn.other.net/feed.xml?sig=1'), false);
  assert.equal(isCanonicalMove('https://example.com/feed', 'http://example.com/feed'), false);
});
