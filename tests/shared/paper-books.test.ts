import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ScanItem, ScanSession } from '../../src/shared/book-scanner';
import { alreadyOwned, canAdd, changeBook, changeRow, freeCopy, joinChanges, listFrom, peopleText, readPeople, readYear, rowPlaces, unnamed } from '../../src/shared/paper-books';
import { picturesLike } from '../../src/main/services/book-scanner/photo-search';

const book = (id: string, more: Partial<ScanItem> = {}): ScanItem => ({ id, name: id, addedAt: '', status: 'ready', reasons: [], fields: { title: id }, confidence: 1, photo: { path: id }, ...more });
const list = (items: ScanItem[], more: Partial<ScanSession> = {}): ScanSession => ({ id: 'list', name: '', createdAt: '', stamp: { shelf: 'Shelf 2' }, first: 12, row: 0, defaultCover: 'online', items, ...more });
const numbers = (session: ScanSession) => [...rowPlaces(session).values()].map(place => place.shelfNumber);

test('KEY-854: numbers go up in the order of the photos, and a book without a name keeps its place', () => {
  const session = list([book('a'), book('b', { status: 'review', fields: {} }), book('c'), book('gone', { status: 'skipped' }), book('d')]);
  assert.deepEqual(numbers(session), [12, 13, 14, 15]);
  assert.deepEqual(numbers(list([book('a'), book('b', { place: { shelfNumber: 40 } }), book('c', { place: { shelfNumber: null } }), book('d')])), [12, 40, undefined, 15], 'a number set by hand changes one book');
  const moved = list([book('a'), book('b', { place: { shelf: 'Desk' } }), book('c')]);
  assert.deepEqual([...rowPlaces(moved).values()], [{ shelf: 'Shelf 2', shelfNumber: 12 }, { shelf: 'Desk' }, { shelf: 'Shelf 2', shelfNumber: 13 }]);
  assert.deepEqual(numbers(list([book('a')], { stamp: {} })), [undefined], 'no shelf, no number');
});

test('KEY-854: books added from the list keep their numbers; the next shelf begins anew and what waits stays where it was', () => {
  const session = list([book('a', { status: 'filed', filedIn: 0 }), book('b', { status: 'review', fields: {} }), book('c', { status: 'filed', filedIn: 0 }), book('d')]);
  assert.deepEqual(numbers(session), [13, 15]);
  const next = changeRow(session, { shelf: 'Shelf 3', first: 1 });
  assert.equal(next.row, 1);
  next.items.push(book('e'), book('f'));
  assert.deepEqual([...rowPlaces(next).entries()], [['b', { shelf: 'Shelf 2', shelfNumber: 13 }], ['d', { shelf: 'Shelf 2', shelfNumber: 15 }], ['e', { shelf: 'Shelf 3', shelfNumber: 1 }], ['f', { shelf: 'Shelf 3', shelfNumber: 2 }]]);
  assert.equal(changeRow(next, { shelf: 'Shelf 3 ', first: 1 }), next, 'nothing changed');
  assert.equal(changeRow(list([book('a')]), { shelf: 'X', first: 1 }).row, 0, 'nothing was added yet: the row only moves');
});

test('KEY-854: what may be added, and what the free copy goes with', () => {
  assert.ok(canAdd(book('a')));
  assert.ok(!canAdd(book('a', { fresh: true })) && !canAdd(book('a', { status: 'reading' })) && !canAdd(book('a', { status: 'review', fields: {} })));
  assert.ok(unnamed(book('a', { status: 'failed', fields: {} })));
  const misread = book('a', { status: 'review', reasons: ['no-match'] });
  assert.ok(unnamed(misread) && !canAdd(misread), 'a title no catalogue knows is asked about');
  assert.ok(canAdd(changeBook(misread, { fields: { title: 'a' } })) && canAdd({ ...misread, readBy: 'gemini' }));
  const author = { ...misread, fields: { title: 'rtiE', authors: ['VSx'] } };
  assert.deepEqual(changeBook(author, { fields: { title: 'Sonnets' } }).fields, { title: 'Sonnets' }, 'its author was misread too');
  assert.deepEqual(changeBook(author, { fields: { title: 'rtiE' } }).fields.authors, ['VSx']);
  const digital = { candidates: [{ id: 'x', provider: 'gutenberg' as const, providerName: '', title: 'a', score: 1 }], searchedAt: '' };
  const paper = book('a', { digital, duplicate: { workId: 'w', title: 'a', physical: true, how: 'title' } });
  assert.ok(alreadyOwned(paper) && !canAdd(paper));
  assert.ok(canAdd(changeBook(paper, { keepDuplicate: true })));
  assert.ok(freeCopy(paper));
  assert.equal(freeCopy(book('a', { digital, duplicate: { workId: 'w', title: 'a', physical: false, how: 'title' } })), undefined, 'the book it joins has its text');
});

test('KEY-854: changes are kept apart, joined and may empty a field', () => {
  const joined = joinChanges(joinChanges(undefined, { fields: { title: 'x' }, place: { shelf: 'A' } }), { fields: { publisher: undefined }, place: { shelfNumber: null } });
  const changed = changeBook(book('a', { fields: { title: 'a', publisher: 'p' } }), joined);
  assert.deepEqual(changed.fields, { title: 'x' });
  assert.deepEqual(changed.edited, ['title', 'publisher']);
  assert.deepEqual(changed.place, { shelf: 'A', shelfNumber: null });
});

test('KEY-854: years of both calendars, people with their part, and lists', () => {
  assert.deepEqual(readYear('٢٠٠٤'), { publicationYear: 2004, yearLabel: undefined });
  assert.deepEqual(readYear('1425'), { publicationYear: undefined, yearLabel: '1425هـ' });
  assert.deepEqual(readYear('١٤٢٥هـ'), { publicationYear: undefined, yearLabel: '١٤٢٥هـ' });
  assert.deepEqual(readYear(' '), { publicationYear: undefined, yearLabel: undefined });
  const people = readPeople('شعيب الأرنؤوط (محقق)، عادل زعيتر (ترجمة)، فلان (شارح)، John Smith');
  assert.deepEqual(people, { muhaqqiq: 'شعيب الأرنؤوط', translators: ['عادل زعيتر'], others: [{ name: 'فلان', role: 'commentator' }, { name: 'John Smith', role: 'editor' }] });
  assert.deepEqual(readPeople(peopleText(people, role => role === 'co_author' ? 'co-author' : role, ',')), people, 'read back as written');
  assert.deepEqual(readPeople('Robin Waterfield (tr'), { muhaqqiq: undefined, translators: ['Robin Waterfield'], others: undefined }, 'while it is being typed');
  assert.deepEqual(listFrom('حديث، فقه, حديث ,'), ['حديث', 'فقه']);
});

test('KEY-854: a search by the photo sends the key apart from the address and takes only safe links', async () => {
  let asked: { url: string; init?: RequestInit } | null = null;
  const answer = { responses: [{ webDetection: { fullMatchingImages: [{ url: 'http://plain.example/a.jpg' }, { url: 'https://one.example/a.jpg' }], pagesWithMatchingImages: [{ fullMatchingImages: [{ url: 'https://two.example/b.jpg' }] }], visuallySimilarImages: [{ url: 'https://one.example/a.jpg' }] } }] };
  const found = await picturesLike('abc', 'secret-key', (async (url: string, init?: RequestInit) => { asked = { url, init }; return new Response(JSON.stringify(answer)); }) as typeof fetch);
  assert.deepEqual(found, ['https://one.example/a.jpg', 'https://two.example/b.jpg']);
  assert.ok(!asked!.url.includes('secret-key'));
  assert.equal((asked!.init!.headers as Record<string, string>)['X-Goog-Api-Key'], 'secret-key');
  await assert.rejects(picturesLike('abc', 'k', (async () => new Response('', { status: 403 })) as typeof fetch), /photo-search-403/u);
});
