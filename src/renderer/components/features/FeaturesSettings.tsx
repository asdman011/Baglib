'use client';

import React from 'react';
import { useWorkspace } from '../context/WorkspaceContext';
import { SourceFeedStatus } from '../library/SourceFeedStatus';
import { FeatureControls, FEATURE_HINTS, FEATURE_NAMES } from './FeatureControls';
import { useFeatures } from './useFeatures';

/** Every optional part of BagLib: what is installed, and what can be added or removed. */
export function FeaturesSettings() {
  const { t } = useWorkspace();
  const features = useFeatures();
  return <div className="space-y-3" data-features-settings>
    <p className="text-sm leading-loose text-muted">{t('featuresHint')}</p>
    {features.map(feature => <section key={feature.id} className="space-y-2 rounded-xl border border-subtle p-3">
      <h3 className="font-semibold">{t(FEATURE_NAMES[feature.id])}</h3>
      <p className="text-sm leading-relaxed text-muted">{t(FEATURE_HINTS[feature.id])}</p>
      <FeatureControls feature={feature} />
    </section>)}
    <SourceFeedStatus />
  </div>;
}
