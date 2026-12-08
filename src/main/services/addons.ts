/**
 * KEY-587 (A1): persisted add-on on/off state backed by `app_settings` key `addons.state.v1`.
 * No schema change; unknown ids are ignored; missing keys default to `defaultEnabled`.
 */

import {
  ADDONS_STATE_SETTING,
  applyAddonEnabled,
  parseAddonsState,
  toAddonStatusList,
  type AddonId,
  type AddonStatus,
} from '../../shared/addons';
import { settingsRepository, type ISettingsRepository } from '../database/repositories/settings.repository';

export class AddonStateService {
  constructor(
    private readonly settings: Pick<ISettingsRepository, 'get' | 'set'> = settingsRepository,
    private readonly onChanged?: () => void
  ) {}

  list(): AddonStatus[] {
    const raw = this.settings.get(ADDONS_STATE_SETTING);
    return toAddonStatusList(parseAddonsState(raw));
  }

  isEnabled(id: AddonId): boolean {
    const raw = this.settings.get(ADDONS_STATE_SETTING);
    return parseAddonsState(raw)[id]?.enabled ?? true;
  }

  setEnabled(id: unknown, enabled: unknown): AddonStatus[] {
    const raw = this.settings.get(ADDONS_STATE_SETTING);
    const { state, changed } = applyAddonEnabled(raw, id, enabled);
    if (changed) {
      this.settings.set(ADDONS_STATE_SETTING, state);
      this.onChanged?.();
    }
    return toAddonStatusList(state);
  }
}
