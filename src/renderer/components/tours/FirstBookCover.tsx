'use client';

import React from 'react';
import { useThemeLanguage } from '../context/WorkspaceContext';

/** The cover of "Your first book", as on its first page. Its colours are the book's own, the same in both themes. */
export function FirstBookCover({ className = 'w-full' }: { className?: string }) {
  const { t } = useThemeLanguage();
  return <div aria-hidden="true" className={`@container relative aspect-[148/210] rounded-md bg-[#1e3e2b] text-center shadow-lg ${className}`}>
    <div className="absolute inset-[5cqw] flex flex-col items-center justify-center gap-[5cqw] rounded border border-[#d9b36a]/70 p-[4cqw]">
      <span className="text-[7cqw] font-bold text-[#d9b36a]">{t('brand')}</span>
      <span className="font-display text-[13cqw] font-bold leading-tight text-white">{t('firstBookTitle')}</span>
    </div>
  </div>;
}
