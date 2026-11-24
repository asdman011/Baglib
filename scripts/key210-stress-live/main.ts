import { app, BrowserWindow, protocol } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { streamAssetResponse } from '../../src/main/services/digital/asset-range';
import { readerAssetUrl } from '../../src/shared/utils/reader-asset-url';

const directory = process.env.BAGLIB_KEY210_DIR!;
const evidence = process.env.BAGLIB_KEY210_EVIDENCE!;
fs.mkdirSync(path.join(directory, 'profile'), { recursive: true });
app.setPath('userData', path.join(directory, 'profile'));
app.commandLine.appendSwitch('remote-debugging-port', '9311');
protocol.registerSchemesAsPrivileged([
  { scheme: 'baglib-asset', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

interface InputFile {
  filename: string;
  lang: string;
  path: string;
  bytes: number;
  pages: number;
  textLayer: string;
}

interface RangeStats {
  totalRequests: number;
  rangeRequests: number;
  bytesRequested: number;
}

void app.whenReady().then(async () => {
  const files = JSON.parse(fs.readFileSync(path.join(directory, 'inputs.json'), 'utf8')) as InputFile[];
  const allowed = new Map(files.map(file => [new URL(readerAssetUrl(file.filename)).href, file.filename]));
  const rangeTracker = new Map<string, RangeStats>();

  protocol.handle('baglib-asset', request => {
    const canonical = request.url.replace(/^baglib-asset:\/\/([a-z])\//iu, (_, drive: string) => `baglib-asset:///${drive.toUpperCase()}:/`);
    const filename = allowed.get(canonical);
    if (!filename) {
      console.error('Denied fixture URL', request.url, [...allowed.keys()]);
      return new Response(null, { status: 403 });
    }
    const entry = rangeTracker.get(filename) ?? { totalRequests: 0, rangeRequests: 0, bytesRequested: 0 };
    entry.totalRequests++;
    const rangeHeader = request.headers.get('range');
    if (rangeHeader) {
      entry.rangeRequests++;
      const m = /^bytes=(\d+)-(\d*)$/u.exec(rangeHeader.trim());
      if (m) {
        const start = Number(m[1]);
        const end = m[2] ? Number(m[2]) : start + 65535;
        if (end >= start) entry.bytesRequested += end - start + 1;
      }
    }
    rangeTracker.set(filename, entry);
    return streamAssetResponse(new Request(request.url, { method: request.method, headers: request.headers }), filename, 'application/pdf');
  });

  const win = new BrowserWindow({
    width: 1280,
    height: 900,
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  const errors: string[] = [];
  win.webContents.on('console-message', (_event, level, message) => {
    if (level >= 3) {
      errors.push(message);
      console.error('Renderer', message);
    }
  });

  const evaluate = <T = unknown>(code: string): Promise<T> => win.webContents.executeJavaScript(code, true) as Promise<T>;
  const until = async (code: string, maxTries = 400, stepMs = 50) => {
    for (let i = 0; i < maxTries; i++) {
      if (await evaluate<boolean>(code)) return;
      await pause(stepMs);
    }
    throw new Error('Timed out waiting for: ' + code);
  };

  const sampleMemory = async () => {
    const mainMem = process.memoryUsage();
    const rendererPid = win.webContents.getOSProcessId();
    const metrics = app.getAppMetrics();
    const rendererMetric = metrics.find(m => m.pid === rendererPid);
    const jsHeap = await evaluate<number | null>('window.stress?.jsHeapUsed?.() ?? null');
    return {
      mainRssMB: Math.round((mainMem.rss / (1024 * 1024)) * 10) / 10,
      mainHeapMB: Math.round((mainMem.heapUsed / (1024 * 1024)) * 10) / 10,
      rendererWorkingSetMB: rendererMetric ? Math.round((rendererMetric.memory.workingSetSize / 1024) * 10) / 10 : null,
      rendererJsHeapMB: jsHeap !== null ? Math.round((jsHeap / (1024 * 1024)) * 10) / 10 : null,
    };
  };

  const waitFirstPaint = async (url: string, viewMode: 'scrolled' | 'single' = 'scrolled') => {
    const t0 = performance.now();
    await evaluate(`window.stress.open(${JSON.stringify(url)}, { viewMode: ${JSON.stringify(viewMode)} })`);
    await until('!!window.stress.doc() && !!document.querySelector("canvas[data-pdf-painted-at]")', 600, 25);
    const ms = Math.round(performance.now() - t0);
    const usesRasterHost = await evaluate<boolean>('window.stress.doc().usesRasterHost');
    assert.equal(usesRasterHost, true, 'Must use real nested raster host');
    const numPages = await evaluate<number>('window.stress.doc().numPages');
    return { firstVisiblePageMs: ms, numPages };
  };

  const jumpAndMeasure = async (page: number) => {
    const t0 = performance.now();
    await evaluate(`window.stress.setPage(${page})`);
    await until(
      `!!document.querySelector('.pdf-page-holder[data-page-number="${page}"] canvas[data-pdf-painted-at]')`,
      400,
      25,
    );
    return Math.round(performance.now() - t0);
  };

  const report: Record<string, unknown> = { languages: {} };

  try {
    for (const lang of ['ar', 'en'] as const) {
      await win.loadFile(path.join(directory, 'index.html'), { query: { lang } });
      await until('!!window.stress');
      const baselineMem = await sampleMemory();
      const bookResults = [];

      for (const file of files) {
        const assetUrl = readerAssetUrl(file.filename);
        rangeTracker.set(file.filename, { totalRequests: 0, rangeRequests: 0, bytesRequested: 0 });

        // 1. Open book & measure first visible page
        const { firstVisiblePageMs, numPages } = await waitFirstPaint(assetUrl, 'scrolled');

        // 2. Jump to first / middle / last page
        const midPage = Math.max(1, Math.ceil(numPages / 2));
        const jumpMidMs = await jumpAndMeasure(midPage);
        if (file === files[0]) {
          fs.writeFileSync(
            path.join(evidence, `${lang}-stress-midpage.png`),
            (await win.webContents.capturePage()).toPNG(),
          );
        }
        const jumpLastMs = await jumpAndMeasure(numPages);
        const jumpFirstMs = await jumpAndMeasure(1);

        // 3. Fast scroll through 50+ pages (60 pages or numPages - 1)
        const targetScrollPages = Math.min(numPages, 65);
        const scrollStart = performance.now();
        await evaluate(`(async () => {
          const el = window.stress.scrollContainer();
          if (!el) throw new Error('Missing scrollContainer');
          const total = el.scrollHeight - el.clientHeight;
          const fraction = ${targetScrollPages} / Math.max(1, ${numPages});
          const maxScroll = Math.max(0, total * fraction);
          const steps = 30;
          for (let i = 1; i <= steps; i++) {
            el.scrollTop = Math.round((maxScroll * i) / steps);
            await new Promise(r => setTimeout(r, 25));
          }
        })()`);
        await until('window.stress.currentPage() > 1', 200, 25);
        await until(
          '(() => { const p = window.stress.currentPage(); return !!document.querySelector(`.pdf-page-holder[data-page-number="${p}"] canvas[data-pdf-painted-at]`); })()',
          400,
          25,
        );
        const fastScrollMs = Math.round(performance.now() - scrollStart);
        const scrolledToPage = await evaluate<number>('window.stress.currentPage()');

        // 4. Zoom in / out
        const zoomStart = performance.now();
        for (const z of [1.5, 2.0, 0.75, 1.0]) {
          await evaluate(`window.stress.setZoom(${z})`);
          await pause(80);
          await until(
            '(() => { const p = window.stress.currentPage(); return !!document.querySelector(`.pdf-page-holder[data-page-number="${p}"] canvas[data-pdf-painted-at]`); })()',
            200,
            25,
          );
        }
        const zoomCycleMs = Math.round(performance.now() - zoomStart);

        // 5. Open thumbnails & scroll thumbnails
        await evaluate('window.stress.setThumbnails(true)');
        await until('!!document.querySelector("[data-thumbnails]")');
        await evaluate('document.querySelector("[data-thumbnails]").scrollTop = 700');
        await pause(100);
        await until('!!document.querySelector("[data-thumbnails] img")', 300, 50);
        await evaluate('document.querySelector("[data-thumbnails]").scrollTop = 2000');
        await pause(250);
        await until(
          '(() => { const p = window.stress.currentPage(); return !!document.querySelector(`.pdf-page-holder[data-page-number="${p}"] canvas[data-pdf-painted-at]`); })()',
          200,
          25,
        );
        const renderedThumbs = await evaluate<number>('document.querySelectorAll("[data-thumbnails] img").length');

        if (file === files[0]) {
          fs.writeFileSync(
            path.join(evidence, `${lang}-stress-thumbnails.png`),
            (await win.webContents.capturePage()).toPNG(),
          );
        }

        const peakCache = await evaluate<{
          currentPages: number;
          currentBytes: number;
          peakPages: number;
          peakBytes: number;
          maxPages: number;
          maxBytes: number;
        }>('window.stress.cache()');
        assert.ok(peakCache.peakPages <= peakCache.maxPages, `Cache pages ${peakCache.peakPages} exceeded bound ${peakCache.maxPages}`);
        assert.ok(peakCache.peakBytes <= peakCache.maxBytes, `Cache bytes ${peakCache.peakBytes} exceeded bound ${peakCache.maxBytes}`);

        const peakMem = await sampleMemory();

        // 6. Close book & verify cleanup
        await evaluate('window.stress.close()');
        await until('!document.querySelector(".pdf-page-container")');
        const dispatchesBefore = await evaluate<number>('window.stress.stats.dispatches');
        await pause(500);
        const dispatchesAfter = await evaluate<number>('window.stress.stats.dispatches');
        assert.equal(dispatchesAfter, dispatchesBefore, 'No render dispatch after close');

        const cacheAfterClose = await evaluate<{ currentPages: number; currentBytes: number }>('window.stress.cache()');
        assert.equal(cacheAfterClose.currentPages, 0, 'Bitmap cache pages must be 0 after close');
        assert.equal(cacheAfterClose.currentBytes, 0, 'Bitmap cache bytes must be 0 after close');

        const afterCloseMem = await sampleMemory();
        const rStats = rangeTracker.get(file.filename)!;

        bookResults.push({
          path: file.path,
          lang: file.lang,
          bytes: file.bytes,
          pages: numPages,
          textLayer: file.textLayer,
          firstVisiblePageMs,
          jumpFirstMs,
          jumpMidMs,
          jumpLastMs,
          fastScrollMs,
          scrolledToPage,
          zoomCycleMs,
          renderedThumbs,
          peakCachePages: peakCache.peakPages,
          peakCacheMB: Math.round((peakCache.peakBytes / (1024 * 1024)) * 100) / 100,
          cacheBoundPages: peakCache.maxPages,
          cacheBoundMB: Math.round((peakCache.maxBytes / (1024 * 1024)) * 100) / 100,
          rangeRequests: rStats.rangeRequests,
          totalRequests: rStats.totalRequests,
          bytesRequestedKB: Math.round(rStats.bytesRequested / 1024),
          peakMem,
          afterCloseMem,
        });
      }

      // 7. Open and close the largest Arabic PDF 10 times
      const largestAr = files.filter(f => f.lang === 'ar').sort((a, b) => b.bytes - a.bytes)[0];
      const cycleTimes: number[] = [];
      let cyclePeakMem = baselineMem;
      for (let cycle = 0; cycle < 10; cycle++) {
        const { firstVisiblePageMs } = await waitFirstPaint(readerAssetUrl(largestAr.filename), 'single');
        cycleTimes.push(firstVisiblePageMs);
        const m = await sampleMemory();
        if ((m.rendererWorkingSetMB ?? 0) > (cyclePeakMem.rendererWorkingSetMB ?? 0)) cyclePeakMem = m;
        await evaluate('window.stress.close()');
        await until('!document.querySelector(".pdf-page-container")');
        await pause(450);
      }
      const cycleAfterCloseMem = await sampleMemory();

      // 8. Switch directly between all books without explicit close
      const switchTimes: { path: string; ms: number }[] = [];
      for (const file of files) {
        const { firstVisiblePageMs } = await waitFirstPaint(readerAssetUrl(file.filename), 'single');
        switchTimes.push({ path: file.path, ms: firstVisiblePageMs });
      }
      await evaluate('window.stress.close()');
      await until('!document.querySelector(".pdf-page-container")');
      await pause(500);
      const switchAfterCloseMem = await sampleMemory();

      const stats = await evaluate<{
        renders: number;
        rendersAfterClose: number;
        dispatches: number;
        dispatchesAfterDispose: number;
        destroyed: number;
        documents: number;
        errors: string[];
      }>('window.stress.stats');

      assert.equal(stats.rendersAfterClose, 0, 'rendersAfterClose must be 0');
      assert.equal(stats.dispatchesAfterDispose, 0, 'dispatchesAfterDispose must be 0');
      assert.equal(stats.destroyed, stats.documents, 'all opened documents must be destroyed');
      assert.deepEqual(stats.errors, [], 'renderer window errors must be 0');

      const sortedCycles = [...cycleTimes].sort((a, b) => a - b);
      (report.languages as Record<string, unknown>)[lang] = {
        baselineMem,
        books: bookResults,
        openClose10x: {
          file: largestAr.path,
          timesMs: cycleTimes,
          minMs: sortedCycles[0],
          medianMs: sortedCycles[Math.floor(sortedCycles.length / 2)],
          maxMs: sortedCycles[sortedCycles.length - 1],
          peakMem: cyclePeakMem,
          afterCloseMem: cycleAfterCloseMem,
        },
        bookSwitch: {
          timesMs: switchTimes,
          afterCloseMem: switchAfterCloseMem,
        },
        lifecycleStats: stats,
      };
    }

    assert.deepEqual(errors, [], 'console errors must be 0');
    report.rendererConsoleErrors = errors;
    fs.writeFileSync(path.join(evidence, 'stress-result.json'), JSON.stringify(report, null, 2));
    console.log('PASS KEY-210 stress live ar/en');
    app.quit();
  } catch (error) {
    fs.writeFileSync(path.join(evidence, 'stress-failure.txt'), String((error as Error).stack));
    fs.writeFileSync(path.join(evidence, 'stress-failure.png'), (await win.webContents.capturePage()).toPNG());
    console.error(error);
    app.exit(1);
  }
}).catch(error => {
  console.error(error);
  app.exit(1);
});
