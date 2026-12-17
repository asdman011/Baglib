/**
 * Modesty engine host (KEY-624). Keeps one hidden, off-screen window running the engine page (LiteRT plus
 * HaramBlur 0.6.14's models) and answers "check this picture" for every part of BagLib. One check runs at a time;
 * answers are remembered per picture and settings.
 */
import { app, BrowserWindow, session, type Session } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { MODESTY_MODELS, normalizeModestySettings, type ModestyResult, type ModestySettings } from '../../../shared/modesty';

export const MODESTY_SCHEME = 'baglib-modesty';
// KEY-731: a saved (persist:) partition keeps the graphics card's compiled programs between starts.
const PARTITION = 'persist:baglib-modesty';
const MAX_PICTURE_BYTES = 25 * 1024 * 1024;
const CACHE_LIMIT = 3000;
const CHECK_TIMEOUT_MS = 60_000;

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.tflite': 'application/octet-stream' };

export function modestyEngineDirectory(): string { return path.join(app.getAppPath(), 'dist', 'modesty'); }
export function modestyModelDirectory(): string {
  return app.isPackaged ? path.join(process.resourcesPath, 'modesty-models') : path.join(app.getAppPath(), '.baglib-data', 'modesty-models');
}
let modelsPresentCache: { dir: string; at: number; present: boolean } | null = null;
export function modestyModelsPresent(): boolean {
  const dir = modestyModelDirectory();
  const now = Date.now();
  if (modelsPresentCache && modelsPresentCache.dir === dir && now - modelsPresentCache.at < 30_000) {
    return modelsPresentCache.present;
  }
  const present = Object.values(MODESTY_MODELS).every(m => fs.existsSync(path.join(dir, m.file)));
  modelsPresentCache = { dir, at: now, present };
  return present;
}

/** Resolve an engine address to a file inside the engine or model folder; null when it points elsewhere. */
export function resolveEngineFile(pathname: string, engineDir: string, modelDir: string): string | null {
  const clean = decodeURIComponent(pathname).replace(/^\/+/, '');
  const [base, rest] = clean.startsWith('models/') ? [modelDir, clean.slice(7)] : [engineDir, clean];
  if (!rest || rest.includes('..') || path.isAbsolute(rest)) return null;
  const file = path.resolve(base, rest);
  return file.startsWith(path.resolve(base) + path.sep) ? file : null;
}

class ModestyEngineHost {
  private window: BrowserWindow | null = null;
  private loading: Promise<BrowserWindow> | null = null;
  private engineSession: Session | null = null;
  private readonly jobs = new Map<string, Buffer>();
  private readonly cache = new Map<string, ModestyResult>();
  private queue: Promise<unknown> = Promise.resolve();
  private nextJob = 1;

  private attachProtocol(): Session {
    if (this.engineSession) return this.engineSession;
    const ses = session.fromPartition(PARTITION, { cache: false });
    ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    ses.protocol.handle(MODESTY_SCHEME, async request => {
      const url = new URL(request.url);
      if (url.pathname.startsWith('/job/')) {
        const bytes = this.jobs.get(url.pathname.slice(5));
        return bytes ? new Response(new Uint8Array(bytes)) : new Response(null, { status: 404 });
      }
      const file = resolveEngineFile(url.pathname, modestyEngineDirectory(), modestyModelDirectory());
      if (!file) return new Response(null, { status: 403 });
      try {
        const body = await fs.promises.readFile(file);
        return new Response(new Uint8Array(body), { headers: { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' } });
      } catch { return new Response(null, { status: 404 }); }
    });
    return (this.engineSession = ses);
  }

  private engine(): Promise<BrowserWindow> {
    if (this.window && !this.window.isDestroyed()) return Promise.resolve(this.window);
    this.loading ??= (async () => {
      const win = new BrowserWindow({
        show: false, width: 400, height: 300, x: -20000, y: -20000, skipTaskbar: true, focusable: false,
        webPreferences: { session: this.attachProtocol(), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false },
      });
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      win.webContents.on('will-navigate', event => event.preventDefault());
      win.webContents.on('render-process-gone', () => { if (this.window === win) { this.window = null; this.warmed = null; } });
      win.on('closed', () => { if (this.window === win) this.window = null; });
      await win.loadURL(`${MODESTY_SCHEME}://-/engine.html`);
      this.window = win;
      return win;
    })().finally(() => { this.loading = null; });
    return this.loading;
  }

  /** Check picture bytes. Never throws: a failure comes back as verdict 'error'. */
  check(bytes: Buffer, rawSettings?: Partial<ModestySettings>, video = false): Promise<ModestyResult> {
    const settings = normalizeModestySettings(rawSettings);
    const settingsKey = JSON.stringify([settings.blurFemale, settings.blurMale, settings.nudity, settings.strictness, settings.model, video]);
    const key = crypto.createHash('sha1').update(bytes).digest('hex') + settingsKey;
    const known = this.cache.get(key);
    if (known) { this.cache.delete(key); this.cache.set(key, known); return Promise.resolve(known); }
    if (!bytes.length || bytes.length > MAX_PICTURE_BYTES) return Promise.resolve({ verdict: 'error', width: 0, height: 0, boxes: [], error: 'size' });
    if (!modestyModelsPresent()) return Promise.resolve({ verdict: 'error', width: 0, height: 0, boxes: [], error: 'models-missing' });
    const task = this.queue.then(async (): Promise<ModestyResult> => {
      const id = String(this.nextJob++);
      this.jobs.set(id, bytes);
      try {
        const win = await this.engine();
        const call = win.webContents.executeJavaScript(`window.modestyCheck(${JSON.stringify(`${MODESTY_SCHEME}://-/job/${id}`)}, ${JSON.stringify(settings)}, ${video})`, true) as Promise<ModestyResult>;
        const result = await Promise.race([call, new Promise<never>((_, reject) => setTimeout(() => reject(Error('timeout')), CHECK_TIMEOUT_MS))]);
        this.cache.set(key, result);
        if (this.cache.size > CACHE_LIMIT) this.cache.delete(this.cache.keys().next().value as string);
        return result;
      } catch (error) {
        return { verdict: 'error', width: 0, height: 0, boxes: [], error: error instanceof Error ? error.message.slice(0, 200) : String(error) };
      } finally { this.jobs.delete(id); }
    });
    this.queue = task.catch(() => undefined);
    return task;
  }

  /**
   * Start the engine and load its models ahead of the first picture (KEY-650), once per set of settings. Checks wait
   * behind it in the queue, so nothing runs twice.
   */
  warm(rawSettings?: Partial<ModestySettings>): Promise<void> {
    const settings = normalizeModestySettings(rawSettings);
    const key = JSON.stringify([settings.blurFemale, settings.blurMale, settings.nudity, settings.model]);
    if (this.warmed === key || !modestyModelsPresent()) return Promise.resolve();
    this.warmed = key;
    const task = this.queue.then(async () => {
      try {
        const win = await this.engine();
        await win.webContents.executeJavaScript(`window.modestyWarm?.(${JSON.stringify(settings)})`, true);
      } catch { this.warmed = null; }
    });
    this.queue = task.catch(() => undefined);
    return task;
  }
  private warmed: string | null = null;

  /** Fetch a picture through a session (so the browser cache is reused) and check it. */
  async checkUrl(url: string, rawSettings?: Partial<ModestySettings>, from: Session = session.defaultSession): Promise<ModestyResult> {
    try {
      const parsed = new URL(url);
      if (!/^(https?|data):$/.test(parsed.protocol)) return { verdict: 'error', width: 0, height: 0, boxes: [], error: 'scheme' };
      const response = await from.fetch(url, { signal: AbortSignal.timeout(20_000) });
      if (!response.ok) return { verdict: 'error', width: 0, height: 0, boxes: [], error: `http ${response.status}` };
      // Vector drawings (charts, logos, icons) are not photographs of people.
      if (/image\/svg/i.test(response.headers.get('content-type') || '') || /^data:image\/svg/i.test(url)) return { verdict: 'clear', width: 0, height: 0, boxes: [] };
      return this.check(Buffer.from(await response.arrayBuffer()), rawSettings);
    } catch (error) {
      return { verdict: 'error', width: 0, height: 0, boxes: [], error: error instanceof Error ? error.message.slice(0, 200) : String(error) };
    }
  }

  async info(): Promise<{ accelerator: string } | null> {
    const win = this.window;
    return win && !win.isDestroyed() ? win.webContents.executeJavaScript('window.modestyInfo?.()', true).catch(() => null) : null;
  }

  close(): void {
    if (this.window && !this.window.isDestroyed()) this.window.destroy();
    this.window = null;
    this.warmed = null;
  }
}

export const modestyEngine = new ModestyEngineHost();
