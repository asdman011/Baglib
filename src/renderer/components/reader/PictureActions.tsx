'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bookmark, Copy, Crop, FileImage, FlipHorizontal2, FlipVertical2, ImageDown, Link2, NotebookPen, RotateCcw, RotateCw, ScanText, Square, Trash2 } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { useToast } from '../ui/Toast';
import { Menu, type MenuItemProps } from '../ui/Menu';
import { Modal } from '../ui/Modal';
import { keepPicture } from '../../libs/note-pictures';
import { PICTURE_TYPES } from '../../../shared/note-pictures';
import { insertIntoCompanion, openCompanion } from '../../utils/companion-context';
import type { PictureEdit, SelectedPicture } from '../../../shared/reader-picture';

const ico = 'size-4';
const field = 'block w-full rounded-lg border border-subtle bg-canvas p-2 text-sm';
const action = 'inline-flex items-center gap-1.5 rounded-lg border border-subtle px-3 py-2 text-sm disabled:opacity-50 hover:bg-canvas';

async function asPng(blob: Blob): Promise<Blob> {
  if (blob.type === 'image/png') return blob;
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth || 800; canvas.height = image.naturalHeight || 600;
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('picture')), 'image/png'));
  } finally { URL.revokeObjectURL(url); }
}
const dataUrl = (blob: Blob): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error ?? new Error('picture'));
  reader.readAsDataURL(blob);
});
const escapeHtml = (text: string) => text.replace(/[&<>"]/gu, sign => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[sign]!));

export interface PictureActionsProps {
  open: { selected: SelectedPicture; at: { x: number; y: number } } | null;
  onClose: () => void;
  bookTitle: string;
  /** A BagLib link to the page. */
  pageLink: (page: number) => string;
  onBookmark: (page: number, label: string) => void;
  /** Absent where the file cannot be changed. */
  onRedact?: (selected: SelectedPicture) => void;
  onEdit?: (selected: SelectedPicture, edit: PictureEdit) => void;
  onLink?: (selected: SelectedPicture, link: { url?: string; target?: number }) => void;
  totalPages?: number;
}

/** KEY-508: what can be done with a picture of a book, as in Acrobat. */
export function PictureActions({ open, onClose, bookTitle, pageLink, onBookmark, onRedact, onEdit, onLink, totalPages = 0 }: PictureActionsProps) {
  const { t, lang } = useWorkspace();
  const { showToast } = useToast();
  const [linking, setLinking] = useState<SelectedPicture | null>(null);
  const [address, setAddress] = useState('');
  const [text, setText] = useState<{ value: string; busy: boolean; selected: SelectedPicture } | null>(null);
  const token = useRef(0);

  const done = useCallback((message: string) => showToast({ message }), [showToast]);
  const failed = useCallback(() => showToast({ message: t('readerPictureFailed'), type: 'danger' }), [showToast, t]);
  const attempt = useCallback(async (work: () => Promise<void>) => { try { await work(); } catch (error) { console.error('[reader-picture]', error); failed(); } }, [failed]);

  const copy = useCallback((selected: SelectedPicture) => attempt(async () => {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': await asPng(await selected.read()) })]);
    done(t('readerPictureCopied'));
  }), [attempt, done, t]);
  const copyFormatted = (selected: SelectedPicture) => attempt(async () => {
    const png = await asPng(await selected.read());
    const caption = `${bookTitle} · ${t('page')} ${selected.page}`;
    const html = `<figure><img src="${await dataUrl(png)}" alt="${escapeHtml(selected.alt || caption)}"><figcaption>${escapeHtml(selected.alt ? `${selected.alt} — ${caption}` : caption)}</figcaption></figure>`;
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png, 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([caption], { type: 'text/plain' }) })]);
    done(t('readerPictureCopied'));
  });
  const save = (selected: SelectedPicture) => attempt(async () => {
    const blob = await selected.read();
    const kept = PICTURE_TYPES[blob.type] ? blob : await asPng(blob);
    const saved = await window.electronAPI.saveReaderPicture({ bytes: new Uint8Array(await kept.arrayBuffer()), type: kept.type, name: `${bookTitle} - ${selected.page}` });
    if (saved) done(t('readerPictureSaved'));
  });
  const toNote = (selected: SelectedPicture) => attempt(async () => {
    const blob = await selected.read();
    const kept = PICTURE_TYPES[blob.type] ? blob : await asPng(blob);
    const markdown = await keepPicture(new File([kept], 'picture', { type: kept.type }));
    openCompanion();
    setTimeout(() => insertIntoCompanion(`\n${markdown}\n\n${pageLink(selected.page)}\n`), 350);
  });
  const recognize = (selected: SelectedPicture) => attempt(async () => {
    const own = ++token.current;
    setText({ value: '', busy: true, selected });
    try {
      const png = await asPng(await selected.read());
      const result = await window.electronAPI.ocrRecognizePage({ imageBufferOrBase64: (await dataUrl(png)).replace(/^data:[^,]*,/u, ''), pageNumber: selected.page, language: 'auto' });
      if (token.current === own) setText({ value: String(result?.text ?? '').trim(), busy: false, selected });
    } catch (error) { if (token.current === own) setText(null); throw error; }
  });

  useEffect(() => {
    const onCopy = (event: Event) => void copy((event as CustomEvent<SelectedPicture>).detail);
    window.addEventListener('baglib:copy-picture', onCopy);
    return () => window.removeEventListener('baglib:copy-picture', onCopy);
  }, [copy]);

  const selected = open?.selected;
  const locked = t('readerPictureNotInEpub');
  const items: MenuItemProps[] = selected ? [
    { id: 'picture-copy', label: t('readerPictureCopy'), icon: <Copy className={ico} />, shortcut: 'Ctrl+C', onClick: () => copy(selected) },
    { id: 'picture-copy-formatted', label: t('readerPictureCopyFormatted'), icon: <Copy className={ico} />, onClick: () => copyFormatted(selected) },
    { id: 'picture-save', label: t('readerPictureSave'), icon: <ImageDown className={ico} />, onClick: () => save(selected) },
    { id: 'picture-note', label: t('readerPictureNote'), icon: <NotebookPen className={ico} />, onClick: () => toNote(selected) },
    { id: 'picture-bookmark', label: t('readerPictureBookmark'), icon: <Bookmark className={ico} />, onClick: () => onBookmark(selected.page, selected.alt || t('readerPictureBookmarkLabel', { page: selected.page })) },
    {
      id: 'picture-edit', label: t('readerPictureEdit'), icon: <Crop className={ico} />, disabled: !onEdit, disabledReason: onEdit ? undefined : locked,
      children: onEdit ? [
        { id: 'picture-replace', label: t('readerPictureReplace'), icon: <FileImage className={ico} />, onClick: () => onEdit(selected, 'replace') },
        { id: 'picture-rotate-right', label: t('readerPictureRotateRight'), icon: <RotateCw className={ico} />, onClick: () => onEdit(selected, 'rotate-right') },
        { id: 'picture-rotate-left', label: t('readerPictureRotateLeft'), icon: <RotateCcw className={ico} />, onClick: () => onEdit(selected, 'rotate-left') },
        { id: 'picture-flip-horizontal', label: t('readerPictureFlipHorizontal'), icon: <FlipHorizontal2 className={ico} />, onClick: () => onEdit(selected, 'flip-horizontal') },
        { id: 'picture-flip-vertical', label: t('readerPictureFlipVertical'), icon: <FlipVertical2 className={ico} />, onClick: () => onEdit(selected, 'flip-vertical') },
        { id: 'picture-delete', label: t('readerPictureDelete'), icon: <Trash2 className={ico} />, danger: true, onClick: () => onEdit(selected, 'delete') },
      ] : undefined,
    },
    { id: 'picture-link', label: t('readerPictureLink'), icon: <Link2 className={ico} />, onClick: () => { setAddress(''); setLinking(selected); } },
    { id: 'picture-redact', label: t('readerPictureRedact'), icon: <Square className={ico} />, danger: Boolean(onRedact), disabled: !onRedact, disabledReason: onRedact ? undefined : locked, onClick: () => onRedact?.(selected) },
    { id: 'picture-ocr', label: t('readerPictureOcr'), icon: <ScanText className={ico} />, onClick: () => recognize(selected) },
  ] : [];

  const target = Number(address.trim().replace(/[٠-٩]/gu, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit))));
  const toPage = Number.isInteger(target) && target >= 1 && target <= totalPages;
  const toWeb = /^https?:\/\/[^\s]+$/iu.test(address.trim());
  return <>
    <Menu portal anchor={open?.at ?? null} items={items} onClose={onClose} />
    {linking && <Modal open onClose={() => setLinking(null)} title={t('readerPictureLink')} size="md">
      <div className="space-y-3" data-picture-link-dialog>
        <div className="space-y-2">
          <p className="text-xs leading-relaxed text-muted">{t('readerPictureLinkCopyHint')}</p>
          <button type="button" data-picture-link-copy className={action} onClick={() => void attempt(async () => { await navigator.clipboard.writeText(pageLink(linking.page)); setLinking(null); done(t('readerPictureLinkCopied')); })}><Copy className={ico} />{t('readerPictureLinkCopy')}</button>
        </div>
        <form className="space-y-2 border-t border-subtle pt-3" onSubmit={event => { event.preventDefault(); if (!onLink || !(toPage || toWeb)) return; onLink(linking, toWeb ? { url: address.trim() } : { target }); setLinking(null); }}>
          <label className="block space-y-1 text-sm"><span>{t('readerPictureLinkTo')}</span><input dir="auto" data-picture-link-address value={address} disabled={!onLink} onChange={event => setAddress(event.target.value)} placeholder="https://" className={field} /></label>
          {!onLink && <p className="text-xs text-muted">{locked}</p>}
          <button type="submit" data-picture-link-add className={action} disabled={!onLink || !(toPage || toWeb)}><Link2 className={ico} />{t('readerPictureLinkAdd')}</button>
        </form>
      </div>
    </Modal>}
    {text && <Modal open onClose={() => { token.current++; setText(null); }} title={t('readerPictureOcr')} size="lg">
      <div className="space-y-3" data-picture-ocr={text.busy ? 'busy' : 'done'}>
        {text.busy ? <p role="status" className="text-sm text-muted">{t('readerPictureOcrBusy')}</p>
          : <textarea dir="auto" lang={lang} rows={10} data-picture-ocr-text value={text.value} placeholder={t('readerPictureOcrEmpty')} onChange={event => setText({ ...text, value: event.target.value })} className={`${field} leading-loose`} />}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={action} disabled={text.busy || !text.value} onClick={() => void attempt(async () => { await navigator.clipboard.writeText(text.value); done(t('readerPictureTextCopied')); })}><Copy className={ico} />{t('readerPictureTextCopy')}</button>
          <button type="button" className={action} disabled={text.busy || !text.value} onClick={() => { const { value, selected: from } = text; setText(null); openCompanion(); setTimeout(() => insertIntoCompanion(`\n> ${value.split('\n').join('\n> ')}\n\n${pageLink(from.page)}\n`), 350); }}><NotebookPen className={ico} />{t('readerPictureNote')}</button>
        </div>
      </div>
    </Modal>}
  </>;
}
