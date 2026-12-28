import { test } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import { NotesOverviewView } from '../../src/renderer/components/notes/NotesOverviewView';
import { NoteEditorPane } from '../../src/renderer/components/notes/NoteEditorPane';
import { changeKnowledgeRows, changeSavedNotes, mergeStudyNotes } from '../../src/renderer/hooks/useStudyNotes';
import type { StudyNote, StudyNoteInput } from '../../src/shared/study-notes';
import type { KnowledgeItemDTO } from '../../src/shared/types/knowledge';

// KEY-913: a note on a book lost its own title and tags when it was opened before the notes were read.

const TEXTS = {
  ar: { title: 'عنواني أنا', content: 'أول كلمات الملاحظة.', tag: 'يبقى', added: 'جديد' },
  en: { title: 'My own title', content: 'First words of the note.', tag: 'keep-me', added: 'new' },
} as const;
const AT = '2026-12-28T10:00:00Z';
type Saved = StudyNoteInput & { id: string; expectedRevision?: number };

const noteOf = (lang: 'ar' | 'en', more: Partial<StudyNote> = {}): StudyNote =>
  ({ id: 'n1', title: TEXTS[lang].title, content: TEXTS[lang].content, aliases: ['alias'], tags: [TEXTS[lang].tag], workId: 'book-1', revision: 1, createdAt: AT, updatedAt: AT, ...more });
const rowOf = (note: StudyNote): KnowledgeItemDTO =>
  ({ id: note.id, knowledgeType: 'study_note', title: note.title, noteContent: note.content, workId: note.workId, location: '1', revision: note.revision, tags: note.tags.map(name => ({ id: name, name })), createdAt: note.createdAt, updatedAt: note.updatedAt }) as KnowledgeItemDTO;

function props(el: Element | null): Record<string, (event?: unknown) => void> {
  assert.ok(el, 'the element is there');
  const key = Object.keys(el).find(name => name.startsWith('__reactProps$'))!;
  return (el as unknown as Record<string, Record<string, (event?: unknown) => void>>)[key];
}

/** A store that refuses an older revision, as the real one does, and lets the test say when a reading ends. */
function setup(start: StudyNote[]) {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  class MockCustomEvent extends window.Event {
    detail?: unknown;
    constructor(type: string, options?: { detail?: unknown }) { super(type); this.detail = options?.detail; }
  }
  for (const [key, value] of Object.entries({
    window, document: window.document, React, IS_REACT_ACT_ENVIRONMENT: true, HTMLElement: window.HTMLElement, HTMLInputElement: window.HTMLInputElement,
    HTMLTextAreaElement: window.HTMLTextAreaElement, HTMLSelectElement: window.HTMLSelectElement, CustomEvent: MockCustomEvent,
  })) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  const store = new Map(start.map(note => [note.id, note]));
  const saves: Saved[] = [], settings = new Map<string, unknown>();
  let open = false;
  const waiting: (() => void)[] = [];
  /** What the store held when it was asked, given only when the test lets it. */
  const read = <T,>(value: T): Promise<T> => open ? Promise.resolve(value) : new Promise(resolve => waiting.push(() => resolve(value)));
  Object.defineProperty(window, 'electronAPI', { configurable: true, value: {
    lectures: { series: { list: async () => [] } },
    getAllBooks: async () => [], getCategoryTree: async () => [],
    getAllNotes: async () => [...store.values()].filter(note => note.workId).map(note => ({ id: note.id, bookId: note.workId, pageNumber: 1, content: note.content, createdAt: note.createdAt })),
    settings: { get: async (key: string) => settings.get(key), set: async (key: string, value: unknown) => { settings.set(key, value); }, delete: async (key: string) => { settings.delete(key); } },
    studyNotes: {
      list: () => read([...store.values()]),
      save: async (input: Saved) => {
        const now = store.get(input.id);
        saves.push(input);
        if (input.expectedRevision !== undefined && input.expectedRevision !== (now?.revision ?? 0)) throw new Error('history-conflict');
        const note = { ...input, revision: (now?.revision ?? 0) + 1, createdAt: now?.createdAt ?? AT, updatedAt: '2026-12-28T11:00:00Z' } as StudyNote;
        store.set(note.id, note);
        return note;
      },
      onChanged: () => () => {},
    },
    knowledge: { getAll: () => read([...store.values()].map(rowOf)) },
    knowledgeCards: { list: async () => [], listPreserved: async () => [], reviewQueue: async () => ({ cards: [], due: 0, reviewedToday: 0, nextDue: null }) },
    boards: { list: async () => [], onChanged: () => () => {} },
    knowledgeHistory: { comments: async () => [], commentCounts: async () => ({}) },
  } });
  const page = window.document;
  const settle = (ms = 20) => act(async () => new Promise(resolve => setTimeout(resolve, ms)));
  return {
    store, saves, settings, settle, $: (selector: string) => page.querySelector(selector),
    root: createRoot(page.getElementById('root')!),
    letRead: async () => { open = true; for (const give of waiting.splice(0)) give(); await settle(); },
    title: () => (page.querySelector('[data-note-editor-title]') as HTMLInputElement | null)?.value ?? (page.querySelector('[data-note-editor-title]')?.getAttribute('value')),
    tags: () => [...page.querySelectorAll('[data-note-tags] bdi')].map(tag => tag.textContent),
    leaveWindow: async () => { await act(async () => { window.dispatchEvent(new window.Event('blur')); }); await settle(); },
    addTag: async (name: string) => {
      await act(async () => props(page.querySelector('[data-note-tag-add]')).onClick());
      await act(async () => props(page.querySelector('[data-note-tags] input')).onChange({ target: { value: name } }));
      await act(async () => props(page.querySelector('[data-note-tags] input')).onKeyDown({ key: 'Enter', preventDefault() {} }));
    },
  };
}
const holder = {} as { value: ReturnType<typeof useWorkspace> };
const Screen = ({ children }: { children: React.ReactNode }) => {
  const value = useWorkspace();
  React.useEffect(() => { Object.assign(holder, { value }); });
  return children;
};
async function show(app: ReturnType<typeof setup>, lang: 'ar' | 'en', view: React.ReactNode) {
  await act(async () => { app.root.render(createElement(WorkspaceProvider, null, createElement(Screen, null, view))); });
  await app.settle();
  if (holder.value.lang !== lang) { await act(async () => holder.value.toggleLanguage()); await app.settle(); }
}

for (const lang of ['ar', 'en'] as const) {
  const words = TEXTS[lang];

  test(`a note on a book is opened only when it was read, and keeps its title and tags (${lang})`, async () => {
    const app = setup([noteOf(lang)]);
    try {
      await show(app, lang, createElement(NotesOverviewView));
      assert.equal(app.$('[data-note-editor-pane]'), null, 'nothing to write in before the notes are read');
      assert.ok(app.$('[data-note-waiting]'), 'the place of the note waits');
      assert.equal(app.$('[data-study-note]'), null, 'no guessed title in the list');
      await app.letRead();
      assert.equal(app.title(), words.title);
      assert.deepEqual(app.tags(), [`#${words.tag}`]);
      await app.addTag(words.added);
      await app.leaveWindow();
      assert.equal(app.saves.length, 1);
      assert.equal(app.saves[0].expectedRevision, 1, 'saved on the revision that was opened');
      const kept = app.store.get('n1')!;
      assert.deepEqual([kept.title, kept.tags, kept.content, kept.aliases, kept.workId, kept.revision], [words.title, [words.tag, words.added], words.content, ['alias'], 'book-1', 2]);
    } finally { await act(async () => app.root.unmount()); }
  });

  test(`a new note that is written while the notes are read stays, open and in the list (${lang})`, async () => {
    const app = setup([noteOf(lang)]);
    try {
      await show(app, lang, createElement(NotesOverviewView));
      const start = [...document.querySelectorAll('button')].find(button => button.textContent?.includes(holder.value.t('studyNewNote')) || button.getAttribute('aria-label') === holder.value.t('studyNewNote'));
      await act(async () => props(start!).onClick());
      await act(async () => props(app.$('[data-note-editor-title]')).onChange({ target: { value: words.added } }));
      await app.leaveWindow();
      const written = app.saves[0].id;
      await app.letRead();
      assert.ok(app.$(`[data-study-note="${written}"]`), 'the older reading does not take it out of the list');
      assert.ok(app.$('[data-study-note="n1"]'), 'and brings the others');
      assert.equal(app.title(), words.added, 'it is still the open note');
      assert.equal(app.store.get('n1')!.title, words.title);
    } finally { await act(async () => app.root.unmount()); }
  });

  // The second guard: whoever opens a note that was not read whole, nothing is lost.
  const standIn = noteOf(lang, { title: words.content, tags: [], aliases: [], revision: undefined });
  const pane = (note: StudyNote) => createElement(NoteEditorPane, { note, notes: [] });

  test(`a stand-in that is replaced by the real note shows and keeps the real title and tags (${lang})`, async () => {
    const app = setup([noteOf(lang)]);
    try {
      await show(app, lang, pane(standIn));
      assert.deepEqual([app.title(), app.tags()], ['', []], 'its title is only its first words');
      await show(app, lang, pane(noteOf(lang)));
      assert.deepEqual([app.title(), app.tags()], [words.title, [`#${words.tag}`]]);
      assert.equal(app.saves.length, 0, 'looking writes nothing');
      await app.addTag(words.added);
      await app.leaveWindow();
      const kept = app.store.get('n1')!;
      assert.deepEqual([kept.title, kept.tags, kept.revision], [words.title, [words.tag, words.added], 2]);
    } finally { await act(async () => app.root.unmount()); }
  });

  test(`what was written in a stand-in is joined with the real note (${lang})`, async () => {
    const app = setup([noteOf(lang)]);
    try {
      await show(app, lang, pane(standIn));
      await app.addTag(words.added);
      await app.leaveWindow();
      assert.equal(app.store.get('n1')!.revision, 1, 'the store refuses a note that was not read');
      await show(app, lang, pane(noteOf(lang)));
      assert.deepEqual([app.title(), app.tags()], [words.title, [`#${words.tag}`, `#${words.added}`]]);
      assert.equal(app.$('[data-note-conflict]'), null, 'nothing to ask: only a tag was added');
      await app.leaveWindow();
      const kept = app.store.get('n1')!;
      assert.deepEqual([kept.title, kept.tags, kept.content, kept.aliases, kept.revision], [words.title, [words.tag, words.added], words.content, ['alias'], 2]);
    } finally { await act(async () => app.root.unmount()); }
  });
}

test('two different texts are never written over each other: the reader is asked', async () => {
  const app = setup([noteOf('en', { content: 'Another text, written elsewhere.' })]);
  const standIn = noteOf('en', { title: '', tags: [], revision: undefined, content: '' });
  try {
    await show(app, 'en', createElement(NoteEditorPane, { note: standIn, notes: [] }));
    // Without an editor in this test, words come as the assistant puts them in.
    const { insertIntoActiveNote } = await import('../../src/renderer/utils/active-note-insert');
    await act(async () => { await insertIntoActiveNote('My words'); });
    await app.settle();
    await show(app, 'en', createElement(NoteEditorPane, { note: noteOf('en', { content: 'Another text, written elsewhere.' }), notes: [] }));
    await app.leaveWindow();
    assert.ok(app.$('[data-note-conflict]'), 'the reader chooses');
    assert.equal(app.store.get('n1')!.content, 'Another text, written elsewhere.');
    const draft = app.settings.get('note.draft.v1:n1') as { content: string; title: string; tags: string[] };
    assert.match(draft.content, /My words/u, 'and what was written is kept');
    assert.deepEqual([draft.title, draft.tags], [TEXTS.en.title, [TEXTS.en.tag]]);
  } finally { await act(async () => app.root.unmount()); }
});

test('the words, the tags and the revision of a note come from the same reading', () => {
  const old = noteOf('en'), next = noteOf('en', { title: 'Later title', content: 'Later text', tags: ['later'], revision: 2 });
  const facts = (note: StudyNote) => [note.title, note.content, note.tags, note.revision];
  assert.deepEqual(facts(mergeStudyNotes([next], [rowOf(old)])[0]), facts(next));
  assert.deepEqual(facts(mergeStudyNotes([old], [rowOf(next)])[0]), facts(next));
  assert.deepEqual(facts(mergeStudyNotes([old], [rowOf(old)])[0]), facts(old));
  assert.deepEqual(mergeStudyNotes([old], [rowOf(old)])[0].aliases, ['alias']);
  assert.equal(mergeStudyNotes([], [rowOf(old)])[0].revision, 1, 'a note only the knowledge has is there with its revision');
});

test('a change that came while the notes were read is kept, unless the reading is newer', () => {
  const old = noteOf('en'), next = noteOf('en', { title: 'Later title', revision: 2 });
  assert.equal(changeSavedNotes([old], { action: 'save', note: next })[0].title, 'Later title');
  assert.equal(changeSavedNotes([next], { action: 'save', note: old })[0].title, 'Later title');
  assert.equal(changeKnowledgeRows([rowOf(old)], { action: 'save', note: next })[0].revision, 2);
  assert.equal(changeKnowledgeRows([rowOf(next)], { action: 'save', note: old })[0].revision, 2);
  assert.deepEqual(changeSavedNotes([old], { action: 'remove', id: 'n1' }), []);
  assert.deepEqual(changeKnowledgeRows([rowOf(old)], { action: 'remove', id: 'n1' }), []);
});
