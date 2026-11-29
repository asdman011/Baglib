/**
 * Baglib — App Lock Security IPC Handlers (KEY-149, KEY-500)
 */

import { app, ipcMain, powerMonitor, BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { getAppLockSecurityService } from '../services/security/app-lock.service';
import { confirmedQuitCleanup } from '../services/quit-cleanup';
import { authorizeAppFrame } from './app-frame';
import type { AppLockConfig } from '../../shared/types/app-lock';

const service = () => getAppLockSecurityService();
/** Every window, the small ones included, shows or leaves the lock together. */
function broadcast(): void {
  const state = service().getLockState();
  for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send('security:changed', state);
}

export function registerSecurityIpc(): void {
  const handle = <T>(channel: string, action: (event: IpcMainInvokeEvent, ...values: never[]) => T) =>
    ipcMain.handle(channel, async (event, ...values) => { authorizeAppFrame(event); return action(event, ...values as never[]); });
  const changed = async <T>(action: () => Promise<T> | T): Promise<T> => { try { return await action(); } finally { broadcast(); } };

  handle('security:get-biometric-capability', () => service().getBiometricCapability());
  handle('security:prompt-biometric-auth', (event, promptMessage?: string) =>
    changed(() => service().promptBiometricAuth(typeof promptMessage === 'string' ? promptMessage.slice(0, 200) : undefined, BrowserWindow.fromWebContents(event.sender))));
  handle('security:verify-master-pin', (_event, pin: string) => changed(() => service().verifyMasterPin(String(pin).slice(0, 64))));
  handle('security:set-master-pin', (_event, pin: string) => service().setMasterPin(String(pin).slice(0, 64)));
  handle('security:clear-master-pin', () => service().removePin());
  handle('security:get-lock-config', () => service().getLockConfig());
  handle('security:set-lock-config', (_event, config: Partial<AppLockConfig>) => changed(() => service().changeConfig(config ?? {})));
  handle('security:get-lock-state', () => service().getLockState());
  handle('security:lock', () => changed(() => service().lock('manual')));

  // Inactivity is the whole computer's, so reading and typing anywhere in BagLib count as being here.
  let awaySince = 0;
  const check = () => {
    const before = service().getLockState().isLocked;
    const windows = BrowserWindow.getAllWindows().filter(win => !win.isDestroyed());
    const here = windows.some(win => win.isFocused());
    awaySince = here ? 0 : awaySince || Date.now();
    service().checkIdle(powerMonitor.getSystemIdleTime(), {
      hidden: windows.length > 0 && windows.every(win => win.isMinimized() || !win.isVisible()),
      awaySeconds: awaySince ? (Date.now() - awaySince) / 1000 : 0,
    });
    if (!before && service().getLockState().isLocked) broadcast();
  };
  const lockWithSystem = () => { if (service().getLockConfig().enabled) { service().lock('manual'); broadcast(); } };
  void app.whenReady().then(() => {
    const timer = setInterval(() => { try { check(); } catch (error) { console.warn('[baglib:lock] check', error); } }, 5000);
    powerMonitor.on('lock-screen', lockWithSystem);
    powerMonitor.on('suspend', lockWithSystem);
    confirmedQuitCleanup.register(() => { clearInterval(timer); powerMonitor.removeListener('lock-screen', lockWithSystem); powerMonitor.removeListener('suspend', lockWithSystem); });
  });
}
