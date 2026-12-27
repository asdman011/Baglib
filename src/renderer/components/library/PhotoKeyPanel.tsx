'use client';

import React, { useEffect, useState } from 'react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Button } from '../ui/Button';

/** KEY-854: the reader's own key for looking up a cover by its photo. It is encrypted, and never shown again. */
export function PhotoKeyPanel() {
  const { t } = useThemeLanguage();
  const [saved, setSaved] = useState<boolean | null>(null), [key, setKey] = useState(''), [bad, setBad] = useState(false);
  const api = window.electronAPI?.bookScanner;
  useEffect(() => { let alive = true; void api?.hasPhotoKey?.().then(has => { if (alive) setSaved(has); }, () => {}); return () => { alive = false; }; }, [api]);
  // The part for paper books is turned off.
  if (saved === null) return null;
  const save = async (value: string | null) => { const done = await api.setPhotoKey(value).catch(() => false); setBad(!done); if (done) { setSaved(value !== null); setKey(''); } };
  return <section data-photo-key className="space-y-2 rounded-xl border border-subtle bg-canvas/40 p-4">
    <h3 className="text-sm font-bold text-main">{t('photoKeyTitle')}</h3>
    <p className="text-sm leading-relaxed text-muted">{t('photoKeyHint')}</p>
    {saved ? <div className="flex flex-wrap items-center gap-3"><span className="text-sm">{t('photoKeySaved')}</span><Button variant="secondary" onClick={() => void save(null)}>{t('photoKeyRemove')}</Button></div>
      : <form className="flex flex-wrap items-center gap-2" onSubmit={event => { event.preventDefault(); void save(key); }}>
        <input type="password" autoComplete="off" dir="ltr" aria-label={t('photoKeyLabel')} placeholder={t('photoKeyLabel')} value={key} onChange={event => { setKey(event.target.value); setBad(false); }} className="h-10 min-w-0 flex-1 rounded-xl border border-subtle bg-surface px-3 text-sm outline-none focus-visible:outline-2 focus-visible:outline-focus" />
        <Button type="submit" disabled={!key.trim()}>{t('photoKeySave')}</Button></form>}
    {bad && <p role="alert" className="text-sm text-danger">{t('photoKeyBad')}</p>}
  </section>;
}
