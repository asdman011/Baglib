import type { App, BrowserWindow } from 'electron';

/**
 * Windows applies the start-up "show" flag of the process to its first ShowWindow call. A terminal that starts its
 * shell hidden (Antigravity's integrated terminal does) passes SW_HIDE down to `npm run dev` and so to Electron, and
 * the main window's first show() is then swallowed: the app runs, logs that it reached the dev server, but no window
 * appears. Only that first call is affected, so showing again when the window is still hidden puts it on screen.
 */
export function showAgainIfStillHidden(win: Pick<BrowserWindow, 'show' | 'isVisible' | 'isDestroyed'>): void {
  const show = win.show.bind(win);
  win.show = () => {
    show();
    if (!win.isDestroyed() && !win.isVisible()) show();
  };
}

/** Call before app.whenReady(). Not for live test harnesses, which keep their windows in the background. */
export function installVisibleWindows(app: App): void {
  app.on('browser-window-created', (_event, win) => showAgainIfStillHidden(win));
}
