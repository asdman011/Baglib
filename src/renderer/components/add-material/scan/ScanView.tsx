'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BookCopy, Crop, FileStack, ImageOff, Images, LoaderCircle, QrCode, RotateCcw, TriangleAlert, X } from 'lucide-react';
import type { DocumentScan, ScanPage, ScanSummary } from '../../../../shared/document-scan';
import { useThemeLanguage } from '../../context/WorkspaceContext';
import { useToast } from '../../ui/Toast';
import { AddButton, AddIconButton, AddWindow, Hint } from '../add-ui';
import { openAddMaterial, type AddRequest } from '../open';
import type { AddWork } from '../useAddWork';
import { counted, numberWord } from '../words';
import { makePage } from './page-maker';
import { PhoneCode, Status } from './PhoneCode';
import { ScanEdit } from './ScanEdit';
import { usePicture } from './usePicture';

const api = () => window.electronAPI.documentScan;
/** Pages being made now, by scan, page and version, so that none is made twice. */
const making = new Set<string>();

/** KEY-787: a paper document becomes one PDF. The code first, then the pages as they arrive, then a name and Finish. */
export function ScanView({ request, work, onBack, onClose }: { request: AddRequest; work: AddWork; onBack?: () => void; onClose: () => void }) {
  const { t, lang } = useThemeLanguage();
  const { showToast } = useToast();
  const [scan, setScan] = useState<DocumentScan | null>(null);
  const [waiting, setWaiting] = useState<ScanSummary[]>([]);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState({ connected: false, stopped: false });
  const [code, setCode] = useState(true);
  const [edit, setEdit] = useState<string | null>(null);
  const [fine, setFine] = useState<ReadonlySet<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [fault, setFault] = useState(false);
  const files = useRef<HTMLInputElement>(null);
  const id = scan?.id;
  const { forWork } = request;

  const take = useCallback((next: DocumentScan) => { setScan(next); setName(next.name); setCode(!next.pages.length); }, []);
  useEffect(() => {
    let alive = true;
    const fresh = forWork?.title || t('scanDefaultName', { date: new Date().toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'long' }) });
    void (async () => {
      const list = await api().list();
      const opened = await api().open(request.scan ?? null, fresh, forWork);
      if (!alive) return;
      setWaiting(list.filter((item: ScanSummary) => item.id !== opened.id));
      take(opened);
    })().catch(error => { console.error('[scan]', error); if (alive) setFault(true); });
    return () => { alive = false; void api().phoneStop(); };
    // The language or a new wording must not begin another document.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request.scan, forWork, take]);

  useEffect(() => {
    if (!id) return;
    const offs = [
      api().onChange(next => { if (next.id === id) setScan(before => { if (!before?.pages.length && next.pages.length || before && next.pages.length > before.pages.length || before?.again && !next.again) setCode(false); return next; }); }),
      api().onPhone(state => { if (state.id === id) setPhone({ connected: state.connected, stopped: !!state.stopped }); }),
    ];
    return () => { for (const off of offs) off(); };
  }, [id]);

  // Every page that is new or was changed is made from its photo.
  useEffect(() => {
    if (!scan) return;
    for (const page of scan.pages) {
      const key = `${scan.id} ${page.id} ${page.version}`;
      if (page.ready || making.has(key)) continue;
      making.add(key);
      void (async () => {
        try {
          const made = await makePage(await api().picture(scan.id, page.id, 'photo'), page).catch(error => { console.error('[scan] page', error); return null; });
          await api().made(scan.id, page.id, page.version, made);
        } catch (error) { console.error('[scan]', error); } finally { making.delete(key); }
      })();
    }
  }, [scan]);

  const start = useCallback((address?: string) => { setPhone(before => ({ connected: before.connected && !address, stopped: false })); return api().phoneStart(id!, address); }, [id]);
  // The phone keeps sending while the pages are looked at; the code is only hidden.
  const close = () => {
    if (scan?.pages.length) showToast({ message: t('scanKept'), type: 'default', duration: 8000, action: { label: t('scanGoOn'), onClick: () => openAddMaterial({ view: 'scan', scan: scan.id, context: request.context, forWork: request.forWork, onAdded: request.onAdded }) }, wide: { mark: 'scan-kept', detail: t('scanKeptHint') } });
    onClose();
  };
  const bring = async (list: FileList | null) => {
    const chosen = Array.from(list ?? []).filter(file => file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/iu.test(file.name));
    if (!chosen.length || !scan) return;
    const photos: { name: string; modified: number; bytes: ArrayBuffer }[] = [], bad: string[] = [];
    for (const file of chosen) { try { photos.push({ name: file.name, modified: file.lastModified, bytes: await asJpeg(file) }); } catch { bad.push(file.name); } }
    if (photos.length) await api().addPhotos(scan.id, photos);
    if (bad.length) showToast({ message: t('scanFailedPage'), type: 'warning', duration: 7000, wide: { mark: 'scan-bad', detail: <bdi>{bad.slice(0, 3).join(', ')}</bdi> } });
  };
  const takeAgain = (pageId: string) => { if (!scan) return; void api().again(scan.id, pageId); setEdit(null); if (!phone.connected) setCode(true); };
  const remove = (page: ScanPage) => {
    if (!scan) return;
    const at = scan.pages.indexOf(page);
    setEdit(null);
    void api().remove(scan.id, page.id);
    showToast({ message: t('scanRemoved', { n: numberWord(lang, at + 1) }), type: 'default', duration: 8000, action: { label: t('addUndo'), onClick: () => api().putBack(scan.id, page, at) } });
  };
  const discard = async (item: ScanSummary) => {
    await api().discard(item.id);
    setWaiting(list => list.filter(other => other.id !== item.id));
    showToast({ message: t('scanDiscarded', { name: item.name }), type: 'default', duration: 10000, action: { label: t('addUndo'), onClick: async () => { await api().restore(item.id); setWaiting(list => [item, ...list]); } } });
  };
  const goOn = async (item: ScanSummary) => { await api().phoneStop(); setWaiting(list => list.filter(other => other.id !== item.id)); take(await api().open(item.id, '', null)); };

  const ready = !!scan?.pages.length && scan.pages.every(page => page.ready), good = scan?.pages.some(page => !page.failed) ?? false;
  const finish = useCallback(async () => {
    if (!scan) return;
    try {
      const made = await api().save(scan.id, name.trim() || scan.name);
      onClose();
      await work.savedScan(scan.id, made, { context: request.context, onAdded: request.onAdded });
    } catch (error) { console.error('[scan] save', error); setFault(true); setSaving(false); }
  }, [name, onClose, request.context, request.onAdded, scan, work]);
  // Finish was pressed while the last pages were still being made.
  const saved = useRef(false);
  useEffect(() => { if (!saving) { saved.current = false; return; } if (ready && !saved.current) { saved.current = true; void finish(); } }, [finish, ready, saving]);

  const input = <input ref={files} data-scan-files type="file" accept="image/*" multiple className="hidden" onChange={event => { void bring(event.target.files); event.target.value = ''; }} />;
  if (!scan) return <AddWindow title={t('addScan')} width={820} onBack={onBack} onClose={onClose}>{fault ? <p role="alert">{t('addNeedsRestart')}</p> : <LoaderCircle className="mx-auto my-16 size-8 animate-spin text-primary-text motion-reduce:animate-none" aria-hidden="true" />}</AddWindow>;

  const againAt = scan.pages.findIndex(page => page.id === scan.again), word = (value: number) => numberWord(lang, value);
  const open = edit && scan.pages.find(page => page.id === edit);
  const showCode = code || !scan.pages.length;
  return <>
    {input}
    {open ? <ScanEdit key={open.id} scan={scan} page={open} onPage={setEdit} onAgain={takeAgain} onRemove={remove} onClose={close} />
      : showCode ? <AddWindow title={t('addScan')} width={820} context={request.context} onBack={scan.pages.length ? () => { if (scan.again) void api().again(scan.id, null); setCode(false); } : onBack} onClose={close} data-scan-start>
        {forWork && <p data-scan-for className="flex items-center gap-2.5 rounded-xl bg-primary-subtle px-4 py-2.5 text-[15px]"><BookCopy className="size-[18px] shrink-0 text-primary-text" aria-hidden="true" /><span>{t('scanForBook')} <b dir="auto">{forWork.title}</b></span></p>}
        <PhoneCode key={scan.id} start={start} connected={phone.connected} stopped={phone.stopped}>
          {!phone.stopped && <><h2 className="font-display text-[26px] font-bold leading-snug">{againAt >= 0 ? t('scanPointAgain', { page: word(againAt + 1) }) : t('scanPoint')}</h2>
            {againAt < 0 && <p className="leading-relaxed text-text-muted">{t('scanPointHint')}</p>}
            <Status on={phone.connected}>{t(phone.connected ? 'scanConnected' : 'scanWaiting')}</Status></>}
          <AddButton kind="ghost" data-scan-computer className="-ms-4 min-h-11" icon={<Images className="size-5" aria-hidden="true" />} onClick={() => files.current?.click()}>{t('scanFromComputer')}</AddButton>
        </PhoneCode>
        {waiting.length > 0 && !scan.pages.length && <ul className="flex flex-col gap-2">{waiting.slice(0, 4).map(item => <li key={item.id} data-scan-waiting={item.id} className="flex items-center gap-2 rounded-2xl border border-border bg-surface-raised pe-1.5">
          <button type="button" onClick={() => void goOn(item)} className="flex min-h-13 min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-2xl px-4 text-start hover:bg-text/5 focus-visible:outline-2 focus-visible:outline-focus"><FileStack className="size-5 shrink-0 text-primary-text" aria-hidden="true" /><b dir="auto" className="min-w-0 truncate">{t('scanContinue', { name: item.name })}</b><span className="shrink-0 text-sm text-text-muted">{counted(t, lang, 'Pages', item.pages)}</span></button>
          <AddIconButton label={t('scanDiscard', { name: item.name })} onClick={() => void discard(item)}><X className="size-5" aria-hidden="true" /></AddIconButton></li>)}</ul>}
        <Hint className="text-[13px]">{t('scanRights')}</Hint>
      </AddWindow>
      : <AddWindow title={t('addScan')} width={900} context={request.context} onBack={() => setCode(true)} onClose={close} data-scan-pages={scan.pages.length}
        head={phone.connected ? <Status on>{t('scanConnected')}</Status> : <AddButton kind="ghost" data-scan-code-button className="min-h-11" icon={<QrCode className="size-5" aria-hidden="true" />} onClick={() => setCode(true)}>{t('scanShowCode')}</AddButton>}>
        <form className="flex flex-wrap items-end gap-3.5" onSubmit={event => { event.preventDefault(); setFault(false); setSaving(true); }}>
          <label className="flex min-w-0 flex-[1_1_300px] flex-col gap-1.5 text-sm font-bold">{t('scanName')}
            <input data-scan-name type="text" dir="auto" maxLength={300} value={name} onChange={event => setName(event.target.value)} onFocus={event => { if (event.target.value === scan.name) event.target.select(); }} onBlur={() => { if (name.trim() && name !== scan.name) void api().rename(scan.id, name.trim()); }} className="h-12 w-full rounded-xl border border-border-hover bg-surface-raised px-4 text-[17px] font-normal text-text" /></label>
          <AddButton type="submit" data-scan-finish disabled={saving || !good && ready} className="min-h-12 min-w-28 px-7" icon={saving && <LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />}>{t(saving ? ready ? 'scanFinishing' : 'scanUnreadPages' : 'scanFinish')}</AddButton>
        </form>
        {fault && <p role="alert" className="rounded-2xl border border-border bg-surface-raised px-4.5 py-3">{t('scanSaveFailed')}</p>}
        <Pages scan={scan} onOpen={setEdit} fine={fine} />
        <Notes scan={scan} fine={fine} onFine={pageId => setFine(before => new Set([...before, pageId]))} onAgain={takeAgain} />
        <Hint>{t('scanPagesHint')}</Hint>
      </AddWindow>}
  </>;
}

const Line = ({ mark, children, end }: { mark: string; children: React.ReactNode; end?: React.ReactNode }) => <div role="status" data-scan-note={mark} className="flex flex-wrap items-center gap-3 rounded-2xl bg-warning/12 py-2.5 pe-2.5 ps-4.5"><TriangleAlert className="size-5 shrink-0 text-warning" aria-hidden="true" /><span className="min-w-0 flex-1 text-[15px]">{children}</span>{end}</div>;

/** What needs a look, one line at a time; nothing here stops the scan. */
function Notes({ scan, fine, onFine, onAgain }: { scan: DocumentScan; fine: ReadonlySet<string>; onFine: (id: string) => void; onAgain: (id: string) => void }) {
  const { t, lang } = useThemeLanguage(), word = (at: number) => numberWord(lang, at + 1);
  const again = scan.pages.findIndex(page => page.id === scan.again), failed = scan.pages.findIndex(page => page.failed), blurred = scan.pages.findIndex(page => page.blurred && !page.failed && !fine.has(`${page.id} ${page.photo}`));
  if (again >= 0) return <Line mark="again" end={<AddButton kind="plain" className="min-h-11" onClick={() => void api().again(scan.id, null)}>{t('cancel')}</AddButton>}>{t('scanAgainNow', { page: word(again) })}</Line>;
  const at = failed >= 0 ? failed : blurred;
  return <>
    {at >= 0 && <Line mark={failed >= 0 ? 'failed' : 'blurred'} end={<span className="flex flex-wrap gap-2">{failed < 0 && <AddButton kind="ghost" className="min-h-11" data-scan-fine onClick={() => onFine(`${scan.pages[at].id} ${scan.pages[at].photo}`)}>{t('scanKeepIt')}</AddButton>}
      <AddButton kind="plain" className="min-h-11" data-scan-note-again icon={<RotateCcw className="size-[18px]" aria-hidden="true" />} onClick={() => onAgain(scan.pages[at].id)}>{t('scanAgain')}</AddButton></span>}>{t(failed >= 0 ? 'scanFailedLine' : 'scanBlurred', { page: word(at) })}</Line>}
    {scan.pages.some(page => page.unsure) && <Line mark="unsure" end={<AddButton kind="ghost" className="min-h-11" onClick={() => void api().order(scan.id, scan.pages.map(page => page.id))}>{t('scanKeepIt')}</AddButton>}>{t('scanUnsure')}</Line>}
  </>;
}

function Pages({ scan, onOpen, fine }: { scan: DocumentScan; onOpen: (id: string) => void; fine: ReadonlySet<string> }) {
  const { t, lang, dir } = useThemeLanguage();
  const [held, setHeld] = useState<string | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [said, setSaid] = useState('');
  const box = useRef<HTMLOListElement>(null);
  const word = (value: number) => numberWord(lang, value);
  const move = (id: string, to: number) => {
    const ids = scan.pages.map(page => page.id), from = ids.indexOf(id);
    if (from < 0 || to < 0 || to >= ids.length || from === to) return;
    ids.splice(to, 0, ...ids.splice(from, 1));
    setSaid(t('scanMovedTo', { n: word(to + 1) }));
    void api().order(scan.id, ids).then(() => requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(`[data-scan-page="${id}"]`)?.focus()));
  };
  return <><ol ref={box} className="grid grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-x-3.5 gap-y-4 sm:grid-cols-6">
    {scan.pages.map((page, at) => <PageCard key={page.id} scan={scan.id} page={page} label={t('scanTouchUp', { n: word(at + 1) })} number={word(at + 1)} flagged={!!page.unsure || !!page.failed || !!page.blurred && !fine.has(`${page.id} ${page.photo}`)} waiting={page.id === scan.again}
      over={over === at && held !== null && held !== page.id} held={held === page.id} onOpen={() => onOpen(page.id)}
      onDragStart={event => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', ''); setHeld(page.id); }} onDragEnd={() => { setHeld(null); setOver(null); }}
      onDragOver={event => { if (!held) return; event.preventDefault(); event.stopPropagation(); setOver(at); }} onDrop={event => { if (!held) return; event.preventDefault(); event.stopPropagation(); move(held, at); setHeld(null); setOver(null); }}
      onKeyDown={event => { if (!event.altKey) return; const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0; if (step) { event.preventDefault(); move(page.id, at + (dir === 'rtl' ? -step : step)); } }} />)}
    <li aria-hidden="true" className="flex flex-col"><span className="grid aspect-[3/4] w-full place-items-center rounded-lg border-2 border-dashed border-border-hover text-text-muted">{word(scan.pages.length + 1)}</span></li>
  </ol><span role="status" className="sr-only">{said}</span></>;
}

function PageCard({ scan, page, label, number, flagged, waiting, over, held, onOpen, ...drag }: { scan: string; page: ScanPage; label: string; number: string; flagged: boolean; waiting: boolean; over: boolean; held: boolean; onOpen: () => void } & Pick<React.HTMLAttributes<HTMLElement>, 'onDragStart' | 'onDragEnd' | 'onDragOver' | 'onDrop' | 'onKeyDown'>) {
  const { t } = useThemeLanguage();
  const url = usePicture(scan, page.ready && !page.failed ? page.id : null, 'thumb', page.version);
  return <li className={`flex flex-col items-center gap-2 ${held ? 'opacity-40' : ''}`} {...drag}>
    <button type="button" draggable data-scan-page={page.id} data-scan-flag={flagged || undefined} aria-label={label} title={label} onClick={onOpen} className={`relative aspect-[3/4] w-full cursor-pointer overflow-hidden rounded-lg bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${over || waiting ? 'ring-3 ring-primary-text' : ''} ${flagged ? 'border-3 border-warning' : 'border border-border-hover'}`}>
      {page.failed ? <ImageOff className="absolute inset-0 m-auto size-8 text-[#6e5e4f]" aria-hidden="true" /> : url
        // eslint-disable-next-line @next/next/no-img-element -- a picture held in memory
        ? <img src={url} alt="" draggable={false} className="absolute inset-0 size-full object-contain" />
        : <LoaderCircle className="absolute inset-0 m-auto size-7 animate-spin text-[#1e3e2b] motion-reduce:animate-none" aria-hidden="true" />}
      <span className="absolute bottom-2 end-2 grid size-8 place-items-center rounded-[9px] bg-primary text-primary-contrast"><Crop className="size-[17px]" aria-hidden="true" /></span>
    </button>
    <span className={`text-[15px] font-bold tabular-nums ${flagged ? 'text-warning' : ''}`}>{number}{!page.ready && <span role="status" className="sr-only">{t('scanMaking', { n: number })}</span>}</span>
  </li>;
}

/** The photo as it is when it is a JPEG, so that what it says about when it was taken stays with it. */
async function asJpeg(file: File): Promise<ArrayBuffer> {
  if (file.type === 'image/jpeg' && file.size < 38e6) return file.arrayBuffer();
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }), k = Math.min(1, 4800 / Math.max(bitmap.width, bitmap.height)), canvas = new OffscreenCanvas(Math.round(bitmap.width * k), Math.round(bitmap.height * k)), context = canvas.getContext('2d')!;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 })).arrayBuffer();
}
