/**
 * KEY-588 (A2): shared typed `addon-disabled` error constants, IPC channel -> add-on mapping,
 * and renderer-friendly localized error formatting so a guarded IPC failure never renders as
 * a raw error toast.
 */

import { featureSpec, type FeatureId } from '../features';
import { addonSpec, isAddonId, type AddonId } from './manifest';

export const ADDON_DISABLED_ERROR = 'addon-disabled';
export const ADDON_REQUIRED_BY_ERROR = 'addon-required-by';
export const FEATURE_REQUIRED_BY_ERROR = 'feature-required-by';
export const UNKNOWN_ADDON_ERROR = 'unknown-addon';

export function addonDisabledError(): Error {
  return new Error(ADDON_DISABLED_ERROR);
}

export class UnknownAddonError extends Error {
  readonly code = UNKNOWN_ADDON_ERROR;
  readonly addonId: unknown;

  constructor(addonId: unknown) {
    super(`${UNKNOWN_ADDON_ERROR}:${String(addonId)}`);
    this.name = 'UnknownAddonError';
    this.addonId = addonId;
  }
}

export class AddonRequiredByError extends Error {
  readonly code = ADDON_REQUIRED_BY_ERROR;
  readonly addonId: AddonId;
  readonly dependents: readonly AddonId[];

  constructor(addonId: AddonId, dependents: readonly AddonId[]) {
    super(`${ADDON_REQUIRED_BY_ERROR}:${addonId}:${dependents.join(',')}`);
    this.name = 'AddonRequiredByError';
    this.addonId = addonId;
    this.dependents = [...dependents];
  }
}

export class FeatureRequiredByError extends Error {
  readonly code = FEATURE_REQUIRED_BY_ERROR;
  readonly featureId: FeatureId;
  readonly dependents: readonly AddonId[];

  constructor(featureId: FeatureId, dependents: readonly AddonId[]) {
    super(`${FEATURE_REQUIRED_BY_ERROR}:${featureId}:${dependents.join(',')}`);
    this.name = 'FeatureRequiredByError';
    this.featureId = featureId;
    this.dependents = [...dependents];
  }
}

export interface ParsedAddonRequiredByError {
  code: typeof ADDON_REQUIRED_BY_ERROR;
  addonId: AddonId;
  dependents: AddonId[];
}

export interface ParsedFeatureRequiredByError {
  code: typeof FEATURE_REQUIRED_BY_ERROR;
  featureId: FeatureId;
  dependents: AddonId[];
}

/**
 * Prefix table mapping guarded main-process IPC channels back to their owning `AddonId`.
 * Kept in sync with the `withAddon(...)` registrations in `src/main/index.ts`.
 */
export const ADDON_IPC_CHANNEL_PREFIXES: readonly Readonly<{ prefix: string; addonId: AddonId }>[] = [
  { prefix: 'feed:', addonId: 'feed' },
  { prefix: 'rss:', addonId: 'feed' },
  { prefix: 'athan:', addonId: 'athan' },
  { prefix: 'courses:', addonId: 'courses' },
  { prefix: 'lectures:', addonId: 'lectures' },
  { prefix: 'pkm:anki-connect', addonId: 'anki' },
  { prefix: 'anki-package:', addonId: 'anki' },
  { prefix: 'sync:', addonId: 'cloudSync' },
  { prefix: 'drive-backup:', addonId: 'cloudSync' },
  { prefix: 'ai:', addonId: 'ai' },
  { prefix: 'explain-back:', addonId: 'ai' },
  { prefix: 'ai-actions:', addonId: 'ai' },
  { prefix: 'study-assistant:', addonId: 'ai' },
  { prefix: 'statistics:', addonId: 'statistics' },
  { prefix: 'browser-extensions:', addonId: 'browserExtensions' },
  { prefix: 'opds:', addonId: 'opds' },
  { prefix: 'clipper:', addonId: 'webClipper' },
  { prefix: 'book-scanner:', addonId: 'bookScanner' },
  { prefix: 'quran:', addonId: 'quran' },
  { prefix: 'quran-online:', addonId: 'quran' },
  { prefix: 'sunnah:', addonId: 'sunnah' },
  { prefix: 'poetry:', addonId: 'poetry' },
  { prefix: 'pdf-editor:', addonId: 'pdfTools' },
  { prefix: 'pdf-cloud:', addonId: 'pdfTools' },
  { prefix: 'pdf-collab:', addonId: 'pdfTools' },
  { prefix: 'pdf-compare:', addonId: 'pdfTools' },
  { prefix: 'pdf-export:', addonId: 'pdfTools' },
  { prefix: 'ocr:', addonId: 'ocr' },
  { prefix: 'transcription:', addonId: 'transcription' },
  { prefix: 'manuscripts:', addonId: 'researchEditor' },
  { prefix: 'researchEditor.', addonId: 'researchEditor' },
];

export function addonIdForIpcChannel(channel: string): AddonId | null {
  if (typeof channel !== 'string' || !channel) return null;
  for (const entry of ADDON_IPC_CHANNEL_PREFIXES) {
    if (channel === entry.prefix || channel.startsWith(entry.prefix)) {
      return entry.addonId;
    }
  }
  return null;
}

function readRawMessage(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message: unknown }).message);
  }
  return '';
}

const DISABLED_TOKEN_RE = /(?:^|[\s:])addon-disabled(?::([a-zA-Z0-9_-]+))?(?=$|[\s.,;!?)])/u;
const ELECTRON_INVOKE_CHANNEL_RE = /Error invoking remote method '([^']+)'/u;

export function isAddonDisabledError(error: unknown): boolean {
  const raw = readRawMessage(error);
  return Boolean(raw) && DISABLED_TOKEN_RE.test(raw);
}

/**
 * Extracts the owning `AddonId` from an `addon-disabled` error when available, either from
 * an explicit `addon-disabled:<id>` suffix or from Electron's remote-method channel wrapper.
 */
export function addonIdFromDisabledError(error: unknown): AddonId | null {
  const raw = readRawMessage(error);
  if (!raw) return null;
  const tokenMatch = DISABLED_TOKEN_RE.exec(raw);
  if (!tokenMatch) return null;
  if (tokenMatch[1] && isAddonId(tokenMatch[1])) {
    return tokenMatch[1];
  }
  const channelMatch = ELECTRON_INVOKE_CHANNEL_RE.exec(raw);
  if (channelMatch?.[1]) {
    return addonIdForIpcChannel(channelMatch[1]);
  }
  return null;
}

/**
 * Formats an `addon-disabled` error into a localized user-facing message naming the add-on
 * when identifiable. Returns `null` when `error` is not an `addon-disabled` error.
 */
export function formatAddonDisabledToast(
  error: unknown,
  t: (key: string, params?: Record<string, string>) => string,
  fallbackAddonId?: AddonId
): string | null {
  if (!isAddonDisabledError(error)) return null;
  const id = addonIdFromDisabledError(error) ?? fallbackAddonId ?? null;
  const spec = id ? addonSpec(id) : undefined;
  if (spec) {
    const name = t(spec.nameKey);
    return t('addonDisabledToastNamed', { name });
  }
  return t('addonDisabledToastGeneric');
}

const ADDON_REQUIRED_BY_RE = /addon-required-by:([a-zA-Z0-9_-]+):([a-zA-Z0-9_,-]+)/u;
const FEATURE_REQUIRED_BY_RE = /feature-required-by:([a-zA-Z0-9_-]+):([a-zA-Z0-9_,-]+)/u;

/**
 * Parses an `addon-required-by` refusal whether caught in-process (`AddonRequiredByError`)
 * or wrapped by Electron's `ipcRenderer.invoke` error message.
 */
export function parseAddonRequiredByError(error: unknown): ParsedAddonRequiredByError | null {
  if (error instanceof AddonRequiredByError) {
    return {
      code: ADDON_REQUIRED_BY_ERROR,
      addonId: error.addonId,
      dependents: [...error.dependents],
    };
  }
  const raw = readRawMessage(error);
  if (!raw) return null;
  const match = ADDON_REQUIRED_BY_RE.exec(raw);
  if (!match || !isAddonId(match[1])) return null;
  const dependents = match[2]
    .split(',')
    .filter((token): token is AddonId => isAddonId(token));
  if (dependents.length === 0) return null;
  return {
    code: ADDON_REQUIRED_BY_ERROR,
    addonId: match[1],
    dependents,
  };
}

/**
 * Parses a `feature-required-by` refusal whether caught in-process (`FeatureRequiredByError`)
 * or wrapped by Electron's `ipcRenderer.invoke` error message.
 */
export function parseFeatureRequiredByError(error: unknown): ParsedFeatureRequiredByError | null {
  if (error instanceof FeatureRequiredByError) {
    return {
      code: FEATURE_REQUIRED_BY_ERROR,
      featureId: error.featureId,
      dependents: [...error.dependents],
    };
  }
  const raw = readRawMessage(error);
  if (!raw) return null;
  const match = FEATURE_REQUIRED_BY_RE.exec(raw);
  if (!match) return null;
  const spec = featureSpec(match[1]);
  if (!spec) return null;
  const dependents = match[2]
    .split(',')
    .filter((token): token is AddonId => isAddonId(token));
  if (dependents.length === 0) return null;
  return {
    code: FEATURE_REQUIRED_BY_ERROR,
    featureId: spec.id,
    dependents,
  };
}
