import { FIRST_BOOK_CHAPTERS, type FirstBookChapter, type TourId } from '../../../shared/onboarding';
import { FIRST_BOOK_IDS, FIRST_BOOK_PAGE } from '../../../shared/first-book';
import type { WorkspaceViewMode } from '../context/WorkspaceContext';
import type { TranslationKey } from '../../translations';
import { EXAMPLE_DECK_ID } from './example-deck';

/**
 * The guided tours (KEY-794). A tour follows what the person really does: most steps end when the line is marked, the
 * card is saved or the window is open, not when "Next" is pressed. Each step points at a real button or at the framed
 * line of a page of "Your first book". `tests/ui/tours.test.ts` checks that every mark named here still exists.
 */
export interface TourTarget {
  /** The first of these that can be seen. With `all`, a frame around all of them. */
  marks?: readonly string[];
  all?: true;
  /** The framed line of this page of the first book, when none of the marks can be seen. */
  page?: number;
}
export type TourEnd =
  /** Read, then press Next. */
  | { by: 'next' }
  /** The reader is on this page or further. */
  | { by: 'page'; page: number }
  | { by: 'shown'; mark: string; without?: string }
  | { by: 'gone'; mark: string }
  /** This was pressed, or the thing the step points at. */
  | { by: 'pressed'; mark?: string }
  /** Something else was chosen in this list. */
  | { by: 'changed'; mark: string }
  /** There is one more of these than when the step began. */
  | { by: 'more'; mark: string }
  /** Something is written here, and the person has stopped typing. */
  | { by: 'written'; mark: string }
  /** The app says that it happened. */
  | { by: 'event'; name: string }
  | { by: 'view'; view: WorkspaceViewMode };
/** What the app does for the person when the step ends. */
export type TourMove = { open: 'review' } | { open: 'book'; page: number } | { open: 'view'; view: WorkspaceViewMode };

export interface TourStep {
  id: string;
  chapter?: FirstBookChapter;
  title: TranslationKey;
  body: TranslationKey;
  target: TourTarget;
  end: TourEnd;
  /** Where the card stands, when there is room. `side` is beside the page, so the text stays free. */
  at?: 'side' | 'below' | 'above';
  /** The small window the button is in: the card stands beside it, not over it. */
  beside?: string;
  /** The rest of the window is a little darker, so the eye goes to the button. */
  focus?: true;
  /** The step to go back to when what this step needs has closed (for example, the selection was lost). */
  retry?: string;
  /** Left out when this is already so. */
  unless?: { mark: string } | { view: WorkspaceViewMode };
  next?: TranslationKey;
  move?: TourMove;
  /** What comes next can take a while (articles from the internet, a pack that is unpacked). The card waits and says so. */
  waiting?: TranslationKey;
  /** A button that writes an example for the person. */
  fill?: { label: TranslationKey; text: TranslationKey; into: string };
  /** The last step offers to add the person's own books. */
  addBooks?: true;
  /** The last step offers to delete the example deck. */
  tidy?: true;
}

const MENU = '[data-selection-menu-anchored]', CARD = '[data-highlight-to-card-popover]', COMMENT = '[data-comment-window]', PALETTE = '[data-global-search-modal]';
export const NOTES_CHANGED = 'baglib:notes-changed', CARD_SAVED = 'baglib:knowledge-card-saved', REVIEWED = 'baglib:srs-reviewed';
const page = FIRST_BOOK_PAGE;
/** The result that leads to the line the person marked, rather than to the page they are on. */
const FOUND_LINE = Object.values(FIRST_BOOK_IDS).map(id => `[data-global-search-modal] [data-global-search-result^="insideBooks:${id}:${page.mark}:"]`).join(', ');

export const TOURS: Readonly<Record<TourId, readonly TourStep[]>> = {
  firstBook: [
    { id: 'turn', chapter: 'mark', title: 'tourTurnTitle', body: 'tourTurnBody', target: { marks: ['[data-reader-next-page]', '[data-reader-go-to]'] }, end: { by: 'page', page: page.mark }, at: 'below', focus: true },
    { id: 'mark', chapter: 'mark', title: 'tourMarkTitle', body: 'tourMarkBody', target: { page: page.mark }, end: { by: 'shown', mark: MENU }, at: 'side' },
    { id: 'colour', chapter: 'mark', title: 'tourColourTitle', body: 'tourColourBody', target: { marks: ['[data-selection-colours]'] }, end: { by: 'event', name: NOTES_CHANGED }, at: 'below', retry: 'mark' },
    { id: 'marked', chapter: 'mark', title: 'tourMarkedTitle', body: 'tourMarkedBody', target: { marks: ['[data-pdf-mark-popover]'], page: page.mark }, end: { by: 'next' }, at: 'below', next: 'tourNextPage', move: { open: 'book', page: page.remember } },

    { id: 'card', chapter: 'remember', title: 'tourMarkTitle', body: 'tourCardLineBody', target: { page: page.remember }, end: { by: 'shown', mark: MENU }, at: 'side' },
    { id: 'cardButton', chapter: 'remember', title: 'tourCardTitle', body: 'tourCardBody', target: { marks: ['[data-selection-make-card]'] }, end: { by: 'shown', mark: CARD }, at: 'below', retry: 'card' },
    { id: 'question', chapter: 'remember', title: 'tourQuestionTitle', body: 'tourQuestionBody', target: { marks: ['[data-htc-front]'] }, end: { by: 'written', mark: '[data-htc-front]' }, at: 'side', beside: CARD, retry: 'card', fill: { label: 'tourWriteForMe', text: 'tourQuestionExample', into: '[data-htc-front]' } },
    { id: 'cardSave', chapter: 'remember', title: 'tourCardSaveTitle', body: 'tourCardSaveBody', target: { marks: ['[data-htc-save]'] }, end: { by: 'event', name: CARD_SAVED }, at: 'side', beside: CARD, retry: 'card' },
    { id: 'places', chapter: 'remember', title: 'tourPlacesTitle', body: 'tourPlacesBody', target: { marks: ['[data-app-launcher]'] }, end: { by: 'shown', mark: '[data-app-launcher-panel="open"]' }, at: 'below', focus: true, unless: { view: 'cards' } },
    { id: 'review', chapter: 'remember', title: 'tourReviewTitle', body: 'tourReviewBody', target: { marks: ['[data-app-launcher-panel="open"] [data-nav-item="notes-cards"]'] }, end: { by: 'view', view: 'cards' }, at: 'side', beside: '[data-app-launcher-panel="open"]', retry: 'places', unless: { view: 'cards' } },
    { id: 'decks', chapter: 'remember', title: 'tourDecksTitle', body: 'tourDecksBody', target: { marks: ['[data-deck-manager]', '[data-knowledge-cards-view]'] }, end: { by: 'next' }, at: 'below', next: 'tourStartReview', move: { open: 'review' } },
    { id: 'recall', chapter: 'remember', title: 'tourRecallTitle', body: 'tourRecallBody', target: { marks: ['[data-srs-reveal]'] }, end: { by: 'shown', mark: '[data-srs-rating]' }, at: 'above' },
    { id: 'rate', chapter: 'remember', title: 'tourRateTitle', body: 'tourRateBody', target: { marks: ['[data-srs-rating]'], all: true }, end: { by: 'event', name: REVIEWED }, at: 'above' },
    { id: 'reviewed', chapter: 'remember', title: 'tourReviewedTitle', body: 'tourReviewedBody', target: { marks: ['[data-app-launcher]'] }, end: { by: 'next' }, at: 'below', next: 'tourBackToBook', move: { open: 'book', page: page.write } },

    { id: 'write', chapter: 'write', title: 'tourWriteTitle', body: 'tourWriteBody', target: { page: page.write }, end: { by: 'shown', mark: MENU }, at: 'side' },
    { id: 'comment', chapter: 'write', title: 'tourCommentTitle', body: 'tourCommentBody', target: { marks: ['[data-selection-comment]'] }, end: { by: 'shown', mark: COMMENT }, at: 'below', retry: 'write' },
    { id: 'answer', chapter: 'write', title: 'tourAnswerTitle', body: 'tourAnswerBody', target: { marks: ['[data-comment-window] [data-note-words]'] }, end: { by: 'written', mark: '[data-comment-window] [data-note-words]' }, at: 'below', beside: COMMENT, retry: 'write', fill: { label: 'tourWriteForMe', text: 'tourAnswerExample', into: '[data-comment-window] [data-note-words]' } },
    { id: 'post', chapter: 'write', title: 'tourPostTitle', body: 'tourPostBody', target: { marks: ['[data-comment-window] [data-note-close]'] }, end: { by: 'gone', mark: COMMENT }, at: 'below', beside: COMMENT },
    { id: 'tools', chapter: 'write', title: 'tourToolsTitle', body: 'tourToolsBody', target: { marks: ['[data-reader-panel-toggle]', '[data-reader-search]', '[data-reader-tools]'], all: true }, end: { by: 'next' }, at: 'below', focus: true, next: 'tourNextPage', move: { open: 'book', page: page.find } },

    { id: 'find', chapter: 'find', title: 'tourFindTitle', body: 'tourFindBody', target: { marks: ['[data-titlebar-search]'] }, end: { by: 'shown', mark: PALETTE }, at: 'side', focus: true },
    { id: 'type', chapter: 'find', title: 'tourTypeTitle', body: 'tourTypeBody', target: { marks: ['[data-global-search-modal] [data-global-search-input]'] }, end: { by: 'shown', mark: '[data-global-search-modal] [data-global-search-result]' }, at: 'side', beside: PALETTE, retry: 'find', fill: { label: 'tourTypeForMe', text: 'tourFindWord', into: '[data-global-search-modal] [data-global-search-input]' } },
    { id: 'choose', chapter: 'find', title: 'tourChooseTitle', body: 'tourChooseBody', target: { marks: [FOUND_LINE, '[data-global-search-modal] [data-global-search-result]'] }, end: { by: 'gone', mark: PALETTE }, at: 'side', beside: PALETTE },
    { id: 'found', chapter: 'find', title: 'tourFoundTitle', body: 'tourFoundBody', target: { marks: ['[data-titlebar-search]'] }, end: { by: 'next' }, at: 'side', next: 'tourLastPage', move: { open: 'book', page: page.own } },

    { id: 'own', chapter: 'own', title: 'tourOwnTitle', body: 'tourOwnBody', target: { page: page.own }, end: { by: 'next' }, at: 'side', next: 'tourLookAround', addBooks: true },
  ],
  library: [
    { id: 'add', title: 'tourLibraryAddTitle', body: 'tourLibraryAddBody', target: { marks: ['[data-library-add-books]'] }, end: { by: 'next' }, at: 'below', focus: true },
    { id: 'search', title: 'tourLibrarySearchTitle', body: 'tourLibrarySearchBody', target: { marks: ['[data-simple-search-input]'] }, end: { by: 'next' }, at: 'below', focus: true },
    { id: 'book', title: 'tourLibraryBookTitle', body: 'tourLibraryBookBody', target: { marks: ['[data-library-book-card]', '[data-library-book-row]', '[data-library-empty]'] }, end: { by: 'next' }, at: 'side', focus: true, next: 'tourDone' },
  ],
  notes: [
    { id: 'new', title: 'tourNotesNewTitle', body: 'tourNotesNewBody', target: { marks: ['[data-new-note-button]'] }, end: { by: 'next' }, at: 'below', focus: true },
    { id: 'find', title: 'tourNotesFindTitle', body: 'tourNotesFindBody', target: { marks: ['[data-notes-search]'] }, end: { by: 'next' }, at: 'below', focus: true },
    { id: 'marks', title: 'tourNotesMarksTitle', body: 'tourNotesMarksBody', target: { marks: ['[data-notes-list-pane]'] }, end: { by: 'next' }, at: 'side', focus: true, next: 'tourDone' },
  ],
  quran: [
    { id: 'where', title: 'tourQuranWhereTitle', body: 'tourQuranWhereBody', target: { marks: ['[data-quran-contents]'] }, end: { by: 'next' }, at: 'below', focus: true },
    { id: 'modes', title: 'tourQuranModesTitle', body: 'tourQuranModesBody', target: { marks: ['[data-quran-reading-modes]'] }, end: { by: 'next' }, at: 'below', focus: true },
    { id: 'verse', title: 'tourQuranVerseTitle', body: 'tourQuranVerseBody', target: { marks: ['[data-quran-reader] [data-surah][data-aya]', '[data-quran-reader] [data-verse]'] }, end: { by: 'next' }, at: 'side', next: 'tourDone' },
  ],

  // KEY-809: like the first book, these follow what the person really does, and keep to what is used most.
  sunnah: [
    { id: 'where', title: 'tourSunnahWhereTitle', body: 'tourSunnahWhereBody', target: { marks: ['.sunnah-workspace [data-reader-picker]'] }, end: { by: 'next' }, at: 'below', focus: true, waiting: 'tourSunnahWaiting' },
    { id: 'scope', title: 'tourSunnahScopeTitle', body: 'tourSunnahScopeBody', target: { marks: ['[data-sunnah-scope]'] }, end: { by: 'changed', mark: '[data-sunnah-scope]' }, at: 'below', focus: true },
    { id: 'word', title: 'tourSunnahWordTitle', body: 'tourSunnahWordBody', target: { marks: ['[data-sunnah-search]'] }, end: { by: 'shown', mark: '[data-sunnah-hit]' }, at: 'below', fill: { label: 'tourTypeForMe', text: 'tourSunnahWordExample', into: '[data-sunnah-search]' } },
    { id: 'open', title: 'tourSunnahOpenTitle', body: 'tourSunnahOpenBody', target: { marks: ['[data-sunnah-hit]'] }, end: { by: 'gone', mark: '[data-sunnah-hit]' }, at: 'below', retry: 'word' },
    { id: 'study', title: 'tourSunnahStudyTitle', body: 'tourSunnahStudyBody', target: { marks: ['.sunnah-workspace [data-reader-panel-toggle]'] }, end: { by: 'pressed' }, at: 'below', focus: true },
    { id: 'keep', title: 'tourSunnahKeepTitle', body: 'tourSunnahKeepBody', target: { marks: ['[data-hadith-id] [data-list-star]'] }, end: { by: 'pressed' }, at: 'below' },
    { id: 'more', title: 'tourSunnahMoreTitle', body: 'tourSunnahMoreBody', target: { marks: ['[data-hadith-id] article', '[data-hadith-id]'] }, end: { by: 'next' }, at: 'above', next: 'tourDone' },
  ],
  feed: [
    { id: 'start', title: 'tourFeedStartTitle', body: 'tourFeedStartBody', target: { marks: ['[data-feed-onboarding-start]'] }, end: { by: 'gone', mark: '[data-feed-onboarding-start]' }, at: 'above', unless: { mark: '[data-feed-stream-pane]' } },
    { id: 'article', title: 'tourFeedArticleTitle', body: 'tourFeedArticleBody', target: { marks: ['[data-feed-row]'] }, end: { by: 'pressed' }, at: 'side', waiting: 'tourFeedWaiting' },
    { id: 'read', title: 'tourFeedReadTitle', body: 'tourFeedReadBody', target: { marks: ['[data-feed-reader-pane]'] }, end: { by: 'next' }, at: 'below' },
    { id: 'later', title: 'tourFeedLaterTitle', body: 'tourFeedLaterBody', target: { marks: ['[data-feed-save-later]'] }, end: { by: 'pressed' }, at: 'side' },
    { id: 'source', title: 'tourFeedSourceTitle', body: 'tourFeedSourceBody', target: { marks: ['[data-feed-add-source]'] }, end: { by: 'next' }, at: 'below', focus: true, next: 'tourDone' },
  ],
  planner: [
    { id: 'write', title: 'tourPlannerWriteTitle', body: 'tourPlannerWriteBody', target: { marks: ['[data-planner-quick-title]'] }, end: { by: 'written', mark: '[data-planner-quick-title]' }, at: 'above', fill: { label: 'tourWriteForMe', text: 'tourPlannerWriteExample', into: '[data-planner-quick-title]' } },
    { id: 'add', title: 'tourPlannerAddTitle', body: 'tourPlannerAddBody', target: { marks: ['[data-planner-quick-title]'] }, end: { by: 'more', mark: '[data-planner-task]' }, at: 'above' },
    { id: 'open', title: 'tourPlannerOpenTitle', body: 'tourPlannerOpenBody', target: { marks: ['[data-planner-task] [data-planner-edit]'] }, end: { by: 'shown', mark: '[data-planner-details-pane]' }, at: 'below' },
    { id: 'day', title: 'tourPlannerDayTitle', body: 'tourPlannerDayBody', target: { marks: ['[data-planner-detail-my-day]'] }, end: { by: 'pressed' }, at: 'side', beside: '[data-planner-details-pane]', retry: 'open' },
    { id: 'done', title: 'tourPlannerDoneTitle', body: 'tourPlannerDoneBody', target: { marks: ['[data-planner-task] input[type="checkbox"]'] }, end: { by: 'pressed' }, at: 'below' },
    { id: 'calendar', title: 'tourPlannerCalendarTitle', body: 'tourPlannerCalendarBody', target: { marks: ['[data-planner-calendar-open]'] }, end: { by: 'next' }, at: 'below', focus: true, next: 'tourDone' },
  ],
  bayan: [
    { id: 'setup', title: 'tourBayanSetupTitle', body: 'tourBayanSetupBody', target: { marks: ['[data-bayan-import-bundled]', '[data-bayan-installing]'] }, end: { by: 'shown', mark: '[data-bayan-poem]' }, at: 'below', unless: { mark: '[data-bayan-poem]' }, waiting: 'tourBayanWaiting' },
    { id: 'word', title: 'tourBayanWordTitle', body: 'tourBayanWordBody', target: { marks: ['[data-bayan-search]'] }, end: { by: 'written', mark: '[data-bayan-search]' }, at: 'below', fill: { label: 'tourTypeForMe', text: 'tourBayanWordExample', into: '[data-bayan-search]' } },
    { id: 'poem', title: 'tourBayanPoemTitle', body: 'tourBayanPoemBody', target: { marks: ['[data-bayan-poem]'] }, end: { by: 'shown', mark: '[data-poetry-poem]' }, at: 'below', waiting: 'tourSearching' },
    { id: 'verse', title: 'tourBayanVerseTitle', body: 'tourBayanVerseBody', target: { marks: ['[data-poetry-row]'] }, end: { by: 'event', name: NOTES_CHANGED }, at: 'below' },
    { id: 'panel', title: 'tourBayanPanelTitle', body: 'tourBayanPanelBody', target: { marks: ['[data-reader-panel-toggle]'] }, end: { by: 'next' }, at: 'below', focus: true, next: 'tourDone' },
  ],
  pathways: [
    { id: 'new', title: 'tourPathNewTitle', body: 'tourPathNewBody', target: { marks: ['[data-pathway-new]'] }, end: { by: 'shown', mark: '[data-pathway-name]' }, at: 'below', focus: true },
    { id: 'name', title: 'tourPathNameTitle', body: 'tourPathNameBody', target: { marks: ['[data-pathway-name]'] }, end: { by: 'written', mark: '[data-pathway-name]' }, at: 'side', beside: '[data-pathway-create] form', retry: 'new', fill: { label: 'tourWriteForMe', text: 'tourPathNameExample', into: '[data-pathway-name]' } },
    { id: 'create', title: 'tourPathCreateTitle', body: 'tourPathCreateBody', target: { marks: ['[data-pathway-create-submit]'] }, end: { by: 'shown', mark: '[data-pathway-page]' }, at: 'side', beside: '[data-pathway-create] form', retry: 'new' },
    { id: 'add', title: 'tourPathAddTitle', body: 'tourPathAddBody', target: { marks: ['[data-pathway-add-step]'] }, end: { by: 'shown', mark: '[data-pathway-step-input]' }, at: 'below', unless: { mark: '[data-pathway-next-done]' } },
    { id: 'write', title: 'tourPathWriteTitle', body: 'tourPathWriteBody', target: { marks: ['[data-step-save]', '[data-pathway-step-input]'] }, end: { by: 'shown', mark: '[data-pathway-next-done]', without: '[data-step-window]' }, at: 'below', beside: '[data-step-window]', retry: 'add', unless: { mark: '[data-pathway-next-done]' }, fill: { label: 'tourWriteForMe', text: 'tourPathWriteExample', into: '[data-pathway-step-input]' } },
    { id: 'step', title: 'tourPathStepTitle', body: 'tourPathStepBody', target: { marks: ['[data-pathway-next-done]'] }, end: { by: 'pressed' }, at: 'below', retry: 'add' },
    { id: 'back', title: 'tourPathBackTitle', body: 'tourPathBackBody', target: { marks: ['[data-pathway-back]'] }, end: { by: 'shown', mark: '[data-pathways-home]' }, at: 'below' },
    { id: 'courses', title: 'tourPathCoursesTitle', body: 'tourPathCoursesBody', target: { marks: ['[data-pathways-tab="coursera"]', '[data-pathway-list]'] }, end: { by: 'next' }, at: 'below', focus: true, next: 'tourDone' },
  ],
  // KEY-810: with an example deck, which example-deck.ts makes when the guide begins.
  cards: [
    { id: 'deck', title: 'tourCardsDeckTitle', body: 'tourCardsDeckBody', target: { marks: [`[data-deck-open="${EXAMPLE_DECK_ID}"]`] }, end: { by: 'shown', mark: '[data-deck-study-now]' }, at: 'below' },
    { id: 'study', title: 'tourCardsStudyTitle', body: 'tourCardsStudyBody', target: { marks: ['[data-deck-study-now]'] }, end: { by: 'shown', mark: '[data-srs-reveal]' }, at: 'below', retry: 'deck' },
    { id: 'recall', title: 'tourRecallTitle', body: 'tourRecallBody', target: { marks: ['[data-srs-reveal]'] }, end: { by: 'shown', mark: '[data-srs-rating]' }, at: 'above' },
    { id: 'rate', title: 'tourRateTitle', body: 'tourRateBody', target: { marks: ['[data-srs-rating]'], all: true }, end: { by: 'event', name: REVIEWED }, at: 'above' },
    { id: 'add', title: 'tourCardsAddTitle', body: 'tourCardsAddBody', target: { marks: ['[data-anki-nav="add"]', '[data-cards-new]', '[data-srs-exit-button]'] }, end: { by: 'shown', mark: '[data-save-note-btn]' }, at: 'below', focus: true },
    { id: 'write', title: 'tourCardsWriteTitle', body: 'tourCardsWriteBody', target: { marks: ['[data-field-name="Front"]', '[data-field-name]'] }, end: { by: 'gone', mark: '[data-save-note-btn]' }, at: 'side' },
    { id: 'browse', title: 'tourCardsBrowseTitle', body: 'tourCardsBrowseBody', target: { marks: ['[data-anki-nav="browse"]'] }, end: { by: 'shown', mark: '[data-revision-browser]' }, at: 'below', focus: true },
    { id: 'end', title: 'tourCardsEndTitle', body: 'tourCardsEndBody', target: { marks: ['[data-anki-nav="decks"]'] }, end: { by: 'next' }, at: 'below', focus: true, next: 'tourKeepDeck', tidy: true },
  ],
};

/** The screen a tour belongs to, for the offer the first time the screen opens. */
export const TOUR_FOR_VIEW: Partial<Record<WorkspaceViewMode, Exclude<TourId, 'firstBook'>>> = {
  library: 'library', notes: 'notes', quran: 'quran', sunnah: 'sunnah', feed: 'feed', planner: 'planner', bayan: 'bayan', pathways: 'pathways', cards: 'cards',
};
export const viewOfTour = (tour: TourId) => Object.entries(TOUR_FOR_VIEW).find(([, id]) => id === tour)?.[0] as WorkspaceViewMode | undefined;
export const TOUR_NAMES: Readonly<Record<TourId, TranslationKey>> = {
  firstBook: 'tourNameFirstBook', library: 'navLibrary', notes: 'navNotes', quran: 'navQuran', sunnah: 'navSunnah', feed: 'navFeed', planner: 'plannerTitle',
  bayan: 'navBayan', pathways: 'pathwaysTitle', cards: 'navNotesCards',
};
export const CHAPTER_NAMES: Readonly<Record<FirstBookChapter, TranslationKey>> = {
  mark: 'firstStepMark', remember: 'firstStepRemember', write: 'firstStepWrite', find: 'firstStepFind', own: 'firstStepOwn',
};

export function firstStepOf(chapter: FirstBookChapter): string {
  return TOURS.firstBook.find(step => step.chapter === chapter)!.id;
}
/** The page of the first book where a step begins, for opening the book in the right place. */
export function pageOfStep(id: string): number {
  if (id === 'turn') return 1;
  const chapter = TOURS.firstBook.find(step => step.id === id)?.chapter ?? 'mark';
  return page[chapter];
}
/**
 * What a step points at can be gone although the person is still on its screen: they did it already, or it is not needed
 * there. The guide then goes on with the next step it can show, in the same part, and says nothing about it; -1 when there is none.
 */
export function nextToShow(steps: readonly TourStep[], from: number, canShow: (step: TourStep) => boolean): number {
  return steps.findIndex((step, index) => index > from && step.chapter === steps[from].chapter && canShow(step));
}
/** A half-finished tour goes on from the start of its chapter: a menu that was open then is not open now. */
export function resumeStep(at: string | undefined): string {
  const chapter = TOURS.firstBook.find(step => step.id === at)?.chapter;
  return chapter ? firstStepOf(chapter) : TOURS.firstBook[0].id;
}
/** The step whose action ticks a chapter off. "own" is ticked by a real book of the person's own. */
export const CHAPTER_DONE_BY: Readonly<Partial<Record<string, FirstBookChapter>>> = { colour: 'mark', rate: 'remember', post: 'write', choose: 'find' };
export const chapterNumber = (chapter: FirstBookChapter) => FIRST_BOOK_CHAPTERS.indexOf(chapter) + 1;
