import { BrowserWindow, Menu, shell, WebContentsView } from 'electron';
import {
  FEED_PARTITION,
  isValidHttpUrl,
  type FeedBrowserActionEvent,
  type FeedBrowserBounds,
  type FeedBrowserState,
  type SelectorConfig,
} from '../../../shared/feed';
import { COOKIE_AUTOCONSENT_SCRIPT } from './cookie-autoconsent';

const CONSOLE_PICK_PREFIX = '__BAGLIB_SELECTOR_PICK__:';
const CONSOLE_ACTION_PREFIX = '__BAGLIB_BROWSER_ACTION__:';
export const FEED_BROWSER_MAX_CACHED_VIEWS = 3;

const SELECTOR_PICKER_SCRIPT = `(() => {
  if (window.__baglibPickerInstalled) return true;
  window.__baglibPickerInstalled = true;
  let lastOutline = null;
  let lastTarget = null;

  function clearHighlight() {
    if (lastTarget && lastOutline !== null) {
      lastTarget.style.outline = lastOutline;
      lastTarget = null;
      lastOutline = null;
    }
  }

  function cssToken(el) {
    if (!el || el.nodeType !== 1) return '';
    const tag = el.tagName.toLowerCase();
    const cls = typeof el.className === 'string'
      ? el.className.trim().split(/\\s+/).filter(c => c && !/^[0-9]/.test(c) && !c.includes(':')).slice(0, 2)
      : [];
    return cls.length ? tag + '.' + cls.join('.') : tag;
  }

  function findRepeatingContainer(start) {
    let cur = start;
    while (cur && cur.parentElement && cur.tagName.toLowerCase() !== 'body') {
      const parent = cur.parentElement;
      const tag = cur.tagName;
      let sameCount = 0;
      for (const child of parent.children) {
        if (child.tagName === tag) sameCount += 1;
      }
      if (sameCount >= 2 && cur.querySelector('a[href]')) {
        return cur;
      }
      cur = parent;
    }
    return start.closest('article, li, .card, .post, div') || start;
  }

  window.__baglibPickerActive = false;

  document.addEventListener('mousemove', (e) => {
    if (!window.__baglibPickerActive) return;
    const container = findRepeatingContainer(e.target);
    if (container === lastTarget) return;
    clearHighlight();
    if (container) {
      lastTarget = container;
      lastOutline = container.style.outline || '';
      container.style.outline = '2px solid #d97706';
    }
  }, true);

  document.addEventListener('click', (e) => {
    if (!window.__baglibPickerActive) return;
    e.preventDefault();
    e.stopPropagation();
    const container = findRepeatingContainer(e.target);
    const link = container.querySelector('h1 a, h2 a, h3 a, h4 a, a[href]') || e.target.closest('a[href]');
    const heading = container.querySelector('h1, h2, h3, h4') || link;
    const config = {
      itemSelector: cssToken(container) || 'article',
      titleSelector: heading ? cssToken(heading) : 'a[href]',
      linkSelector: link ? cssToken(link) : 'a[href]',
      summarySelector: container.querySelector('p') ? 'p' : undefined,
      thumbnailSelector: container.querySelector('img') ? 'img' : undefined,
    };
    clearHighlight();
    window.__baglibPickerActive = false;
    console.log('${CONSOLE_PICK_PREFIX}' + JSON.stringify(config));
  }, true);
  return true;
})();`;

/**
 * In-page Shadow DOM floating selection popover (built via safe DOM APIs with zero innerHTML for Trusted Types compatibility).
 */
const BROWSER_SELECTION_SCRIPT = `(() => {
  if (window.__baglibSelectionInstalled) return;
  window.__baglibSelectionInstalled = true;

  const host = document.createElement('div');
  host.id = '__baglib_selection_host';
  host.style.cssText = 'position:fixed;z-index:2147483647;display:none;pointer-events:auto;';
  const shadow = host.attachShadow({ mode: 'open' });

  const box = document.createElement('div');
  box.style.cssText = 'display:flex;align-items:center;gap:6px;padding:6px 10px;border-radius:12px;background:#1e1b18;color:#f8f5f0;border:1px solid rgba(255,255,255,0.16);box-shadow:0 10px 25px rgba(0,0,0,0.35);font-family:system-ui,-apple-system,sans-serif;font-size:12px;';

  const colors = [
    { key: 'amber', hex: '#f59e0b' },
    { key: 'emerald', hex: '#10b981' },
    { key: 'sky', hex: '#38bdf8' },
    { key: 'rose', hex: '#f43f5e' },
  ];

  let activeText = '';

  function hidePopover() {
    host.style.display = 'none';
  }

  function emitAction(type, color) {
    if (!activeText) return;
    console.log('${CONSOLE_ACTION_PREFIX}' + JSON.stringify({
      type,
      text: activeText,
      color,
      url: window.location.href,
      title: document.title || '',
    }));
    try { window.getSelection()?.removeAllRanges(); } catch {}
    hidePopover();
  }

  for (const c of colors) {
    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.title = c.key;
    swatch.style.cssText = 'width:16px;height:16px;border-radius:999px;border:2px solid rgba(255,255,255,0.45);cursor:pointer;padding:0;background:' + c.hex;
    swatch.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
    swatch.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); emitAction('highlight', c.hex); });
    box.appendChild(swatch);
  }

  const sep = document.createElement('span');
  sep.style.cssText = 'width:1px;height:14px;background:rgba(255,255,255,0.2);';
  box.appendChild(sep);

  const quoteBtn = document.createElement('button');
  quoteBtn.type = 'button';
  quoteBtn.textContent = 'Quote';
  quoteBtn.style.cssText = 'background:transparent;color:#f8f5f0;border:none;cursor:pointer;font-weight:600;font-size:12px;padding:2px 6px;border-radius:6px;';
  quoteBtn.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
  quoteBtn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); emitAction('quote', '#f59e0b'); });
  box.appendChild(quoteBtn);

  const noteBtn = document.createElement('button');
  noteBtn.type = 'button';
  noteBtn.textContent = 'Note';
  noteBtn.style.cssText = 'background:#b45309;color:#fff;border:none;cursor:pointer;font-weight:700;font-size:12px;padding:3px 8px;border-radius:8px;';
  noteBtn.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
  noteBtn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); emitAction('note', '#b45309'); });
  box.appendChild(noteBtn);

  shadow.appendChild(box);
  document.documentElement.appendChild(host);

  function updatePopover() {
    if (window.__baglibPickerActive) { hidePopover(); return; }
    const sel = window.getSelection();
    const txt = sel ? sel.toString().trim() : '';
    if (!txt || txt.length < 2 || !sel.rangeCount) {
      hidePopover();
      return;
    }
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      hidePopover();
      return;
    }
    activeText = txt;
    const left = Math.max(8, Math.min(window.innerWidth - 230, rect.left + rect.width / 2 - 110));
    const top = Math.max(8, rect.top - 44);
    host.style.left = left + 'px';
    host.style.top = top + 'px';
    host.style.display = 'block';
  }

  document.addEventListener('mouseup', () => setTimeout(updatePopover, 15));
  document.addEventListener('keyup', () => setTimeout(updatePopover, 15));
  document.addEventListener('scroll', hidePopover, true);
})();`;

interface CachedBrowserEntry {
  cacheKey: string;
  view: WebContentsView;
  hostWindow: BrowserWindow;
  url: string;
  title: string;
  loading: boolean;
  ready: boolean;
  lastUsedAt: number;
}

export class FeedBrowserService {
  private pool = new Map<string, CachedBrowserEntry>();
  private activeKey: string | null = null;
  private bounds: FeedBrowserBounds = { x: 0, y: 0, width: 0, height: 0 };
  private isHidden = false;
  private pickerActive = false;
  private lastPickedSelector: SelectorConfig | null = null;

  private getWindow(): BrowserWindow | null {
    const focused = BrowserWindow.getFocusedWindow();
    if (focused && !focused.isDestroyed()) return focused;
    const all = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());
    return all[0] ?? null;
  }

  private sanitizeBounds(raw: FeedBrowserBounds): FeedBrowserBounds {
    const clamp = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.min(10000, Math.round(n))) : 0);
    return {
      x: clamp(raw.x),
      y: clamp(raw.y),
      width: clamp(raw.width),
      height: clamp(raw.height),
    };
  }

  private getActiveEntry(): CachedBrowserEntry | null {
    if (!this.activeKey) return null;
    const entry = this.pool.get(this.activeKey);
    if (!entry || entry.view.webContents.isDestroyed()) return null;
    return entry;
  }

  private hideAllViews(): void {
    for (const entry of this.pool.values()) {
      if (!entry.view.webContents.isDestroyed()) {
        entry.view.setBounds({ x: 0, y: 0, width: 0, height: 0 });
      }
    }
  }

  private applyBounds(): void {
    this.hideAllViews();
    const active = this.getActiveEntry();
    if (!active) return;
    // Keep view invisible until initial DOM finishes loading (prevents stale blank/old flashes)
    if (this.isHidden || !active.ready || this.bounds.width < 10 || this.bounds.height < 10) {
      return;
    }
    active.view.setBounds(this.bounds);
  }

  private evictIfNeeded(): void {
    if (this.pool.size < FEED_BROWSER_MAX_CACHED_VIEWS) return;
    let oldestKey: string | null = null;
    let oldestTime = Infinity;
    for (const [k, entry] of this.pool.entries()) {
      if (k === this.activeKey) continue;
      if (entry.lastUsedAt < oldestTime) {
        oldestTime = entry.lastUsedAt;
        oldestKey = k;
      }
    }
    if (oldestKey) {
      this.destroyEntry(oldestKey);
    }
  }

  private destroyEntry(key: string): void {
    const entry = this.pool.get(key);
    if (!entry) return;
    this.pool.delete(key);
    try {
      if (!entry.hostWindow.isDestroyed()) {
        entry.hostWindow.contentView.removeChildView(entry.view);
      }
      if (!entry.view.webContents.isDestroyed()) {
        entry.view.webContents.close();
      }
    } catch {
      // Safe cleanup
    }
  }

  private emitToRenderer(channel: string, payload: unknown): void {
    const win = this.getWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, payload);
    }
  }

  private createEntry(cacheKey: string, url: string, win: BrowserWindow): CachedBrowserEntry {
    this.evictIfNeeded();

    const view = new WebContentsView({
      webPreferences: {
        partition: FEED_PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
      },
    });

    const entry: CachedBrowserEntry = {
      cacheKey,
      view,
      hostWindow: win,
      url,
      title: '',
      loading: true,
      ready: false,
      lastUsedAt: Date.now(),
    };

    const wc = view.webContents;

    const injectEnhancements = () => {
      if (wc.isDestroyed()) return;
      void wc.executeJavaScript(COOKIE_AUTOCONSENT_SCRIPT).catch(() => {});
      void wc.executeJavaScript(BROWSER_SELECTION_SCRIPT).catch(() => {});
    };

    wc.on('did-start-loading', () => {
      entry.loading = true;
      this.emitToRenderer('feed:browser-state', this.getState());
    });

    wc.on('dom-ready', () => {
      entry.ready = true;
      entry.url = wc.getURL() || entry.url;
      entry.title = wc.getTitle() || entry.title;
      injectEnhancements();
      if (this.activeKey === cacheKey) {
        this.applyBounds();
        this.emitToRenderer('feed:browser-state', this.getState());
      }
    });

    wc.on('did-finish-load', () => {
      entry.loading = false;
      entry.ready = true;
      entry.url = wc.getURL() || entry.url;
      entry.title = wc.getTitle() || entry.title;
      injectEnhancements();
      if (this.activeKey === cacheKey) {
        this.applyBounds();
        this.emitToRenderer('feed:browser-state', this.getState());
      }
    });

    wc.on('did-fail-load', (_e, errorCode) => {
      if (errorCode === -3) return; // ERR_ABORTED
      entry.loading = false;
      entry.ready = true;
      if (this.activeKey === cacheKey) {
        this.applyBounds();
        this.emitToRenderer('feed:browser-state', this.getState());
      }
    });

    // Keep all normal left-click / target=_blank links strictly inside Baglib's Integrated Browser
    wc.setWindowOpenHandler(({ url: nextUrl }) => {
      if (isValidHttpUrl(nextUrl)) {
        void wc.loadURL(nextUrl);
      }
      return { action: 'deny' };
    });

    // Right-click context menu allows intentional Open in External Browser / Copy
    wc.on('context-menu', (_event, params) => {
      const targetUrl = params.linkURL && isValidHttpUrl(params.linkURL)
        ? params.linkURL
        : isValidHttpUrl(wc.getURL())
          ? wc.getURL()
          : '';
      const template: Electron.MenuItemConstructorOptions[] = [];
      if (params.selectionText) {
        template.push({ role: 'copy' });
      }
      if (targetUrl) {
        if (template.length > 0) template.push({ type: 'separator' });
        template.push({
          label: 'Open in External Browser / فتح في المتصفح الخارجي',
          click: () => {
            void shell.openExternal(targetUrl);
          },
        });
      }
      if (template.length > 0) {
        Menu.buildFromTemplate(template).popup({ window: win });
      }
    });

    wc.on('console-message', (_event, _level, message) => {
      if (message.startsWith(CONSOLE_PICK_PREFIX)) {
        try {
          const parsed = JSON.parse(message.slice(CONSOLE_PICK_PREFIX.length)) as SelectorConfig;
          if (parsed.itemSelector && parsed.titleSelector && parsed.linkSelector) {
            this.lastPickedSelector = parsed;
            this.pickerActive = false;
          }
        } catch {
          // Ignore malformed picker message
        }
        return;
      }

      if (message.startsWith(CONSOLE_ACTION_PREFIX)) {
        try {
          const action = JSON.parse(message.slice(CONSOLE_ACTION_PREFIX.length)) as FeedBrowserActionEvent;
          if (action && action.text && action.type) {
            this.emitToRenderer('feed:browser-action', action);
          }
        } catch {
          // Ignore malformed selection action
        }
      }
    });

    win.contentView.addChildView(view);
    this.pool.set(cacheKey, entry);
    void wc.loadURL(url);
    return entry;
  }

  public open(url: string, rawBounds?: FeedBrowserBounds, cacheKey?: string): FeedBrowserState {
    const win = this.getWindow();
    if (!win) return this.getState();

    const key = (cacheKey || url).trim();
    const isSwitching = this.activeKey !== key;
    if (isSwitching) {
      // Immediately clear previous view so stale pages are NEVER displayed under a new item!
      this.hideAllViews();
    }

    this.activeKey = key;
    if (rawBounds) {
      this.bounds = this.sanitizeBounds(rawBounds);
    }
    this.isHidden = false;

    let entry = this.pool.get(key);
    if (!entry || entry.view.webContents.isDestroyed()) {
      if (isValidHttpUrl(url)) {
        entry = this.createEntry(key, url, win);
      } else {
        return this.getState();
      }
    } else {
      entry.lastUsedAt = Date.now();
      // Refresh URL only if user navigated to a brand-new external URL on an unkeyed call
      if (!cacheKey && isValidHttpUrl(url) && entry.url !== url && entry.view.webContents.getURL() !== url) {
        entry.loading = true;
        entry.ready = false;
        entry.url = url;
        void entry.view.webContents.loadURL(url);
      }
    }

    this.applyBounds();
    return this.getState();
  }

  public setBounds(rawBounds: FeedBrowserBounds): FeedBrowserState {
    this.bounds = this.sanitizeBounds(rawBounds);
    this.applyBounds();
    return this.getState();
  }

  public setHidden(hidden: boolean): FeedBrowserState {
    this.isHidden = hidden;
    this.applyBounds();
    return this.getState();
  }

  public goBack(): FeedBrowserState {
    const active = this.getActiveEntry();
    if (active && active.view.webContents.navigationHistory.canGoBack()) {
      active.view.webContents.navigationHistory.goBack();
    }
    return this.getState();
  }

  public goForward(): FeedBrowserState {
    const active = this.getActiveEntry();
    if (active && active.view.webContents.navigationHistory.canGoForward()) {
      active.view.webContents.navigationHistory.goForward();
    }
    return this.getState();
  }

  public reload(): FeedBrowserState {
    const active = this.getActiveEntry();
    if (active) {
      active.loading = true;
      active.view.webContents.reload();
    }
    return this.getState();
  }

  public async setPickerMode(active: boolean): Promise<FeedBrowserState> {
    this.pickerActive = active;
    const entry = this.getActiveEntry();
    if (entry) {
      if (active) {
        this.lastPickedSelector = null;
        await entry.view.webContents.executeJavaScript(SELECTOR_PICKER_SCRIPT).catch(() => {});
        await entry.view.webContents.executeJavaScript('window.__baglibPickerActive = true;').catch(() => {});
      } else {
        await entry.view.webContents.executeJavaScript('window.__baglibPickerActive = false;').catch(() => {});
      }
    }
    return this.getState();
  }

  public consumePickedSelector(): SelectorConfig | null {
    const picked = this.lastPickedSelector;
    this.lastPickedSelector = null;
    return picked;
  }

  public async extractCurrentPageText(): Promise<string> {
    const entry = this.getActiveEntry();
    if (!entry) return '';
    try {
      const sel = await entry.view.webContents.executeJavaScript('window.getSelection()?.toString() || ""');
      return typeof sel === 'string' ? sel.trim() : '';
    } catch {
      return '';
    }
  }

  public async getMediaTimestamp(): Promise<number | null> {
    const entry = this.getActiveEntry();
    if (!entry) return null;
    try {
      const sec = await entry.view.webContents.executeJavaScript(
        '(() => { const v = document.querySelector("video"); return v && Number.isFinite(v.currentTime) ? Math.floor(v.currentTime) : null; })()',
      );
      return typeof sec === 'number' && Number.isFinite(sec) ? sec : null;
    } catch {
      return null;
    }
  }

  public async seekMedia(seconds: number): Promise<boolean> {
    const entry = this.getActiveEntry();
    if (!entry || !Number.isFinite(seconds) || seconds < 0) return false;
    try {
      const ok = await entry.view.webContents.executeJavaScript(
        `(() => { const v = document.querySelector("video"); if (!v) return false; v.currentTime = ${Math.floor(seconds)}; v.play?.().catch(() => {}); return true; })()`,
      );
      return Boolean(ok);
    } catch {
      return false;
    }
  }

  public getState(): FeedBrowserState {
    const active = this.getActiveEntry();
    if (!active) {
      return {
        attached: false,
        loading: false,
        url: '',
        title: '',
        canGoBack: false,
        canGoForward: false,
        pickerActive: false,
      };
    }

    const wc = active.view.webContents;
    return {
      attached: true,
      loading: active.loading || wc.isLoading(),
      url: wc.getURL() || active.url || '',
      title: wc.getTitle() || active.title || '',
      canGoBack: wc.navigationHistory.canGoBack(),
      canGoForward: wc.navigationHistory.canGoForward(),
      pickerActive: this.pickerActive,
      cacheKey: active.cacheKey,
    };
  }

  public close(): void {
    this.pickerActive = false;
    this.lastPickedSelector = null;
    this.activeKey = null;
    for (const key of [...this.pool.keys()]) {
      this.destroyEntry(key);
    }
  }
}

let singletonBrowser: FeedBrowserService | null = null;
export function getFeedBrowserService(): FeedBrowserService {
  if (!singletonBrowser) {
    singletonBrowser = new FeedBrowserService();
  }
  return singletonBrowser;
}
