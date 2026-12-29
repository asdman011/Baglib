import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { FIRST_BOOK_CHAPTERS, TOUR_IDS, mergeOnboarding, nextChapter, parseOnboardingPreferences, resolveOnboardingArrowDelta, welcomeDue } from '../../src/shared/onboarding';
import { FIRST_BOOK_IDS, FIRST_BOOK_PAGE, FIRST_BOOK_PAGES, firstBookLang, firstBookPlace } from '../../src/shared/first-book';
import { CHAPTER_DONE_BY, CHAPTER_NAMES, firstStepOf, nextToShow, NOTES_CHANGED, CARD_SAVED, pageOfStep, resumeStep, REVIEWED, TOUR_FOR_VIEW, TOUR_NAMES, TOURS } from '../../src/renderer/components/tours/tour-model';
import { buildAppCommands } from '../../src/renderer/components/layout/command-items';
import { materialKinds } from '../../src/shared/material-kinds';
import { materialCountLabel } from '../../src/renderer/utils/book-count';
import { translations } from '../../src/renderer/translations';

/** All of the app's own code, without the guides themselves, so a mark counts only when a screen has it. */
const source = (() => {
  const read = (folder: string): string[] => fs.readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
    const at = path.join(folder, entry.name);
    if (entry.isDirectory()) return ['.next', 'tours', 'locales', 'node_modules', 'out', 'public'].includes(entry.name) ? [] : read(at);
    return /\.tsx?$/u.test(entry.name) ? [fs.readFileSync(at, 'utf8')] : [];
  });
  return read(path.resolve('src/renderer')).join('\n');
})();
const steps = TOUR_IDS.flatMap(tour => TOURS[tour].map(step => ({ tour, step })));

describe('Guided tours (KEY-794)', () => {
  it('goes on with the next step it can show, in the same part, and never says that something is missing', () => {
    const cards = TOURS.cards, at = (id: string) => cards.findIndex(step => step.id === id);
    assert.equal(cards[nextToShow(cards, at('add'), step => step.id === 'browse' || step.id === 'deck')].id, 'browse');
    assert.equal(nextToShow(cards, at('add'), () => false), -1);
    const book = TOURS.firstBook, recall = book.findIndex(step => step.id === 'recall');
    assert.equal(nextToShow(book, recall, step => step.chapter === 'write'), -1);
    for (const lang of ['en', 'ar'] as const) assert.doesNotMatch(translations[lang].tourLostBody, /isn't|not on|لم يعد|ليس/u);
  });

  it('points only at things the screens really have', () => {
    for (const { tour, step } of steps) {
      const marks = [...step.target.marks ?? [], step.beside, 'mark' in step.end ? step.end.mark : undefined, 'without' in step.end ? step.end.without : undefined, step.fill?.into, step.unless && 'mark' in step.unless ? step.unless.mark : undefined].filter((mark): mark is string => Boolean(mark));
      assert.ok(marks.length || step.target.page, `${tour}.${step.id} points at nothing`);
      for (const mark of marks) for (const [name] of mark.replace(/="[^"]*"/gu, '').matchAll(/data-[a-z-]+/gu)) assert.ok(source.includes(name), `${tour}.${step.id}: no screen has ${name}`);
    }
    for (const name of [NOTES_CHANGED, CARD_SAVED, REVIEWED]) assert.ok(source.includes(`'${name}'`), `nothing says ${name}`);
  });

  it('has every step once, and goes back only to an earlier step of the same part', () => {
    for (const tour of TOUR_IDS) {
      const ids = TOURS[tour].map(step => step.id);
      assert.equal(new Set(ids).size, ids.length, tour);
      TOURS[tour].forEach((step, index) => {
        if (!step.retry) return;
        const back = ids.indexOf(step.retry);
        assert.ok(back >= 0 && back < index, `${tour}.${step.id} goes back to ${step.retry}`);
        assert.equal(TOURS[tour][back].chapter, step.chapter);
      });
    }
  });

  it('keeps the guide of a screen short, and lets the person do things where there is something to do', () => {
    for (const tour of Object.values(TOUR_FOR_VIEW)) assert.ok(TOURS[tour].length <= 8, tour);
    for (const tour of ['sunnah', 'feed', 'planner', 'bayan', 'pathways', 'cards'] as const) {
      const real = TOURS[tour].filter(step => step.end.by !== 'next').length;
      assert.ok(real >= 3 && real >= TOURS[tour].length / 2, `${tour} only talks`);
      assert.equal(TOURS[tour].at(-1)!.end.by, 'next', `${tour} ends before it says so`);
    }
  });

  it('says everything in Arabic and English, briefly', () => {
    const words = translations as unknown as Record<'en' | 'ar', Record<string, string>>;
    const keys = [...steps.flatMap(({ step }) => [step.title, step.body, step.next, step.fill?.label, step.fill?.text, step.waiting]), ...Object.values(TOUR_NAMES), ...Object.values(CHAPTER_NAMES)].filter((key): key is NonNullable<typeof key> => Boolean(key));
    for (const lang of ['en', 'ar'] as const) for (const key of keys) {
      assert.ok(words[lang][key]?.trim(), `${lang}: ${key}`);
      assert.ok(words[lang][key].length <= 170, `${lang}: ${key} is ${words[lang][key].length} characters long`);
    }
    for (const { step } of steps) for (const key of [step.title, step.body].filter(key => key !== 'tourPlannerAddTitle')) assert.match(words.ar[key], /[\u0600-\u06FF]/u, key);
  });

  it('teaches five parts in order, each on its own page, and ticks each by a real action', () => {
    assert.deepEqual([...new Set(TOURS.firstBook.map(step => step.chapter))], [...FIRST_BOOK_CHAPTERS]);
    for (const chapter of FIRST_BOOK_CHAPTERS) assert.equal(pageOfStep(firstStepOf(chapter)), chapter === 'mark' ? 1 : FIRST_BOOK_PAGE[chapter]);
    for (const [id, chapter] of Object.entries(CHAPTER_DONE_BY)) {
      const step = TOURS.firstBook.find(entry => entry.id === id);
      assert.equal(step?.chapter, chapter);
      assert.notEqual(step?.end.by, 'next', `${id} is ticked by reading, not by doing`);
    }
  });

  it('goes on from the start of the part where it was left', () => {
    assert.equal(resumeStep(undefined), 'turn');
    assert.equal(resumeStep('cardSave'), 'card');
    assert.equal(resumeStep('post'), 'write');
    assert.equal(resumeStep('no such step'), 'turn');
  });

  it('knows its book and where the framed line of every page is', () => {
    assert.equal(firstBookLang(FIRST_BOOK_IDS.ar), 'ar');
    assert.equal(firstBookLang(FIRST_BOOK_IDS.en), 'en');
    assert.equal(firstBookLang('another book'), null);
    for (const lang of ['en', 'ar'] as const) for (const page of Object.values(FIRST_BOOK_PAGE)) {
      const place = firstBookPlace(lang, page);
      assert.ok(page <= FIRST_BOOK_PAGES && place && place.x > 0 && place.y > 0 && place.x + place.w < 1 && place.y + place.h < 1, `${lang} ${page}`);
    }
  });

  it('can be started from the command box, every one of them', () => {
    assert.deepEqual(buildAppCommands(true).filter(command => command.id.startsWith('tour:')).map(command => command.id.slice(5)).sort(), [...TOUR_IDS].sort());
  });

  it('lets a new Later pathway add its first step before marking it done (KEY-944)', () => {
    assert.deepEqual(TOURS.pathways.map(step => step.id), ['new', 'name', 'create', 'add', 'write', 'step', 'back', 'courses']);
    const addStep = TOURS.pathways.find(step => step.id === 'add')!;
    const writeStep = TOURS.pathways.find(step => step.id === 'write')!;
    const doneStep = TOURS.pathways.find(step => step.id === 'step')!;
    assert.deepEqual(addStep.target.marks, ['[data-pathway-add-step]']);
    assert.deepEqual(addStep.end, { by: 'shown', mark: '[data-pathway-step-input]' });
    assert.ok(writeStep.target.marks?.includes('[data-pathway-step-input]'));
    assert.equal(writeStep.fill?.into, '[data-pathway-step-input]');
    assert.equal(writeStep.retry, 'add');
    assert.equal(doneStep.retry, 'add');
    assert.equal(translations.en.tourPathNameBody.includes('ready plan'), false);
    assert.equal(translations.ar.tourPathNameBody.includes('خطة جاهزة'), false);
  });
});

describe('What is remembered about the first days', () => {
  it('welcomes only someone who has never answered the welcome', () => {
    for (const value of [undefined, null, {}, 'broken', { seen: false }]) assert.equal(welcomeDue(value), true);
    for (const value of [{ seen: true }, { seen: false, introDone: true }]) assert.equal(welcomeDue(value), false);
  });
  it('adds to what is saved and loses nothing, also of an older version', () => {
    const old = { seen: true, libraryFolder: 'D:/Books', guides: { reader: true } };
    const first = mergeOnboarding(old, { tours: { chapters: { mark: true }, at: 'card' } });
    const second = mergeOnboarding(first, { tours: { chapters: { write: true }, offered: { notes: true } } });
    assert.deepEqual((second as unknown as { guides: unknown }).guides, { reader: true });
    assert.equal(second.libraryFolder, 'D:/Books');
    assert.deepEqual(second.tours, { chapters: { mark: true, write: true }, done: {}, offered: { notes: true }, at: 'card' });
    assert.equal(nextChapter(second.tours), 'remember');
    assert.equal(nextChapter({ chapters: Object.fromEntries(FIRST_BOOK_CHAPTERS.map(chapter => [chapter, true])) }), null);
  });
  it('ignores broken values', () => {
    assert.deepEqual(parseOnboardingPreferences({ seen: 'yes', tours: { chapters: { mark: 1, other: true }, at: 5, firstSteps: 'maybe' } }), { seen: false, tours: { chapters: {}, done: {}, offered: {} } });
  });
  it('turns the arrow keys with the direction of the language', () => {
    assert.equal(resolveOnboardingArrowDelta('ArrowRight', 'ltr'), 1);
    assert.equal(resolveOnboardingArrowDelta('ArrowRight', 'rtl'), -1);
    assert.equal(resolveOnboardingArrowDelta('ArrowLeft', 'rtl'), 1);
    assert.equal(resolveOnboardingArrowDelta('Enter', 'ltr'), 0);
  });
});

describe('What is in the library (KEY-808)', () => {
  it('names books, magazines, articles and lectures even when there are none, and the rest when there are some', () => {
    const items = [{ workTypeId: 'wt-book' }, { workTypeId: 'wt-book' }, {}, { workType: 'lecture' }, { workTypeId: 'wt-thesis' }];
    assert.deepEqual(materialKinds(items), [{ kind: 'book', count: 3 }, { kind: 'periodical', count: 0 }, { kind: 'article', count: 0 }, { kind: 'lecture', count: 1 }, { kind: 'thesis', count: 1 }]);
    assert.equal(materialKinds([]).length, 4);
  });
  it('counts in the words of each language', () => {
    const t = (lang: 'en' | 'ar') => ((key: string, params?: Record<string, string | number>) => (translations as unknown as Record<string, Record<string, string>>)[lang][key].replace('{count}', String(params?.count ?? ''))) as never;
    assert.equal(materialCountLabel(1, 'en', t('en')), '1 item');
    assert.equal(materialCountLabel(108, 'en', t('en')), '108 items');
    assert.equal(materialCountLabel(2, 'ar', t('ar')), 'مادتان');
    assert.equal(materialCountLabel(108, 'ar', t('ar')), '١٠٨ مواد');
  });
});
