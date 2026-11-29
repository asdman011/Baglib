import { app, BrowserWindow, shell, type WebContents } from 'electron';
import { spawn } from 'node:child_process';
import { isLiveHarnessRun } from '../live-harness-window';
import { openSignInWindow, type SignInBrowser } from '../services/sign-in-window';

const browser: SignInBrowser = {
  async defaultBrowser() {
    // Live harnesses replace `shell.openExternal`; they must never start the user's browser.
    if (process.platform !== 'win32' || isLiveHarnessRun(process.argv, { ...process.env, BAGLIB_LIVE_VISIBLE: undefined })) return null;
    return (await app.getApplicationInfoForProtocol('https://')).path || null;
  },
  start: (file, args) => new Promise(resolve => {
    const child = spawn(file, args, { shell: false, detached: true, stdio: 'ignore' });
    child.once('error', () => resolve(false));
    child.once('spawn', () => { child.unref(); resolve(true); });
  }),
  openTab: url => shell.openExternal(url),
};
export async function openProviderSignIn(url: string, serverHost?: string): Promise<void> { await openSignInWindow(url, browser, serverHost); }

/** Back to BagLib after the browser did its part. */
export function bringForward(sender: WebContents): void {
  const win = sender.isDestroyed() ? null : BrowserWindow.fromWebContents(sender);
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}
