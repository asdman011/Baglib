'use client';

import React, { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';
import type { CoverChoice, ScanItem } from '../../../../shared/book-scanner';
import { useThemeLanguage } from '../../context/WorkspaceContext';
import { FIELD } from '../../library/ShelfPlace';

export const LABEL = 'flex min-w-0 flex-col gap-1 text-sm leading-normal text-text-muted';
/** How much of the line a field takes. In a narrow window two stand side by side at most. */
export const SPAN = { half: 'col-span-2 sm:col-span-6', quarter: 'col-span-1 sm:col-span-3', third: 'col-span-2 sm:col-span-4', line: 'col-span-full' } as const;
export type Span = keyof typeof SPAN;

/** A field that keeps what is typed as it is typed, and passes it on tidied. */
export function TextField({ label, value, onChange, span = 'half', lines, latin, max = 300, mark, placeholder, onDone }: {
  label: string; value: string; onChange: (value: string) => void; span?: Span; lines?: number; /** Always from left to right: an ISBN. */ latin?: boolean; max?: number; mark: string; placeholder?: string; onDone?: () => void;
}) {
  const { dir } = useThemeLanguage();
  const [draft, setDraft] = useState<string | null>(null);
  const all = {
    'data-book-field': mark, dir: latin ? 'ltr' : 'auto', maxLength: max, value: draft ?? value, placeholder,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { setDraft(event.target.value); onChange(event.target.value); }, onBlur: () => { setDraft(null); onDone?.(); },
    className: `${FIELD} ${dir === 'rtl' ? 'text-right' : 'text-left'} bg-surface ${lines ? 'h-auto resize-none py-2 leading-relaxed' : ''}`,
  };
  return <label className={`${LABEL} ${SPAN[span]}`}>{label}{lines ? <textarea rows={lines} {...all} /> : <input type="text" autoComplete="off" {...all} />}</label>;
}
export function PickField({ label, value, onChange, options, span = 'third', mark }: { label: string; value: string; onChange: (value: string) => void; options: { value: string; name: string }[]; span?: Span; mark: string }) {
  return <label className={`${LABEL} ${SPAN[span]}`}>{label}<select data-book-field={mark} value={value} onChange={event => onChange(event.target.value)} className={`${FIELD} cursor-pointer bg-surface`}>{options.map(option => <option key={option.value} value={option.value}>{option.name}</option>)}</select></label>;
}

/** A picture of the book, read when it is first shown and let go when it leaves. */
export function useCover(session: string, item: ScanItem, which: CoverChoice): string | null {
  const file = which === 'online' ? item.onlineCover?.path : which === 'own' ? item.own?.path : item.photo.path;
  const [picture, setPicture] = useState<{ file: string; url: string } | null>(null);
  useEffect(() => {
    if (!file) return;
    let alive = true, url = '';
    window.electronAPI.bookScanner.picture(session, item.id, which).then(bytes => { if (!alive) return; url = URL.createObjectURL(new Blob([bytes])); setPicture({ file, url }); }, () => {});
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [file, item.id, session, which]);
  return picture && picture.file === file ? picture.url : null;
}
export function Cover({ session, item, which, className = 'h-[62px] w-11' }: { session: string; item: ScanItem; which: CoverChoice; className?: string }) {
  const url = useCover(session, item, which);
  return <span aria-hidden="true" className={`grid shrink-0 place-items-center overflow-hidden rounded-[3px] bg-text-muted/25 ${className}`}>{url
    // eslint-disable-next-line @next/next/no-img-element -- a picture held in memory
    ? <img src={url} alt="" draggable={false} className="size-full object-cover" /> : <BookOpen className="size-4 text-text-muted" />}</span>;
}
