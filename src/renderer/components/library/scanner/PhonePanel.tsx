/**
 * KEY-640: "Use my phone". While this panel is open BagLib serves the phone scanner page on the home network; the
 * QR code opens it on the phone. Closing the panel stops the link (the server closes its socket).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Copy, Loader2, Smartphone, Wifi, X } from 'lucide-react';
import type { TranslationKey } from '../../../translations';
import type { LanAddress, PhoneLinkStart } from '../../../../shared/book-scanner';

type T = (key: TranslationKey, vars?: Record<string, string | number>) => string;

interface PhonePanelProps { sessionId: string; t: T; onClose: (stoppedIdle?: boolean) => void }

export const PhonePanel: React.FC<PhonePanelProps> = ({ sessionId, t, onClose }) => {
  const api = window.electronAPI.bookScanner;
  const [state, setState] = useState<PhoneLinkStart | null>(null);
  const [addresses, setAddresses] = useState<LanAddress[]>([]);
  const [copied, setCopied] = useState(false);
  const closing = useRef(false);
  // The parent may pass a new function each render; a changed callback must not restart the link.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  const start = useCallback(async (address?: string) => {
    setState(null);
    try {
      const result = await api.phoneStart(sessionId, address);
      setAddresses(result.addresses);
      setState(result);
    } catch {
      setState({ ok: false, reason: 'start-failed', addresses });
    }
    // `addresses` only fills the fallback; re-running on its change would restart the link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, sessionId]);

  useEffect(() => {
    void start();
    const off = api.onPhoneStopped(event => { if (event.sessionId === sessionId) { closing.current = true; closeRef.current(true); } });
    return () => { off(); if (!closing.current) void api.phoneStop(); };
  }, [api, sessionId, start]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); closeRef.current(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const copy = async () => {
    if (!state?.ok) return;
    try { await navigator.clipboard.writeText(state.url); setCopied(true); window.setTimeout(() => setCopied(false), 2500); } catch { /* clipboard refused: the address stays visible */ }
  };

  const failKey: TranslationKey = state && 'reason' in state && state.reason === 'no-network' ? 'scannerPhoneNoNetwork' : 'scannerPhoneFailed';

  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4" role="dialog" aria-modal="true" aria-labelledby="phone-panel-title" data-testid="scanner-phone-panel">
      <div className="w-full max-w-3xl max-h-full overflow-y-auto rounded-2xl border border-white/10 bg-surface shadow-2xl">
        <header className="flex items-center justify-between gap-3 px-5 py-3 border-b border-white/10 bg-surface-raised">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-primary/10 text-primary"><Smartphone className="w-5 h-5" /></div>
            <h3 id="phone-panel-title" className="text-lg font-bold text-text-primary leading-relaxed">{t('scannerPhoneTitle')}</h3>
          </div>
          <button type="button" onClick={() => onClose()} aria-label={t('close')} className="p-2 rounded-lg text-text-tertiary hover:text-text-primary hover:bg-white/5"><X className="w-5 h-5" /></button>
        </header>
        <div className="grid gap-6 p-6 md:grid-cols-[auto_minmax(0,1fr)] items-start">
          <div className="mx-auto">
            <div className="w-64 h-64 rounded-2xl bg-white p-3 shadow-inner flex items-center justify-center">
              {!state && <Loader2 className="w-8 h-8 animate-spin text-slate-500" aria-label={t('scannerPhoneStarting')} />}
              {state?.ok && (
                <svg viewBox={`0 0 ${state.qr.size} ${state.qr.size}`} role="img" aria-label={t('scannerPhoneQrAlt')} className="w-full h-full" shapeRendering="crispEdges" data-testid="scanner-phone-qr">
                  <rect width={state.qr.size} height={state.qr.size} fill="#fff" />
                  <path d={state.qr.path} fill="#000" />
                </svg>
              )}
              {state && !state.ok && <Wifi className="w-10 h-10 text-slate-400" />}
            </div>
          </div>
          <div className="space-y-4 min-w-0">
            {state && !state.ok && (
              <p role="alert" className="rounded-lg bg-red-500/10 border border-red-500/30 px-3 py-2 text-sm text-text-primary leading-relaxed">
                {t(failKey)}
              </p>
            )}
            <ol className="space-y-2 text-sm text-text-primary leading-relaxed list-decimal ps-5">
              <li>{t('scannerPhoneStep1')}</li>
              <li>{t('scannerPhoneStep2')}</li>
              <li>{t('scannerPhoneStep3')}</li>
            </ol>
            {state?.ok && (
              <div className="flex items-center gap-2 rounded-lg bg-canvas border border-white/10 px-3 py-2">
                <code dir="ltr" className="flex-1 min-w-0 truncate text-xs text-text-secondary" data-testid="scanner-phone-url">{state.url}</code>
                <button type="button" onClick={() => void copy()} title={t('scannerPhoneCopy')} aria-label={t('scannerPhoneCopy')} className="p-1.5 rounded text-text-tertiary hover:text-text-primary hover:bg-white/5"><Copy className="w-4 h-4" /></button>
              </div>
            )}
            {copied && <p role="status" className="text-xs text-emerald-400">{t('scannerPhoneCopied')}</p>}
            {addresses.length > 1 && (
              <label className="flex items-center gap-2 text-sm text-text-secondary">
                <span>{t('scannerPhoneNetwork')}</span>
                <select
                  value={state?.ok ? state.address : ''}
                  onChange={event => void start(event.target.value)}
                  className="flex-1 min-w-0 rounded-lg bg-canvas border border-white/10 px-2 py-1.5 text-text-primary"
                >
                  {addresses.map(entry => <option key={entry.address} value={entry.address}>{`${entry.name} (${entry.address})`}</option>)}
                </select>
              </label>
            )}
            <p className="text-xs text-text-tertiary leading-relaxed">{t('scannerPhoneHelp')}</p>
            <p className="text-xs text-text-tertiary leading-relaxed">{t('scannerPhoneIdle')}</p>
            <button type="button" onClick={() => onClose()} className="rounded-lg border border-white/15 px-3 py-1.5 text-sm text-text-primary hover:bg-white/5">{t('scannerPhoneStop')}</button>
          </div>
        </div>
      </div>
    </div>
  );
};
