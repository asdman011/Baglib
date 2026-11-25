import fs from 'node:fs';
import path from 'node:path';
import { ATHAN_DOWNLOAD_BASE, ATHAN_DOWNLOADABLE } from '../../../shared/athan-calculator';
import type { AthanRecordingInfo } from '../../../shared/types/athan';

/**
 * KEY-465: athan recordings downloaded on demand from praytimes.org instead of shipping in the installer.
 * Files live in <userData>/athan-recordings/<id>.mp3. Only ids from ATHAN_DOWNLOADABLE are accepted, so the
 * renderer can never point a download at another address or a file at another path.
 */

const MAX_BYTES = 25 * 1024 * 1024;

export function recordingFileUrl(filePath: string): string {
  return `baglib-asset://${encodeURI(filePath.replace(/\\/g, '/')).replace(/#/g, '%23').replace(/\?/g, '%3F')}`;
}

/** An mp3 starts with an ID3 tag or an MPEG frame sync (0xFFEx). */
export function looksLikeMp3(head: Uint8Array): boolean {
  if (head.length < 3) return false;
  if (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) return true;
  return head[0] === 0xff && (head[1]! & 0xe0) === 0xe0;
}

export class AthanRecordingStore {
  private active = new Map<string, AbortController>();

  constructor(private readonly dir: string, private readonly request: typeof fetch = fetch) {}

  private entry(id: string) {
    const item = ATHAN_DOWNLOADABLE.find(candidate => candidate.id === id);
    if (!item) throw new Error('unknown-recording');
    return item;
  }

  filePath(id: string): string {
    this.entry(id);
    return path.join(this.dir, `${id}.mp3`);
  }

  list(): AthanRecordingInfo[] {
    return ATHAN_DOWNLOADABLE.map(item => {
      const file = path.join(this.dir, `${item.id}.mp3`);
      let bytes = 0;
      try { bytes = fs.statSync(file).size; } catch { /* not downloaded */ }
      return { id: item.id, en: item.en, ar: item.ar, downloaded: bytes > 0, bytes, url: bytes > 0 ? recordingFileUrl(file) : undefined, downloading: this.active.has(item.id) };
    });
  }

  async download(id: string, onProgress?: (received: number, total: number) => void): Promise<AthanRecordingInfo> {
    const item = this.entry(id);
    if (this.active.has(id)) throw new Error('already-downloading');
    const controller = new AbortController();
    this.active.set(id, controller);
    fs.mkdirSync(this.dir, { recursive: true });
    const target = this.filePath(id);
    const temp = `${target}.part`;
    try {
      const response = await this.request(`${ATHAN_DOWNLOAD_BASE}${item.file}`, { signal: controller.signal, redirect: 'follow' });
      if (!response.ok || !response.body) throw new Error(`download-failed-${response.status}`);
      const total = Number(response.headers.get('content-length') ?? 0);
      if (total > MAX_BYTES) throw new Error('too-large');
      const reader = response.body.getReader();
      const out = fs.createWriteStream(temp);
      let received = 0;
      let head: Uint8Array | null = null;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!head) {
            head = value.subarray(0, 4);
            if (!looksLikeMp3(head)) throw new Error('not-audio');
          }
          received += value.length;
          if (received > MAX_BYTES) throw new Error('too-large');
          if (!out.write(value)) await new Promise<void>(resolve => out.once('drain', () => resolve()));
          onProgress?.(received, total);
        }
      } finally {
        await new Promise<void>(resolve => out.end(() => resolve()));
      }
      if (!received) throw new Error('empty');
      fs.renameSync(temp, target);
      return this.list().find(entry => entry.id === id)!;
    } catch (error) {
      try { fs.rmSync(temp, { force: true }); } catch { /* ignore */ }
      throw controller.signal.aborted ? new Error('cancelled') : error;
    } finally {
      this.active.delete(id);
    }
  }

  cancel(id: string): boolean {
    const controller = this.active.get(id);
    controller?.abort();
    return Boolean(controller);
  }

  remove(id: string): AthanRecordingInfo[] {
    fs.rmSync(this.filePath(id), { force: true });
    return this.list();
  }
}
