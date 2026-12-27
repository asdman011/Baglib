import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAddText } from '../../src/shared/add-material';
import { dropHtml, nextItem } from '../../src/shared/save-drop';

test('KEY-843: the box tells a playlist, a video, a link and words apart', () => {
  const list = readAddText('https://www.youtube.com/playlist?list=PLnpYU8_AiEPct7B-VmBrWJWifYEcb2TtC');
  assert.equal(list.kind === 'youtube' && list.address.playlistId, 'PLnpYU8_AiEPct7B-VmBrWJWifYEcb2TtC');
  const video = readAddText('youtu.be/lIHL1w6x1iM');
  assert.equal(video.kind === 'youtube' && video.address.videoId, 'lIHL1w6x1iM');
  assert.equal(readAddText('https://www.youtube.com/@channel').kind, 'link', 'a page of YouTube that is not a video is a page');
  assert.equal(readAddText('https://youtube.com.example.com/watch?v=lIHL1w6x1iM').kind, 'link');
  assert.deepEqual(readAddText(' islamweb.net/ar/fatwa/1 '), { kind: 'link', url: 'https://islamweb.net/ar/fatwa/1' });
  for (const words of ['المستصفى', 'usul al-fiqh', 'kitab.pdf', 'e.g. this', 'http://']) assert.equal(readAddText(words).kind, 'words', words);
  assert.equal(readAddText('   ').kind, 'empty');
});

test('KEY-858: what a page calls itself cannot add anything to the message', () => {
  const html = dropHtml({ kind: 'note', icon: 'circle-check', head: 'Saved', detail: '<img src=x onerror=alert(1)>"', closeLabel: 'Close', progress: 2 / 3, acts: [{ act: 'undo', label: 'Undo' }, { act: 'open', label: 'Open', main: true }] });
  assert.ok(!html.includes('<img')); assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;&quot;'));
  assert.match(html, /aria-valuenow="67"/u); assert.match(html, /role="status"/u);
  assert.ok(!html.includes('data-act="close"'), 'only a problem has to be closed');
  assert.match(dropHtml({ kind: 'note', icon: 'circle-alert', alert: true, head: 'x', detail: 'y', closeLabel: 'Close', acts: [] }), /role="alert".*data-act="close"/su);
  assert.doesNotMatch(dropHtml({ kind: 'note', icon: 'download', head: 'x', detail: 'y', closeLabel: '', progress: -1, acts: [] }), /aria-valuenow/u);
});

test('KEY-858: the arrow keys go round the menu, from the menu itself too', () => {
  assert.deepEqual([nextItem(-1, 2, true), nextItem(0, 2, true), nextItem(1, 2, true)], [0, 1, 0]);
  assert.deepEqual([nextItem(-1, 2, false), nextItem(0, 2, false), nextItem(1, 2, false)], [1, 1, 0]);
});
