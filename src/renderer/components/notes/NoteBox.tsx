'use client';
/**
 * KEY-821: the one box in which a comment or a note is written beside a text: a book, an ayah or one of its words, a line of
 * poetry or one of its words, a hadith. There is one size, which grows with the words. Nothing has to be posted or saved:
 * the words are kept while they are written, and Esc closes. The full editor is only opened by "Open in Notes".
 */
import React, { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, ImagePlus, Layers, Mic, MoreHorizontal, PanelRight, X } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Menu, type MenuItemProps } from '../ui/Menu';
import { useNoteCards, useNoteWriting, type CardSource } from '../../hooks/useNoteWriting';
import { useNotePictures } from '../../hooks/useNotePictures';
import { WordsKeeper, type WordsState } from '../../libs/words-keeper';
import type { StudyNoteEditorHandle } from '../../libs/note-editor-handle';
import { registerCloseGuard } from '../../utils/close-guard';
import { PICTURE_TYPES } from '../../../shared/note-pictures';
import { beside, type Area } from '../../../shared/beside';
import { cardsFromLine } from '../../../shared/note-cards';
import { noteAsComment } from '../../../shared/reader-comments';
import type { TranslationKey } from '../../translations';

const StudyNoteEditor = React.lazy(() => import('./StudyNoteEditor').then(module => ({ default: module.StudyNoteEditor })));
const VoiceNoteRecorder = React.lazy(() => import('./VoiceNoteRecorder').then(module => ({ default: module.VoiceNoteRecorder })));

/** The colours a note's words are marked with, in the order of Alt+1 to Alt+5. */
export const NOTE_TONES: readonly { id: string; fill: string; name: TranslationKey }[] = [
  { id: 'amber', fill: '#f0c33c', name: 'markupColorAmber' }, { id: 'emerald', fill: '#4fb286', name: 'markupColorEmerald' }, { id: 'rose', fill: '#e8839a', name: 'markupColorRose' },
  { id: 'sky', fill: '#5aa9e0', name: 'markupColorSky' }, { id: 'violet', fill: '#a07be8', name: 'markupColorViolet' },
];
export const toneFill = (tone: string | null | undefined) => NOTE_TONES.find(entry => entry.id === tone)?.fill ?? '#a07be8';
/** Pressing one of these is not leaving the box: they are its own menus, or a message over the page. */
export const NOTE_BOX_PARTS = '[data-note-window], [role="menu"], .cm-tooltip, .cm-dialog-backdrop, [data-tour-card], [data-toast], [role="alertdialog"]';

/** The light editor with everything it needs, in the interface's own letters. */
export function NoteWords({ ref, value, onChange, label, placeholder, autoFocus, disabled, onEnter, card, quick = true, min, max, className }: {
  ref?: React.Ref<StudyNoteEditorHandle>; value: string; onChange: (words: string) => void; label: string; placeholder: string; autoFocus?: boolean; disabled?: boolean;
  /** Enter sends instead of beginning a line. */
  onEnter?: () => void;
  /** What a card made from here is about; `run` makes one of the whole note. */
  card: CardSource & { run?: () => void }; quick?: boolean; min?: number; max?: number; className?: string;
}) {
  const { t, dir, lang } = useThemeLanguage();
  const { editor } = useNoteWriting();
  const pictures = useNotePictures();
  const { fromLine } = useNoteCards(() => card);
  const number = (value: string) => lang === 'ar' ? value.replace(/\d/gu, digit => '٠١٢٣٤٥٦٧٨٩'[+digit]) : value;
  const slashQuick = quick ? [
    { id: 'quran', scope: 'quran' as const, label: t('noteBoxAyah'), example: number(t('noteBoxAyahExample')) },
    { id: 'hadith', scope: 'sunnah' as const, label: t('noteBoxHadith'), example: number(t('noteBoxHadithExample')) },
    { id: 'poem', scope: 'albayan' as const, label: t('noteBoxPoem'), example: t('noteBoxPoemExample') },
    { id: 'book', scope: 'books' as const, label: t('noteBoxBookPage') },
    ...(card.run ? [{ id: 'card', label: t('noteBoxCard'), run: card.run }] : []),
    { id: 'salla', insert: 'ﷺ ', label: 'ﷺ', example: t('noteBoxSallaExample') },
  ] : undefined;
  return <div data-note-words className={className} style={{ '--note-min': `${min ?? 84}px`, '--note-max': `${max ?? 320}px` } as React.CSSProperties}>
    <React.Suspense fallback={<div dir="auto" style={{ minHeight: min ?? 84 }} className="whitespace-pre-wrap px-3.5 pb-1 pt-1.5 text-[1.0625rem] leading-[1.6]">{value}</div>}>
      <StudyNoteEditor {...editor} ref={ref} bare compact value={value} onChange={onChange} dir={dir} disabled={disabled} ariaLabel={label} placeholder={placeholder} autoFocus={autoFocus} onEnter={onEnter} slashQuick={slashQuick} onMakeCards={fromLine} onPictures={pictures.asMarkdown} />
    </React.Suspense>
  </div>;
}

export interface NoteBoxHandle { flush: () => Promise<boolean>; focus: () => void; /** Puts a block, such as a picture, into the words. */ insert: (block: string) => void }
export interface NoteBoxProps extends Pick<React.HTMLAttributes<HTMLElement>, 'children'> {
  ref?: React.Ref<NoteBoxHandle>;
  /** Names of the box in the page, for the guides and the checks. */
  marks?: Record<`data-${string}`, string | boolean | undefined>;
  /** Where the words are from. */
  cite: string;
  /** Optional custom heading shown in the top bar (e.g. page-first book heading, RDR-20). */
  head?: React.ReactNode;
  /** Full text shown on hover for `head`; defaults to `cite`. */
  headTitle?: string;
  /** One line that helps with these words: a root, a meaning, a narrator. */
  help?: { text: string; source?: string } | null;
  /** What the box is called to one who cannot see it. */
  label: string;
  /** Finds the words on the screen, and the page they are on, once the box is drawn. */
  place: () => { words: Area; page?: Area | null };
  words: string;
  /** Keeps the words. It is called again with every pause in the writing. */
  save: (words: string) => Promise<unknown>;
  /** Closed with nothing in it, after a note was begun here: that note was not meant to stay. */
  onEmptied?: () => void;
  onClose: () => void;
  /** The note as it is kept, in the full editor. The words are saved first. */
  onOpenNotes: (words: string) => void;
  tone?: string | null;
  onTone?: (tone: string) => void;
  more?: MenuItemProps[];
  /** A short sign in the header, such as the status of a comment. */
  badge?: React.ReactNode;
  card: CardSource;
  /** The words the note is about: a card's answer while nothing is written. */
  passage?: string;
  voiceOwner?: string;
  onPinned?: (pinned: boolean) => void;
  autoFocus?: boolean;
  /** It has a place of its own that it keeps, beside a page it must not cover (KEY-824). */
  docked?: boolean;
  /** Under the readers' other windows, or over them. */
  level?: number;
  host?: Element | null;
}

export function NoteBox({ ref, marks, cite, head, headTitle, help, label, place, words, save, onEmptied, onClose, onOpenNotes, tone, onTone, more, badge, card, passage, voiceOwner, onPinned, autoFocus = true, docked, level = 1000, host, children }: NoteBoxProps) {
  const { t, dir } = useThemeLanguage();
  const box = useRef<HTMLElement>(null);
  const editor = useRef<StudyNoteEditorHandle>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(words);
  const textRef = useRef(words);
  const [state, setState] = useState<WordsState>('idle');
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const [pinned, setPinned] = useState(false);
  const [recording, setRecording] = useState(false);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const pictures = useNotePictures();
  const cards = useNoteCards(() => card);

  const emptiedRef = useRef(onEmptied);
  const putRef = useRef<(words: string) => void>(() => {});
  const [fresh] = useState(!words.trim());
  const [keeper] = useState(() => new WordsKeeper(save, setState));
  useEffect(() => { keeper.use(save); emptiedRef.current = onEmptied; });
  const touched = useRef(false);
  const write = useCallback((value: string) => { touched.current = true; textRef.current = value; setText(value); keeper.change(value); }, [keeper]);
  // The same note, changed in the Notes screen while this box is open: its words are taken over, unless one is being written here.
  useEffect(() => {
    if (keeper.state === 'writing' || keeper.state === 'failed' || words.trim() === textRef.current.trim()) return;
    textRef.current = words;
    setText(words);
  }, [words, keeper]);
  // Leaving in any way keeps the words: closing the box, another window, closing BagLib.
  useEffect(() => {
    const now = () => { void keeper.flush(); };
    const hidden = () => { if (document.visibilityState === 'hidden') now(); };
    window.addEventListener('blur', now);
    document.addEventListener('visibilitychange', hidden);
    const guard = registerCloseGuard(async () => { await keeper.flush(); return true; });
    return () => { window.removeEventListener('blur', now); document.removeEventListener('visibilitychange', hidden); guard(); now(); if (fresh && keeper.kept && !textRef.current.trim()) emptiedRef.current?.(); };
  }, [keeper, fresh]);
  useImperativeHandle(ref, () => ({ flush: () => keeper.flush(), focus: () => editor.current?.focus(), insert: block => putRef.current(block) }), [keeper]);

  // Beside the words, once its size is known; it stays inside the window as it grows, and never grows over the words above it.
  const placeRef = useRef(place);
  const moved = useRef(false), lift = useRef<number | null>(null), pinnedRef = useRef(false);
  const inside = useCallback((x: number, y: number) => {
    const width = box.current?.offsetWidth ?? 320, height = box.current?.offsetHeight ?? 160;
    return { x: Math.max(8, Math.min(x, window.innerWidth - width - 8)), y: Math.max(8, Math.min(y, window.innerHeight - height - 8)) };
  }, []);
  const settle = useCallback(() => {
    const element = box.current;
    if (!element) return;
    const size = { width: element.offsetWidth, height: element.offsetHeight }, view = { width: window.innerWidth, height: window.innerHeight };
    const { words: area, page } = placeRef.current();
    const next = beside(area, page ?? null, size, view, dir === 'rtl');
    lift.current = next.up ? next.y + size.height : null;
    setAt({ x: next.x, y: next.y });
  }, [dir]);
  useLayoutEffect(() => { settle(); }, [settle]);
  useEffect(() => {
    if (!box.current || typeof ResizeObserver === 'undefined') return;
    // Its help and the earlier notes come a moment later: until the person writes in it or moves it, it finds its place again.
    const fit = () => (docked || !touched.current) && !moved.current && !pinnedRef.current ? settle() : setAt(current => {
      if (!current) return current;
      const next = inside(current.x, lift.current !== null && !moved.current && !pinnedRef.current ? lift.current - (box.current?.offsetHeight ?? 0) : current.y);
      return next.x === current.x && next.y === current.y ? current : next;
    });
    const observer = new ResizeObserver(fit);
    observer.observe(box.current);
    window.addEventListener('resize', fit);
    return () => { observer.disconnect(); window.removeEventListener('resize', fit); };
  }, [inside, settle, docked]);

  const drag = (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || (event.target as Element).closest('button') || !at) return;
    event.preventDefault();
    const header = event.currentTarget, from = { x: event.clientX - at.x, y: event.clientY - at.y };
    header.setPointerCapture(event.pointerId);
    const move = (next: PointerEvent) => { moved.current = true; setAt(inside(next.clientX - from.x, next.clientY - from.y)); };
    const up = () => { header.removeEventListener('pointermove', move); header.removeEventListener('pointerup', up); header.removeEventListener('pointercancel', up); };
    header.addEventListener('pointermove', move); header.addEventListener('pointerup', up); header.addEventListener('pointercancel', up);
  };
  const pin = () => {
    const next = !pinned;
    pinnedRef.current = next; moved.current = false;
    setPinned(next); onPinned?.(next);
    if (next) setAt(inside(dir === 'rtl' ? 12 : window.innerWidth, Math.min(104, window.innerHeight / 6)));
    else settle();
    editor.current?.focus();
  };
  const openNotes = async () => { if (await keeper.flush()) { onOpenNotes(textRef.current); onClose(); } };
  /** A card of the lines that are written as one; else the source in front, and on the back what is written about it. */
  const makeCard = () => {
    const lines = textRef.current.split('\n');
    const made = lines.flatMap((line, index) => /::|\{\{c\d/u.test(line) ? cardsFromLine(line, lines[index + 1] ?? null) : []);
    const back = noteAsComment(textRef.current) || passage?.trim() || '';
    void cards.keep(made.length ? made : back ? [{ front: cite, back }] : []);
  };
  /** What was said goes into the note, also when the box was closed while it was being recorded. */
  const recorded = ({ id }: { id: string }) => {
    setRecording(false);
    put(`![[voice:${id}|${t('voiceBlockTitle')}]]`);
  };
  /** A block on lines of its own; also when the editor is not there yet, or not any more. */
  const put = (words: string) => {
    const block = `${textRef.current.trim() ? '\n' : ''}${words}\n`;
    if (editor.current) editor.current.insert(block);
    else { write(textRef.current + block); void keeper.flush(); }
  };
  useEffect(() => { putRef.current = put; });
  /** One press records; the next one ends it. */
  const record = () => {
    const stop = box.current?.querySelector<HTMLButtonElement>('[data-voice-stop-btn]');
    if (stop) stop.click(); else setRecording(value => !value);
  };
  const addPictures = async (files: File[]) => { const found = await pictures.asMarkdown(files); if (found) put(found); };
  const keys = (event: React.KeyboardEvent) => {
    if (event.altKey && !event.ctrlKey && !event.metaKey && onTone && /^Digit[1-5]$/u.test(event.code)) { event.preventDefault(); event.stopPropagation(); onTone(NOTE_TONES[Number(event.code.at(-1)) - 1].id); return; }
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !(event.target as Element).closest('[data-note-reply]')) { event.preventDefault(); event.stopPropagation(); void openNotes(); }
  };
  const extra = useMemo(() => more ?? [], [more]);
  const icon = 'grid size-[30px] shrink-0 place-items-center rounded-lg text-text-muted hover:bg-text/7 hover:text-text focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-40';
  const status = state === 'saved' ? t('noteBoxSaved') : state === 'failed' ? t('noteBoxNotSaved') : '';

  return createPortal(<aside ref={box} role="dialog" aria-modal="false" aria-label={`${label}: ${cite}`} dir={dir} data-note-window data-note-pinned={pinned || undefined} {...marks} tabIndex={-1}
    style={{ left: at?.x ?? 0, top: at?.y ?? 0, visibility: at ? 'visible' : 'hidden', zIndex: level }}
    onKeyDownCapture={keys}
    onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); onClose(); } }}
    onMouseUp={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
    className="fixed flex max-h-[calc(100dvh-16px)] w-[min(320px,calc(100vw-16px))] flex-col rounded-xl bg-surface-raised font-sans text-base leading-[1.6] text-text shadow-[0_1px_0_var(--color-border),0_14px_40px_rgb(44_34_26/.2)] outline-none dark:shadow-[0_0_0_1px_var(--color-border),0_14px_40px_rgb(0_0_0/.45)]">
    <header onPointerDown={drag} data-note-drag className="flex shrink-0 cursor-move touch-none items-center gap-0.5 px-1.5 pt-1">
      <h2 data-note-head title={headTitle ?? cite} className="min-w-0 flex-1 truncate ps-2 font-sans text-[15px] font-normal leading-[1.7] text-citation">{head ?? <bdi>— {cite}</bdi>}</h2>
      {badge}
      {!docked && <button type="button" data-note-side aria-pressed={pinned} aria-label={t('noteBoxSide')} title={t('noteBoxSide')} onClick={pin} className={`${icon} ${pinned ? 'bg-text/7 text-text' : ''}`}><PanelRight className="size-4 rtl:-scale-x-100" aria-hidden="true" /></button>}
      {extra.length > 0 && <button type="button" data-note-more aria-haspopup="menu" aria-expanded={!!menuAt} aria-label={t('commentMore')} title={t('commentMore')} onClick={event => { const area = event.currentTarget.getBoundingClientRect(); setMenuAt({ x: dir === 'rtl' ? area.right : area.left, y: area.bottom + 2 }); }} className={icon}><MoreHorizontal className="size-4" aria-hidden="true" /></button>}
      <button type="button" data-note-close aria-label={t('noteBoxClose')} title={t('noteBoxClose')} onClick={onClose} className={icon}><X className="size-4" aria-hidden="true" /></button>
    </header>
    {help?.text && <p data-note-help title={help.source ? `${help.text}\n— ${help.source}` : help.text} className="shrink-0 truncate px-3.5 pb-0.5 text-sm text-text-muted"><bdi>{help.text}</bdi></p>}
    <div className="min-h-0 overflow-y-auto">
      <NoteWords ref={editor} value={text} onChange={write} label={label} placeholder={t('noteBoxPlaceholder')} autoFocus={autoFocus && at !== null} card={{ ...card, run: makeCard }} />
      {recording && <div className="px-2.5 pb-1.5"><React.Suspense fallback={null}><VoiceNoteRecorder compact direct ownerRef={voiceOwner} onRecorded={recorded} /></React.Suspense></div>}
      <div className="flex items-center pb-1.5 pe-2 ps-2.5">
        {onTone && <span role="group" aria-label={t('markColor')} className="flex">{NOTE_TONES.map((entry, index) => <button key={entry.id} type="button" data-note-tone={entry.id} aria-pressed={entry.id === tone} aria-label={`${t(entry.name)} (Alt+${index + 1})`} title={`${t(entry.name)} (Alt+${index + 1})`} onMouseDown={event => event.preventDefault()} onClick={() => onTone(entry.id)} className="grid h-7 w-[22px] place-items-center rounded-md focus-visible:outline-2 focus-visible:outline-focus">
          <span className="size-[13px] rounded-full" style={{ background: entry.fill, boxShadow: entry.id === tone ? '0 0 0 2px var(--color-surface-raised), 0 0 0 3.5px var(--color-text)' : undefined }} />
        </button>)}</span>}
        <span role={state === 'failed' ? 'alert' : 'status'} data-note-state={state} className={`min-w-0 flex-1 truncate ps-2 text-[13.5px] ${state === 'failed' ? 'text-danger' : 'text-text-muted'}`}>{status}</span>
        <button type="button" data-note-card aria-label={t('noteBoxMakeCard')} title={t('noteBoxMakeCard')} disabled={!text.trim() && !passage?.trim()} onClick={makeCard} className={icon}><Layers className="size-[17px]" aria-hidden="true" /></button>
        <button type="button" data-note-voice aria-pressed={recording} aria-label={t('noteBoxVoice')} title={t('noteBoxVoice')} onClick={record} className={`${icon} ${recording ? 'bg-text/7 text-text' : ''}`}><Mic className="size-[17px]" aria-hidden="true" /></button>
        <button type="button" data-note-picture aria-label={t('noteAddPicture')} title={t('noteAddPicture')} onClick={() => picker.current?.click()} className={icon}><ImagePlus className="size-[17px]" aria-hidden="true" /></button>
        <input ref={picker} type="file" multiple hidden data-note-picture-input accept={Object.keys(PICTURE_TYPES).join(',')} onChange={event => { const files = [...event.target.files ?? []]; event.target.value = ''; if (files.length) void addPictures(files); }} />
        <button type="button" data-note-open-notes aria-label={t('noteBoxOpenNotes')} title={t('noteBoxOpenNotes')} onClick={() => void openNotes()} className={icon}><ExternalLink className="size-[17px] rtl:-scale-x-100" aria-hidden="true" /></button>
      </div>
      {children}
    </div>
    {extra.length > 0 && <Menu portal anchor={menuAt} onClose={() => setMenuAt(null)} items={extra} />}
  </aside>, host ?? document.body);
}
