'use client';

import React, { useRef } from 'react';
import { ImagePlus } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { PICTURE_TYPES } from '../../../shared/note-pictures';

/** Chooses picture files for a note (KEY-506). */
export function NotePictureButton({ onFiles, labelled = false, className = '' }: { onFiles: (files: File[]) => void; labelled?: boolean; className?: string }) {
  const { t } = useThemeLanguage();
  const input = useRef<HTMLInputElement>(null);
  return <>
    <button type="button" data-note-add-picture title={t('noteAddPicture')} aria-label={t('noteAddPicture')} className={className} onMouseDown={event => event.preventDefault()} onClick={() => input.current?.click()}>
      <ImagePlus size={14} aria-hidden />{labelled && <span>{t('noteAddPicture')}</span>}
    </button>
    <input ref={input} type="file" multiple hidden data-note-picture-input accept={Object.keys(PICTURE_TYPES).join(',')} onChange={event => { const files = [...event.target.files ?? []]; event.target.value = ''; if (files.length) onFiles(files); }} />
  </>;
}
