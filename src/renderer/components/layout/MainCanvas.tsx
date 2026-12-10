'use client';

import React from 'react';

const FullPageBookReader = React.lazy(() =>
  import('../reader/FullPageBookReader').then((m) => ({ default: m.FullPageBookReader }))
);

export const MainCanvas: React.FC = () => {
  return (
    <React.Suspense fallback={<div className="flex-1 bg-canvas" />}>
      <FullPageBookReader />
    </React.Suspense>
  );
};
