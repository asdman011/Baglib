import { createHash, randomUUID } from 'node:crypto';
import { mkdir, rm, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import type { QuranCategory, QuranJob, QuranError, QuranPack, QuranResource } from '../../../shared/types/quran';
import { QuranStore } from './quran-store';
import { parseResourceListing, parseResourceDetails } from './qul-catalog';
import { canonicalResourceId } from './reader-resources';

export type QuranInstaller = (request: { root: string; id: string; archive: string; resource: QuranResource }, signal: AbortSignal) => Promise<QuranPack>;

export class QuranLibraryService {
  readonly store: QuranStore;
  private pending = Promise.resolve();
  private transfers = Promise.resolve();
  private controllers = new Map<string, AbortController>();
  private disposed = false;
  private readonly renewed = new Set<string>();
  constructor(readonly root: string, private readonly fetchHtml: (path: string) => Promise<string>, private readonly install: QuranInstaller, private readonly changed: () => void = () => {}) {
    this.store = new QuranStore(root);
  }
  async initialize(): Promise<void> {
    await mkdir(path.join(this.root, 'downloads'), { recursive: true });
    await mkdir(path.join(this.root, 'staging'), { recursive: true });
    await mkdir(path.join(this.root, 'packs'), { recursive: true });
    for (const folder of ['downloads', 'staging']) for (const entry of await readdir(path.join(this.root, folder))) {
      if (/^[a-f0-9-]{36}(?:\.download)?$/.test(entry)) await rm(path.join(this.root, folder, entry), { recursive: true, force: true });
    }
    for (const pack of this.store.packs()) {
      try { await readFile(path.join(this.root, 'packs', pack.id, 'manifest.json')); }
      catch { this.store.removePack(pack.id); }
    }
    const installed = new Set(this.store.packs().map(pack => pack.id));
    for (const id of await readdir(path.join(this.root, 'packs'))) if (/^[a-f0-9-]{36}$/.test(id) && !installed.has(id)) await rm(path.join(this.root, 'packs', id), { recursive: true, force: true });
  }
  async refresh(kind: QuranCategory): Promise<void> {
    const listing = parseResourceListing(await this.fetchHtml(`/resources/${kind}`), kind);
    if (!listing.length) throw new Error('network');
    if (this.disposed) return;
    this.store.saveResources(listing.map(resource => {
      const previous = this.store.resource(resource.id);
      return previous?.profile.verified ? { ...resource, profile: previous.profile } : resource;
    }));
    this.changed();
  }
  async details(id: string): Promise<{ resource: QuranResource; downloads: string[] }> {
    const resource = this.store.resource(id);
    if (!resource) throw new Error('invalid-resource');
    const result = parseResourceDetails(await this.fetchHtml(resource.sourcePath), resource);
    if (this.disposed) throw new Error('unavailable');
    this.store.saveResources([result.resource]);
    return result;
  }
  createJob(id: string, queued = false): QuranJob {
    if (this.disposed) throw new Error('unavailable');
    const resource = this.store.resource(id);
    if (!resource) throw new Error('invalid-resource');
    if ((!queued && this.store.jobs().filter(job => ['awaiting-download', 'downloading', 'installing'].includes(job.state)).length >= 3) || this.controllers.size >= 500) throw new Error('busy');
    const job: QuranJob = { id: randomUUID(), resourceId: id, title: resource.title, state: queued ? 'queued' : 'awaiting-download', received: 0, total: 0, error: null, updatedAt: new Date().toISOString() };
    this.controllers.set(job.id, new AbortController());
    this.update(job);
    return job;
  }
  /**
   * KEY-825: files BagLib makes itself change with a new version. An installed copy that differs from the supplied one is
   * replaced; the old one goes only after the new one is in place.
   */
  async renew(files: ReadonlyMap<string, string>): Promise<string[]> {
    const old: string[] = [];
    for (const [id, filename] of files) {
      const packs = this.store.packs().filter(pack => canonicalResourceId(pack.resource.id) === id);
      if (!packs.length) continue;
      const digest = createHash('sha256').update(await readFile(filename)).digest('hex');
      if (!packs.some(pack => pack.digest === digest)) old.push(id);
    }
    if (this.disposed || !old.length) return [];
    for (const id of old) this.renewed.add(id);
    return this.enqueue(old, async job => files.get(job.resourceId) ?? null, false);
  }
  /** Takes a resource and its installed copies away for good. */
  async retire(id: string): Promise<void> {
    for (const pack of this.store.packs()) if (canonicalResourceId(pack.resource.id) === id) await this.remove(pack.id);
    this.store.removeJobs(id);
    this.store.removeResource(id);
  }
  enqueue(ids: string[], transfer: (job: QuranJob, signal: AbortSignal) => Promise<string | null>, keepInstalled = true): string[] {
    if (!Array.isArray(ids) || !ids.length || ids.length > 500 || ids.some(id => typeof id !== 'string' || !this.store.resource(id))) throw new Error('invalid-resource');
    const selected = [...new Set(ids)].filter(id => !keepInstalled || !this.store.packs().some(pack => canonicalResourceId(pack.resource.id) === id));
    const active = this.store.jobs().filter(job => ['queued', 'awaiting-download', 'downloading', 'installing'].includes(job.state));
    const pending = selected.filter(id => !active.some(job => job.resourceId === id));
    if (this.controllers.size + pending.length > 500) throw new Error('busy');
    const jobs = pending.map(id => this.createJob(id, true));
    for (const job of jobs) {
      const controller = this.controllers.get(job.id)!;
      this.transfers = this.transfers.then(async () => {
        if (this.disposed || controller.signal.aborted) return;
        try {
          this.update({ ...job, state: 'downloading' });
          const filename = await transfer(job, controller.signal);
          if (controller.signal.aborted || this.disposed) return;
          if (filename) await this.installFile(job, filename);
          else this.update({ ...(this.store.jobs().find(value => value.id === job.id) || job), state: 'complete' });
        } catch (cause) {
          if (!this.disposed && !controller.signal.aborted) {
            const message = cause instanceof Error ? cause.message : '';
            this.fail(job, ['restricted', 'authentication-required', 'unsupported-format', 'invalid-package', 'invalid-resource', 'storage'].includes(message) ? message as QuranError : 'network');
          }
        } finally {
          this.controllers.delete(job.id);
          await rm(path.join(this.root, 'downloads', `${job.id}.download`), { force: true });
        }
      }).catch(() => {});
    }
    return [...active.filter(job => selected.includes(job.resourceId)).map(job => job.id), ...jobs.map(job => job.id)];
  }
  update(job: QuranJob): void {
    if (this.disposed) return;
    const previous = this.store.jobs().find(value => value.id === job.id);
    if (previous && ['complete', 'failed', 'cancelled'].includes(previous.state)) return;
    this.store.saveJob({ ...previous, ...job, updatedAt: new Date().toISOString() });
    this.changed();
  }
  async installFile(job: QuranJob, filename: string): Promise<void> {
    const controller = this.controllers.get(job.id);
    if (!controller || controller.signal.aborted) return;
    this.update({ ...job, state: 'installing' });
    const action = this.pending.then(async () => {
      if (controller.signal.aborted || this.disposed) return;
      try {
        const resource = this.store.resource(job.resourceId);
        if (!resource) throw new Error('invalid-resource');
        const pack = await this.install({ root: this.root, id: job.id, archive: filename, resource }, controller.signal);
        if (controller.signal.aborted || this.disposed) return;
        this.store.savePack(pack);
        if (this.renewed.delete(resource.id)) for (const old of this.store.packs()) {
          if (old.id !== pack.id && canonicalResourceId(old.resource.id) === resource.id) await this.remove(old.id).catch(() => this.store.removePack(old.id));
        }
        this.update({ ...job, state: 'complete' });
      } catch (cause) {
        if (this.disposed) return;
        const message = cause instanceof Error ? cause.message : '';
        const error: QuranError = ['invalid-package', 'unsupported-format', 'storage', 'cancelled'].includes(message) ? message as QuranError : 'invalid-package';
        this.update({ ...job, state: controller.signal.aborted ? 'cancelled' : 'failed', error });
      } finally {
        this.controllers.delete(job.id);
        const download = path.join(this.root, 'downloads', `${job.id}.download`);
        await rm(download, { force: true });
        if (!this.store.packs().some(pack => pack.id === job.id)) {
          for (const folder of ['staging', 'packs']) await rm(path.join(this.root, folder, job.id), { recursive: true, force: true });
        }
      }
    });
    this.pending = action.catch(() => {});
    await action;
  }
  fail(job: QuranJob, error: QuranError): void {
    this.controllers.get(job.id)?.abort();
    this.controllers.delete(job.id);
    this.update({ ...(this.store.jobs().find(value => value.id === job.id) || job), state: error === 'cancelled' ? 'cancelled' : 'failed', error });
  }
  cancel(id: string): void {
    const job = this.store.jobs().find(item => item.id === id);
    if (!job || ['complete', 'cancelled', 'failed'].includes(job.state)) return;
    this.fail(job, 'cancelled');
  }
  async remove(id: string): Promise<void> {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error('invalid-resource');
    if (!this.store.packs().some(pack => pack.id === id)) throw new Error('invalid-resource');
    await rm(path.join(this.root, 'packs', id), { recursive: true, force: true });
    this.store.removePack(id);
    this.changed();
  }
  get busy(): boolean { return this.controllers.size > 0; }
  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    for (const controller of this.controllers.values()) controller.abort();
    this.controllers.clear();
    await this.transfers;
    await this.pending;
    this.store.close();
  }
}
