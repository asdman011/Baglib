import { app, shell, type IpcMain, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron';

/** A page of BagLib itself: the packaged app, or the dev server while developing. */
export function isOwnPage(address: string, devOrigins: readonly string[]): boolean {
  try {
    const url = new URL(address);
    if (url.username || url.password) return false;
    return url.protocol === 'app:' && url.host === '-' || devOrigins.includes(url.origin);
  } catch { return false; }
}

export const devPageOrigins = (packaged: boolean, devUrl = process.env.BAGLIB_DEV_URL): string[] => {
  if (packaged) return [];
  const origins = ['http://localhost:3000', 'http://127.0.0.1:3000'];
  try { if (devUrl) origins.push(new URL(devUrl).origin); } catch { /* not an address */ }
  return origins;
};

export const appPageOrigins = (): string[] => devPageOrigins(app.isPackaged);

/**
 * Whether a call comes from BagLib's own page in the top frame of its window. A frame that is already gone (a save
 * sent while its page closes) is judged by the page its window shows, so a last save is not lost.
 */
export function isOwnSender(event: Pick<IpcMainInvokeEvent | IpcMainEvent, 'sender' | 'senderFrame'> | null | undefined, devOrigins: readonly string[]): boolean {
  if (!event) return false;
  const { sender, senderFrame: frame } = event;
  if (!frame) return Boolean(sender) && !sender.isDestroyed() && isOwnPage(sender.getURL(), devOrigins);
  return frame.parent === null && isOwnPage(frame.url, devOrigins);
}

/**
 * Channels belonging exclusively to the Chromium extension runtime (`electron-chrome-extensions`
 * and BagLib's declarativeNetRequest compatibility bridge). Never opened to BagLib's own IPCs.
 */
export function isExtensionChannel(channel: string): boolean {
  return (
    channel === 'crx-msg' ||
    channel === 'crx-add-listener' ||
    channel === 'crx-remove-listener' ||
    channel.startsWith('baglib-dnr:') ||
    channel.startsWith('baglib-offscreen:')
  );
}

/**
 * Whether a call comes from a loaded `chrome-extension://` page/frame.
 */
export function isExtensionSender(event: Pick<IpcMainInvokeEvent | IpcMainEvent, 'sender' | 'senderFrame'> | null | undefined): boolean {
  if (!event) return false;
  const { sender, senderFrame: frame } = event;
  const rawUrl = frame ? frame.url : sender && !sender.isDestroyed() ? sender.getURL() : '';
  if (!rawUrl) return false;
  try {
    return new URL(rawUrl).protocol === 'chrome-extension:';
  } catch {
    return false;
  }
}

/**
 * Checks the sender of every call to the main process in one place (KEY-501), for handlers with and without a check
 * of their own. Call it before any handler is registered.
 */
/**
 * Channels that BagLib's own preload scripts call from inside web pages (KEY-635), each with a check of who may call
 * it. Only channels registered here are opened to web pages, and only to the senders their check accepts.
 */
const pageChannels: { prefix: string; accepts: (event: IpcMainInvokeEvent | IpcMainEvent) => boolean }[] = [];
export function allowPageChannels(prefix: string, accepts: (event: IpcMainInvokeEvent | IpcMainEvent) => boolean): void {
  if (!prefix.endsWith(':')) throw Error('A page channel prefix ends with a colon');
  pageChannels.push({ prefix, accepts });
}
const isAllowedPageCall = (channel: string, event: IpcMainInvokeEvent | IpcMainEvent) =>
  pageChannels.some(entry => channel.startsWith(entry.prefix) && entry.accepts(event));

export function guardIpc(ipc: IpcMain, devOrigins: readonly string[]): void {
  const refuse = (channel: string, event: IpcMainInvokeEvent | IpcMainEvent): boolean => {
    let allowed = false;
    try {
      allowed = isOwnSender(event, devOrigins) || (isExtensionChannel(channel) && isExtensionSender(event)) || isAllowedPageCall(channel, event);
    } catch { /* the sender is gone */ }
    if (!allowed) console.warn('[baglib:ipc] Refused a call from outside BagLib:', channel);
    return !allowed;
  };
  const handle = ipc.handle.bind(ipc);
  ipc.handle = (channel, listener) => handle(channel, (event, ...values) => {
    if (refuse(channel, event)) throw new Error('invalid-request');
    return listener(event, ...values);
  });
  const on = ipc.on.bind(ipc);
  const removeListener = ipc.removeListener.bind(ipc);
  type Listener = Parameters<IpcMain['on']>[1];
  const wrapped = new WeakMap<Listener, Map<string, Listener[]>>();
  ipc.on = (channel, listener) => {
    const guarded: Listener = (event, ...values) => { if (!refuse(channel, event)) listener(event, ...values); };
    const channels = wrapped.get(listener) ?? new Map<string, Listener[]>();
    channels.set(channel, [...channels.get(channel) ?? [], guarded]);
    wrapped.set(listener, channels);
    return on(channel, guarded);
  };
  ipc.removeListener = (channel, listener) => {
    const guarded = wrapped.get(listener)?.get(channel)?.pop();
    return removeListener(channel, guarded ?? listener);
  };
}

/**
 * BagLib's windows never leave BagLib: a link or a dropped file must not put another page where the app was, with the
 * app's own rights. A web link opens in the browser, as links in a new window do.
 */
export function keepOwnPages(contents: WebContents, devOrigins = appPageOrigins()): void {
  const stay = (event: { preventDefault(): void }, address: string, open: boolean) => {
    if (isOwnPage(address, devOrigins)) return;
    event.preventDefault();
    if (open && /^https?:\/\//iu.test(address)) void shell.openExternal(address).catch(() => undefined);
  };
  contents.on('will-navigate', (event, address) => stay(event, address, true));
  contents.on('will-redirect', (event, address, _inPlace, isMainFrame) => { if (isMainFrame) stay(event, address, false); });
}
