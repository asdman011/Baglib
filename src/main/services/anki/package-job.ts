/** Work on an Anki package in its own process (KEY-485): what is asked, and what it says while it runs. */
import type { AnkiPackageProgress, AnkiPackageStage } from '../../../shared/anki-package';
import type { AnkiExportReport } from './apkg-export';
import type { AnkiImportReport, ReimportPolicy } from './apkg-import';

/** Called often; throws to stop the work, which then undoes itself. */
export type AnkiPackageStep = (stage: AnkiPackageStage, done: number, total: number) => void;

export interface AnkiPackageJob {
  database: string;
  media: string;
  /** Stop as soon as this file exists. */
  cancelFile: string;
  filePath: string;
  action: { kind: 'import'; policy: ReimportPolicy; mergeNoteTypes: boolean } | { kind: 'export'; deckIds?: string[]; includeScheduling: boolean; includeMedia: boolean };
}

export type AnkiPackageMessage = { progress: AnkiPackageProgress } | { report: AnkiImportReport | AnkiExportReport } | { error: string };
export const ANKI_CANCELLED = 'anki-cancelled';
