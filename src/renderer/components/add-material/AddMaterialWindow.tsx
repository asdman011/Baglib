'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookCopy, Download, FileText, Files, FolderSync, Globe, Link2, ListVideo, LoaderCircle, Newspaper, ScanLine, Search, X } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { resolveDroppedFilePath } from '../../utils/file-path-helper';
import { readAddText, type WebPageLook } from '../../../shared/add-material';
import type { TranslationKey } from '../../translations';
import { AddButton, AddIconButton, AddWindow, Fact, Hint } from './add-ui';
import type { AddRequest, AddView } from './open';
import type { AddWork } from './useAddWork';
import { webFaultKey } from './words';

const PlaylistView = React.lazy(() => import('./PlaylistView').then(module => ({ default: module.PlaylistView })));
const OnlineSearchView = React.lazy(() => import('./OnlineSearchView').then(module => ({ default: module.OnlineSearchView })));

const ScanView = React.lazy(() => import('./scan/ScanView').then(module => ({ default: module.ScanView })));
const BooksView = React.lazy(() => import('./books/BooksView').then(module => ({ default: module.BooksView })));

export interface AddViewProps { request: AddRequest; work: AddWork; onBack?: () => void; onClose: () => void }

export function AddMaterialWindow({ request, work, onClose }: { request: AddRequest; work: AddWork; onClose: () => void }) {
  const [view, setView] = useState<AddView>(request.view ?? 'main');
  const [text, setText] = useState(request.text ?? '');
  // What was opened at one step has nothing to go back to but where it was opened from.
  const back = request.view && request.view !== 'main' ? request.onBack : () => setView('main');
  if (view === 'online') return <React.Suspense fallback={null}><OnlineSearchView request={request} work={work} words={text} onLink={link => { setText(link); setView('main'); }} onBack={back ?? (() => setView('main'))} onClose={onClose} /></React.Suspense>;
  if (view === 'scan') return <React.Suspense fallback={null}><ScanView request={request} work={work} onBack={back} onClose={onClose} /></React.Suspense>;
  if (view === 'books') return <React.Suspense fallback={null}><BooksView request={request} work={work} onBack={back} onClose={onClose} /></React.Suspense>;
  return <MainView request={request} work={work} text={text} onText={setText} onView={setView} onBack={request.onBack} onClose={onClose} />;
}

/** The box: a link shows what it is, words are searched for. */
export function AddBox({ value, onChange, inputRef, link, icon, after, onEnter, placeholder, ...rest }: {
  value: string; onChange: (value: string) => void; inputRef?: React.RefObject<HTMLInputElement | null>; link?: boolean; icon?: typeof Search; after?: React.ReactNode; onEnter?: () => void; placeholder?: string;
} & Record<`data-${string}`, unknown>) {
  const { t, dir } = useThemeLanguage(), Icon = link ? Link2 : (icon ?? Search);
  return <div className="focus-field-bar flex h-15 shrink-0 items-center gap-2.5 rounded-2xl border-2 border-primary-text bg-surface-raised pe-2 ps-4.5 focus-within:shadow-[var(--focus-field-shadow)]">
    <Icon className="size-[22px] shrink-0 text-primary-text" aria-hidden="true" />
    <input ref={inputRef} {...rest} type="text" autoComplete="off" spellCheck={false} maxLength={2000} dir={link ? 'ltr' : value ? 'auto' : dir} value={value} aria-label={t('addBoxLabel')} placeholder={placeholder ?? t('addBoxPlaceholder')}
      onChange={event => onChange(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); onEnter?.(); } }}
      className={`h-full min-w-0 flex-1 border-0 bg-transparent text-lg text-text outline-none placeholder:text-text-muted ${dir === 'rtl' ? 'text-right' : ''}`} />
    {after}
  </div>;
}

const Lines = ({ count }: { count: number }) => <span aria-hidden="true" className="flex w-full flex-col justify-between">{Array.from({ length: count }, (_, index) => <span key={index} className="h-[7px] rounded-full bg-border-hover/60" style={{ width: `${index === count - 1 ? 55 : 100 - (index * 13) % 22}%` }} />)}</span>;

interface ChoiceProps { Icon: typeof Globe; label: string; onClick: () => void; mark: string; active?: boolean }
const Chip = ({ Icon, label, onClick, mark, active }: ChoiceProps) => <button type="button" data-add-chip={mark} data-add-chip-active={active || undefined} aria-pressed={active} onClick={onClick} className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3.5 text-[15px] focus-visible:outline-2 focus-visible:outline-focus ${active ? 'border-primary-text bg-primary/10 font-bold text-primary-text' : 'border-border bg-canvas hover:border-border-hover'}`}><Icon className="size-[18px] text-primary-text" aria-hidden="true" />{label}</button>;
const Tile = ({ Icon, label, about, onClick, mark }: ChoiceProps & { about: string }) => <button type="button" data-add-tile={mark} onClick={onClick} className="flex min-h-24 cursor-pointer items-center gap-4 rounded-2xl border border-border bg-surface-raised px-4.5 py-4 text-start hover:border-primary-text/50 focus-visible:outline-2 focus-visible:outline-focus">
  <span className="grid size-13 shrink-0 place-items-center rounded-[14px] bg-primary-subtle"><Icon className="size-6.5 text-primary-text" aria-hidden="true" /></span>
  <span className="flex min-w-0 flex-col gap-0.5"><b className="text-lg leading-snug">{label}</b><span className="text-sm leading-normal text-text-muted">{about}</span></span>
</button>;

function MainView({ request, work, text, onText, onView, onBack, onClose }: { request: AddRequest; work: AddWork; text: string; onText: (text: string) => void; onView: (view: AddView) => void; onBack?: () => void; onClose: () => void }) {
  const { t, lang } = useThemeLanguage();
  const box = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<'article' | 'youtube' | null>(null);
  const [over, setOver] = useState(false);
  const read = useMemo(() => readAddText(text), [text]);
  const where = { context: request.context, onAdded: request.onAdded };
  const bring = (paths: string[], folder = false) => { if (!paths.length) return; onClose(); void work.addPaths(paths, { ...where, folder }); };
  const choose = async (folder: boolean) => bring(await window.electronAPI.addMaterial.choose(folder, lang), folder);
  const pickMode = (next: 'article' | 'youtube') => { setMode(next); box.current?.focus(); };
  const placeholderKey: TranslationKey = mode === 'article' ? 'addPasteArticle' : mode === 'youtube' ? 'addPasteYouTube' : 'addBoxPlaceholder';
  const modeIcon = mode === 'article' ? Newspaper : mode === 'youtube' ? ListVideo : undefined;

  const drop = async (event: React.DragEvent) => {
    event.preventDefault(); event.stopPropagation(); setOver(false);
    const dropped = Array.from(event.dataTransfer.files);
    if (dropped.length) { bring((await Promise.all(dropped.map(resolveDroppedFilePath))).filter(Boolean)); return; }
    const link = event.dataTransfer.getData('text/uri-list') || event.dataTransfer.getData('text/plain');
    if (link) onText(link.split('\n')[0].trim());
  };
  return <AddWindow title={t('addWindowTitle')} context={request.context} initialFocus={box} scrollable={read.kind !== 'youtube'} onClose={onClose} onBack={read.kind === 'link' || read.kind === 'youtube' ? () => { onText(''); setMode(null); } : onBack} data-add-view={read.kind}
    onDragOver={event => { event.preventDefault(); event.stopPropagation(); setOver(true); }} onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false); }} onDrop={event => void drop(event)}>
    <div className="flex shrink-0 flex-col gap-2.5">
      <AddBox data-add-box inputRef={box} value={text} onChange={onText} link={read.kind === 'link' || read.kind === 'youtube'} icon={modeIcon} placeholder={t(placeholderKey)} onEnter={() => { if (read.kind === 'words') onView('online'); }}
        after={read.kind === 'words' ? <AddButton data-add-search className="min-h-11" onClick={() => onView('online')}>{t('addSearch')}</AddButton> : text && <AddIconButton data-add-clear label={t('addClear')} onClick={() => { onText(''); setMode(null); box.current?.focus(); }}><X className="size-[22px]" aria-hidden="true" /></AddIconButton>} />
      {(read.kind === 'empty' || read.kind === 'words') && <div className="flex flex-wrap gap-2">
        <Chip Icon={Newspaper} label={t('addWebArticle')} active={mode === 'article'} onClick={() => pickMode('article')} mark="article" />
        <Chip Icon={ListVideo} label={t('addYouTube')} active={mode === 'youtube'} onClick={() => pickMode('youtube')} mark="youtube" />
        <Chip Icon={Globe} label={t('addSearchOnline')} onClick={() => onView('online')} mark="online" />
      </div>}
    </div>
    {read.kind === 'link' ? <ArticleView key={read.url} url={read.url} work={work} where={where} onClose={onClose} />
      : read.kind === 'youtube' ? <React.Suspense fallback={null}><PlaylistView key={read.url} address={read.address} work={work} where={where} onClose={onClose} /></React.Suspense>
      : <>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Tile Icon={Files} label={t('addFiles')} about={t('addFilesHint')} onClick={() => void choose(false)} mark="files" />
          <Tile Icon={FolderSync} label={t('addFolder')} about={t('addFolderHint')} onClick={() => void choose(true)} mark="folder" />
          <Tile Icon={ScanLine} label={t('addScan')} about={t('addScanHint')} onClick={() => onView('scan')} mark="scan" />
          <Tile Icon={BookCopy} label={t('addPhysical')} about={t('addPhysicalHint')} onClick={() => onView('books')} mark="books" />
        </div>
        <Hint className="text-center">{t('addDropHint')}</Hint>
      </>}
    {over && <div aria-hidden="true" data-add-drop className="pointer-events-none absolute inset-2 z-10 grid place-items-center rounded-2xl border-2 border-dashed border-primary-text bg-surface/90 text-xl font-bold text-primary-text">{t('addDropNow')}</div>}
  </AddWindow>;
}

/** A pasted link: what it is, and the two ways to keep it. */
function ArticleView({ url, work, where, onClose }: { url: string; work: AddWork; where: Pick<AddRequest, 'context' | 'onAdded'>; onClose: () => void }) {
  const { t } = useThemeLanguage();
  const asked = useDebouncedValue(url, 350);
  const [attempt, setAttempt] = useState(0);
  const [look, setLook] = useState<{ key: string; page?: WebPageLook; fault?: TranslationKey } | null>(null);
  const [saving, setSaving] = useState<'text' | 'pdf' | null>(null);
  const [fault, setFault] = useState<TranslationKey | null>(null);
  const key = `${asked} ${attempt}`;
  useEffect(() => {
    let alive = true;
    window.electronAPI.addMaterial.look(asked).then(page => { if (alive) setLook({ key, page }); }, error => { if (alive) setLook({ key, fault: webFaultKey(error) }); });
    return () => { alive = false; };
  }, [asked, key]);
  const page = look?.key === key ? look.page : undefined, wrong = fault ?? (look?.key === key ? look.fault : undefined);
  const save = async (how: 'text' | 'pdf') => {
    if (!page || saving) return;
    setSaving(how); setFault(null);
    try {
      const saved = how === 'text' ? await window.electronAPI.addMaterial.saveText(page.url) : await window.electronAPI.addMaterial.savePdf(page.pdfUrl!, page.url, page.title);
      onClose();
      await work.saved(saved, where);
    } catch (error) { setFault(webFaultKey(error)); setSaving(null); }
  };
  const way = (how: 'text' | 'pdf', Icon: typeof Globe, label: string, about: string, first: boolean) => <button type="button" data-add-save={how} disabled={!!saving} onClick={() => void save(how)}
    className={`flex min-h-21 cursor-pointer items-center gap-3.5 rounded-2xl border px-4.5 py-3.5 text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-default ${saving && saving !== how ? 'opacity-50' : ''} ${first ? 'border-primary bg-primary text-primary-contrast' : 'border-border-hover bg-surface-raised hover:bg-text/5'}`}>
    {saving === how ? <LoaderCircle className="size-6 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Icon className="size-6 shrink-0" aria-hidden="true" />}
    <span className="flex flex-col gap-0.5"><b className="text-lg leading-snug">{label}</b><span className={`text-sm leading-normal ${first ? 'opacity-90' : 'text-text-muted'}`}>{about}</span></span>
  </button>;
  return <>
    {!page && !wrong && <p role="status" data-add-looking className="flex items-center gap-2.5 py-3 text-text-muted"><LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />{t('addLooking')}</p>}
    {page && <div data-add-page={page.kind} className="flex items-center gap-4.5 rounded-2xl border border-border bg-surface-raised p-4.5">
      <span className="flex h-29 w-23 shrink-0 rounded-[10px] border border-border bg-canvas px-3 py-3.5"><Lines count={8} /></span>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5"><b dir="auto" data-add-page-title className="line-clamp-3 break-words font-display text-[21px] leading-snug">{page.title}</b>
        <Hint>{t(page.kind === 'pdf' ? 'addPdfFrom' : 'addArticleFrom', { site: page.site })}</Hint>
        {page.kind === 'article' && page.pdfUrl && <Fact icon={<FileText aria-hidden="true" />}>{t('addPageHasPdf')}</Fact>}</div>
    </div>}
    {wrong && <div role="alert" data-add-fault className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-surface-raised px-4.5 py-3.5"><span className="min-w-0 flex-1 leading-relaxed">{t(wrong)}</span>
      {!page && <AddButton kind="plain" onClick={() => { setFault(null); setAttempt(count => count + 1); }}>{t('addTryAgain')}</AddButton>}</div>}
    {page && <div className={`grid grid-cols-1 gap-3 ${page.kind === 'article' && page.pdfUrl ? 'sm:grid-cols-2' : ''}`}>
      {page.kind === 'article' && way('text', FileText, t('addSaveText'), t('addSaveTextHint'), true)}
      {page.pdfUrl && way('pdf', Download, t('addSavePdf'), t('addSavePdfHint'), page.kind === 'pdf')}
    </div>}
  </>;
}
