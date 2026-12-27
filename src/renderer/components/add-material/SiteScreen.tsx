'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, LoaderCircle, RotateCw } from 'lucide-react';
import type { FeedBrowserState } from '../../../shared/feed';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { BrowserExtensionStrip } from '../feed/BrowserExtensionStrip';
import { getVisibleBounds } from '../feed/browser-bounds';
import { Layer } from '../ui/Layer';
import { Modal } from '../ui/Modal';
import { AddButton, AddIconButton } from './add-ui';
import { openAddMaterial } from './open';
import { PageSave } from './PageSave';
import type { SiteRequest } from './site';

/** KEY-858: a site inside BagLib. Its own page fills the screen under a bar with one Save button. */
export function SiteScreen({ site, onClose }: { site: SiteRequest; onClose: () => void }) {
  const { t, dir } = useThemeLanguage();
  const panel = useRef<HTMLDivElement>(null), host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<FeedBrowserState | null>(null);
  const [failed, setFailed] = useState(false);
  const rtl = dir === 'rtl', Chevron = rtl ? ChevronRight : ChevronLeft, Back = rtl ? ArrowRight : ArrowLeft, Forward = rtl ? ArrowLeft : ArrowRight;
  const leave = useCallback(() => { onClose(); openAddMaterial({ ...site.request, view: 'online', text: '' }); }, [onClose, site.request]);

  useEffect(() => {
    const api = window.electronAPI?.site;
    if (!api) return;
    let alive = true, sent = '', opened = false, frame = 0;
    const hear = api.onState(next => { if (alive && next.attached) setState(next); });
    const place = () => {
      frame = 0;
      const bounds = getVisibleBounds(host.current), now = JSON.stringify(bounds);
      if (!alive || now === sent) return;
      if (!opened) { if (!bounds) return; opened = true; sent = now; api.open(site.url, bounds).then(next => { if (alive) setState(next); }, error => { console.error('[site]', error); if (alive) setFailed(true); }); return; }
      sent = now;
      void api.bounds(bounds).catch(() => {});
    };
    const soon = () => { frame ||= requestAnimationFrame(place); };
    soon();
    const size = new ResizeObserver(soon), over = new MutationObserver(soon);
    if (host.current) size.observe(host.current);
    over.observe(document.body, { childList: true });
    window.addEventListener('resize', soon);
    return () => { alive = false; hear(); cancelAnimationFrame(frame); size.disconnect(); over.disconnect(); window.removeEventListener('resize', soon); void api.leave().catch(() => {}); };
  }, [site.url]);

  const go = (where: 'back' | 'forward' | 'reload') => { void window.electronAPI.site.go(where).then(setState).catch(() => {}); };
  const address = state?.url || site.url, loading = !state || state.loading;
  return <Layer><Modal asChild open onClose={leave} label={new URL(site.url).hostname} focusRef={panel}>
    <div ref={panel} data-site-screen dir={dir} className="fixed inset-0 flex flex-col bg-surface font-sans text-base text-text outline-none">
      <div className="flex h-16 shrink-0 items-center gap-1 border-b border-border bg-surface px-3 sm:px-4">
        <AddButton kind="ghost" data-site-results className="px-2.5" icon={<Chevron className="size-5" aria-hidden="true" />} onClick={leave}>{t('addResults')}</AddButton>
        <span aria-hidden="true" className="mx-1 h-6 w-px shrink-0 bg-border" />
        <AddIconButton data-site-back label={t('courseraBack')} disabled={!state?.canGoBack} onClick={() => go('back')}><Back className="size-5" aria-hidden="true" /></AddIconButton>
        <AddIconButton data-site-forward label={t('courseraForward')} disabled={!state?.canGoForward} onClick={() => go('forward')}><Forward className="size-5" aria-hidden="true" /></AddIconButton>
        <AddIconButton data-site-reload label={t('courseraReload')} onClick={() => go('reload')}><RotateCw className={`size-5 ${loading ? 'animate-spin motion-reduce:animate-none' : ''}`} aria-hidden="true" /></AddIconButton>
        <span data-site-address dir="ltr" title={address} className="mx-1 hidden h-10 min-w-0 flex-1 items-center rounded-xl bg-canvas px-3.5 text-[15px] text-text-muted sm:flex"><span className="truncate">{address}</span></span><span className="flex-1 sm:hidden" />
        <PageSave over size="site" page={address} disabled={!state?.attached} where={site.request} save={as => window.electronAPI.pageSave.page(as)} onOpen={onClose} />
        <BrowserExtensionStrip big tabId={state?.tabId} />
      </div>
      <div className="relative min-h-0 flex-1">
        {(loading || failed) && <p role={failed ? 'alert' : 'status'} className="absolute inset-0 flex items-center justify-center gap-2.5 text-text-muted">{failed ? t('addNeedsRestart') : <><LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />{t('feedBrowserLoading')}</>}</p>}
        <div ref={host} className="size-full" />
      </div>
    </div>
  </Modal></Layer>;
}
