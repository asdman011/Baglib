import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { copyFile, mkdir, rename, rm, stat, statfs, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import {
  DATA_EXPORT_MAX_ZIP_PART_BYTES,
  type DataExportManifest,
  type DataExportManifestFile,
  type DataExportWarning,
} from '../../shared/data-export';
import { MAX_ZIP_BYTES, writeZip, type ZipSource } from './sync/zip-file';

export type PlannedEntrySource =
  | { kind: 'buffer'; data: Buffer }
  | { kind: 'file'; filePath: string; sizeBytes: number };

export interface PlannedExportEntry {
  /** Normalized forward-slash inner path (already sanitized and deduplicated). */
  path: string;
  source: PlannedEntrySource;
  /** True for already-compressed formats (store method 0 in ZIP); false for deflate. */
  store: boolean;
  /** Text entries live in part 1 of a multi-part ZIP; bookFile entries spill to later parts. */
  category: 'text' | 'bookFile';
  /** Optional metadata used if a file exceeds the ZIP part cap. */
  workId?: string;
  title?: string;
}

export interface SinkProgressUpdate {
  item?: string;
  bytesDone: number;
  bytesTotal: number;
  itemsDone: number;
  itemsTotal: number;
}

export interface ExportMetaPayload {
  readme: string;
  manifest: DataExportManifest;
}

export interface ExportSinkCallbacks {
  buildReadme: (context: {
    archiveParts?: readonly string[];
    extraWarnings: readonly DataExportWarning[];
  }) => string;
  buildManifest: (context: {
    files: readonly DataExportManifestFile[];
    archiveParts?: readonly string[];
    extraWarnings: readonly DataExportWarning[];
  }) => DataExportManifest;
}

export interface ExportSinkResult {
  outputPaths: string[];
  totalBytes: number;
  files: DataExportManifestFile[];
  archiveParts?: string[];
  extraWarnings: DataExportWarning[];
}

export interface ExportSinkOptions {
  signal?: AbortSignal;
  onProgress?: (update: SinkProgressUpdate) => void;
}

export interface ExportSink {
  write(
    entries: readonly PlannedExportEntry[],
    callbacks: ExportSinkCallbacks,
    options?: ExportSinkOptions,
  ): Promise<ExportSinkResult>;
}

export class InsufficientSpaceError extends Error {
  readonly code = 'insufficient-space';
  readonly requiredBytes: number;
  readonly availableBytes: number;

  constructor(requiredBytes: number, availableBytes: number) {
    super(`insufficient-space: need ${requiredBytes} bytes, only ${availableBytes} bytes available`);
    this.name = 'InsufficientSpaceError';
    this.requiredBytes = requiredBytes;
    this.availableBytes = availableBytes;
  }
}

function checkAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new Error('cancelled');
  }
}

export function sha256Buffer(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

export async function sha256File(
  filePath: string,
  signal?: AbortSignal,
): Promise<{ bytes: number; sha256: string }> {
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const chunk of createReadStream(filePath, { highWaterMark: 1024 * 1024 })) {
    checkAborted(signal);
    const buf = chunk as Buffer;
    hash.update(buf);
    bytes += buf.length;
  }
  return { bytes, sha256: hash.digest('hex') };
}

export async function movePathAtomic(fromPath: string, toPath: string): Promise<void> {
  try {
    await rename(fromPath, toPath);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === 'EXDEV') {
      await copyFile(fromPath, toPath);
      await rm(fromPath, { recursive: true, force: true });
      return;
    }
    throw error;
  }
}

function findNearestExistingDir(targetPath: string): string {
  let current = path.resolve(targetPath);
  for (let depth = 0; depth < 64; depth += 1) {
    if (existsSync(current)) return current;
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return path.dirname(path.resolve(targetPath));
}

/**
 * Checks free disk space on the target filesystem using `fs.promises.statfs` and throws
 * `InsufficientSpaceError` if available bytes are lower than `requiredBytes`.
 */
export async function checkTargetFreeSpace(
  targetPath: string,
  requiredBytes: number,
  overrideAvailableBytes?: number,
): Promise<{ availableBytes: number; requiredBytes: number }> {
  const safeRequired = Math.max(0, Math.ceil(requiredBytes));
  if (typeof overrideAvailableBytes === 'number' && Number.isFinite(overrideAvailableBytes)) {
    if (overrideAvailableBytes < safeRequired) {
      throw new InsufficientSpaceError(safeRequired, overrideAvailableBytes);
    }
    return { availableBytes: overrideAvailableBytes, requiredBytes: safeRequired };
  }

  const probeDir = findNearestExistingDir(path.dirname(targetPath));
  const stats = await statfs(probeDir);
  const availableBytes = Number(stats.bavail) * Number(stats.bsize);
  if (Number.isFinite(availableBytes) && availableBytes < safeRequired) {
    throw new InsufficientSpaceError(safeRequired, availableBytes);
  }
  return { availableBytes, requiredBytes: safeRequired };
}

export function entrySizeBytes(entry: PlannedExportEntry): number {
  return entry.source.kind === 'buffer' ? entry.source.data.length : entry.source.sizeBytes;
}

/**
 * Streams all planned entries into a sibling temporary folder, computes SHA-256 on the fly,
 * writes `README.md` and `manifest.json`, and atomically renames the folder into place.
 */
export class FolderSink implements ExportSink {
  constructor(
    private readonly targetDir: string,
    private readonly runId: string,
  ) {}

  async write(
    entries: readonly PlannedExportEntry[],
    callbacks: ExportSinkCallbacks,
    options: ExportSinkOptions = {},
  ): Promise<ExportSinkResult> {
    const { signal, onProgress } = options;
    checkAborted(signal);

    const parentDir = path.dirname(this.targetDir);
    await mkdir(parentDir, { recursive: true });
    const tempDir = path.join(parentDir, `.baglib-export-${this.runId}.tmp`);
    await mkdir(tempDir, { recursive: true });

    const bytesTotal = Math.max(
      1,
      entries.reduce((sum, entry) => sum + entrySizeBytes(entry), 0),
    );
    const itemsTotal = Math.max(1, entries.length + 2);
    let bytesDone = 0;
    let itemsDone = 0;

    const writtenFiles: DataExportManifestFile[] = [];

    try {
      for (const entry of entries) {
        checkAborted(signal);
        const destPath = path.join(tempDir, ...entry.path.split('/'));
        await mkdir(path.dirname(destPath), { recursive: true });

        if (entry.source.kind === 'buffer') {
          const data = entry.source.data;
          await writeFile(destPath, data);
          bytesDone += data.length;
          itemsDone += 1;
          writtenFiles.push({
            path: entry.path,
            bytes: data.length,
            sha256: sha256Buffer(data),
          });
          onProgress?.({
            item: entry.path,
            bytesDone: Math.min(bytesDone, bytesTotal),
            bytesTotal,
            itemsDone,
            itemsTotal,
          });
        } else {
          const hash = createHash('sha256');
          let entryBytes = 0;
          const meter = new Transform({
            transform(chunk: Buffer, _encoding, done) {
              if (signal?.aborted) {
                done(new Error('cancelled'));
                return;
              }
              hash.update(chunk);
              entryBytes += chunk.length;
              bytesDone += chunk.length;
              onProgress?.({
                item: entry.path,
                bytesDone: Math.min(bytesDone, bytesTotal),
                bytesTotal,
                itemsDone,
                itemsTotal,
              });
              done(null, chunk);
            },
          });
          const input = createReadStream(entry.source.filePath, { highWaterMark: 1024 * 1024 });
          const output = createWriteStream(destPath, { flags: 'wx' });
          try {
            await pipeline(input, meter, output, { signal });
          } catch (error) {
            if (signal?.aborted) throw new Error('cancelled');
            throw error;
          }
          itemsDone += 1;
          writtenFiles.push({
            path: entry.path,
            bytes: entryBytes,
            sha256: hash.digest('hex'),
          });
          onProgress?.({
            item: entry.path,
            bytesDone: Math.min(bytesDone, bytesTotal),
            bytesTotal,
            itemsDone,
            itemsTotal,
          });
        }
      }

      checkAborted(signal);
      const readmeText = callbacks.buildReadme({ archiveParts: undefined, extraWarnings: [] });
      const readmeBuf = Buffer.from(readmeText, 'utf8');
      await writeFile(path.join(tempDir, 'README.md'), readmeBuf);
      writtenFiles.unshift({
        path: 'README.md',
        bytes: readmeBuf.length,
        sha256: sha256Buffer(readmeBuf),
      });
      itemsDone += 1;
      onProgress?.({
        item: 'README.md',
        bytesDone: bytesTotal,
        bytesTotal,
        itemsDone,
        itemsTotal,
      });

      const manifest = callbacks.buildManifest({
        files: writtenFiles,
        archiveParts: undefined,
        extraWarnings: [],
      });
      const manifestBuf = Buffer.from(JSON.stringify(manifest, null, 2), 'utf8');
      await writeFile(path.join(tempDir, 'manifest.json'), manifestBuf);
      itemsDone += 1;
      onProgress?.({
        item: 'manifest.json',
        bytesDone: bytesTotal,
        bytesTotal,
        itemsDone,
        itemsTotal,
      });

      checkAborted(signal);
      await movePathAtomic(tempDir, this.targetDir);

      const totalBytes =
        writtenFiles.reduce((sum, f) => sum + f.bytes, 0) + manifestBuf.length;

      return {
        outputPaths: [this.targetDir],
        totalBytes,
        files: writtenFiles,
        extraWarnings: [],
      };
    } catch (error) {
      await rm(tempDir, { recursive: true, force: true }).catch(() => {});
      throw error;
    }
  }
}

/** Worst-case byte contribution of one entry inside a ZIP32 archive (local header + data + central directory). */
function entryZipOverheadBytes(entryPath: string, rawBytes: number, store: boolean): number {
  const nameBytes = Buffer.byteLength(entryPath, 'utf8');
  const deflateWorst = store ? 0 : Math.ceil(rawBytes * 0.001) + 64;
  return 30 + nameBytes + rawBytes + deflateWorst + 46 + nameBytes;
}

const ZIP_EOCD_BYTES = 22;

function toZipSource(entry: PlannedExportEntry): ZipSource {
  if (entry.source.kind === 'buffer') {
    return { name: entry.path, data: entry.source.data, store: entry.store };
  }
  return { name: entry.path, file: entry.source.filePath, store: entry.store };
}

/**
 * Streams planned entries into a standalone ZIP archive or Google-Takeout-style independent
 * parts (`...-001.zip`, `...-002.zip`, ...) each at most `maxPartBytes` (default 4 GB, no ZIP64).
 *
 * Part 1 always holds `README.md`, `manifest.json`, and all text entries; later parts hold
 * book files. Every part is written to a temp file first and renamed only when all parts succeed.
 */
export class ZipSink implements ExportSink {
  private readonly maxPartBytes: number;

  constructor(
    private readonly targetZipPath: string,
    private readonly runId: string,
    maxPartBytes: number = DATA_EXPORT_MAX_ZIP_PART_BYTES,
  ) {
    this.maxPartBytes = Math.max(
      16 * 1024,
      Math.min(maxPartBytes, MAX_ZIP_BYTES - 65536),
    );
  }

  private partitionEntries(entries: readonly PlannedExportEntry[]): {
    parts: PlannedExportEntry[][];
    extraWarnings: DataExportWarning[];
  } {
    const extraWarnings: DataExportWarning[] = [];
    const textEntries = entries.filter(e => e.category === 'text');
    const bookEntries = entries.filter(e => e.category === 'bookFile');

    // Estimate metadata budget (README.md + manifest.json) inside Part 1.
    // Deflated README + manifest JSON is compact, but reserve safely so Part 1 never exceeds cap.
    const estimatedMetaBytes = Math.min(
      Math.floor(this.maxPartBytes * 0.45),
      Math.max(4096, 3072 + entries.length * 160),
    );
    const part1Budget = Math.max(4096, this.maxPartBytes - ZIP_EOCD_BYTES - estimatedMetaBytes);
    const laterPartBudget = Math.max(4096, this.maxPartBytes - ZIP_EOCD_BYTES);

    const allSize = entries.reduce(
      (sum, entry) => sum + entryZipOverheadBytes(entry.path, entrySizeBytes(entry), entry.store),
      0,
    );

    if (allSize <= part1Budget) {
      return { parts: [[...entries]], extraWarnings };
    }

    // Multi-part Google-Takeout style: Part 1 holds README, manifest, and all text entries.
    const parts: PlannedExportEntry[][] = [[]];
    let part1Used = 0;

    for (const entry of textEntries) {
      const cost = entryZipOverheadBytes(entry.path, entrySizeBytes(entry), entry.store);
      if (parts[0].length === 0 || part1Used + cost <= part1Budget) {
        parts[0].push(entry);
        part1Used += cost;
      } else {
        // Rare fallback if text alone exceeds a tiny cap: pack into subsequent part(s).
        let placed = false;
        for (let i = 1; i < parts.length; i += 1) {
          const used = parts[i].reduce(
            (s, e) => s + entryZipOverheadBytes(e.path, entrySizeBytes(e), e.store),
            0,
          );
          if (used + cost <= laterPartBudget) {
            parts[i].push(entry);
            placed = true;
            break;
          }
        }
        if (!placed) {
          parts.push([entry]);
        }
      }
    }

    // Later parts hold digital book copies, packed greedily so no part exceeds maxPartBytes.
    let currentPart: PlannedExportEntry[] = [];
    let currentUsed = 0;

    for (const entry of bookEntries) {
      const cost = entryZipOverheadBytes(entry.path, entrySizeBytes(entry), entry.store);
      if (cost > laterPartBudget) {
        extraWarnings.push({
          code: 'book-file-too-large-for-zip',
          message: `Skipped "${entry.path}" because it exceeds the single ZIP part size limit (${this.maxPartBytes} bytes). Use folder export to include it.`,
          workId: entry.workId,
          title: entry.title,
          path: entry.path,
        });
        continue;
      }
      if (currentPart.length > 0 && currentUsed + cost > laterPartBudget) {
        parts.push(currentPart);
        currentPart = [];
        currentUsed = 0;
      }
      currentPart.push(entry);
      currentUsed += cost;
    }

    if (currentPart.length > 0) {
      parts.push(currentPart);
    }

    return { parts, extraWarnings };
  }

  private buildPartPaths(partCount: number): { finalPaths: string[]; archiveParts?: string[] } {
    if (partCount <= 1) {
      return { finalPaths: [this.targetZipPath], archiveParts: undefined };
    }
    const base = this.targetZipPath.replace(/\.zip$/iu, '');
    const finalPaths = Array.from(
      { length: partCount },
      (_, idx) => `${base}-${String(idx + 1).padStart(3, '0')}.zip`,
    );
    return {
      finalPaths,
      archiveParts: finalPaths.map(p => path.basename(p)),
    };
  }

  async write(
    entries: readonly PlannedExportEntry[],
    callbacks: ExportSinkCallbacks,
    options: ExportSinkOptions = {},
  ): Promise<ExportSinkResult> {
    const { signal, onProgress } = options;
    checkAborted(signal);

    const parentDir = path.dirname(this.targetZipPath);
    await mkdir(parentDir, { recursive: true });

    const { parts, extraWarnings } = this.partitionEntries(entries);
    const { finalPaths, archiveParts } = this.buildPartPaths(parts.length);

    const includedEntries = parts.flat();
    const bytesTotal = Math.max(
      1,
      includedEntries.reduce((sum, entry) => sum + entrySizeBytes(entry), 0),
    );
    const itemsTotal = Math.max(1, includedEntries.length + 2);

    const tempPaths = finalPaths.map((_, idx) =>
      path.join(
        parentDir,
        `.baglib-export-${this.runId}-p${String(idx + 1).padStart(3, '0')}.tmp`,
      ),
    );
    const renamedPaths: string[] = [];

    let completedBytesBeforePart = 0;
    let itemsDone = 0;

    try {
      const partFilesByIndex: DataExportManifestFile[][] = Array.from(
        { length: parts.length },
        () => [],
      );

      // Step 1: Write Parts 2..N FIRST so we capture their exact streaming SHA-256 in a single pass
      // before assembling manifest.json for Part 1.
      for (let partIdx = 1; partIdx < parts.length; partIdx += 1) {
        checkAborted(signal);
        const partEntries = parts[partIdx];
        const partLabel = archiveParts?.[partIdx];
        const zipSources = partEntries.map(toZipSource);
        const partRawBytes = partEntries.reduce((s, e) => s + entrySizeBytes(e), 0);

        const zipped = await writeZip(tempPaths[partIdx], zipSources, signal, writtenInPart => {
          onProgress?.({
            item: partLabel ?? path.basename(finalPaths[partIdx]),
            bytesDone: Math.min(completedBytesBeforePart + writtenInPart, bytesTotal),
            bytesTotal,
            itemsDone,
            itemsTotal,
          });
        });

        const partStat = await stat(tempPaths[partIdx]);
        if (partStat.size > this.maxPartBytes) {
          throw new Error('too-large');
        }

        completedBytesBeforePart += partRawBytes;
        itemsDone += partEntries.length;
        partFilesByIndex[partIdx] = zipped.map(z => ({
          path: z.name,
          bytes: z.bytes,
          sha256: z.sha256,
          ...(partLabel ? { part: partLabel } : {}),
        }));
        onProgress?.({
          item: partLabel ?? path.basename(finalPaths[partIdx]),
          bytesDone: Math.min(completedBytesBeforePart, bytesTotal),
          bytesTotal,
          itemsDone,
          itemsTotal,
        });
      }

      // Step 2: Hash Part 1 entries, build README.md + manifest.json, and write Part 1.
      checkAborted(signal);
      const part1Entries = parts[0] ?? [];
      const part1Label = archiveParts?.[0];
      const part1Described: DataExportManifestFile[] = [];

      for (const entry of part1Entries) {
        checkAborted(signal);
        if (entry.source.kind === 'buffer') {
          part1Described.push({
            path: entry.path,
            bytes: entry.source.data.length,
            sha256: sha256Buffer(entry.source.data),
            ...(part1Label ? { part: part1Label } : {}),
          });
        } else {
          const hashed = await sha256File(entry.source.filePath, signal);
          part1Described.push({
            path: entry.path,
            bytes: hashed.bytes,
            sha256: hashed.sha256,
            ...(part1Label ? { part: part1Label } : {}),
          });
        }
      }

      const readmeText = callbacks.buildReadme({ archiveParts, extraWarnings });
      const readmeBuf = Buffer.from(readmeText, 'utf8');
      const readmeFile: DataExportManifestFile = {
        path: 'README.md',
        bytes: readmeBuf.length,
        sha256: sha256Buffer(readmeBuf),
        ...(part1Label ? { part: part1Label } : {}),
      };

      const allManifestFiles: DataExportManifestFile[] = [
        readmeFile,
        ...part1Described,
        ...partFilesByIndex.slice(1).flat(),
      ];

      const manifest = callbacks.buildManifest({
        files: allManifestFiles,
        archiveParts,
        extraWarnings,
      });
      const manifestBuf = Buffer.from(JSON.stringify(manifest, null, 2), 'utf8');

      const part1Sources: ZipSource[] = [
        { name: 'README.md', data: readmeBuf, store: false },
        { name: 'manifest.json', data: manifestBuf, store: false },
        ...part1Entries.map(toZipSource),
      ];

      const zippedPart1 = await writeZip(tempPaths[0], part1Sources, signal, writtenInPart => {
        onProgress?.({
          item: part1Label ?? path.basename(finalPaths[0]),
          bytesDone: Math.min(completedBytesBeforePart + writtenInPart, bytesTotal),
          bytesTotal,
          itemsDone,
          itemsTotal,
        });
      });

      // Verify Part 1 content checksums didn't change between hashing and writing.
      for (let i = 0; i < part1Described.length; i += 1) {
        const written = zippedPart1[i + 2];
        if (!written || written.sha256 !== part1Described[i].sha256) {
          throw new Error('storage');
        }
      }

      const part1Stat = await stat(tempPaths[0]);
      if (part1Stat.size > this.maxPartBytes) {
        throw new Error('too-large');
      }

      itemsDone = itemsTotal;
      onProgress?.({
        item: part1Label ?? path.basename(finalPaths[0]),
        bytesDone: bytesTotal,
        bytesTotal,
        itemsDone,
        itemsTotal,
      });

      // Step 3: Atomically rename all temp ZIP parts to their final paths.
      checkAborted(signal);
      let totalArchiveBytes = 0;
      for (let i = 0; i < tempPaths.length; i += 1) {
        checkAborted(signal);
        totalArchiveBytes += (await stat(tempPaths[i])).size;
        await movePathAtomic(tempPaths[i], finalPaths[i]);
        renamedPaths.push(finalPaths[i]);
      }

      return {
        outputPaths: finalPaths,
        totalBytes: totalArchiveBytes,
        files: allManifestFiles,
        archiveParts,
        extraWarnings,
      };
    } catch (error) {
      for (const tmp of tempPaths) {
        await rm(tmp, { force: true }).catch(() => {});
      }
      for (const created of renamedPaths) {
        await rm(created, { force: true }).catch(() => {});
      }
      throw error;
    }
  }
}
