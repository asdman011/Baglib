/**
 * KEY-634: AI service keys are kept in the `ai_settings` row encrypted with Windows protection
 * (Electron safeStorage / DPAPI), as course and cloud accounts already are. Everything else in the
 * row stays plain JSON. An encrypted value is written as `enc:v1:<base64>`.
 *
 * When encryption is not available (no OS keyring, or Electron's 'basic_text' fallback), keys stay
 * as they were, so AI keeps working; they are encrypted on the next start that can.
 */
import type { AISettings } from '../../../shared/types/ai';

export const AI_SECRET_FIELDS = ['apiKey', 'customApiKey', 'geminiApiKey', 'claudeApiKey', 'translationApiKey'] as const satisfies readonly (keyof AISettings)[];
const PREFIX = 'enc:v1:';

export interface SecretCipher {
  available(): boolean;
  encrypt(plain: string): Buffer;
  decrypt(cipher: Buffer): string;
}

/** Electron's safeStorage, loaded lazily so unit tests (no Electron) still import this module. */
export function electronCipher(): SecretCipher | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { safeStorage } = require('electron') as typeof import('electron');
    if (!safeStorage || typeof safeStorage.encryptString !== 'function') return null;
    return {
      available: () => safeStorage.isEncryptionAvailable() && safeStorage.getSelectedStorageBackend?.() !== 'basic_text',
      encrypt: plain => safeStorage.encryptString(plain),
      decrypt: buffer => safeStorage.decryptString(buffer),
    };
  } catch {
    return null;
  }
}

export const isSealed = (value: unknown): value is string => typeof value === 'string' && value.startsWith(PREFIX);

/** True when the stored row still holds a key in plain text. */
export function hasPlainSecrets(stored: Partial<AISettings> | null | undefined): boolean {
  if (!stored) return false;
  return AI_SECRET_FIELDS.some(field => {
    const value = stored[field];
    return typeof value === 'string' && value.length > 0 && !isSealed(value);
  });
}

/** The row as it is written to the database: keys encrypted when the cipher can. */
export function sealSecrets<T extends Partial<AISettings>>(settings: T, cipher: SecretCipher | null): T {
  if (!cipher?.available()) return settings;
  const out = { ...settings };
  for (const field of AI_SECRET_FIELDS) {
    const value = out[field];
    if (typeof value !== 'string' || value.length === 0 || isSealed(value)) continue;
    (out as Partial<AISettings>)[field] = PREFIX + cipher.encrypt(value).toString('base64');
  }
  return out;
}

/** The row as callers use it: keys decrypted. A key that cannot be decrypted (a copy from another
 * computer or Windows account) is dropped, so the user is asked for it again instead of sending garbage. */
export function openSecrets<T extends Partial<AISettings>>(stored: T, cipher: SecretCipher | null): T {
  const out = { ...stored };
  for (const field of AI_SECRET_FIELDS) {
    const value = out[field];
    if (!isSealed(value)) continue;
    let plain: string | undefined;
    try {
      if (cipher?.available()) plain = cipher.decrypt(Buffer.from(value.slice(PREFIX.length), 'base64'));
    } catch {
      plain = undefined;
    }
    if (plain) (out as Partial<AISettings>)[field] = plain;
    else delete (out as Partial<AISettings>)[field];
  }
  return out;
}
