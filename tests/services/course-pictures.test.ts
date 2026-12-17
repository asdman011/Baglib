// KEY-724: an optional picture for lecture courses and own pathways on Today.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildTodayCourses } from '../../src/shared/today-courses';
import { coursePictureId, pictureType, readCoursePictures, withCoursePicture } from '../../src/shared/course-pictures';
import { copyCoursePicture } from '../../src/main/services/course-pictures';

const S = '11111111-2222-4333-8444-555555555555';
const P = '66666666-7777-4888-9999-000000000000';
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

test('the setting keeps only row ids with picture paths, and set/remove leave the rest alone', () => {
  const pictures = readCoursePictures({
    [coursePictureId('series', S)]: 'C:\\Users\\me\\AppData\\Roaming\\baglib\\covers\\a.png',
    [coursePictureId('pathway', P)]: '/home/me/.config/baglib/covers/b.JPG',
    'coursera:abc': '/x/c.png', [`series:${S}x`]: '/x/d.png', [`pathway:${P}`.replace('pathway', 'other')]: '/x/e.png',
    [`series:${P}`]: 'https://example.com/a.png?x', [`series:${S.replace('1', '3')}`]: 42,
  });
  assert.deepEqual(Object.keys(pictures).sort(), [`pathway:${P}`, `series:${S}`]);
  assert.deepEqual(readCoursePictures(null), {});
  assert.deepEqual(readCoursePictures(['a']), {});
  const removed = withCoursePicture(pictures, `series:${S}`, null);
  assert.deepEqual(Object.keys(removed), [`pathway:${P}`]);
  assert.equal(withCoursePicture(removed, `series:${S}`, '/c/new.webp')[`series:${S}`], '/c/new.webp');
});

test('a chosen picture shows on its lecture course or pathway row, never on a Coursera course', () => {
  const now = Date.parse('2026-12-17T10:00:00Z');
  const recent = new Date(now - 86_400_000).toISOString();
  const result = buildTodayCourses({
    nowMs: now, today: '2026-12-17',
    lectureSeries: [{ id: S, name: 'سلسلة', autoplayNext: false, createdAt: recent, updatedAt: recent, items: [{ workId: 'w1', title: 'الدرس', completed: false }] }],
    pathways: [{ id: P, name: 'Pathway', description: '', kind: 'curriculum', steps: 1, done: 0, resources: 0, lastActivity: recent, items: [
      { id: 'st', pathwayId: P, section: '', kind: 'step', reference: null, title: 'Step', url: null, pinned: false, sortOrder: 0, createdAt: recent, done: false },
    ] }],
    pictures: { [`series:${S}`]: '/covers/s.png' },
  });
  const byId = new Map(result.active.map(row => [row.id, row]));
  assert.equal(byId.get(`series:${S}`)?.imageUrl, '/covers/s.png');
  assert.equal(byId.get(`pathway:${P}`)?.imageUrl, null, 'no picture chosen: the kind icon shows');
});

test('only real pictures are copied into the profile; the user file is only read', async () => {
  assert.equal(pictureType(PNG), 'image/png');
  assert.equal(pictureType(Buffer.from('ffd8ffe000104a4649460001', 'hex')), 'image/jpeg');
  assert.equal(pictureType(Buffer.from('524946460000000057454250', 'hex')), 'image/webp');
  assert.equal(pictureType(Buffer.from('474946383961000000000000', 'hex')), 'image/gif');
  assert.equal(pictureType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">')), null);
  assert.equal(pictureType(Buffer.from('ab')), null);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-pic-'));
  try {
    const good = path.join(dir, 'cover.jpeg'); fs.writeFileSync(good, PNG);
    const fake = path.join(dir, 'fake.png'); fs.writeFileSync(fake, '<html>not a picture</html>');
    const kept: Array<[number, string]> = [];
    const copy = await copyCoursePicture(good, (bytes, type) => { kept.push([bytes.length, type]); return '/profile/covers/x.png'; });
    assert.equal(copy, '/profile/covers/x.png');
    assert.deepEqual(kept, [[PNG.length, 'image/png']]);
    assert.deepEqual(fs.readFileSync(good), PNG, 'the chosen file is unchanged');
    await assert.rejects(copyCoursePicture(fake, () => '/x.png'), /invalid-picture/);
    await assert.rejects(copyCoursePicture(dir, () => '/x.png'), /invalid-picture/);
    await assert.rejects(copyCoursePicture(good, () => undefined), /invalid-picture/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
