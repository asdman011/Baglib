'use client';

import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { BookOpen, Undo2 } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { useToast } from '../ui/Toast';
import { LIBRARY_SERIES_CHANGED } from '../../libs/library-series';
import { offerTranscription } from '../../libs/lecture-transcribing';
import { openLecture } from '../../utils/lecture-navigation';
import type { AddPathsResult, FolderBrought, UndoAdded, WebSaved } from '../../../shared/add-material';
import type { OnlineAdded } from '../../../shared/online-lectures';
import type { ScanSaved } from '../../../shared/document-scan';
import type { BooksAdded } from '../../../shared/paper-books';
import { MATERIAL_ADDED_EVENT, openAddMaterial, type AddRequest } from './open';
import { counted, numberWord } from './words';
import type { TranslationKey } from '../../translations';

type Where = Pick<AddRequest, 'context' | 'onAdded'>;

/** KEY-843: everything the window does ends here: the material is brought, the library shows it, and one message says so with Undo. */
export function useAddWork() {
  const { t, lang, refreshBooks, refreshTags, openBookForReading, setViewMode } = useWorkspace();
  const { showToast, updateToast, dismissToast } = useToast();
  const job = useRef(0);
  const addPathsAgain = useRef<(paths: string[], where: Where & { folder?: boolean; anyway?: boolean }) => Promise<void>>(async () => {});
  const undoIcon = useMemo(() => <Undo2 className="size-4.5" aria-hidden="true" />, []);

  const shown = useCallback(async () => {
    await refreshBooks();
    await refreshTags();
    window.dispatchEvent(new Event(MATERIAL_ADDED_EVENT));
    window.dispatchEvent(new Event(LIBRARY_SERIES_CHANGED));
  }, [refreshBooks, refreshTags]);

  const undo = useCallback((what: UndoAdded, after?: () => void) => async () => {
    await window.electronAPI.addMaterial.undo(what);
    await shown();
    after?.();
    showToast({ message: t('addUndone'), type: 'success', duration: 3000 });
  }, [shown, showToast, t]);

  const toPathway = useCallback(async (where: Where, workIds: string[], seriesId: string | null = null) => {
    if (where.context && (workIds.length || seriesId)) await window.electronAPI.addMaterial.toPathway({ workIds, seriesId, pathwayId: where.context.pathwayId, section: where.context.section });
  }, []);

  const open = useCallback(async (workId: string) => {
    const book = (await window.electronAPI.getAllBooks()).find((item: { id: string }) => item.id === workId);
    if (book) openBookForReading(book);
  }, [openBookForReading]);

  /** Files, or a folder that stays up to date. The window is closed by then: the message shows how far it is. */
  const addPaths = useCallback(async (paths: string[], where: Where & { folder?: boolean; anyway?: boolean } = {}) => {
    const api = window.electronAPI.addMaterial, jobId = `add-${Date.now()}-${++job.current}`;
    const name = where.folder ? paths[0].split(/[\\/]/u).filter(Boolean).at(-1) ?? paths[0] : '';
    const mark = where.folder ? 'folder' : 'files';
    let folderId: string | null = null, stopped = false;
    const stop = async () => { stopped = true; await api.cancel(jobId); };
    // A single file is there before a message about it could be read.
    const id = showToast({ message: t('addingStart'), type: 'default', duration: 0, wide: { mark: `${mark}-going`, detail: where.folder ? t('addFolderStays') : undefined, progress: 0 }, action: { label: t('addStop'), onClick: stop } });
    const listen = api.onProgress(progress => {
      if (progress.jobId !== jobId || !progress.total || stopped) return;
      const what = counted(t, lang, 'Items', progress.total);
      updateToast(id, {
        message: where.folder ? t('addingFolder', { what, name }) : t('addingFiles', { what }),
        wide: { mark: `${mark}-going`, detail: <>{where.folder && <>{t('addFolderStays')}{' '}</>}<span className="tabular-nums">{t('addingProgress', { done: numberWord(lang, progress.done), total: numberWord(lang, progress.total) })}</span></>, progress: progress.done / progress.total },
      });
    });
    let result: AddPathsResult;
    try { result = await api.paths({ jobId, paths, keepUpToDate: where.folder, anyway: where.anyway, pathwayId: where.context?.pathwayId, section: where.context?.section }); }
    catch (error) {
      console.error('[add-material]', error);
      dismissToast(id);
      showToast({ message: String(error).includes('No handler registered') ? t('addNeedsRestart') : t('addFailed'), type: 'danger', duration: 8000, wide: { mark: 'failed' } });
      return;
    } finally { listen(); }
    dismissToast(id);
    if (result.added.length || where.context) await shown();
    folderId = result.folder?.id ?? null;
    const { added, alreadyHere, failed, media } = result;
    if (media) void window.electronAPI.lectures.list().then(lectures => offerTranscription(lectures.filter((lecture: { id: string }) => added.includes(lecture.id)))).catch(() => {});
    if (added.length || alreadyHere.length) where.onAdded?.({ workIds: added });
    const what = counted(t, lang, media ? 'Items' : 'Books', added.length);
    const notes = [
      failed.length === 1 ? t('addedFailedOne', { name: failed[0].name }) : failed.length ? t('addedFailedMany', { count: numberWord(lang, failed.length), name: failed[0].name }) : '',
      alreadyHere.length && !where.folder ? alreadyHere.length === 1 ? t('addedHereOne') : t('addedHereMany', { count: numberWord(lang, alreadyHere.length) }) : '',
      where.folder && folderId ? t('addFolderStays') : '',
    ].filter(Boolean).join(' ');
    if (!added.length && !alreadyHere.length && !failed.length && !folderId) { if (!result.cancelled) showToast({ message: t('addNothingFound'), type: 'warning', duration: 7000, wide: { mark: 'none' } }); return; }
    // ADD-03: when only file(s) already in the library were chosen, name the book and offer to open it.
    if (!added.length && !failed.length && !folderId && !where.folder && alreadyHere.length > 0) {
      if (alreadyHere.length === 1) {
        const existing = result.alreadyHereWorks?.[0];
        const fallbackTitle = alreadyHere[0].split(/[\\/]/u).pop()?.replace(/\.[^/.]+$/u, '') || alreadyHere[0];
        const title = existing?.title || fallbackTitle;
        showToast({
          message: t('addedAlreadyOneTitle'),
          type: 'success',
          duration: 12000,
          action: { label: t('addAnyway'), onClick: () => addPathsAgain.current(alreadyHere, { ...where, anyway: true }) },
          wide: {
            mark,
            detail: <bdi>{title}</bdi>,
            second: existing?.workId ? { label: t('addOpen'), icon: <BookOpen className="size-4.5" aria-hidden="true" />, onClick: () => open(existing.workId!) } : undefined,
          },
        });
        return;
      }
      const pluralKey = `addedAlreadyMany_${new Intl.PluralRules(lang).select(alreadyHere.length)}` as TranslationKey;
      showToast({
        message: t(pluralKey, { count: numberWord(lang, alreadyHere.length) }),
        type: 'warning',
        duration: 12000,
        action: { label: t('addAllAnyway'), onClick: () => addPathsAgain.current(alreadyHere, { ...where, anyway: true }) },
        wide: { mark },
      });
      return;
    }
    showToast({
      message: where.folder && folderId ? added.length ? t('addedFolder', { what, name }) : t('addedFolderNone', { name }) : added.length ? t('addedMany', { what }) : t('addedNone'),
      type: added.length || folderId ? 'success' : 'warning', duration: 12000,
      action: added.length || folderId ? { label: t('addUndo'), icon: undoIcon, onClick: undo({ workIds: added, folderId }, () => where.onAdded?.({ workIds: [] })) } : undefined,
      wide: {
        mark, detail: notes || undefined,
        link: folderId ? { label: t('addTurnOff'), onClick: async () => { await api.stopFolder(folderId!); showToast({ message: t('addFolderOff', { name }), type: 'default', duration: 5000 }); } }
          : alreadyHere.length ? { label: t(alreadyHere.length === 1 ? 'addAnyway' : 'addAllAnyway'), onClick: () => addPathsAgain.current(alreadyHere, { ...where, anyway: true }) } : undefined,
      },
    });
  }, [dismissToast, lang, open, showToast, shown, t, undo, undoIcon, updateToast]);
  useEffect(() => { addPathsAgain.current = addPaths; });

  /** After a page, a file or a found text was saved: it goes to the pathway too, and a message offers Undo and Open. */
  const saved = useCallback(async (work: WebSaved, where: Where = {}, quiet = false) => {
    await toPathway(where, [work.workId]);
    await shown();
    where.onAdded?.({ workIds: [work.workId] });
    if (quiet) return;
    showToast({
      message: t(work.fresh ? 'addSavedArticle' : 'addSavedHere'), type: 'success', duration: 10000,
      action: work.fresh ? { label: t('addUndo'), icon: undoIcon, onClick: undo({ workIds: [work.workId] }, () => where.onAdded?.({ workIds: [] })) } : undefined,
      wide: { mark: 'saved', detail: <bdi>{work.title}</bdi>, second: { label: t('addOpen'), icon: <BookOpen className="size-4.5" aria-hidden="true" />, onClick: () => open(work.workId) } },
    });
  }, [open, showToast, shown, t, toPathway, undo, undoIcon]);

  const savedPlaylist = useCallback(async (added: OnlineAdded, title: string, where: Where = {}) => {
    await toPathway(where, added.lectureIds, added.seriesId);
    await shown();
    where.onAdded?.({ workIds: added.lectureIds, seriesId: added.seriesId });
    showToast({
      message: t(added.seriesId ? 'addPlaylistAdded' : 'addVideoAdded'), type: 'success', duration: 12000,
      action: { label: t('addUndo'), icon: undoIcon, onClick: undo({ workIds: added.lectureIds, seriesId: added.seriesId }, () => where.onAdded?.({ workIds: [] })) },
      wide: {
        mark: 'playlist',
        detail: <><bdi>{title}</bdi>. {added.seriesId ? t('addPlaylistAddedHint', { what: counted(t, lang, 'Videos', added.lectureIds.length) }) : t('addVideoAddedHint')}{added.left > 0 && <> {t('lectureOnlineLeft', { count: numberWord(lang, added.left) })}</>}</>,
        second: added.lectureIds.length ? { label: t('addOpen'), onClick: () => { openLecture({ id: added.lectureIds[0], seconds: null }); setViewMode('lectures'); } } : undefined,
      },
    });
  }, [lang, setViewMode, showToast, shown, t, toPathway, undo, undoIcon]);

  /** A scanned document: in the library, or in the paper book it belongs to (KEY-787). */
  const savedScan = useCallback(async (scan: string, made: ScanSaved, where: Where = {}) => {
    await toPathway(where, [made.workId]);
    await shown();
    where.onAdded?.({ workIds: [made.workId] });
    showToast({
      message: t('scanSaved', { pages: counted(t, lang, 'Pages', made.pages) }), type: 'success', duration: 12000,
      action: { label: t('addUndo'), icon: undoIcon, onClick: async () => { await window.electronAPI.documentScan.undo(scan); await shown(); where.onAdded?.({ workIds: [] }); showToast({ message: t('scanUndone'), type: 'success', duration: 8000, action: { label: t('scanGoOn'), onClick: () => openAddMaterial({ view: 'scan', scan, context: where.context, onAdded: where.onAdded }) } }); } },
      wide: { mark: 'scan', detail: t('scanSavedHint'), second: { label: t('addOpen'), icon: <BookOpen className="size-4.5" aria-hidden="true" />, onClick: () => open(made.workId) } },
    });
  }, [lang, open, showToast, shown, t, toPathway, undoIcon]);

  /** Paper books from the list (KEY-854). Those that were digital only are joined with their paper copy. */
  const savedBooks = useCallback(async (list: string, added: BooksAdded, where: Where = {}) => {
    const all = [...added.workIds, ...added.joined];
    await toPathway(where, all);
    await shown();
    if (all.length) where.onAdded?.({ workIds: all });
    const notes = [
      added.failed.length === 1 ? t('booksFailedOne', { name: added.failed[0] }) : added.failed.length ? t('booksFailedMany', { number: numberWord(lang, added.failed.length), name: added.failed[0] }) : '',
      added.joined.length ? t('booksJoined') : '', added.digital ? t('booksCopiesComing') : '',
    ].filter(Boolean).join(' ');
    showToast({
      message: all.length ? t('addedMany', { what: counted(t, lang, 'Books', all.length) }) : t('addedNone'), type: all.length ? 'success' : 'warning', duration: 12000,
      action: all.length ? { label: t('addUndo'), icon: undoIcon, onClick: async () => { await window.electronAPI.bookScanner.undo(list, all); await shown(); where.onAdded?.({ workIds: [] }); showToast({ message: t('booksUndone'), type: 'success', duration: 8000, action: { label: t('scanGoOn'), onClick: () => openAddMaterial({ view: 'books', context: where.context, onAdded: where.onAdded }) } }); } } : undefined,
      wide: { mark: 'books', detail: notes || undefined },
    });
  }, [lang, showToast, shown, t, toPathway, undoIcon]);

  const copiesBrought = useCallback(async (books: { workId: string; title: string }[]) => {
    await shown();
    showToast({ message: books.length === 1 ? t('booksCopyCame') : t('booksCopiesCame', { what: counted(t, lang, 'Books', books.length) }), type: 'success', duration: 8000, wide: { mark: 'copies', detail: <bdi>{books.slice(0, 3).map(book => book.title).join(lang === 'ar' ? '، ' : ', ')}</bdi> } });
  }, [lang, showToast, shown, t]);

  const folderBrought = useCallback(async ({ folder, added }: FolderBrought) => {
    await shown();
    showToast({
      message: t('addFolderBrought', { name: folder.name, what: counted(t, lang, 'Items', added.length) }), type: 'default', duration: 8000,
      action: { label: t('addUndo'), icon: undoIcon, onClick: undo({ workIds: added }) }, wide: { mark: 'brought' },
    });
  }, [lang, showToast, shown, t, undo, undoIcon]);

  return useMemo(() => ({ addPaths, saved, savedPlaylist, savedScan, savedBooks, copiesBrought, folderBrought, undo, open, toPathway, shown }), [addPaths, saved, savedPlaylist, savedScan, savedBooks, copiesBrought, folderBrought, undo, open, toPathway, shown]);
}
export type AddWork = ReturnType<typeof useAddWork>;
