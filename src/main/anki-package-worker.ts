import fs from 'node:fs';
import Database from 'better-sqlite3';
import { CardMediaStore } from './services/card-media';
import { AnkiExportService } from './services/anki/apkg-export';
import { AnkiImportService } from './services/anki/apkg-import';
import { ANKI_CANCELLED, type AnkiPackageJob, type AnkiPackageMessage } from './services/anki/package-job';
import type { AnkiPackageStage } from '../shared/anki-package';

const send = (message: AnkiPackageMessage) => process.parentPort.postMessage(message);

/** One import or export, one process, with its own connection to the library. */
function run({ database, media, cancelFile, filePath, action }: AnkiPackageJob): void {
  let stage: AnkiPackageStage | null = null, shown = 0, checked = 0;
  const onStep = (next: AnkiPackageStage, done: number, total: number) => {
    const now = Date.now();
    if (next !== stage || now - checked > 100) { checked = now; if (fs.existsSync(cancelFile)) throw new Error(ANKI_CANCELLED); }
    if (next !== stage || now - shown > 150) { stage = next; shown = now; send({ progress: { stage: next, done, total } }); }
  };
  const db = new Database(database, { fileMustExist: true });
  try {
    db.pragma('foreign_keys = ON');
    db.pragma('busy_timeout = 15000');
    db.pragma('synchronous = NORMAL');
    const store = new CardMediaStore(media);
    const report = action.kind === 'import'
      ? new AnkiImportService(db, store).importFile(filePath, { policy: action.policy, mergeNoteTypes: action.mergeNoteTypes, onStep })
      : new AnkiExportService(db, store).exportToFile(filePath, { deckIds: action.deckIds, includeScheduling: action.includeScheduling, includeMedia: action.includeMedia, onStep });
    send({ report });
  } finally { db.close(); }
}

process.parentPort.once('message', event => {
  try { run(event.data as AnkiPackageJob); }
  catch (error) { send({ error: (error as Error)?.message || 'failed' }); }
});
