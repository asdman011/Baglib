'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Lock } from 'lucide-react';
import { Button } from '../ui/Button';
import type { TranslationKey } from '../../translations';

export interface PdfPasswordPromptProps {
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
  dir?: 'rtl' | 'ltr';
  bookTitle?: string;
  wrong?: boolean;
  attempt?: number;
  submitting?: boolean;
  onSubmit: (password: string) => void | Promise<void>;
  onBack?: () => void;
}

export const PdfPasswordPrompt: React.FC<PdfPasswordPromptProps> = ({
  t,
  dir,
  bookTitle,
  wrong = false,
  attempt = 0,
  submitting = false,
  onSubmit,
  onBack,
}) => {
  const resolvedDir: 'rtl' | 'ltr' =
    dir ?? (typeof document !== 'undefined' && document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr');

  const [value, setValue] = useState('');
  const [shown, setShown] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    if (wrong && el.value) {
      el.select();
    }
  }, [wrong, attempt]);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!value || submitting) return;
    void onSubmit(value);
  };

  return (
    <div
      data-pdf-password-prompt
      dir={resolvedDir}
      style={{ direction: resolvedDir }}
      className="w-full h-full flex flex-col items-center justify-center p-6 sm:p-8 select-none"
    >
      <div className="w-full max-w-md rounded-2xl border border-border bg-surface shadow-sm p-6 sm:p-8 flex flex-col gap-5">
        <div className="flex flex-col items-center text-center gap-2.5">
          <div className="w-11 h-11 rounded-2xl bg-canvas border border-border flex items-center justify-center text-text-muted">
            <Lock className="w-5 h-5" aria-hidden="true" />
          </div>
          <h3 className="font-display text-lg font-semibold text-text leading-snug">
            {t('pdfLockedTitle')}
          </h3>
          {bookTitle && (
            <p dir="auto" className="text-xs font-medium text-text-muted truncate max-w-full">
              {bookTitle}
            </p>
          )}
          <p className="text-sm text-text-muted leading-relaxed">
            {t('pdfLockedBody')}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <div className="space-y-1.5">
            <label htmlFor="pdf-unlock-password-input" className="block text-xs font-medium text-text text-start">
              {t('opdsServerPassword')}
            </label>
            <div className="relative flex items-center">
              <input
                ref={inputRef}
                id="pdf-unlock-password-input"
                data-pdf-password-input
                type={shown ? 'text' : 'password'}
                autoComplete="off"
                spellCheck={false}
                autoFocus
                disabled={submitting}
                value={value}
                onChange={event => setValue(event.target.value)}
                aria-invalid={wrong ? 'true' : undefined}
                aria-describedby={wrong ? 'pdf-unlock-password-error' : undefined}
                className={`w-full h-10 rounded-[10px] border bg-canvas text-text text-sm ps-3 pe-10 outline-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:opacity-60 ${
                  wrong ? 'border-danger' : 'border-border focus:border-primary'
                }`}
              />
              <button
                type="button"
                data-pdf-password-toggle
                disabled={submitting}
                aria-label={t(shown ? 'stirlingOptHidePassword' : 'stirlingOptShowPassword')}
                title={t(shown ? 'stirlingOptHidePassword' : 'stirlingOptShowPassword')}
                aria-pressed={shown}
                onClick={() => setShown(prev => !prev)}
                className="absolute end-1.5 inline-flex items-center justify-center size-7 rounded-lg text-text-muted hover:text-text hover:bg-surface/80 transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-focus"
              >
                {shown ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
              </button>
            </div>
            {wrong && (
              <p
                id="pdf-unlock-password-error"
                role="alert"
                data-pdf-password-error
                className="text-xs text-danger text-start leading-relaxed pt-0.5"
              >
                {t('pdfWrongPassword')}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button
              type="submit"
              variant="primary"
              size="md"
              loading={submitting}
              disabled={!value || submitting}
              data-pdf-password-submit
              className="flex-1 min-w-[120px]"
            >
              {t('pdfResultOpen')}
            </Button>
            {onBack && (
              <Button
                type="button"
                variant="secondary"
                size="md"
                disabled={submitting}
                onClick={onBack}
                data-pdf-password-back
                icon={<ArrowLeft className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />}
              >
                {t('readerMissingFileBack')}
              </Button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
