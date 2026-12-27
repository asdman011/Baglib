'use client';

import { useEffect, useState } from 'react';
import { addonsApi, useAddons } from '../components/features/useAddons';

export interface Readiness { database: boolean | null; index: boolean | null; pdf: boolean | null }
const pending: Readiness = { database: null, index: null, pdf: null };

type ReadinessApi = Partial<Pick<Window['electronAPI'], 'getFtsStats'>> & { pdfEditor?: Partial<Pick<Window['electronAPI']['pdfEditor'], 'engineStatus'>> };

/** Read the existing DB/FTS probes and the PDF engine configuration, without starting the sidecar. */
export async function readReadiness(
  api: ReadinessApi | undefined = typeof window === 'undefined' ? undefined : window.electronAPI,
  options: { includePdf?: boolean } = {}
): Promise<Readiness> {
  const includePdf = options.includePdf !== false;
  const [storage, engine] = await Promise.allSettled([
    api?.getFtsStats?.(),
    includePdf ? api?.pdfEditor?.engineStatus?.() : Promise.resolve(undefined),
  ]);
  const stats = storage.status === 'fulfilled' ? storage.value : undefined;
  const pdf = engine.status === 'fulfilled' ? engine.value : undefined;
  return {
    database: stats?.databaseReady === true,
    index: stats?.indexReady === true,
    // Not asked is not a failure: with the PDF tools off, or before the add-ons are read, nothing is wrong to report.
    pdf: includePdf ? pdf?.ok === true && pdf.data.configured === true && pdf.data.status !== 'error' : null,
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
    const timer = setInterval(() => { void refresh(); }, 30000);
    window.addEventListener('focus', refresh);
    return () => { alive = false; sequence++; clearInterval(timer); unsubscribe?.(); window.removeEventListener('focus', refresh); };
  }, [pdfToolsEnabled]);
  return readiness;
}
