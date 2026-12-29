'use client';

import { useEffect, useState } from 'react';
import { addonsApi, useAddons } from '../components/features/useAddons';
import type { FeaturesAPI } from '../../shared/features';

export interface Readiness { database: boolean | null; index: boolean | null; pdf: boolean | null }
const pending: Readiness = { database: null, index: null, pdf: null };

type ReadinessApi = Partial<Pick<Window['electronAPI'], 'getFtsStats'>> & {
  pdfEditor?: Partial<Pick<Window['electronAPI']['pdfEditor'], 'engineStatus'>>;
  features?: Partial<Pick<FeaturesAPI, 'list' | 'onChanged'>>;
};

/** Read the existing DB/FTS probes and the PDF engine configuration, without starting the sidecar. */
export async function readReadiness(
  api: ReadinessApi | undefined = typeof window === 'undefined' ? undefined : window.electronAPI,
  options: { includePdf?: boolean } = {}
): Promise<Readiness> {
  const includePdf = options.includePdf !== false;
  const checkPdf = async () => {
    if (!includePdf) return { skip: true as const };
    // KEY-943: a part left out at install time (SkipPdfTools) is not a failure; PDF tools report it when opened.
    if (api?.features?.list) {
      try {
        const list = await api.features.list('en');
        const pdfFeature = Array.isArray(list) ? list.find(item => item.id === 'pdfTools') : undefined;
        if (pdfFeature && !pdfFeature.installed) return { skip: true as const };
      } catch {
        // Fall through to engineStatus when feature status cannot be read.
      }
    }
    const status = await api?.pdfEditor?.engineStatus?.();
    return { skip: false as const, status };
  };
  const [storage, engine] = await Promise.allSettled([
    api?.getFtsStats?.(),
    checkPdf(),
  ]);
  const stats = storage.status === 'fulfilled' ? storage.value : undefined;
  const pdfResult = engine.status === 'fulfilled' ? engine.value : undefined;
  return {
    database: stats?.databaseReady === true,
    index: stats?.indexReady === true,
    // Not asked or not installed is not a failure: nothing is wrong to report.
    pdf: !includePdf || pdfResult?.skip
      ? null
      : pdfResult?.status?.ok === true && pdfResult.status.data.configured === true && pdfResult.status.data.status !== 'error',
  };
}

export function useReadiness() {
  const [readiness, setReadiness] = useState<Readiness>(pending);
  const { loaded: addonsLoaded, isEnabled } = useAddons();
  const addonsReady = addonsLoaded || !addonsApi();
  const pdfToolsEnabled = addonsReady && isEnabled('pdfTools');
  useEffect(() => {
    let alive = true;
    let sequence = 0;
    const refresh = async () => {
      const request = ++sequence;
      const next = await readReadiness(undefined, { includePdf: pdfToolsEnabled });
      if (alive && request === sequence) setReadiness(next);
    };
    void refresh();
    const unsubscribe = pdfToolsEnabled
      ? window.electronAPI?.pdfEditor?.onEngineStatusChanged?.(() => { void refresh(); })
      : undefined;
    const unsubscribeFeatures = window.electronAPI?.features?.onChanged?.(() => { void refresh(); });
    const timer = setInterval(() => { void refresh(); }, 30000);
    window.addEventListener('focus', refresh);
    return () => { alive = false; sequence++; clearInterval(timer); unsubscribe?.(); unsubscribeFeatures?.(); window.removeEventListener('focus', refresh); };
  }, [pdfToolsEnabled]);
  return readiness;
}
