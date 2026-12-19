import { BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { access, readFile, writeFile } from 'fs/promises';
import { renderDocxToViewPdf } from '../services/digital/docx-view.service';
import { PdfPackagerService } from '../services/clipper/pdf-packager.service';
import { renderHtmlToPdf } from '../services/pdf-editor/weasyprint';
import type { PdfExportBookInput, PdfExportHtmlInput, PdfExportResult } from '../../shared/types/web-clipper';

async function saveRenderedPdf(event: IpcMainInvokeEvent, suggestedName: string, render: () => Promise<Buffer>): Promise<PdfExportResult> {
  const owner = BrowserWindow.fromWebContents(event.sender);
  const defaultPath = `${suggestedName.replace(/[\\/:*?"<>|]+/g, '_').trim().slice(0, 120) || 'document'}.pdf`;
  const options = { defaultPath, filters: [{ name: 'PDF', extensions: ['pdf'] }] };
  const choice = await (owner ? dialog.showSaveDialog(owner, options) : dialog.showSaveDialog(options));
  if (choice.canceled || !choice.filePath) return { ok: false, error: 'cancelled' };
  try {
    const data = await render();
    await writeFile(choice.filePath, data);
    return { ok: true, filePath: choice.filePath };
  } catch (error) {
    return { ok: false, error: (error as Error).message === 'engine-missing' ? 'engine-missing' : 'engine-failed' };
  }
}

export function registerPdfExportIpcHandlers(): void {
  ipcMain.handle('pdf-export:book', (event, input: PdfExportBookInput) => {
    if (typeof input?.title !== 'string' || !Array.isArray(input.chapters) || input.chapters.length === 0) return { ok: false, error: 'engine-failed' };
    return saveRenderedPdf(event, input.title, () => PdfPackagerService.getInstance().packageChapters(input.chapters, input));
  });

  // KEY-751: a Word file is shown through a PDF made from it; Convert to PDF saves that PDF where the reader chooses.
  ipcMain.handle('pdf-export:docx', async (event, input: { filePath?: unknown; title?: unknown }) => {
    if (typeof input?.filePath !== 'string' || !/\.docx$/i.test(input.filePath)) return { ok: false, error: 'engine-failed' };
    const source = input.filePath;
    try { await access(source); } catch { return { ok: false, error: 'engine-failed' }; }
    const name = typeof input.title === 'string' && input.title.trim() ? input.title : source.replace(/^.*[\\/]/, '').replace(/\.docx$/i, '');
    return saveRenderedPdf(event, name, async () => readFile((await renderDocxToViewPdf(source)).pdfPath));
  });

  ipcMain.handle('pdf-export:html', (event, input: PdfExportHtmlInput) => {
    if (typeof input?.html !== 'string') return { ok: false, error: 'engine-failed' };
    return saveRenderedPdf(event, input.fileName, () => renderHtmlToPdf(input.html));
  });
}
