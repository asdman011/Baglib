'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import type { DocumentHeading } from '../../../shared/manuscript-headings';

/** KEY-836: the headings of a long note at its side: a small mark for each, and their list when it is pointed at or pressed. */
export function NoteOutline({ headings, onSelect }: { headings: DocumentHeading[]; onSelect: (id: string) => void }) {
  const { t } = useThemeLanguage();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const leaving = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stay = () => { if (leaving.current) clearTimeout(leaving.current); leaving.current = null; };
  useEffect(() => stay, []);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [open]);
  const top = Math.min(...headings.map(heading => heading.level));
  return (
    <div ref={ref} data-note-outline className="absolute end-3 top-6 z-20" onPointerEnter={() => { stay(); setOpen(true); }} onPointerLeave={() => { stay(); leaving.current = setTimeout(() => setOpen(false), 350); }}
      onKeyDown={event => { if (event.key === 'Escape' && open) { event.stopPropagation(); setOpen(false); } }}>
      <button type="button" data-note-outline-marks aria-expanded={open} aria-label={t('researchViewToc')} title={t('researchViewToc')} onClick={() => setOpen(true)} className="ms-auto flex flex-col items-end gap-1.5 rounded-lg p-2 hover:bg-text/6 focus-visible:outline-2 focus-visible:outline-focus">
        {headings.slice(0, 16).map(heading => <span key={heading.id} aria-hidden="true" className="h-0.5 rounded-full bg-text/30" style={{ inlineSize: `${Math.max(6, 18 - (heading.level - top) * 5)}px` }} />)}
      </button>
      {open && <nav aria-label={t('researchTocTitle')} className="absolute end-0 top-0 max-h-[60vh] w-64 overflow-y-auto rounded-xl border border-subtle bg-surface-raised p-1.5 shadow-lg">
        <ul>
          {headings.map(heading => <li key={heading.id}>
            <button type="button" dir="auto" data-note-outline-item={heading.id} title={heading.text} onClick={() => { onSelect(heading.id); setOpen(false); }} className="block w-full truncate rounded-lg py-1.5 pe-2 text-start text-sm leading-relaxed hover:bg-text/6 focus-visible:outline-2 focus-visible:outline-focus"
              style={{ paddingInlineStart: `${8 + (heading.level - top) * 12}px` }}>{heading.text}</button>
          </li>)}
        </ul>
      </nav>}
    </div>
  );
}
