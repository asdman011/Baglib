import { utilityProcess } from 'electron';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getDatabasePath } from '../../database/connection';
import { CARD_MEDIA_DIR } from '../card-media';
import { confirmedQuitCleanup } from '../quit-cleanup';
import type { AnkiExportReport } from './apkg-export';
import type { AnkiImportReport } from './apkg-import';
import { ANKI_CANCELLED, type AnkiPackageJob, type AnkiPackageMessage } from './package-job';
import type { AnkiPackageProgress } from '../../../shared/anki-package';

let running: { cancel: () => void } | null = null;
let last: Promise<unknown> = Promise.resolve();

export function cancelAnkiPackage(): boolean { running?.cancel(); return running !== null; }
confirmedQuitCleanup.registerDrain(async () => { running?.cancel(); await last; });

type Report<Kind> = Kind extends 'import' ? AnkiImportReport : AnkiExportReport;

/** One at a time: two imports would wait on each other's lock. */
export function runAnkiPackage<Action extends AnkiPackageJob['action']>(filePath: string, action: Action, onProgress: (progress: AnkiPackageProgress) => void): Promise<Report<Action['kind']>> {
  if (running) return Promise.reject(new Error('busy'));
  const cancelFile = path.join(os.tmpdir(), `baglib-anki-${randomUUID()}.cancel`);
  const database = getDatabasePath();
  const job: AnkiPackageJob = { database, media: path.join(path.dirname(database), CARD_MEDIA_DIR), cancelFile, filePath, action };
  const ended = new Promise<Report<Action['kind']>>((resolve, reject) => {
    const child = utilityProcess.fork(path.join(__dirname, 'anki-package-worker.js'), [], { serviceName: 'Baglib Anki package', stdio: 'ignore', execArgv: ['--max-old-space-size=4096'] });
    let answer: AnkiPackageMessage | null = null, cancelled = false, reading = true;
    const cancel = () => {
      cancelled = true;
      try { fs.writeFileSync(cancelFile, ''); } catch { /* the process is ended below */ }
      // Unpacking cannot be asked to stop, and has written nothing yet.
      if (action.kind === 'import') setTimeout(() => { if (reading) child.kill(); }, 1000);
    };
    running = { cancel };
    child.once('spawn', () => child.postMessage(job));
    child.on('message', (message: AnkiPackageMessage) => {
      if ('progress' in message) {
        if (message.progress.stage !== 'reading') reading = false;
        if (!cancelled) onProgress(message.progress);
        return;
      }
      answer = message;
      child.kill();
    });
    child.once('exit', () => {
      running = null;
      try { fs.rmSync(cancelFile, { force: true }); } catch { /* the system clears its temporary folder */ }
      if (answer && 'report' in answer) resolve(answer.report as Report<Action['kind']>);
      else reject(new Error(answer && 'error' in answer ? answer.error : cancelled ? ANKI_CANCELLED : 'failed'));
    });
  });
  last = ended.catch(() => undefined);
  return ended;
}
