'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ADD_MATERIAL_EVENT, type AddRequest } from './open';
import { OPEN_SITE_EVENT, type SiteRequest } from './site';
import { useAddWork } from './useAddWork';

const AddMaterialWindow = React.lazy(() => import('./AddMaterialWindow').then(module => ({ default: module.AddMaterialWindow })));
const SiteScreen = React.lazy(() => import('./SiteScreen').then(module => ({ default: module.SiteScreen })));

/** KEY-843: waits for a call from anywhere in the app, and tells when a followed folder brought something new. */
export function AddMaterialHost() {
  const work = useAddWork();
  const [request, setRequest] = useState<(AddRequest & { key: number }) | null>(null);
  useEffect(() => {
    let key = 0;
    const open = (event: Event) => {
      const asked = (event as CustomEvent<AddRequest>).detail ?? {};
      if (asked.paths?.length) { void work.addPaths(asked.paths, asked); return; }
      setRequest({ ...asked, key: ++key + Date.now() });
    };
    window.addEventListener(ADD_MATERIAL_EVENT, open);
    return () => window.removeEventListener(ADD_MATERIAL_EVENT, open);
  }, [work]);
  useEffect(() => window.electronAPI?.addMaterial?.onFolderBrought?.(brought => void work.folderBrought(brought)), [work]);
  useEffect(() => window.electronAPI?.bookScanner?.onDigital?.(books => void work.copiesBrought(books)), [work]);
  const [site, setSite] = useState<SiteRequest | null>(null);
  useEffect(() => { const open = (event: Event) => setSite((event as CustomEvent<SiteRequest>).detail); window.addEventListener(OPEN_SITE_EVENT, open); return () => window.removeEventListener(OPEN_SITE_EVENT, open); }, []);
  const closeSite = useCallback(() => setSite(null), []);
  if (site) return <React.Suspense fallback={null}><SiteScreen key={site.url} site={site} onClose={closeSite} /></React.Suspense>;
  if (!request) return null;
  return <React.Suspense fallback={null}><AddMaterialWindow key={request.key} request={request} work={work} onClose={() => setRequest(null)} /></React.Suspense>;
}
