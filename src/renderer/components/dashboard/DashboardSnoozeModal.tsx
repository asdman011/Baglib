'use client';

import React, { useState } from 'react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { PAUSE_NOW_EVENT } from '../../../shared/study-rhythm';

interface DashboardSnoozeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenSettings?: () => void;
}

const CHOICES = [null, 15, 30] as const;

/** Pauses at once, until the user is back or for a time (KEY-956, HOM-05). */
export const DashboardSnoozeModal: React.FC<DashboardSnoozeModalProps> = ({ isOpen, onClose, onOpenSettings }) => {
  const { t, lang, dir } = useThemeLanguage();
  const [minutes, setMinutes] = useState<number | null>(null);
  const [opened] = useState(() => Date.now());
  const until = (count: number) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US', { hour: 'numeric', minute: '2-digit' }).format(opened + count * 60_000);

  return (
    <Modal open={isOpen} onClose={onClose} title={t('pauseTitle')} description={t('dashPrayerSnoozeDesc')} size="lg">
      <div dir={dir} className="space-y-4" data-dashboard-snooze-modal>
        <div role="radiogroup" aria-label={t('pauseTitle')} className="space-y-2.5">
          {CHOICES.map(choice => (
            <label key={String(choice)} className={`flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3.5 text-sm ${minutes === choice ? 'border-primary bg-here' : 'border-border hover:bg-canvas'}`}>
              <input type="radio" name="pause-length" data-pause-length={choice ?? 'back'} checked={minutes === choice} onChange={() => setMinutes(choice)} className="size-4 accent-primary" />
              <span className="flex-1 font-semibold text-text">{t(choice === null ? 'pauseUntilBack' : choice === 15 ? 'pauseFifteen' : 'pauseThirty')}</span>
              <span className="text-xs text-text-muted">{choice === null ? t('pauseOnePress') : t('pauseUntil', { time: until(choice) })}</span>
            </label>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
          {onOpenSettings && <button type="button" data-pause-every className="me-auto rounded-lg px-2 py-1.5 text-sm text-primary-text hover:underline" onClick={() => { onClose(); onOpenSettings(); }}>{t('pauseEvery')}</button>}
          <Button type="button" variant="secondary" onClick={onClose}>{t('cancel')}</Button>
          <Button type="button" variant="primary" data-pause-now onClick={() => { onClose(); window.dispatchEvent(new CustomEvent(PAUSE_NOW_EVENT, { detail: minutes })); }}>{t('pauseNow')}</Button>
        </div>
      </div>
    </Modal>
  );
};
