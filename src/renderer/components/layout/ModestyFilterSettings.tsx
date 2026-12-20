'use client';
import React, { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import type { ModestySettings } from '../../../shared/modesty';
import type { TranslationKey } from '../../translations';
import { forgetModestyStatus } from '../reader/PdfModestyLayer';

type Status = { settings: ModestySettings; available: boolean; active: boolean };
const toggles: { key: 'enabled' | 'blurFemale' | 'blurMale' | 'nudity' | 'facesOnly'; label: TranslationKey }[] = [
  { key: 'enabled', label: 'modestyEnabled' },
  { key: 'blurFemale', label: 'modestyBlurFemale' },
  { key: 'blurMale', label: 'modestyBlurMale' },
  { key: 'nudity', label: 'modestyNudity' },
  { key: 'facesOnly', label: 'modestyFacesOnly' },
];
const levels: { value: number; label: TranslationKey }[] = [
  { value: 0.2, label: 'modestyStrictnessRelaxed' },
  { value: 0.4, label: 'modestyStrictnessBalanced' },
  { value: 0.7, label: 'modestyStrictnessStrict' },
];

/** Settings > Modesty filter (KEY-624): BagLib's own picture filter, built on HaramBlur 0.6's models. */
export function ModestyFilterSettings() {
  const { t, dir } = useThemeLanguage();
  const [state, setState] = useState<Status | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void window.electronAPI?.modesty?.status().then(setState, () => setFailed(true));
  }, []);
  const save = async (patch: Partial<ModestySettings>) => {
    setFailed(false);
    try { setState(await window.electronAPI.modesty.setSettings(patch)); forgetModestyStatus(); } catch { setFailed(true); }
  };
  const level = state ? levels.reduce((best, l) => Math.abs(l.value - state.settings.strictness) < Math.abs(best.value - state.settings.strictness) ? l : best) : null;
  return <section data-modesty-settings dir={dir} className="w-full max-w-xl space-y-4 text-start text-main">
    <p className="text-sm leading-loose text-muted">{t('settingModestyFilterDescription')}</p>
    {state && !state.available && <p role="status" data-modesty-missing className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs leading-relaxed">{t('modestyModelsMissing')}</p>}
    {state && <div className="space-y-3">
      <h3 className="flex items-center gap-2 text-sm font-bold"><ShieldCheck size={15} aria-hidden="true" />{t('settingModestyFilter')}</h3>
      {toggles.map(({ key, label }) => <label key={key} className="flex items-center gap-3 text-sm">
        <input type="checkbox" data-modesty-toggle={key} checked={state.settings[key]} disabled={key !== 'enabled' && !state.settings.enabled}
          onChange={event => void save({ [key]: event.target.checked })} className="h-4 w-4 accent-[var(--accent)]" />
        <span>{t(label)}</span>
      </label>)}
      <div className="space-y-1.5">
        <p className="text-sm font-semibold">{t('modestyStrictness')}</p>
        <div role="radiogroup" aria-label={t('modestyStrictness')} className="flex flex-wrap gap-1 text-sm">
          {levels.map(l => <button key={l.value} type="button" role="radio" aria-checked={level?.value === l.value} data-modesty-level={l.value}
            disabled={!state.settings.enabled} onClick={() => void save({ strictness: l.value })}
            className={`rounded-lg border px-3 py-1.5 ${level?.value === l.value ? 'border-accent bg-accent/10 font-semibold' : 'border-subtle text-muted hover:bg-canvas'}`}>{t(l.label)}</button>)}
        </div>
      </div>
      <label className="block space-y-1.5 text-sm">
        <span className="font-semibold">{t('modestyBlurAmount')}</span>
        <input type="range" min={8} max={60} step={2} value={state.settings.blurAmount} data-modesty-blur-amount disabled={!state.settings.enabled}
          onChange={event => setState({ ...state, settings: { ...state.settings, blurAmount: Number(event.target.value) } })}
          onPointerUp={event => void save({ blurAmount: Number((event.target as HTMLInputElement).value) })}
          onKeyUp={event => void save({ blurAmount: Number((event.target as HTMLInputElement).value) })}
          className="w-full accent-[var(--accent)]" />
      </label>
      <p role="status" data-modesty-status className="text-xs text-muted">{t(state.active ? 'modestyNowOn' : 'modestyNowOff')}</p>
    </div>}
    {failed && <p role="alert" className="text-xs text-red-600 dark:text-red-300">{t('studyActionFailed')}</p>}
  </section>;
}
