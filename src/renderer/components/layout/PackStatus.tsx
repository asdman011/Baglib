'use client';
import { useEffect, useState } from 'react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { addonsApi, useAddons } from '../features/useAddons';
import { getQuranReaderCatalog } from '../../utils/quran-catalog';

type PackRowStatus = 'loading' | 'firstRunPresent' | 'firstRunMissing' | 'firstRunUnknown' | 'addonStateOff';

/** Which of the Quran, Sunnah and poetry packs are on this computer (Settings). */
export function PackStatus() {
  const { t } = useThemeLanguage();
  const { loaded: addonsLoaded, isEnabled } = useAddons();
  const addonsReady = addonsLoaded || !addonsApi();
  const quranEnabled = isEnabled('quran');
  const sunnahEnabled = isEnabled('sunnah');
  const poetryEnabled = isEnabled('poetry');
  const [status, setStatus] = useState<PackRowStatus[]>(['loading', 'loading', 'loading']);
  useEffect(() => {
    if (!addonsReady) return;
    let alive = true;
    const checks: Array<{ enabled: boolean; run: () => Promise<boolean> }> = [
      {
        enabled: quranEnabled,
        run: async () => {
          const result = await getQuranReaderCatalog({ quranEnabled: true });
          if (!result || !result.ok) throw new Error();
          return result.data.sources.length > 0;
        },
      },
      {
        enabled: sunnahEnabled,
        run: async () => {
          const result = await window.electronAPI.sunnah.catalog();
          if (!result.ok) throw new Error();
          return !!result.data?.hadithCount;
        },
      },
      {
        enabled: poetryEnabled,
        run: async () => {
          const result = await window.electronAPI.poetry.status();
          if (!result.ok) throw new Error();
          return result.data.phase === 'ready' || Boolean(result.data.bundled);
        },
      },
    ];
    checks.forEach(({ enabled, run }, index) => {
      if (!enabled) {
        setStatus(current => current.map((value, i) => i === index ? 'addonStateOff' : value));
        return;
      }
      void run().then(present => {
        if (alive) setStatus(current => current.map((value, i) => i === index ? present ? 'firstRunPresent' : 'firstRunMissing' : value));
      }, () => { if (alive) setStatus(current => current.map((value, i) => i === index ? 'firstRunUnknown' : value)); });
    });
    return () => { alive = false; };
  }, [addonsReady, quranEnabled, sunnahEnabled, poetryEnabled]);
  return <div data-pack-status className="space-y-3">
    <p className="text-sm leading-loose text-muted">{t('firstRunPacksHint')}</p>
    <dl className="space-y-3">{(['navQuran', 'navSunnah', 'navBayan'] as const).map((label, index) => <div key={label} className="flex flex-wrap justify-between gap-2 rounded-xl border border-subtle p-3"><dt>{t(label)}</dt><dd role="status">{t(status[index])}</dd></div>)}</dl>
  </div>;
}
