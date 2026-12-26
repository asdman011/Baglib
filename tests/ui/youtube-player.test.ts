import { test } from 'node:test';
import assert from 'node:assert/strict';
import { YouTubePlayer } from '../../src/renderer/libs/youtube-player';

const ORIGIN = 'https://www.youtube-nocookie.com';
/** YouTube's page as far as the player speaks with it: what it was told, and what it says. */
function stage(player: YouTubePlayer) {
  const page = new EventTarget(), told: { event: string; func?: string; args?: unknown[] }[] = [];
  Object.assign(globalThis, { window: page });
  const contentWindow = { postMessage: (text: string, to: string) => { assert.equal(to, ORIGIN); told.push(JSON.parse(text)); } };
  const frame = Object.assign(new EventTarget(), { contentWindow });
  const events: string[] = [];
  for (const name of ['play', 'pause', 'ended', 'seeked', 'timeupdate', 'ratechange', 'loadedmetadata', 'durationchange', 'playlist', 'error']) player.addEventListener(name, () => events.push(name));
  const detach = player.attach(frame as unknown as HTMLIFrameElement);
  const say = (event: string, info?: unknown, origin = ORIGIN) => page.dispatchEvent(Object.assign(new Event('message'), { data: JSON.stringify({ event, info }), origin, source: contentWindow }));
  const commands = () => told.filter(item => item.event === 'command' && item.func !== 'addEventListener').map(item => [item.func, ...item.args!]);
  return { say, commands, events, told, detach, load: () => frame.dispatchEvent(new Event('load')) };
}

test('it begins at the place and the speed that were kept, without playing by itself', () => {
  const player = new YouTubePlayer('lIHL1w6x1iM'), { say, commands, load, told, detach } = stage(player);
  player.currentTime = 500; player.playbackRate = 1.5;
  load();
  assert.equal(told[0].event, 'listening');
  say('initialDelivery', { playerState: 5, currentTime: 0, duration: 2390, playbackRate: 1 });
  assert.deepEqual([player.currentTime, player.playbackRate, player.duration], [500, 1.5, 2390], 'its first words do not move the place');
  say('onReady');
  assert.deepEqual(commands(), [['cueVideoById', { videoId: 'lIHL1w6x1iM', startSeconds: 500 }], ['setPlaybackRate', 1.5]]);
  assert.equal(player.paused, true);
  detach();
});

test('it says what a media element says, and an advertisement does not move the place', () => {
  const player = new YouTubePlayer('lIHL1w6x1iM'), { say, commands, events, detach } = stage(player);
  player.currentTime = 500; void player.play();
  say('initialDelivery', { playerState: -1, currentTime: 0, duration: 2390, playbackRate: 1 }); say('onReady');
  assert.deepEqual(commands(), [['loadVideoById', { videoId: 'lIHL1w6x1iM', startSeconds: 500 }]]);
  say('infoDelivery', { playerState: -1, currentTime: 3 });
  assert.equal(player.currentTime, 500);
  say('infoDelivery', { playerState: 1, currentTime: 500.2 });
  say('onStateChange', 1);
  assert.equal(player.paused, false);
  say('onStateChange', 3); assert.equal(player.paused, false, 'while it waits for the picture it is still playing');
  say('onStateChange', 1); say('infoDelivery', { currentTime: 501 });
  say('onStateChange', 2); say('onStateChange', 0);
  assert.deepEqual(events, ['durationchange', 'loadedmetadata', 'seeked', 'play', 'timeupdate', 'pause', 'ended']);
  assert.ok(player.ended && player.paused);
  player.currentTime = 40;
  assert.deepEqual(commands().at(-1), ['seekTo', 40, true]);
  say('infoDelivery', { currentTime: 0 }); assert.equal(player.currentTime, 40);
  say('infoDelivery', { currentTime: 40.4 }); assert.equal(player.currentTime, 40.4);
  detach();
});

test('it hears only its own frame, says which videos a playlist has, and what went wrong', () => {
  const player = new YouTubePlayer(null), { say, events, detach } = stage(player);
  say('initialDelivery', { playlist: ['x'] }, 'https://example.com');
  assert.deepEqual(player.playlist, []);
  say('initialDelivery', { playlist: ['aaaaaaaaaaa', 'bbbbbbbbbbb'] });
  assert.deepEqual(player.playlist, ['aaaaaaaaaaa', 'bbbbbbbbbbb']);
  for (const [code, fault] of [[100, 'gone'], [150, 'blocked'], [101, 'blocked'], [153, 'failed']] as const) { say('onError', code); assert.equal(player.fault, fault); }
  assert.equal(events.filter(name => name === 'error').length, 4);
  detach();
});

test('when YouTube says nothing at all, that is a fault too', async () => {
  const player = new YouTubePlayer('lIHL1w6x1iM', 20), { detach } = stage(player);
  await new Promise(resolve => player.addEventListener('error', resolve, { once: true }));
  assert.equal(player.fault, 'silent');
  detach();
});
