/**
 * KEY-626..KEY-633: the physical-library scanner. A batch of cover photos is read in the background; the reader checks
 * each book, picks its cover (online picture by default, own photo as the alternative) and adds the books to the library.
 * Filed books can then get a digital copy of the same edition attached for quoting.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, BookPlus, Camera, CheckCircle2, ChevronRight, FileSearch, Image as ImageIcon, Loader2, RefreshCw, Smartphone, Sparkles, Trash2, Upload, X } from 'lucide-react';
import { Layer } from '../../ui/Layer';
import { Modal } from '../../ui/Modal';
import { useThemeLanguage } from '../../context/WorkspaceContext';
import type { TranslationKey } from '../../../translations';
import { localAssetUrl } from '../../../utils/file-path-helper';
import { prepareScanPhoto } from '../../../utils/scan-photo';
import { PhonePanel } from './PhonePanel';
import { bookCountLabel, formatLibraryNumber } from '../../../utils/book-count';
import { aiErrorText } from '../../ai/ai-error-text';
import { useAddons } from '../../features/useAddons';
import type { TranslationErrorCode } from '../../../../shared/translation-privacy';
import type { AISettings } from '../../../../shared/types/ai';
import {
  chosenCover, countScans, missingFields, onlineCoverWorse, visionConsented, visionKey,
  type CoverChoice, type ScanField, type ScanFields, type ScanItem, type ScanReason, type ScanSession, type ScanSessionSummary, type ScanStamp, type ScanStatus,
} from '../../../../shared/book-scanner';

interface BookScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Called after books were added or changed in the library. */
  onLibraryChanged: () => void;
}

type Filter = 'all' | 'review' | 'ready' | 'filed' | 'covers';

const DEFAULT_COVER_KEY = 'baglib.bookScanner.defaultCover';
const VISION_KEY = 'baglib.bookScanner.vision';
const STATUS_KEY: Record<ScanStatus, TranslationKey> = {
  queued: 'scannerStatusQueued', reading: 'scannerStatusReading', searching: 'scannerStatusSearching', ready: 'scannerStatusReady',
  review: 'scannerStatusReview', failed: 'scannerStatusFailed', filed: 'scannerStatusFiled', skipped: 'scannerStatusSkipped',
};
const REASON_KEY: Record<ScanReason, TranslationKey> = {
  'no-text': 'scannerReasonNoText', 'no-title': 'scannerReasonNoTitle', 'no-match': 'scannerReasonNoMatch', 'weak-match': 'scannerReasonWeakMatch',
  duplicate: 'scannerReasonDuplicate', 'same-volume-owned': 'scannerReasonSameVolumeOwned', 'invalid-volume': 'scannerReasonInvalidVolume', 'read-failed': 'scannerReasonReadFailed',
};
const FIELD_KEY: Partial<Record<ScanField, TranslationKey>> = {
  title: 'scannerFieldTitle', subtitle: 'scannerFieldSubtitle', authors: 'scannerFieldAuthors', muhaqqiq: 'scannerFieldMuhaqqiq',
  translators: 'scannerFieldTranslators', publisher: 'scannerFieldPublisher', edition: 'scannerFieldEdition', publicationYear: 'scannerFieldYear',
  yearLabel: 'scannerFieldYearLabel', language: 'scannerFieldLanguage', isbn: 'scannerFieldIsbn', seriesTitle: 'scannerFieldSeries',
  volumeNumber: 'scannerFieldVolume', totalVolumes: 'scannerFieldTotalVolumes', pagesCount: 'scannerFieldPages', description: 'scannerFieldDescription',
};
const STATUS_TONE: Record<ScanStatus, string> = {
  queued: 'bg-white/10 text-text-secondary', reading: 'bg-primary/15 text-primary', searching: 'bg-primary/15 text-primary',
  ready: 'bg-emerald-500/15 text-emerald-400', review: 'bg-amber-500/15 text-amber-400', failed: 'bg-red-500/15 text-red-400',
  filed: 'bg-sky-500/15 text-sky-400', skipped: 'bg-white/5 text-text-tertiary',
};
const working = (status: ScanStatus) => status === 'queued' || status === 'reading' || status === 'searching';
const savedDefaultCover = (): CoverChoice => (typeof localStorage !== 'undefined' && localStorage.getItem(DEFAULT_COVER_KEY) === 'photo' ? 'photo' : 'online');

/** The form keeps names as one comma-separated line; the scan stores lists. */
type Draft = Record<ScanField, string>;
const LIST_FIELDS: ScanField[] = ['authors', 'translators'];
const NUMBER_FIELDS: ScanField[] = ['publicationYear', 'totalVolumes', 'pagesCount'];
const toDraft = (fields: ScanFields): Draft => {
  const draft = {} as Draft;
  for (const key of Object.keys(FIELD_KEY) as ScanField[]) {
    const value = fields[key];
    draft[key] = Array.isArray(value) ? value.join('، ') : value === undefined ? '' : String(value);
  }
  return draft;
};
const fromDraft = (draft: Draft, base: ScanFields): ScanFields => {
  const out: Record<string, unknown> = { ...base };
  for (const key of Object.keys(FIELD_KEY) as ScanField[]) {
    const value = (draft[key] ?? '').trim();
    if (LIST_FIELDS.includes(key)) out[key] = value ? value.split(/[،,;]/u).map(name => name.trim()).filter(Boolean) : undefined;
    else if (NUMBER_FIELDS.includes(key)) out[key] = value ? Number(value.replace(/[٠-٩]/gu, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))) : undefined;
    else out[key] = value || undefined;
  }
  return out as ScanFields;
};

export const BookScannerModal: React.FC<BookScannerModalProps> = ({ isOpen, onClose, onLibraryChanged }) => {
  const { t, dir, lang } = useThemeLanguage();
  const api = window.electronAPI.bookScanner;
  const [sessions, setSessions] = useState<ScanSessionSummary[]>([]);
  const [session, setSession] = useState<ScanSession | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<Filter>('all');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(0);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newStamp, setNewStamp] = useState<ScanStamp>({});
  const [newDefault, setNewDefault] = useState<CoverChoice>(savedDefaultCover);
  const [newVision, setNewVision] = useState(() => typeof localStorage !== 'undefined' && localStorage.getItem(VISION_KEY) === 'on');
  const { isEnabled: addonEnabled } = useAddons();
  const fileInput = useRef<HTMLInputElement>(null);
  const sessionId = session?.id;

  const loadSessions = useCallback(async () => { try { setSessions(await api.listSessions()); } catch { setMessage(t('scannerFailed')); } }, [api, t]);
  const openSession = useCallback(async (id: string) => {
    try { setSession(await api.getSession(id)); setSelectedId(null); setChecked(new Set()); setFilter('all'); } catch { setMessage(t('scannerFailed')); }
  }, [api, t]);

  useEffect(() => { if (isOpen) void loadSessions(); }, [isOpen, loadSessions]);
  useEffect(() => { if (!sessionId || !isOpen) setPhoneOpen(false); }, [sessionId, isOpen]);

  // The background queue reports each change; a null item means "read the whole session again".
  useEffect(() => {
    if (!isOpen) return undefined;
    return api.onChanged(event => {
      if (event.sessionId !== sessionId) return;
      if (event.item) {
        const changed = event.item;
        setSession(current => current && ({ ...current, items: current.items.some(item => item.id === changed.id) ? current.items.map(item => item.id === changed.id ? changed : item) : [...current.items, changed] }));
      } else if (sessionId) {
        void api.getSession(sessionId).then(setSession).catch(() => undefined);
      }
    });
  }, [api, isOpen, sessionId]);

  const items = session?.items ?? [];
  const counts = useMemo(() => countScans(items), [items]);
  const coverCheck = (item: ScanItem) => item.status !== 'skipped' && !working(item.status) && (!item.onlineCover || onlineCoverWorse(item.onlineCover.size, item.photo.size));
  const shown = items.filter(item => filter === 'all' ? true : filter === 'review' ? item.status === 'review' || item.status === 'failed' : filter === 'covers' ? coverCheck(item) : item.status === filter);
  const selected = items.find(item => item.id === selectedId) ?? null;

  if (!isOpen) return null;

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try { await work(); } catch { setMessage(t('scannerFailed')); } finally { setBusy(false); }
  };

  /** Turning Gemini on needs the AI add-on, a saved Gemini key (any main provider) and the reader's yes to sending photos to Google. */
  const visionAllowed = async (): Promise<boolean> => {
    const settings = addonEnabled('ai') ? await window.electronAPI.ai.getSettings().catch(() => null) as AISettings | null : null;
    if (!settings || settings.enabled !== true || !visionKey(settings)) { setMessage(t('scannerVisionNeedsGemini')); return false; }
    if (visionConsented(settings)) return true;
    if (!window.confirm(t('scannerVisionConsent'))) return false;
    const saved = await window.electronAPI.ai.saveSettings({ visionConsent: 'gemini' }) as AISettings;
    window.dispatchEvent(new Event('baglib:ai-settings-changed'));
    return visionConsented(saved);
  };
  const chooseVision = async (on: boolean, apply: (on: boolean) => Promise<void> | void) => {
    if (on && !(await visionAllowed())) return;
    setMessage(null);
    localStorage.setItem(VISION_KEY, on ? 'on' : 'off');
    await apply(on);
  };

  const createSession = () => run(async () => {
    localStorage.setItem(DEFAULT_COVER_KEY, newDefault);
    const created = await api.createSession(newName.trim(), newStamp, newDefault, newVision && await visionAllowed());
    setNewName('');
    setSession(created);
    void loadSessions();
  });

  const addPhotos = async (files: FileList | null) => {
    if (!files?.length || !session) return;
    let failed = 0;
    setAdding(files.length);
    for (const file of Array.from(files)) {
      try { const prepared = await prepareScanPhoto(file); await api.addPhoto(session.id, prepared.photo, file.name, prepared.ocr); } catch { failed++; }
      setAdding(left => left - 1);
    }
    if (failed) setMessage(t('scannerPhotoFailed'));
  };

  const fileBooks = (ids?: string[]) => run(async () => {
    if (!session) return;
    const outcomes = await api.file(session.id, ids);
    const added = outcomes.filter(outcome => outcome.workId).length;
    const errors = outcomes.filter(outcome => outcome.error).length;
    setMessage([added ? t('scannerFiledToast', { books: bookCountLabel(added, lang, t) }) : '', errors ? t('scannerFileErrors', { books: bookCountLabel(errors, lang, t) }) : ''].filter(Boolean).join(' '));
    if (added) onLibraryChanged();
  });

  const setDefaultCover = (choice: CoverChoice) => run(async () => {
    if (!session) return;
    localStorage.setItem(DEFAULT_COVER_KEY, choice);
    setSession(await api.updateSession(session.id, { defaultCover: choice }));
  });

  const toggleChecked = (id: string) => setChecked(current => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  return (
    <Layer><div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <Modal asChild open onClose={onClose} label={t('scannerTitle')}><div
        className="relative flex flex-col w-full max-w-6xl h-[calc(100dvh-2rem)] bg-surface rounded-2xl shadow-2xl border border-white/10 overflow-hidden"
        dir={dir}
      >
        <header className="flex items-center justify-between gap-3 px-5 py-3 border-b border-white/10 bg-surface-raised">
          <div className="flex items-center gap-3 min-w-0">
            {session && (
              <button type="button" onClick={() => { setSession(null); void loadSessions(); }} aria-label={t('scannerBack')} title={t('scannerBack')} className="p-2 rounded-lg text-text-tertiary hover:text-text-primary hover:bg-white/5">
                <ArrowLeft className="w-5 h-5 rtl:rotate-180" />
              </button>
            )}
            <div className="p-2 rounded-xl bg-primary/10 text-primary"><Camera className="w-5 h-5" /></div>
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-text-primary truncate leading-relaxed">{session ? session.name : t('scannerTitle')}</h2>
              <p className="text-xs text-text-secondary truncate leading-relaxed">{session ? t('scannerCounts', { ready: counts.ready, review: counts.review + counts.failed, working: counts.working, filed: counts.filed }) : t('scannerDesc')}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label={t('close')} className="p-2 rounded-lg text-text-tertiary hover:text-text-primary hover:bg-white/5"><X className="w-5 h-5" /></button>
        </header>

        {message && (
          <div role="status" className="flex items-center justify-between gap-3 px-5 py-2 text-sm bg-primary/10 text-text-primary border-b border-white/10">
            <span className="leading-relaxed">{message}</span>
            <button type="button" onClick={() => setMessage(null)} aria-label={t('close')} className="p-1 rounded text-text-tertiary hover:text-text-primary"><X className="w-4 h-4" /></button>
          </div>
        )}

        {!session ? (
          <div className="flex-1 overflow-y-auto p-6 grid gap-6 md:grid-cols-2 items-start">
            <section className="self-start space-y-4 rounded-xl border border-white/10 bg-surface-raised p-5">
              <h3 className="font-semibold text-text-primary">{t('scannerNewBatch')}</h3>
              <label className="block text-sm text-text-secondary space-y-1">
                <span>{t('scannerBatchName')}</span>
                <input value={newName} onChange={event => setNewName(event.target.value)} placeholder={t('scannerBatchNamePlaceholder')} className="w-full rounded-lg bg-canvas border border-white/10 px-3 py-2 text-text-primary" />
              </label>
              <fieldset className="space-y-2">
                <legend className="text-sm text-text-secondary">{t('scannerWhere')}</legend>
                <div className="grid grid-cols-2 gap-2">
                  {(['room', 'bookcase', 'shelf', 'shelfSection'] as const).map(key => (
                    <label key={key} className="block text-xs text-text-tertiary space-y-1">
                      <span>{t(key === 'room' ? 'scannerRoom' : key === 'bookcase' ? 'scannerBookcase' : key === 'shelf' ? 'scannerShelf' : 'scannerShelfSection')}</span>
                      <input value={newStamp[key] ?? ''} onChange={event => setNewStamp(current => ({ ...current, [key]: event.target.value }))} className="w-full rounded-lg bg-canvas border border-white/10 px-3 py-1.5 text-sm text-text-primary" />
                    </label>
                  ))}
                </div>
              </fieldset>
              <CoverDefault value={newDefault} onChange={setNewDefault} t={t} />
              <VisionSwitch value={newVision} onChange={on => void chooseVision(on, setNewVision)} t={t} />
              <button type="button" disabled={busy} onClick={() => void createSession()} className="w-full rounded-lg bg-primary text-white py-2 font-medium disabled:opacity-50">{t('scannerStart')}</button>
            </section>
            <section className="space-y-3">
              <h3 className="font-semibold text-text-primary">{t('scannerPrevious')}</h3>
              {sessions.length === 0 && <p className="text-sm text-text-tertiary leading-relaxed">{t('scannerEmpty')}</p>}
              <ul className="space-y-2">
                {sessions.map(entry => (
                  <li key={entry.id} className="flex items-center gap-2 rounded-xl border border-white/10 bg-surface-raised px-4 py-3">
                    <button type="button" onClick={() => void openSession(entry.id)} className="flex-1 min-w-0 text-start">
                      <div className="font-medium text-text-primary truncate leading-relaxed">{entry.name}</div>
                      <div className="text-xs text-text-tertiary">{t('scannerBatchSummary', { books: bookCountLabel(entry.total, lang, t), filed: formatLibraryNumber(entry.filed, lang) })} · {new Date(entry.createdAt).toLocaleDateString(dir === 'rtl' ? 'ar' : 'en')}</div>
                    </button>
                    <button type="button" title={t('scannerDeleteBatch')} aria-label={t('scannerDeleteBatch')} onClick={() => { if (window.confirm(t('scannerDeleteBatchConfirm'))) void run(async () => { await api.removeSession(entry.id); await loadSessions(); }); }} className="p-2 rounded-lg text-text-tertiary hover:text-red-400 hover:bg-white/5"><Trash2 className="w-4 h-4" /></button>
                    <ChevronRight className="w-4 h-4 text-text-tertiary rtl:rotate-180" />
                  </li>
                ))}
              </ul>
            </section>
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col">
            <div className="flex flex-wrap items-center gap-2 px-5 py-2 border-b border-white/10">
              <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={event => { void addPhotos(event.target.files); event.target.value = ''; }} />
              <button type="button" onClick={() => fileInput.current?.click()} className="inline-flex items-center gap-2 rounded-lg bg-primary text-white px-3 py-1.5 text-sm font-medium">
                {adding > 0 ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}{t('scannerAddPhotos')}
              </button>
              <button type="button" onClick={() => setPhoneOpen(true)} data-testid="scanner-phone-open" className="inline-flex items-center gap-2 rounded-lg border border-primary/40 text-primary px-3 py-1.5 text-sm font-medium hover:bg-primary/10">
                <Smartphone className="w-4 h-4" />{t('scannerPhone')}
              </button>
              <button type="button" disabled={busy || counts.ready === 0} onClick={() => void fileBooks()} className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/40 text-emerald-400 px-3 py-1.5 text-sm font-medium disabled:opacity-40">
                <BookPlus className="w-4 h-4" />{t('scannerFileReady', { count: counts.ready })}
              </button>
              <div className="ms-auto flex flex-wrap items-center gap-3">
                <VisionSwitch value={Boolean(session.vision)} onChange={on => void chooseVision(on, async value => { setSession(await api.updateSession(session.id, { vision: value })); })} t={t} compact />
                <CoverDefault value={session.defaultCover} onChange={choice => void setDefaultCover(choice)} t={t} compact />
              </div>
            </div>
            <div role="tablist" className="flex gap-1 px-5 pt-2 overflow-x-auto">
              {(['all', 'review', 'ready', 'filed', 'covers'] as Filter[]).map(key => (
                <button key={key} type="button" role="tab" aria-selected={filter === key} onClick={() => setFilter(key)} className={`px-3 py-1.5 rounded-lg text-sm whitespace-nowrap ${filter === key ? 'bg-primary/15 text-primary font-medium' : 'text-text-secondary hover:bg-white/5'}`}>
                  {t(key === 'all' ? 'scannerFilterAll' : key === 'review' ? 'scannerFilterReview' : key === 'ready' ? 'scannerFilterReady' : key === 'filed' ? 'scannerFilterFiled' : 'scannerFilterCovers')}
                </button>
              ))}
            </div>
            {filter === 'covers' && <p className="px-5 pt-2 text-xs text-text-tertiary leading-relaxed">{t('scannerCoversHint')}</p>}
            {checked.size > 1 && session && <SetBar count={checked.size} t={t} onClear={() => setChecked(new Set())} onApply={set => void run(async () => { setSession(await api.applySet(session.id, [...checked], set)); setChecked(new Set()); })} />}
            <div className="flex-1 min-h-0 grid md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
              <div className="overflow-y-auto p-4 border-e border-white/10">
                {items.length === 0 ? (
                  <button type="button" onClick={() => fileInput.current?.click()} className="w-full h-48 rounded-xl border-2 border-dashed border-white/15 flex flex-col items-center justify-center gap-2 text-text-tertiary hover:text-text-primary">
                    <Camera className="w-8 h-8" /><span className="text-sm px-6 text-center leading-relaxed">{t('scannerEmpty')}</span>
                  </button>
                ) : (
                  <ul className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                    {shown.map(item => (
                      <li key={item.id} className={`relative rounded-xl overflow-hidden border ${item.id === selectedId ? 'border-primary' : 'border-white/10'} bg-surface-raised`}>
                        <button type="button" onClick={() => setSelectedId(item.id)} className="block w-full text-start">
                          <img src={localAssetUrl(chosenCover(item, session.defaultCover).path)} alt="" className="w-full aspect-[2/3] object-cover bg-canvas" loading="lazy" />
                          <div className="p-2 space-y-1">
                            <div className="text-xs font-medium text-text-primary line-clamp-2 leading-relaxed" dir="auto">{item.fields.title || item.name}</div>
                            <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] ${STATUS_TONE[item.status]}`}>
                              {working(item.status) && <Loader2 className="w-3 h-3 animate-spin" />}{t(STATUS_KEY[item.status])}
                            </span>
                          </div>
                        </button>
                        {item.status !== 'filed' && (
                          <input type="checkbox" aria-label={t('scannerSelect')} checked={checked.has(item.id)} onChange={() => toggleChecked(item.id)} className="absolute top-2 start-2 w-4 h-4 accent-primary" />
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="overflow-y-auto p-5">
                {selected ? (
                  <ScanEditor key={selected.id} item={selected} session={session} busy={busy} t={t} setMessage={setMessage} run={run} onFile={() => void fileBooks([selected.id])} onLibraryChanged={onLibraryChanged} onRemoved={() => setSelectedId(null)} />
                ) : (
                  <p className="text-sm text-text-tertiary leading-relaxed">{items.length ? t('scannerPickBook') : t('scannerImprintHint')}</p>
                )}
              </div>
            </div>
          </div>
        )}
        {phoneOpen && session && (
          <PhonePanel sessionId={session.id} t={t} onClose={idle => { setPhoneOpen(false); if (idle) setMessage(t('scannerPhoneStopped')); }} />
        )}
      </div></Modal>
    </div></Layer>
  );
};

type T = (key: TranslationKey, params?: Record<string, string | number>) => string;

const CoverDefault: React.FC<{ value: CoverChoice; onChange: (choice: CoverChoice) => void; t: T; compact?: boolean }> = ({ value, onChange, t, compact }) => (
  <fieldset className={compact ? 'flex items-center gap-2 text-sm' : 'space-y-2'}>
    <legend className={compact ? 'sr-only' : 'text-sm text-text-secondary'}>{t('scannerDefaultCover')}</legend>
    {compact && <span className="text-text-secondary">{t('scannerDefaultCover')}</span>}
    <div className="inline-flex rounded-lg border border-white/10 overflow-hidden">
      {(['online', 'photo'] as CoverChoice[]).map(choice => (
        <button key={choice} type="button" aria-pressed={value === choice} onClick={() => onChange(choice)} className={`px-3 py-1.5 text-sm ${value === choice ? 'bg-primary text-white' : 'text-text-secondary hover:bg-white/5'}`}>
          {t(choice === 'online' ? 'scannerCoverOnline' : 'scannerCoverPhoto')}
        </button>
      ))}
    </div>
    {!compact && <p className="text-xs text-text-tertiary leading-relaxed">{t('scannerDefaultCoverHint')}</p>}
  </fieldset>
);

/** KEY-629: read covers with Gemini (the reader's own key) instead of local OCR. */
const VisionSwitch: React.FC<{ value: boolean; onChange: (on: boolean) => void; t: T; compact?: boolean }> = ({ value, onChange, t, compact }) => (
  <div className={compact ? 'flex items-center gap-2 text-sm' : 'space-y-1'}>
    <label className="inline-flex items-center gap-2 text-sm text-text-primary cursor-pointer" title={compact ? t('scannerVisionHint') : undefined}>
      <input type="checkbox" role="switch" checked={value} onChange={event => onChange(event.target.checked)} className="w-4 h-4 accent-primary" />
      <Sparkles className="w-4 h-4 text-primary" />{t('scannerVision')}
    </label>
    {!compact && <p className="text-xs text-text-tertiary leading-relaxed">{t('scannerVisionHint')}</p>}
  </div>
);

const SetBar: React.FC<{ count: number; t: T; onClear: () => void; onApply: (set: ScanFields) => void }> = ({ count, t, onClear, onApply }) => {
  const [title, setTitle] = useState('');
  const [total, setTotal] = useState('');
  const [author, setAuthor] = useState('');
  return (
    <div className="mx-5 mt-2 flex flex-wrap items-end gap-2 rounded-xl border border-primary/30 bg-primary/5 p-3 text-sm">
      <span className="font-medium text-text-primary">{t('scannerSelected', { count })}</span>
      <span className="text-xs text-text-tertiary basis-full leading-relaxed">{t('scannerSetHint')}</span>
      <input aria-label={t('scannerFieldSeries')} placeholder={t('scannerFieldSeries')} value={title} onChange={event => setTitle(event.target.value)} dir="auto" className="flex-1 min-w-40 rounded-lg bg-canvas border border-white/10 px-2 py-1.5" />
      <input aria-label={t('scannerFieldAuthors')} placeholder={t('scannerFieldAuthors')} value={author} onChange={event => setAuthor(event.target.value)} dir="auto" className="flex-1 min-w-32 rounded-lg bg-canvas border border-white/10 px-2 py-1.5" />
      <input aria-label={t('scannerFieldTotalVolumes')} placeholder={t('scannerFieldTotalVolumes')} value={total} onChange={event => setTotal(event.target.value)} inputMode="numeric" className="w-28 rounded-lg bg-canvas border border-white/10 px-2 py-1.5" />
      <button type="button" onClick={() => onApply({ seriesTitle: title.trim() || undefined, totalVolumes: total.trim() ? Number(total) : undefined, authors: author.trim() ? [author.trim()] : undefined })} className="rounded-lg bg-primary text-white px-3 py-1.5">{t('scannerApplySet')}</button>
      <button type="button" onClick={onClear} className="rounded-lg px-3 py-1.5 text-text-secondary hover:bg-white/5">{t('scannerClearSelection')}</button>
    </div>
  );
};

interface EditorProps {
  item: ScanItem;
  session: ScanSession;
  busy: boolean;
  t: T;
  setMessage: (text: string | null) => void;
  run: (work: () => Promise<void>) => Promise<void>;
  onFile: () => void;
  onLibraryChanged: () => void;
  onRemoved: () => void;
}

const ScanEditor: React.FC<EditorProps> = ({ item, session, busy, t, setMessage, run, onFile, onLibraryChanged, onRemoved }) => {
  const api = window.electronAPI.bookScanner;
  const [draft, setDraft] = useState<Draft>(() => toDraft(item.fields));
  const [digitalBusy, setDigitalBusy] = useState<string | null>(null);
  const imprintInput = useRef<HTMLInputElement>(null);
  const fieldsKey = JSON.stringify(item.fields);
  // A finished background read refreshes the form unless the reader is mid-edit.
  const dirty = JSON.stringify(fromDraft(draft, item.fields)) !== fieldsKey;
  useEffect(() => { if (!dirty) setDraft(toDraft(item.fields)); }, [fieldsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const choice = item.coverChoice ?? session.defaultCover;
  const filed = item.status === 'filed';
  const missing = missingFields(item.fields).map(key => FIELD_KEY[key] ? t(FIELD_KEY[key]!) : key);
  const worse = item.onlineCover && onlineCoverWorse(item.onlineCover.size, item.photo.size);

  const save = () => run(async () => { await api.updateItem(session.id, item.id, { fields: fromDraft(draft, item.fields) }); setMessage(t('scannerSaved')); });
  const pickCover = (next: CoverChoice) => run(async () => { await api.switchCover(session.id, item.id, next); if (filed) onLibraryChanged(); });
  const findDigital = async () => { setDigitalBusy('search'); try { await api.findDigital(session.id, item.id); } catch { setMessage(t('scannerFailed')); } finally { setDigitalBusy(null); } };
  const attach = async (candidateId: string) => {
    setDigitalBusy(candidateId);
    try { await api.attachDigital(session.id, item.id, candidateId); setMessage(t('scannerAttached')); onLibraryChanged(); } catch { setMessage(t('scannerAttachFailed')); } finally { setDigitalBusy(null); }
  };
  const addImprint = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    try { await api.addImprint(session.id, item.id, (await prepareScanPhoto(file)).photo); } catch { setMessage(t('scannerPhotoFailed')); }
  };

  const field = (key: ScanField, wide = false) => (
    <label key={key} className={`block text-xs text-text-tertiary space-y-1 ${wide ? 'sm:col-span-2' : ''}`}>
      <span>{t(FIELD_KEY[key]!)}{LIST_FIELDS.includes(key) && <span className="ms-1 opacity-70">({t('scannerNamesHint')})</span>}</span>
      {key === 'description' ? (
        <textarea value={draft[key]} onChange={event => setDraft(current => ({ ...current, [key]: event.target.value }))} dir="auto" rows={3} className="w-full rounded-lg bg-canvas border border-white/10 px-3 py-1.5 text-sm text-text-primary leading-relaxed" />
      ) : (
        <input value={draft[key]} onChange={event => setDraft(current => ({ ...current, [key]: event.target.value }))} dir="auto" inputMode={NUMBER_FIELDS.includes(key) ? 'numeric' : undefined} className="w-full rounded-lg bg-canvas border border-white/10 px-3 py-1.5 text-sm text-text-primary leading-relaxed" />
      )}
    </label>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs ${STATUS_TONE[item.status]}`}>{working(item.status) && <Loader2 className="w-3 h-3 animate-spin" />}{t(STATUS_KEY[item.status])}</span>
        <span className="text-xs text-text-tertiary">{item.matchProvider ? t('scannerMatchedFrom', { source: item.matchProvider }) : item.status !== 'queued' && item.status !== 'reading' ? t('scannerFromCoverOnly') : ''}</span>
        {item.confidence > 0 && <span className="text-xs text-text-tertiary">{t('scannerConfidence', { percent: Math.round(item.confidence * 100) })}</span>}
        {item.readBy === 'gemini' && <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 text-primary px-2 py-0.5 text-[11px]"><Sparkles className="w-3 h-3" />{t('scannerReadByGemini')}</span>}
      </div>
      {item.visionError && (
        <p className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs text-text-secondary leading-relaxed">
          {t('scannerVisionFallback')} {item.visionError === 'vision-empty' ? t('scannerVisionEmpty') : aiErrorText(item.visionError as TranslationErrorCode, t)}
        </p>
      )}
      {item.reasons.length > 0 && (
        <ul className="space-y-1 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-text-primary">
          {item.reasons.map(reason => <li key={reason} className="leading-relaxed">{t(REASON_KEY[reason])}</li>)}
          {item.duplicate && (
            <li className="pt-1 space-y-1">
              <div className="text-xs text-text-secondary" dir="auto">{t('scannerDuplicateOf', { title: item.duplicate.title })}</div>
              {!item.duplicate.physical && item.duplicate.workId && <div className="text-xs text-text-secondary">{t('scannerDuplicateDigital')}</div>}
              <label className="inline-flex items-center gap-2 text-xs"><input type="checkbox" checked={Boolean(item.keepDuplicate)} onChange={event => void run(async () => { await api.updateItem(session.id, item.id, { keepDuplicate: event.target.checked }); })} className="accent-primary" />{t('scannerKeepDuplicate')}</label>
            </li>
          )}
        </ul>
      )}

      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-text-primary">{t('scannerDefaultCover')}</h3>
        <div className="grid grid-cols-2 gap-3 max-w-md">
          {(['online', 'photo'] as CoverChoice[]).map(option => {
            const cover = option === 'online' ? item.onlineCover : item.photo;
            return (
              <button key={option} type="button" disabled={!cover || busy} aria-pressed={choice === option && Boolean(cover)} onClick={() => void pickCover(option)} className={`rounded-xl border p-2 text-start space-y-1 disabled:cursor-not-allowed ${choice === option && cover ? 'border-primary ring-1 ring-primary' : 'border-white/10'}`}>
                {cover ? <img src={localAssetUrl(cover.path)} alt="" className="w-full aspect-[2/3] object-contain bg-canvas rounded-lg" /> : <div className="w-full aspect-[2/3] rounded-lg bg-canvas flex items-center justify-center text-text-tertiary"><ImageIcon className="w-6 h-6" /></div>}
                <div className="text-xs font-medium text-text-primary">{t(option === 'online' ? 'scannerCoverOnline' : 'scannerCoverPhoto')}</div>
                <div className="text-[11px] text-text-tertiary" dir="ltr">{cover?.size ? `${cover.size.width}×${cover.size.height}` : option === 'online' ? t('scannerNoOnlineCover') : ''}</div>
              </button>
            );
          })}
        </div>
        {worse && <p className="text-xs text-amber-400 leading-relaxed">{t('scannerOnlineWorse')}</p>}
      </section>

      <section className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          {field('title', true)}{field('subtitle', true)}{field('authors')}{field('muhaqqiq')}{field('translators')}{field('publisher')}
          {field('edition')}{field('yearLabel')}{field('publicationYear')}{field('language')}{field('isbn')}{field('pagesCount')}
          {field('seriesTitle', true)}{field('volumeNumber')}{field('totalVolumes')}{field('description', true)}
        </div>
        {missing.length > 0 && <p className="text-xs text-text-tertiary leading-relaxed">{t('scannerMissing', { fields: missing.join('، ') })}</p>}
        <div className="flex flex-wrap gap-2">
          {!filed && <button type="button" disabled={busy || !dirty} onClick={() => void save()} className="rounded-lg border border-white/15 px-3 py-1.5 text-sm text-text-primary disabled:opacity-40">{t('scannerSave')}</button>}
          {!filed && item.status !== 'skipped' && <button type="button" disabled={busy || dirty || working(item.status) || !item.fields.title} onClick={onFile} className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 text-white px-3 py-1.5 text-sm font-medium disabled:opacity-40"><CheckCircle2 className="w-4 h-4" />{t('scannerFileOne')}</button>}
          {!filed && <button type="button" disabled={busy || working(item.status)} onClick={() => void run(async () => { await api.searchAgain(session.id, item.id, false); })} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm text-text-secondary hover:bg-white/5"><RefreshCw className="w-4 h-4" />{t('scannerSearchAgain')}</button>}
          {!filed && <button type="button" disabled={busy || working(item.status)} onClick={() => void run(async () => { await api.searchAgain(session.id, item.id, true); })} className="rounded-lg px-3 py-1.5 text-sm text-text-secondary hover:bg-white/5">{t('scannerReadAgain')}</button>}
          {!filed && <button type="button" onClick={() => imprintInput.current?.click()} title={t('scannerImprintHint')} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm text-text-secondary hover:bg-white/5"><Camera className="w-4 h-4" />{t('scannerAddImprint')}</button>}
          <input ref={imprintInput} type="file" accept="image/*" hidden onChange={event => { void addImprint(event.target.files); event.target.value = ''; }} />
          {!filed && <button type="button" disabled={busy} onClick={() => void run(async () => { await api.updateItem(session.id, item.id, { skipped: item.status !== 'skipped' }); })} className="rounded-lg px-3 py-1.5 text-sm text-text-secondary hover:bg-white/5">{t(item.status === 'skipped' ? 'scannerUnskip' : 'scannerSkip')}</button>}
          {!filed && <button type="button" disabled={busy} onClick={() => void run(async () => { await api.removeItem(session.id, item.id); onRemoved(); })} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm text-red-400 hover:bg-red-500/10"><Trash2 className="w-4 h-4" />{t('scannerRemove')}</button>}
        </div>
      </section>

      {filed && (
        <section className="space-y-2 rounded-xl border border-white/10 bg-surface-raised p-4">
          <h3 className="text-sm font-semibold text-text-primary">{t('scannerDigitalTitle')}</h3>
          <p className="text-xs text-text-tertiary leading-relaxed">{t('scannerDigitalHint')}</p>
          <button type="button" disabled={digitalBusy !== null} onClick={() => void findDigital()} className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-1.5 text-sm text-text-primary disabled:opacity-50">
            {digitalBusy === 'search' ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSearch className="w-4 h-4" />}{digitalBusy === 'search' ? t('scannerDigitalSearching') : t('scannerFindDigital')}
          </button>
          {item.digital && item.digital.candidates.length === 0 && <p className="text-xs text-text-tertiary">{t('scannerDigitalNone')}</p>}
          <ul className="space-y-2">
            {item.digital?.candidates.map(candidate => (
              <li key={candidate.id} className="flex items-center gap-3 rounded-lg border border-white/10 px-3 py-2">
                <div className="flex-1 min-w-0">
                  <div className="text-sm text-text-primary truncate leading-relaxed" dir="auto">{candidate.title}</div>
                  <div className="text-xs text-text-tertiary truncate" dir="auto">{[candidate.providerName, candidate.author, candidate.year, candidate.format].filter(Boolean).join(' · ')}</div>
                </div>
                {candidate.sourceUrl && <a href={candidate.sourceUrl} target="_blank" rel="noreferrer" className="text-xs text-primary hover:underline whitespace-nowrap">{t('scannerOpenSource')}</a>}
                {item.digital?.attached === candidate.id ? (
                  <span className="inline-flex items-center gap-1 text-xs text-emerald-400 whitespace-nowrap"><CheckCircle2 className="w-4 h-4" />{t('scannerAttached')}</span>
                ) : (
                  <button type="button" disabled={digitalBusy !== null || Boolean(item.digital?.attached)} onClick={() => void attach(candidate.id)} className="rounded-lg bg-primary text-white px-3 py-1 text-xs whitespace-nowrap disabled:opacity-40">
                    {digitalBusy === candidate.id ? t('scannerAttaching') : t('scannerAttach')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {item.readLines && item.readLines.length > 0 && (
        <details className="text-xs text-text-tertiary">
          <summary className="cursor-pointer">{t('scannerReadLines')}</summary>
          <ul className="mt-2 space-y-0.5" dir="auto">{item.readLines.map((line, index) => <li key={index} className="leading-relaxed">{line}</li>)}</ul>
        </details>
      )}
    </div>
  );
};
