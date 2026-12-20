'use client';

import React from 'react';
import { picturesAsWords } from '../../../shared/note-pictures';
import { useThemeLanguage } from '../context/WorkspaceContext';

/** A place for the one block editor. While the editor is in another place, the note is shown here as text (KEY-505). */
export function NoteFramePlace({ active, content, onActivate, children, className = '' }: { active: boolean; content: string; onActivate: () => void; children: React.ReactNode; className?: string }) {
  const { t } = useThemeLanguage();
  return (
    <div className={`relative ${className}`}>
      {children}
      {!active && (
        <button type="button" data-note-frame-elsewhere onClick={onActivate} className="absolute inset-0 overflow-y-auto rounded-lg bg-canvas p-3 text-start text-sm leading-relaxed">
          <span dir="auto" className="block whitespace-pre-wrap">{picturesAsWords(content)}</span>
          <span className="mt-2 block text-xs text-muted">{t('noteContinueHere')}</span>
        </button>
      )}
    </div>
  );
}
