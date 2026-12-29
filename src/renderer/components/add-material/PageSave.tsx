'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BookmarkPlus, ChevronDown, ChevronUp, LoaderCircle } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { AnchoredPopup } from '../ui/Layer';
import type { WebSaved } from '../../../shared/add-material';
import { DROP_COLORS, DROP_CSS, DROP_WIDTH, dropHtml, nextItem, type DropAct, type DropColors, type DropState, type PageDownload, type SaveAs } from '../../../shared/save-drop';
import type { AddRequest } from './open';
import { useAddWork } from './useAddWork';
import { webFaultKey } from './words';

const COLOR_OF: DropColors = { raised: 'surface-raised', text: 'text', muted: 'text-muted', line: 'border', canvas: 'canvas', primary: 'primary', on: 'primary-contrast', ptext: 'primary-text', focus: 'focus', danger: 'danger' };
const HERE = Object.fromEntries([...DROP_COLORS.map(name => [`--sd-${name}`, `var(--color-${COLOR_OF[name]}-val)`]), ['--sd-font', 'var(--font-tajawal)']]) as React.CSSProperties;

let fonts: Promise<string> | null = null;
/** BagLib's typeface as styles that need nothing else, for the small view over a page. */
const typeface = () => fonts ??= (async () => {
  const family = getComputedStyle(document.documentElement).getPropertyValue('--font-tajawal').split(',')[0].replace(/['"]/gu, '').trim(), faces: string[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRule[] = [];
    try { rules = Array.from(sheet.cssRules); } catch { continue; }
    for (const rule of rules) {
      if (!(rule instanceof CSSFontFaceRule) || rule.style.getPropertyValue('font-family').replace(/['"]/gu, '').trim() !== family) continue;
      const src = /url\(["']?([^"')]+)["']?\)/u.exec(rule.style.getPropertyValue('src'))?.[1];
      if (!src) continue;
      const bytes = new Uint8Array(await (await fetch(new URL(src, sheet.href ?? location.href))).arrayBuffer());
      let text = '';
      for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192));
      const range = rule.style.getPropertyValue('unicode-range');
      faces.push(`@font-face{font-family:'BagLib UI';font-weight:${rule.style.getPropertyValue('font-weight') || 400};${range ? `unicode-range:${range};` : ''}src:url(data:font/woff2;base64,${btoa(text)}) format('woff2')}`);
    }
  }
  return faces.join('');
})().catch(() => { fonts = null; return ''; });

/** The Save buttons that are on the screen; what a page downloads is told by the one that was opened last. */
const buttons: React.RefObject<HTMLElement | null>[] = [];
const isMine = (own: React.RefObject<HTMLElement | null>) => buttons.filter(item => item.current?.getClientRects().length).at(-1) === own;

/**
 * KEY-858: the one Save button. A click saves the text; the small arrow offers the text or a PDF. What happened drops down under it, with Undo and Open.
 * `over` is for a button above an open web page: its menu and message are then drawn over that page.
 */
export function PageSave({ save, over = false, size = 'small', page, disabled, where, onSaved, onOpen, align = 'end' }: {
  save: (as: SaveAs) => Promise<WebSaved>; over?: boolean; size?: 'small' | 'site'; /** What is saved; another one takes the old message away. */ page: string; disabled?: boolean;
  where?: Pick<AddRequest, 'context' | 'onAdded'>; onSaved?: (saved: WebSaved) => void; onOpen?: () => void; align?: 'start' | 'end';
}) {
  const { t, dir } = useThemeLanguage();
  const work = useAddWork();
  const root = useRef<HTMLDivElement>(null), acts = useRef<Partial<Record<DropAct, () => unknown>>>({}), timer = useRef(0), closedAt = useRef(0);
  const [drop, setDrop] = useState<DropState | null>(null);
  const [busy, setBusy] = useState(false);
  const downloading = useRef<string | null>(null);

  const hide = useCallback(() => { window.clearTimeout(timer.current); acts.current = {}; setDrop(null); }, []);
  const show = useCallback((next: DropState | null, doing: Partial<Record<DropAct, () => unknown>> = {}, seconds = 0) => {
    hide();
    if (!next) return;
    acts.current = { close: () => { closedAt.current = Date.now(); hide(); }, ...doing };
    setDrop(next);
    if (seconds) timer.current = window.setTimeout(hide, seconds * 1000);
  }, [hide]);
  useEffect(() => { buttons.push(root); return () => { buttons.splice(buttons.indexOf(root), 1); window.clearTimeout(timer.current); }; }, []);

  const told = useCallback((saved: WebSaved, head: string, detail: string) => {
    const undo = async () => {
      await window.electronAPI.addMaterial.undo({ workIds: [saved.workId] });
      await work.shown();
      where?.onAdded?.({ workIds: [] });
      show({ kind: 'note', icon: 'undo-2', head: t('addUndone'), detail: saved.title, closeLabel: t('close'), acts: [] }, {}, 4);
    };
    show({ kind: 'note', icon: 'circle-check', head, detail: where?.context ? `${detail} · ${where.context.pathwayName}` : detail, closeLabel: t('close'), acts: [...saved.fresh ? [{ act: 'undo' as const, label: t('addUndo'), icon: 'undo-2' as const }] : [], { act: 'open', label: t('addOpen'), icon: 'book-open', main: true }] },
      { undo, open: () => { show(null); onOpen?.(); void work.open(saved.workId); } }, 14);
  }, [onOpen, show, t, where, work]);

  const keep = async (as: SaveAs) => {
    if (busy) return;
    show(null); setBusy(true);
    try {
      const saved = await save(as);
      await work.saved(saved, where, true);
      told(saved, t(saved.fresh ? 'addSavedArticle' : 'addSavedHere'), saved.title || t(saved.pdf ?? as === 'pdf' ? 'addSavedAsPdf' : 'addSavedAsArticle'));
      onSaved?.(saved);
    } catch (error) {
      const why = webFaultKey(error);
      // ADD-08: distinguish a genuinely empty page from a save/write failure (which offers Try again + As PDF).
      const empty = as === 'text' && why === 'addWebEmpty';
      const saveFailed = why === 'addWebSaveFailed';
      const acts: Extract<DropState, { kind: 'note' }>['acts'] = empty
        ? [{ act: 'pdf', label: t('addAsPdf'), icon: 'image', main: true }]
        : saveFailed && as === 'text'
          ? [{ act: 'pdf', label: t('addAsPdf'), icon: 'image' }, { act: 'retry', label: t('addTryAgain'), main: true }]
          : [{ act: 'retry', label: t('addTryAgain'), main: true }];
      show({ kind: 'note', icon: 'circle-alert', alert: true, head: t(saveFailed ? 'addNotSavedThisTime' : 'addNotSaved'), detail: t(why), closeLabel: t('close'), acts }, { retry: () => keep(as), pdf: () => keep('pdf') });
    } finally { setBusy(false); }
  };
  const menu = () => {
    if (drop?.kind === 'menu' || Date.now() - closedAt.current < 250) { show(null); return; }
    show({ kind: 'menu', label: t('addSaveHow'), items: [{ act: 'text', icon: 'file-text', label: t('addAsText'), hint: t('addAsTextHint') }, { act: 'pdf', icon: 'image', label: t('addAsPdf'), hint: t('addAsPdfHint') }] }, { text: () => keep('text'), pdf: () => keep('pdf') });
  };

  // What the page downloads is told in the same place.
  const onDownload = useCallback((download: PageDownload) => {
    if (!isMine(root)) return;
    const { id, name, state, progress, saved } = download, say = (head: string, icon: 'download' | 'circle-alert') => ({ kind: 'note' as const, icon, head, detail: name, closeLabel: t('close') });
    if (state === 'going' || state === 'adding') {
      if (state === 'going' && progress <= 0 || downloading.current === null) downloading.current = id;
      if (downloading.current !== id) return;
      show({ ...say(t(state === 'going' ? 'addDownloading' : 'addDownloadAdding'), 'download'), progress: state === 'going' ? progress : -1, acts: state === 'going' ? [{ act: 'cancel', label: t('cancel') }] : [] }, { cancel: () => window.electronAPI.pageSave.cancelDownload(id), close: () => { downloading.current = ''; show(null); } });
      return;
    }
    if (downloading.current === id || downloading.current === '') downloading.current = null;
    if (state === 'cancelled') show(null);
    else if (state === 'failed') show({ ...say(t('addDownloadFailed'), 'circle-alert'), alert: true, acts: [] });
    else if (saved) void work.saved(saved, where, true).then(() => told(saved, t(saved.fresh ? 'addDownloaded' : 'addSavedHere'), name));
  }, [show, t, told, where, work]);
  const hear = useRef(onDownload);
  useEffect(() => { hear.current = onDownload; });
  useEffect(() => over ? window.electronAPI?.pageSave?.onDownload(download => hear.current(download)) : undefined, [over]);

  useEffect(() => { if (over) void typeface(); }, [over]);

  // Another page: the message about the last one goes, but not one that still counts.
  const last = useRef(page);
  useEffect(() => { if (last.current === page) return; last.current = page; if (downloading.current === null) show(null); }, [page, show]);

  const act = (name: string | undefined) => { void acts.current[name as DropAct]?.(); };
  const kind = drop?.kind;
  const sent = useRef(false);
  useLayoutEffect(() => {
    if (!over) return;
    const api = window.electronAPI.pageSave;
    if (!drop) { if (sent.current) { sent.current = false; void api.drop({ state: null } as never).catch(() => {}); } return; }
    let alive = true;
    const place = async () => {
      const box = root.current?.getBoundingClientRect(), look = getComputedStyle(root.current ?? document.documentElement);
      if (!box) return;
      const first = !sent.current;
      sent.current = true;
      const colors = Object.fromEntries(DROP_COLORS.map(name => [name, look.getPropertyValue(`--color-${COLOR_OF[name]}-val`).trim()])) as DropColors;
      const styles = first ? await typeface() : undefined;
      if (alive) await api.drop({ state: drop, top: box.bottom + (size === 'site' ? 10 : 6), end: dir === 'rtl' ? box.left : box.right, dir: dir === 'rtl' ? 'rtl' : 'ltr', colors, focus: drop.kind === 'menu', fonts: styles });
    };
    const again = () => { void place().catch(() => {}); };
    again();
    window.addEventListener('resize', again);
    return () => { alive = false; window.removeEventListener('resize', again); };
  }, [dir, drop, over, size]);
  useEffect(() => () => { if (sent.current) void window.electronAPI.pageSave.drop({ state: null } as never).catch(() => {}); }, []);
  useEffect(() => over ? window.electronAPI?.pageSave?.onAct(name => { if (sent.current) act(name); }) : undefined, [over]);

  const site = size === 'site', Arrow = kind === 'menu' ? ChevronUp : ChevronDown;
  const part = 'inline-flex cursor-pointer items-center justify-center bg-primary font-bold text-primary-contrast hover:opacity-95 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-default';
  return <div ref={root} data-page-save={busy ? 'busy' : kind ?? 'ready'} className={`relative inline-flex shrink-0 ${site ? 'h-11 text-base' : 'h-8 text-[13px]'} ${disabled ? 'opacity-45' : ''}`}>
    <button type="button" data-page-save-now disabled={disabled || busy} aria-busy={busy} onClick={() => void keep('text')} className={`${part} rounded-s-[9px] ${site ? 'gap-2 rounded-s-xl px-4' : 'gap-1.5 px-3'}`}>{busy ? <LoaderCircle className={`animate-spin motion-reduce:animate-none ${site ? 'size-[18px]' : 'size-[15px]'}`} aria-hidden="true" /> : <BookmarkPlus className={site ? 'size-[18px]' : 'size-[15px]'} aria-hidden="true" />}<span>{t(busy ? 'addSavingNow' : 'addSaveNow')}</span></button>
    <button type="button" data-page-save-how disabled={disabled || busy} aria-haspopup="menu" aria-expanded={kind === 'menu'} aria-label={t('addSaveHow')} title={t('addSaveHow')} onClick={menu} className={`${part} rounded-e-[9px] border-s border-s-primary-contrast/35 ${site ? 'w-10 rounded-e-xl' : 'w-[30px]'}`}><Arrow className={site ? 'size-[18px]' : 'size-[15px]'} aria-hidden="true" /></button>
    {!over && drop && <AnchoredPopup anchor={root} className="!overflow-visible" align={align} stay={drop.kind === 'note'} onClose={() => act('close')} style={{ ...HERE, width: DROP_WIDTH[drop.kind], maxWidth: 'calc(100vw - 16px)' }} dir={dir}
      onClick={event => act((event.target as Element).closest<HTMLElement>('[data-act]')?.dataset.act)}
      onKeyDown={event => { if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return; const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role=menuitem]')); if (!items.length) return; event.preventDefault(); items[nextItem(items.indexOf(document.activeElement as HTMLElement), items.length, event.key === 'ArrowDown')].focus(); }}>
      <style>{DROP_CSS}</style><DropBody state={drop} /></AnchoredPopup>}
  </div>;
}

/** The same lines as over a page; every word in them was made safe where they are put together. */
function DropBody({ state }: { state: DropState }) {
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => { if (state.kind === 'menu') body.current?.querySelector<HTMLElement>('[role=menu]')?.focus(); }, [state.kind]);
  return <div ref={body} dangerouslySetInnerHTML={{ __html: dropHtml(state) }} />;
}
