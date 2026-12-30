import type { CourseNotesState, CourseNotesSyncResult } from './course-notes';

export type CourseProviderId = 'coursera' | 'udemy' | 'edx' | 'almentor';
export type CourseImportMode = 'personal-export' | 'personal-session' | 'organization';

export interface CourseraAccount { organizationId: string; learner: string; key: string; secret: string }

export const COURSE_ITEM_KINDS = ['lecture', 'reading', 'quiz', 'assignment', 'lab', 'discussion', 'other'] as const;
export type CourseItemKind = typeof COURSE_ITEM_KINDS[number];

export interface CourseLeftItem {
  id: string;
  kind: CourseItemKind;
  name: string;
  module: string;
  minutes: number | null;
  locked: boolean;
  optional: boolean;
  url: string;
  /** KEY-717: the learner has opened this item but not finished it. */
  started?: boolean;
}

/** What is not finished yet in a course, in course order. `known` is false when the site did not say which items are done. */
export interface CourseLeft {
  known: boolean;
  total: number;
  finished: number;
  minutesLeft: number;
  counts: Partial<Record<CourseItemKind, number>>;
  items: CourseLeftItem[];
  /** KEY-718: where the learner is: the item after the furthest one finished (Coursera's own "up next"). */
  resumeId?: string;
}

/** KEY-735: the item Coursera itself says comes next, as its "In Progress" card shows it. */
export interface CourseNextItem {
  id: string;
  name: string;
  kind: CourseItemKind;
  /** Coursera's finer name for the kind, when it has one. */
  detail?: 'video' | 'graded' | 'peer' | 'practice';
  minutes: number | null;
  url: string;
}

export interface CourseProgress {
  id: string;
  name: string;
  type: string;
  program: string;
  progress: number;
  completed: boolean;
  lastActivity: string | null;
  url: string | null;
  /** KEY-720: the course's own picture, when the site gave one. */
  imageUrl?: string;
  /** KEY-735: from Coursera's own card: who gives the course, its logo, its place in a certificate, and what is next. */
  partner?: string;
  partnerLogo?: string;
  position?: { index: number; total: number };
  next?: CourseNextItem;
  estimatedCompletion?: string;
  left?: CourseLeft;
}

export interface CourseSnapshot {
  importedAt: string;
  learner: string;
  organizationId: string;
  provider?: CourseProviderId;
  importMode?: CourseImportMode;
  courses: CourseProgress[];
}

export interface CourseSessionStatus {
  provider: CourseProviderId;
  signedIn: boolean;
  windowOpen: boolean;
  capturedCount: number;
}

/** KEY-461: Coursera inside a BagLib tab. Rectangles are the placeholder's CSS-pixel box in the window. */
export interface CourseraViewBounds { x: number; y: number; width: number; height: number }
export type CourseraViewCommand = 'back' | 'forward' | 'reload' | 'stop' | 'home';
export interface CourseraViewState {
  url: string;
  title: string;
  canGoBack: boolean;
  canGoForward: boolean;
  loading: boolean;
  /** The live page is on screen (not hidden behind a BagLib overlay or another tab). */
  attached: boolean;
  signedIn: boolean;
  /** PTH-02: true when the main page could not be reached (offline or network error). */
  loadFailed?: boolean;
}
/** What the lecture shows now, as a PNG in base64, and its moment; without a lecture on the page, the page itself. */
export interface CourseraFrame { png: string; at: number | null; url: string; title: string }
export interface CourseraClip { text: string; url: string; title: string }

export interface CoursesAPI {
  /** Credentials never come back to the page, only whether they are stored. */
  account(): Promise<{ saved: boolean; organizationId: string; learner: string; secureStorage: boolean }>;
  saveAccount(account: CourseraAccount): Promise<void>;
  forget(): Promise<void>;
  importProgress(): Promise<CourseSnapshot>;
  importExportFile(filePath?: string): Promise<CourseSnapshot | null>;
  sessionStatus(): Promise<CourseSessionStatus>;
  openSignIn(): Promise<CourseSessionStatus>;
  syncSession(): Promise<CourseSnapshot>;
  signOutSession(): Promise<CourseSessionStatus>;
  notes(): Promise<CourseNotesState>;
  /** One course, or every course when no id is given. */
  syncNotes(courseId: string | null, language: 'ar' | 'en'): Promise<CourseNotesSyncResult>;
  onNotesProgress(listener: (progress: { done: number; total: number }) => void): () => void;
  snapshot(): Promise<CourseSnapshot | null>;
  viewShow(bounds: CourseraViewBounds | null): Promise<CourseraViewState>;
  viewBounds(bounds: CourseraViewBounds | null): void;
  viewHide(): void;
  /** The last Coursera tab of the window was closed: its page ends (a background tab only hides it). */
  viewClose(): void;
  viewCommand(command: CourseraViewCommand): Promise<CourseraViewState>;
  /** Opens a Coursera page in BagLib's Coursera tab. Only Coursera addresses are accepted. */
  viewOpen(url: string): Promise<CourseraViewState>;
  /** A still image (data URL) of the page for while the live view is hidden. */
  viewSnapshot(): Promise<string | null>;
  viewSelection(): Promise<CourseraClip>;
  viewFrame(): Promise<CourseraFrame | null>;
  onViewState(listener: (state: CourseraViewState) => void): () => void;
}

export function validAccount(value: unknown): CourseraAccount {
  const account = value as Record<string, unknown>;
  const field = (name: string, pattern: RegExp) => {
    const item = account?.[name];
    if (typeof item !== 'string' || !pattern.test(item.trim())) throw new Error('invalid-request');
    return item.trim();
  };
  return { organizationId: field('organizationId', /^[\w-]{1,100}$/u), learner: field('learner', /^[^\s]{1,320}$/u), key: field('key', /^[\x21-\x7e]{1,500}$/u), secret: field('secret', /^[\x21-\x7e]{1,500}$/u) };
}
