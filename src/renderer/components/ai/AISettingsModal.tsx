'use client';
import { Layer } from '../ui/Layer';
import { aiErrorText } from './ai-error-text';
import type { AiOperationErrorCode } from '../../../shared/ai-errors';
import { Modal } from '../ui/Modal';


import React, { useState, useEffect } from 'react';
import {
  Sparkles,
  ShieldCheck,
  Server,
  Key,
  Globe,
  Check,
  AlertCircle,
  Loader2,
  X,
  Cpu,
  Save,
  CheckCircle2,
} from 'lucide-react';
import type { AISettings, AIProviderId, TranslationProviderId } from '../../../shared/types/ai';
import {
  AI_LEARNING_MODES,
  AI_LEARNING_MODULES,
  normalizeLearningModes,
  type AiLearningMode,
  type AiLearningModule,
} from '../../../shared/ai-learning-mode';
import { CLAUDE_MODELS, DEFAULT_CLAUDE_MODEL, claudeModelName } from '../../../shared/claude-models';
import { translationDestination } from '../../../shared/translation-privacy';
import type { TranslationKey } from '../../translations';
import { CustomProviderFields } from './CustomProviderFields';
import { ASSISTANT_BUTTON_EVENT, assistantButtonShown, showAssistantButton } from './AssistantContext';

interface AISettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
}

export const AISettingsModal: React.FC<AISettingsModalProps> = ({
  isOpen,
  onClose,
  t,
}) => {
  const [buttonShown, setButtonShown] = useState(true);
  useEffect(() => {
    const read = () => setButtonShown(assistantButtonShown());
    const timer = setTimeout(read, 0);
    window.addEventListener(ASSISTANT_BUTTON_EVENT, read);
    return () => { clearTimeout(timer); window.removeEventListener(ASSISTANT_BUTTON_EVENT, read); };
  }, []);
  const [settings, setSettings] = useState<AISettings>({
    enabled: true,
    provider: 'ollama',
    model: 'llama3.2',
    temperature: 0.7,
    antiSpoilerCeiling: true,
    ollamaEndpoint: 'http://127.0.0.1:11434',
    ollamaModel: 'llama3.2',
    geminiModel: 'gemini-flash-lite-latest',
    claudeModel: DEFAULT_CLAUDE_MODEL,
    translationProvider: 'llm',
    targetLanguage: 'ar',
    learningModes: normalizeLearningModes(),
  });

  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isTesting, setIsTesting] = useState<boolean>(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message?: string; error?: AiOperationErrorCode } | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<boolean>(false);

  const [previousAISettingsVisibility, setPreviousAISettingsVisibility] = useState<readonly unknown[] | null>(null);
  const inputsAISettingsVisibility = [isOpen];
  if (previousAISettingsVisibility === null || inputsAISettingsVisibility.some((value, index) => !Object.is(value, previousAISettingsVisibility[index]))) {
    setPreviousAISettingsVisibility(inputsAISettingsVisibility);
    if (isOpen) { setIsLoading(true); setTestResult(null); setSaveSuccess(false); }
  }
  useEffect(() => {
    if (isOpen) {
      let alive = true;
      void window.electronAPI.ai.getSettings().then(loaded => { if (alive && loaded) setSettings({ ...loaded, claudeModel: claudeModelName(loaded.claudeModel) }); }).catch(console.warn).finally(() => { if (alive) setIsLoading(false); });
      return () => { alive = false; };
    }
  }, [isOpen]);



  const handleTestConnection = async () => {
    setIsTesting(true);
    setTestResult(null);
    try {
      const windowAPI = (window).electronAPI;
      if (windowAPI?.ai?.testConnection) {
        const res = await windowAPI.ai.testConnection(settings);
        setTestResult(res);
      } else {
        setTestResult({
          success: false,
          error: 'provider-error',
        });
      }
    } catch {
      setTestResult({
        success: false,
        error: 'provider-error',
      });
    } finally {
      setIsTesting(false);
    }
  };

  const handleSave = async () => {
    setIsLoading(true);
    try {
      const windowAPI = (window).electronAPI;
      if (windowAPI?.ai?.saveSettings) {
        await windowAPI.ai.saveSettings({ ...settings, claudeModel: claudeModelName(settings.claudeModel) });
        window.dispatchEvent(new Event('baglib:ai-settings-changed'));
      }
      setSaveSuccess(true);
      setTimeout(() => {
        setSaveSuccess(false);
        onClose();
      }, 900);
    } catch (err) {
      console.warn('[AISettingsModal] Failed to save AI settings:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const dialogRef = React.useRef<HTMLDivElement>(null);

  if (!isOpen) return null;

  return (
    <Layer><Modal open={isOpen} onClose={() => { if (!isLoading && !isTesting) onClose(); }} asChild focusRef={dialogRef} label={t('aiSettingsModalTitle')}><div ref={dialogRef} role="dialog" aria-modal="true" aria-label={t('aiSettingsModalTitle')} tabIndex={-1} className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-200">
      <div
        className="relative w-full max-w-2xl bg-surface border border-border rounded-2xl shadow-xl flex flex-col max-h-[calc(100dvh-2rem)] overflow-hidden text-start text-text"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 p-4 sm:p-6 border-b border-border/70 bg-surface">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-primary/10 text-primary-text border border-primary/20">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-text">
                {t('aiSettingsModalTitle')}
              </h2>
              <p className="text-xs text-text-muted mt-0.5">
                {t('aiSettingsModalSubtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="p-2 rounded-lg text-text-muted hover:text-text hover:bg-canvas transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body Content */}
        <div className="p-4 sm:p-6 min-h-0 overflow-y-auto overscroll-contain space-y-6 flex-1 text-sm text-text">
          {/* Provider Selection */}
          <div>
            <label className="block font-semibold mb-2 text-text">
              {t('aiProviderLabel')}
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {[
                { id: 'ollama', label: t('aiProviderOllama'), icon: Server },
                { id: 'openai', label: t('aiProviderOpenAI'), icon: Cpu },
                { id: 'gemini', label: t('aiProviderGemini'), icon: Sparkles },
                { id: 'claude', label: t('aiProviderClaude'), icon: Key },
                // KEY-385: any OpenAI-compatible service (Groq, OpenRouter, Mistral, a local LM Studio…).
                { id: 'custom', label: t('aiProviderCustom'), icon: Globe },
              ].map((p) => {
                const Icon = p.icon;
                const isSelected = settings.provider === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSettings({ ...settings, provider: p.id as AIProviderId })}
                    className={`flex flex-col items-center justify-center p-3 rounded-xl border text-center transition-all cursor-pointer ${
                      isSelected
                        ? 'border-primary bg-primary/10 text-primary-text font-semibold shadow-xs'
                        : 'border-border bg-canvas/60 text-text-muted hover:bg-surface-raised hover:text-text'
                    }`}
                  >
                    <Icon className="w-5 h-5 mb-1.5 opacity-90" />
                    <span className="text-xs leading-tight">{p.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Dynamic Provider Fields */}
          <div className="p-4 rounded-xl border border-border bg-canvas/50 space-y-4">
            {settings.provider === 'ollama' && (
              <>
                <div>
                  <label className="block text-xs font-semibold mb-1 text-text">
                    {t('aiEndpointLabel')}
                  </label>
                  <input
                    type="text"
                    value={settings.ollamaEndpoint || 'http://127.0.0.1:11434'}
                    onChange={(e) => setSettings({ ...settings, ollamaEndpoint: e.target.value })}
                    placeholder="http://127.0.0.1:11434"
                    className="w-full px-3 py-2 text-sm bg-surface border border-border rounded-lg focus:outline-none font-mono text-text"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1 text-text">
                    {t('aiModelLabel')}
                  </label>
                  <input
                    type="text"
                    value={settings.ollamaModel || 'llama3.2'}
                    onChange={(e) => setSettings({ ...settings, ollamaModel: e.target.value })}
                    placeholder="llama3.2, mistral, qwen2.5, etc."
                    className="w-full px-3 py-2 text-sm bg-surface border border-border rounded-lg focus:outline-none font-mono text-text"
                  />
                </div>
              </>
            )}

            {settings.provider === 'openai' && (
              <>
                <div>
                  <label className="block text-xs font-semibold mb-1 text-text">
                    {t('aiEndpointLabel')}
                  </label>
                  <input
                    type="text"
                    value={settings.baseUrl || 'https://api.openai.com/v1'}
                    onChange={(e) => setSettings({ ...settings, baseUrl: e.target.value })}
                    placeholder={t('aiEndpointPlaceholder')}
                    className="w-full px-3 py-2 text-sm bg-surface border border-border rounded-lg focus:outline-none font-mono text-text"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1 text-text">
                    {t('aiApiKeyLabel')}
                  </label>
                  <input
                    type="password"
                    value={settings.apiKey || ''}
                    onChange={(e) => setSettings({ ...settings, apiKey: e.target.value })}
                    placeholder="sk-..."
                    className="w-full px-3 py-2 text-sm bg-surface border border-border rounded-lg focus:outline-none font-mono text-text"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1 text-text">
                    {t('aiModelLabel')}
                  </label>
                  <input
                    type="text"
                    value={settings.model || 'gpt-4o-mini'}
                    onChange={(e) => setSettings({ ...settings, model: e.target.value })}
                    placeholder="gpt-4o-mini, gpt-4o, etc."
                    className="w-full px-3 py-2 text-sm bg-surface border border-border rounded-lg focus:outline-none font-mono text-text"
                  />
                </div>
              </>
            )}

            {settings.provider === 'custom' && <CustomProviderFields settings={settings} setSettings={setSettings} t={t} />}

            {settings.provider === 'gemini' && (
              <>
                <div>
                  <label className="block text-xs font-semibold mb-1 text-text">
                    {t('aiApiKeyLabel')}
                  </label>
                  <input
                    type="password"
                    value={settings.geminiApiKey || ''}
                    onChange={(e) => setSettings({ ...settings, geminiApiKey: e.target.value })}
                    placeholder="AIzaSy..."
                    className="w-full px-3 py-2 text-sm bg-surface border border-border rounded-lg focus:outline-none font-mono text-text"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1 text-text">
                    {t('aiModelLabel')}
                  </label>
                  <input
                    type="text"
                    value={settings.geminiModel || 'gemini-flash-lite-latest'}
                    onChange={(e) => setSettings({ ...settings, geminiModel: e.target.value })}
                    placeholder="gemini-flash-lite-latest" list="baglib-gemini-models"
                    className="w-full px-3 py-2 text-sm bg-surface border border-border rounded-lg focus:outline-none font-mono text-text"
                  />
                  <datalist id="baglib-gemini-models">
                    {['gemini-flash-lite-latest', 'gemini-flash-latest', 'gemini-pro-latest', 'gemini-3.1-flash-lite'].map(model => <option key={model} value={model} />)}
                  </datalist>
                </div>
              </>
            )}

            {settings.provider === 'claude' && (
              <>
                <div>
                  <label className="block text-xs font-semibold mb-1 text-text">
                    {t('aiApiKeyLabel')}
                  </label>
                  <input
                    type="password"
                    value={settings.claudeApiKey || ''}
                    onChange={(e) => setSettings({ ...settings, claudeApiKey: e.target.value })}
                    placeholder="sk-ant-..."
                    className="w-full px-3 py-2 text-sm bg-surface border border-border rounded-lg focus:outline-none font-mono text-text"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1 text-text">
                    {t('aiModelLabel')}
                  </label>
                  <input
                    type="text"
                    value={settings.claudeModel ?? DEFAULT_CLAUDE_MODEL}
                    onChange={(e) => setSettings({ ...settings, claudeModel: e.target.value })}
                    placeholder={DEFAULT_CLAUDE_MODEL}
                    list="baglib-claude-models"
                    className="w-full px-3 py-2 text-sm bg-surface border border-border rounded-lg focus:outline-none font-mono text-text"
                  />
                  <datalist id="baglib-claude-models">
                    {CLAUDE_MODELS.map((model) => <option key={model} value={model} />)}
                  </datalist>
                </div>
              </>
            )}
          </div>

          {/* Anti-Spoiler RAG Ceiling Toggle (Readest Architecture) */}
          <div className="p-4 rounded-xl border border-border bg-canvas/50 flex items-start gap-3">
            <div className="p-2 rounded-lg bg-primary/10 text-primary-text mt-0.5">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="flex-1">
              <div className="flex items-center justify-between gap-3">
                <span className="font-semibold text-text text-sm">
                  {t('aiAntiSpoilerToggle')}
                </span>
                <input
                  type="checkbox"
                  checked={settings.antiSpoilerCeiling !== false}
                  onChange={(e) =>
                    setSettings({ ...settings, antiSpoilerCeiling: e.target.checked })
                  }
                  className="w-4 h-4 accent-primary rounded border-border cursor-pointer"
                />
              </div>
              <p className="text-xs text-text-muted mt-1">
                {t('aiAntiSpoilerDesc')}
              </p>
            </div>
          </div>

          {/* Translation Engine Configuration */}
          <div>
            <label className="block font-semibold mb-2 text-text">
              {t('aiTranslationProviderLabel')}
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <select
                  value={settings.translationProvider || 'llm'}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      translationProvider: e.target.value as TranslationProviderId,
                    })
                  }
                  className="w-full px-3 py-2 text-sm bg-canvas border border-border rounded-lg focus:outline-none text-text"
                >
                  <option value="llm">{t('aiTranslationProviderLLM')}</option>
                  <option value="deepl">{t('aiTranslationProviderDeepL')}</option>
                  <option value="google">{t('aiTranslationProviderGoogle')}</option>
                  <option value="yandex">{t('aiTranslationProviderYandex')}</option>
                </select>
              </div>

              <div>
                <select
                  value={settings.targetLanguage || 'ar'}
                  onChange={(e) => setSettings({ ...settings, targetLanguage: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-canvas border border-border rounded-lg focus:outline-none text-text"
                >
                  <option value="ar">{t('aiTargetLangAr')}</option>
                  <option value="en">{t('aiTargetLangEn')}</option>
                  <option value="fr">{t('aiTargetLangFr')}</option>
                  <option value="de">{t('aiTargetLangDe')}</option>
                  <option value="tr">{t('aiTargetLangTr')}</option>
                </select>
              </div>
            </div>

            {settings.translationProvider !== 'llm' && (
              <div className="mt-3">
                <label className="block text-xs font-semibold mb-1 text-text">
                  {t('aiApiKeyLabel')} ({settings.translationProvider})
                </label>
                <input
                  type="password"
                  value={settings.translationApiKey || ''}
                  onChange={(e) => setSettings({ ...settings, translationApiKey: e.target.value })}
                  placeholder={t('aiTranslationKeyPlaceholder')}
                  className="w-full px-3 py-2 text-sm bg-canvas border border-border rounded-lg focus:outline-none font-mono text-text"
                />
              </div>
            )}
          </div>

          <div data-translation-privacy className="space-y-2 text-xs leading-loose text-text-muted">
            {settings.translationProvider === 'google' && <label className="flex items-start gap-2 text-text"><input data-google-public type="checkbox" checked={settings.googlePublicTranslation === true} onChange={event => setSettings({ ...settings, googlePublicTranslation: event.target.checked, translationConsent: undefined })} className="accent-primary mt-1" />{t('aiTranslationPublicGoogle')}</label>}
            {translationDestination(settings) && <><p dir="auto">{translationDestination(settings)!.provider} · {translationDestination(settings)!.endpoint}</p><p>{t('aiTranslationConsentNotice')}</p>{settings.translationConsent && <button data-translation-revoke type="button" className="underline text-primary-text cursor-pointer" onClick={async () => { const saved = await window.electronAPI.ai.saveSettings({ translationConsent: undefined }); setSettings(current => ({ ...current, translationConsent: saved.translationConsent })); window.dispatchEvent(new Event('baglib:ai-settings-changed')); }}>{t('assistantConsentRevoke')}</button>}</>}
          </div>
          <label className="flex items-center gap-2 text-sm text-text"><input data-assistant-button-setting type="checkbox" checked={buttonShown} onChange={event => showAssistantButton(event.target.checked)} className="accent-primary" />{t('assistantShowButton')}</label>
          {/* Learning Mode per Module (KEY-436) */}
          <div
            data-learning-modes-section
            className="p-4 rounded-xl border border-border bg-canvas/50 space-y-3"
          >
            <div>
              <h3 className="text-sm font-semibold text-text">
                {t('aiLearningModeTitle')}
              </h3>
              <p className="text-xs text-text-muted mt-0.5 leading-relaxed">
                {t('aiLearningModeDesc')}
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {AI_LEARNING_MODULES.map((mod) => {
                const labelKeys: Record<AiLearningModule, TranslationKey> = {
                  revision: 'aiLearningModuleRevision',
                  reader: 'aiLearningModuleReader',
                  quran: 'aiLearningModuleQuran',
                  sunnah: 'aiLearningModuleSunnah',
                  notes: 'aiLearningModuleNotes',
                };
                const modes = normalizeLearningModes(settings.learningModes);
                return (
                  <label
                    key={mod}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs"
                  >
                    <span className="font-medium text-text truncate">
                      {t(labelKeys[mod])}
                    </span>
                    <select
                      data-learning-mode-select={mod}
                      value={modes[mod]}
                      onChange={(e) => {
                        const nextMode = e.target.value as AiLearningMode;
                        setSettings((current) => ({
                          ...current,
                          learningModes: {
                            ...normalizeLearningModes(current.learningModes),
                            [mod]: nextMode,
                          },
                        }));
                      }}
                      className="px-2 py-1 text-xs bg-canvas border border-border rounded-md focus:outline-none text-text shrink-0"
                    >
                      {AI_LEARNING_MODES.map((m) => (
                        <option key={m} value={m}>
                          {t(m === 'off' ? 'aiLearningModeOff' : m === 'hints' ? 'aiLearningModeHints' : 'aiLearningModeFull')}
                        </option>
                      ))}
                    </select>
                  </label>
                );
              })}
            </div>
          </div>

          {/* KEY-449: Optional AI action output folder setting */}
          <div className="p-4 rounded-xl border border-border bg-canvas/50 space-y-3">
            <label className="block font-semibold text-text">
              {t('aiActionOutputFolderSettingTitle')}
            </label>
            <div className="flex flex-wrap gap-2">
              {(['next-to-source', 'custom'] as const).map(mode => {
                const active = (settings.aiActionOutputMode ?? 'next-to-source') === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    data-ai-output-mode={mode}
                    onClick={() => setSettings({ ...settings, aiActionOutputMode: mode })}
                    className={`rounded-lg border px-3 py-1.5 text-xs transition cursor-pointer ${
                      active
                        ? 'border-primary bg-primary/10 text-primary-text font-semibold'
                        : 'border-border bg-surface text-text-muted hover:text-text'
                    }`}
                  >
                    {t(mode === 'next-to-source' ? 'aiActionOutputModeNextToSource' : 'aiActionOutputModeCustom')}
                  </button>
                );
              })}
            </div>
            {(settings.aiActionOutputMode ?? 'next-to-source') === 'custom' && (
              <div className="flex flex-wrap items-center gap-2">
                <span dir="ltr" className="min-w-0 flex-1 truncate rounded-lg border border-border bg-surface px-3 py-1.5 font-mono text-xs text-text-muted">
                  {settings.aiActionOutputDir || t('aiActionOutputNoFolderChosen')}
                </span>
                <button
                  type="button"
                  data-ai-output-choose-folder
                  onClick={async () => {
                    const picked = await window.electronAPI.aiActions.chooseOutputFolder();
                    if (!picked.canceled && picked.folderPath) {
                      setSettings({ ...settings, aiActionOutputDir: picked.folderPath });
                    }
                  }}
                  className="rounded-lg border border-border bg-surface-raised px-3 py-1.5 text-xs font-medium text-text hover:bg-canvas cursor-pointer"
                >
                  {t('aiActionOutputChooseFolder')}
                </button>
              </div>
            )}
          </div>

          {/* Test Connection Banner */}
          {testResult && (
            <div
              className={`p-3.5 rounded-xl border flex items-start gap-2.5 text-xs ${
                testResult.success
                  ? 'bg-success/10 border-success/30 text-success'
                  : 'bg-danger/10 border-danger/30 text-danger'
              }`}
            >
              {testResult.success ? (
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              )}
              <div className="flex-1">
                <span>{testResult.success ? t('aiPrivacyConnectionOk') : aiErrorText(testResult.error ?? 'provider-error', t)}</span>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-border bg-surface flex items-center justify-between">
          <button
            type="button"
            onClick={handleTestConnection}
            disabled={isTesting}
            className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold border border-border bg-surface-raised hover:bg-canvas text-text transition cursor-pointer disabled:opacity-50"
          >
            {isTesting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Server className="w-3.5 h-3.5" />
            )}
            <span>{isTesting ? t('aiTestingConnection') : t('aiTestConnectionBtn')}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold border border-transparent hover:bg-canvas text-text-muted hover:text-text transition cursor-pointer"
            >
              {t('bulkCancelBtn')}
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={isLoading || saveSuccess}
              className="flex items-center gap-2 px-5 py-2 rounded-xl text-xs font-semibold bg-primary hover:bg-primary/90 text-primary-contrast shadow-xs transition cursor-pointer disabled:opacity-50"
            >
              {saveSuccess ? (
                <Check className="w-3.5 h-3.5" />
              ) : isLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>{saveSuccess ? t('aiSettingsSaved') : t('aiSaveSettingsBtn')}</span>
            </button>
          </div>
        </div>
      </div>
    </div></Modal></Layer>
  );
};
