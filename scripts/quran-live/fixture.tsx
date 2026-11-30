import React, { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import { AppLauncher } from '../../src/renderer/components/layout/AppLauncher';
import { QuranResourceView } from '../../src/renderer/components/quran/QuranView';

function Fixture() {
  const workspace = useWorkspace();
  const { setViewMode } = workspace;
  useEffect(() => { setViewMode('quran'); }, [setViewMode]);
  Object.assign(window, { quranWorkspace: workspace });
  return <div className="h-screen flex bg-canvas" dir={workspace.dir}><AppLauncher /><QuranResourceView /></div>;
}
createRoot(document.getElementById('root')!).render(<WorkspaceProvider><Fixture /></WorkspaceProvider>);
