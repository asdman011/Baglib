import { ipcMain, session } from 'electron';
import { settingsRepository } from '../database/repositories/settings.repository';
import { authorizeAppFrame } from './app-frame';
import { MODESTY_SETTING, normalizeModestySettings, type ModestyResult, type ModestySettings } from '../../shared/modesty';
import { modestyEngine, modestyModelsPresent } from '../services/modesty/engine-host';

/** BagLib's modesty filter (KEY-624): settings, availability and "check this picture" for BagLib's own pages. */
export const modestySettings = (): ModestySettings => normalizeModestySettings(settingsRepository.get(MODESTY_SETTING));
export const modestyStatus = () => {
  const settings = modestySettings();
  const available = modestyModelsPresent();
  return { settings, available, active: available && settings.enabled };
};

export function registerModestyIpc(): void {
  ipcMain.handle('modesty:status', (event) => { authorizeAppFrame(event); return modestyStatus(); });
  ipcMain.handle('modesty:set-settings', (event, patch: unknown) => {
    authorizeAppFrame(event);
    const next = normalizeModestySettings({ ...modestySettings(), ...(patch && typeof patch === 'object' ? patch : {}) });
    settingsRepository.set(MODESTY_SETTING, next);
    return modestyStatus();
  });
  ipcMain.handle('modesty:check-url', async (event, url: unknown): Promise<ModestyResult> => {
    authorizeAppFrame(event);
    if (typeof url !== 'string' || url.length > 8_000_000) return { verdict: 'error', width: 0, height: 0, boxes: [], error: 'address' };
    const { settings, available } = modestyStatus();
    if (!available) return { verdict: 'error', width: 0, height: 0, boxes: [], error: 'models-missing' };
    return modestyEngine.checkUrl(url, settings, session.defaultSession);
  });
}
