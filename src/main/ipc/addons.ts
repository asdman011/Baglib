/**
 * KEY-587 (A1): IPC handlers for add-on state (`addons:list`, `addons:set-enabled`).
 * Uses `authorizeAppFrame` for sender validation and broadcasts `addons:changed` to all windows.
 */

import { BrowserWindow, ipcMain } from 'electron';
import { AddonStateService } from '../services/addons';
import { authorizeAppFrame } from './app-frame';

export function registerAddonsIpc(onChanged?: () => void): void {
  const handleChanged = () => {
    try {
      onChanged?.();
    } catch (error) {
      console.warn('[baglib:addons] onChanged callback failed:', error);
    }
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send('addons:changed');
      }
    }
  };
  const service = new AddonStateService(undefined, handleChanged);

  ipcMain.handle('addons:list', event => {
    authorizeAppFrame(event);
    return service.list();
  });

  ipcMain.handle('addons:set-enabled', (event, id: unknown, enabled: unknown) => {
    authorizeAppFrame(event);
    return service.setEnabled(id, enabled);
  });
}
