'use client';

/**
 * KEY-587 (A1): React context & hook for BagLib add-on on/off state.
 * Subscribes to main-process `addons:changed` broadcasts so every open window
 * (main window, secondary windows, standalone search window) stays in sync.
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  AddonRequiredByError,
  defaultAddonsState,
  enabledDependents,
  isAddonEnabled,
  planDisable,
  planEnable,
  toAddonEnabledMap,
  toAddonStatusList,
  type AddonId,
  type AddonsAPI,
  type AddonStatus,
  type SetAddonEnabledOptions,
} from '../../../shared/addons';

export interface AddonsContextValue {
  statuses: readonly AddonStatus[];
  enabledMap: Record<AddonId, boolean>;
  loaded: boolean;
  isEnabled: (id: AddonId) => boolean;
  setEnabled: (id: AddonId, enabled: boolean, options?: SetAddonEnabledOptions) => Promise<void>;
}

export const addonsApi = (): AddonsAPI | undefined =>
  typeof window === 'undefined' ? undefined : (window.electronAPI?.addons as AddonsAPI | undefined);

const DEFAULT_STATUSES: readonly AddonStatus[] = toAddonStatusList(defaultAddonsState());
const DEFAULT_ENABLED_MAP: Record<AddonId, boolean> = toAddonEnabledMap(DEFAULT_STATUSES);

const FALLBACK_CONTEXT: AddonsContextValue = {
  statuses: DEFAULT_STATUSES,
  enabledMap: DEFAULT_ENABLED_MAP,
  loaded: false,
  isEnabled: (id: AddonId) => isAddonEnabled(DEFAULT_ENABLED_MAP, id),
  setEnabled: async (id: AddonId, enabled: boolean, options?: SetAddonEnabledOptions) => {
    await addonsApi()?.setEnabled(id, enabled, options);
  },
};

const AddonsContext = createContext<AddonsContextValue>(FALLBACK_CONTEXT);

export const AddonsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [statuses, setStatuses] = useState<readonly AddonStatus[]>(DEFAULT_STATUSES);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const api = addonsApi();
    if (!api) return;
    let alive = true;
    const load = () => {
      void api
        .list()
        .then(next => {
          if (alive && Array.isArray(next)) {
            setStatuses(next);
            setLoaded(true);
          }
        })
        .catch(() => {
          if (alive) setLoaded(true);
        });
    };
    load();
    const off = api.onChanged(load);
    return () => {
      alive = false;
      off();
    };
  }, []);

  const enabledMap = useMemo(() => toAddonEnabledMap(statuses), [statuses]);

  const isEnabled = useCallback((id: AddonId) => isAddonEnabled(enabledMap, id), [enabledMap]);

  const setEnabled = useCallback(async (id: AddonId, enabled: boolean, options?: SetAddonEnabledOptions) => {
    const api = addonsApi();
    if (!api) {
      setStatuses(prev => {
        if (enabled) {
          const targets = new Set(planEnable(id, prev));
          return prev.map(item => (targets.has(item.id) ? { ...item, enabled: true } : item));
        }
        const dependents = enabledDependents(id, prev);
        if (dependents.length > 0 && !options?.cascade) {
          throw new AddonRequiredByError(id, dependents);
        }
        const targets = new Set(planDisable(id, prev));
        return prev.map(item => (targets.has(item.id) ? { ...item, enabled: false } : item));
      });
      return;
    }
    const next = await api.setEnabled(id, enabled, options);
    if (Array.isArray(next)) {
      setStatuses(next);
    }
  }, []);

  const value = useMemo<AddonsContextValue>(
    () => ({ statuses, enabledMap, loaded, isEnabled, setEnabled }),
    [statuses, enabledMap, loaded, isEnabled, setEnabled]
  );

  return <AddonsContext.Provider value={value}>{children}</AddonsContext.Provider>;
};

export function useAddons(): AddonsContextValue {
  return useContext(AddonsContext);
}

export function useAddonEnabled(id: AddonId): boolean {
  const { loaded, isEnabled } = useAddons();
  return (loaded || !addonsApi()) && isEnabled(id);
}
