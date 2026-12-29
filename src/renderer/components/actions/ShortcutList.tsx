'use client';
import React from 'react';
import type { TranslationKey } from '../../translations';
import { SHORTCUTS, SHORTCUT_SCOPES, shortcutHint, type ShortcutDefinition } from './shortcuts';

/** The reader's own sheet lists only the scopes used while reading (KEY-751). */
export const READER_SHORTCUT_SCOPES = ['reader', 'comments', 'ruler', 'paragraph', 'rsvp', 'ocr-review', 'pdf-compare'] as const;

/** Keys that do the same thing stand together on one line. */
const lines = (scope: string) => SHORTCUTS.filter(shortcut => shortcut.scopes.includes(scope)).reduce<ShortcutDefinition[][]>((all, shortcut) => {
  const last = all.at(-1);
  if (last?.[0].labelKey === shortcut.labelKey) last.push(shortcut); else all.push([shortcut]);
  return all;
}, []);

/** Both shortcut entry points render every workspace from the same registry; the screen one is on comes first (KEY-952). */
export function ShortcutList({ t, scopes, here }: { t: (key: TranslationKey) => string; scopes?: readonly string[]; here?: string }) {
  const section = ([scope, label]: [string, TranslationKey]) => <section key={scope} data-shortcut-scope={scope}>
    <h3 className="mb-2 font-bold">{t(label)}</h3>
    <dl className="divide-y divide-border rounded-lg border border-border">{lines(scope).map(line =>
      <div key={line[0].id} className="flex items-center gap-3 px-3 py-2">
        <dt className="min-w-0 flex-1">{t(line[0].labelKey)}</dt>
        <dd className="flex max-w-[60%] shrink-0 flex-wrap justify-end gap-1" dir="ltr">{line.map(shortcut =>
          <kbd key={shortcut.id} data-shortcut-id={shortcut.id} className="rounded border border-border bg-canvas px-1.5 py-0.5">{shortcutHint(shortcut.id)}</kbd>)}</dd>
      </div>)}
    </dl>
  </section>;
  const all = Object.entries(SHORTCUT_SCOPES).filter(([scope]) => (!scopes || scopes.includes(scope)) && lines(scope).length);
  const near = here ? all.filter(([scope]) => scope === here || scope === 'global') : all, other = here ? all.filter(entry => !near.includes(entry)) : [];
  return <div data-shortcut-registry className="space-y-5 text-xs leading-relaxed">
    {[...near].sort((a, b) => Number(b[0] === here) - Number(a[0] === here)).map(section)}
    {other.length > 0 && <details className="space-y-5"><summary className="cursor-pointer font-bold">{t('shortcutsOther')}</summary>{other.map(section)}</details>}
  </div>;
}
