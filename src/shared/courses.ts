export type CourseProviderId = 'coursera' | 'udemy' | 'edx' | 'almentor';
export type CourseImportMode = 'personal-export' | 'personal-session' | 'organization';

export interface CourseraAccount { organizationId: string; learner: string; key: string; secret: string }

export interface CourseProgress {
  id: string;
  name: string;
  type: string;
  program: string;
  progress: number;
  completed: boolean;
  lastActivity: string | null;
  url: string | null;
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
  snapshot(): Promise<CourseSnapshot | null>;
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
