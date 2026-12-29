import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NO_NOTE_FOLDERS, addNoteFolder, courseFolder, fileNote, noteFolderOf, noteFolderPath, notesFiling, readNoteFolders, removeNoteFolder, renameNoteFolder, restoreNoteFolder } from '../../src/shared/notes-filing';
import { childFolders, folderCounts, folderLabels, noteFolders, notePosition, notesInFolder } from '../../src/shared/notes-tree';
import { readCertificates } from '../../src/main/services/courses/coursera-notes';
import { PANELS, clampPanelWidth, isFreeEdge, panelEdgeX, readPanelWidths } from '../../src/renderer/components/layout/panel-resize-model';
import type { CourseNoteRecord, CourseNotesState } from '../../src/shared/course-notes';

const record = (courseId: string, itemName: string, start: number) => ({ courseId, itemName, start }) as CourseNoteRecord;
const courses: CourseNotesState = {
  syncedAt: null,
  courses: {
    a: { name: 'Second course', slug: 'second', syncedAt: '', certificate: { id: 'child~X', name: 'Google Data Analytics', position: 1 } },
    b: { name: 'First course', slug: 'first', syncedAt: '', certificate: { id: 'child~X', name: 'Google Data Analytics', position: 0 } },
    c: { name: 'Alone', slug: 'alone', syncedAt: '' },
  },
  notes: { n1: record('a', 'Lesson 10', 5), n2: record('a', 'Lesson 2', 90), n3: record('b', 'Intro', 1), n4: record('c', 'Only', 1) },
};
const notes = [{ id: 'n1', content: '' }, { id: 'n2', content: '' }, { id: 'n3', content: '' }, { id: 'n4', content: '' }, { id: 'n5', content: '[x](https://www.coursera.org/learn/second/lecture/1)' }, { id: 'n6', content: 'plain' }];

test('KEY-511: course notes are under their course, and the courses of a certificate under it, in its order', () => {
  const filing = notesFiling(notes, NO_NOTE_FOLDERS, courses);
  const counts = folderCounts(notes, [], filing);
  assert.equal(counts.get('courses'), 5);
  assert.deepEqual(childFolders(counts, 'courses', filing), ['courses/c', 'courses/certificate-child-X']);
  assert.deepEqual(childFolders(counts, 'courses/certificate-child-X', filing), ['courses/certificate-child-X/b', 'courses/certificate-child-X/a']);
  assert.equal(folderLabels(notes, [], filing).get('courses/certificate-child-X'), 'Google Data Analytics');
  assert.equal(courseFolder(courses, 'a'), 'courses/certificate-child-X/a');
  const place = (id: { id: string; content: string }) => notePosition(id, 'courses/certificate-child-X/a', [], filing);
  assert.deepEqual(notesInFolder(notes, 'courses/certificate-child-X/a', [], filing).sort((x, y) => place(x) - place(y)).map(note => note.id), ['n2', 'n1', 'n5']);
  assert.deepEqual(noteFolders(notes[5], [], filing), ['other']);
});

test('KEY-511: the user makes, nests, names and removes folders; removing one keeps its notes', () => {
  let state = addNoteFolder(NO_NOTE_FOLDERS, 'f1', '  My   folder ', null);
  state = addNoteFolder(state, 'f2', 'Inside', 'f1');
  assert.equal(addNoteFolder(state, 'f3', '   ', null), state);
  assert.equal(noteFolderPath(state, 'f2'), 'my/f1/f2');
  assert.equal(noteFolderOf('my/f1/f2'), 'f2');
  assert.equal(noteFolderOf('courses/a'), null);
  state = fileNote(fileNote(state, 'n6', 'f2', true), 'n1', 'f1', true);
  state = renameNoteFolder(state, 'f1', 'Renamed');
  const filing = notesFiling(notes, state, courses);
  assert.deepEqual(noteFolders(notes[5], [], filing), ['my/f1/f2']);
  assert.deepEqual(noteFolders(notes[0], [], filing).sort(), ['courses/certificate-child-X/a', 'my/f1']);
  assert.equal(filing.labels.get('my/f1'), 'Renamed');
  assert.equal(folderCounts([], [], filing).get('my/f1/f2'), 0, 'an empty folder is known');
  assert.deepEqual(removeNoteFolder(state, 'f1'), { folders: [], notes: {} });
  assert.deepEqual(readNoteFolders({ folders: [{ id: 'x', name: 'X', parent: 'x' }, { id: '../y', name: 'Y', parent: null }], notes: { n: ['x', 'missing'] } }), { folders: [{ id: 'x', name: 'X', parent: null }], notes: { n: ['x'] } });
  assert.deepEqual(readNoteFolders('broken'), { folders: [], notes: {} });
  assert.equal(noteFolderPath({ folders: [{ id: 'p', name: 'P', parent: 'q' }, { id: 'q', name: 'Q', parent: 'p' }], notes: {} }, 'p'), null, 'a circle ends');
});

test('KEY-511: a course goes to the certificate the learner is enrolled in, else the one that holds most of their courses', async () => {
  const catalogue = (enrolled: string[]) => async (url: string) => {
    const body = url.includes('onDemandSpecializationMemberships') ? { elements: enrolled.map(id => ({ id: `u~${id}` })) } : {
      elements: [{ id: 'a', s12nIds: ['big', 'other'] }, { id: 'b', s12nIds: ['big'] }, { id: 'c', s12nIds: ['other', 'third'] }, { id: 'd', s12nIds: ['third'] }, { id: 'e' }],
      linked: { 'onDemandSpecializations.v1': [{ id: 'big', name: 'Big', courseIds: ['b', 'a'] }, { id: 'other', name: 'Other', courseIds: ['a', 'x'] }, { id: 'third', name: 'Third', courseIds: ['d'] }] },
    };
    return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  };
  const free = await readCertificates(catalogue([]), 'https://www.coursera.org', ['a', 'b', 'c', 'd', 'e'], 0);
  assert.deepEqual(free?.get('a'), { id: 'big', name: 'Big', position: 1 });
  assert.equal(free?.get('c'), undefined, 'a guess between two is not made');
  assert.equal(free?.get('d')?.name, 'Third');
  assert.equal(free?.get('e'), undefined);
  assert.equal((await readCertificates(catalogue(['other']), 'https://www.coursera.org', ['a', 'b'], 0))?.get('a')?.name, 'Other');
  assert.equal(await readCertificates(async () => new Response('<html>', { headers: { 'content-type': 'text/html' } }), 'https://www.coursera.org', ['a'], 0), null);
});

test('KEY-511: panels are resized by their free edge, within limits, in both directions', () => {
  const box = { left: 100, right: 300, width: 200 };
  assert.deepEqual(panelEdgeX({ edge: 'end' }, box, false), { x: 300, side: 'right' });
  assert.deepEqual(panelEdgeX({ edge: 'end' }, box, true), { x: 100, side: 'left' });
  assert.deepEqual(panelEdgeX({ edge: 'start' }, box, false), { x: 100, side: 'left' });
  assert.equal(clampPanelWidth({ min: 160, max: 560 }, 20, 1400), 160);
  assert.equal(clampPanelWidth({ min: 160, max: 560 }, 900, 1400), 560);
  assert.equal(clampPanelWidth({ min: 160, max: 1000 }, 900, 1000), 600, 'the rest of the page keeps its room');
  assert.equal(isFreeEdge({ width: 795 }, { width: 800 }, 800), false);
  assert.equal(isFreeEdge({ width: 400 }, { width: 402 }, 1400), false);
  assert.equal(isFreeEdge({ width: 250 }, { width: 1200 }, 1400), true);
  assert.deepEqual(readPanelWidths('{"a":200,"b":"x","c":-1}'), { a: 200 });
  assert.deepEqual(readPanelWidths('broken'), {});
  assert.equal(new Set(PANELS.map(panel => panel.id)).size, PANELS.length);
});

test('NOT-19: a deleted folder comes back with the folders and notes in it, and nothing else is changed', () => {
  let state = addNoteFolder(addNoteFolder(addNoteFolder(NO_NOTE_FOLDERS, 'a', 'Words', null), 'b', 'Inside', 'a'), 'c', 'Other', null);
  state = fileNote(fileNote(fileNote(state, 'n1', 'a', true), 'n2', 'b', true), 'n1', 'c', true);
  const removed = removeNoteFolder(state, 'a');
  assert.deepEqual(removed.folders.map(folder => folder.id), ['c']);
  const later = fileNote(removed, 'n3', 'c', true);
  const back = restoreNoteFolder(later, state, 'a');
  assert.deepEqual(back.folders.map(folder => folder.id).sort(), ['a', 'b', 'c']);
  assert.equal(back.folders.find(folder => folder.id === 'b')?.parent, 'a');
  assert.deepEqual([...back.notes.n1].sort(), ['a', 'c']);
  assert.deepEqual(back.notes.n2, ['b']);
  assert.deepEqual(back.notes.n3, ['c']);
});
