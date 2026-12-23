/**
 * Electron reports "all windows closed" only when every window is gone, and BagLib keeps hidden helper windows (the
 * picture filter's engine, for one). Without this rule, closing BagLib left it running with nothing on screen, still
 * holding the single-instance lock, so the next start quit at once.
 */
export interface OpenWindow {
  isDestroyed(): boolean;
  isVisible(): boolean;
  isMinimized(): boolean;
}

/** True when the last app window has closed and nothing the user can see or restore is left. */
export function shouldQuitAfterClose(state: { platform: string; hadAppWindow: boolean; appWindows: number; windows: readonly OpenWindow[] }): boolean {
  if (state.platform === 'darwin' || !state.hadAppWindow || state.appWindows > 0) return false;
  return !state.windows.some(window => !window.isDestroyed() && (window.isVisible() || window.isMinimized()));
}
