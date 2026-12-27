import { createHash, randomUUID } from 'node:crypto';
import { access, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { unzip } from 'fflate';
import { SUNNAH_COLLECTION_IDS, type SunnahCatalog, type SunnahChapter, type SunnahCollectionId, type SunnahHadith } from '../../../shared/types/sunnah';
import { parseLkChapter } from './lk-corpus';
import { SunnahResearchCorpus } from './research-corpus';
import { cachedChapterSummaries } from './chapter-summaries';
import type { SunnahResearchQuery } from '../../../shared/types/sunnah';

const entryPattern = /^(?:[^/]+\/)?(Bukhari|Muslim|AbuDaud|Tirmizi|Nesai|IbnMaja)\/Chapter(\d+)\.csv$/;

export class SunnahService {
  private initialization: Promise<SunnahCatalog | null> | null = null;
  private importing: Promise<SunnahCatalog> | null = null;
  private chapters = new Map<string, SunnahChapter>();

  private researchCorpus: SunnahResearchCorpus | null = null;
  constructor(private readonly root: string, private readonly defaultArchives: string[] = [], private readonly researchPaths: string[] = []) {}

  close(): void { this.researchCorpus?.close(); this.researchCorpus = null; }

  async attachResearch(filename: string): Promise<SunnahCatalog> {
    const next = new SunnahResearchCorpus(filename);
    try {
      await mkdir(this.root, { recursive: true });
      await writeFile(path.join(this.root, 'research-source.json'), JSON.stringify({ filename: path.resolve(filename) }), 'utf8');
    } catch (error) { next.close(); throw error; }
    this.close(); this.researchCorpus = next; this.chapters.clear();
    this.initialization = Promise.resolve(next.catalog);
    return next.catalog;
  }

  async research(id: number) {
    await this.catalog();
    if (!this.researchCorpus) throw new Error('Research corpus unavailable');
    return this.researchCorpus.research(id);
  }

  /** KEY-838: the study targets of hadiths by their number in the research corpus. */
  async places(ids: number[]) {
    await this.catalog();
    if (!this.researchCorpus) throw new Error('Research corpus unavailable');
    return this.researchCorpus.places(ids);
  }

  async narrator(id: string) {
    await this.catalog();
    if (!this.researchCorpus) throw new Error('Research corpus unavailable');
    return this.researchCorpus.narrator(id);
  }

  async searchNarrators(query: string, limit = 20) {
    await this.catalog();
    if (!this.researchCorpus) return [];
    await this.researchCorpus.prepareNarratorIndex();
    return this.researchCorpus.searchNarrators(query, limit);
  }

  /** KEY-396: narrator ids for hadith research ids (needs the research corpus). */
  async narratorIdsForHadiths(hadithIds: number[]) {
    await this.catalog();
    if (!this.researchCorpus) throw new Error('Research corpus unavailable');
    return this.researchCorpus.narratorIdsForHadiths(hadithIds);
  }

  async statistics() {
    await this.catalog();
    if (!this.researchCorpus) throw new Error('Research corpus unavailable');
    return this.researchCorpus.statistics();
  }
  async search(query: SunnahResearchQuery) {
    await this.catalog();
    if (!this.researchCorpus) throw new Error('Research corpus unavailable');
    return this.researchCorpus.search(query);
  }

  catalog(): Promise<SunnahCatalog | null> {
    if (!this.initialization) {
      this.initialization = this.initialize().catch(error => {
        this.initialization = null;
        throw error;
      });
    }
    return this.initialization;
  }

  private async initialize(): Promise<SunnahCatalog | null> {
    let selected: { filename?: string; legacy?: boolean } = {};
    try { selected = JSON.parse(await readFile(path.join(this.root, 'research-source.json'), 'utf8')); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    if (!selected.legacy) {
      const filename = (selected.filename ? [selected.filename] : this.researchPaths).find(file => existsSync(file));
      // KEY-602: the chapter count runs in a worker; KEY-740: and is kept in the profile, so it runs once per corpus file.
      this.researchCorpus = filename ? new SunnahResearchCorpus(filename, await cachedChapterSummaries(filename, this.root)) : null;
      if (selected.filename && !this.researchCorpus) throw new Error('Selected research corpus is unavailable');
      if (this.researchCorpus) return this.researchCorpus.catalog;
    }
    try {
      const catalog = JSON.parse(await readFile(path.join(this.root, 'catalog.json'), 'utf8')) as SunnahCatalog;
      if (catalog.version !== 1 || !/^[a-f0-9]{64}$/.test(catalog.sha256) || !Array.isArray(catalog.collections)) {
        throw new Error('Invalid Sunnah catalog');
      }
      return catalog;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    for (const archive of this.defaultArchives) {
      try { await access(archive); } catch { continue; }
      return this.importArchive(archive);
    }
    return null;
  }

  importArchive(archive: string): Promise<SunnahCatalog> {
    if (this.importing) return this.importing;
    this.importing = this.importInternal(archive).then(async catalog => {
      await writeFile(path.join(this.root, 'research-source.json'), JSON.stringify({ legacy: true }), 'utf8');
      this.close();
      this.initialization = Promise.resolve(catalog);
      this.chapters.clear();
      return catalog;
    }).finally(() => { this.importing = null; });
    return this.importing;
  }

  private async importInternal(archive: string): Promise<SunnahCatalog> {
    const info = await stat(archive);
    if (!info.isFile() || info.size > 64 * 1024 * 1024) throw new Error('Invalid corpus archive size');
    const bytes = await readFile(archive);
    let expandedBytes = 0;
    let entries = 0;
    let oversized = false;
    const files = await new Promise<Record<string, Uint8Array>>((resolve, reject) => {
      unzip(bytes, {
        filter: file => {
          if (!entryPattern.test(file.name)) return false;
          expandedBytes += file.originalSize;
          entries++;
          if (file.originalSize > 16 * 1024 * 1024 || expandedBytes > 192 * 1024 * 1024 || entries > 1000) {
            oversized = true;
            return false;
          }
          return true;
        },
      }, (error, result) => error ? reject(error) : resolve(result));
    });
    if (oversized) throw new Error('Corpus exceeds import limits');
    const digest = createHash('sha256').update(bytes).digest('hex');
    const catalog: SunnahCatalog = {
      version: 1, sha256: digest, importedAt: new Date().toISOString(), hadithCount: 0,
      collections: SUNNAH_COLLECTION_IDS.map(id => ({ id, hadithCount: 0, chapters: [] })),
    };
    await mkdir(this.root, { recursive: true });
    const staging = path.join(this.root, `.import-${randomUUID()}`);
    const temporaryCatalog = path.join(this.root, `.catalog-${randomUUID()}.json`);
    await mkdir(staging);
    try {
      for (const [entry, data] of Object.entries(files)) {
        const match = entryPattern.exec(entry)!;
        const collectionId = match[1] as SunnahCollectionId;
        const chapterNumber = Number(match[2]);
        if (!Number.isSafeInteger(chapterNumber) || chapterNumber > 1000) throw new Error('Invalid chapter number');
        const collection = catalog.collections.find(item => item.id === collectionId)!;
        if (collection.chapters.some(item => item.number === chapterNumber)) throw new Error('Duplicate chapter file');
        const chapter = parseLkChapter(new TextDecoder('utf-8', { fatal: true }).decode(data), collectionId, chapterNumber);
        collection.chapters.push({ number: chapter.number, title: chapter.title, hadithCount: chapter.hadithCount });
        collection.hadithCount += chapter.hadithCount;
        catalog.hadithCount += chapter.hadithCount;
        await writeFile(path.join(staging, `${collectionId}-${chapterNumber}.json`), JSON.stringify(chapter), 'utf8');
      }
      if (catalog.collections.some(item => !item.chapters.length)) throw new Error('All six collections are required');
      catalog.collections.forEach(item => item.chapters.sort((first, second) => first.number - second.number));
      const destination = path.join(this.root, digest);
      let destinationExists = false;
      try {
        await access(destination);
        destinationExists = true;
      } catch {}
      if (destinationExists) {
        for (const collection of catalog.collections) {
          for (const chapter of collection.chapters) {
            const filename = `${collection.id}-${chapter.number}.json`;
            await rename(path.join(staging, filename), path.join(destination, filename));
          }
        }
      } else await rename(staging, destination);
      await writeFile(temporaryCatalog, JSON.stringify(catalog), 'utf8');
      await rename(temporaryCatalog, path.join(this.root, 'catalog.json'));
      return catalog;
    } finally {
      await rm(staging, { recursive: true, force: true });
      await rm(temporaryCatalog, { force: true });
    }
  }

  async findHadithByNumber(collection: SunnahCollectionId, hadithNumber: string): Promise<{ chapter: number; hadith: SunnahHadith } | null> {
    const catalog = await this.catalog();
    if (this.researchCorpus) return this.researchCorpus.findHadithByNumber(collection, hadithNumber);
    const col = catalog?.collections.find(c => c.id === collection);
    if (!col) return null;
    const clean = hadithNumber.trim();
    for (const ch of col.chapters) {
      const loaded = await this.chapter(collection, ch.number);
      const found = loaded.hadiths.find(h => String(h.number).trim() === clean);
      if (found) return { chapter: ch.number, hadith: found };
    }
    return null;
  }

  async chapter(collection: SunnahCollectionId, number: number): Promise<SunnahChapter> {
    await this.catalog();
    if (this.researchCorpus) return this.researchCorpus.chapter(collection, number);
    if (!SUNNAH_COLLECTION_IDS.some(id => id === collection) || !Number.isSafeInteger(number) || number < 0) {
      throw new Error('Invalid Sunnah chapter');
    }
    const catalog = await this.catalog();
    if (!catalog?.collections.find(item => item.id === collection)?.chapters.some(item => item.number === number)) {
      throw new Error('Sunnah chapter not found');
    }
    const filename = `${collection}-${number}.json`;
    const key = `${catalog.sha256}:${filename}`;
    const cached = this.chapters.get(key);
    if (cached) {
      this.chapters.delete(key);
      this.chapters.set(key, cached);
      return cached;
    }
    const chapter = JSON.parse(await readFile(path.join(this.root, catalog.sha256, filename), 'utf8')) as SunnahChapter;
    this.chapters.set(key, chapter);
    if (this.chapters.size > 3) this.chapters.delete(this.chapters.keys().next().value!);
    return chapter;
  }
}
