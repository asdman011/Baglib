import { it } from 'node:test';
import assert from 'node:assert/strict';
import { splitLectureDrop } from '../../src/renderer/utils/book-drop';

it('tells recordings, books and sounds that cannot be played apart', () => {
  assert.deepEqual(splitLectureDrop(['D:/درس.mp4', 'D:/talk.WEBM', 'D:\\Books\\كتاب.pdf', 'D:/real.wma', 'D:/folder']), {
    media: ['D:/درس.mp4', 'D:/talk.WEBM'], books: ['D:\\Books\\كتاب.pdf', 'D:/folder'], unsupported: ['D:/real.wma'],
  });
});
