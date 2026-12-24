'use client';

import { useEffect, useState } from 'react';

const known = new Map<string, string>();
const MOST = 6000;
const listeners = new Set<() => void>();
const waiting = new Map<string, Set<string>>();
let timer: ReturnType<typeof setTimeout> | null = null;

function ask(script: string, references: readonly string[]): void {
  const queue = waiting.get(script) ?? new Set<string>();
  for (const reference of references) if (!known.has(`${script}|${reference}`)) queue.add(reference);
  if (!queue.size) return;
  waiting.set(script, queue);
  timer ??= setTimeout(() => {
    timer = null;
    for (const [from, wanted] of [...waiting]) {
      waiting.delete(from);
      const all = [...wanted];
      for (let index = 0; index < all.length; index += 100) {
        void window.electronAPI?.quran?.ayahLines?.({ script: from, references: all.slice(index, index + 100) }).then(result => {
          if (!result?.ok) return;
          if (known.size > MOST) known.clear();
          for (const line of result.data) known.set(`${from}|${line.surah}:${line.ayah}`, line.text);
          for (const listener of listeners) listener();
        }).catch(() => {});
      }
    }
  }, 20);
}

/** The words of ayahs from anywhere in the Quran; asked for together and kept. */
export function useAyahLines(script: string, references: readonly string[]): (reference: string) => string {
  const [, refresh] = useState(0);
  const key = references.join(' ');
  useEffect(() => {
    if (!script || !key) return;
    const listener = () => refresh(count => count + 1);
    listeners.add(listener);
    ask(script, key.split(' '));
    return () => { listeners.delete(listener); };
  }, [script, key]);
  return reference => known.get(`${script}|${reference}`) ?? '';
}
