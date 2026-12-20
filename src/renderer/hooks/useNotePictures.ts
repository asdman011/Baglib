'use client';

import { useCallback } from 'react';
import { useThemeLanguage } from '../components/context/WorkspaceContext';
import { useToastOptional } from '../components/ui/Toast';
import { keepPicture, keptPictures } from '../libs/note-pictures';

/** Picture files for a note being written: what cannot be kept is said at once (KEY-506). */
export function useNotePictures() {
  const { t } = useThemeLanguage();
  const toast = useToastOptional();
  const sift = useCallback((files: Iterable<File>): File[] => {
    const { pictures, refused } = keptPictures(files);
    if (refused) toast?.showToast({ message: t(refused === 'size' ? 'notePictureTooLarge' : 'noteFilesNotKept'), type: 'warning', duration: 8000 });
    return pictures;
  }, [t, toast]);
  const failed = useCallback(() => { toast?.showToast({ message: t('notePictureFailed'), type: 'danger', duration: 8000 }); }, [t, toast]);
  /** Keeps the pictures; gives the Markdown that names them, each on a line of its own. */
  const asMarkdown = useCallback(async (files: Iterable<File>): Promise<string> => {
    const texts: string[] = [];
    for (const file of sift(files)) { try { texts.push(await keepPicture(file)); } catch { failed(); } }
    return texts.join('\n\n');
  }, [sift, failed]);
  return { sift, asMarkdown, failed };
}
