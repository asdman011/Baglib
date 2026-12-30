import { Layer } from '../ui/Layer';
import { errorMessage } from '../../../shared/errors';
import { Modal } from '../ui/Modal';
/**
 * Baglib — App Lock & OS Biometrics Security Modal (KEY-149)
 *
 * Implements Koodo Reader security architecture:
 * - Windows Hello & macOS Touch ID biometric authentication
 * - Master PIN fallback with PBKDF2 verification
 * - Configurable inactivity timeouts
 */

import React, { useState, useEffect } from 'react';
import {
  Shield,
  ShieldCheck,
  ShieldAlert,
  Fingerprint,
  Lock,
  Unlock,
  Key,
  X,
  Clock,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
} from 'lucide-react';
import { loadedTranslations as translations } from '../../locales/loader';
import type {
  BiometricCapability,
  AppLockConfig,
} from '../../../shared/types/app-lock';

interface AppLockModalProps {
  isOpen: boolean;
  isLockScreen?: boolean; // True if blocking UI until unlocked
  onClose: () => void;
  onUnlocked?: () => void;
  lang: 'ar' | 'en';
}

export const AppLockModal: React.FC<AppLockModalProps> = ({
  isOpen,
  isLockScreen = false,
  onClose,
  onUnlocked,
  lang,
}) => {
  const t = translations[lang];
  const isRtl = lang === 'ar';

  const [config, setConfig] = useState<AppLockConfig>({
    enabled: false,
    biometricsEnabled: true,
    hasPin: false,
    lockTimeoutMinutes: 15,
    lockPrivateShelvesOnly: false,
  });

  const [biometricCapability, setBiometricCapability] = useState<BiometricCapability | null>(null);
  const [pinInput, setPinInput] = useState('');
  const [pinConfirmInput, setPinConfirmInput] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [isSettingPin, setIsSettingPin] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [authenticating, setAuthenticating] = useState(false);

  const loadSecurityState = async () => {
    try {
      if ((window).electronAPI?.appLock) {
        const [loadedConfig, cap] = await Promise.all([
          (window).electronAPI.appLock.getLockConfig(),
          (window).electronAPI.appLock.getBiometricCapability(),
        ]);
        setConfig(loadedConfig);
        setBiometricCapability(cap);
      }
    } catch (err) {
      console.error('Failed to load security state:', err);
    }
  };

  const [previousLockVisibility, setPreviousLockVisibility] = useState<readonly unknown[] | null>(null);
  const inputsLockVisibility = [isOpen, isLockScreen];
  if (previousLockVisibility === null || inputsLockVisibility.some((value, index) => !Object.is(value, previousLockVisibility[index]))) {
    setPreviousLockVisibility(inputsLockVisibility);
    if (isOpen) {
      setErrorMsg('');
      setSuccessMsg('');
      setPinInput('');
      setPinConfirmInput('');
      setIsSettingPin(false);
    }
  }
  useEffect(() => {
    if (isOpen) {
      let alive = true;
      const security = window.electronAPI.appLock;
      void Promise.all([security.getLockConfig(), security.getBiometricCapability()]).then(([loadedConfig, capability]) => {
        if (!alive) return;
        setConfig(loadedConfig); setBiometricCapability(capability);
        if (isLockScreen && capability.available && loadedConfig.biometricsEnabled) void handleBiometricPrompt(capability);
      }).catch(console.warn);
      return () => { alive = false; };


    }
  }, [isOpen, isLockScreen]);

  const dialogRef = React.useRef<HTMLDivElement>(null);

  if (!isOpen) return null;

  async function handleBiometricPrompt(capability: BiometricCapability | null = biometricCapability) {
    if (!capability?.available && isLockScreen) return;
    setAuthenticating(true);
    setErrorMsg('');
    try {
      const res = await (window).electronAPI.appLock.promptBiometricAuth(
        t.securityModalTitle
      );
      if (res && res.success) {
        setSuccessMsg(t.securityUnlockedToast);
        setTimeout(() => {
          if (onUnlocked) onUnlocked();
          onClose();
        }, 300);
      } else if (res && res.code === 'Canceled') {
        // User canceled prompt, keep modal open for PIN entry
      } else {
        setErrorMsg(t.securityBiometricFailed);
      }
    } catch (err: unknown) {
      console.warn('[baglib:lock]', err);
      setErrorMsg(t.securityBiometricFailed);
    } finally {
      setAuthenticating(false);
    }
  }

  const handleUnlockWithPin = async () => {
    if (!pinInput) return;
    setErrorMsg('');
    try {
      const isValid = await (window).electronAPI.appLock.verifyMasterPin(pinInput);
      if (isValid) {
        setSuccessMsg(t.securityUnlockedToast);
        setTimeout(() => {
          if (onUnlocked) onUnlocked();
          onClose();
        }, 300);
      } else {
        const { retryAt } = await (window).electronAPI.appLock.getLockState();
        setPinInput('');
        setErrorMsg(retryAt ? t.securityPinWait.replace('{time}', new Date(retryAt).toLocaleTimeString(lang === 'ar' ? 'ar-EG' : 'en-US')) : t.securityPinInvalid);
      }
    } catch (err: unknown) {
      console.warn('[baglib:lock]', err);
      setErrorMsg(t.securityPinInvalid);
    }
  };

  const handleSavePin = async () => {
    if (pinInput.length < 4) {
      setErrorMsg(t.securityPinShort);
      return;
    }
    if (pinInput !== pinConfirmInput) {
      setErrorMsg(t.securityPinMismatch);
      return;
    }
    setErrorMsg('');
    try {
      await (window).electronAPI.appLock.setMasterPin(pinInput);
      setSuccessMsg(t.securityPinSaved);
      setIsSettingPin(false);
      setPinInput('');
      setPinConfirmInput('');
      loadSecurityState();
    } catch (err: unknown) {
      console.warn('[baglib:lock]', err);
      setErrorMsg(t.securityChangeFailed);
    }
  };

  const handleClearPin = async () => {
    try {
      await (window).electronAPI.appLock.clearMasterPin();
      setSuccessMsg(t.securityPinRemoved);
      loadSecurityState();
    } catch (err: unknown) {
      setErrorMsg(/last-way/u.test(errorMessage(err)) ? t.securityLastWay : t.securityChangeFailed);
    }
  };

  const handleToggleAppLock = async (enabled: boolean) => {
    try {
      setErrorMsg('');
      const updated = await (window).electronAPI.appLock.setLockConfig({ enabled });
      setConfig(updated);
    } catch (err) {
      setErrorMsg(/no-way-to-open/u.test(errorMessage(err)) ? t.securityNoWayToOpen : t.securityChangeFailed);
    }
  };

  const handleToggleBiometrics = async (biometricsEnabled: boolean) => {
    try {
      const updated = await (window).electronAPI.appLock.setLockConfig({
        biometricsEnabled,
      });
      setConfig(updated);
    } catch (err) {
      console.error('Failed to toggle biometrics:', err);
    }
  };

  const handleTimeoutChange = async (minutes: number) => {
    try {
      const updated = await (window).electronAPI.appLock.setLockConfig({
        lockTimeoutMinutes: minutes,
      });
      setConfig(updated);
    } catch (err) {
      console.error('Failed to update timeout:', err);
    }
  };

  const handleLockNow = async () => {
    try {
      await (window).electronAPI.appLock.lock('manual');
      onClose();
    } catch (err) {
      console.error('Failed to lock app:', err);
    }
  };

  const formatNum = (n: number) => new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-US').format(n);
  // Arabic counts three to ten in another form than eleven and more.
  const formatMinutes = (n: number) =>
    (lang === 'ar' && n >= 3 && n <= 10 ? t.notificationMinutesFew : t.notificationMinutesOther).replace('{count}', formatNum(n));

  return (
    <Layer inPlace={isLockScreen}><Modal open={isOpen} onClose={() => { if (!isLockScreen && !authenticating) onClose(); }} asChild focusRef={dialogRef}><div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${isLockScreen ? 'bg-canvas' : 'bg-black/50 backdrop-blur-xs'} animate-fade-in ${
        isLockScreen ? 'cursor-default' : ''
      }`}
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={t.securityModalTitle}
      dir={isRtl ? 'rtl' : 'ltr'}
    >
      <div className="relative w-full max-w-lg max-h-[calc(100dvh-2rem)] bg-surface border border-border rounded-2xl shadow-xl overflow-hidden flex flex-col text-text">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 px-4 sm:px-6 py-4 border-b border-border/70 bg-surface">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-primary/10 text-primary-text border border-primary/20">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-text">
                {t.securityModalTitle}
              </h2>
              <p className="text-xs text-text-muted">
                {t.securityModalDesc}
              </p>
            </div>
          </div>
          {!isLockScreen && (
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-text-muted hover:text-text hover:bg-canvas rounded-lg transition-colors cursor-pointer"
              aria-label={t.close}
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Content Body */}
        <div className="min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-5">
          {errorMsg && (
            <div className="flex items-center gap-2 p-3 bg-danger/10 border border-danger/30 rounded-xl text-danger text-xs">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="flex items-center gap-2 p-3 bg-success/10 border border-success/30 rounded-xl text-success text-xs">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {isLockScreen ? (
            /* Lock Screen Authentication View */
            <div className="space-y-6 text-center py-4">
              <div className="w-16 h-16 mx-auto rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-primary-text">
                <Lock className="w-8 h-8" />
              </div>

              <div>
                <h3 className="font-display text-lg font-bold text-text mb-1">
                  {t.securityEnterPin}
                </h3>
                <p className="text-xs text-text-muted">
                  {biometricCapability?.available
                    ? `${biometricCapability.provider} · ${t.securityMasterPin}`
                    : t.securityMasterPin}
                </p>
              </div>

              {/* Biometrics Trigger Button */}
              {biometricCapability?.available && config.biometricsEnabled && (
                <div>
                  <button
                    type="button"
                    onClick={() => { void handleBiometricPrompt(); }}
                    disabled={authenticating}
                    className="w-full flex items-center justify-center gap-2.5 px-4 py-3 bg-primary hover:bg-primary/90 text-primary-contrast rounded-xl font-medium shadow-sm transition-all active:scale-[0.99] cursor-pointer disabled:opacity-50"
                  >
                    <Fingerprint className="w-5 h-5" />
                    <span>
                      {authenticating ? t.securityAuthenticating : t.securityPromptBiometricBtn}
                    </span>
                  </button>
                  <div className="relative my-4">
                    <div className="absolute inset-0 flex items-center">
                      <div className="w-full border-t border-border" />
                    </div>
                    <div className="relative flex justify-center text-xs uppercase">
                      <span className="bg-surface px-2 text-text-muted">
                        {t.appLockOrPin}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* PIN Input */}
              <div className="space-y-3">
                <div className="relative">
                  <input
                    type={showPin ? 'text' : 'password'}
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleUnlockWithPin()}
                    placeholder={t.securityPinPlaceholder}
                    maxLength={16}
                    autoFocus
                    className="w-full px-4 py-3 bg-canvas border border-border rounded-xl text-center text-lg tracking-widest font-mono placeholder:text-sm placeholder:tracking-normal placeholder:font-sans text-text focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin(!showPin)}
                    className="absolute inset-y-0 end-0 px-3 flex items-center text-text-muted hover:text-text cursor-pointer"
                    aria-label={showPin ? t.hidePin : t.showPin}
                  >
                    {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleUnlockWithPin}
                  disabled={!pinInput}
                  className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-primary hover:bg-primary/90 text-primary-contrast rounded-xl font-medium transition-colors cursor-pointer disabled:opacity-40"
                >
                  <Unlock className="w-4 h-4" />
                  <span>{t.securityUnlockBtn}</span>
                </button>
              </div>
            </div>
          ) : (
            /* Settings View */
            <div className="space-y-4">
              <div className="divide-y divide-border rounded-xl border border-border bg-canvas/40">
                {/* Enable App Lock Toggle */}
                <div className="flex items-center justify-between gap-4 p-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <Shield className="w-5 h-5 shrink-0 text-primary-text" />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-text">
                        {t.securityAppLockEnabled}
                      </div>
                      <div className="text-xs text-text-muted">
                        {config.enabled ? t.securityLockOn : t.securityLockOff}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={config.enabled}
                    aria-label={t.securityAppLockEnabled}
                    onClick={() => void handleToggleAppLock(!config.enabled)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-focus ${
                      config.enabled ? 'bg-primary' : 'bg-border'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`inline-block size-5 rounded-full bg-white shadow-xs transition-transform ${
                        config.enabled
                          ? 'ltr:translate-x-[22px] rtl:-translate-x-[22px]'
                          : 'ltr:translate-x-[2px] rtl:-translate-x-[2px]'
                      }`}
                    />
                  </button>
                </div>

                {/* Native OS Biometrics Setting */}
                <div className="flex items-center justify-between gap-4 p-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <Fingerprint className="w-5 h-5 shrink-0 text-primary-text" />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-text">
                        {t.securityBiometricsEnabled}
                      </div>
                      <div className="text-xs text-text-muted">
                        {biometricCapability?.available ? (
                          <span className="text-success">
                            {biometricCapability.provider}: {t.securityBiometricAvailable}
                          </span>
                        ) : (
                          <span>
                            {t.securityBiometricUnavailable}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    disabled={!biometricCapability?.available}
                    aria-checked={config.biometricsEnabled && !!biometricCapability?.available}
                    aria-label={t.securityBiometricsEnabled}
                    onClick={() => void handleToggleBiometrics(!config.biometricsEnabled)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-40 ${
                      config.biometricsEnabled && !!biometricCapability?.available ? 'bg-primary' : 'bg-border'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`inline-block size-5 rounded-full bg-white shadow-xs transition-transform ${
                        config.biometricsEnabled && !!biometricCapability?.available
                          ? 'ltr:translate-x-[22px] rtl:-translate-x-[22px]'
                          : 'ltr:translate-x-[2px] rtl:-translate-x-[2px]'
                      }`}
                    />
                  </button>
                </div>

                {/* Master PIN Section */}
                <div className="p-4 space-y-3">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <Key className="w-5 h-5 shrink-0 text-primary-text" />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-text">
                          {t.securityMasterPin}
                        </div>
                        <div className="text-xs text-text-muted">
                          {config.hasPin ? t.securityPinSet : t.securityPinNone}
                        </div>
                      </div>
                    </div>
                    {isSettingPin ? (
                      <button
                        type="button"
                        onClick={() => setIsSettingPin(false)}
                        className="px-2.5 py-1 text-xs font-medium text-text-muted hover:text-text hover:bg-surface rounded-lg cursor-pointer"
                      >
                        {t.cancel}
                      </button>
                    ) : config.hasPin ? (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setIsSettingPin(true)}
                          className="px-2.5 py-1 text-xs font-medium text-text border border-border bg-surface-raised hover:bg-canvas rounded-lg cursor-pointer"
                        >
                          {t.securityChangePinBtn}
                        </button>
                        <button
                          type="button"
                          onClick={handleClearPin}
                          className="px-2.5 py-1 text-xs font-medium text-danger bg-danger/10 hover:bg-danger/15 border border-danger/20 rounded-lg cursor-pointer"
                        >
                          {t.securityClearPinBtn}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setIsSettingPin(true)}
                        className="px-3 py-1.5 text-xs font-medium text-primary-contrast bg-primary hover:bg-primary/90 rounded-lg shadow-xs cursor-pointer shrink-0"
                      >
                        {t.securitySetPinBtn}
                      </button>
                    )}
                  </div>

                  {isSettingPin && (
                    <div className="pt-3 border-t border-border/70 space-y-2">
                      <input
                        type="password"
                        value={pinInput}
                        onChange={(e) => setPinInput(e.target.value)}
                        placeholder={t.securityPinPlaceholder}
                        maxLength={16}
                        className="w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm text-text"
                      />
                      <input
                        type="password"
                        value={pinConfirmInput}
                        onChange={(e) => setPinConfirmInput(e.target.value)}
                        placeholder={t.securityPinConfirmPlaceholder}
                        maxLength={16}
                        className="w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm text-text"
                      />
                      <button
                        type="button"
                        onClick={handleSavePin}
                        className="w-full py-2 bg-primary hover:bg-primary/90 text-primary-contrast rounded-lg text-xs font-medium cursor-pointer"
                      >
                        {t.securitySavePin}
                      </button>
                    </div>
                  )}
                </div>

                {/* Inactivity Timeout */}
                <div className="flex items-center justify-between gap-4 p-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <Clock className="w-5 h-5 shrink-0 text-primary-text" />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-text">
                        {t.securityTimeoutLabel}
                      </div>
                      <div className="text-xs text-text-muted">
                        {config.lockTimeoutMinutes === 0
                          ? t.securityTimeoutImmediate
                          : formatMinutes(config.lockTimeoutMinutes)}
                      </div>
                    </div>
                  </div>
                  <select
                    value={config.lockTimeoutMinutes}
                    onChange={(e) => handleTimeoutChange(Number(e.target.value))}
                    className="px-3 py-1.5 bg-surface border border-border rounded-lg text-xs text-text shrink-0"
                  >
                    <option value={0}>{t.securityTimeoutImmediate}</option>
                    <option value={5}>{formatMinutes(5)}</option>
                    <option value={15}>{formatMinutes(15)}</option>
                    <option value={30}>{formatMinutes(30)}</option>
                    <option value={60}>{formatMinutes(60)}</option>
                  </select>
                </div>
              </div>

              <p className="px-1 text-xs leading-relaxed text-text-muted">{t.securityScopeNote}</p>

              {/* Lock App Now Button */}
              {config.enabled && (
                <div className="flex justify-end pt-2 border-t border-border/70">
                  <button
                    type="button"
                    onClick={handleLockNow}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-primary hover:bg-primary/90 text-primary-contrast rounded-xl text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                  >
                    <Lock className="w-4 h-4" />
                    <span>{t.securityLockNowBtn}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div></Modal></Layer>
  );
};
