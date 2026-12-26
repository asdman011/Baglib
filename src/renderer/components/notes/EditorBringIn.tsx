'use client';

import React, { useEffect, useState } from 'react';
import { Modal } from '../ui';
import { Button } from '../ui/Button';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { quickNoteFrame } from '../../libs/quick-note-frame';
import { noteMarkdownHash } from '../../../shared/study-notes';
import type { NoteBlock } from '../../../shared/note-rich';
import type { ManuscriptDocument } from '../../../shared/manuscripts';

interface Item { id: string; title: string; settings: unknown; chapters: ManuscriptDocument[]; blank: number; here: number }

/** A chapter that has only its title: nothing written on its page and nothing on its canvas. */
export function isBlankDocument(snapshot: string): boolean {
  try {
    const root = (JSON.parse(snapshot) as { blocks?: NoteBlock }).blocks;
    const words = (block: NoteBlock): boolean => {
      if (block.flavour === 'affine:surface') return Boolean(Object.keys((block.props?.elements as object | undefined) ?? {}).length || block.children?.length);
      if (block.flavour === 'affine:paragraph' || block.flavour === 'affine:list') {
        const delta = (block.props?.text as { delta?: { insert?: string }[] } | undefined)?.delta ?? [];
        if (delta.some(part => part.insert?.trim())) return true;
      } else if (block.flavour !== 'affine:page' && block.flavour !== 'affine:note') return true;
      return (block.children ?? []).some(words);
    };
    return root ? !words(root) : false;
  } catch { return false; }
}

/**
 * KEY-836: copies what was written in the Editor into Notes: one note for each chapter, in a folder with the name of its
 * document when it has several. What is in the Editor stays there. A chapter keeps its id, so it is never copied twice.
 */
export function EditorBringIn({ open, onClose, onDone, folders }: { open: boolean; onClose: () => void; onDone: () => void; folders: { create: (name: string, parent: string | null) => string; file: (note: string, folder: string, filed: boolean) => unknown } }) {
  const { t } = useThemeLanguage();
  const [items, setItems] = useState<Item[] | null>(null);
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ made: number; failed: string[] } | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    setItems(null); setResult(null); setLeft(new Set());
    void (async () => {
      const [manuscripts, notes] = await Promise.all([window.electronAPI.manuscripts.list(), window.electronAPI.studyNotes.list()]);
      const have = new Set(notes.map(note => note.id));
      const found = await Promise.all(manuscripts.map(async manuscript => {
        const documents = [...await window.electronAPI.manuscripts.documents(manuscript.id)].sort((a, b) => a.position - b.position);
        const written = documents.filter(document => !isBlankDocument(document.snapshot));
        let settings: unknown;
        try { settings = JSON.parse(manuscript.settings_json); } catch { settings = undefined; }
        return { id: manuscript.id, title: manuscript.title, settings, chapters: written.filter(document => !have.has(document.id)), blank: documents.length - written.length, here: written.filter(document => have.has(document.id)).length };
      }));
      if (live) setItems(found);
    })().catch(() => { if (live) { setItems([]); setResult({ made: 0, failed: [t('studyActionFailed')] }); } });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const chosen = (items ?? []).filter(item => item.chapters.length && !left.has(item.id));
  const bring = async () => {
    setBusy(true);
    const failed: string[] = []; let made = 0;
    for (const item of chosen) {
      const folder = item.chapters.length + item.here > 1 ? folders.create(item.title, null) : null;
      for (const chapter of item.chapters) {
        const title = (item.chapters.length + item.here > 1 ? chapter.title : item.title.trim() || chapter.title).trim();
        try {
          const [read] = await quickNoteFrame.readDocuments([{ snapshot: chapter.snapshot, mode: chapter.primary_mode, settings: item.settings }]);
          // A note always has a text: one that is only drawn has its name.
          const content = read.markdown.trim() ? read.markdown : title || '—';
          const saved = await window.electronAPI.studyNotes.save({ id: chapter.id, title: title.slice(0, 300), content, aliases: [], tags: [], expectedRevision: 0 });
          await window.electronAPI.studyNotes.canvas!.save(saved.id, { snapshot: read.snapshot, mode: chapter.primary_mode, markdownHash: noteMarkdownHash(saved.content) });
          if (folder) await folders.file(saved.id, folder, true);
          made++;
        } catch (error) { console.error('[baglib/editor-bring-in]', error); failed.push(title); }
      }
    }
    window.dispatchEvent(new CustomEvent('baglib:notes-changed'));
    setBusy(false);
    setResult({ made, failed });
    onDone();
  };
  return (
    <Modal open={open} onClose={() => { if (!busy) onClose(); }} title={t('editorBringIn')} size="md">
      <div data-editor-bring-in className="space-y-3 text-sm">
        <p className="leading-loose text-muted">{t('editorBringInHint')}</p>
        {result ? <>
          <p role="status" data-editor-brought={result.made}>{t('editorBringInDone', { count: result.made })}</p>
          {result.failed.length > 0 && <p role="alert" className="text-danger">{t('editorBringInFailed')} <bdi>{result.failed.join(' · ')}</bdi></p>}
        </> : !items ? <p role="status" className="py-6 text-center text-muted">{t('loading')}</p>
          : !items.length ? <p className="py-6 text-center text-muted">{t('editorBringInNone')}</p>
          : <ul className="max-h-[45vh] space-y-1 overflow-y-auto">
            {items.map(item => <li key={item.id}><label data-editor-document={item.id} className={`flex items-start gap-3 rounded-lg px-3 py-2 ${item.chapters.length ? 'hover:bg-text/6' : 'text-muted'}`}>
              <input type="checkbox" className="mt-1.5" disabled={!item.chapters.length || busy} checked={item.chapters.length > 0 && !left.has(item.id)} onChange={() => setLeft(now => { const next = new Set(now); if (!next.delete(item.id)) next.add(item.id); return next; })} />
              <span className="min-w-0">
                <span dir="auto" className="block truncate font-semibold">{item.title}</span>
                <span className="block text-xs leading-relaxed text-muted">{[
                  item.chapters.length ? t('editorBringInChapters', { count: item.chapters.length }) : '',
                  item.here ? t('editorBringInHere', { count: item.here }) : '',
                  item.blank ? t('editorBringInBlank', { count: item.blank }) : '',
                ].filter(Boolean).join(' · ')}</span>
              </span>
            </label></li>)}
          </ul>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" disabled={busy} onClick={onClose}>{t(result ? 'close' : 'cancel')}</Button>
          {!result && <Button variant="primary" size="sm" data-editor-bring-in-start loading={busy} disabled={busy || !chosen.length} onClick={() => void bring()}>{t('editorBringInStart')}</Button>}
        </div>
      </div>
    </Modal>
  );
}
