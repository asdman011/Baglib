'use client';

import React, { useRef } from 'react';
import { ArrowRight, Moon, Sun } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Button, Modal } from '../ui';
import { FirstBookCover } from './FirstBookCover';

const choice = (chosen: boolean) => `inline-flex h-9 items-center gap-1.5 rounded-xl border px-3.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${chosen ? 'border-primary bg-primary/10 font-semibold text-primary-text' : 'border-border text-muted hover:bg-canvas hover:text-main'}`;

/** The one question a new user is asked: read the first book, or go straight in (KEY-798). Everything else is in Settings. */
export function WelcomeScreen({ onStart, onLeave }: { onStart: () => void; onLeave: () => void }) {
  const { t, dir, lang, theme, toggleLanguage, toggleTheme } = useThemeLanguage();
  const start = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null);
  return (
    <div className="fixed inset-0 z-[90] grid place-items-center overflow-y-auto bg-canvas/85 p-4 backdrop-blur-md">
      <Modal asChild open onClose={onLeave} focusRef={panel} initialFocus={start}>
        <div ref={panel} role="dialog" aria-modal="true" aria-labelledby="welcome-title" dir={dir} data-welcome className="tour-card grid w-full max-w-3xl overflow-hidden rounded-3xl border border-subtle bg-surface text-main shadow-2xl sm:grid-cols-[15rem_1fr]">
          <div aria-hidden="true" className="hidden place-items-center bg-canvas p-8 sm:grid">
            <FirstBookCover />
          </div>
          <div className="flex flex-col gap-6 p-7 text-start sm:p-9">
            <div className="space-y-2">
              <h2 id="welcome-title" className="font-display text-2xl font-bold leading-relaxed text-text">{t('welcomeTitle')}</h2>
              <p className="text-sm leading-loose text-muted">{t('welcomeBody')}</p>
            </div>
            <div className="flex flex-wrap gap-x-8 gap-y-4">
              <div role="group" aria-label={t('settingLanguage')} className="flex gap-2">
                <button type="button" lang="ar" data-welcome-lang="ar" aria-pressed={lang === 'ar'} onClick={() => { if (lang !== 'ar') toggleLanguage(); }} className={choice(lang === 'ar')}>العربية</button>
                <button type="button" lang="en" data-welcome-lang="en" aria-pressed={lang === 'en'} onClick={() => { if (lang !== 'en') toggleLanguage(); }} className={choice(lang === 'en')}>English</button>
              </div>
              <div role="group" aria-label={t('settingTheme')} className="flex gap-2">
                <button type="button" data-welcome-theme="light" aria-pressed={theme !== 'dark'} onClick={() => { if (theme === 'dark') toggleTheme(); }} className={choice(theme !== 'dark')}><Sun className="size-4" aria-hidden="true" />{t('themeLight')}</button>
                <button type="button" data-welcome-theme="dark" aria-pressed={theme === 'dark'} onClick={() => { if (theme !== 'dark') toggleTheme(); }} className={choice(theme === 'dark')}><Moon className="size-4" aria-hidden="true" />{t('themeDark')}</button>
              </div>
            </div>
            <div className="mt-auto space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button ref={start} data-welcome-start onClick={onStart} className="h-11 px-5">{t('welcomeStart')}<ArrowRight className="size-4 rtl:rotate-180" aria-hidden="true" /></Button>
                <Button variant="ghost" data-welcome-leave onClick={onLeave} className="h-11">{t('welcomeLeave')}</Button>
              </div>
              <p className="text-xs leading-relaxed text-muted">{t('welcomeNote')}</p>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
