import { BrowserWindow, WebContentsView, type WebContents } from 'electron';
import type { CourseraViewBounds, CourseraViewCommand, CourseraViewState } from '../../../shared/courses';
import { COURSERA_PARTITION, COURSERA_WEB } from './coursera-personal';
import { waitAtMost } from '../browser/extension-loader';
import { BrowserExtensionLoader } from '../browser/extension-loader';

/**
 * KEY-461: Coursera inside a BagLib tab.
 *
 * Coursera refuses to be framed, so it can't sit in an iframe. One sandboxed `WebContentsView` in the isolated
 * `persist:coursera` session is placed over the tab's placeholder instead, and it behaves like a browser:
 * - Coursera's pages load unchanged; BagLib injects no script or style into them (the reader's own browser
 *   extensions, added in Settings → Extensions, run here as in any browser — KEY-593);
 * - BagLib's own tools (toolbar, companion notes, progress) live outside the page;
 * - text is read from the page only when the user asks to clip their own selection.
 * See docs/legal/Legal and Licensing Risks.md §4.
 *
 * The view draws above the renderer's DOM, so the renderer hides it whenever its tab is not visible or a BagLib
 * overlay (menu, dialog) needs the space, and shows a still image of the page meanwhile.
 */
export interface CourseraEmbedHooks {
  /** Navigation and pop-up allow-list plus permission rules, shared with the sign-in window. */
  guard(contents: WebContents): void;
  /** Collects Coursera's own progress responses while the user browses, for "Sync progress". */
  capture(contents: WebContents): void;
  signedIn(): Promise<boolean>;
  webBase(): string;
}

export const COURSERA_HOME_PATH = '/';
export const COURSERA_MY_LEARNING_PATH = '/my-learning';

/** Keeps bounds sane: integers, inside a 16k square, never negative. */
export function sanitizeBounds(raw: unknown): CourseraViewBounds | null {
  const value = raw as Partial<CourseraViewBounds> | null;
  if (!value || typeof value !== 'object') return null;
  const parts = [value.x, value.y, value.width, value.height];
  if (!parts.every(part => typeof part === 'number' && Number.isFinite(part))) return null;
  const clamp = (n: number) => Math.max(0, Math.min(16384, Math.round(n)));
  const bounds = { x: clamp(value.x!), y: clamp(value.y!), width: clamp(value.width!), height: clamp(value.height!) };
  return bounds.width >= 2 && bounds.height >= 2 ? bounds : null;
}

/** Renderer rectangles are CSS pixels; the view is placed in window DIPs, which differ when the page is zoomed. */
export function toWindowBounds(bounds: CourseraViewBounds, zoomFactor: number): CourseraViewBounds {
  const factor = Number.isFinite(zoomFactor) && zoomFactor > 0 ? zoomFactor : 1;
  return {
    x: Math.round(bounds.x * factor),
    y: Math.round(bounds.y * factor),
    width: Math.round(bounds.width * factor),
    height: Math.round(bounds.height * factor),
  };
}

/** PTH-02: true when a main-frame load failed for a real reason (ignoring -3 ERR_ABORTED). */
export function isLoadFailure(errorCode: number, isMainFrame: boolean): boolean {
  return isMainFrame && errorCode !== -3;
}

/** Whether the page still counts as unreachable. The browser reports its own blank error page as "finished", so only a new start clears it. */
export function loadFailedAfter(event: 'start' | 'finish' | 'fail', before: boolean): boolean {
  return event === 'fail' ? true : event === 'start' ? false : before;
}

export class CourseraEmbed {
  private view: WebContentsView | null = null;
  private host: BrowserWindow | null = null;
  private owner: WebContents | null = null;
  private attached = false;
  private loading = false;
  private loadFailed = false;
  private lastRequestedUrl: string | null = null;
  private lastBounds: CourseraViewBounds | null = null;
  private signedIn = false;
  /** A lecture video fills the screen (KEY-832): the page has the whole window, whatever room BagLib left for it. */
  private filmFull = false;
  /** Where the page was when its tab was closed. */
  private leftAt: string | null = null;
  /** KEY-717: while the first page has not been asked for yet, the page to load then instead of the start page. */
  private firstPage: string | null = null;
  private firstLoadPending = false;

  constructor(private readonly hooks: CourseraEmbedHooks) {}

  private home(): string {
    const base = this.hooks.webBase();
    return base === COURSERA_WEB ? `${COURSERA_WEB}${COURSERA_MY_LEARNING_PATH}` : `${base}/`;
  }

  private ensureView(): WebContentsView {
    if (this.view && !this.view.webContents.isDestroyed()) return this.view;
    const view = new WebContentsView({
      webPreferences: {
        partition: COURSERA_PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        spellcheck: false,
      },
    });
    view.setBackgroundColor('#ffffff');
    const contents = view.webContents;
    this.hooks.guard(contents);
    this.hooks.capture(contents);
    const publish = () => { void this.publish(); };
    contents.on('did-start-loading', () => { this.loading = true; this.loadFailed = loadFailedAfter('start', this.loadFailed); publish(); });
    contents.on('did-finish-load', () => { this.loading = false; this.loadFailed = loadFailedAfter('finish', this.loadFailed); publish(); });
    contents.on('did-stop-loading', () => { this.loading = false; publish(); });
    contents.on('did-fail-load', (_event, errorCode, _errorDescription, validatedURL, isMainFrame) => {
      if (!isLoadFailure(errorCode, isMainFrame)) return;
      if (validatedURL && this.safeUrl(validatedURL)) this.lastRequestedUrl = validatedURL;
      this.loadFailed = loadFailedAfter('fail', this.loadFailed);
      this.loading = false;
      publish();
    });
    contents.on('did-navigate', publish);
    contents.on('did-navigate-in-page', publish);
    contents.on('page-title-updated', publish);
    // HTML fullscreen (a lecture video): give the video the whole window, then return to the placeholder.
    contents.on('enter-html-full-screen', () => { this.filmFull = true; this.fill(); });
    const leave = () => { if (this.view !== view || !this.filmFull) return; this.filmFull = false; if (this.lastBounds) this.place(this.lastBounds); };
    contents.on('leave-html-full-screen', leave);
    contents.on('render-process-gone', () => { this.loading = false; leave(); publish(); });
    this.view = view;
    const start = this.leftAt ?? this.home();
    this.leftAt = null;
    this.firstPage = null;
    this.firstLoadPending = true;
    // The reader's own browser extensions (content blocker, modesty filter) run here too, as in the feed's browser
    // (KEY-593). Wait for them first so the first page is already filtered; Coursera still loads if they fail.
    // Usually started at launch (warmBrowsingExtensions); a cold start waits at most 2.5 s, then the page loads and
    // draws as it arrives instead of sitting white (KEY-613).
    const extensionsReady = BrowserExtensionLoader.getInstance().ensureBrowsingSessionReady(contents.session, 'coursera');
    extensionsReady.catch(error => console.warn('[baglib:coursera] Extensions not loaded:', error));
    void waitAtMost(extensionsReady, 2500)
      .then(() => {
        // A page opened meanwhile (Continue on Today's courses card) wins over the start page (KEY-717).
        const first = this.firstPage ?? start;
        if (this.view === view) { this.firstLoadPending = false; this.firstPage = null; }
        if (contents.isDestroyed()) return;
        // Now that the extension host exists, register the page as a tab of its window (show() may have run first).
        if (this.host && !this.host.isDestroyed()) this.registerExtensionTab(this.host);
        this.lastRequestedUrl = first;
        return contents.loadURL(first);
      })
      .catch(() => undefined);
    return view;
  }

  /** Extensions see the Coursera page as a tab of this window (per-page blocking, toolbar state). */
  private registerExtensionTab(window: BrowserWindow): void {
    if (!this.view || this.view.webContents.isDestroyed()) return;
    const extensions = BrowserExtensionLoader.getInstance();
    extensions.registerBrowserTab(this.view.webContents, window);
    extensions.selectBrowserTab(this.view.webContents);
  }

  /** The window itself grows a moment after the video asked, so this is done again at each change of its size. */
  private fill(): void {
    if (!this.filmFull || !this.view || !this.host || this.host.isDestroyed()) return;
    const [width, height] = this.host.getContentSize();
    this.view.setBounds({ x: 0, y: 0, width, height });
  }

  private place(bounds: CourseraViewBounds): void {
    if (this.filmFull) { this.fill(); return; }
    if (!this.view || !this.owner || this.owner.isDestroyed()) return;
    this.view.setBounds(toWindowBounds(bounds, this.owner.getZoomFactor()));
  }

  /** Attach the view to the window that asked and place it over the placeholder. */
  async show(sender: WebContents, rawBounds: unknown): Promise<CourseraViewState> {
    const bounds = sanitizeBounds(rawBounds);
    const window = BrowserWindow.fromWebContents(sender);
    if (!window || window.isDestroyed()) throw new Error('invalid-request');
    const view = this.ensureView();
    if (this.host !== window) {
      if (this.host && !this.host.isDestroyed() && this.attached) this.host.contentView.removeChildView(view);
      this.attached = false;
      this.host = window;
      window.on('resize', () => { if (this.host === window) this.fill(); });
      window.once('closed', () => { if (this.host === window) { this.close(sender); this.host = null; this.attached = false; this.owner = null; } });
    }
    this.owner = sender;
    if (bounds) {
      this.lastBounds = bounds;
      if (!this.attached) { window.contentView.addChildView(view); this.attached = true; }
      this.registerExtensionTab(window);
      this.place(bounds);
      view.setVisible(true);
    }
    return this.publish();
  }

  setBounds(sender: WebContents, rawBounds: unknown): void {
    if (sender !== this.owner || !this.attached) return;
    const bounds = sanitizeBounds(rawBounds);
    if (!bounds) { this.hide(sender); return; }
    this.lastBounds = bounds;
    this.place(bounds);
  }

  hide(sender: WebContents): void {
    if (sender !== this.owner || !this.view) return;
    this.view.setVisible(false);
    if (this.host && !this.host.isDestroyed() && this.attached) this.host.contentView.removeChildView(this.view);
    this.attached = false;
    void this.publish();
  }

  /**
   * The tab was closed (KEY-512): the page ends with it, so that a lecture playing in it is not heard on. The next tab
   * opens where this one was. A tab that is only in the background keeps its page (`hide`).
   */
  close(sender: WebContents): void {
    if (sender !== this.owner || !this.view) return;
    const contents = this.view.webContents;
    const url = contents.isDestroyed() ? '' : this.safeUrl(contents.getURL());
    if (url && new URL(url).origin === new URL(this.hooks.webBase()).origin) this.leftAt = url;
    this.drop();
  }

  async command(command: CourseraViewCommand): Promise<CourseraViewState> {
    const contents = this.ensureView().webContents;
    const history = contents.navigationHistory;
    switch (command) {
      case 'back': if (history.canGoBack()) history.goBack(); break;
      case 'forward': if (history.canGoForward()) history.goForward(); break;
      case 'reload': {
        this.loadFailed = false;
        const current = this.safeUrl(contents.getURL());
        if (!current) {
          const target = this.lastRequestedUrl ?? this.home();
          this.lastRequestedUrl = target;
          await contents.loadURL(target).catch(() => undefined);
        } else {
          contents.reload();
        }
        break;
      }
      case 'stop': contents.stop(); break;
      case 'home': {
        this.loadFailed = false;
        const target = this.home();
        this.lastRequestedUrl = target;
        await contents.loadURL(target).catch(() => undefined);
        break;
      }
      default: throw new Error('invalid-request');
    }
    return this.publish();
  }

  async open(url: string): Promise<CourseraViewState> {
    const contents = this.ensureView().webContents;
    this.loadFailed = false;
    this.lastRequestedUrl = url;
    // The view is still waiting to load its first page: load this one then, not the start page over it (KEY-717).
    if (this.firstLoadPending) { this.firstPage = url; return this.publish(); }
    contents.stop();
    await contents.loadURL(url).catch(() => undefined);
    return this.publish();
  }

  /** A still image of the page, shown while the live view is hidden behind a BagLib overlay. */
  async snapshot(): Promise<string | null> {
    const contents = this.view?.webContents;
    if (!contents || contents.isDestroyed() || !this.attached) return null;
    try {
      const image = await contents.capturePage();
      if (image.isEmpty()) return null;
      const size = image.getSize();
      const scaled = size.width > 1600 ? image.resize({ width: 1600 }) : image;
      return `data:image/jpeg;base64,${scaled.toJPEG(70).toString('base64')}`;
    } catch { return null; }
  }

  /** The text the user selected in the page, read only when they press "Clip selection". */
  async selection(): Promise<{ text: string; url: string; title: string }> {
    const contents = this.view?.webContents;
    if (!contents || contents.isDestroyed()) return { text: '', url: '', title: '' };
    let text = '';
    try {
      const value: unknown = await contents.executeJavaScript('String(window.getSelection ? window.getSelection() : "")', false);
      text = typeof value === 'string' ? value.slice(0, 4000) : '';
    } catch { text = ''; }
    return { text, url: this.safeUrl(contents.getURL()), title: contents.getTitle().slice(0, 300) };
  }

  /** KEY-831: the picture the lecture shows now, taken only when the user asks for it. What lies over it (buttons, hints) is out of sight for that instant. */
  async frame(): Promise<{ png: string; at: number | null; url: string; title: string } | null> {
    const contents = this.view?.webContents;
    if (!contents || contents.isDestroyed() || !this.attached) return null;
    let film: { x: number; y: number; width: number; height: number; at: number } | null = null;
    try {
      film = readFilm(await contents.executeJavaScript(`(() => {
        const seen = [...document.querySelectorAll('video')].map(video => {
          const box = video.getBoundingClientRect();
          // The film inside its frame, without the black at its sides.
          const scale = video.videoWidth && video.videoHeight ? Math.min(box.width / video.videoWidth, box.height / video.videoHeight) : 0;
          const width = scale ? video.videoWidth * scale : box.width, height = scale ? video.videoHeight * scale : box.height;
          const left = Math.max(0, box.left + (box.width - width) / 2), top = Math.max(0, box.top + (box.height - height) / 2);
          const right = Math.min(innerWidth, box.left + (box.width + width) / 2), bottom = Math.min(innerHeight, box.top + (box.height + height) / 2);
          return { video, x: left, y: top, width: right - left, height: bottom - top, at: video.currentTime };
        }).filter(film => film.width > 120 && film.height > 80);
        const film = seen.sort((a, b) => b.width * b.height - a.width * a.height)[0];
        if (!film) return null;
        for (const element of document.body.querySelectorAll('*')) {
          if (element.contains(film.video)) continue;
          const box = element.getBoundingClientRect();
          if (element !== film.video && box.left < film.x + film.width && box.right > film.x && box.top < film.y + film.height && box.bottom > film.y) element.setAttribute('data-baglib-away', '');
        }
        return { x: film.x, y: film.y, width: film.width, height: film.height, at: film.at };
      })()`, false));
    } catch { film = null; }
    let away = '';
    try {
      if (film) {
        away = await contents.insertCSS('[data-baglib-away] { visibility: hidden !important; transition: none !important; }');
        // Two frames, so that it is really gone from the picture; a page in the background draws none.
        await contents.executeJavaScript('Promise.race([new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true)))), new Promise(done => setTimeout(done, 200, true))])', false);
      }
      const zoom = contents.getZoomFactor();
      const image = await (film ? contents.capturePage({ x: Math.round(film.x * zoom), y: Math.round(film.y * zoom), width: Math.round(film.width * zoom), height: Math.round(film.height * zoom) }) : contents.capturePage());
      if (image.isEmpty()) return null;
      const size = image.getSize();
      return { png: (size.width > 1920 ? image.resize({ width: 1920 }) : image).toPNG().toString('base64'), at: film ? film.at : null, url: this.safeUrl(contents.getURL()), title: contents.getTitle().slice(0, 300) };
    } catch { return null; } finally {
      if (film && !contents.isDestroyed()) {
        if (away) await contents.removeInsertedCSS(away).catch(() => undefined);
        await contents.executeJavaScript("for (const element of document.querySelectorAll('[data-baglib-away]')) element.removeAttribute('data-baglib-away'); true", false).catch(() => undefined);
      }
    }
  }

  /** Only http(s) URLs go back to the renderer, without credentials. */
  private safeUrl(raw: string): string {
    try {
      const url = new URL(raw);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
      url.username = ''; url.password = '';
      return url.href;
    } catch { return ''; }
  }

  state(): CourseraViewState {
    const contents = this.view?.webContents;
    const alive = Boolean(contents && !contents.isDestroyed());
    return {
      url: alive ? this.safeUrl(contents!.getURL()) : '',
      title: alive ? contents!.getTitle().slice(0, 300) : '',
      canGoBack: alive ? contents!.navigationHistory.canGoBack() : false,
      canGoForward: alive ? contents!.navigationHistory.canGoForward() : false,
      loading: alive ? this.loading : false,
      attached: this.attached,
      signedIn: this.signedIn,
      loadFailed: alive ? this.loadFailed : false,
    };
  }

  private async publish(): Promise<CourseraViewState> {
    this.signedIn = await this.hooks.signedIn().catch(() => false);
    const state = this.state();
    if (this.owner && !this.owner.isDestroyed()) this.owner.send('courses:view-state', state);
    return state;
  }

  /** Sign-out clears the session; the next show starts from Coursera's front page. */
  async reset(): Promise<void> {
    this.leftAt = null;
    this.drop();
  }

  private drop(): void {
    this.filmFull = false;
    this.loadFailed = false;
    const view = this.view;
    this.view = null;
    if (!view) return;
    if (this.host && !this.host.isDestroyed() && this.attached) this.host.contentView.removeChildView(view);
    this.attached = false;
    if (!view.webContents.isDestroyed()) view.webContents.close();
    if (this.owner && !this.owner.isDestroyed()) this.owner.send('courses:view-state', this.state());
  }

  get webContents(): WebContents | null {
    return this.view && !this.view.webContents.isDestroyed() ? this.view.webContents : null;
  }
}

/** The place of the lecture as the page says it: a page is not trusted, so only sound numbers are used. */
export function readFilm(value: unknown): { x: number; y: number; width: number; height: number; at: number } | null {
  const film = value as Record<'x' | 'y' | 'width' | 'height' | 'at', unknown> | null;
  if (!film || typeof film !== 'object') return null;
  const { x, y, width, height, at } = film;
  const sound = (part: unknown, least: number): part is number => typeof part === 'number' && Number.isFinite(part) && part >= least && part <= 20_000;
  if (!sound(x, 0) || !sound(y, 0) || !sound(width, 1) || !sound(height, 1)) return null;
  return { x, y, width, height, at: typeof at === 'number' && Number.isFinite(at) && at >= 0 ? at : 0 };
}
