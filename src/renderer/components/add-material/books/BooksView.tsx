'use client';

import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Images, LoaderCircle, Plus, QrCode } from 'lucide-react';
import type { ScanItem } from '../../../../shared/book-scanner';
import { alreadyOwned, beingRead, canAdd, inList, rowPlaces, unnamed, type BookChoices, type PaperBooks, type RowPlace } from '../../../../shared/paper-books';
import type { TranslationKey } from '../../../translations';
import { useThemeLanguage } from '../../context/WorkspaceContext';
import { ShelfFields, useShelves } from '../../library/ShelfPlace';
import { useToast } from '../../ui/Toast';
import type { AddViewProps } from '../AddMaterialWindow';
import { AddButton, AddWindow, Hint, Info } from '../add-ui';
import { openAddMaterial } from '../open';
import { PhoneCode, Status } from '../scan/PhoneCode';
import { asJpeg } from '../scan/as-jpeg';
import { counted, numberWord } from '../words';
import { BookRow, UnnamedRow } from './BookRow';
import { usePaperBooks } from './usePaperBooks';

const api = () => window.electronAPI.bookScanner;

/** KEY-854: a shelf of paper books. The phone takes the covers one after another; here they are listed and added together. */
export function BooksView({ request, work, onBack, onClose }: AddViewProps) {
  const { t, lang } = useThemeLanguage();
  const { showToast } = useToast();
  const list = usePaperBooks(), { books, session, phone, setPhone, take, change, setRow, flush } = list;
  const [code, setCode] = useState(false), [open, setOpen] = useState<string | null>(null), [adding, setAdding] = useState(false);
  const [typing, setTyping] = useState<RowPlace | null>(null);
  const files = useRef<HTMLInputElement>(null);
  const id = session?.id, items = useMemo(() => session?.items.filter(inList) ?? [], [session]), used = useShelves(items.length > 0);
  // A photo that arrives brings the list back.
  const [seen, setSeen] = useState(0);
  if (items.length !== seen) { setSeen(items.length); if (items.length > seen) setCode(false); }

  const places = useMemo(() => session ? rowPlaces(session) : new Map(), [session]);
  const start = useCallback((address: string | undefined, lang: 'ar' | 'en') => { setPhone(before => ({ connected: before.connected && !address, stopped: false })); return api().phoneStart(id!, address, lang); }, [id, setPhone]);
  const fault = useCallback((key: TranslationKey) => showToast({ message: t(key), type: 'warning', duration: 6000 }), [showToast, t]);
  const again = () => openAddMaterial({ view: 'books', context: request.context, onAdded: request.onAdded });
  const close = () => {
    // A name that was just typed counts too.
    (document.activeElement as HTMLElement | null)?.blur?.();
    void flush();
    if (items.length) showToast({ message: t('booksKept'), type: 'default', duration: 8000, action: { label: t('scanGoOn'), onClick: again }, wide: { mark: 'books-kept', detail: t('booksKeptHint') } });
    onClose();
  };
  const bring = async (chosen: FileList | null) => {
    const pictures = Array.from(chosen ?? []).filter(file => file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/iu.test(file.name)), photos: { name: string; modified: number; bytes: ArrayBuffer }[] = [];
    for (const file of pictures) { try { photos.push({ name: file.name, modified: file.lastModified, bytes: await asJpeg(file) }); } catch (error) { console.error('[books]', error); fault('booksPictureFailed'); } }
    if (photos.length && id) take(await api().addPhotos(id, photos));
  };
  const remove = async (item: ScanItem) => {
    setOpen(null);
    take(await api().remove(id!, item.id));
    showToast({ message: t('booksRemoved'), type: 'default', duration: 8000, action: { label: t('addUndo'), onClick: async () => take(await api().putBack(id!, item.id)) } });
  };
  const add = async () => {
    setAdding(true);
    try {
      await flush();
      const added = await api().add(id!), left = items.filter(item => !canAdd(item)).length + added.failed.length;
      setOpen(null);
      if (!left) onClose();
      await work.savedBooks(id!, added, { context: request.context, onAdded: request.onAdded });
    } catch (error) { console.error('[books] add', error); fault('addFailed'); } finally { setAdding(false); }
  };

  const title = t('addPhysical');
  if (!session || !books) return <AddWindow title={title} width={860} onBack={onBack} onClose={onClose}>{list.fault ? <p role="alert">{t('addNeedsRestart')}</p> : <LoaderCircle className="mx-auto my-16 size-8 animate-spin text-primary-text motion-reduce:animate-none" aria-hidden="true" />}</AddWindow>;
  const input = <input ref={files} data-books-files type="file" accept="image/*" multiple className="hidden" onChange={event => { void bring(event.target.files); event.target.value = ''; }} />;
  if (code || !items.length) return <AddWindow title={title} width={860} context={request.context} onBack={items.length ? () => setCode(false) : onBack} onClose={close} data-books-start>{input}
    <PhoneCode key={session.id} start={start} connected={phone.connected} stopped={phone.stopped}>
      {!phone.stopped && <h2 className="font-display text-[26px] font-bold leading-snug">{t('scanPoint')}</h2>}
      <Choices books={books} onChange={async choices => take(await api().setChoices(session.id, choices))} />
      {phone.connected && <Status on>{t('scanConnected')}</Status>}
      <AddButton kind="ghost" data-books-computer className="-ms-4" icon={<Images className="size-5" aria-hidden="true" />} onClick={() => files.current?.click()}>{t('scanFromComputer')}</AddButton>
    </PhoneCode>
    <Hint>{t('booksChoicesKept')}</Hint>
  </AddWindow>;

  const nameless = items.filter(unnamed), named = items.filter(item => !unnamed(item)), ready = items.filter(canAdd).length, reading = items.filter(beingRead).length, owned = items.filter(item => !beingRead(item) && !unnamed(item) && alreadyOwned(item)).length;
  const waits = [reading ? t('booksStillReading', { what: counted(t, lang, 'Books', reading) }) : '', nameless.length === 1 ? t('booksOneWaits') : nameless.length ? t('booksSomeWait') : '', owned && !nameless.length ? t('booksOwnedWait') : ''].filter(Boolean).join(' ');
  const shared = (item: ScanItem) => ({ session: session.id, item, defaultCover: session.defaultCover, onRemove: () => void remove(item) });
  return <AddWindow title={title} width={860} context={request.context} onBack={() => setCode(true)} onClose={close} data-books-list={items.length}
    head={phone.connected ? <Status on>{t('scanConnected')}</Status> : <AddButton kind="ghost" data-books-code icon={<QrCode className="size-5" aria-hidden="true" />} onClick={() => setCode(true)}>{t('scanShowCode')}</AddButton>}>{input}
    <div onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setTyping(null); }}>
      <ShelfFields forAll used={used} place={{ room: typing?.room ?? session.stamp.room, shelf: typing?.shelf ?? session.stamp.shelf, shelfNumber: typing && 'first' in typing ? typing.first : session.first }}
        onChange={({ shelfNumber, ...change }) => { const wish: RowPlace = { ...change, ...(shelfNumber !== undefined || !Object.keys(change).length ? { first: shelfNumber } : {}) }; setTyping(before => ({ ...before, ...wish })); setRow(wish); }} />
    </div>
    <ul aria-label={title} className="flex h-[min(560px,calc(100vh-386px))] min-h-52 flex-col gap-2 overflow-y-auto overscroll-contain [scrollbar-width:thin]">
      {nameless.map(item => <UnnamedRow key={item.id} {...shared(item)} onName={name => change(item.id, { fields: { title: name }, lookUp: true })} />)}
      {named.map(item => <BookRow key={item.id} {...shared(item)} place={places.get(item.id) ?? {}} used={used} photoSearch={books.photoSearch} open={open === item.id} onOpen={() => setOpen(open === item.id ? null : item.id)} onChange={wish => change(item.id, wish)} onFault={fault} />)}
    </ul>
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <AddButton big data-books-add disabled={adding || !ready} className="px-7 !text-[17px]" icon={adding ? <LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Plus className="size-5" aria-hidden="true" />} onClick={() => void add()}>{t('booksAdd', { what: counted(t, lang, 'Books', ready) })}</AddButton>
      {waits && <Hint>{waits}</Hint>}
      <span role="status" className="sr-only">{t('booksInList', { number: numberWord(lang, items.length) })}</span>
    </div>
  </AddWindow>;
}

function Choices({ books, onChange }: { books: PaperBooks; onChange: (choices: BookChoices) => void }) {
  const { t } = useThemeLanguage(), { session, gemini } = books;
  const [allowed, setAllowed] = useState(gemini === 'ready'), [asks, setAsks] = useState(false);
  const now: BookChoices = { defaultCover: session.defaultCover === 'photo' ? 'photo' : 'online', digital: !!session.digital, vision: !!session.vision };
  const allow = async () => { await window.electronAPI.ai.saveSettings({ visionConsent: 'gemini' }); window.dispatchEvent(new Event('baglib:ai-settings-changed')); setAllowed(true); setAsks(false); onChange({ ...now, vision: true }); };
  return <>
    <div className="flex flex-col gap-2"><span className="flex items-center gap-1"><b id="books-cover">{t('booksCoverPicture')}</b><Info label={t('booksOnlineHelp')} mark="online">{t('booksOnlineWhy')}</Info></span>
      <div role="radiogroup" aria-labelledby="books-cover" className="inline-flex w-fit gap-1 rounded-[14px] border border-border bg-canvas p-1">{(['online', 'photo'] as const).map(which => <button key={which} type="button" role="radio" aria-checked={now.defaultCover === which} data-books-choice={which} onClick={() => onChange({ ...now, defaultCover: which })}
        className={`min-h-11 cursor-pointer rounded-[10px] px-4.5 font-bold focus-visible:outline-2 focus-visible:outline-focus ${now.defaultCover === which ? 'bg-primary text-primary-contrast' : 'hover:bg-text/6'}`}>{t(which === 'online' ? 'booksOnline' : 'booksMyPhoto')}</button>)}</div></div>
    <Switch mark="digital" on={now.digital} label={t('booksFindCopies')} hint={t('booksFindCopiesHint')} onChange={digital => onChange({ ...now, digital })} />
    {gemini !== 'none' && <Switch mark="gemini" on={now.vision || asks} label={t('booksGemini')} hint={t('booksGeminiHint')} onChange={on => { if (on && !allowed) setAsks(true); else { setAsks(false); onChange({ ...now, vision: on }); } }} />}
    {asks && <div data-books-consent className="flex flex-col items-start gap-2 rounded-xl bg-canvas p-3.5"><p className="text-sm leading-relaxed">{t('booksGeminiAsk')}</p><AddButton kind="plain" onClick={() => void allow()}>{t('booksGeminiAllow')}</AddButton></div>}
  </>;
}
function Switch({ on, label, hint, onChange, mark }: { on: boolean; label: string; hint: string; onChange: (on: boolean) => void; mark: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} data-books-switch={mark} onClick={() => onChange(!on)} className="flex min-h-11 cursor-pointer items-center gap-4 rounded-xl text-start focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus">
    <span aria-hidden="true" className={`flex h-8 w-14 shrink-0 items-center rounded-full border p-[3px] transition-colors motion-reduce:transition-none ${on ? 'justify-end border-primary bg-primary' : 'justify-start border-border-hover bg-canvas'}`}><span className={`size-6 rounded-full ${on ? 'bg-primary-contrast' : 'bg-text-muted'}`} /></span>
    <span className="flex flex-col"><b>{label}</b><span className="text-sm leading-normal text-text-muted">{hint}</span></span>
  </button>;
}
