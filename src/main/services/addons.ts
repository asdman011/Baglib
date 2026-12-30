/**
 * KEY-587 (A1) & KEY-590 (A4): persisted add-on on/off state backed by `app_settings` key `addons.state.v1`.
 * No schema change; unknown ids are ignored; missing keys default to `defaultEnabled`.
 *
 * A4 enforcement:
 * - Turning on an add-on enables all missing transitive requirements in the same write.
 * - Turning off an add-on while turned-on dependents exist throws `AddonRequiredByError`
 *   unless `{ cascade: true }` is passed, in which case all enabled dependents are turned off
 *   in the same write.
 */

import {
  ADDONS_STATE_SETTING,
  AddonRequiredByError,
  enabledDependents,
  isAddonId,
  parseAddonsState,
  planDisable,
  planEnable,
  toAddonStatusList,
  type AddonId,
  type AddonsResolvedState,
  type AddonStatus,
  type SetAddonEnabledOptions,
} from '../../shared/addons';
import { edition } from './edition';
import { settingsRepository, type ISettingsRepository } from '../database/repositories/settings.repository';

export class AddonStateService {
  constructor(
    private readonly settings: Pick<ISettingsRepository, 'get' | 'set'> = settingsRepository,
    private readonly onChanged?: () => void
  ) {}

  private stored(): AddonsResolvedState { return parseAddonsState(this.settings.get(ADDONS_STATE_SETTING)); }

  /** KEY-981: what is only coming soon is off here, and the person's own choice is kept for the version that brings it. */
  getState(): AddonsResolvedState {
    const state = { ...this.stored() };
    for (const id of edition().featuresSoon) state[id] = { enabled: false };
    return state;
  }

  private save(next: AddonsResolvedState): void {
    const stored = this.stored(), kept = { ...next };
    for (const id of edition().featuresSoon) kept[id] = stored[id];
    this.settings.set(ADDONS_STATE_SETTING, kept);
    this.onChanged?.();
  }

  list(): AddonStatus[] {
    return toAddonStatusList(this.getState());
  }

  isEnabled(id: AddonId): boolean {
    return this.getState()[id]?.enabled ?? true;
  }

  setEnabled(id: unknown, enabled: unknown, options?: SetAddonEnabledOptions): AddonStatus[] {
    const current = this.getState();
    if (!isAddonId(id) || typeof enabled !== 'boolean' || (edition().featuresSoon as string[]).includes(id)) {
      return toAddonStatusList(current);
    }

    if (enabled) {
      const toEnable = planEnable(id, current);
      const next: AddonsResolvedState = { ...current };
      let changed = false;
      for (const targetId of toEnable) {
        if (!next[targetId].enabled) {
          next[targetId] = { enabled: true };
          changed = true;
        }
      }
      if (changed) {
        this.save(next);
      }
      return toAddonStatusList(next);
    }

    const dependents = enabledDependents(id, current);
    if (dependents.length > 0 && !options?.cascade) {
      throw new AddonRequiredByError(id, dependents);
    }

    const toDisable = planDisable(id, current);
    const next: AddonsResolvedState = { ...current };
    let changed = false;
    for (const targetId of toDisable) {
      if (next[targetId].enabled) {
        next[targetId] = { enabled: false };
        changed = true;
      }
    }
    if (changed) {
      this.save(next);
    }
    return toAddonStatusList(next);
  }
}
