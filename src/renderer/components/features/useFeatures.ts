'use client';

import { useEffect, useState } from 'react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import type { FeatureId, FeaturesAPI, FeatureStatus } from '../../../shared/features';

export const featuresApi = (): FeaturesAPI | undefined => typeof window === 'undefined' ? undefined : window.electronAPI?.features as FeaturesAPI | undefined;

/** The optional parts and their state, kept current. Empty until known, and in a plain browser. */
export function useFeatures(): FeatureStatus[] {
  const { lang } = useThemeLanguage();
  const [list, setList] = useState<FeatureStatus[]>([]);
  useEffect(() => {
    const api = featuresApi();
    if (!api) return;
    let alive = true;
    const load = () => { void api.list(lang === 'ar' ? 'ar' : 'en').then(value => { if (alive) setList(value); }).catch(() => {}); };
    load();
    const off = api.onChanged(load);
    return () => { alive = false; off(); };
  }, [lang]);
  return list;
}

export const useFeature = (id: FeatureId): FeatureStatus | undefined => useFeatures().find(feature => feature.id === id);
