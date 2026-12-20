'use client';
import React, { useEffect, useState } from 'react';
import { EyeOff } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { FEED_READER_BLUR_MODES, type FeedReaderBlurMode } from '../../../shared/feed';
import type { TranslationKey } from '../../translations';

const modeLabels: Record<FeedReaderBlurMode, TranslationKey> = {
  auto: 'feedReaderBlurAuto',
  on: 'feedReaderBlurOn',
  off: 'feedReaderBlurOff',
};

/** Settings > Clean Reader pictures: keep pictures blurred until clicked (KEY-613). */
export function FeedReaderBlurSettings() {
  const { t, dir } = useThemeLanguage();
  const [state, setState] = useState<{ mode: FeedReaderBlurMode; extensionOn: boolean; active: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void window.electronAPI?.feed?.getReaderBlur().then(setState, () => setFailed(true));
  }, []);
  const choose = async (mode: FeedReaderBlurMode) => {
    setFailed(false);
    try {
      setState(await window.electronAPI.feed.setReaderBlur(mode));
    } catch {
      setFailed(true);
    }
  };
  return <section data-feed-reader-blur-settings dir={dir} className="w-full max-w-xl space-y-4 text-start text-main">
    <p className="text-sm leading-loose text-muted">{t('settingFeedReaderBlurDescription')}</p>
    {state && <div className="space-y-2">
      <h3 className="flex items-center gap-2 text-sm font-bold"><EyeOff size={15} aria-hidden="true" />{t('feedReaderBlurChoose')}</h3>
      <div role="radiogroup" aria-label={t('feedReaderBlurChoose')} className="flex flex-wrap items-center gap-1 text-sm">
        {FEED_READER_BLUR_MODES.map(mode => <button key={mode} type="button" role="radio" aria-checked={state.mode === mode} data-feed-reader-blur-mode={mode}
          onClick={() => void choose(mode)}
          className={`rounded-lg border px-3 py-1.5 ${state.mode === mode ? 'border-accent bg-accent/10 font-semibold text-main' : 'border-subtle text-muted hover:bg-canvas'}`}>
          {t(modeLabels[mode])}
        </button>)}
      </div>
      <p role="status" data-feed-reader-blur-status className="text-xs text-muted">
        {t(state.active ? 'feedReaderBlurNowOn' : 'feedReaderBlurNowOff')}
      </p>
    </div>}
    {failed && <p role="alert" className="text-xs text-red-600 dark:text-red-300">{t('studyActionFailed')}</p>}
  </section>;
}
