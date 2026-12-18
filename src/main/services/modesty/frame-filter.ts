import { app, session, webContents as allContents, type Session, type WebContents, type WebFrameMain } from 'electron';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { appPageOrigins, isOwnPage } from '../../ipc-guard';
import type { ModestyResult, ModestySettings } from '../../../shared/modesty';
import { modestyEngine } from './engine-host';

/**
 * KEY-638: preloads never run inside embedded frames (YouTube in the Feed reader, video players framed by web
 * pages), so BagLib puts the page filter into those frames itself and answers their questions every half second.
 * Top frames of the integrated browser and Coursera keep the preload (KEY-635); BagLib's own pages are never touched.
 */
type Status = { settings: ModestySettings; active: boolean };
type Question = { id: number; request: { url?: string; bytes?: string; video?: boolean } };

const KEY = `__baglibModesty_${randomBytes(6).toString('hex')}`;
const POLL_MS = 500;
const MAX_BYTES = 12_000_000;
let bundle: string | null | undefined;

function filterBundle(): string | null {
  if (bundle !== undefined) return bundle;
  const name = 'page-filter.inject.js';
  const file = [path.join(__dirname, name), path.join(__dirname, 'services', 'modesty', name), path.resolve(process.cwd(), 'dist', 'main', 'services', 'modesty', name)].find(f => fs.existsSync(f));
  bundle = file ? fs.readFileSync(file, 'utf8') : null;
  if (!bundle) console.warn('[baglib:modesty] Frame filter script not found; embedded videos are not filtered.');
  return bundle;
}

/** The code put into a frame: the bundle in its own scope, told the setting and the name it answers on. */
export function frameFilterCode(code: string, status: Status): string {
  const params = { key: KEY, status: { active: status.active, facesOnly: status.settings.facesOnly, blurPx: status.settings.blurAmount } };
  return `(function () { var module = { exports: {} }, exports = module.exports; var BAGLIB_MODESTY = ${JSON.stringify(params)};\n${code}\n})(); true;`;
}

/** Whether BagLib filters this frame here: an http(s) frame that is not BagLib's own page; in BagLib's own windows only embedded frames. */
export function shouldFilterFrame(url: string, embedded: boolean, appWindow: boolean, ownOrigins: readonly string[]): boolean {
  if (appWindow && !embedded) return false;
  if (!embedded) return false; // top frames of web sessions have the preload
  try {
    const parsed = new URL(url);
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && !isOwnPage(url, ownOrigins);
  } catch { return false; }
}

const decodedBytes = (value: unknown): Buffer | null => {
  if (typeof value !== 'string' || !value || value.length > MAX_BYTES * 1.4) return null;
  const bytes = Buffer.from(value, 'base64');
  return bytes.length && bytes.length <= MAX_BYTES ? bytes : null;
};

async function answer(question: Question, status: Status, ses: Session, address: (v: unknown) => string | null): Promise<ModestyResult> {
  const failed = (error: string): ModestyResult => ({ verdict: 'error', width: 0, height: 0, boxes: [], error });
  if (!status.active) return failed('off');
  const bytes = decodedBytes(question.request?.bytes);
  if (bytes) return modestyEngine.check(bytes, status.settings, question.request.video === true);
  const url = address(question.request?.url);
  return url ? modestyEngine.checkUrl(url, status.settings, ses) : failed('address');
}

async function serveFrame(frame: WebFrameMain, contents: WebContents, status: Status, address: (v: unknown) => string | null): Promise<void> {
  const questions = await frame.executeJavaScript(`(window[${JSON.stringify(KEY)}] ? window[${JSON.stringify(KEY)}].take() : null)`).catch(() => undefined) as Question[] | null | undefined;
  if (questions === undefined) return;
  if (questions === null) {
    const code = filterBundle();
    if (code) await frame.executeJavaScript(frameFilterCode(code, status)).catch(() => undefined);
    return;
  }
  if (!Array.isArray(questions) || !questions.length) return;
  const answers = await Promise.all(questions.slice(0, 20).map(async q => [Number(q?.id), await answer(q, status, contents.session, address).catch(() => ({ verdict: 'error', width: 0, height: 0, boxes: [] }) as ModestyResult)] as const));
  if (!frame.isDestroyed()) await frame.executeJavaScript(`window[${JSON.stringify(KEY)}] && window[${JSON.stringify(KEY)}].give(${JSON.stringify(answers)})`).catch(() => undefined);
}

/** Start filtering embedded frames of BagLib's windows and of the web sessions given. */
export function installFrameFilter(isWebSession: (ses: Session) => boolean, currentStatus: () => Status, address: (v: unknown) => string | null): void {
  const watched = new WeakSet<WebContents>();
  const watch = (contents: WebContents) => {
    if (watched.has(contents) || contents.isDestroyed()) return;
    const appWindow = contents.session === session.defaultSession;
    if (!appWindow && !isWebSession(contents.session)) return;
    watched.add(contents);
    let busy = false;
    const sweep = async () => {
      if (busy || contents.isDestroyed()) return;
      const status = currentStatus();
      if (!status.active) return;
      const frames = contents.mainFrame?.framesInSubtree.filter(f => f !== contents.mainFrame && !f.isDestroyed() && shouldFilterFrame(f.url, true, appWindow, appPageOrigins())) ?? [];
      if (!frames.length) return;
      busy = true;
      try { await Promise.all(frames.map(f => serveFrame(f, contents, status, address))); } finally { busy = false; }
    };
    const timer = setInterval(() => void sweep(), POLL_MS);
    contents.on('did-frame-finish-load', () => void sweep());
    contents.once('destroyed', () => clearInterval(timer));
  };
  app.on('web-contents-created', (_event, contents) => watch(contents));
  for (const contents of allContents.getAllWebContents()) watch(contents);
}
