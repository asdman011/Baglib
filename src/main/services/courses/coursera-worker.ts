import { WebContentsView, type WebContents } from 'electron';
import { isMyLearningRequest } from './coursera-my-learning';
import { COURSERA_PARTITION, COURSERA_WEB, type FetchLike } from './coursera-personal';

/**
 * A Coursera page nobody sees, for syncing (KEY-507). Coursera refuses the learner's own data to requests made outside
 * its pages (403 "Not Authorized" although signed in), so the requests are made from one of its pages, as the site does
 * itself. It is apart from the Coursera tab: a lecture that plays there is never left. Read-only: GET requests, and the
 * one query KEY-735 reads the "In Progress" cards with, which Coursera only takes by POST.
 */
const IDLE_MS = 60_000;
const LOAD_MS = 30_000;
const WORLD = 1207;

export interface CourseraWorkerHooks {
  guard(contents: WebContents): void;
  capture(contents: WebContents): void;
  webBase(): string;
}

export class CourseraWorker {
  private view: WebContentsView | null = null;
  private idle: NodeJS.Timeout | null = null;
  private loading: Promise<boolean> | null = null;
  private users = 0;

  constructor(private readonly hooks: CourseraWorkerHooks) {}

  private home(): string {
    const base = this.hooks.webBase();
    return base === COURSERA_WEB ? `${COURSERA_WEB}/my-learning` : `${base}/`;
  }

  private async open(): Promise<boolean> {
    if (this.view && !this.view.webContents.isDestroyed() && this.here()) return true;
    this.close();
    const view = new WebContentsView({ webPreferences: { partition: COURSERA_PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false, backgroundThrottling: false } });
    this.view = view;
    const contents = view.webContents;
    contents.setAudioMuted(true);
    this.hooks.guard(contents);
    // Nothing the user did not ask for may open.
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    this.hooks.capture(contents);
    const timeout = new Promise<void>(resolve => { setTimeout(resolve, LOAD_MS).unref?.(); });
    await Promise.race([contents.loadURL(this.home()).catch(() => undefined), timeout]);
    return !contents.isDestroyed() && this.here();
  }

  /** Whether the page is Coursera itself (and not a sign-in provider it was sent to). */
  private here(): boolean {
    try { return new URL(this.view!.webContents.getURL()).origin === new URL(this.hooks.webBase()).origin; } catch { return false; }
  }

  /** Runs `work` with requests made from the page, or from `outside` when the page cannot be opened. */
  async use<T>(outside: FetchLike, work: (fetcher: FetchLike, settle: () => Promise<void>) => Promise<T>): Promise<T> {
    if (this.idle) { clearTimeout(this.idle); this.idle = null; }
    this.users++;
    try {
      const opened = await (this.loading ??= this.open().finally(() => { this.loading = null; }));
      const contents = opened ? this.view!.webContents : null;
      if (!contents) return await work(outside, async () => undefined);
      return await work((url, init) => this.fetch(contents, outside, url, init), () => new Promise(resolve => setTimeout(resolve, this.hooks.webBase() === COURSERA_WEB ? 4000 : 0)));
    } finally {
      if (--this.users === 0) this.idle = setTimeout(() => this.close(), IDLE_MS);
    }
  }

  private async fetch(contents: WebContents, outside: FetchLike, url: string, init?: RequestInit): Promise<Response> {
    if (contents.isDestroyed() || new URL(url).origin !== new URL(this.hooks.webBase()).origin) return outside(url, init);
    const query = init?.method === 'POST';
    if (query && !isMyLearningRequest(url, init?.body)) return new Response(null, { status: 405 });
    const request = query
      ? { method: 'POST', credentials: 'include', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: init!.body as string }
      : { method: 'GET', credentials: 'include', headers: { Accept: 'application/json' } };
    const code = `fetch(${JSON.stringify(url)}, ${JSON.stringify(request)}).then(async r => ({ status: r.status, type: r.headers.get('content-type') || '', body: (await r.text()).slice(0, 20000000) }))`;
    const answer = await contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code }], false) as { status: number; type: string; body: string };
    return new Response([204, 205, 304].includes(answer.status) ? null : answer.body, { status: answer.status < 200 ? 500 : answer.status, headers: { 'content-type': answer.type } });
  }

  close(): void {
    if (this.idle) { clearTimeout(this.idle); this.idle = null; }
    const view = this.view;
    this.view = null;
    if (view && !view.webContents.isDestroyed()) view.webContents.close();
  }
}
