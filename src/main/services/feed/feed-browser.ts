import { BrowserWindow, WebContentsView } from 'electron';
import {
  FEED_PARTITION,
  isValidHttpUrl,
  type FeedBrowserBounds,
  type FeedBrowserState,
  type SelectorConfig,
} from '../../../shared/feed';

const CONSOLE_PICK_PREFIX = '__BAGLIB_SELECTOR_PICK__:';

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

export class FeedBrowserService {
  private view: WebContentsView | null = null;
  private hostWindow: BrowserWindow | null = null;
  private bounds: FeedBrowserBounds = { x: 0, y: 0, width: 0, height: 0 };
  private isLoading = false;
  private isHidden = false;
  private pickerActive = false;
  private lastPickedSelector: SelectorConfig | null = null;

  private getWindow(): BrowserWindow | null {
    if (this.hostWindow && !this.hostWindow.isDestroyed()) return this.hostWindow;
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

  private applyBounds(): void {
    if (!this.view) return;
    if (this.isHidden || this.bounds.width < 10 || this.bounds.height < 10) {
      this.view.setBounds({ x: 0, y: 0, width: 0, height: 0 });
      return;
    }
    this.view.setBounds(this.bounds);
  }

  private ensureView(win: BrowserWindow): WebContentsView {
    if (this.view && !this.view.webContents.isDestroyed()) {
      return this.view;
    }

    const view = new WebContentsView({
      webPreferences: {
        partition: FEED_PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
      },
    });

    const wc = view.webContents;
    wc.on('did-start-loading', () => {
      this.isLoading = true;
    });
    wc.on('did-stop-loading', () => {
      this.isLoading = false;
    });
    wc.on('did-fail-load', () => {
      this.isLoading = false;
    });
    wc.setWindowOpenHandler(({ url }) => {
      if (isValidHttpUrl(url)) {
        void wc.loadURL(url);
      }
      return { action: 'deny' };
    });
    wc.on('console-message', (_event, _level, message) => {
      if (!message.startsWith(CONSOLE_PICK_PREFIX)) return;
      try {
        const json = message.slice(CONSOLE_PICK_PREFIX.length);
        const parsed = JSON.parse(json) as SelectorConfig;
        if (parsed.itemSelector && parsed.titleSelector && parsed.linkSelector) {
          this.lastPickedSelector = parsed;
          this.pickerActive = false;
        }
      } catch {
        // Ignore malformed picker messages
      }
    });

    this.hostWindow = win;
    this.view = view;
    win.contentView.addChildView(view);
    return view;
  }

  public open(url: string, rawBounds?: FeedBrowserBounds): FeedBrowserState {
    const win = this.getWindow();
    if (!win) return this.getState();

    const view = this.ensureView(win);
    if (rawBounds) {
      this.bounds = this.sanitizeBounds(rawBounds);
    }
    this.isHidden = false;
    this.applyBounds();

    if (isValidHttpUrl(url)) {
      const current = view.webContents.getURL();
      if (current !== url) {
        void view.webContents.loadURL(url);
      }
    }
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
    if (this.view && !this.view.webContents.isDestroyed() && this.view.webContents.navigationHistory.canGoBack()) {
      this.view.webContents.navigationHistory.goBack();
    }
    return this.getState();
  }

  public goForward(): FeedBrowserState {
    if (this.view && !this.view.webContents.isDestroyed() && this.view.webContents.navigationHistory.canGoForward()) {
      this.view.webContents.navigationHistory.goForward();
    }
    return this.getState();
  }

  public reload(): FeedBrowserState {
    if (this.view && !this.view.webContents.isDestroyed()) {
      this.view.webContents.reload();
    }
    return this.getState();
  }

  public async setPickerMode(active: boolean): Promise<FeedBrowserState> {
    this.pickerActive = active;
    if (this.view && !this.view.webContents.isDestroyed()) {
      if (active) {
        this.lastPickedSelector = null;
        await this.view.webContents.executeJavaScript(SELECTOR_PICKER_SCRIPT).catch(() => {});
        await this.view.webContents.executeJavaScript('window.__baglibPickerActive = true;').catch(() => {});
      } else {
        await this.view.webContents.executeJavaScript('window.__baglibPickerActive = false;').catch(() => {});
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
    if (!this.view || this.view.webContents.isDestroyed()) return '';
    try {
      const sel = await this.view.webContents.executeJavaScript('window.getSelection()?.toString() || ""');
      return typeof sel === 'string' ? sel.trim() : '';
    } catch {
      return '';
    }
  }

  public getState(): FeedBrowserState {
    if (!this.view || this.view.webContents.isDestroyed()) {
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

    const wc = this.view.webContents;
    return {
      attached: true,
      loading: this.isLoading,
      url: wc.getURL() || '',
      title: wc.getTitle() || '',
      canGoBack: wc.navigationHistory.canGoBack(),
      canGoForward: wc.navigationHistory.canGoForward(),
      pickerActive: this.pickerActive,
    };
  }

  public close(): void {
    this.pickerActive = false;
    this.lastPickedSelector = null;
    if (this.view) {
      try {
        if (this.hostWindow && !this.hostWindow.isDestroyed()) {
          this.hostWindow.contentView.removeChildView(this.view);
        }
        if (!this.view.webContents.isDestroyed()) {
          this.view.webContents.close();
        }
      } catch {
        // Safe teardown
      }
      this.view = null;
    }
    this.hostWindow = null;
  }
}

let singletonBrowser: FeedBrowserService | null = null;
export function getFeedBrowserService(): FeedBrowserService {
  if (!singletonBrowser) {
    singletonBrowser = new FeedBrowserService();
  }
  return singletonBrowser;
}
