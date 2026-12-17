import { BrowserWindow, type WebContents } from 'electron';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { ResearchEditorAssets } from '../../shared/research-editor';
import { toEditorMarkdown } from '../../shared/note-editor-markdown';
import { notePictures } from '../../shared/note-pictures';
import { noteMarkdownHash, type StudyNoteCanvas } from '../../shared/study-notes';

/**
 * KEY-736: a note's canvas printed to one PDF page.
 *
 * The block editor opens the canvas in a hidden window, the window takes the size of everything drawn on it, and
 * Chromium prints that one page. Text stays text (sharp, searchable, Arabic shaped as on screen), and shapes are drawn
 * at up to three times the screen's resolution.
 */
export const CANVAS_PAGE_PADDING = 32;
/** A PDF page may be 200 inches at most (19,200 CSS pixels); a larger canvas is shown smaller. */
const MAX_PAGE_SIDE = 14_000;
/** The drawing surface is kept under this many device pixels, so a large canvas never runs out of memory. */
const MAX_DEVICE_PIXELS = 48_000_000;
const STEP_MS = 30_000;

export interface CanvasArea { x: number; y: number; w: number; h: number }

/** The page for an area of the canvas: its size in CSS pixels, the zoom it is shown at and the resolution it is drawn at. */
export function canvasPage(area: CanvasArea): { width: number; height: number; zoom: number; scale: number } {
  const room = MAX_PAGE_SIDE - 2 * CANVAS_PAGE_PADDING;
  const zoom = Math.max(0.1, Math.min(1, room / Math.max(area.w, 1), room / Math.max(area.h, 1)));
  const width = Math.ceil(Math.max(area.w, 1) * zoom + 2 * CANVAS_PAGE_PADDING);
  const height = Math.ceil(Math.max(area.h, 1) * zoom + 2 * CANVAS_PAGE_PADDING);
  const scale = Math.max(1, Math.min(3, Math.sqrt(MAX_DEVICE_PIXELS / (width * height))));
  return { width, height, zoom, scale: Math.floor(scale * 100) / 100 };
}

/** The pictures a canvas shows: those placed on it and those in the note's text. */
export function canvasPictureIds(snapshot: string, markdown: string): string[] {
  const placed = [...snapshot.matchAll(/"sourceId"\s*:\s*"([a-zA-Z0-9_-]{1,128}={0,2})"/gu)].map(match => match[1]);
  return [...new Set([...placed, ...notePictures(markdown).map(picture => picture.id)])];
}

/** A file name that is not taken yet: "name.pdf", then "name (2).pdf" and so on. */
export function freeFileName(file: string, taken: (file: string) => boolean = existsSync): string {
  if (!taken(file)) return file;
  const { dir, name, ext } = path.parse(file);
  for (let index = 2; index < 1000; index++) {
    const next = path.join(dir, `${name} (${index})${ext}`);
    if (!taken(next)) return next;
  }
  throw new Error('no-free-name');
}

const withTimeout = <T>(work: Promise<T>, label: string): Promise<T> => new Promise<T>((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`canvas-print-timeout:${label}`)), STEP_MS);
  work.then(value => { clearTimeout(timer); resolve(value); }, error => { clearTimeout(timer); reject(error); });
});

/** Prints canvases one after another in one hidden window; `close` when done. */
export class CanvasPrinter {
  private window: BrowserWindow | null = null;

  constructor(private readonly editorUrl: string, private readonly assets: ResearchEditorAssets) {}

  private async contents(): Promise<WebContents> {
    if (this.window && !this.window.isDestroyed()) return this.window.webContents;
    const window = new BrowserWindow({
      show: false,
      width: 1200,
      height: 800,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
    });
    this.window = window;
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    await withTimeout(window.loadURL(this.editorUrl), 'load');
    for (let tries = 0; ; tries++) {
      const state = await window.webContents.executeJavaScript('document.documentElement.dataset.researchEditorReady || ""', true);
      if (state === 'true') break;
      if (state === 'error' || tries > 150) throw new Error('canvas-editor-not-ready');
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    return window.webContents;
  }

  /** The note's canvas as one PDF page, or null when nothing is drawn on it. */
  async print(markdown: string, canvas: Pick<StudyNoteCanvas, 'snapshot' | 'markdownHash'>): Promise<Buffer | null> {
    const contents = await this.contents();
    const pictures: { id: string; type: string; data: string }[] = [];
    for (const id of canvasPictureIds(canvas.snapshot, markdown)) {
      const value = await this.assets.get(id).catch(() => null);
      if (value) pictures.push({ id, type: value.type, data: Buffer.from(value.bytes).toString('base64') });
    }
    const input = { snapshot: canvas.snapshot, markdown: toEditorMarkdown(markdown), textMatches: canvas.markdownHash === noteMarkdownHash(markdown), pictures };
    const area = await withTimeout(contents.executeJavaScript(`window.__baglibResearchEditor.printCanvas(${JSON.stringify(input)})`, true), 'open') as CanvasArea | null;
    if (!area || !(area.w > 0) || !(area.h > 0)) return null;
    const page = canvasPage(area);
    // The window takes the page's size itself: printing lays the page out at the window's real size.
    this.window!.setContentSize(page.width, page.height);
    contents.enableDeviceEmulation({
      screenPosition: 'desktop',
      screenSize: { width: page.width, height: page.height },
      viewPosition: { x: 0, y: 0 },
      deviceScaleFactor: page.scale,
      viewSize: { width: page.width, height: page.height },
      scale: 1,
    });
    try {
      // The canvas is opened again at the page's size, so every part of the editor starts with that size.
      await new Promise(resolve => setTimeout(resolve, 300));
      await withTimeout(contents.executeJavaScript(`window.__baglibResearchEditor.printCanvas(${JSON.stringify(input)})`, true), 'reopen');
      for (let tries = 0; tries < 50; tries++) {
        const shown = await withTimeout(contents.executeJavaScript(`window.__baglibResearchEditor.frameCanvas(${JSON.stringify(area)}, ${page.zoom})`, true), 'frame') as { width: number; height: number };
        if (Math.abs(shown.width - page.width) <= 1 && Math.abs(shown.height - page.height) <= 1) break;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      await contents.executeJavaScript('window.__baglibResearchEditor.holdCanvas()', true);
      const pdf = await withTimeout(contents.printToPDF({
        printBackground: true,
        preferCSSPageSize: false,
        pageSize: { width: page.width / 96, height: page.height / 96 },
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
        scale: 1,
      }), 'print');
      return Buffer.from(pdf);
    } finally {
      contents.disableDeviceEmulation();
    }
  }

  close(): void {
    if (this.window && !this.window.isDestroyed()) this.window.destroy();
    this.window = null;
  }
}
