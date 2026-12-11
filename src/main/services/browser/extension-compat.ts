import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Extension compatibility copies (KEY-609).
 *
 * Electron gives extensions `chrome.storage.local` but no `chrome.storage.sync`, and a BagLib offscreen document
 * (offscreen-shim.ts) has no `chrome.storage` at all. HaramBlur 0.6 reads its settings from sync storage in every
 * page it runs in and from storage in its offscreen detector; both fail ("sync is not available in this instance of
 * Chrome"), so it never blurs. Extension pages and service workers are already covered by
 * browser-namespace-post.preload.ts, but nothing BagLib preloads reaches a content script's world or that offscreen
 * page.
 *
 * For an extension that needs it, BagLib loads a copy kept under its own data folder, leaving the user's folder
 * untouched. The copy differs only in three small added files and in manifest/HTML lines that load them first:
 * - content scripts: sync storage is the local storage (the same area the background already uses);
 * - extension pages without storage (the offscreen document): storage calls go to the extension's own service
 *   worker, which answers from local storage and forwards changes;
 * - service worker: answers those calls.
 * An extension with a manifest `key` keeps its id (and its saved settings) in the copy.
 */

export const COMPAT_VERSION = 3;
const STAMP_FILE = '.baglib-compat.json';
const CONTENT_SHIM = 'baglib-compat-content.js';
const PAGE_SHIM = 'baglib-compat-page.js';
const SW_MARK = '/* baglib-compat-sw */';

const CONTENT_SHIM_SOURCE = `// Added by BagLib: Electron has no chrome.storage.sync; use the extension's local storage, as its background does.
(() => {
  try {
    const s = globalThis.chrome && globalThis.chrome.storage;
    if (s && s.local && s.sync !== s.local) Object.defineProperty(s, 'sync', { value: s.local, configurable: true, writable: true, enumerable: true });
  } catch (_) { /* storage is frozen here */ }
})();
`;

const PAGE_SHIM_SOURCE = `// Added by BagLib: a page BagLib opens for the extension (its offscreen document) has no chrome.storage. Storage
// calls go to the extension's own service worker (baglib-compat-sw-core.js), which answers from local storage.
(() => {
  const c = globalThis.chrome;
  if (!c || !c.runtime || typeof c.runtime.sendMessage !== 'function') return;
  try {
    if (c.storage && c.storage.local) {
      if (c.storage.sync !== c.storage.local) Object.defineProperty(c.storage, 'sync', { value: c.storage.local, configurable: true, writable: true, enumerable: true });
      return;
    }
  } catch (_) { return; }
  const listeners = new Set();
  const call = (op, args) => new Promise((resolve, reject) => {
    try {
      c.runtime.sendMessage({ __baglibStorage: { op, args } }, (reply) => {
        const err = c.runtime.lastError;
        if (err || !reply) { reject(new Error((err && err.message) || 'storage-unavailable')); return; }
        if (reply.ok) resolve(reply.r); else reject(new Error(reply.e));
      });
    } catch (error) { reject(error); }
  });
  const wrap = (promise, cb) => {
    if (typeof cb !== 'function') return promise;
    promise.then((value) => cb(value), () => cb(undefined));
    return undefined;
  };
  const area = {
    get: (keys, cb) => { if (typeof keys === 'function') { cb = keys; keys = null; } return wrap(call('get', [keys === undefined ? null : keys]), cb); },
    set: (items, cb) => wrap(call('set', [items]), cb),
    remove: (keys, cb) => wrap(call('remove', [keys]), cb),
    clear: (cb) => wrap(call('clear', []), cb),
    getBytesInUse: (_keys, cb) => wrap(Promise.resolve(0), typeof _keys === 'function' ? _keys : cb),
    onChanged: { addListener() {}, removeListener() {}, hasListener() { return false; } },
  };
  const storage = {
    local: area,
    sync: area,
    session: area,
    onChanged: {
      addListener: (fn) => listeners.add(fn),
      removeListener: (fn) => listeners.delete(fn),
      hasListener: (fn) => listeners.has(fn),
    },
  };
  // chrome.storage may exist half-made and locked here. Fill it in place, else swap it, else swap chrome itself.
  const works = () => { try { return typeof globalThis.chrome.storage.local.get === 'function'; } catch (_) { return false; } };
  if (c.storage) {
    for (const key of ['local', 'sync', 'session', 'onChanged']) {
      try { Object.defineProperty(c.storage, key, { value: storage[key], configurable: true, writable: true, enumerable: true }); } catch (_) { /* locked */ }
    }
  }
  if (!works()) { try { Object.defineProperty(c, 'storage', { value: storage, configurable: true, writable: true, enumerable: true }); } catch (_) { /* locked */ } }
  if (!works()) {
    const next = Object.create(c, { storage: { value: storage, enumerable: true } });
    try { Object.defineProperty(globalThis, 'chrome', { value: next, configurable: true, writable: true, enumerable: true }); } catch (_) { try { globalThis.chrome = next; } catch (__) { /* locked */ } }
  }
  if (!works()) { console.warn('[BagLib] storage could not be provided to this extension page'); return; }
  c.runtime.onMessage.addListener((message) => {
    const changed = message && message.__baglibStorageChanged;
    if (!changed) return undefined;
    for (const fn of listeners) {
      try { fn(changed.changes, 'local'); fn(changed.changes, 'sync'); } catch (_) { /* a listener failed */ }
    }
    return undefined;
  });
})();
`;

const SW_CORE_SOURCE = `// Added by BagLib: answers storage calls from the extension's own offscreen document (baglib-compat-page.js).
(() => {
  const c = globalThis.chrome;
  if (!c || !c.runtime || !c.storage || !c.storage.local) return;
  // Electron has no sync storage; in the service worker too, use local (BagLib's preload may not reach it).
  for (const key of ['sync', 'session']) {
    try {
      if (!c.storage[key] || typeof c.storage[key].get !== 'function') Object.defineProperty(c.storage, key, { value: c.storage.local, configurable: true, writable: true, enumerable: true });
    } catch (_) { /* locked */ }
  }
  const ops = new Set(['get', 'set', 'remove', 'clear']);
  c.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const req = message && message.__baglibStorage;
    if (!req) return undefined;
    if (sender && sender.id && sender.id !== c.runtime.id) return undefined;
    if (!ops.has(req.op)) { sendResponse({ ok: false, e: 'unsupported' }); return false; }
    Promise.resolve()
      .then(() => c.storage.local[req.op](...(Array.isArray(req.args) ? req.args : [])))
      .then((r) => sendResponse({ ok: true, r }), (e) => sendResponse({ ok: false, e: String((e && e.message) || e) }));
    return true;
  });
  c.storage.onChanged.addListener((changes) => {
    try {
      const sent = c.runtime.sendMessage({ __baglibStorageChanged: { changes } });
      if (sent && typeof sent.catch === 'function') sent.catch(() => {});
    } catch (_) { /* nobody listening */ }
  });
})();
`;

interface ManifestLike {
  manifest_version?: number;
  key?: string;
  version?: string;
  permissions?: string[];
  content_scripts?: Array<{ js?: string[] }>;
  background?: { service_worker?: string; type?: string };
}

function readManifest(dir: string): ManifestLike | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as ManifestLike;
  } catch {
    return null;
  }
}

function fileHas(file: string, needle: RegExp): boolean {
  try {
    return needle.test(fs.readFileSync(file, 'utf8'));
  } catch {
    return false;
  }
}

/** Script files an extension page loads (its `<script src>`), relative to the extension root. */
function pageScripts(root: string, htmlFile: string): string[] {
  try {
    const html = fs.readFileSync(htmlFile, 'utf8');
    const dir = path.dirname(htmlFile);
    return [...html.matchAll(/<script[^>]*\bsrc=["']([^"']+)["']/giu)]
      .map((m) => m[1])
      .filter((src) => !/^[a-z]+:/iu.test(src))
      .map((src) => (src.startsWith('/') ? path.join(root, src) : path.join(dir, src)));
  } catch {
    return [];
  }
}

function listHtml(root: string, depth = 0): string[] {
  if (depth > 4) return [];
  const out: string[] = [];
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const full = path.join(root, e.name);
    if (e.isDirectory()) out.push(...listHtml(full, depth + 1));
    else if (/\.html?$/iu.test(e.name)) out.push(full);
  }
  return out;
}

/**
 * Whether an extension needs a compatibility copy: an MV3 extension whose content scripts use sync storage, or
 * whose offscreen document uses storage. Extensions that need neither (uBlock, Bypass Paywalls) load in place.
 */
export function needsCompatCopy(extDir: string): boolean {
  const manifest = readManifest(extDir);
  if (!manifest || manifest.manifest_version !== 3) return false;
  const contentFiles = (manifest.content_scripts ?? []).flatMap((c) => c.js ?? []);
  if (contentFiles.some((f) => fileHas(path.join(extDir, f), /storage\.sync/u))) return true;
  if ((manifest.permissions ?? []).includes('offscreen')) {
    const offscreenPages = listHtml(extDir).filter((f) => /offscreen/iu.test(path.basename(f)));
    if (offscreenPages.some((page) => pageScripts(extDir, page).some((js) => fileHas(js, /chrome\.storage/u)))) return true;
  }
  return false;
}

function sourceStamp(extDir: string, manifest: ManifestLike): string {
  let mtime = 0;
  try {
    mtime = fs.statSync(path.join(extDir, 'manifest.json')).mtimeMs;
  } catch {
    // keep 0
  }
  return JSON.stringify({ compat: COMPAT_VERSION, source: path.resolve(extDir), version: manifest.version ?? '', mtime });
}

/** Rewrites the copy's manifest and pages so BagLib's small compatibility scripts load first. */
function applyCompat(copyDir: string): void {
  const manifestPath = path.join(copyDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as ManifestLike & Record<string, unknown>;
  fs.writeFileSync(path.join(copyDir, CONTENT_SHIM), CONTENT_SHIM_SOURCE, 'utf8');
  fs.writeFileSync(path.join(copyDir, PAGE_SHIM), PAGE_SHIM_SOURCE, 'utf8');

  for (const entry of manifest.content_scripts ?? []) {
    if (Array.isArray(entry.js) && entry.js.length && entry.js[0] !== CONTENT_SHIM) entry.js = [CONTENT_SHIM, ...entry.js];
  }

  // The service worker keeps its own file name: Chromium remembers a registered worker by its script URL, and a
  // renamed worker left the old registration starting without BagLib's helper. The helper is put at its top instead.
  const sw = manifest.background?.service_worker;
  if (sw) {
    const swFile = path.join(copyDir, sw.replace(/^\/+/u, ''));
    const body = fs.readFileSync(swFile, 'utf8');
    if (!body.startsWith(SW_MARK)) fs.writeFileSync(swFile, `${SW_MARK}\n${SW_CORE_SOURCE}\n${body}`, 'utf8');
  }

  for (const page of listHtml(copyDir)) {
    const html = fs.readFileSync(page, 'utf8');
    if (html.includes(PAGE_SHIM)) continue;
    const tag = `<script src="/${PAGE_SHIM}"></script>`;
    const next = /<head[^>]*>/iu.test(html)
      ? html.replace(/<head[^>]*>/iu, (m) => `${m}${tag}`)
      : /<script/iu.test(html)
        ? html.replace(/<script/iu, `${tag}<script`)
        : `${tag}${html}`;
    fs.writeFileSync(page, next, 'utf8');
  }

  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
}

/**
 * The folder to load an extension from: its own folder, or BagLib's compatibility copy of it (made or refreshed
 * when the source changed). Copying uses async file APIs so a large extension (HaramBlur's models, ~74 MB) does not
 * hold the main process. Any failure falls back to the original folder.
 */
export async function resolveLoadPath(extDir: string, compatRoot: string, recordId: string): Promise<string> {
  try {
    // Diagnostics only: BAGLIB_EXT_COMPAT=off loads extensions as they are (the live test uses it to rebuild a profile
    // from before this fix).
    if (process.env.BAGLIB_EXT_COMPAT === 'off') return extDir;
    if (!needsCompatCopy(extDir)) return extDir;
    const manifest = readManifest(extDir);
    if (!manifest) return extDir;
    const copyDir = path.join(compatRoot, recordId.replace(/[^a-z0-9-]/giu, '_'));
    const stamp = sourceStamp(extDir, manifest);
    try {
      if (fs.readFileSync(path.join(copyDir, STAMP_FILE), 'utf8') === stamp) return copyDir;
    } catch {
      // no copy yet
    }
    const staging = `${copyDir}.staging-${Date.now()}`;
    await fs.promises.rm(staging, { recursive: true, force: true });
    await fs.promises.cp(extDir, staging, { recursive: true, filter: (src) => !/[\\/]\.git([\\/]|$)/u.test(src) });
    applyCompat(staging);
    fs.writeFileSync(path.join(staging, STAMP_FILE), stamp, 'utf8');
    await fs.promises.rm(copyDir, { recursive: true, force: true });
    await fs.promises.rename(staging, copyDir);
    if (!manifest.key) {
      console.warn(`[baglib:extensions] ${path.basename(extDir)} has no manifest key; its compatibility copy runs under a new id.`);
    }
    return copyDir;
  } catch (error) {
    console.warn('[baglib:extensions] Compatibility copy failed; loading the extension as it is:', error);
    return extDir;
  }
}

/** The id Chromium gives an extension with a manifest `key`: SHA-256 of the key, first 32 hex digits mapped to a-p. */
export function extensionIdFromKey(key: string): string | null {
  try {
    const der = Buffer.from(key.replace(/\s+/gu, ''), 'base64');
    if (der.length === 0) return null;
    const hex = crypto.createHash('sha256').update(der).digest('hex').slice(0, 32);
    return [...hex].map((ch) => String.fromCharCode(97 + parseInt(ch, 16))).join('');
  } catch {
    return null;
  }
}

/** The fixed id of a compatibility copy (from its manifest key), or null when it has none. */
export function compatExtensionId(loadPath: string): string | null {
  const key = readManifest(loadPath)?.key;
  return key ? extensionIdFromKey(key) : null;
}
