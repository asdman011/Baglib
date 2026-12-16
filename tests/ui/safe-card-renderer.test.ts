import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { SafeCardRenderer, filterCardFrameMessage } from '../../src/renderer/components/knowledge/SafeCardRenderer';
import { computeTypeDiff } from '../../src/shared/revision/template-engine';

test('safe card renderer: iframe has sandbox="allow-scripts" without allow-same-origin and strict CSP', () => {
  const maliciousScript = `
    <script>
      try { window.parent.location = 'about:blank'; } catch(e) { window.__parentBlocked = true; }
      try { window.electronAPI.test(); } catch(e) { window.__electronBlocked = true; }
      try { require('fs'); } catch(e) { window.__requireBlocked = true; }
      try { fetch('https://example.com'); } catch(e) { window.__fetchBlocked = true; }
    </script>
  `;

  // Render component via renderToString
  const comp = React.createElement(SafeCardRenderer, {
    html: `<div>Front Text</div>${maliciousScript}`,
    css: '.card { color: red; }',
    side: 'front',
    rtl: true,
  });

  const htmlOutput = renderToString(comp);

  // Check iframe attributes in the rendered markup
  assert.ok(htmlOutput.includes('sandbox="allow-scripts"'));
  assert.ok(!htmlOutput.includes('allow-same-origin'));

  // Decode srcdoc from HTML attribute
  assert.ok(htmlOutput.includes('default-src &#x27;none&#x27;') || htmlOutput.includes("default-src 'none'"));
  assert.ok(htmlOutput.includes('line-height: 2.2;'));
  assert.ok(htmlOutput.includes('dir=&quot;rtl&quot;') || htmlOutput.includes('dir="rtl"'));
});

test('safe card renderer: type-in card character diff shows exact matching and ignores tashkeel with type:nc', () => {
  const expected = 'إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ';
  const typedWithTashkeel = 'إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ';
  const typedPlain = 'انما الاعمال بالنيات';

  // Exact matching with matching diacritics
  const diffMatching = computeTypeDiff(typedWithTashkeel, expected, false);
  assert.equal(diffMatching.isCorrect, true);

  // type:nc ignores combining diacritics
  const diffNc = computeTypeDiff(typedPlain, expected, true);
  assert.ok(diffNc.isCorrect);
  assert.ok(diffNc.html.includes('type-diff'));

  // Without nc, diacritics mismatch is marked
  const diffExact = computeTypeDiff(typedPlain, expected, false);
  assert.equal(diffExact.isCorrect, false);
});

test('safe card renderer: rejects messages from foreign windows or unknown message types', () => {
  const targetWindow = { name: 'iframe-window' };
  const foreignWindow = { name: 'foreign-window' };
  const frameId = ':r1:';

  // 1. Message from foreign window is ignored
  const foreignMsg = filterCardFrameMessage(foreignWindow, targetWindow, {
    type: 'baglib-card-type-answer',
    frameId,
    value: 'secret',
  }, frameId);
  assert.equal(foreignMsg, null);

  // 2. Message with mismatched frameId is ignored
  const wrongFrameMsg = filterCardFrameMessage(targetWindow, targetWindow, {
    type: 'baglib-card-type-answer',
    frameId: ':r999:',
    value: 'answer',
  }, frameId);
  assert.equal(wrongFrameMsg, null);

  // 3. Message with unknown type is ignored
  const unknownTypeMsg = filterCardFrameMessage(targetWindow, targetWindow, {
    type: 'malicious-action',
    frameId,
  }, frameId);
  assert.equal(unknownTypeMsg, null);

  // 4. Valid typing message is accepted and text capped at 2000 chars
  const longValue = 'a'.repeat(3000);
  const validTyping = filterCardFrameMessage(targetWindow, targetWindow, {
    type: 'baglib-card-type-answer',
    frameId,
    value: longValue,
  }, frameId);
  assert.ok(validTyping);
  assert.equal(validTyping.value?.length, 2000);

  // 5. Valid TTS message is accepted and text capped
  const validTts = filterCardFrameMessage(targetWindow, targetWindow, {
    type: 'baglib-card-tts-play',
    frameId,
    text: longValue,
    lang: 'ar_SA',
  }, frameId);
  assert.ok(validTts);
  assert.equal(validTts.text?.length, 2000);
  assert.equal(validTts.lang, 'ar_SA');

  // 6. Height resize is clamped between 60 and 1600
  const smallResize = filterCardFrameMessage(targetWindow, targetWindow, {
    type: 'baglib-card-resize',
    frameId,
    height: 10,
  }, frameId);
  assert.equal(smallResize?.height, 60);

  const largeResize = filterCardFrameMessage(targetWindow, targetWindow, {
    type: 'baglib-card-resize',
    frameId,
    height: 5000,
  }, frameId);
  assert.equal(largeResize?.height, 1600);
});

test('safe card renderer (KEY-407): frame follows the app theme, not the OS colour scheme', () => {
  const render = (theme: 'light' | 'dark') =>
    renderToString(React.createElement(SafeCardRenderer, { html: '<div>x</div>', side: 'front', theme }));
  const dark = render('dark');
  const light = render('light');
  assert.ok(dark.includes('class=&quot;theme-dark&quot;') || dark.includes('class="theme-dark"'));
  assert.ok(light.includes('class=&quot;theme-light&quot;') || light.includes('class="theme-light"'));
  assert.ok(dark.includes('data-card-theme="dark"'));
  assert.ok(!dark.includes('prefers-color-scheme'), 'the OS media query must not drive the card colours');
  assert.ok(dark.includes(':root.theme-dark'));
});

test('stock note types (KEY-407): built-in CSS has no hard-coded white background or black text', async () => {
  const src = (await import('node:fs')).readFileSync('src/main/database/migrations/030_card_notes.ts', 'utf8');
  assert.ok(!src.includes('background-color: white'));
  assert.ok(!/color: black;/u.test(src));
  assert.ok(src.includes('color: var(--fg, black); background-color: transparent;'));
});

test('safe card renderer (KEY-391): card media names are swapped for data URLs, nothing else is touched', async () => {
  const { cardMediaNames, substituteCardMedia } = await import('../../src/renderer/components/knowledge/SafeCardRenderer');
  const name = `${'b'.repeat(40)}.png`;
  const html = `<img src="${name}"><img src='https://example.com/x.png'><img src="../secret.png">`;
  assert.deepEqual(cardMediaNames(html), [name]);
  const out = substituteCardMedia(html, new Map([[name, 'data:image/png;base64,AAAA']]));
  assert.ok(out.includes('<img src="data:image/png;base64,AAAA">'));
  assert.ok(out.includes("https://example.com/x.png"), 'remote URLs are left alone (the frame CSP blocks them)');
  assert.ok(out.includes('../secret.png'));
});

test('safe card renderer (KEY-391): frame carries the image occlusion drawer with localised strings', () => {
  const html = renderToString(
    React.createElement(SafeCardRenderer, {
      html: '<div id="image-occlusion-container"><canvas id="image-occlusion-canvas"></canvas></div>',
      side: 'front',
      theme: 'dark',
      ioStrings: { toggleMasks: 'إظهار الأقنعة', noImage: 'لا صورة' },
    })
  );
  assert.ok(html.includes('anki.imageOcclusion') || html.includes('window.anki'), 'drawer script is inlined');
  assert.ok(html.includes('إظهار الأقنعة'));
  assert.ok(html.includes('#image-occlusion-canvas { position: absolute;'));
});

test('review answer line (KEY-391): hidden only when the stored back is template HTML', async () => {
  const { isTemplateHtml } = await import('../../src/renderer/components/knowledge/SafeCardRenderer');
  assert.equal(isTemplateHtml('آية الكرسي'), false);
  assert.equal(isTemplateHtml('a < b and c > d'), false);
  assert.equal(isTemplateHtml(''), false);
  assert.equal(isTemplateHtml('<div style="display: none"><div class="cloze-highlight"></div></div>'), true);
  assert.equal(isTemplateHtml('Front<hr id=answer>Back'), true);
});

test('saved cards list (KEY-393 follow-up): template HTML shows as readable text, plain cards unchanged', async () => {
  const { cardTextForList } = await import('../../src/renderer/components/knowledge/SafeCardRenderer');
  assert.equal(cardTextForList('آية الكرسي', 'back'), 'آية الكرسي');
  assert.equal(cardTextForList('Every reader keeps a note', 'front'), 'Every reader keeps a note');
  assert.equal(cardTextForList('Front text\n\n<hr id=answer>\n\nBack text', 'back'), 'Back text');
  assert.equal(cardTextForList('a &amp; b<br>c', 'front'), 'a & b\nc');
  const io = '<div style="display: none"><div class="cloze" data-ordinal="1"></div></div><div id="image-occlusion-container"><img src="x.png"><canvas></canvas></div><script>anki.imageOcclusion.setup();</script>';
  assert.ok(!cardTextForList(io, 'front').includes('<'), 'no markup leaks');
  assert.ok(!cardTextForList(io, 'front').includes('anki.'), 'no script text leaks');
});

test('safe card renderer (KEY-653): fresh iframe key on srcDoc change and non-looping body height measurement', async () => {
  const { cardFrameKey } = await import('../../src/renderer/components/knowledge/SafeCardRenderer');
  const k1 = cardFrameKey('<html><body>front</body></html>');
  const k2 = cardFrameKey('<html><body>front<hr id=answer>back</body></html>');
  assert.notEqual(k1, k2, 'changing srcDoc must change the iframe key so sandboxed OOPIFs mount cleanly');
  assert.equal(k1, cardFrameKey('<html><body>front</body></html>'), 'identical srcDoc keeps a stable key');

  const html = renderToString(
    React.createElement(SafeCardRenderer, { html: '<div>Question</div>', css: '.card { font-size: 20px; }', side: 'front' }),
  );
  assert.ok(html.includes('getBoundingClientRect().height'), 'reportHeight measures body/card bounding height rather than viewport scrollHeight');
  assert.ok(!html.includes('document.documentElement.scrollHeight || document.body.scrollHeight'), 'must not feed iframe viewport height back into resize');
});

test('image occlusion sizing (KEY-701): fills card width up to natural size and avoids 95vh iframe cap', async () => {
  const { computeImageOcclusionSize } = await import('../../src/shared/revision/image-occlusion-frame');

  // Portrait scanned page (884 x 1041) inside ~680px review card fills available width
  const desktop = computeImageOcclusionSize(884, 1041, 680);
  assert.equal(desktop.width, 680);
  assert.ok(Math.abs(desktop.height - (680 * 1041) / 884) < 0.01);

  // Narrow 480px window (~368px available) shrinks proportionally without overflow
  const narrow = computeImageOcclusionSize(884, 1041, 368);
  assert.equal(narrow.width, 368);
  assert.ok(Math.abs(narrow.height - (368 * 1041) / 884) < 0.01);

  // Small image is not upscaled beyond its natural width
  const small = computeImageOcclusionSize(300, 200, 680);
  assert.deepEqual(small, { width: 300, height: 200 });

  // Landscape image wider than card scales down to available width
  const landscape = computeImageOcclusionSize(1600, 900, 640);
  assert.deepEqual(landscape, { width: 640, height: 360 });

  // Non-positive or invalid inputs fail safely
  assert.deepEqual(computeImageOcclusionSize(0, 100, 640), { width: 0, height: 0 });
  assert.deepEqual(computeImageOcclusionSize(884, 1041, 0), { width: 884, height: 1041 });

  // SafeCardRenderer no longer caps #image-occlusion-container with calc(95vh - 40px)
  const html = renderToString(
    React.createElement(SafeCardRenderer, {
      html: '<div id="image-occlusion-container"><canvas id="image-occlusion-canvas"></canvas></div>',
      side: 'front',
      theme: 'dark',
    }),
  );
  assert.ok(!html.includes('95vh'), 'must not constrain image occlusion container height with iframe vh');
  assert.ok(html.includes('computeDisplaySize'), 'frame script includes width-based display sizing');
});
