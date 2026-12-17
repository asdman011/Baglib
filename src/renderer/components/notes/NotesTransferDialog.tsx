'use client';
/**
 * KEY-345: one Export and one Import for the Notes tab, acting on where the user is.
 * Export writes exactly the notes the current folder and filters show — as a folder tree mirroring the Notes tab
 * (Markdown) or as one file (Word, CSV, LaTeX). Import reads any Markdown, an Obsidian vault, a Word document or
 * BagLib's CSV, shows how many notes it found, and attaches them to the open folder.
 */
import React, { useEffect, useState } from 'react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import type { TranslationKey } from '../../translations';
import { HAFS_SURAH_AYAH_COUNTS } from '../../../shared/quran-wird';

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;

/** The study target that stands for a Notes folder, so imported notes land in it; null where none exists. */
export function folderTarget(folder: string | null): string | null {
  if (!folder) return null;
  const [root, id] = folder.split('/');
  if (root === 'quran' && id) { const surah = Number(id); const last = HAFS_SURAH_AYAH_COUNTS[surah - 1]; return last ? `quran:hafs:${surah}:1-${last}` : null; }
  if (root === 'library' && id) return `book:${id}`;
  if (root === 'poetry' && id) return `poetry:ashaar:${id}:0:0`;
  if (root === 'lectures' && id) return `media:${id}:0`;
  return null;
}

/** KEY-736: the result of an export, with the canvases printed beside it. */
export type CanvasPages = { canvases?: number; canvasesFailed?: number };
const CANVAS_CHOICE_KEY = 'notes.export.canvas.v1';
export const savedCanvasChoice = (): boolean => { try { return localStorage.getItem(CANVAS_CHOICE_KEY) === '1'; } catch { return false; } };
const keepCanvasChoice = (value: boolean) => { try { localStorage.setItem(CANVAS_CHOICE_KEY, value ? '1' : '0'); } catch {} };

/** KEY-736: how many of these notes have a canvas, read when `open`. */
export function useCanvasNotes(ids: string[] | null, open: boolean): number {
  const [count, setCount] = useState(0);
  const key = open && ids ? ids.join('\n') : '';
  useEffect(() => {
    if (!key) { setCount(0); return; }
    let live = true;
    const wanted = key.split('\n');
    void window.electronAPI?.studyNotes?.canvas?.ids?.()
      .then(found => { if (live) { const have = new Set(found); setCount(wanted.filter(id => have.has(id)).length); } })
      .catch(() => { if (live) setCount(0); });
    return () => { live = false; };
  }, [key]);
  return count;
}

/** KEY-736: "Also export the canvas as a PDF page", shown only when a chosen note has a canvas. */
export function CanvasExportOption({ count, checked, onChange, t }: { count: number; checked: boolean; onChange: (value: boolean) => void; t: Translate }) {
  if (!count) return null;
  return <label className="flex items-start gap-2" data-notes-export-canvas={count}>
    <input type="checkbox" className="mt-1" checked={checked} onChange={event => { keepCanvasChoice(event.target.checked); onChange(event.target.checked); }} />
    <span>{t('notesExportCanvas')}<span className="block text-xs text-muted">{t('notesExportCanvasHint', { count })}</span></span>
  </label>;
}

/** KEY-736: the line under an export that says how many canvases became PDF pages. */
export function CanvasPagesNote({ result, t }: { result: CanvasPages; t: Translate }) {
  if (!result.canvases && !result.canvasesFailed) return null;
  return <span className="block" data-notes-canvas-exported={result.canvases ?? 0}>
    {result.canvases ? t('notesCanvasExported', { count: result.canvases }) : null}
    {result.canvasesFailed ? <> {t('notesCanvasFailed', { count: result.canvasesFailed })}</> : null}
  </span>;
}

export function NotesExportDialog({ open, onClose, t, lang, folderTitle, ids, folders, onDone, onWord }: {
  open: boolean; onClose: () => void; t: Translate; lang: 'ar' | 'en'; folderTitle: string; ids: string[];
  /** Folder names for each note (relative to the open folder), for the folder-tree layout. */
  folders: Record<string, string[]>;
  onDone: (result: { folder: string; count: number } & CanvasPages) => void;
  onWord: (canvas: boolean) => void;
}) {
  const [layout, setLayout] = useState<'folders' | 'file'>('folders');
  const [format, setFormat] = useState<'word' | 'csv' | 'latex'>('word');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const canvasCount = useCanvasNotes(ids, open);
  const [canvas, setCanvas] = useState(savedCanvasChoice);
  const go = async () => {
    setBusy(true); setFailed(false);
    try {
      const pages = canvas && canvasCount ? lang : undefined;
      if (layout === 'file' && format === 'word') { onWord(Boolean(pages)); onClose(); return; }
      const result = layout === 'folders' ? await window.electronAPI.studyNotes.exportFolders(ids, folders, pages) : await window.electronAPI.studyNotes.exportOpenFormat(ids, format as 'csv' | 'latex', pages);
      if (result) { onDone(result); onClose(); }
    } catch { setFailed(true); } finally { setBusy(false); }
  };
  return <Modal open={open} onClose={() => { if (!busy) onClose(); }} title={t('notesExport')}>
    <div className="space-y-4 p-4 text-sm leading-relaxed" data-notes-export-dialog>
      <p data-notes-export-scope>{t('notesExportScope', { count: ids.length, folder: folderTitle })}</p>
      <fieldset className="space-y-2">
        <label className="flex items-center gap-2"><input type="radio" name="notes-layout" data-notes-export-layout="folders" checked={layout === 'folders'} onChange={() => setLayout('folders')} />{t('notesExportFolders')}</label>
        <label className="flex items-center gap-2"><input type="radio" name="notes-layout" data-notes-export-layout="file" checked={layout === 'file'} onChange={() => setLayout('file')} />{t('notesExportOneFile')}</label>
      </fieldset>
      {layout === 'file' && <label className="flex flex-col gap-2">{t('notesExportFormat')}
        <select data-notes-export-format value={format} onChange={event => setFormat(event.target.value as typeof format)} className="rounded-lg border border-subtle bg-surface p-2 text-start">
          <option value="word">Word (.docx)</option><option value="csv">{t('notesFormatCsv')}</option><option value="latex">{t('notesFormatLatex')}</option>
        </select></label>}
      <CanvasExportOption count={canvasCount} checked={canvas} onChange={setCanvas} t={t} />
      {failed && <p role="alert" className="text-danger">{t('studyActionFailed')}</p>}
      <Button variant="primary" disabled={busy || !ids.length} onClick={() => void go()} data-notes-export-go>{t('wordExportGo')}</Button>
    </div>
  </Modal>;
}

export function NotesImportDialog({ open, onClose, t, folder, folderTitle, onDone }: {
  open: boolean; onClose: () => void; t: Translate; folder: string | null; folderTitle: string; onDone: (count: number) => void;
}) {
  const [found, setFound] = useState<{ token: string; count: number; titles: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const target = folderTarget(folder);
  const close = () => { if (busy) return; setFound(null); setFailed(false); onClose(); };
  const prepare = async (kind: 'markdown' | 'folder' | 'docx' | 'csv') => {
    setBusy(true); setFailed(false);
    try { setFound(await window.electronAPI.studyNotes.importPrepare(kind)); } catch { setFailed(true); } finally { setBusy(false); }
  };
  const commit = async () => {
    if (!found) return;
    setBusy(true); setFailed(false);
    try {
      const result = await window.electronAPI.studyNotes.importCommit(found.token, target ? { target, label: folderTitle } : undefined);
      window.dispatchEvent(new CustomEvent('baglib:notes-changed'));
      onDone(result.count); setFound(null); onClose();
    } catch { setFailed(true); } finally { setBusy(false); }
  };
  /** BagLib's own Markdown keeps each note's links and sources, so it is read as it was written (2026-12-03). */
  const importBaglib = async () => {
    setBusy(true); setFailed(false);
    try {
      const result = await window.electronAPI.studyNotes.importMarkdown();
      if (result) { onDone(result.count); onClose(); }
    } catch { setFailed(true); } finally { setBusy(false); }
  };
  const sources = [['markdown', 'notesImportMarkdownAny'], ['folder', 'notesImportObsidian'], ['docx', 'notesImportWord'], ['csv', 'notesImportCsv']] as const;
  return <Modal open={open} onClose={close} title={t('notesImport')}>
    <div className="space-y-4 p-4 text-sm leading-relaxed" data-notes-import-dialog>
      {!found ? <div className="grid grid-cols-2 gap-2">{sources.map(([kind, label]) => <Button key={kind} variant="secondary" disabled={busy} data-notes-import-kind={kind} onClick={() => void prepare(kind)}>{t(label)}</Button>)}
        <Button variant="secondary" disabled={busy} data-notes-import-kind="baglib" data-notes-import-markdown onClick={() => void importBaglib()}>{t('notesImportMarkdown')}</Button></div>
        : <>
          <p data-notes-import-found>{t('notesImportFound', { count: found.count })}</p>
          {found.titles.length > 0 && <ul className="list-disc ps-5 text-muted">{found.titles.map((title, index) => <li key={index} dir="auto" className="truncate">{title}</li>)}</ul>}
          {target && <p className="text-xs text-muted" data-notes-import-attach>{t('notesImportAttach', { folder: folderTitle })}</p>}
          <div className="flex gap-2">
            <Button variant="primary" disabled={busy || !found.count} onClick={() => void commit()} data-notes-import-go>{t('notesImportConfirm', { count: found.count })}</Button>
            <Button variant="ghost" disabled={busy} onClick={() => setFound(null)}>{t('bayanBack')}</Button>
          </div>
        </>}
      {failed && <p role="alert" className="text-danger">{t('studyActionFailed')}</p>}
    </div>
  </Modal>;
}
