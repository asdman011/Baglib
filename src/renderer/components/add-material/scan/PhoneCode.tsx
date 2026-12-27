'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { CircleCheck, LoaderCircle, Wifi, WifiOff } from 'lucide-react';
import type { PhoneCameraStart } from '../../../../shared/document-scan';
import { useThemeLanguage } from '../../context/WorkspaceContext';
import { AddButton, Hint } from '../add-ui';

export const Status = ({ on, children }: { on?: boolean; children: React.ReactNode }) => <span role="status" data-scan-status={on ? 'on' : 'off'} className={`inline-flex items-center gap-2 text-[15px] ${on ? 'font-bold text-primary-text' : 'text-text-muted'}`}>
  {on ? <CircleCheck className="size-5 shrink-0" aria-hidden="true" /> : <Wifi className="size-5 shrink-0 animate-pulse motion-reduce:animate-none" aria-hidden="true" />}{children}
</span>;

/** The code the phone's camera opens, and what to do when it does not work. Used for documents and for the covers of books. */
export function PhoneCode({ start, connected, stopped, children }: { start: (address: string | undefined, lang: 'ar' | 'en') => Promise<PhoneCameraStart>; connected: boolean; /** It stopped by itself after a while. */ stopped?: boolean; children: React.ReactNode }) {
  const { t, lang } = useThemeLanguage(), speaks = lang === 'ar' ? 'ar' : 'en';
  const [answer, setAnswer] = useState<PhoneCameraStart | null>(null);
  const [slow, setSlow] = useState(false);
  const ask = useCallback((address?: string) => start(address, speaks).then(setAnswer, () => setAnswer({ ok: false, reason: 'start-failed', addresses: [] })), [speaks, start]);
  const again = (address?: string) => { setAnswer(null); void ask(address); };
  useEffect(() => { void ask(); }, [ask]);
  useEffect(() => { if (connected) return; const timer = setTimeout(() => setSlow(true), 25_000); return () => clearTimeout(timer); }, [connected]);
  const off = stopped || answer?.ok === false;
  return <div className="flex flex-wrap items-center gap-x-9 gap-y-6">
    <div className="grid size-66 shrink-0 place-items-center rounded-[20px] border border-border bg-white p-3.5 text-[#1e3e2b]">
      {!answer && !off ? <LoaderCircle className="size-9 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        : off || !answer?.ok ? <WifiOff className="size-12" aria-hidden="true" />
        : <svg data-scan-code={answer.url} viewBox={`0 0 ${answer.qr.size} ${answer.qr.size}`} role="img" aria-label={t('scannerPhoneQrAlt')} className="size-full" shapeRendering="crispEdges"><rect width={answer.qr.size} height={answer.qr.size} fill="#fff" /><path d={answer.qr.path} fill="#000" /></svg>}
    </div>
    <div className="flex min-w-0 flex-[1_1_300px] flex-col items-start gap-3.5">
      {off ? <><p role="alert" className="leading-relaxed">{t(answer?.ok === false && answer.reason === 'no-network' ? 'scanNoNetwork' : stopped ? 'scannerPhoneStopped' : 'scanNoStart')}</p><AddButton kind="plain" data-scan-retry className="min-h-11" onClick={() => again()}>{t('addTryAgain')}</AddButton></> : null}
      {children}
      {slow && !connected && !off && <Hint className="max-w-[52ch]">{t('scannerPhoneHelp')}</Hint>}
      {answer && answer.addresses.length > 1 && !connected && slow && <label className="flex items-center gap-2 text-sm text-text-muted">{t('scannerPhoneNetwork')}
        <select value={answer.ok ? answer.address : ''} onChange={event => again(event.target.value)} className="min-h-11 rounded-xl border border-border-hover bg-surface-raised px-3 text-text">{answer.addresses.map(item => <option key={item.address} value={item.address}>{item.name}</option>)}</select></label>}
    </div>
  </div>;
}
