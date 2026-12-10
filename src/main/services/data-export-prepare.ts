import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { EXPORT_CATEGORIES } from '../../shared/material-save';
import type { DataExportProgress, DataExportWarning } from '../../shared/data-export';
import type { MaterialSaveService } from './material-save';
import { isSignedPdf } from './pdf-editor/signed';

export interface PreparedBookFiles {
  /** Original file path (lower-cased) → a copy that holds every BagLib mark. */
  files: Record<string, string>;
  warnings: DataExportWarning[];
}

/**
 * KEY-605: before "Export my data" copies book files, every PDF whose newest marks are not yet written into it gets a
 * copy with all of its marks, written into `folder`. The working files are not changed, so "Manual only" saving is
 * respected. Signed PDFs keep their signature: they are exported as they are, with a warning.
 */
export async function prepareMarkedPdfCopies(input: {
  service: MaterialSaveService;
  folder: string;
  runTask: <T>(action: () => Promise<T>) => Promise<T>;
  signal?: AbortSignal;
  progress?: (progress: DataExportProgress) => void;
}): Promise<PreparedBookFiles> {
  const { service, folder, runTask, signal, progress } = input;
  const result: PreparedBookFiles = { files: {}, warnings: [] };
  const pending = service.worksWithUnsavedMarks();
  if (!pending.length) return result;
  await mkdir(folder, { recursive: true });
  let done = 0;
  for (const item of pending) {
    if (signal?.aborted) throw new Error('cancelled');
    progress?.({ stage: 'preparing', item: path.basename(item.path), bytesDone: done, bytesTotal: pending.length, itemsDone: done, itemsTotal: pending.length });
    done += 1;
    if (await isSignedPdf(item.path)) {
      result.warnings.push({ code: 'marks-not-in-file-signed', message: 'This PDF is digitally signed, so its newest marks were not written into the exported copy. They are in the highlights folder.', workId: item.workId, path: path.basename(item.path) });
      continue;
    }
    const destination = path.join(folder, `${item.workId}.pdf`);
    try {
      await runTask(() => service.exportCopy(item.workId, { categories: [...EXPORT_CATEGORIES] }, destination));
      result.files[item.path.toLowerCase()] = destination;
    } catch {
      result.warnings.push({ code: 'marks-not-in-file-failed', message: 'The newest marks could not be written into the exported copy of this PDF. They are in the highlights folder.', workId: item.workId, path: path.basename(item.path) });
    }
  }
  return result;
}
