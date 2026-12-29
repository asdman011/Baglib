'use client';
import { IslamicReaderHeader, IslamicReaderPanel } from '../islamic/IslamicReaderChrome';
import type { ReaderTab } from '../islamic/reader-chrome';
import { saveContinueReading } from '../islamic/continue-reading';
import React, { useMemo, useState } from 'react';
import type { PoetryDetail } from '../../../shared/types/poetry';
import { poetryDisplayText, poetryDescriptionText, poetryWords } from '../../../shared/poetry';
import { chosenWords, pressedWord } from '../../utils/poetry-word';
import { ContextMenu } from '../ui/ContextMenu';
import { Menu } from '../ui/Menu';
import { versesText } from './verse-count';
import { Modal } from '../ui/Modal';
import { usePersonalLists, useListMembership } from '../../libs/personal-lists';
import { ListItemControls, listMenuItems } from '../lists/PersonalListControls';
import { poemListRef } from '../../../shared/personal-lists';
import { shortcutForEvent, shortcutHint } from '../actions/shortcuts';
import { addPassageToSrs, passageNote } from '../actions/passage-actions';
import { requestAssistant } from '../ai/AssistantContext';
import { createPoetryVersePayload, requestSendToManuscript } from '../../../shared/manuscript-transfer';
import { NoteMarker } from '../notes/NoteMarker';
import { useNoteMarkers } from '../../hooks/useNoteMarkers';
import { useCtrlWheelZoom } from '../../hooks/useCtrlWheelZoom';
import { poetryRange, poetryRowCount } from '../../../shared/note-targets';
import { usePassageHighlightActions, usePassageHighlights } from '../../hooks/usePassageHighlights';
import { ArrowLeft, Copy, Ellipsis, EyeOff, FileText, Info, Layers, MoreHorizontal, NotebookPen, Share2, Sparkles, SquareCheck, Type, X } from 'lucide-react';
import { highlightItem, listsItem, oneMenu } from '../actions/one-menu';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { BAR_ICON } from '../ui/ScreenBar';
import { buildPoetryRows, poetryCopyText, poetryHemistichsFit, poetryRhymeLetter, poetryRowLineClass, type PoetryRowModel } from './poetry-layout';
import { POETRY_LINE_ACTIONS, runPoetryLineAction, type PoetryLineActionHandlers } from './poetry-line-actions';
import { EnglishPoetryNarration } from './EnglishPoetryNarration';
import { PoetryNarrations } from './PoetryNarrations';
import { SavedPoetryNotes } from './SavedPoetryNotes';
import { PoetBiography } from './PoetBiography';
import { openMemorise } from '../knowledge/MemoriseModal';
import { PoemDeckDialog, type PoemDeckSource } from '../knowledge/PoemDeckDialog';

const POEM_TABS: readonly ReaderTab[] = ['commentary', 'recitation', 'notes', 'related'];
const POEM_TAB_LABELS = { recitation: 'bayanNarrations' } as const;
const POETRY_SIZE_KEY = 'baglib.poetry.size', POETRY_SIZE_MIN = 18, POETRY_SIZE_MAX = 40;

export function PoetryReader({ poem, onBack, onPoet, initialVerse, initialTo }: { poem: PoetryDetail; onBack: () => void; onPoet?: (id: number) => void; initialVerse?: number; initialTo?: number }) {
  const { t, dir, lang } = useThemeLanguage();
  const noteCounts = useNoteMarkers();
  const verses = useMemo(() => {
    try {
      const parsed: unknown = JSON.parse(poem.verses_json);
      return Array.isArray(parsed) && parsed.every(value => typeof value === 'string') ? parsed as string[] : [];
    } catch { return []; }
  }, [poem.verses_json]);
  const paired = poem.language === 'ar' && poem.layout_type === 'bayt';
  const targetVerse = Math.max(0, Math.min(Number.isSafeInteger(initialVerse) ? initialVerse! : 0, verses.length - 1));
  const targetRow = paired ? Math.floor(targetVerse / 2) : targetVerse;
  const endVerse = Math.max(targetVerse, Math.min(Number.isSafeInteger(initialTo) ? initialTo! : targetVerse, verses.length - 1));
  const endRow = paired ? Math.floor(endVerse / 2) : endVerse;
  const targetElement = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (initialVerse === undefined) return;
    targetElement.current?.scrollIntoView({ block: 'center' });
    targetElement.current?.focus({ preventScroll: true });
  }, [initialVerse]);
  const [diacritics, setDiacritics] = useState(true);
  const [infoOpen, setInfoOpen] = useState(false);
  // KEY-397: right-click the title or the poet's name to make a revision deck.
  const [poemDeck, setPoemDeck] = useState<PoemDeckSource | null>(null);
  const deckMenu = [
    { id: 'deck-poem', label: t('poemAddDeck'), onClick: () => setPoemDeck({ kind: 'poem', ref: String(poem.id), label: [poem.title, poem.poet_name].filter(Boolean).join(' — ') }) },
    ...(poem.poet_id ? [{ id: 'deck-poet', label: t('poetAddDeck'), onClick: () => setPoemDeck({ kind: 'poet', ref: String(poem.poet_id), label: poem.poet_name || '' }) }] : []),
  ];
  // KEY-386: star, add-to-list and chips for this poem; also in the title's right-click menu.
  const { lists } = usePersonalLists();
  const poemRef = poemListRef(poem.id);
  const poemListItem = { kind: 'poem' as const, itemRef: poemRef, label: [poem.title, poem.poet_name].filter(Boolean).join(' — ') };
  const poemMembership = useListMembership('poem', [poemRef]);
  const [justify, setJustify] = useState(false);
  const [offset, setOffset] = useState(() => Math.floor(targetRow / 100) * 100);
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState(false);
  const [personalNote, setPersonalNote] = useState('');
  const saveNative = async (from: number, to: number, type: 'note' | 'quote' | 'bookmark') => {
    try {
      const result = await window.electronAPI.poetry.saveKnowledge({ poemId: poem.id, from, to, type, note: type === 'bookmark' ? undefined : personalNote });
      if (!result.ok) throw new Error(result.error);
      window.dispatchEvent(new CustomEvent('baglib:notes-changed'));
      setSaved(true); setCopied(false); setFailed(false);
    } catch { setFailed(true); }
  };
  const [selection, setSelection] = useState<[number, number] | null>(() => initialVerse === undefined || !verses.length ? null : [targetRow, endRow]);
  const anchor = React.useRef(targetRow);
  const saveNote = async (row: PoetryRowModel) => { await saveNative(row.sourceFrom, row.sourceTo, 'note'); };
  const [panelOpen, setPanelOpen] = useState(false);
  const [readerTab, setReaderTab] = useState<ReaderTab>('commentary');
  const [font, setFont] = useState(poem.language === 'ar' ? 'Amiri' : 'EB Garamond');
  // KEY-339: a saved verse size (was a fixed 24px), changed by controls or Ctrl+wheel over the poem.
  const [size, setSize] = useState(() => { try { const savedSize = Number(localStorage.getItem(POETRY_SIZE_KEY)); return savedSize >= POETRY_SIZE_MIN && savedSize <= POETRY_SIZE_MAX ? savedSize : 24; } catch { return 24; } });
  const changeSize = (next: number) => { const value = Math.max(POETRY_SIZE_MIN, Math.min(POETRY_SIZE_MAX, next)); setSize(value); try { localStorage.setItem(POETRY_SIZE_KEY, String(value)); } catch { /* the size still applies for this session */ } };
  const poemScroller = React.useRef<HTMLDivElement>(null);
  useCtrlWheelZoom(poemScroller, step => changeSize(size + step * 2));
  const fonts = poem.language === 'ar' ? ([['Amiri', 'bayanFontAmiri'], ['Scheherazade New', 'bayanFontScheherazade'], ['Noto Naskh Arabic', 'bayanFontNaskh']] as const) : ([['EB Garamond', 'bayanFontGaramond'], ['Lora', 'bayanFontLora']] as const);
  const description = useMemo(() => {
    try { return poetryDescriptionText(JSON.parse(poem.description_json || 'null')); } catch { return ''; }
  }, [poem.description_json]);
  const sourceButton = (url: string | null, label: 'bayanPoemSource' | 'bayanPoetSource') => url && /^https?:\/\//u.test(url)
    ? <button type="button" className="block max-w-full break-all text-start text-sm text-primary-text underline hover:opacity-80" onClick={() => { void window.electronAPI.openExternal(url).catch(() => setFailed(true)); }}>{t(label)}: <bdi dir="ltr">{url}</bdi></button>
    : null;
  const rows = useMemo(() => buildPoetryRows(verses, paired), [verses, paired]);
  const rhyme = useMemo(() => poem.language === 'ar' ? poetryRhymeLetter(rows) : null, [rows, poem.language]);
  const verseCountText = versesText(t, lang, rows.length);

  // KEY-521: say the poem from memory, from a verse on.
  const memorise = (from: number) => openMemorise({
    title: [poem.title, poem.poet_name].filter(Boolean).join(' — '), dir: poem.language === 'ar' ? 'rtl' : 'ltr', lang: poem.language, fontFamily: `"Baglib Poetry ${font}", serif`,
    source: { kind: 'poem', id: poem.id }, total: rows.length, from: from + 1, to: Math.min(rows.length, from + 10),
    load: (first, last) => rows.slice(first - 1, last).filter(row => row.sadr.trim() || row.ajuz?.trim()).map(row => ({ halves: [row.sadr, ...(row.ajuz === null ? [] : [row.ajuz])].map(half => poetryDisplayText(half, diacritics)) })),
  });
  const memoriseItem = (from: number) => ({ id: 'memorise', label: t('memoriseAction'), onClick: () => memorise(from) });
  const titleMenu = [memoriseItem(0), ...deckMenu, ...listMenuItems(poemListItem, lists, poemMembership[poemRef] ?? [], t)];
  const selectedRows = selection ? rows.slice(selection[0], selection[1] + 1) : [];
  // KEY-340: drag across verses to select them (like selecting lines in a book), and colour highlights on verses.
  const highlights = usePassageHighlights('poetry:ashaar:' + poem.id + ':');
  const highlightActions = usePassageHighlightActions();
  const dragFrom = React.useRef<number | null>(null);
  const pressedAt = React.useRef({ x: -1, y: -1 });
  React.useEffect(() => { const end = () => { dragFrom.current = null; }; document.addEventListener('pointerup', end); return () => document.removeEventListener('pointerup', end); }, []);
  const rowMark = (row: PoetryRowModel) => highlights.find(item => { const range = poetryRange(item.location); return range && !range.word && range.from <= row.sourceTo && row.sourceFrom <= range.to; })?.color;
  /** A half of a line, with the words that are marked by themselves in their colour (KEY-821). `before` words come before it. */
  const halfWords = (row: PoetryRowModel, half: string, before: number): React.ReactNode => {
    const marks = new Map(highlights.flatMap(item => { const range = poetryRange(item.location); return range?.word && range.from === row.sourceFrom && range.to === row.sourceTo ? [[range.word, item.color] as const] : []; }));
    const text = poetryDisplayText(half, diacritics);
    if (!marks.size) return text;
    let word = before;
    return text.split(/(\s+)/u).map((part, index) => { const color = part.trim() ? marks.get(++word) : undefined; return color ? <span key={index} data-poetry-mark={color} className="rounded-sm">{part}</span> : part; });
  };
  const highlightItems = (row: PoetryRowModel) => {
    const chosen = selection && row.index >= selection[0] && row.index <= selection[1] ? selectedRows : [row];
    const from = chosen[0].sourceFrom, to = chosen[chosen.length - 1].sourceTo;
    const overlapping = highlights.filter(item => { const range = poetryRange(item.location); return range && !range.word && range.from <= to && from <= range.to; });
    return highlightItem(t, async color => { if (overlapping.length) await highlightActions.remove(overlapping.map(item => item.id)); await highlightActions.save('poetry:ashaar:' + poem.id + ':' + from + ':' + to, color, poetryCopyText(chosen, poem)); }, overlapping.length ? () => highlightActions.remove(overlapping.map(item => item.id)) : null);
  };
  const saveSelection = async (type: 'note' | 'quote' | 'bookmark') => {
    if (!selection || !selectedRows.length) return;
    await saveNative(selectedRows[0].sourceFrom, selectedRows[selectedRows.length - 1].sourceTo, type);
  };
  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true); setSaved(false); setFailed(false);
    } catch { setFailed(true); }
  };
  const copyRow = (row: Pick<PoetryRowModel, 'sadr' | 'ajuz'>) => copyText(poetryCopyText([row], poem));
  const shareRows = async (selectionRows: readonly Pick<PoetryRowModel, 'sadr' | 'ajuz'>[]) => {
    try {
      const result = await window.electronAPI.sunnah.share(poetryCopyText(selectionRows, poem));
      if (!result.ok) throw new Error(result.error);
      setFailed(false);
    } catch { setFailed(true); }
  };
  const copySelection = () => selectedRows.length ? copyText(poetryCopyText(selectedRows, poem)) : Promise.resolve();
  const copyPoem = () => copyText(poetryCopyText(rows.filter(row => row.sadr.trim() || row.ajuz?.trim()), poem));
  const [numbers, setNumbers] = useState(false);
  const [actionsRow, setActionsRow] = useState<number | null>(null);
  const [activeRow, setActiveRow] = useState(targetRow);
  React.useEffect(() => {
    const row = rows[activeRow];
    if (!row) return;
    void saveContinueReading('poetry', { target: 'poetry:ashaar:' + poem.id + ':' + row.sourceFrom + ':' + row.sourceTo, label: [poem.poet_name, poem.title].filter(Boolean).join(' — ') }).catch(() => setFailed(true));
  }, [activeRow, rows, poem.id, poem.poet_name, poem.title]);
  const listElement = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (actionsRow === null) return;
    const close = (event: Event) => { if (!(event.target instanceof Element) || !event.target.closest(`[data-poetry-row-index="${actionsRow}"]`)) setActionsRow(null); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setActionsRow(null); };
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', escape); };
  }, [actionsRow]);
  const selectRow = (row: PoetryRowModel, extend: boolean) => {
    if (extend) setSelection([Math.min(anchor.current, row.index), Math.max(anchor.current, row.index)]);
    else { anchor.current = row.index; setSelection(selection?.[0] === row.index && selection[1] === row.index ? null : [row.index, row.index]); }
  };
  // Keyboard shortcuts still map through POETRY_LINE_ACTIONS.
  const lineHandlers: PoetryLineActionHandlers = {
    share: row => { void shareRows([row]); },
    copy: row => { void copyRow(row); },
    saveNote: row => { void saveNote(rows[row.index]); },
    select: row => selectRow(rows[row.index], false),
  };
  const moveFocus = (index: number) => {
    const next = listElement.current?.querySelector<HTMLElement>(`[data-poetry-row-index="${index}"]`);
    if (next) { setActiveRow(index); next.focus(); }
  };
  const lineNumber = (row: PoetryRowModel) => numbers || (poem.language === 'en' && (row.index + 1) % 5 === 0) ? (row.index + 1).toLocaleString(lang) : null;
  const centred = poem.language === 'ar';
  const halfStyle = justify ? { textAlign: 'justify', textAlignLast: 'justify' } as const : undefined;
  // When a hemistich no longer fits on one line in its column (bigger text, narrower window), stack the two halves
  // for the whole poem, rather than leaving two columns of broken lines.
  const [stacked, setStacked] = useState(false);
  React.useLayoutEffect(() => {
    const scroller = poemScroller.current;
    if (!scroller || !paired) return;
    const measure = () => {
      const line = scroller.querySelector<HTMLElement>('[data-poetry-line]:has([data-poetry-hemistich="ajuz"])');
      const half = line?.querySelector<HTMLElement>('[data-poetry-hemistich]');
      const context = document.createElement('canvas').getContext?.('2d');
      if (!line || !half || !context) return;
      const style = getComputedStyle(half);
      context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      let widest = 0;
      for (const item of scroller.querySelectorAll<HTMLElement>('[data-poetry-line]:has([data-poetry-hemistich="ajuz"]) [data-poetry-hemistich]')) widest = Math.max(widest, context.measureText(item.textContent ?? '').width);
      // The inline padding of a hemistich, plus a little slack for marks that the text measure leaves out.
      const padding = parseFloat(style.paddingInlineStart) + parseFloat(style.paddingInlineEnd);
      setStacked(!poetryHemistichsFit(line.clientWidth, widest * 1.03 + padding));
    };
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(scroller);
    void document.fonts?.ready.then(measure).catch(() => {});
    return () => observer?.disconnect();
  }, [rows, size, font, diacritics, paired]);

  const quietMeta = [
    poem.meter,
    rhyme ? t('bayanRhymeLabel', { letter: rhyme }) : null,
    verseCountText,
    poem.theme,
  ].filter(Boolean);

  const poemMenuItems = [
    { id: 'copy-poem', label: t('bayanCopyPoem'), icon: <Copy size={15} />, onClick: () => void copyPoem() },
    ...(selectedRows.length > 0 ? [{ id: 'copy-selection', label: t('bayanCopySelection'), icon: <Copy size={15} />, onClick: () => void copySelection() }] : []),
    { id: 'share-poem', label: t('sunnahShare'), icon: <Share2 size={15} />, onClick: () => void shareRows(selectedRows.length ? selectedRows : rows) },
    { id: 'learn-cards', label: t('bayanLearnWithCards'), icon: <Layers size={15} />, separator: true, onClick: () => setPoemDeck({ kind: 'poem', ref: String(poem.id), label: [poem.title, poem.poet_name].filter(Boolean).join(' — ') }) },
    { id: 'memorise-poem', label: t('bayanMemoriseHidingWords'), icon: <EyeOff size={15} />, onClick: () => memorise(0) },
    { id: 'poem-source', label: t('bayanWhereItComesFrom'), icon: <Info size={15} />, separator: true, onClick: () => setInfoOpen(true) },
  ];

  const toggleSwitch = (checked: boolean, onToggle: () => void, labelText: string) => (
    <label className="flex cursor-pointer items-center justify-between gap-3 py-1">
      <span className="text-sm text-main">{labelText}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={onToggle}
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border-0 p-0 transition-colors ${checked ? 'bg-primary' : 'bg-border'}`}
      >
        <span className={`inline-block size-4 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-4 rtl:-translate-x-4' : 'translate-x-0.5 rtl:-translate-x-0.5'}`} />
      </button>
    </label>
  );

  return <section data-poetry-id={poem.id} data-poetry-reference={initialVerse === undefined ? '' : `${initialVerse}:${initialTo ?? initialVerse}`} dir={dir} className="relative flex h-full min-h-0 flex-col bg-canvas">
    <IslamicReaderHeader
      title={poem.title || poem.poet_name}
      t={t}
      panelOpen={panelOpen}
      onPanelToggle={() => setPanelOpen(value => !value)}
      settingsIcon={<Type size={18} />}
      picker={
        <>
          <button type="button" data-poetry-back onClick={onBack} aria-label={t('bayanBack')} title={t('bayanBack')} className={BAR_ICON}>
            <ArrowLeft className="size-[18px] rtl:-scale-x-100" aria-hidden="true" />
          </button>
          <span data-poetry-bar-title="true" className="min-w-0 truncate font-display text-lg font-semibold leading-relaxed">
            <bdi>{poem.title || poem.poet_name}</bdi>
          </span>
          {poem.title && poem.poet_name && (
            <button
              type="button"
              data-poetry-poet
              disabled={!poem.poet_id}
              onClick={() => { if (poem.poet_id) onPoet?.(poem.poet_id); }}
              className="min-w-0 truncate rounded-lg px-1 text-sm text-citation enabled:cursor-pointer enabled:hover:underline focus-visible:outline-2 focus-visible:outline-focus"
            >
              <bdi>— {poem.poet_name}</bdi>
            </button>
          )}
        </>
      }
      actions={<ListItemControls item={poemListItem} heldBy={poemMembership[poemRef] ?? []} lists={lists} />}
      settings={
        <div className="flex flex-col gap-3" data-poetry-reading-options>
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-muted">{t('bayanFont')}</span>
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-canvas p-1" role="group" aria-label={t('bayanFont')}>
              {fonts.map(([value, key]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={font === value}
                  onClick={() => setFont(value)}
                  className={`border-0 px-2 py-1.5 text-xs font-medium transition-colors ${font === value ? 'bg-surface text-main shadow-xs' : 'bg-transparent text-muted hover:text-main'}`}
                >
                  {t(key)}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-muted">{t('bayanFontSize')}</span>
            <div className="grid grid-cols-3 items-center gap-1 rounded-xl bg-canvas p-1">
              <button type="button" disabled={size <= POETRY_SIZE_MIN} aria-label={t('bayanDecreaseSize')} onClick={() => changeSize(size - 2)} className="border-0 bg-transparent py-1.5 text-xs font-medium text-main hover:bg-surface disabled:opacity-40">A−</button>
              <span className="text-center text-xs font-semibold tabular-nums text-main">{size}</span>
              <button type="button" disabled={size >= POETRY_SIZE_MAX} aria-label={t('bayanIncreaseSize')} onClick={() => changeSize(size + 2)} className="border-0 bg-transparent py-1.5 text-xs font-medium text-main hover:bg-surface disabled:opacity-40">A+</button>
            </div>
          </div>
          <div className="space-y-1 border-t border-subtle pt-2">
            {poem.language === 'ar' && toggleSwitch(diacritics, () => setDiacritics(v => !v), t('bayanDiacritics'))}
            {toggleSwitch(numbers, () => setNumbers(v => !v), t('bayanLineNumbers'))}
            {paired && toggleSwitch(justify, () => setJustify(v => !v), t('bayanHalvesEqualWidth'))}
          </div>
        </div>
      }
      menu={
        <Menu
          portal
          align="end"
          items={poemMenuItems}
          trigger={({ onClick, ref, ...props }) => (
            <button
              type="button"
              ref={ref}
              onClick={onClick}
              {...props}
              data-poetry-more-menu
              aria-label={t('todayMoreActions')}
              title={t('todayMoreActions')}
              className={BAR_ICON}
            >
              <Ellipsis className="size-[18px]" aria-hidden="true" />
            </button>
          )}
        />
      }
    />
    {selection && <div role="toolbar" data-poetry-selection-toolbar aria-label={t('bayanSelectVerse')} className="absolute inset-x-4 top-20 z-20 flex flex-wrap gap-3 rounded-xl border border-subtle bg-surface p-3 pe-12 shadow-lg">
      <button type="button" data-poetry-selection-close onClick={() => { setSelection(null); setSaved(false); setCopied(false); }} title={t('bayanSelectionClose')} aria-label={t('bayanSelectionClose')} className="absolute end-2 top-2 rounded-lg p-2 text-muted hover:bg-canvas focus-visible:outline-2 focus-visible:outline-pale-sky-500"><X size={16} aria-hidden="true" /></button>
      <button type="button" onClick={() => void copySelection()}>{t('bayanCopyVerse')}</button>
      <button type="button" onClick={() => void saveSelection('note')}>{t('bayanSaveNote')}</button>
      <button type="button" onClick={() => void saveSelection('quote')}>{t('bayanSaveQuote')}</button>
      <button type="button" onClick={() => void saveSelection('bookmark')}>{t('bayanSaveBookmark')}</button>
      <label className="w-full text-sm">{t('bayanPersonalNote')}<textarea rows={2} maxLength={50000} value={personalNote} onChange={event => setPersonalNote(event.target.value)} className="block w-full rounded border border-subtle bg-canvas p-2 text-start" dir="auto" /></label>
      {(saved || copied) && <p role="status" className="w-full text-sm text-primary-text">{t(saved ? 'bayanSaved' : 'bayanCopied')}</p>}
      {poem.language === 'en' && <EnglishPoetryNarration key={selection.join(':')} sentences={selectedRows.map(row => row.sadr)} />}
    </div>}
    {panelOpen && <IslamicReaderPanel active={readerTab} onTab={tab => { setReaderTab(tab); }} onClose={() => setPanelOpen(false)} t={t} tabs={POEM_TABS} labels={POEM_TAB_LABELS}>
      {readerTab === 'commentary' && <p dir="auto" className="whitespace-pre-wrap font-reading text-xl leading-[2.4]">{description || t('quranWordUnavailable')}</p>}
      {readerTab === 'notes' && <SavedPoetryNotes poem={poem} />}
      <PoetryNarrations key={poem.id} poem={poem} hidden={readerTab !== 'recitation'} />
      {readerTab === 'related' && <PoetBiography poem={poem} onPoet={onPoet} onClose={() => setPanelOpen(false)} />}
    </IslamicReaderPanel>}
    <div ref={poemScroller} className="min-h-0 flex-1 overflow-y-auto px-4 py-5">
      <div data-poetry-header className="mx-auto mb-5 max-w-3xl text-center">
        <ContextMenu items={titleMenu} data-poem-heading><h1 dir="auto" className="mb-1 text-2xl sm:text-3xl font-semibold leading-[1.7]">{poem.title || poem.poet_name}</h1></ContextMenu>
        <ContextMenu items={deckMenu} data-poem-poet dir="auto" className="mb-1.5 text-base text-muted">
          <button type="button" className="rounded px-1 text-primary-text hover:underline focus-visible:outline-2 focus-visible:outline-focus" onClick={() => { setPanelOpen(true); setReaderTab('related'); }}>{poem.poet_name}</button>
          {poem.poet_era && <> · {poem.poet_era}</>}
        </ContextMenu>
        <div data-poetry-meta-line className="inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-muted">
          <span>{quietMeta.map((part, index) => <React.Fragment key={index}>{index > 0 && ' · '}<bdi>{part}</bdi></React.Fragment>)}</span>
          <button
            type="button"
            data-poetry-info-button
            onClick={() => setInfoOpen(true)}
            aria-label={t('bayanWhereItComesFrom')}
            title={t('bayanWhereItComesFrom')}
            className="inline-flex size-6 items-center justify-center rounded-full text-muted hover:bg-surface hover:text-main focus-visible:outline-2 focus-visible:outline-focus"
          >
            <Info size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
      {description && <details data-poetry-commentary className="mx-auto mb-5 max-w-3xl rounded-xl border border-subtle bg-surface p-3"><summary className="cursor-pointer font-semibold">{t('bayanDescription')}</summary><p dir="auto" className="mt-2 whitespace-pre-wrap break-words leading-loose">{description}</p></details>}
      <div ref={listElement} data-poetry-poem dir={poem.language === 'ar' ? 'rtl' : 'ltr'} style={{ fontFamily: `"Baglib Poetry ${font}", serif`, fontSize: `${size}px` }} className="mx-auto w-full max-w-4xl font-serif leading-[2.4] md:px-28" data-poetry-size={size}>
        {rows.slice(offset, offset + 100).map(row => {
          if (row.kind === 'single' && !row.sadr.trim()) return <div key={row.index} aria-hidden="true" className="h-6" />;
          const selected = !!selection && row.index >= selection[0] && row.index <= selection[1];
          const number = lineNumber(row);
          const versePayload = () => {
            const picked = selected && selection ? rows.slice(selection[0], selection[1] + 1) : [row];
            const bayts = picked.filter(item => item.sadr.trim() || item.ajuz?.trim());
            return createPoetryVersePayload({ poemId: poem.id, from: bayts[0]?.sourceFrom ?? row.sourceFrom, to: bayts[bayts.length - 1]?.sourceTo ?? row.sourceTo, poetName: poem.poet_name || '', poemTitle: poem.title || '', verses: bayts.map(item => ({ sadr: item.sadr, ajuz: item.ajuz || '' })) });
          };
          const lineTarget = 'poetry:ashaar:' + poem.id + ':' + row.sourceFrom + ':' + row.sourceTo, lineLabel = [poem.poet_name, poem.title].filter(Boolean).join(' — ');
          const poetLabel = poem.poet_name || poem.title || lineLabel;
          const noteLines = selected && selectedRows.length > 1 ? 'poetry:ashaar:' + poem.id + ':' + selectedRows[0].sourceFrom + ':' + selectedRows[selectedRows.length - 1].sourceTo : lineTarget;
          // KEY-819: the app's one menu; the keys of a line are beside what they do.
          return <ContextMenu onOpenMenu={() => { const some = chosenWords(row.index), word = some ? null : pressedWord(pressedAt.current);
            // KEY-838: a note is on the words that are chosen in the line, or on all the lines that are.
            return oneMenu({
            open: [{ id: 'select', label: t('bayanSelectVerse'), icon: <SquareCheck size={15} />, shortcut: shortcutHint('poetry-select'), onClick: () => lineHandlers.select(row) }],
            keep: [
              listsItem(poemListItem, lists, poemMembership[poemRef] ?? [], t),
              highlightItems(row),
              { id: 'note', label: t('quranTakeNote'), icon: <NotebookPen size={15} />, onClick: () => some ? passageNote(`${lineTarget}#w${some.from}${some.to > some.from ? `-${some.to}` : ''}`, `${poetLabel} · ${some.text}`, some.text) : passageNote(noteLines, poetLabel) },
              ...(word ? [{ id: 'note-word', label: t('noteOnWord'), icon: <NotebookPen size={15} />, onClick: () => passageNote(`${lineTarget}#w${word.index}`, `${poetLabel} · ${word.text}`, word.text) }] : []),
            ],
            take: [{ id: 'copy', label: t('sunnahCopy'), icon: <Copy size={15} />, shortcut: shortcutHint('poetry-copy'), onClick: () => lineHandlers.copy(row) }],
            more: [
              { id: 'copy-line', label: t('poetryCopyHalf'), icon: <Copy size={15} />, onClick: () => copyRow({ sadr: row.sadr, ajuz: null }) },
              { id: 'share', label: t('sunnahShare'), icon: <Share2 size={15} />, shortcut: shortcutHint('poetry-share'), onClick: () => lineHandlers.share(row) },
              { id: 'saveNote', label: t('bayanSaveNote'), icon: <NotebookPen size={15} />, shortcut: shortcutHint('poetry-saveNote'), onClick: () => lineHandlers.saveNote(row) },
              { id: 'srs', label: t('ctxAddSrs'), icon: <Layers size={15} />, onClick: () => addPassageToSrs({ text: poetryCopyText([row], poem), sourceKind: 'poetry', sourceRef: lineTarget, sourceLabel: lineLabel, language: poem.language }) },
              { ...memoriseItem(row.index), icon: <EyeOff size={15} /> },
              { id: 'addToAi', label: t('ctxAddToAiConversation'), icon: <Sparkles size={15} />, onClick: () => requestAssistant({ sources: [{ target: lineTarget, label: lineLabel }] }) },
              { id: 'manuscript', label: t('ctxSendToManuscript'), icon: <FileText size={15} />, onClick: () => requestSendToManuscript(versePayload()) },
            ],
          }, t); }} onContextMenu={event => { pressedAt.current = { x: event.clientX, y: event.clientY }; }} key={row.index} data-poetry-row data-poetry-row-index={row.index} data-poetry-kind={row.kind} data-actions-open={actionsRow === row.index} data-card-kind="poetry" data-card-ref={`poetry:${poem.id}:${row.index}`} data-card-label={[poem.poet_name, poem.title].filter(Boolean).join(' · ')} data-poetry-source-index={row.sourceFrom} data-poetry-mark={rowMark(row)} aria-selected={selected}
            onPointerDown={event => {
              pressedAt.current = { x: event.clientX, y: event.clientY };
              if (event.pointerType === 'touch' || event.pointerType === 'pen' || event.button !== 0 || (event.target as HTMLElement).closest('button')) return;
              const from = row.index;
              dragFrom.current = from;
              const move = (next: PointerEvent) => {
                const over = (document.elementFromPoint(next.clientX, next.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-poetry-row-index]');
                const to = over ? Number(over.dataset.poetryRowIndex) : NaN;
                if (dragFrom.current === null || !Number.isFinite(to) || to === from) return;
                window.getSelection()?.removeAllRanges();
                setSelection([Math.min(from, to), Math.max(from, to)]);
              };
              document.addEventListener('pointermove', move);
              document.addEventListener('pointerup', () => document.removeEventListener('pointermove', move), { once: true });
            }} ref={row.index === targetRow ? targetElement : undefined} tabIndex={row.index === activeRow ? 0 : -1}
            onFocus={() => setActiveRow(row.index)}
            onKeyDown={event => {
              if (event.target !== event.currentTarget) return;
              if (event.key === 'ArrowDown') { event.preventDefault(); moveFocus(row.index + 1); return; }
              if (event.key === 'ArrowUp') { event.preventDefault(); moveFocus(row.index - 1); return; }
              const shortcut = shortcutForEvent(event, 'poetry-line');
              const action = POETRY_LINE_ACTIONS.find(entry => 'poetry-' + entry.id === shortcut?.id);
              if (action) { event.preventDefault(); runPoetryLineAction(action.id, row, lineHandlers); }
            }}
            className={`group relative rounded-xl px-6 outline-none max-sm:py-3 ${stacked && row.kind === 'hemistichs' ? 'py-3' : 'py-1'} transition-colors hover:bg-surface focus-visible:bg-surface focus-visible:ring-2 focus-visible:ring-focus sm:px-8 ${selected ? 'bg-primary/10 ring-1 ring-primary/50' : ''}`}>
            {number && <span aria-hidden="true" data-poetry-line-number className="pointer-events-none absolute start-2 top-1/2 -translate-y-1/2 text-xs leading-none text-muted/70 tabular-nums">{number}</span>}
            {poetryRowCount(noteCounts, poem.id, row.sourceFrom, row.sourceTo) > 0 && <NoteMarker className="absolute start-1 top-0 z-10" count={poetryRowCount(noteCounts, poem.id, row.sourceFrom, row.sourceTo)} t={t} onOpen={() => passageNote('poetry:ashaar:' + poem.id + ':' + row.sourceFrom + ':' + row.sourceTo, [poem.poet_name, poem.title].filter(Boolean).join(' — ') + (number ? ' · ' + number : ''), poetryCopyText([row], poem))} />}
            <div data-poetry-line data-poetry-stacked={row.kind === 'hemistichs' && stacked ? '' : undefined} className={poetryRowLineClass(row.kind, centred, stacked)}>
              <span data-poetry-hemistich="sadr" aria-label={row.kind === 'hemistichs' ? t('bayanSadr') : undefined} className="block min-w-0 cursor-text select-text whitespace-pre-wrap break-words px-1 py-0.5" style={halfStyle}>{halfWords(row, row.sadr, 0)}</span>
              {row.ajuz !== null && <span data-poetry-hemistich="ajuz" aria-label={t('bayanAjuz')} className="block min-w-0 cursor-text select-text whitespace-pre-wrap break-words px-1 py-0.5" style={halfStyle}>{halfWords(row, row.ajuz, poetryWords(row.sadr).length)}</span>}
            </div>
            {/* BYN-03: Three quiet buttons in the free margin beside the verse so the rhyme is never covered. */}
            <div
              role="group"
              aria-label={t('bayanLineActions')}
              data-poetry-line-actions
              data-open={actionsRow === row.index}
              className="pointer-events-none absolute top-1/2 -translate-y-1/2 md:end-full md:pe-2 max-md:static max-md:mt-1 max-md:translate-y-0 max-md:justify-end flex items-center opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 data-[open=true]:pointer-events-auto data-[open=true]:opacity-100"
            >
              <div className="inline-flex items-center gap-0.5 rounded-lg border border-subtle bg-surface-raised p-0.5 text-base leading-none shadow-sm">
                <button
                  type="button"
                  tabIndex={row.index === activeRow ? 0 : -1}
                  title={t('quranTakeNote')}
                  aria-label={t('quranTakeNote')}
                  onClick={() => { passageNote(noteLines, poetLabel, poetryCopyText([row], poem)); setActionsRow(null); }}
                  className="inline-flex size-8 items-center justify-center rounded-md text-muted hover:bg-canvas hover:text-primary-text focus-visible:outline-2 focus-visible:outline-focus"
                >
                  <NotebookPen size={15} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  tabIndex={row.index === activeRow ? 0 : -1}
                  title={t('bayanCopyVerse')}
                  aria-label={t('bayanCopyVerse')}
                  onClick={() => { lineHandlers.copy(row); setActionsRow(null); }}
                  className="inline-flex size-8 items-center justify-center rounded-md text-muted hover:bg-canvas hover:text-primary-text focus-visible:outline-2 focus-visible:outline-focus"
                >
                  <Copy size={15} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  tabIndex={row.index === activeRow ? 0 : -1}
                  title={t('ribbonMoreActions')}
                  aria-label={t('ribbonMoreActions')}
                  onClick={event => {
                    const surface = event.currentTarget.closest('[data-context-surface]');
                    const rect = event.currentTarget.getBoundingClientRect();
                    surface?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: rect.x, clientY: rect.bottom }));
                    setActionsRow(null);
                  }}
                  className="inline-flex size-8 items-center justify-center rounded-md text-muted hover:bg-canvas hover:text-primary-text focus-visible:outline-2 focus-visible:outline-focus"
                >
                  <MoreHorizontal size={15} aria-hidden="true" />
                </button>
              </div>
            </div>
          </ContextMenu>;
        })}
      </div>
      {rows.length > 100 && (
        <div data-poetry-verses-pager className="mx-auto mt-6 flex max-w-md items-center justify-center gap-3">
          <button type="button" disabled={!offset} onClick={() => setOffset(value => Math.max(0, value - 100))} className="rounded-xl border border-subtle bg-surface px-4 py-2 text-sm font-medium text-main hover:bg-surface-raised disabled:opacity-40">{t('bayanPrevious')}</button>
          <button type="button" disabled={offset + 100 >= rows.length} onClick={() => setOffset(value => value + 100)} className="rounded-xl border border-subtle bg-surface px-4 py-2 text-sm font-medium text-main hover:bg-surface-raised disabled:opacity-40">{t('bayanNext')}</button>
        </div>
      )}
      {copied && !selection && <p role="status" className="mt-3 text-center text-xs text-primary-text">{t('bayanCopied')}</p>}
      {failed && <p role="alert" className="mt-3 text-center text-xs text-danger">{t('bayanUnavailable')}</p>}
      {saved && !selection && <p role="status" data-poetry-saved className="mt-3 text-center text-xs text-primary-text">{t('bayanSaved')}</p>}
    </div>
    <Modal open={infoOpen} onClose={() => setInfoOpen(false)} size="md" title={t('bayanWhereItComesFrom')}>
      <div className="space-y-3 text-sm" data-poetry-source-modal>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-xs">
          {poem.poet_era && <><dt className="text-muted">{t('bayanEra')}</dt><dd dir="auto">{poem.poet_era}</dd></>}
          {poem.meter && <><dt className="text-muted">{t('bayanMeter')}</dt><dd dir="auto">{poem.meter}</dd></>}
          {rhyme && <><dt className="text-muted">{t('bayanRhyme')}</dt><dd dir="auto">{rhyme}</dd></>}
          {poem.theme && <><dt className="text-muted">{t('bayanTheme')}</dt><dd dir="auto">{poem.theme}</dd></>}
          {poem.language_variant && poem.language_variant !== '-' && <><dt className="text-muted">{t('bayanLanguageType')}</dt><dd dir="auto">{poem.language_variant}</dd></>}
          {poem.poet_location && <><dt className="text-muted">{t('bayanLocation')}</dt><dd dir="auto">{poem.poet_location}</dd></>}
          <dt className="text-muted">{t('bayanVerseCount')}</dt><dd>{verseCountText}</dd>
        </dl>
        {(poem.source_url || poem.poet_url) ? (
          <div className="space-y-2 border-t border-subtle pt-3">
            {sourceButton(poem.source_url, 'bayanPoemSource')}
            {sourceButton(poem.poet_url, 'bayanPoetSource')}
          </div>
        ) : (
          <p className="border-t border-subtle pt-3 text-xs text-muted">{t('bayanNoSourceInfo')}</p>
        )}
      </div>
    </Modal>
    {poemDeck && <PoemDeckDialog open source={poemDeck} onClose={() => setPoemDeck(null)} />}
  </section>;
}
