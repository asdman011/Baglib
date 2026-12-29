import type { TranslationKey } from '../../translations';
import { POETRY_LINE_ACTIONS } from '../poetry/poetry-line-actions';
import { isTextEntry } from './context-actions';
export interface ShortcutDefinition {
    id: string;
    key: string;
    code?: string;
    aliases?: string[];
    mod?: boolean;
    alt?: boolean;
    shift?: boolean;
    scopes: readonly string[];
    labelKey: TranslationKey;
}
/** The screens with a search of their own (the reader and the tasks have their own key for it). */
const FIND_SCOPES = ['library', 'quran', 'sunnah', 'bayan', 'notes', 'lectures', 'feed', 'pathways', 'islamic', 'dashboard', 'categories', 'statistics', 'cards'] as const;
/** The screens with one main "new" button, marked `data-screen-new`. */
const NEW_SCOPES = ['library', 'notes', 'lectures', 'feed', 'pathways'] as const;
export const SHORTCUTS: readonly ShortcutDefinition[] = [
    { id: 'palette', key: 'k', code: 'KeyK', mod: true, scopes: ['global'], labelKey: 'navSearch' },
    { id: 'search-window', key: 'k', code: 'KeyK', mod: true, shift: true, scopes: ['global'], labelKey: 'globalSearchWindowToggle' },
    { id: 'new-note', key: 'n', code: 'KeyN', mod: true, shift: true, scopes: ['global'], labelKey: 'studyNewNote' },
    { id: 'navigation', key: 'b', code: 'KeyB', aliases: ['لا'], mod: true, scopes: ['global'], labelKey: 'appLauncher' },
    { id: 'help', key: '?', aliases: ['؟'], scopes: ['global'], labelKey: 'shortcutSheet' },
    ...['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((key, i) => ({ id: `place-${key}`, key, code: `Digit${key}`, aliases: ['١٢٣٤٥٦٧٨٩'[i]], alt: true, scopes: ['global'], labelKey: 'shortcutPlaces' as const })),
    { id: 'settings', key: ',', code: 'Comma', mod: true, scopes: ['global'], labelKey: 'shortcutSettings' },
    { id: 'area-next', key: 'F6', scopes: ['global'], labelKey: 'shortcutAreas' },
    { id: 'area-previous', key: 'F6', shift: true, scopes: ['global'], labelKey: 'shortcutAreas' },
    { id: 'screen-find', key: 'f', code: 'KeyF', mod: true, scopes: FIND_SCOPES, labelKey: 'shortcutScreenFind' },
    { id: 'screen-find-slash', key: '/', code: 'Slash', scopes: FIND_SCOPES, labelKey: 'shortcutScreenFind' },
    { id: 'screen-new', key: 'n', code: 'KeyN', mod: true, scopes: NEW_SCOPES, labelKey: 'shortcutScreenNew' },
    // The tabs, the tasks and the lecture player hear these keys themselves; they stand here so that the list is whole.
    { id: 'tab-new', key: 't', code: 'KeyT', mod: true, scopes: ['tab-row'], labelKey: 'shortcutTabNew' },
    { id: 'tab-close', key: 'w', code: 'KeyW', mod: true, scopes: ['tab-row'], labelKey: 'workspaceTabCloseOne' },
    { id: 'tab-reopen', key: 't', code: 'KeyT', mod: true, shift: true, scopes: ['tab-row'], labelKey: 'workspaceTabReopenClosed' },
    { id: 'tab-next', key: 'Tab', mod: true, scopes: ['tab-row'], labelKey: 'shortcutTabMove' },
    { id: 'tab-previous', key: 'Tab', mod: true, shift: true, scopes: ['tab-row'], labelKey: 'shortcutTabMove' },
    { id: 'tab-first', key: '1', mod: true, aliases: ['8'], scopes: ['tab-row'], labelKey: 'shortcutTabNumber' },
    { id: 'tab-last', key: '9', mod: true, scopes: ['tab-row'], labelKey: 'shortcutTabLast' },
    ...['ArrowLeft', 'ArrowRight'].map(key => ({ id: 'tab-history-' + key, key, alt: true, scopes: ['tab-row'], labelKey: 'shortcutBackForward' as const })),
    { id: 'planner-new', key: 'n', code: 'KeyN', mod: true, scopes: ['planner'], labelKey: 'plannerAddTask' },
    { id: 'planner-list', key: 'l', code: 'KeyL', mod: true, scopes: ['planner'], labelKey: 'plannerNewList' },
    { id: 'planner-find', key: 'f', code: 'KeyF', mod: true, scopes: ['planner'], labelKey: 'plannerSearch' },
    { id: 'planner-lists', key: '1', code: 'Digit1', mod: true, scopes: ['planner'], labelKey: 'shortcutPlannerLists' },
    { id: 'planner-day', key: 't', code: 'KeyT', mod: true, scopes: ['planner'], labelKey: 'shortcutPlannerDay' },
    { id: 'planner-done', key: 'd', code: 'KeyD', mod: true, scopes: ['planner'], labelKey: 'shortcutPlannerDone' },
    { id: 'planner-delete', key: 'Delete', scopes: ['planner'], labelKey: 'delete' },
    { id: 'lecture-play', key: ' ', aliases: ['k'], scopes: ['lectures'], labelKey: 'shortcutLecturePlay' },
    { id: 'lecture-back', key: 'j', code: 'KeyJ', scopes: ['lectures'], labelKey: 'shortcutLectureTen' },
    { id: 'lecture-on', key: 'l', code: 'KeyL', scopes: ['lectures'], labelKey: 'shortcutLectureTen' },
    ...['ArrowLeft', 'ArrowRight'].map(key => ({ id: 'lecture-' + key, key, scopes: ['lectures'], labelKey: 'shortcutLectureFive' as const })),
    { id: 'lecture-slower', key: '<', shift: true, scopes: ['lectures'], labelKey: 'shortcutLectureSpeed' },
    { id: 'lecture-faster', key: '>', shift: true, scopes: ['lectures'], labelKey: 'shortcutLectureSpeed' },
    { id: 'lecture-full', key: 'f', code: 'KeyF', scopes: ['lectures'], labelKey: 'lectureFullscreen' },
    { id: 'lecture-mute', key: 'm', code: 'KeyM', scopes: ['lectures'], labelKey: 'lectureMute' },
    { id: 'lecture-words', key: 'c', code: 'KeyC', scopes: ['lectures'], labelKey: 'shortcutLectureWords' },
    { id: 'feed-next', key: 'j', code: 'KeyJ', scopes: ['feed'], labelKey: 'shortcutFeedMove' },
    { id: 'feed-previous', key: 'k', code: 'KeyK', scopes: ['feed'], labelKey: 'shortcutFeedMove' },
    { id: 'feed-read', key: 'm', code: 'KeyM', scopes: ['feed'], labelKey: 'shortcutFeedRead' },
    { id: 'feed-later', key: 's', code: 'KeyS', scopes: ['feed'], labelKey: 'feedSaveLater' },
    { id: 'feed-favorite', key: 'f', code: 'KeyF', scopes: ['feed'], labelKey: 'feedFavorite' },
    { id: 'feed-refresh', key: 'r', code: 'KeyR', scopes: ['feed'], labelKey: 'feedRefreshAll' },
    { id: 'feed-all-read', key: 'a', code: 'KeyA', shift: true, scopes: ['feed'], labelKey: 'feedMarkAllRead' },
    ...['ArrowLeft', 'ArrowRight'].map(key => ({ id: 'sunnah-' + key, key, scopes: ['sunnah'], labelKey: 'shortcutHadithMove' as const })),
    { id: 'review-replay', key: 'r', code: 'KeyR', scopes: ['review'], labelKey: 'shortcutReviewReplay' },
    { id: 'review-edit', key: 'e', code: 'KeyE', scopes: ['review'], labelKey: 'shortcutReviewEdit' },
    { id: 'review-info', key: 'i', code: 'KeyI', scopes: ['review'], labelKey: 'shortcutReviewInfo' },
    { id: 'review-options', key: 'o', code: 'KeyO', scopes: ['review'], labelKey: 'shortcutReviewOptions' },
    { id: 'review-bury', key: '-', scopes: ['review'], labelKey: 'shortcutReviewBury' },
    { id: 'review-suspend', key: '@', shift: true, scopes: ['review'], labelKey: 'shortcutReviewSuspend' },
    { id: 'review-masks', key: 'm', code: 'KeyM', scopes: ['review'], labelKey: 'shortcutReviewMasks' },
    { id: 'context-menu', key: 'F10', shift: true, scopes: ['global'], labelKey: 'ctxActions' },
    { id: 'context-menu-key', key: 'ContextMenu', scopes: ['global'], labelKey: 'ctxActions' },
    { id: 'reader-toolbar', key: 'm', code: 'KeyM', alt: true, scopes: ['reader'], labelKey: 'readerToolbarShow' },
    { id: 'reader-highlight', key: 'h', code: 'KeyH', scopes: ['reader'], labelKey: 'shortcutHighlighter' },
    { id: 'reader-underline', key: 'u', code: 'KeyU', scopes: ['reader'], labelKey: 'shortcutUnderline' },
    { id: 'reader-comment', key: 'c', code: 'KeyC', scopes: ['reader'], labelKey: 'shortcutComment' },
    ...['1', '2', '3', '4', '5'].map((key, i) => ({ id: `reader-color-${key}`, key, code: `Digit${key}`, aliases: ['١٢٣٤٥'[i]], scopes: ['reader'], labelKey: 'shortcutColors' as const })),
    { id: 'reader-find', key: 'f', code: 'KeyF', mod: true, scopes: ['reader'], labelKey: 'shortcutFind' },
    { id: 'reader-save', key: 's', code: 'KeyS', mod: true, scopes: ['reader'], labelKey: 'shortcutSave' },
    { id: 'reader-focus', key: 'F11', scopes: ['reader'], labelKey: 'shortcutPageOnly' },
    { id: 'reader-open', key: 'o', code: 'KeyO', mod: true, scopes: ['reader'], labelKey: 'readerOpenFiles' },
    { id: 'reader-undo', key: 'z', code: 'KeyZ', mod: true, scopes: ['reader'], labelKey: 'undo' },
    { id: 'reader-redo', key: 'z', code: 'KeyZ', mod: true, shift: true, scopes: ['reader'], labelKey: 'pdfPageEditorRedo' },
    { id: 'reader-redo-alt', key: 'y', code: 'KeyY', mod: true, scopes: ['reader'], labelKey: 'pdfPageEditorRedo' },
    { id: 'reader-stop', key: 'Escape', scopes: ['reader'], labelKey: 'shortcutStop' },
    ...POETRY_LINE_ACTIONS.map(action => ({ id: 'poetry-' + action.id, key: action.key, code: action.key.length === 1 ? 'Key' + action.key.toUpperCase() : undefined, scopes: ['poetry-line'], labelKey: action.labelKey })),
    { id: 'review-reveal', key: ' ', scopes: ['review'], labelKey: 'ctxReveal' },
    ...['1', '2', '3', '4'].map(key => ({ id: `review-grade-${key}`, key, code: `Digit${key}`, scopes: ['review'], labelKey: 'ctxGrade' as const })),
    ...['reader', 'quran'].flatMap(scope => [
        { id: scope + '-page-next', key: 'PageDown', scopes: [scope], labelKey: 'ctxNavigate' as const },
        { id: scope + '-page-previous', key: 'PageUp', scopes: [scope], labelKey: 'ctxNavigate' as const },
        { id: scope + '-space-next', key: ' ', aliases: ['Spacebar'], scopes: [scope], labelKey: 'ctxNavigate' as const },
        { id: scope + '-space-previous', key: ' ', aliases: ['Spacebar'], shift: true, scopes: [scope], labelKey: 'ctxNavigate' as const },
        ...['ArrowLeft', 'ArrowRight'].map(key => ({ id: scope + '-' + key, key, scopes: [scope], labelKey: 'ctxNavigate' as const })),
    ]),
    ...['ArrowUp', 'ArrowDown', 'Home', 'End'].map(key => ({ id: 'reader-' + key, key, scopes: ['reader'], labelKey: 'ctxNavigate' as const })),
    ...['poetry-line', 'board'].flatMap(scope => ['ArrowUp', 'ArrowDown', ...(scope === 'board' ? ['ArrowLeft', 'ArrowRight'] : [])].flatMap(key => [false, ...(scope === 'board' ? [true] : [])].map(shift => ({ id: scope + '-' + key + (shift ? '-large' : ''), key, shift, scopes: [scope], labelKey: 'ctxNavigate' as const })))),
    { id: 'review-close', key: 'Escape', scopes: ['review'], labelKey: 'close' },
    { id: 'board-delete', key: 'Delete', scopes: ['board'], labelKey: 'delete' },
    { id: 'dialog-close', key: 'Escape', scopes: ['dialog'], labelKey: 'close' },
    { id: 'dialog-next-control', key: 'Tab', scopes: ['dialog'], labelKey: 'shortcutNextControl' },
    { id: 'dialog-previous-control', key: 'Tab', shift: true, scopes: ['dialog'], labelKey: 'shortcutPreviousControl' },
    { id: 'rsvp-pause', key: ' ', scopes: ['rsvp'], labelKey: 'ttsPauseBtn' },
    ...['ArrowLeft', 'ArrowRight'].map(key => ({ id: 'rsvp-' + key, key, scopes: ['rsvp'], labelKey: 'ctxNavigate' as const })),
    { id: 'rsvp-faster', key: 'ArrowUp', scopes: ['rsvp'], labelKey: 'shortcutRsvpFaster' },
    { id: 'rsvp-slower', key: 'ArrowDown', scopes: ['rsvp'], labelKey: 'shortcutRsvpSlower' },
    { id: 'rsvp-close', key: 'Escape', scopes: ['rsvp'], labelKey: 'close' },
    ...['ArrowLeft', 'ArrowRight'].map(key => ({ id: 'paragraph-' + key, key, scopes: ['paragraph'], labelKey: 'ctxNavigate' as const })),
    { id: 'paragraph-close', key: 'Escape', scopes: ['paragraph'], labelKey: 'close' },
    { id: 'ocr-next', key: 'j', code: 'KeyJ', aliases: ['n', 'Enter'], scopes: ['ocr-review'], labelKey: 'ocrSuspectNext' },
    { id: 'ocr-previous', key: 'k', code: 'KeyK', aliases: ['p'], scopes: ['ocr-review'], labelKey: 'ocrSuspectPrev' },
    { id: 'ocr-accept', key: 'a', code: 'KeyA', scopes: ['ocr-review'], labelKey: 'ocrSuspectAccept' },
    { id: 'ocr-skip', key: 's', code: 'KeyS', scopes: ['ocr-review'], labelKey: 'ocrSuspectSkip' },
    { id: 'ocr-edit', key: 'e', code: 'KeyE', scopes: ['ocr-review'], labelKey: 'ocrSuspectEdit' },
    { id: 'ocr-close', key: 'Escape', scopes: ['ocr-review'], labelKey: 'close' },
    { id: 'compare-next', key: 'F3', aliases: ['n'], scopes: ['pdf-compare'], labelKey: 'ctxNavigate' },
    { id: 'compare-previous-p', key: 'p', code: 'KeyP', scopes: ['pdf-compare'], labelKey: 'ctxNavigate' },
    { id: 'note-save', key: 's', code: 'KeyS', mod: true, scopes: ['notes'], labelKey: 'save' },
    { id: 'comment-submit', key: 'Enter', mod: true, scopes: ['comments'], labelKey: 'commentsSaveEdit' },
    { id: 'compare-previous', key: 'F3', shift: true, scopes: ['pdf-compare'], labelKey: 'ctxNavigate' },
    ...['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].map(key => ({ id: 'controls-' + key, key, scopes: ['controls'], labelKey: 'ctxNavigate' as const })),
    ...['Enter', ' '].map(key => ({ id: 'controls-activate-' + key, key, scopes: ['controls'], labelKey: 'shortcutActivate' as const })),
    { id: 'controls-dismiss', key: 'Escape', scopes: ['controls'], labelKey: 'close' },
    { id: 'tag-commit', key: 'Enter', aliases: [',', '،'], scopes: ['tags'], labelKey: 'bulkAddTagsBtn' },
    { id: 'tag-remove', key: 'Backspace', scopes: ['tags'], labelKey: 'tagRemoveAction' },
    ...['ArrowUp', 'ArrowDown'].map(key => ({ id: 'tag-' + key, key, scopes: ['tags'], labelKey: 'ctxNavigate' as const })),
    { id: 'tag-dismiss', key: 'Escape', scopes: ['tags'], labelKey: 'close' },
    { id: 'chip-remove', key: 'Delete', aliases: ['Backspace'], scopes: ['controls'], labelKey: 'delete' },
    ...['ArrowUp', 'ArrowDown', 'Enter'].map(key => ({ id: 'palette-' + key, key, scopes: ['palette'], labelKey: 'ctxNavigate' as const })),
    { id: 'ruler-close', key: 'Escape', scopes: ['ruler'], labelKey: 'close' },
    ...['ArrowUp', 'ArrowDown'].map(key => ({ id: 'ruler-' + key, key, scopes: ['ruler'], labelKey: 'ctxNavigate' as const })),
    ...['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].map(key => ({ id: 'library-' + key, key, scopes: ['library'], labelKey: 'shortcutLibraryBrowse' as const })),
    { id: 'library-open', key: 'Enter', scopes: ['library'], labelKey: 'ctxOpen' },
    { id: 'library-clear', key: 'Escape', scopes: ['library'], labelKey: 'shortcutLibraryClear' },
];
export interface ShortcutEvent {
    key: string;
    code?: string;
    ctrlKey?: boolean;
    metaKey?: boolean;
    altKey?: boolean;
    shiftKey?: boolean;
    repeat?: boolean;
    isComposing?: boolean;
    defaultPrevented?: boolean;
    typing?: boolean;
    target?: unknown;
}
export function shortcutForEvent(event: ShortcutEvent, scope: string): ShortcutDefinition | null {
    if (event.defaultPrevented || event.repeat || event.isComposing || event.typing || isTextEntry(event.target))
        return null;
    return SHORTCUTS.find(s => (s.scopes.includes(scope) || s.scopes.includes('global')) &&
        !!s.mod === !!(event.ctrlKey || event.metaKey) && !!s.alt === !!event.altKey &&
        (s.key === '?' || !!s.shift === !!event.shiftKey) &&
        (s.key.toLowerCase() === event.key.toLowerCase() || s.code && (s.code === event.code || s.code.startsWith('Digit') && event.code === 'Numpad' + s.code.slice(5)) || s.aliases?.includes(event.key))) ?? null;
}
export function matchesShortcut(event: ShortcutEvent, id: string, scope = 'global'): boolean { return shortcutForEvent(event, scope)?.id === id; }
/** Physical-key fallback so single-letter/digit shortcuts work identically on English and Arabic (101/102) layouts. */
export function matchesKeyCode(event: { key?: string; code?: string }, target: string): boolean {
    const key = (event.key || '').toLowerCase();
    const normalized = target.toLowerCase();
    if (key === normalized) return true;
    if (!event.code) return false;
    if (normalized.length === 1 && normalized >= 'a' && normalized <= 'z')
        return event.code === `Key${normalized.toUpperCase()}`;
    if (normalized.length === 1 && normalized >= '0' && normalized <= '9')
        return event.code === `Digit${normalized}` || event.code === `Numpad${normalized}`;
    return false;
}
export function shortcutHint(id: string): string {
    const s = SHORTCUTS.find(entry => entry.id === id);
    if (!s) return '';
    const signs: Record<string, string> = { ' ': 'Space', Spacebar: 'Space', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Escape: 'Esc', PageDown: 'PgDn', PageUp: 'PgUp' };
    const keys = [...new Set([s.key, ...(s.aliases ?? [])].filter(key => !/[٠-٩\u0621-\u064a]/u.test(key)).map(key => signs[key] ?? key.toUpperCase()))];
    return [s.mod && (/Mac/u.test(globalThis.navigator?.platform ?? '') ? 'Cmd' : 'Ctrl'), s.alt && 'Alt', s.shift && 'Shift', keys.join(' / ')].filter(Boolean).join(' + ');
}
export function shortcutCollisions(shortcuts: readonly ShortcutDefinition[]): string[] {
    const collisions: string[] = [];
    shortcuts.forEach((a, i) => shortcuts.slice(i + 1).forEach(b => {
        const overlapping = a.scopes.includes('global') || b.scopes.includes('global') || a.scopes.some(scope => b.scopes.includes(scope));
        if (overlapping && !!a.mod === !!b.mod && !!a.alt === !!b.alt && !!a.shift === !!b.shift && (a.key.toLowerCase() === b.key.toLowerCase() || !!a.code && a.code === b.code))
            collisions.push(`${a.id}/${b.id}`);
    }));
    return collisions;
}

export const SHORTCUT_SCOPES: Readonly<Record<string, TranslationKey>> = {
    global: 'shortcutGlobalScope', 'tab-row': 'workspaceTabsLabel', dashboard: 'navDashboard', library: 'navLibrary', reader: 'navReader', quran: 'navQuran', sunnah: 'navSunnah',
    lectures: 'lecturesTitle', planner: 'plannerTitle', pathways: 'pathwaysTitle', feed: 'navFeed', islamic: 'navIslamicGroup', categories: 'navCategories', statistics: 'statisticsTitle', cards: 'navNotesCards',
    dialog: 'shortcutDialogsScope', rsvp: 'speedReaderBtn', paragraph: 'paragraphFocusBtn',
    'ocr-review': 'ocrInspectorTitle', 'pdf-compare': 'compareTitle', controls: 'shortcutControlsScope',
    notes: 'notesWorkspaceTitle', comments: 'commentsTitle', tags: 'columnTags', palette: 'navSearch', ruler: 'readingRulerBtn',
    bayan: 'navBayan', 'poetry-line': 'bayanSelectVerse', review: 'srsStartReview', board: 'notesWorkspaceTitle',
};
