import { BrowserWindow, Menu, session, shell, WebContentsView, type WebContents } from 'electron';
import { translations } from '../../../renderer/translations';
import {
  FEED_CLEAN_PARTITION,
  FEED_PARTITION,
  isValidHttpUrl,
  type FeedBrowserActionEvent,
  type FeedBrowserBounds,
  type FeedBrowserState,
  type SelectorConfig,
} from '../../../shared/feed';
import { BrowserExtensionLoader, ensureFeedExtensionsReady, waitAtMost } from '../browser/extension-loader';
import { COOKIE_AUTOCONSENT_SCRIPT } from './cookie-autoconsent';

const CONSOLE_PICK_PREFIX = '__BAGLIB_SELECTOR_PICK__:';
const CONSOLE_ACTION_PREFIX = '__BAGLIB_BROWSER_ACTION__:';
export const FEED_BROWSER_MAX_CACHED_VIEWS = 3;
const SITE_VIEW = 'add-material:site';

/** Words the in-page tools show, in BagLib's language (the page itself cannot reach BagLib's translations). */
interface BrowserWords {
  note: string; quote: string; copy: string; back: string; highlight: string; saveNote: string; saveQuote: string;
  notePlaceholder: string; quotePlaceholder: string; pickerCount: string; dir: 'rtl' | 'ltr';
}

function browserWords(lang: 'ar' | 'en'): BrowserWords {
  const t = translations[lang];
  return {
    note: t.feedSelNote, quote: t.feedSelQuote, copy: t.feedSelCopy, back: t.feedSelBack, highlight: t.feedSelHighlight,
    saveNote: t.feedSelSaveNote, saveQuote: t.feedSelSaveQuote, notePlaceholder: t.feedSelNotePlaceholder,
    quotePlaceholder: t.feedSelQuotePlaceholder, pickerCount: t.feedPickerCount, dir: lang === 'ar' ? 'rtl' : 'ltr',
  };
}

const selectorPickerScript = (words: BrowserWords) => `(() => {
  const __w = ${JSON.stringify(words)};
  if (window.__baglibPickerInstalled) return true;
  window.__baglibPickerInstalled = true;
  let lastMarked = [];

  const countPill = document.createElement('div');
  countPill.id = '__baglib_picker_pill';
  countPill.style.cssText = 'position:fixed;z-index:2147483647;display:none;pointer-events:none;background:#b45309;color:#fff;font:700 11px system-ui,sans-serif;padding:3px 8px;border-radius:999px;box-shadow:0 4px 12px rgba(0,0,0,0.3);';
  if (document.documentElement) document.documentElement.appendChild(countPill);

  function clearHighlight() {
    for (const item of lastMarked) {
      try { item.el.style.outline = item.outline; } catch {}
    }
    lastMarked = [];
    countPill.style.display = 'none';
  }

  function cleanClasses(el) {
    if (!el || typeof el.className !== 'string') return [];
    return el.className
      .trim()
      .split(/\\s+/)
      .filter((c) =>
        c &&
        c.length >= 2 &&
        !/^[0-9]/.test(c) &&
        !/[:\\[\\]/!]/.test(c) &&
        !/(active|selected|hover|focus|first|last|featured|current|open|closed|\\d{3,})/i.test(c)
      );
  }

  function buildSharedItemSelector(container) {
    const parent = container.parentElement;
    if (!parent) return container.tagName.toLowerCase();
    const tag = container.tagName.toLowerCase();
    const sameTagSiblings = [...parent.children].filter((c) => c.tagName === container.tagName && c.querySelector('a[href]'));
    if (sameTagSiblings.length >= 2) {
      let common = cleanClasses(container);
      for (const sib of sameTagSiblings) {
        const sibSet = new Set(cleanClasses(sib));
        common = common.filter((cls) => sibSet.has(cls));
      }
      if (common.length > 0) {
        const candidate = tag + '.' + common.slice(0, 2).join('.');
        try {
          if (document.querySelectorAll(candidate).length >= 2) return candidate;
        } catch {}
      }
      const parentClasses = cleanClasses(parent);
      if (parentClasses.length > 0) {
        const scoped = parent.tagName.toLowerCase() + '.' + parentClasses[0] + ' > ' + tag;
        try {
          if (document.querySelectorAll(scoped).length >= 2) return scoped;
        } catch {}
      }
    }
    return tag === 'article' ? 'article' : (parent.tagName.toLowerCase() + ' > ' + tag);
  }

  function findRepeatingContainer(start) {
    let cur = start && start.nodeType === 1 ? start : null;
    while (cur && cur.parentElement && cur.tagName.toLowerCase() !== 'body') {
      const parent = cur.parentElement;
      const hrefs = new Set();
      let withLinks = 0;
      for (const child of parent.children) {
        if (child.tagName === cur.tagName) {
          const a = child.querySelector('a[href]');
          if (a && a.getAttribute('href')) {
            withLinks += 1;
            hrefs.add(a.href || a.getAttribute('href'));
          }
        }
      }
      if (withLinks >= 2 && hrefs.size >= 2) {
        return cur;
      }
      cur = parent;
    }
    return start.closest?.('article, li, .card, .post, section > div') || start;
  }

  window.__baglibPickerActive = false;

  document.addEventListener('mousemove', (e) => {
    if (!window.__baglibPickerActive) return;
    const container = findRepeatingContainer(e.target);
    if (!container) return;
    const selector = buildSharedItemSelector(container);
    let matches = [];
    try {
      matches = [...document.querySelectorAll(selector)].filter((m) => m.querySelector('a[href]'));
    } catch {
      matches = [container];
    }
    if (matches.length === 0) matches = [container];

    clearHighlight();
    for (const el of matches.slice(0, 40)) {
      lastMarked.push({ el, outline: el.style.outline || '' });
      el.style.outline = '2px solid #d97706';
    }
    const rect = container.getBoundingClientRect();
    countPill.textContent = __w.pickerCount.replace('{count}', String(matches.length));
    countPill.style.left = Math.max(8, Math.min(window.innerWidth - 110, rect.left)) + 'px';
    countPill.style.top = Math.max(8, rect.top - 24) + 'px';
    countPill.style.display = 'block';
  }, true);

  document.addEventListener('click', (e) => {
    if (!window.__baglibPickerActive) return;
    e.preventDefault();
    e.stopPropagation();
    const container = findRepeatingContainer(e.target);
    const selector = buildSharedItemSelector(container);
    const config = {
      itemSelector: selector || 'article',
      titleSelector: 'h1, h2, h3, h4, a[href]',
      linkSelector: 'a[href]',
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
 * In-page Shadow DOM floating mini-bar matching Baglib's PDF/EPUB ZenSelectionMenu UX
 * (built strictly via safe DOM APIs with zero innerHTML for Trusted Types compatibility).
 */
const browserSelectionScript = (words: BrowserWords) => `(() => {
  const __w = ${JSON.stringify(words)};
  if (window.__baglibSelectionInstalled) return;
  window.__baglibSelectionInstalled = true;

  const host = document.createElement('div');
  host.id = '__baglib_selection_host';
  host.style.cssText = 'position:fixed;z-index:2147483647;display:none;pointer-events:auto;';
  const shadow = host.attachShadow({ mode: 'open' });

  const box = document.createElement('div');
  box.style.cssText = 'display:flex;flex-direction:column;gap:8px;padding:8px 10px;border-radius:14px;background:#1e1b18;color:#f8f5f0;border:1px solid rgba(255,255,255,0.16);box-shadow:0 12px 28px rgba(0,0,0,0.42);font-family:system-ui,-apple-system,sans-serif;font-size:12px;max-width:300px;';
  box.dir = __w.dir;

  const toolbarRow = document.createElement('div');
  toolbarRow.style.cssText = 'display:flex;align-items:center;gap:6px;';

  const colors = [
    { key: 'amber', hex: '#f59e0b' },
    { key: 'emerald', hex: '#10b981' },
    { key: 'rose', hex: '#f43f5e' },
    { key: 'sky', hex: '#0ea5e9' },
    { key: 'violet', hex: '#8b5cf6' },
  ];

  let activeText = '';
  let composing = false;

  const composerBox = document.createElement('div');
  composerBox.style.cssText = 'display:none;flex-direction:column;gap:6px;width:268px;';

  const previewLine = document.createElement('div');
  previewLine.style.cssText = 'font-size:11px;opacity:0.75;border-inline-start:2px solid #f59e0b;padding-inline-start:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';

  const noteInput = document.createElement('textarea');
  noteInput.rows = 2;
  noteInput.style.cssText = 'width:100%;box-sizing:border-box;border-radius:8px;border:1px solid rgba(255,255,255,0.22);background:#12100e;color:#f8f5f0;padding:6px 8px;font:inherit;font-size:12px;resize:none;outline:none;';

  const composerActions = document.createElement('div');
  composerActions.style.cssText = 'display:flex;justify-content:flex-end;gap:6px;';

  const cancelComposerBtn = document.createElement('button');
  cancelComposerBtn.type = 'button';
  cancelComposerBtn.textContent = __w.back;
  cancelComposerBtn.style.cssText = 'background:transparent;color:#d6d3d1;border:1px solid rgba(255,255,255,0.18);cursor:pointer;font-size:11px;padding:3px 8px;border-radius:7px;';

  const saveComposerBtn = document.createElement('button');
  saveComposerBtn.type = 'button';
  saveComposerBtn.textContent = __w.saveNote;
  saveComposerBtn.style.cssText = 'background:#b45309;color:#fff;border:none;cursor:pointer;font-weight:700;font-size:11px;padding:4px 10px;border-radius:7px;';

  let composerKind = 'note';

  function resetViews() {
    composing = false;
    toolbarRow.style.display = 'flex';
    composerBox.style.display = 'none';
    noteInput.value = '';
  }

  function hidePopover() {
    resetViews();
    host.style.display = 'none';
  }

  function emitAction(type, color, noteContent) {
    if (!activeText) return;
    console.log('${CONSOLE_ACTION_PREFIX}' + JSON.stringify({
      type,
      text: activeText,
      noteContent: noteContent || undefined,
      color,
      url: window.location.href,
      title: document.title || '',
    }));
    try { window.getSelection()?.removeAllRanges(); } catch {}
    hidePopover();
  }

  function openComposer(kind) {
    composerKind = kind;
    composing = true;
    toolbarRow.style.display = 'none';
    composerBox.style.display = 'flex';
    previewLine.textContent = activeText;
    noteInput.placeholder = kind === 'quote' ? __w.quotePlaceholder : __w.notePlaceholder;
    saveComposerBtn.textContent = kind === 'quote' ? __w.saveQuote : __w.saveNote;
    noteInput.focus();
  }

  for (const c of colors) {
    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.title = __w.highlight;
    swatch.style.cssText = 'width:15px;height:15px;border-radius:999px;border:2px solid rgba(255,255,255,0.45);cursor:pointer;padding:0;background:' + c.hex;
    swatch.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
    swatch.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); emitAction('highlight', c.hex); });
    toolbarRow.appendChild(swatch);
  }

  const sep = document.createElement('span');
  sep.style.cssText = 'width:1px;height:14px;background:rgba(255,255,255,0.2);margin:0 2px;';
  toolbarRow.appendChild(sep);

  const noteBtn = document.createElement('button');
  noteBtn.type = 'button';
  noteBtn.textContent = __w.note;
  noteBtn.style.cssText = 'background:#b45309;color:#fff;border:none;cursor:pointer;font-weight:700;font-size:11px;padding:3px 8px;border-radius:8px;';
  noteBtn.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
  noteBtn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openComposer('note'); });
  toolbarRow.appendChild(noteBtn);

  const quoteBtn = document.createElement('button');
  quoteBtn.type = 'button';
  quoteBtn.textContent = __w.quote;
  quoteBtn.style.cssText = 'background:transparent;color:#f8f5f0;border:1px solid rgba(255,255,255,0.2);cursor:pointer;font-weight:600;font-size:11px;padding:3px 7px;border-radius:8px;';
  quoteBtn.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
  quoteBtn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openComposer('quote'); });
  toolbarRow.appendChild(quoteBtn);

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.textContent = __w.copy;
  copyBtn.style.cssText = 'background:transparent;color:#d6d3d1;border:none;cursor:pointer;font-size:11px;padding:3px 6px;border-radius:6px;';
  copyBtn.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
  copyBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (activeText) navigator.clipboard?.writeText?.(activeText).catch(() => {});
    hidePopover();
  });
  toolbarRow.appendChild(copyBtn);

  cancelComposerBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    resetViews();
  });
  saveComposerBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const val = noteInput.value.trim();
    if (composerKind === 'note' && !val) return;
    emitAction(composerKind, '#f59e0b', val);
  });
  noteInput.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      const val = noteInput.value.trim();
      if (composerKind === 'note' && !val) return;
      emitAction(composerKind, '#f59e0b', val);
    }
  });

  composerActions.appendChild(cancelComposerBtn);
  composerActions.appendChild(saveComposerBtn);
  composerBox.appendChild(previewLine);
  composerBox.appendChild(noteInput);
  composerBox.appendChild(composerActions);

  box.appendChild(toolbarRow);
  box.appendChild(composerBox);
  shadow.appendChild(box);
  document.documentElement.appendChild(host);

  function updatePopover() {
    if (window.__baglibPickerActive) { hidePopover(); return; }
    if (composing) return;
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
    const left = Math.max(8, Math.min(window.innerWidth - 310, rect.left + rect.width / 2 - 140));
    const top = rect.bottom + 12 > window.innerHeight - 60 ? Math.max(8, rect.top - 48) : Math.max(8, rect.bottom + 10);
    host.style.left = left + 'px';
    host.style.top = top + 'px';
    host.style.display = 'block';
  }

  document.addEventListener('mouseup', () => setTimeout(updatePopover, 15));
  document.addEventListener('keyup', () => setTimeout(updatePopover, 15));
  // KEY-619: pages that scroll on their own (lazy ads, sticky headers) used to hide the bar at once; it now follows
  // the selection instead, and hides only when the selection is gone.
  let scrollFrame = 0;
  document.addEventListener('scroll', () => {
    if (composing || scrollFrame) return;
    scrollFrame = requestAnimationFrame(() => { scrollFrame = 0; updatePopover(); });
  }, true);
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
  readyTimer?: ReturnType<typeof setTimeout> | null;
  /** The automatic second try for a page that came up blank or failed was used (one per opened article). */
  autoRetried?: boolean;
}

/** True when a loaded page shows nothing: no text, picture, video or frame (a white page). */
const BLANK_PAGE_PROBE =
  "(() => { const b = document.body; if (!b) return true; if ((b.innerText || '').trim().length > 40) return false; return !document.querySelector('img, picture, video, canvas, iframe, svg, embed, object'); })()";

/** The extension id in a chrome-extension:// address, or null. */
function extensionIdOf(url: string): string | null {
  return /^chrome-extension:\/\/([a-p]{32})\//u.exec(url)?.[1] ?? null;
}

/**
 * A page counts as opened by the user when it is asked for from one of the extension's own windows that the user is
 * using (its toolbar popup or one of its pages). A page asked for from the background, with no such window in front,
 * is the extension acting on its own.
 */
function isOpenedByUser(url: string): boolean {
  const id = extensionIdOf(url);
  const focused = BrowserWindow.getFocusedWindow();
  if (!id || !focused || focused.isDestroyed() || focused.webContents.isDestroyed()) return false;
  return extensionIdOf(focused.webContents.getURL()) === id;
}

async function announceExtensionPage(url: string): Promise<void> {
  const id = extensionIdOf(url);
  if (!id) return;
  try {
    const feedSession = session.fromPartition(FEED_PARTITION);
    const extension = feedSession.extensions?.getExtension?.(id) ?? null;
    const name = extension?.name || id;
    const version = extension?.version || '';
    const { notificationService, notificationLanguage } = await import('../../ipc/notifications');
    const words = translations[notificationLanguage()];
    notificationService.publish({
      key: `extension-page:${id}:${version}`,
      kind: 'extension',
      target: 'extensions',
      title: words.extensionPageNotifyTitle.replace('{name}', name),
      body: words.extensionPageNotifyBody,
    });
  } catch (error) {
    console.warn('[baglib:feed-browser] Could not announce an extension page:', error);
  }
}

export class FeedBrowserService {
  private pool = new Map<string, CachedBrowserEntry>();
  private activeKey: string | null = null;
  private bounds: FeedBrowserBounds = { x: 0, y: 0, width: 0, height: 0 };
  private isHidden = false;
  private pickerActive = false;
  private lastPickedSelector: SelectorConfig | null = null;
  private lang: 'ar' | 'en' = 'ar';

  /** BagLib's language, for the words BagLib adds inside pages (selection bar, picker, right-click menu). */
  public setLanguage(lang: 'ar' | 'en'): void {
    this.lang = lang;
  }

  constructor() {
    BrowserExtensionLoader.getInstance().setTabBridge({
      getHostWindow: () => this.getWindow(),
      createTab: async (details) => {
        const win = this.getWindow();
        if (!win) throw new Error('no-host-window');
        const rawUrl = typeof details?.url === 'string' ? details.url : '';
        if (rawUrl.startsWith('chrome-extension://') && !isOpenedByUser(rawUrl)) {
          // An extension opening a page of its own by itself (a welcome or "what's new" page after it was installed
          // or updated) must not take over the screen with a window. Say so quietly in BagLib's notifications;
          // its pages stay one click away in Settings → Extensions (KEY-586).
          await announceExtensionPage(rawUrl);
          throw new Error('extension-page-not-opened');
        }
        if (rawUrl.startsWith('chrome-extension://')) {
          const extWin = new BrowserWindow({
            width: 960,
            height: 680,
            parent: win,
            title: 'Extension',
            autoHideMenuBar: true,
            webPreferences: {
              partition: FEED_PARTITION,
              contextIsolation: true,
              nodeIntegration: false,
              sandbox: true,
            },
          });
          const extWc = extWin.webContents;
          const extLoader = BrowserExtensionLoader.getInstance();
          extLoader.registerBrowserTab(extWc, extWin);
          extWin.once('closed', () => {
            extLoader.unregisterBrowserTab(extWc);
          });
          void extWin.loadURL(rawUrl);
          return [extWc, extWin];
        }
        const targetUrl = isValidHttpUrl(rawUrl) ? rawUrl : 'about:blank';
        const key = `ext-tab:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`;
        const entry = this.createEntry(key, targetUrl, win, false);
        this.activeKey = key;
        this.applyBounds();
        this.emitToRenderer('feed:browser-state', this.getState());
        return [entry.view.webContents, win];
      },
      selectTab: (tab) => {
        for (const [k, entry] of this.pool.entries()) {
          if (entry.view.webContents === tab) {
            this.activeKey = k;
            entry.lastUsedAt = Date.now();
            this.applyBounds();
            this.emitToRenderer('feed:browser-state', this.getState());
            break;
          }
        }
      },
      removeTab: (tab) => {
        for (const [k, entry] of this.pool.entries()) {
          if (entry.view.webContents === tab) {
            this.destroyEntry(k);
            if (this.activeKey === k) {
              this.activeKey = null;
              this.emitToRenderer('feed:browser-state', this.getState());
            }
            break;
          }
        }
      },
    });
  }

  /** The BagLib window that last asked to show the browser; set from the IPC sender. */
  private hostWindow: BrowserWindow | null = null;

  /**
   * The window the browser lives in. Extensions open windows of their own (welcome pages, options, popups), so
   * "the focused window" or "the first window" can be one of those, and the article would then be drawn into it
   * while BagLib's window stays blank. Prefer the window that asked; otherwise only a window showing BagLib.
   */
  private getWindow(): BrowserWindow | null {
    if (this.hostWindow && !this.hostWindow.isDestroyed()) return this.hostWindow;
    const isAppWindow = (w: BrowserWindow | null): w is BrowserWindow => {
      if (!w || w.isDestroyed() || w.webContents.isDestroyed()) return false;
      const url = w.webContents.getURL();
      return !url.startsWith('chrome-extension://') && !url.startsWith('devtools://');
    };
    const focused = BrowserWindow.getFocusedWindow();
    if (isAppWindow(focused)) return focused;
    return BrowserWindow.getAllWindows().find(isAppWindow) ?? null;
  }

  /** Records the BagLib window that sent a browser request, so views and state go to it. */
  public useHostWindow(win: BrowserWindow | null | undefined): void {
    if (win && !win.isDestroyed()) this.hostWindow = win;
  }

  /** Moves a cached view to the window now showing the browser (a feed tab can move to another window). */
  private moveToWindow(entry: CachedBrowserEntry, win: BrowserWindow): void {
    if (entry.hostWindow === win || entry.view.webContents.isDestroyed()) return;
    try {
      if (!entry.hostWindow.isDestroyed()) entry.hostWindow.contentView.removeChildView(entry.view);
    } catch {
      // The old window is closing
    }
    win.contentView.addChildView(entry.view);
    entry.hostWindow = win;
    const extLoader = BrowserExtensionLoader.getInstance();
    extLoader.unregisterBrowserTab(entry.view.webContents);
    extLoader.registerBrowserTab(entry.view.webContents, win);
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
    if (entry.readyTimer) {
      clearTimeout(entry.readyTimer);
      entry.readyTimer = null;
    }
    this.pool.delete(key);
    try {
      if (!entry.view.webContents.isDestroyed()) {
        BrowserExtensionLoader.getInstance().unregisterBrowserTab(entry.view.webContents);
      }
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

  private createEntry(cacheKey: string, url: string, win: BrowserWindow, bypassExtensions = false): CachedBrowserEntry {
    this.evictIfNeeded();

    const view = new WebContentsView({
      webPreferences: {
        partition: bypassExtensions ? FEED_CLEAN_PARTITION : FEED_PARTITION,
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

    const armReadyFailsafe = () => {
      if (entry.readyTimer) clearTimeout(entry.readyTimer);
      entry.readyTimer = setTimeout(() => {
        entry.readyTimer = null;
        if (wc.isDestroyed()) return;
        entry.ready = true;
        entry.loading = false;
        if (this.activeKey === cacheKey) {
          this.applyBounds();
          this.emitToRenderer('feed:browser-state', this.getState());
        }
      }, 2500);
    };

    const injectEnhancementsOnce = () => {
      if (wc.isDestroyed()) return;
      void wc.executeJavaScript(COOKIE_AUTOCONSENT_SCRIPT).catch(() => {});
      void wc.executeJavaScript(browserSelectionScript(browserWords(this.lang))).catch(() => {});
    };

    wc.on('did-start-loading', () => {
      entry.loading = true;
      armReadyFailsafe();
      this.emitToRenderer('feed:browser-state', this.getState());
    });

    wc.on('did-navigate', (_ev, navUrl) => {
      entry.url = navUrl || entry.url;
      entry.ready = true;
      if (this.activeKey === cacheKey) {
        this.applyBounds();
        this.emitToRenderer('feed:browser-state', this.getState());
      }
    });

    wc.on('dom-ready', () => {
      if (entry.readyTimer) {
        clearTimeout(entry.readyTimer);
        entry.readyTimer = null;
      }
      entry.ready = true;
      entry.loading = false;
      entry.url = wc.getURL() || entry.url;
      entry.title = wc.getTitle() || entry.title;
      injectEnhancementsOnce();
      if (this.activeKey === cacheKey) {
        this.applyBounds();
        this.emitToRenderer('feed:browser-state', this.getState());
      }
    });

    // Some sites come up white on the first load (the page's scripts ran before the content blocker and the site's
    // cookies were in place) and load fine the second time. Try once more by itself, without waiting for the reader.
    const retryOnce = (why: string) => {
      if (entry.autoRetried || wc.isDestroyed()) return;
      entry.autoRetried = true;
      console.warn(`[baglib:feed-browser] ${why}; loading it once more: ${entry.url}`);
      wc.reloadIgnoringCache();
    };

    wc.on('did-finish-load', () => {
      if (entry.readyTimer) {
        clearTimeout(entry.readyTimer);
        entry.readyTimer = null;
      }
      entry.loading = false;
      entry.ready = true;
      entry.url = wc.getURL() || entry.url;
      entry.title = wc.getTitle() || entry.title;
      if (this.activeKey === cacheKey) {
        this.applyBounds();
        this.emitToRenderer('feed:browser-state', this.getState());
      }
      if (!entry.autoRetried) {
        setTimeout(() => {
          if (wc.isDestroyed() || entry.autoRetried || wc.isLoading()) return;
          void wc
            .executeJavaScript(BLANK_PAGE_PROBE, true)
            .then((blank) => {
              if (blank === true) retryOnce('The page came up blank');
            })
            .catch(() => {});
        }, 2500);
      }
    });

    wc.on('did-fail-load', (_e, errorCode, _desc, _url, isMainFrame) => {
      if (errorCode === -3) return; // ERR_ABORTED
      if (isMainFrame && !entry.autoRetried) {
        setTimeout(() => retryOnce(`The page failed to load (${errorCode})`), 800);
      }
      if (entry.readyTimer) {
        clearTimeout(entry.readyTimer);
        entry.readyTimer = null;
      }
      entry.loading = false;
      entry.ready = true;
      if (this.activeKey === cacheKey) {
        this.applyBounds();
        this.emitToRenderer('feed:browser-state', this.getState());
      }
    });

    // Freeze log (KEY-585): a page that stops answering is named in the terminal.
    wc.on('unresponsive', () => console.warn(`[baglib:freeze] A page in the built-in browser stopped responding: ${entry.url}`));
    wc.on('render-process-gone', (_e, details) =>
      console.error(`[baglib:feed-browser] A page in the built-in browser crashed (${details.reason}): ${entry.url}`),
    );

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
          label: translations[this.lang].feedOpenInExternalBrowser,
          click: () => {
            void shell.openExternal(targetUrl);
          },
        });
      }
      const extItems = BrowserExtensionLoader.getInstance().getContextMenuItems(wc, params);
      if (extItems.length > 0) {
        if (template.length > 0) template.push({ type: 'separator' });
        for (const item of extItems) {
          template.push(item as unknown as Electron.MenuItemConstructorOptions);
        }
      }
      if (template.length > 0) {
        Menu.buildFromTemplate(template).popup({ window: win });
      }
    });

    wc.on('console-message', (event) => {
      const message = typeof event?.message === 'string' ? event.message : '';
      if (!message) return;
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
    if (!bypassExtensions) {
      const extLoader = BrowserExtensionLoader.getInstance();
      extLoader.registerBrowserTab(wc, win);
      extLoader.selectBrowserTab(wc);
    }
    void wc.loadURL(url);
    return entry;
  }

  public async open(
    url: string,
    rawBounds?: FeedBrowserBounds,
    cacheKey?: string,
    bypassExtensions = false,
  ): Promise<FeedBrowserState> {
    if (!bypassExtensions) {
      // Usually already started at launch; a cold start waits at most 2.5 s so the page never sits white for long.
      await waitAtMost(ensureFeedExtensionsReady(), 2500);
    }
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
        entry = this.createEntry(key, url, win, bypassExtensions);
      } else {
        return this.getState();
      }
    } else {
      entry.lastUsedAt = Date.now();
      this.moveToWindow(entry, win);
      if (!bypassExtensions) {
        BrowserExtensionLoader.getInstance().selectBrowserTab(entry.view.webContents);
      }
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

  /** The place of the open site; null while something of BagLib is over it. */
  public setSiteBounds(bounds: FeedBrowserBounds | null): FeedBrowserState {
    if (!this.beforeSite) return this.getState();
    if (bounds) this.bounds = this.sanitizeBounds(bounds);
    this.isHidden = !bounds;
    this.applyBounds();
    return this.getState();
  }

  public setBounds(rawBounds: FeedBrowserBounds): FeedBrowserState {
    // The Feed under an open site only remembers its own place.
    if (this.beforeSite) { this.beforeSite.bounds = this.sanitizeBounds(rawBounds); return this.getState(); }
    this.bounds = this.sanitizeBounds(rawBounds);
    this.applyBounds();
    return this.getState();
  }

  public setHidden(hidden: boolean): FeedBrowserState {
    if (this.beforeSite) { this.beforeSite.hidden = hidden; return this.getState(); }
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
        await entry.view.webContents.executeJavaScript(selectorPickerScript(browserWords(this.lang))).catch(() => {});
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

  /** KEY-661: snapshots the active browser page (URL, title, live DOM HTML) for Save page as article. */
  public async captureCurrentPage(): Promise<{ url: string; title: string; html: string; contentType: string; contents: WebContents } | null> {
    const entry = this.getActiveEntry();
    if (!entry) return null;
    const wc = entry.view.webContents;
    const url = wc.getURL() || entry.url || '';
    const title = wc.getTitle() || entry.title || '';
    let html = '';
    try {
      const raw = await wc.executeJavaScript('document.documentElement?.outerHTML || ""');
      if (typeof raw === 'string') html = raw;
    } catch {
      // Caller falls back to fetching the URL over HTTP
    }
    const contentType = await wc.executeJavaScript('document.contentType').catch(() => '') as string;
    return { url, title, html, contentType, contents: wc };
  }

  /** The window whose browser shows this page; null for anything else that uses the same session. */
  public hostOf(contents: WebContents): BrowserWindow | null {
    for (const entry of this.pool.values()) if (entry.view.webContents === contents && !entry.hostWindow.isDestroyed()) return entry.hostWindow;
    return null;
  }

  /** What the Feed showed before a site was opened over it. */
  private beforeSite: { key: string | null; bounds: FeedBrowserBounds; hidden: boolean } | null = null;
  /** KEY-858: a site opened from "Add material". It has a place of its own, so the Feed's page is there again afterwards. */
  public openSite(url: string, bounds: FeedBrowserBounds): Promise<FeedBrowserState> {
    this.beforeSite ??= { key: this.activeKey, bounds: this.bounds, hidden: this.isHidden };
    this.destroyEntry(SITE_VIEW);
    return this.open(url, bounds, SITE_VIEW);
  }
  public leaveSite(): void {
    const before = this.beforeSite;
    if (!before) return;
    this.beforeSite = null;
    this.destroyEntry(SITE_VIEW);
    this.activeKey = before.key && this.pool.has(before.key) ? before.key : null;
    this.bounds = before.bounds;
    this.isHidden = before.hidden;
    this.applyBounds();
    this.emitToRenderer('feed:browser-state', this.getState());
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
      loading: active.loading && !active.ready,
      url: wc.getURL() || active.url || '',
      title: wc.getTitle() || active.title || '',
      canGoBack: wc.navigationHistory.canGoBack(),
      canGoForward: wc.navigationHistory.canGoForward(),
      pickerActive: this.pickerActive,
      cacheKey: active.cacheKey,
      tabId: wc.id,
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
