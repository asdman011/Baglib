import React, { useEffect, useState } from 'react';
import type { ModestySettings } from '../../../shared/modesty';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { forgetModestyStatus } from '../reader/PdfModestyLayer';
import { Button } from '../ui/Button';

/** SET-02: the picture filter is turned on or off in its row; everything else about it is behind “Details”. */
export function ModestyInlineSwitch({ label, keys, onDetails }: { label: string; keys: readonly string[]; onDetails: () => void }) {
  const { t } = useThemeLanguage();
  const [settings, setSettings] = useState<ModestySettings | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () => void window.electronAPI?.modesty?.status().then(status => { if (alive) setSettings(status.settings); }, () => { if (alive) setFailed(true); });
    load();
    // The details window changes the same setting.
    window.addEventListener('focusin', load);
    return () => { alive = false; window.removeEventListener('focusin', load); };
  }, []);
  const on = settings?.enabled ?? false;
  const toggle = async () => {
    setFailed(false);
    try { setSettings((await window.electronAPI.modesty.setSettings({ enabled: !on })).settings); forgetModestyStatus(); } catch { setFailed(true); }
  };
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-2.5">
        <Button size="sm" variant="secondary" data-settings-entry="modestyFilter" data-settings-keys={keys.join(' ')} onClick={onDetails}>{t('settingsButtonDetails')}</Button>
        <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={!settings} data-settings-modesty-switch onClick={() => void toggle()}
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-50 ${on ? 'border-primary bg-primary' : 'border-subtle bg-canvas'}`}>
          <span aria-hidden="true" className={`pointer-events-none inline-block size-4 rounded-full bg-white shadow-xs transition-transform ${on ? 'translate-x-5 rtl:-translate-x-5' : 'translate-x-1 rtl:-translate-x-1'}`} />
        </button>
      </div>
      {failed && <p role="alert" className="text-[11px] text-danger">{t('studyActionFailed')}</p>}
    </div>
  );
}
