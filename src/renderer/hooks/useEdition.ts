'use client';

import { useSyncExternalStore } from 'react';
import { FULL_EDITION, type Edition } from '../../shared/edition';
import type { FeaturesAPI } from '../../shared/features';

let known: Edition = FULL_EDITION, asked = false;
const listeners = new Set<() => void>();
const ask = () => {
  if (asked || typeof window === 'undefined' || !window.electronAPI) return;
  asked = true;
  const api = window.electronAPI.features as Partial<FeaturesAPI> | undefined;
  void api?.edition?.().then(value => { known = value; for (const tell of listeners) tell(); }, () => { asked = false; });
};
const subscribe = (listener: () => void) => { listeners.add(listener); ask(); return () => { listeners.delete(listener); }; };
ask();

/** KEY-981: what this version says "Coming soon" about; nothing until it is known. */
export const useEdition = (): Edition => useSyncExternalStore(subscribe, () => known, () => FULL_EDITION);

/** Outside React. */
export const currentEdition = (): Edition => known;
