import type { IpcMainInvokeEvent } from 'electron';

/** Only BagLib's own page, in the top frame of its window, may call these handlers. */
export function authorizeAppFrame(event: IpcMainInvokeEvent): void {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame) throw new Error('invalid-request');
  const url = new URL(frame.url);
  if (url.username || url.password || !(url.protocol === 'app:' && url.hostname === '-' || url.protocol === 'file:' && !url.hostname || url.origin === 'http://localhost:3000')) throw new Error('invalid-request');
}

/** BagLib's own page in a window: the installed app's (app://-/), a local file, or development's. Used to choose which windows hear of a change. */
export const isAppPage = (url: string): boolean => /^(?:app:\/\/-\/|file:|http:\/\/localhost:3000(?:\/|$))/u.test(url);
