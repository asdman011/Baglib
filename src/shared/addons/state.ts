/**
 * KEY-587 (A1): pure state persistence, normalization, and contribution-visibility helpers
 * for `addons.state.v1` stored in the existing `app_settings` table.
 */

import type { GlobalSearchSourceId } from '../global-search';
import type { WorkspaceView } from '../workspace-tabs';
import { ADDONS, addonSpec, isAddonId, type AddonId, type AddonManifestEntry } from './manifest';

export const ADDONS_STATE_SETTING = 'addons.state.v1';

export interface AddonStateEntry {
  enabled: boolean;
}

export type AddonsPersistedState = Partial<Record<AddonId, AddonStateEntry>>;
export type AddonsResolvedState = Record<AddonId, AddonStateEntry>;
export type AddonEnabledMap = Partial<Record<AddonId, boolean>>;

export interface AddonStatus {
  id: AddonId;
  enabled: boolean;
}

export interface SetAddonEnabledOptions {
  cascade?: boolean;
}

export interface AddonsAPI {
  list(): Promise<AddonStatus[]>;
  setEnabled(id: AddonId, enabled: boolean, options?: SetAddonEnabledOptions): Promise<AddonStatus[]>;
  onChanged(listener: () => void): () => void;
}

export function defaultAddonsState(): AddonsResolvedState {
  const out = {} as AddonsResolvedState;
  for (const addon of ADDONS) {
    out[addon.id] = { enabled: addon.defaultEnabled };
  }
  return out;
}

/**
 * Reads a persisted `addons.state.v1` value, merges missing keys with `defaultEnabled`,
 * and silently ignores unknown ids or malformed entries.
 */
export function parseAddonsState(raw: unknown): AddonsResolvedState {
  const resolved = defaultAddonsState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return resolved;
  }
  const record = raw as Record<string, unknown>;
  for (const [key, value] of Object.entries(record)) {
    if (!isAddonId(key)) continue;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const enabled = (value as Record<string, unknown>).enabled;
      if (typeof enabled === 'boolean') {
        resolved[key] = { enabled };
      }
    }
  }
  return resolved;
}

/**
 * Updates one add-on's enabled state. Unknown ids or non-boolean values leave the state unchanged.
 */
export function applyAddonEnabled(
  raw: unknown,
  id: unknown,
  enabled: unknown
): { state: AddonsResolvedState; changed: boolean } {
  const state = parseAddonsState(raw);
  if (!isAddonId(id) || typeof enabled !== 'boolean') {
    return { state, changed: false };
  }
  if (state[id].enabled === enabled) {
    return { state, changed: false };
  }
  return {
    state: {
      ...state,
      [id]: { enabled },
    },
    changed: true,
  };
}

export function toAddonStatusList(state: AddonsResolvedState): AddonStatus[] {
  return ADDONS.map(addon => ({
    id: addon.id,
    enabled: state[addon.id]?.enabled ?? addon.defaultEnabled,
  }));
}

export function toAddonEnabledMap(statuses: readonly AddonStatus[]): Record<AddonId, boolean> {
  const map = {} as Record<AddonId, boolean>;
  for (const addon of ADDONS) {
    map[addon.id] = addon.defaultEnabled;
  }
  for (const status of statuses) {
    if (isAddonId(status.id) && typeof status.enabled === 'boolean') {
      map[status.id] = status.enabled;
    }
  }
  return map;
}

export function isAddonEnabled(enabledMap: AddonEnabledMap | undefined, id: AddonId): boolean {
  if (enabledMap && typeof enabledMap[id] === 'boolean') {
    return enabledMap[id]!;
  }
  return addonSpec(id)?.defaultEnabled ?? true;
}

// ---------------------------------------------------------------------------
// Contribution lookups (pre-indexed once from the static manifest)
// ---------------------------------------------------------------------------

const VIEW_TO_ADDON = new Map<WorkspaceView, AddonManifestEntry>();
const NAV_ITEM_TO_ADDON = new Map<string, AddonManifestEntry>();
const NEW_OBJECT_TO_ADDON = new Map<string, AddonManifestEntry>();
const COMMAND_TO_ADDON = new Map<string, AddonManifestEntry>();
const SETTING_TO_ADDON = new Map<string, AddonManifestEntry>();
const SEARCH_SCOPE_TO_ADDON = new Map<GlobalSearchSourceId, AddonManifestEntry>();

for (const addon of ADDONS) {
  for (const view of addon.contributes.views ?? []) VIEW_TO_ADDON.set(view, addon);
  for (const navId of addon.contributes.navItems ?? []) NAV_ITEM_TO_ADDON.set(navId, addon);
  for (const actionId of addon.contributes.newObjectActions ?? []) NEW_OBJECT_TO_ADDON.set(actionId, addon);
  for (const commandId of addon.contributes.commands ?? []) COMMAND_TO_ADDON.set(commandId, addon);
  for (const settingId of addon.contributes.settings ?? []) SETTING_TO_ADDON.set(settingId, addon);
  for (const scopeId of addon.contributes.searchScopes ?? []) SEARCH_SCOPE_TO_ADDON.set(scopeId, addon);
}

export const addonForView = (view: WorkspaceView): AddonManifestEntry | undefined => VIEW_TO_ADDON.get(view);
export const addonForNavItem = (navItemId: string): AddonManifestEntry | undefined => NAV_ITEM_TO_ADDON.get(navItemId);
export const addonForNewObjectAction = (actionId: string): AddonManifestEntry | undefined => NEW_OBJECT_TO_ADDON.get(actionId);
export const addonForCommand = (commandId: string): AddonManifestEntry | undefined => COMMAND_TO_ADDON.get(commandId);
export const addonForSetting = (settingId: string): AddonManifestEntry | undefined => SETTING_TO_ADDON.get(settingId);
export const addonForSearchScope = (scopeId: GlobalSearchSourceId): AddonManifestEntry | undefined => SEARCH_SCOPE_TO_ADDON.get(scopeId);

export function isViewEnabledByAddons(view: WorkspaceView, enabledMap?: AddonEnabledMap): boolean {
  const owner = addonForView(view);
  return owner ? isAddonEnabled(enabledMap, owner.id) : true;
}

export function isNavItemEnabledByAddons(navItemId: string, enabledMap?: AddonEnabledMap): boolean {
  const owner = addonForNavItem(navItemId);
  return owner ? isAddonEnabled(enabledMap, owner.id) : true;
}

export function isNewObjectActionEnabledByAddons(actionId: string, enabledMap?: AddonEnabledMap): boolean {
  const owner = addonForNewObjectAction(actionId);
  return owner ? isAddonEnabled(enabledMap, owner.id) : true;
}

export function isCommandEnabledByAddons(commandId: string, enabledMap?: AddonEnabledMap): boolean {
  const owner = addonForCommand(commandId);
  return owner ? isAddonEnabled(enabledMap, owner.id) : true;
}

export function isSettingEnabledByAddons(settingId: string, enabledMap?: AddonEnabledMap): boolean {
  const owner = addonForSetting(settingId);
  return owner ? isAddonEnabled(enabledMap, owner.id) : true;
}

export function isSearchScopeEnabledByAddons(scopeId: GlobalSearchSourceId, enabledMap?: AddonEnabledMap): boolean {
  const owner = addonForSearchScope(scopeId);
  return owner ? isAddonEnabled(enabledMap, owner.id) : true;
}
