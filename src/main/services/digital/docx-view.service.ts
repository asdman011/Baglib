import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app, BrowserWindow } from 'electron';
import { docxToPrintableHtml } from '../../../shared/docx-view';

export interface DocxViewPdfResult {
  pdfPath: string;
  cached: boolean;
}

const inFlight = new Map<string, Promise<DocxViewPdfResult>>();

function cacheDirectory(): string {
  const dir = path.join(app.getPath('userData'), 'docx-view-cache');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function cacheKeyFor(resolvedPath: string, stat: fs.Stats): string {
  return crypto
    .createHash('sha256')
    .update(`${resolvedPath}|${stat.size}|${stat.mtimeMs}|v1`)
    .digest('hex');
}

async function renderHtmlToPdfBuffer(html: string): Promise<Buffer> {
  const tempHtml = path.join(os.tmpdir(), `baglib-docx-view-${crypto.randomUUID()}.html`);
  fs.writeFileSync(tempHtml, html, 'utf-8');

  const win = new BrowserWindow({
    show: false,
    width: 900,
    height: 1200,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      javascript: false,
      backgroundThrottling: false,
    },
  });

  try {
    await win.loadFile(tempHtml);
    const pdfData = await win.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: true,
    });
    return Buffer.from(pdfData);
  } finally {
    if (!win.isDestroyed()) {
      win.destroy();
    }
    try {
      if (fs.existsSync(tempHtml)) fs.unlinkSync(tempHtml);
    } catch {
      // ignore temp file cleanup failures
    }
  }
}

/**
 * Render an imported `.docx` file to a cached, view-only PDF under `userData/docx-view-cache`.
 * Never modifies or overwrites the user's original `.docx` file.
 */
export async function renderDocxToViewPdf(filePath: string): Promise<DocxViewPdfResult> {
  const resolvedPath = path.resolve(filePath);
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`DOCX file not found: ${resolvedPath}`);
  }
  if (path.extname(resolvedPath).toLowerCase() !== '.docx') {
    throw new Error(`Not a DOCX file: ${resolvedPath}`);
  }

  const stat = fs.statSync(resolvedPath);
  const key = cacheKeyFor(resolvedPath, stat);
  const targetPdf = path.join(cacheDirectory(), `${key}.pdf`);

  if (fs.existsSync(targetPdf) && fs.statSync(targetPdf).size > 0) {
    return { pdfPath: targetPdf, cached: true };
  }

  const existing = inFlight.get(key);
  if (existing) return existing;

  const task = (async (): Promise<DocxViewPdfResult> => {
    const bytes = new Uint8Array(fs.readFileSync(resolvedPath));
    const title = path.basename(resolvedPath, path.extname(resolvedPath));
    const html = docxToPrintableHtml(bytes, { title });
    const pdfBuffer = await renderHtmlToPdfBuffer(html);

    const tmpPdf = `${targetPdf}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPdf, pdfBuffer);
    fs.renameSync(tmpPdf, targetPdf);
    return { pdfPath: targetPdf, cached: false };
  })().finally(() => {
    inFlight.delete(key);
  });

  inFlight.set(key, task);
  return task;
}
