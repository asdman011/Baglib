/**
 * Baglib — Reader Plugins & Extensibility Modal (KEY-149)
 *
 * Implements BaglibReaderPlugin management:
 * - Custom dictionaries & morphology hooks
 * - Classical typography & themes
 * - TTS voice providers
 */

import React, { useState, useEffect } from 'react';
import { Modal } from '../ui/Modal';
import {
  Type,
  ScrollText,
  BookA,
  Volume2,
  Sparkles,
} from 'lucide-react';
import type { TranslationKey } from '../../translations';
import { loadedTranslations as translations } from '../../locales/loader';
import type { BaglibReaderPlugin, ReaderPluginType } from '../../../shared/types/reader-plugin';

/** The built-in plugins' own words, which are English in the plugin manager. */
const BUILT_IN: Record<string, TranslationKey> = {
  'Classical Turath Typography': 'uiPluginTurathTypography',
  'Optimized typography for classical Arabic treatises, manuscripts, and footnotes.': 'uiPluginTurathTypographyDesc',
  'Warm Parchment (Turath)': 'uiPluginParchment',
  'Historical warm paper palette inspired by ancient manuscripts for reduced eye strain.': 'uiPluginParchmentDesc',
  'Arabic Morphology Engine': 'uiPluginMorphology',
  'Expands dictionary searches with root analysis and Tashkeel normalization.': 'uiPluginMorphologyDesc',
};

interface ReaderPluginsModalProps {
  isOpen: boolean;
  onClose: () => void;
  lang: 'ar' | 'en';
}

export const ReaderPluginsModal: React.FC<ReaderPluginsModalProps> = ({
  isOpen,
  onClose,
  lang,
}) => {
  const t = translations[lang];
  const isRtl = lang === 'ar';

  const [plugins, setPlugins] = useState<BaglibReaderPlugin[]>([]);
  const [loading, setLoading] = useState(true);

  const [previousPluginVisibility, setPreviousPluginVisibility] = useState<readonly unknown[] | null>(null);
  const inputsPluginVisibility = [isOpen];
  if (previousPluginVisibility === null || inputsPluginVisibility.some((value, index) => !Object.is(value, previousPluginVisibility[index]))) {
    setPreviousPluginVisibility(inputsPluginVisibility);
    if (isOpen) setLoading(true);
  }
  useEffect(() => {
    if (isOpen) {
      let alive = true;
      void window.electronAPI.plugins.list().then(list => { if (alive) setPlugins(list || []); }).catch(console.warn).finally(() => { if (alive) setLoading(false); });
      return () => { alive = false; };
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleToggle = async (id: string, currentState: boolean) => {
    try {
      await window.electronAPI.plugins.enable(id, !currentState);
      setPlugins((prev) =>
        prev.map((p) => (p.id === id ? { ...p, enabled: !currentState } : p))
      );
    } catch (err) {
      console.error('Failed to toggle plugin:', err);
    }
  };

  const getPluginIcon = (plugin: BaglibReaderPlugin) => {
    if (plugin.name === 'Classical Turath Typography') {
      return <Type className="size-4" aria-hidden="true" />;
    }
    if (plugin.name === 'Warm Parchment (Turath)') {
      return <ScrollText className="size-4" aria-hidden="true" />;
    }
    if (plugin.name === 'Arabic Morphology Engine') {
      return <BookA className="size-4" aria-hidden="true" />;
    }
    switch (plugin.type as ReaderPluginType) {
      case 'theme':
        return <ScrollText className="size-4" aria-hidden="true" />;
      case 'dictionary':
        return <BookA className="size-4" aria-hidden="true" />;
      case 'tts_voice':
        return <Volume2 className="size-4" aria-hidden="true" />;
      default:
        return <Sparkles className="size-4" aria-hidden="true" />;
    }
  };

  return (
    <Modal open={isOpen} onClose={onClose} title={t.pluginsModalTitle} size="md">
      <div data-reader-plugins-modal dir={isRtl ? 'rtl' : 'ltr'} className="-my-2">
        {loading ? (
          <div className="py-10 text-center text-sm text-text-muted">
            {t.loading}
          </div>
        ) : plugins.length === 0 ? (
          <div className="py-10 text-center text-sm text-text-muted">
            {t.uiPluginsEmpty}
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {plugins.map((plugin) => {
              const displayName = t[BUILT_IN[plugin.name]] ?? plugin.name;
              const displayDesc = plugin.description
                ? (t[BUILT_IN[plugin.description]] ?? plugin.description)
                : '';
              return (
                <li
                  key={plugin.id}
                  data-reader-plugin={plugin.id}
                  className="flex items-center justify-between gap-4 py-4 first:pt-2 last:pb-2"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-canvas text-text-muted">
                      {getPluginIcon(plugin)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-bold leading-snug text-text">
                        {displayName}
                      </div>
                      {displayDesc && (
                        <p className="mt-0.5 text-xs leading-relaxed text-text-muted">
                          {displayDesc}
                        </p>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={plugin.enabled}
                    aria-label={displayName}
                    data-reader-plugin-switch={plugin.id}
                    onClick={() => void handleToggle(plugin.id, plugin.enabled)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-focus ${
                      plugin.enabled ? 'bg-primary' : 'bg-border'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`inline-block size-5 rounded-full bg-white shadow-xs transition-transform ${
                        plugin.enabled
                          ? 'ltr:translate-x-[22px] rtl:-translate-x-[22px]'
                          : 'ltr:translate-x-[2px] rtl:-translate-x-[2px]'
                      }`}
                    />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
};
