'use client';

import React, { useState } from 'react';
import { PackageOpen, PlayCircle } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import type { FeatureId } from '../../../shared/features';
import { FeatureControls, FEATURE_HINTS, FEATURE_NAMES } from './FeatureControls';
import { useFeature } from './useFeatures';

const FeaturePreview = React.lazy(() => import('./FeaturePreview').then(module => ({ default: module.FeaturePreview })));

/** KEY-470: shown on a page whose part was left out: what it is, a sample or a video, and the way to get it. */
export function FeatureNotice({ id, compact = false }: { id: FeatureId; compact?: boolean }) {
  const { t, dir } = useThemeLanguage();
  const feature = useFeature(id);
  const [playing, setPlaying] = useState(false);
  if (!feature || (feature.installed && !feature.restart)) return null;
  return <section dir={dir} data-feature-notice={id} className="mx-auto w-full max-w-3xl space-y-4 rounded-2xl border border-subtle bg-surface p-4 sm:p-6">
    <div className="flex items-start gap-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-pale-sky-500/10"><PackageOpen className="size-5 text-muted" aria-hidden="true" /></span>
      <div className="min-w-0 space-y-1">
        <h2 className="text-base font-semibold leading-relaxed">{feature.soon ? `${t(FEATURE_NAMES[id])} · ${t('comingSoon')}` : feature.restart ? t(FEATURE_NAMES[id]) : t('featureMissingTitle', { name: t(FEATURE_NAMES[id]) })}</h2>
        {!feature.restart && <p className="text-sm leading-relaxed text-muted">{t(FEATURE_HINTS[id])}</p>}
      </div>
    </div>
    <FeatureControls feature={feature} />
    {!feature.restart && !compact && feature.video && (playing
      ? <iframe data-feature-video src={`https://www.youtube-nocookie.com/embed/${feature.video}`} title={t('featureVideo')} loading="lazy" allow="encrypted-media; picture-in-picture; fullscreen" referrerPolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-presentation" className="aspect-video w-full rounded-xl border border-subtle" />
      : <div className="flex flex-wrap items-center gap-3"><button type="button" data-feature-play onClick={() => setPlaying(true)} className="inline-flex items-center gap-2 rounded-xl border border-subtle px-3 py-2 text-sm hover:bg-canvas"><PlayCircle className="size-4" aria-hidden="true" />{t('featureVideo')}</button><span className="text-xs text-muted">{t('featureVideoHint')}</span></div>)}
    {!feature.restart && !compact && feature.kind === 'data' && <React.Suspense fallback={<p role="status" className="text-sm text-muted">{t('loading')}</p>}><FeaturePreview id={id} /></React.Suspense>}
  </section>;
}
