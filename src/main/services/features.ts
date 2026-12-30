import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isLinkedPart } from './added-resources';
import { edition } from './edition';
import { developmentData } from './samples';
import { FeatureRequiredByError, type AddonId } from '../../shared/addons';
import { FEATURES, featureSpec, type FeatureError, type FeatureId, type FeaturePackage, type FeaturePhase, type FeatureSpec, type FeatureStatus } from '../../shared/features';

const HEADROOM = 512 * 1024 ** 2;

export interface FeatureLayout { packaged: boolean; resourcesPath: string; userData: string; appPath: string }

/** Development copies of the parts, so a run from the repository is not told everything is missing. */
const developmentProbe: Record<FeatureId, string> = {
  quran: 'repos/Quran/QUL Developer Resources',
  sunnah: 'tools/hadith-alignment/data/output/sunnah_merged_quranlab_v1.sqlite',
  poetry: '.baglib-data/poetry-pack/bayan_poetry-v1.pack.json',
  pdfTools: '.baglib-data/pdf-engine/python',
  ocr: '.baglib-data/pdf-engine/tesseract',
  transcription: '.baglib-data/whisper',
  researchEditor: 'research-editor/dist/index.html',
};

/** The samples a fresh clone has instead (samples/, see samples.ts). */
const sampleProbe: Partial<Record<FeatureId, string>> = {
  quran: 'quran/QUL Developer Resources',
  sunnah: 'sunnah/sunnah_merged_quranlab_v1.sqlite',
  poetry: 'poetry-pack/bayan_poetry-v1.pack.json',
};

/** Development only: parts to treat as left out, for live checks. */
export const missingForTest = (packaged: boolean): ReadonlySet<string> => new Set(packaged ? [] : (process.env.BAGLIB_FEATURES_MISSING ?? '').split(',').filter(Boolean));

export const featuresDirectory = (userData: string): string => path.join(userData, 'features');

/** The first place that has a resource folder: the installer's own, then the parts added later. */
export function resourcePart(layout: FeatureLayout, relative: string): string | null {
  const places = [...(layout.packaged ? [path.join(layout.resourcesPath, relative)] : []), path.join(featuresDirectory(layout.userData), relative)];
  return places.find(place => fs.existsSync(place)) ?? null;
}

interface Job { phase: FeaturePhase; received: number; error: FeatureError | null; abort: AbortController | null }

export interface FeatureHooks {
  offer(id: FeatureId): FeaturePackage | undefined;
  video(id: FeatureId, language: 'ar' | 'en'): string | null;
  /** The data is in use although its installer part is gone, for example a poetry partition made earlier. */
  inUse(id: FeatureId): boolean;
  /** KEY-590 (A4): returns turned-on add-on ids that require this part's add-on (blocks removal). */
  requiredBy?: (id: FeatureId) => readonly AddonId[];
  fetch: typeof fetch;
  changed(): void;
  freeBytes(directory: string): Promise<number>;
  unpack(archive: string, directory: string, signal: AbortSignal): Promise<void>;
}

/** Windows and macOS both carry bsdtar, which reads ZIP files of any size without loading them into memory. */
export function unpackZip(archive: string, directory: string, signal: AbortSignal): Promise<void> {
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : '/usr/bin/tar';
  const run = (args: string[]) => new Promise<string>((resolve, reject) => { execFile(tar, args, { signal, windowsHide: true, maxBuffer: 64 * 1024 * 1024 }, (error, stdout) => error ? reject(error) : resolve(stdout)); });
  return (async () => {
    const names = (await run(['-tf', archive])).split(/\r?\n/u).filter(Boolean);
    if (!names.length || names.some(name => path.isAbsolute(name) || /^[a-z]:/iu.test(name) || name.startsWith('/') || name.startsWith('\\') || name.split(/[\\/]/u).includes('..'))) throw new Error('unsafe-archive');
    await run(['-xf', archive, '-C', directory]);
  })();
}

export class FeatureService {
  private jobs = new Map<FeatureId, Job>();
  private fresh = new Set<FeatureId>();
  constructor(private layout: FeatureLayout, private hooks: FeatureHooks) { this.sweep(); }

  private pendingFile(): string { return path.join(this.root(), '.remove.json'); }
  private pending(): FeatureId[] {
    try { const value = JSON.parse(fs.readFileSync(this.pendingFile(), 'utf8')) as unknown; return Array.isArray(value) ? value.map(featureSpec).filter(spec => spec !== undefined).map(spec => spec.id) : []; } catch { return []; }
  }
  private setPending(ids: FeatureId[]): void {
    if (ids.length) fs.writeFileSync(this.pendingFile(), JSON.stringify(ids));
    else fs.rmSync(this.pendingFile(), { force: true });
  }
  private ownParts(spec: FeatureSpec): string[] { return spec.parts.map(part => path.join(this.root(), part)).filter(part => !isLinkedPart(part)); }
  /** Finishes removals that were refused because the part was in use. */
  private sweep(): void {
    const left = this.pending().filter(id => {
      try { for (const part of this.ownParts(featureSpec(id)!)) fs.rmSync(part, { recursive: true, force: true }); return false; } catch { return true; }
    });
    if (fs.existsSync(this.pendingFile())) this.setPending(left);
  }

  private root(): string { return featuresDirectory(this.layout.userData); }
  private job(id: FeatureId): Job {
    const found = this.jobs.get(id) ?? { phase: 'idle' as const, received: 0, error: null, abort: null };
    this.jobs.set(id, found);
    return found;
  }
  private update(id: FeatureId, next: Partial<Job>): void { Object.assign(this.job(id), next); this.hooks.changed(); }

  installed(spec: FeatureSpec): boolean {
    if (missingForTest(this.layout.packaged).has(spec.id)) return fs.existsSync(path.join(this.root(), spec.probe));
    if (resourcePart(this.layout, spec.probe)) return true;
    return this.hooks.inUse(spec.id) || (!this.layout.packaged && fs.existsSync(sampleProbe[spec.id] ? developmentData(this.layout.appPath, developmentProbe[spec.id], sampleProbe[spec.id]!) : path.join(this.layout.appPath, developmentProbe[spec.id])));
  }

  list(language: 'ar' | 'en'): FeatureStatus[] {
    return FEATURES.map(spec => {
      const job = this.job(spec.id);
      const soon = edition().featuresSoon.includes(spec.id);
      const offer = soon ? undefined : this.hooks.offer(spec.id);
      return {
        ...(soon ? { soon } : {}), id: spec.id, kind: spec.kind, installed: this.installed(spec), offered: Boolean(offer), bytes: offer?.bytes ?? (edition().megabytes[spec.id] ?? spec.megabytes) * 1024 ** 2,
        phase: job.phase, received: job.received, error: job.error, video: this.hooks.video(spec.id, language),
        removable: fs.existsSync(path.join(this.root(), spec.probe)) && !isLinkedPart(path.join(this.root(), spec.parts[spec.parts.length - 1])) && !isLinkedPart(path.join(this.root(), spec.probe)), restart: this.fresh.has(spec.id), removing: this.pending().includes(spec.id),
      };
    });
  }

  private begin(id: FeatureId): { spec: FeatureSpec; offer: FeaturePackage; abort: AbortController } {
    const spec = featureSpec(id);
    if (!spec) throw new Error('invalid-request');
    const job = this.job(id);
    if (job.abort) throw new Error('busy');
    const offer = this.hooks.offer(id);
    // Programs are unpacked from these files, so only what the signed links file describes is ever accepted.
    if (!offer) { this.update(id, { phase: 'failed', error: 'not-offered' }); throw new Error('not-offered'); }
    const abort = new AbortController();
    this.update(id, { phase: 'downloading', received: 0, error: null, abort });
    return { spec, offer, abort };
  }

  async install(id: FeatureId): Promise<void> {
    const { spec, offer, abort } = this.begin(id);
    const part = path.join(this.root(), '.downloads', `${id}.zip.part`);
    await this.finish(spec, offer, abort, async () => {
      await this.download(id, offer, part, abort.signal);
      return part;
    }, true);
  }

  /** The same file, already on this computer (a USB stick, another download). It must match the links file exactly. */
  async installFile(id: FeatureId, file: string): Promise<void> {
    const { spec, offer, abort } = this.begin(id);
    await this.finish(spec, offer, abort, async () => {
      if ((await fs.promises.stat(file)).size !== offer.bytes) throw new Error('wrong-file');
      return file;
    }, false);
  }

  private async finish(spec: FeatureSpec, offer: FeaturePackage, abort: AbortController, get: () => Promise<string>, own: boolean): Promise<void> {
    const staging = path.join(this.root(), '.staging', spec.id);
    try {
      await fs.promises.mkdir(path.join(this.root(), '.downloads'), { recursive: true });
      // The archive, its unpacked copy, and some room to breathe.
      if (await this.hooks.freeBytes(this.root()) < (own ? offer.bytes : 0) + offer.bytes * 2 + HEADROOM) throw new Error('space');
      const archive = await get();
      this.update(spec.id, { phase: 'checking' });
      if (await sha256(archive, abort.signal) !== offer.sha256) { if (own) await fs.promises.rm(archive, { force: true }); throw new Error(own ? 'integrity' : 'wrong-file'); }
      this.update(spec.id, { phase: 'unpacking' });
      await fs.promises.rm(staging, { recursive: true, force: true });
      await fs.promises.mkdir(staging, { recursive: true });
      try { await this.hooks.unpack(archive, staging, abort.signal); } catch { throw new Error(abort.signal.aborted ? 'cancelled' : 'unpack'); }
      if (!fs.existsSync(path.join(staging, spec.probe))) throw new Error('unpack');
      this.setPending(this.pending().filter(value => value !== spec.id));
      for (const part of spec.parts) {
        const from = path.join(staging, part);
        if (!fs.existsSync(from)) continue;
        const to = path.join(this.root(), part);
        await fs.promises.rm(to, { recursive: true, force: true });
        await fs.promises.mkdir(path.dirname(to), { recursive: true });
        await fs.promises.rename(from, to);
      }
      if (own) await fs.promises.rm(archive, { force: true });
      this.fresh.add(spec.id);
      this.update(spec.id, { phase: 'idle', error: null, abort: null });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : '';
      const error: FeatureError = abort.signal.aborted ? 'cancelled' : (['space', 'integrity', 'unpack', 'wrong-file', 'network'] as const).find(code => code === message) ?? 'failed';
      this.update(spec.id, { phase: error === 'cancelled' ? 'idle' : 'failed', error, abort: null });
      throw new Error(error);
    } finally { await fs.promises.rm(staging, { recursive: true, force: true }).catch(() => undefined); }
  }

  /** Continues an interrupted download, and moves to the next address when one fails. */
  private async download(id: FeatureId, offer: FeaturePackage, part: string, signal: AbortSignal): Promise<void> {
    for (const url of offer.urls) {
      try {
        let have = await fs.promises.stat(part).then(info => info.size, () => 0);
        if (have > offer.bytes) { await fs.promises.rm(part, { force: true }); have = 0; }
        if (have === offer.bytes) return;
        const response = await this.hooks.fetch(url, { signal, redirect: 'follow', credentials: 'omit', headers: have ? { Range: `bytes=${have}-` } : {} });
        if (!response.ok || !response.body) continue;
        const resumed = have > 0 && response.status === 206;
        if (!resumed) have = 0;
        const file = await fs.promises.open(part, resumed ? 'a' : 'w');
        let told = 0;
        try {
          const reader = response.body.getReader();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            have += value.length;
            if (have > offer.bytes) throw new Error('integrity');
            await file.write(value);
            if (Date.now() - told > 300) { told = Date.now(); this.update(id, { received: have }); }
          }
        } finally { await file.close(); }
        if (have === offer.bytes) { this.update(id, { received: have }); return; }
      } catch (cause) {
        if (signal.aborted) throw cause;
        if (cause instanceof Error && cause.message === 'integrity') { await fs.promises.rm(part, { force: true }); throw cause; }
      }
    }
    throw new Error('network');
  }

  cancel(id: FeatureId): void { this.job(id).abort?.abort(); }

  /** Only a part that came through the app; the installer's own files are Windows Setup's business. */
  async remove(id: FeatureId): Promise<void> {
    const spec = featureSpec(id);
    if (!spec || this.job(id).abort) throw new Error('invalid-request');
    const dependents = this.hooks.requiredBy?.(id) ?? [];
    if (dependents.length > 0) {
      throw new FeatureRequiredByError(id, dependents);
    }
    try { for (const part of this.ownParts(spec)) await fs.promises.rm(part, { recursive: true, force: true }); }
    catch (cause) {
      // Windows keeps files that are open (the editor on screen, a running tool).
      if (!['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY'].includes((cause as NodeJS.ErrnoException).code ?? '')) throw cause;
      this.setPending([...new Set([...this.pending(), id])]);
    }
    this.fresh.delete(id);
    this.hooks.changed();
  }
}

async function sha256(file: string, signal: AbortSignal): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file, { signal, highWaterMark: 1024 * 1024 })) hash.update(chunk as Buffer);
  return hash.digest('hex');
}
