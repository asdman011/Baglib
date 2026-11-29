import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rescheduleSounds } from '../../src/shared/audio-schedule';

test('KEY-501: a new speed goes on from the place heard, without a gap, an overlap or a repeat', () => {
  const sounds = [{ startAt: 10, offset: 0, duration: 4, rate: 1 }, { startAt: 14, offset: 0, duration: 2, rate: 1 }];
  const faster = rescheduleSounds(sounds, 11, 2);
  assert.deepEqual(faster.sounds, [{ startAt: 11, offset: 1, duration: 4, rate: 2 }, { startAt: 12.5, offset: 0, duration: 2, rate: 2 }]);
  assert.equal(faster.end, 13.5);
  // Changed again while the first still plays: 0.5 s at 2x is one second of sound.
  const slower = rescheduleSounds(faster.sounds, 11.5, 0.5);
  assert.deepEqual(slower.sounds[0], { startAt: 11.5, offset: 2, duration: 4, rate: 0.5 });
  assert.equal(slower.sounds[1].startAt, 15.5);
  // What has been heard is not played again; what has not begun keeps its moment.
  assert.deepEqual(rescheduleSounds(sounds, 14, 2).sounds.map(sound => sound.offset), [0]);
  assert.equal(rescheduleSounds(sounds, 9, 2).sounds[0].startAt, 10);
  assert.deepEqual(rescheduleSounds([], 5, 2), { sounds: [], end: 5 });
});
