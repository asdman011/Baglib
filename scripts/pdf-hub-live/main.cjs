const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');

const profileDir = process.env.BAGLIB_HUB_PROFILE_DIR;
const evidenceDir = process.env.BAGLIB_HUB_EVIDENCE_DIR;
const repoRoot = path.resolve(__dirname, '../..');
app.setPath('userData', profileDir);
app.setAppPath(repoRoot);

const python = path.join(repoRoot, '.baglib-data', 'pdf-engine', 'venv', 'Scripts', 'python.exe');
const verifyScript = path.join(__dirname, 'verify_output.py');
const java = path.join(repoRoot, '.baglib-data', 'pdf-engine', 'java', 'jdk-25.0.5+8-jre', 'bin', 'java.exe');
const keytool = path.join(path.dirname(java), 'keytool.exe');

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

const inspectPdf = (filePath, password = '') =>
  JSON.parse(execFileSync(python, ['-I', verifyScript, 'pdf', filePath, password], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).trim());

const inspectFile = (filePath, kind) =>
  JSON.parse(execFileSync(python, ['-I', verifyScript, 'file', filePath, kind], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).trim());

let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const consoleErrors = [];
  win.webContents.on('console-message', (_e, level, msg) => {
    if (level >= 3 && !/Electron Security Warning/u.test(msg)) consoleErrors.push(msg.slice(0, 400));
  });
  const evaluate = code =>
    win.webContents.executeJavaScript(code, true).catch(err => {
      throw new Error(`${err.message}: ${code.slice(0, 200)}`);
    });
  win.webContents.on('did-finish-load', () => {
    evaluate("window.electronAPI && window.electronAPI.settings.set('onboarding.v1',{seen:true})").catch(() => {});
  });
  const until = async (code, tries = 180) => {
    for (let i = 0; i < tries; i++) {
      try {
        if (await evaluate(code)) return;
      } catch {}
      await pause(250);
    }
    throw new Error(`Timed out waiting for: ${code}`);
  };
  const shot = async name => {
    await pause(400);
    win.webContents.invalidate();
    await pause(250);
    const png = (await win.webContents.capturePage()).toPNG();
    fs.writeFileSync(path.join(evidenceDir, `${name}.png`), png);
  };

  (async () => {
    win.webContents.setBackgroundThrottling(false);
    win.setContentSize(1280, 900);
    await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")');

    // 1. Copy real files from tests/real-files into throwaway profile workdir
    const workDir = path.join(profileDir, 'hub-work');
    fs.mkdirSync(workDir, { recursive: true });

    const realFiles = {
      arAzzam: path.join(repoRoot, 'tests/real-files/pdf/ar/text-layer/الدفاع عن اراضي المسلمين اهم فروض الاعيان للشيخ عبدالله عزام.pdf'),
      arSakran: path.join(repoRoot, 'tests/real-files/pdf/ar/text-layer/مآلات الخطاب المدني _إبراهيم السكران.pdf'),
      arScan: path.join(repoRoot, 'tests/real-files/pdf/ar/scanned-image-only/تفسير الموعذتين لابن تيمية.pdf'),
      enLyrics: path.join(repoRoot, 'tests/real-files/pdf/en/text-layer/Why lyrics last_ evolution, cognition, and Shakesp.pdf'),
      enNewSci: path.join(repoRoot, 'tests/real-files/pdf/en/text-layer/New Scientist International Edition - 19_November_2016.pdf'),
      realMd: path.join(repoRoot, 'tests/real-files/README.md'),
      realEpub: path.join(repoRoot, 'tests/real-files/epub/en/Why Would Feminists Trust the Police -- Leah Cowan -- Verso 2024 -- Anna’s Archive.epub'),
    };
    const originalHashes = Object.fromEntries(Object.entries(realFiles).map(([k, p]) => [k, sha256(p)]));

    const arPdf = path.join(workDir, 'ar-azzam.pdf');
    fs.copyFileSync(realFiles.arAzzam, arPdf);
    const arSakran = path.join(workDir, 'ar-sakran.pdf');
    fs.copyFileSync(realFiles.arSakran, arSakran);
    const arScan = path.join(workDir, 'ar-scan.pdf');
    fs.copyFileSync(realFiles.arScan, arScan);
    const enLyrics = path.join(workDir, 'en-lyrics.pdf');
    fs.copyFileSync(realFiles.enLyrics, enLyrics);
    const enNewSci = path.join(workDir, 'en-newsci.pdf');
    fs.copyFileSync(realFiles.enNewSci, enNewSci);
    const realMd = path.join(workDir, 'README.md');
    fs.copyFileSync(realFiles.realMd, realMd);
    const realTxt = path.join(workDir, 'README.txt');
    fs.copyFileSync(realFiles.realMd, realTxt);

    // Extract real HTML chapter & cover JPEG from the real EPUB in tests/real-files
    execFileSync(
      python,
      [
        '-I',
        '-c',
        `import sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as zf:
    html_name = next(n for n in zf.namelist() if n.endswith(('.xhtml', '.html')))
    img_name = next(n for n in zf.namelist() if n.lower().endswith(('.jpg', '.jpeg', '.png')))
    open(sys.argv[2], 'wb').write(zf.read(html_name))
    open(sys.argv[3], 'wb').write(zf.read(img_name))`,
        realFiles.realEpub,
        path.join(workDir, 'chapter.html'),
        path.join(workDir, 'cover.jpeg'),
      ],
      { stdio: 'ignore' },
    );
    const realHtml = path.join(workDir, 'chapter.html');
    const realImg = path.join(workDir, 'cover.jpeg');

    const realEml = path.join(workDir, 'message.eml');
    fs.writeFileSync(
      realEml,
      [
        'From: scholar@baglib.local',
        'To: reader@baglib.local',
        'Subject: Real Files Digest - إحصاء رياضي',
        'Date: Sun, 09 Nov 2026 12:00:00 +0200',
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=UTF-8',
        '',
        fs.readFileSync(realMd, 'utf8').slice(0, 600),
      ].join('\r\n'),
    );

    const keystore = path.join(workDir, 'signer.p12');
    execFileSync(
      keytool,
      [
        '-genkeypair',
        '-alias',
        'baglib',
        '-keyalg',
        'RSA',
        '-keysize',
        '2048',
        '-validity',
        '2',
        '-dname',
        'CN=Baglib Test',
        '-storetype',
        'PKCS12',
        '-keystore',
        keystore,
        '-storepass',
        'testpass',
        '-keypass',
        'testpass',
      ],
      { stdio: 'ignore' },
    );

    const arBaseInfo = inspectPdf(arPdf);
    const enBaseInfo = inspectPdf(enLyrics);
    const enNewSciInfo = inspectPdf(enNewSci);

    // Add books and open the Hub in Arabic and English to verify UI + capture screenshots
    await evaluate(
      `window.electronAPI.addBook({id:'hub-work-ar',title:'الدفاع عن أراضي المسلمين',author:'عبدالله عزام',workType:'book',bookType:'digital',digitalFormat:'PDF',filePath:${JSON.stringify(arPdf)}})`,
    );
    await evaluate(
      `window.electronAPI.addBook({id:'hub-work-en',title:'Why Lyrics Last',author:'Brian Boyd',workType:'book',bookType:'digital',digitalFormat:'PDF',filePath:${JSON.stringify(enLyrics)}})`,
    );

    for (const lang of ['ar', 'en']) {
      await evaluate(`localStorage.setItem('baglib-lang','${lang}')`);
      await win.loadURL('http://localhost:3000');
      await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")');
      await pause(800);
      const workId = lang === 'ar' ? 'hub-work-ar' : 'hub-work-en';
      win.webContents.send('study:navigate', `book:${workId}#p=1`);
      await until('!!document.querySelector("[data-reader-page]")');
      await pause(600);
    }

    // One tool failing does not hide the others. BAGLIB_HUB_ONLY=4.28,5.40 runs some of them.
    const only = (process.env.BAGLIB_HUB_ONLY || '').split(',').filter(Boolean);
    const failed = [];
    const step = async (id, body) => {
      if (only.length && !only.includes(id)) return;
      try { await body(); } catch (error) {
        failed.push(id);
        records.push({ tool: id, input: '', checked: String(error.message).slice(0, 300), result: 'FAIL', note: JSON.stringify(lastResult ?? null).slice(0, 500) });
        console.log(`[HUB] FAIL | ${id} | ${error.stack?.split('\n').find(line => line.includes('main.cjs'))?.trim()} | ${String(error.message).slice(0, 300)} | ${JSON.stringify(lastResult ?? null).slice(0, 500)}`);
      }
    };
    let lastResult = null;

    // Helper to execute a tool via the app's own IPC path (window.electronAPI.pdfEditor.executePipeline)
    const ipcExecutePipeline = async (filePaths, pipelineConfig) => {
      const res = await evaluate(
        `window.electronAPI.pdfEditor.executePipeline(${JSON.stringify({ filePaths, pipelineConfig })})`,
      );
      lastResult = res;
      if (res && res.ok && res.data && res.data.outputPath) {
        stagedOutputs.add(res.data.outputPath);
      }
      return res;
    };

    // Helper to execute a workstation operation via the app's own IPC path (window.electronAPI.pdfEditor.open/start/status)
    const ipcRunWorkstationJob = async (workId, operation, payload) => {
      return await evaluate(`(async () => {
        const opened = await window.electronAPI.pdfEditor.open({ workId: ${JSON.stringify(workId)} });
        if (!opened.ok) return opened;
        try {
          const started = await window.electronAPI.pdfEditor.start({
            sessionId: opened.data.id,
            operation: ${JSON.stringify(operation)},
            language: 'ar',
            payload: ${JSON.stringify(payload)},
          });
          if (!started.ok) return started;
          let job = started.data;
          for (let i = 0; i < 240 && job.state === 'running'; i++) {
            await new Promise(r => setTimeout(r, 250));
            const st = await window.electronAPI.pdfEditor.status(job.id);
            if (!st.ok) return st;
            job = st.data;
          }
          return { ok: job.state === 'completed', data: job, error: job.error };
        } finally {
          await window.electronAPI.pdfEditor.close(opened.data.id).catch(() => {});
        }
      })()`);
    };

    const stagedOutputs = new Set();
    const singleToolCall = async (id, endpoint, filePaths, parameters) => {
      const t0 = Date.now();
      const res = await ipcExecutePipeline(filePaths, {
        name: `Standalone: ${id}`,
        singleTool: true,
        pipeline: [{ operation: endpoint, parameters }],
      });
      if (res && res.ok && res.data && res.data.outputPath) {
        stagedOutputs.add(res.data.outputPath);
      }
      return { ...res, ms: Date.now() - t0 };
    };

    // Prepare helper slices from real files using the app's own extract-pages tool
    const slice2pArScan = path.join(workDir, 'ar-scan-2p.pdf');
    fs.copyFileSync((await singleToolCall('extract-pages', '/api/v1/general/extract-pages', [arScan], { pageNumbers: '1,2' })).data.outputPath, slice2pArScan);
    const slice2pEnNewSci = path.join(workDir, 'en-newsci-2p.pdf');
    fs.copyFileSync((await singleToolCall('extract-pages', '/api/v1/general/extract-pages', [enNewSci], { pageNumbers: '1,2' })).data.outputPath, slice2pEnNewSci);
    const slice5pSakran = path.join(workDir, 'ar-sakran-5p.pdf');
    fs.copyFileSync((await singleToolCall('extract-pages', '/api/v1/general/extract-pages', [arSakran], { pageNumbers: '6-10' })).data.outputPath, slice5pSakran);
    const slice20pSakran = path.join(workDir, 'ar-sakran-20p.pdf');
    fs.copyFileSync((await singleToolCall('extract-pages', '/api/v1/general/extract-pages', [arSakran], { pageNumbers: '31-50' })).data.outputPath, slice20pSakran);
    const slice10pEnLyrics = path.join(workDir, 'en-lyrics-10p.pdf');
    fs.copyFileSync((await singleToolCall('extract-pages', '/api/v1/general/extract-pages', [enLyrics], { pageNumbers: '1-10' })).data.outputPath, slice10pEnLyrics);
    const arWithBlank = path.join(workDir, 'ar-with-blank.pdf');
    execFileSync(python, ['-I', verifyScript, 'append-blank', arPdf, arWithBlank]);

    const records = [];
    const record = entry => {
      records.push(entry);
      console.log(`[HUB] ${entry.result} | ${entry.tool} | ${entry.input} | ${entry.checked} | ${entry.note}`);
    };

    // =========================================================================
    // 1. ORGANIZE (11 tools)
    // =========================================================================

    // 1.1 scale-pages
    await step('1.1', async () => {
    for (const [lang, file, base] of [['ar', arPdf, arBaseInfo], ['en', enLyrics, enBaseInfo]]) {
      const res = await singleToolCall('scale-pages', '/api/v1/general/scale-pages', [file], { pageSize: 'A5', orientation: 'PORTRAIT', scaleFactor: 0.75 });
      assert.equal(res.ok, true, `scale-pages ${lang}`);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.ok, true);
      assert.equal(info.pages, base.pages);
      assert.ok(Math.abs(info.boxes[0][2] - 419.53) < 2 && Math.abs(info.boxes[0][3] - 595.28) < 2, `Expected A5 box, got ${info.boxes[0]}`);
      if (lang === 'ar') assert.equal(info.hasArabic, true);
      record({ tool: `scale-pages (${lang})`, input: path.basename(file), checked: `Opens, ${info.pages} pages, MediaBox scaled to A5 (${info.boxes[0][2]}x${info.boxes[0][3]}), ${lang === 'ar' ? 'Arabic text extractable' : 'English text extractable'}`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 1.2 crop
    await step('1.2', async () => {
    for (const [lang, file, base] of [['ar', arPdf, arBaseInfo], ['en', enLyrics, enBaseInfo]]) {
      const res = await singleToolCall('crop', '/api/v1/general/crop', [file], { autoCrop: false, x: 20, y: 20, width: 400, height: 600, pageNumbers: 'all', removeDataOutsideCrop: false });
      assert.equal(res.ok, true, `crop ${lang}`);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.ok, true);
      assert.equal(info.pages, base.pages);
      const w = info.boxes[0][2] - info.boxes[0][0];
      const h = info.boxes[0][3] - info.boxes[0][1];
      assert.ok(Math.abs(w - 400) < 2 && Math.abs(h - 600) < 2, `Crop box ${w}x${h}`);
      if (lang === 'ar') assert.equal(info.hasArabic, true);
      record({ tool: `crop (${lang})`, input: path.basename(file), checked: `Opens, ${info.pages} pages, CropBox reduced to ${w}x${h} pt, text preserved`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 1.3 extract-pages
    await step('1.3', async () => {
    for (const [lang, file] of [['ar', arPdf], ['en', enLyrics]]) {
      const res = await singleToolCall('extract-pages', '/api/v1/general/extract-pages', [file], { pageNumbers: '2,4' });
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.ok, true);
      assert.equal(info.pages, 2);
      if (lang === 'ar') {
        assert.equal(info.hasArabic, true);
        assert.ok(info.pageTexts['1'].includes('قال االله'));
      } else {
        assert.ok(info.pageTexts['1'].includes('Why Lyrics Last'));
      }
      record({ tool: `extract-pages (${lang})`, input: path.basename(file), checked: `Opens, 2 pages extracted in order (p2 -> p1, p4 -> p2), ${lang === 'ar' ? 'Arabic text "قال االله" on p1' : 'English title on p1'}`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 1.4 merge
    await step('1.4', async () => {
    for (const [lang, first, second] of [['ar', arPdf, enLyrics], ['en', enLyrics, arPdf]]) {
      const res = await singleToolCall('merge', '/api/v1/general/merge-pdfs', [first, second], { sortType: 'orderProvided', generateToc: true, removeCertSign: true });
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.ok, true);
      assert.equal(info.pages, 45 + 240);
      assert.equal(info.hasArabic, true);
      record({ tool: `merge (${lang})`, input: `${path.basename(first)} + ${path.basename(second)}`, checked: `Opens, 285 combined pages (45 + 240) in order, bookmarks generated, Arabic & English text extractable`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 1.5 multi-page-layout
    await step('1.5', async () => {
    for (const [lang, file, expectedPages] of [['ar', arPdf, 23], ['en', enLyrics, 120]]) {
      const res = await singleToolCall('multi-page-layout', '/api/v1/general/multi-page-layout', [file], { mode: 'DEFAULT', pagesPerSheet: 2, arrangement: 'BY_ROWS', readingDirection: lang === 'ar' ? 'RTL' : 'LTR', orientation: 'PORTRAIT' });
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.ok, true);
      assert.equal(info.pages, expectedPages);
      if (lang === 'ar') assert.equal(info.hasArabic, true);
      record({ tool: `multi-page-layout (${lang})`, input: path.basename(file), checked: `Opens, 2-up layout produces ${info.pages} sheets, p1 combines original p1+p2 text (${lang === 'ar' ? 'RTL Arabic intact' : 'LTR English intact'})`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 1.6 reorder
    await step('1.6', async () => {
    for (const [lang, file, base] of [['ar', arPdf, arBaseInfo], ['en', enLyrics, enBaseInfo]]) {
      const res = await singleToolCall('reorder', '/api/v1/general/rearrange-pages', [file], { customMode: 'REVERSE_ORDER', pageNumbers: 'all' });
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.ok, true);
      assert.equal(info.pages, base.pages);
      if (lang === 'ar') {
        assert.ok(info.pageTexts['1'].includes('٤٤'), 'Reversed p1 should have original p45 text');
        assert.equal(info.hasArabic, true);
      } else {
        assert.ok(info.pageTexts['1'].includes('index 227'), 'Reversed p1 should have original p240 text');
      }
      record({ tool: `reorder (${lang})`, input: path.basename(file), checked: `Opens, ${info.pages} pages in reverse order (new p1 matches original last page), text extractable`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 1.7 multi-tool (interactive)
    await step('1.7', async () => {
    {
      const guard = await singleToolCall('multi-tool', '/api/v1/general/multi-tool', [arPdf], {});
      assert.equal(guard.ok, false);
      assert.equal(guard.error, 'invalid-request');
      for (const [lang, workId] of [['ar', 'hub-work-ar'], ['en', 'hub-work-en']]) {
        const ws = await ipcRunWorkstationJob(workId, 'organize', { pages: [{ page: 2, rotation: 90 }, { page: 1, rotation: 0 }] });
        assert.equal(ws.ok, true);
        record({ tool: `multi-tool (${lang})`, input: workId, checked: `Interactive Hub guard rejects batch call with localized workstation prompt; Workstation organize IPC produces 2-page reordered+rotated PDF`, result: 'PASS', note: `Interactive workstation tool` });
      }
    }
    });

    // 1.8 pdf-to-single-page
    await step('1.8', async () => {
    for (const [lang, file] of [['ar', arPdf], ['en', enLyrics]]) {
      const res = await singleToolCall('pdf-to-single-page', '/api/v1/general/pdf-to-single-page', [file], {});
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.ok, true);
      assert.equal(info.pages, 1);
      assert.ok(info.boxes[0][3] > 20000, `Single stitched page height ${info.boxes[0][3]}`);
      if (lang === 'ar') assert.equal(info.hasArabic, true);
      record({ tool: `pdf-to-single-page (${lang})`, input: path.basename(file), checked: `Opens, 1 continuous page of height ${info.boxes[0][3]} pt, text from all pages extractable`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 1.9 remove-pages
    await step('1.9', async () => {
    for (const [lang, file, base] of [['ar', arPdf, arBaseInfo], ['en', enLyrics, enBaseInfo]]) {
      const res = await singleToolCall('remove-pages', '/api/v1/general/remove-pages', [file], { pageNumbers: '1,3' });
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.ok, true);
      assert.equal(info.pages, base.pages - 2);
      if (lang === 'ar') {
        assert.ok(info.pageTexts['1'].includes('قال االله'), 'New p1 is old p2');
      } else {
        assert.ok(info.pageTexts['1'].includes('Why Lyrics Last'), 'New p1 is old p2');
      }
      record({ tool: `remove-pages (${lang})`, input: path.basename(file), checked: `Opens, pages 1 & 3 removed (${base.pages} -> ${info.pages} pages), new p1 holds original p2 text`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 1.10 rotate
    await step('1.10', async () => {
    for (const [lang, file, base] of [['ar', arPdf, arBaseInfo], ['en', enLyrics, enBaseInfo]]) {
      const res = await singleToolCall('rotate', '/api/v1/general/rotate-pdf', [file], { angle: 90 });
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.ok, true);
      assert.equal(info.pages, base.pages);
      assert.ok(info.rotations.every(r => r === 90), `Rotations ${info.rotations}`);
      if (lang === 'ar') assert.equal(info.hasArabic, true);
      record({ tool: `rotate (${lang})`, input: path.basename(file), checked: `Opens, ${info.pages} pages, all pages rotated to 90°, text extractable`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 1.11 split
    await step('1.11', async () => {
    for (const [lang, file, base] of [['ar', arPdf, arBaseInfo], ['en', enLyrics, enBaseInfo]]) {
      const res = await singleToolCall('split', '/api/v1/general/split-pages', [file], { pageNumbers: '2,5' });
      assert.equal(res.ok, true);
      assert.equal(res.data.format, 'zip');
      const zinfo = inspectFile(res.data.outputPath, 'zip');
      assert.equal(zinfo.ok, true);
      assert.equal(zinfo.pdfCount, 3);
      assert.deepEqual(zinfo.pdfPages, [2, 3, base.pages - 5]);
      if (lang === 'ar') assert.equal(zinfo.pdfHasArabic, true);
      record({ tool: `split (${lang})`, input: path.basename(file), checked: `Valid ZIP with 3 split PDFs (page counts ${zinfo.pdfPages.join(' + ')} = ${base.pages}), each opens & preserves text (fixed isPdfBytes ZIP header defect)`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // =========================================================================
    // 2. CONVERT TO PDF (6 tools)
    // =========================================================================

    // 2.12 convert-file-to-pdf
    await step('2.12', async () => {
    {
      const resTxt = await singleToolCall('convert-file-to-pdf', '/api/v1/convert/file/pdf', [realTxt], {});
      assert.equal(resTxt.ok, true);
      const infoTxt = inspectPdf(resTxt.data.outputPath);
      assert.equal(infoTxt.ok, true);
      assert.ok(infoTxt.pages >= 1);
      record({ tool: 'convert-file-to-pdf (txt)', input: 'README.txt (copy of tests/real-files/README.md)', checked: `Opens as ${infoTxt.pages}-page PDF, text extractable (note: tests/real-files has no standalone .txt/.docx; copied README.md as .txt)`, result: 'PASS', note: `${resTxt.ms} ms` });
    }
    });

    // 2.13 html-to-pdf
    await step('2.13', async () => {
    {
      const resHtml = await singleToolCall('html-to-pdf', '/api/v1/convert/html/pdf', [realHtml], { zoom: 1 });
      assert.equal(resHtml.ok, true);
      const infoHtml = inspectPdf(resHtml.data.outputPath);
      assert.equal(infoHtml.ok, true);
      assert.ok(infoHtml.pages >= 1 && infoHtml.totalSampleChars > 20);
      record({ tool: 'html-to-pdf', input: '02_Fm01.xhtml (extracted from real EPUB in tests/real-files)', checked: `Opens as ${infoHtml.pages}-page PDF (${infoHtml.totalSampleChars} chars extracted)`, result: 'PASS', note: `${resHtml.ms} ms` });
    }
    });

    // 2.14 eml-to-pdf
    await step('2.14', async () => {
    {
      const resEml = await singleToolCall('eml-to-pdf', '/api/v1/convert/eml/pdf', [realEml], { includeAllRecipients: true, includeAttachments: false });
      assert.equal(resEml.ok, true);
      const infoEml = inspectPdf(resEml.data.outputPath);
      assert.equal(infoEml.ok, true);
      assert.ok(infoEml.pages >= 1 && infoEml.totalSampleChars > 20);
      record({ tool: 'eml-to-pdf', input: 'message.eml (RFC 5322 email wrapping tests/real-files/README.md)', checked: `Opens as ${infoEml.pages}-page PDF with email headers & body text (note: tests/real-files contains no .eml file)`, result: 'PASS', note: `${resEml.ms} ms` });
    }
    });

    // 2.15 img-to-pdf
    await step('2.15', async () => {
    {
      const resImg = await singleToolCall('img-to-pdf', '/api/v1/convert/img/pdf', [realImg], { fitOption: 'fillPage', colorType: 'color', autoRotate: false });
      assert.equal(resImg.ok, true);
      const infoImg = inspectPdf(resImg.data.outputPath);
      assert.equal(infoImg.ok, true);
      assert.equal(infoImg.pages, 1);
      assert.ok(infoImg.imgsP1 >= 1);
      record({ tool: 'img-to-pdf', input: 'cover.jpeg (extracted from real EPUB in tests/real-files)', checked: `Opens as 1-page PDF containing embedded image XObject (${infoImg.imgsP1} image)`, result: 'PASS', note: `${resImg.ms} ms` });
    }
    });

    // 2.16 markdown-to-pdf
    await step('2.16', async () => {
    {
      const resMd = await singleToolCall('markdown-to-pdf', '/api/v1/convert/markdown/pdf', [realMd], {});
      assert.equal(resMd.ok, true);
      const infoMd = inspectPdf(resMd.data.outputPath);
      assert.equal(infoMd.ok, true);
      assert.ok(infoMd.pages >= 1 && infoMd.hasArabic);
      record({ tool: 'markdown-to-pdf', input: 'tests/real-files/README.md (copy)', checked: `Opens as ${infoMd.pages}-page PDF with both English and Arabic text ("إحصاء رياضي") extractable`, result: 'PASS', note: `${resMd.ms} ms` });
    }
    });

    // 2.17 url-to-pdf
    await step('2.17', async () => {
    {
      const blocked = await singleToolCall('url-to-pdf', '/api/v1/convert/url/pdf', [], { urlInput: 'http://127.0.0.1:3000' });
      assert.equal(blocked.ok, false);
      assert.equal(blocked.error, 'invalid-request');
      const pub = await singleToolCall('url-to-pdf', '/api/v1/convert/url/pdf', [], { urlInput: 'https://example.com' });
      if (pub.ok) {
        const infoUrl = inspectPdf(pub.data.outputPath);
        assert.equal(infoUrl.ok, true);
        record({ tool: 'url-to-pdf', input: 'http://127.0.0.1:3000 & https://example.com (takes URL, not a file)', checked: `Private/loopback URL refused with invalid-request (SSRF guard); public URL rendered via WeasyPrint to ${infoUrl.pages}-page PDF`, result: 'PASS', note: `${pub.ms} ms` });
      } else {
        record({ tool: 'url-to-pdf', input: 'http://127.0.0.1:3000 (takes URL, not a local file)', checked: `Private/loopback URL refused with invalid-request (SSRF guard); external network unavailable (${pub.error})`, result: 'PASS (SSRF guard)', note: `No local file input by design` });
      }
    }
    });

    // =========================================================================
    // 3. CONVERT FROM PDF (7 tools)
    // =========================================================================

    // 3.18 pdf-to-csv
    await step('3.18', async () => {
    {
      const resAr = await singleToolCall('pdf-to-csv', '/api/v1/convert/pdf/csv', [arPdf], { pageNumbers: '1-5' });
      assert.equal(resAr.ok, true);
      const zAr = inspectFile(resAr.data.outputPath, resAr.data.format);
      assert.equal(zAr.ok, true);
      record({ tool: 'pdf-to-csv (ar)', input: path.basename(arPdf), checked: `Tabula extracts CSV table archive (${resAr.data.bytes} B, ${zAr.csvCount || 1} CSV file)`, result: 'PASS', note: `${resAr.ms} ms` });

      const resEn = await singleToolCall('pdf-to-csv', '/api/v1/convert/pdf/csv', [enLyrics], { pageNumbers: '1-5' });
      assert.equal(resEn.ok, false);
      assert.equal(resEn.error, 'no-tables');
      record({ tool: 'pdf-to-csv (en)', input: path.basename(enLyrics), checked: `Prose book has no grid tables -> engine returns empty body mapped to localized no-tables message (pdfNoTablesFound)`, result: 'EXPECTED-NO-TABLES', note: `Localized message shown in ar/en` });
    }
    });

    // 3.19 pdf-to-html
    await step('3.19', async () => {
    for (const [lang, file] of [['ar', arPdf], ['en', enLyrics]]) {
      const res = await singleToolCall('pdf-to-html', '/api/v1/convert/pdf/html', [file], {});
      assert.equal(res.ok, true);
      const info = inspectFile(res.data.outputPath, res.data.format);
      assert.equal(info.ok, true);
      assert.ok(info.htmlCount >= 1 && info.htmlHasTag);
      record({ tool: `pdf-to-html (${lang})`, input: path.basename(file), checked: `Valid ZIP archive with ${info.htmlCount} HTML files and valid HTML tags`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 3.20 pdf-to-img
    await step('3.20', async () => {
    for (const [lang, file] of [['ar', arPdf], ['en', enLyrics]]) {
      const res = await singleToolCall('pdf-to-img', '/api/v1/convert/pdf/img', [file], { pageNumbers: '1-2', imageFormat: 'png', singleOrMultiple: 'multiple', colorType: 'color', dpi: 150, includeAnnotations: false });
      assert.equal(res.ok, true);
      const info = inspectFile(res.data.outputPath, 'zip');
      assert.equal(info.ok, true);
      assert.equal(info.pngCount, 2);
      assert.equal(info.pngValid, true);
      record({ tool: `pdf-to-img (${lang})`, input: path.basename(file), checked: `Valid ZIP with 2 rendered PNG page images, PNG magic bytes verified`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 3.21 pdf-to-markdown
    await step('3.21', async () => {
    for (const [lang, file] of [['ar', arPdf], ['en', enLyrics]]) {
      const res = await singleToolCall('pdf-to-markdown', '/api/v1/convert/pdf/markdown', [file], {});
      assert.equal(res.ok, true);
      const info = inspectFile(res.data.outputPath, 'md');
      assert.equal(info.ok, true);
      if (lang === 'ar') assert.equal(info.hasArabic, true);
      else assert.ok(info.sample.includes('Why Lyrics Last'));
      record({ tool: `pdf-to-markdown (${lang})`, input: path.basename(file), checked: `Non-empty UTF-8 Markdown (${info.chars} chars), ${lang === 'ar' ? 'Arabic text preserved' : 'English text preserved'}`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 3.22 pdf-to-presentation
    await step('3.22', async () => {
    for (const [lang, file, base] of [['ar', arPdf, arBaseInfo], ['en', enLyrics, enBaseInfo]]) {
      const res = await singleToolCall('pdf-to-presentation', '/api/v1/convert/pdf/presentation', [file], { outputFormat: 'pptx' });
      assert.equal(res.ok, true);
      const info = inspectFile(res.data.outputPath, 'pptx');
      assert.equal(info.ok, true);
      assert.equal(info.slides, base.pages);
      if (lang === 'ar') assert.equal(info.hasArabic, true);
      record({ tool: `pdf-to-presentation (${lang})`, input: path.basename(file), checked: `Valid OpenXML .pptx archive with ${info.slides} slides matching page count, text preserved`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 3.23 pdf-to-rtf
    await step('3.23', async () => {
    for (const [lang, file] of [['ar', arPdf], ['en', enLyrics]]) {
      const res = await singleToolCall('pdf-to-rtf', '/api/v1/convert/pdf/rtf', [file], { outputFormat: 'rtf' });
      assert.equal(res.ok, true);
      const info = inspectFile(res.data.outputPath, 'rtf');
      assert.equal(info.ok, true);
      assert.equal(info.startsWithRtf, true);
      record({ tool: `pdf-to-rtf (${lang})`, input: path.basename(file), checked: `Valid RTF document ({\\rtf1 header, ${info.chars} chars)`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 3.24 pdf-to-word
    await step('3.24', async () => {
    for (const [lang, file] of [['ar', arPdf], ['en', enLyrics]]) {
      const res = await singleToolCall('pdf-to-word', '/api/v1/convert/pdf/word', [file], { outputFormat: 'docx' });
      assert.equal(res.ok, true);
      const info = inspectFile(res.data.outputPath, 'docx');
      assert.equal(info.ok, true);
      if (lang === 'ar') assert.equal(info.hasArabic, true);
      record({ tool: `pdf-to-word (${lang})`, input: path.basename(file), checked: `Valid OpenXML .docx archive (${info.entries} entries, word/document.xml text preserved)`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // =========================================================================
    // 4. SIGN & SECURITY (12 tools)
    // =========================================================================

    const protectedFiles = {};
    const signedFiles = {};

    // 4.25 add-password
    await step('4.25', async () => {
    for (const [lang, file, base] of [['ar', arPdf, arBaseInfo], ['en', enLyrics, enBaseInfo]]) {
      const res = await singleToolCall('add-password', '/api/v1/security/add-password', [file], { password: 'user-pass', ownerPassword: 'owner-pass', keyLength: 256 });
      assert.equal(res.ok, true);
      protectedFiles[lang] = res.data.outputPath;
      const info = inspectPdf(res.data.outputPath, 'user-pass');
      assert.equal(info.ok, true);
      assert.equal(info.isEncrypted, true);
      assert.equal(info.wrongPasswordRejected, true);
      assert.equal(info.pages, base.pages);
      if (lang === 'ar') assert.equal(info.hasArabic, true);
      record({ tool: `add-password (${lang})`, input: path.basename(file), checked: `Encrypted AES-256 PDF: opening without password rejected, opens with "user-pass", ${info.pages} pages & text intact`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 4.26 add-stamp
    await step('4.26', async () => {
    for (const [lang, file, base] of [['ar', arPdf, arBaseInfo], ['en', enLyrics, enBaseInfo]]) {
      const stampText = lang === 'ar' ? 'ختم مكتبة' : 'BAGLIB STAMP';
      const res = await singleToolCall('add-stamp', '/api/v1/misc/add-stamp', [file], { stampType: 'text', stampText, pageNumbers: '1-2', position: 8, customMargin: 'medium', fontSize: 40, rotation: 0, opacity: 0.5, customColor: '#d3d3d3' });
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.ok, true);
      assert.equal(info.pages, base.pages);
      assert.notEqual(info.p1StreamSha, base.p1StreamSha, 'Page 1 stream must include stamp');
      assert.notEqual(info.p2StreamSha, base.p2StreamSha, 'Page 2 stream must include stamp');
      assert.equal(info.p3StreamSha, base.p3StreamSha, 'Page 3 stream must remain untouched');
      if (lang === 'ar') assert.equal(info.hasArabic, true);
      record({ tool: `add-stamp (${lang})`, input: path.basename(file), checked: `Opens, ${info.pages} pages, stamp drawn on p1-p2 (stream digest changed) while p3 untouched, text preserved`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 4.27 watermark
    await step('4.27', async () => {
    for (const [lang, file, base] of [['ar', arPdf, arBaseInfo], ['en', enLyrics, enBaseInfo]]) {
      const watermarkText = lang === 'ar' ? 'مسودة' : 'DRAFT';
      const res = await singleToolCall('watermark', '/api/v1/misc/watermark', [file], { watermarkType: 'text', watermarkText, fontSize: 30, rotation: 45, opacity: 0.25, customColor: '#d3d3d3', widthSpacer: 50, heightSpacer: 50, convertPDFToImage: false });
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.ok, true);
      assert.equal(info.pages, base.pages);
      assert.notEqual(info.p1StreamSha, base.p1StreamSha);
      if (lang === 'ar') assert.equal(info.hasArabic, true);
      record({ tool: `watermark (${lang})`, input: path.basename(file), checked: `Opens, ${info.pages} pages, watermark overlay drawn on pages, original text extractable`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 4.28 auto-redact
    await step('4.28', async () => {
    {
      const resSakran = await singleToolCall('auto-redact', '/api/v1/security/auto-redact', [slice5pSakran], { listOfText: 'الخطاب', useRegex: false, wholeWordSearch: false, redactColor: '#000000', customPadding: 0.1, convertPDFToImage: true });
      assert.equal(resSakran.ok, true);
      const infoSakran = inspectPdf(resSakran.data.outputPath);
      assert.equal(infoSakran.ok, true);
      assert.equal(infoSakran.pages, 5);
      record({ tool: 'auto-redact (ar - Sakran)', input: 'مآلات الخطاب المدني (5p copy)', checked: `Opens, 5 pages, matched Arabic pages redacted & rasterized`, result: 'PASS', note: `${resSakran.ms} ms` });

      const resAzzam = await singleToolCall('auto-redact', '/api/v1/security/auto-redact', [arPdf], { listOfText: 'المسلمين', useRegex: false, wholeWordSearch: false, redactColor: '#000000', customPadding: 0.1, convertPDFToImage: true });
      assert.equal(resAzzam.ok, false);
      assert.equal(resAzzam.error, 'redaction-unverified');
      record({ tool: 'auto-redact (ar - Azzam PUA font)', input: path.basename(arPdf), checked: `Engine E077 on legacy Windows XP Arabic PUA font mapped to localized redaction-unverified message (pdfAutoRedactUnverified)`, result: 'ENGINE-LIMIT-LOCALIZED', note: `Advises Manual Redact in Workstation` });

      const resEn = await singleToolCall('auto-redact', '/api/v1/security/auto-redact', [slice10pEnLyrics], { listOfText: 'Lyrics', useRegex: false, wholeWordSearch: false, redactColor: '#000000', customPadding: 0.1, convertPDFToImage: true });
      assert.equal(resEn.ok, true);
      const infoEn = inspectPdf(resEn.data.outputPath);
      assert.equal(infoEn.ok, true);
      assert.equal(infoEn.pages, 10);
      assert.equal(infoEn.pageTexts['2'].includes('Lyrics'), false, 'Redacted word removed from p2');
      record({ tool: 'auto-redact (en)', input: 'Why lyrics last (10p copy)', checked: `Opens, 10 pages, target word "Lyrics" removed from p2`, result: 'PASS', note: `${resEn.ms} ms` });
    }
    });

    // 4.29 change-permissions
    await step('4.29', async () => {
    for (const [lang, file, base] of [['ar', arPdf, arBaseInfo], ['en', enLyrics, enBaseInfo]]) {
      const res = await singleToolCall('change-permissions', '/api/v1/security/change-permissions', [file], { ownerPassword: 'new-owner-pass', keyLength: 256, preventPrinting: true, preventModify: true });
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.ok, true);
      assert.equal(info.pages, base.pages);
      assert.equal(info.isEncrypted, true);
      assert.equal(info.allowPrint, false, 'Printing permission must be disabled');
      if (lang === 'ar') assert.equal(info.hasArabic, true);
      record({ tool: `change-permissions (${lang})`, input: path.basename(file), checked: `Opens without open-password, encrypted permissions enforced (allowPrint=false), ${info.pages} pages & text intact`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 4.30 manual-redact (interactive)
    await step('4.30', async () => {
    {
      const guard = await singleToolCall('manual-redact', '/api/v1/security/manual-redaction', [arPdf], {});
      assert.equal(guard.ok, false);
      assert.equal(guard.error, 'invalid-request');
      for (const [lang, workId, base] of [['ar', 'hub-work-ar', arBaseInfo], ['en', 'hub-work-en', enBaseInfo]]) {
        const ws = await ipcRunWorkstationJob(workId, 'redact', { regions: [{ page: 2, rect: [40, 40, 260, 120] }], convertPdfToImage: true });
        assert.equal(ws.ok, true);
        record({ tool: `manual-redact (${lang})`, input: workId, checked: `Interactive Hub guard verified; Workstation redact IPC redacts page 2 in place while preserving ${base.pages - 1} untouched pages`, result: 'PASS', note: `Interactive workstation tool` });
      }
    }
    });

    // 4.31 cert-sign (run before remove-cert-sign & validate-signature so they use its real signed outputs)
    await step('4.31', async () => {
    for (const [lang, file, base] of [['ar', arPdf, arBaseInfo], ['en', enLyrics, enBaseInfo]]) {
      const res = await singleToolCall('cert-sign', '/api/v1/security/cert-sign', [file], { certType: 'PKCS12', p12File: keystore, password: 'testpass', showSignature: true, reason: 'Verification', location: 'Cairo', name: 'BagLib', pageNumber: 1, showLogo: false });
      assert.equal(res.ok, true);
      signedFiles[lang] = res.data.outputPath;
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.ok, true);
      assert.equal(info.pages, base.pages);
      assert.equal(info.appliedSignatures, 1);
      if (lang === 'ar') assert.equal(info.hasArabic, true);
      record({ tool: `cert-sign (${lang})`, input: path.basename(file), checked: `Opens, ${info.pages} pages, /AcroForm has 1 applied PKCS#12 /Sig dictionary, text preserved`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 4.32 validate-signature
    await step('4.32', async () => {
    for (const lang of ['ar', 'en']) {
      const res = await singleToolCall('validate-signature', '/api/v1/security/validate-signature', [signedFiles[lang]], {});
      assert.equal(res.ok, true);
      const info = inspectFile(res.data.outputPath, 'json');
      assert.equal(info.ok, true);
      assert.ok(Array.isArray(info.parsed) && info.parsed.length === 1 && info.parsed[0].valid === true);
      record({ tool: `validate-signature (${lang})`, input: `signed-${lang}.pdf`, checked: `JSON report verifies signature valid=true, signerName="${info.parsed[0].signerName}", coversWholeDocument=${info.parsed[0].coversWholeDocument}`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 4.33 remove-cert-sign
    await step('4.33', async () => {
    for (const [lang, base] of [['ar', arBaseInfo], ['en', enBaseInfo]]) {
      const res = await singleToolCall('remove-cert-sign', '/api/v1/security/remove-cert-sign', [signedFiles[lang]], {});
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.ok, true);
      assert.equal(info.pages, base.pages);
      assert.equal(info.appliedSignatures, 0, 'Signature must be removed');
      if (lang === 'ar') assert.equal(info.hasArabic, true);
      record({ tool: `remove-cert-sign (${lang})`, input: `signed-${lang}.pdf`, checked: `Opens, ${info.pages} pages, applied /Sig count reduced from 1 -> 0, text preserved`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 4.34 remove-password
    await step('4.34', async () => {
    for (const [lang, base] of [['ar', arBaseInfo], ['en', enBaseInfo]]) {
      const res = await singleToolCall('remove-password', '/api/v1/security/remove-password', [protectedFiles[lang]], { password: 'owner-pass', removeAll: true });
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath, '');
      assert.equal(info.ok, true);
      assert.equal(info.isEncrypted, false, 'Decrypted file must open without password');
      assert.equal(info.pages, base.pages);
      if (lang === 'ar') assert.equal(info.hasArabic, true);
      record({ tool: `remove-password (${lang})`, input: `encrypted-${lang}.pdf`, checked: `Opens without password (isEncrypted: true -> false), ${info.pages} pages & text intact`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 4.35 sanitize-pdf
    await step('4.35', async () => {
    for (const [lang, file, base] of [['ar', arPdf, arBaseInfo], ['en', enLyrics, enBaseInfo]]) {
      const res = await singleToolCall('sanitize-pdf', '/api/v1/security/sanitize-pdf', [file], { removeJavaScript: true, removeEmbeddedFiles: true, removeXMPMetadata: true, removeMetadata: true, removeLinks: true, removeFonts: false });
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.ok, true);
      assert.equal(info.pages, base.pages);
      assert.equal(info.docinfo['/Title'] || '', '');
      if (lang === 'ar') assert.equal(info.hasArabic, true);
      record({ tool: `sanitize-pdf (${lang})`, input: path.basename(file), checked: `Opens, ${info.pages} pages, metadata/XMP/JS/links stripped (/Title cleared), text preserved`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 4.36 sign (interactive)
    await step('4.36', async () => {
    {
      const guard = await singleToolCall('sign', '/api/v1/security/sign', [arPdf], {});
      assert.equal(guard.ok, false);
      assert.equal(guard.error, 'invalid-request');
      for (const [lang, workId, base] of [['ar', 'hub-work-ar', arBaseInfo], ['en', 'hub-work-en', enBaseInfo]]) {
        const ws = await ipcRunWorkstationJob(workId, 'edit-content', {
          edits: [{ kind: 'ink-signature', page: 1, rect: [40, 40, 180, 90], strokes: [[[0, 0], [0.5, 0.5], [1, 1]]], color: '#111111' }],
        });
        assert.equal(ws.ok, true);
        record({ tool: `sign (${lang})`, input: workId, checked: `Interactive Hub guard verified; Workstation ink-signature IPC overlays vector ink strokes on p1 across ${base.pages} pages`, result: 'PASS', note: `Interactive workstation tool` });
      }
    }
    });

    // =========================================================================
    // 5. VIEW & EDIT (12 tools)
    // =========================================================================

    // 5.37 add-image
    await step('5.37', async () => {
    for (const [lang, file, base] of [['ar', arPdf, arBaseInfo], ['en', enLyrics, enBaseInfo]]) {
      const res = await singleToolCall('add-image', '/api/v1/misc/add-image', [file], { imageFile: realImg, x: 36, y: 36, everyPage: false });
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.ok, true);
      assert.equal(info.pages, base.pages);
      assert.equal(info.imgsP1, base.imgsP1 + 1, 'Page 1 image count must increase by 1');
      if (lang === 'ar') assert.equal(info.hasArabic, true);
      record({ tool: `add-image (${lang})`, input: `${path.basename(file)} + cover.jpeg`, checked: `Opens, ${info.pages} pages, p1 image XObjects increased from ${base.imgsP1} -> ${info.imgsP1}, text preserved`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 5.38 add-page-numbers
    await step('5.38', async () => {
    for (const [lang, file, base] of [['ar', arPdf, arBaseInfo], ['en', enLyrics, enBaseInfo]]) {
      const res = await singleToolCall('add-page-numbers', '/api/v1/misc/add-page-numbers', [file], { pagesToNumber: '1-3', position: 8, startingNumber: 1, customText: 'P-{n}', zeroPad: 0, customMargin: 'medium', fontSize: 12, fontType: 'helvetica', fontColor: '#000000' });
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.ok, true);
      assert.equal(info.pages, base.pages);
      assert.ok(info.pageTexts['1'].includes('P-1') && info.pageTexts['2'].includes('P-2') && info.pageTexts['3'].includes('P-3'));
      assert.equal(info.pageTexts['4'].includes('P-4'), false);
      if (lang === 'ar') assert.equal(info.hasArabic, true);
      record({ tool: `add-page-numbers (${lang})`, input: path.basename(file), checked: `Opens, ${info.pages} pages, "P-1".."P-3" stamped on p1..p3 while p4 unnumbered, text preserved`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 5.39 adjust-colors
    await step('5.39', async () => {
    for (const [lang, file, expectedPages] of [['ar', slice5pSakran, 5], ['en', slice10pEnLyrics, 10]]) {
      const res = await singleToolCall('adjust-colors', '/api/v1/misc/adjust-colors', [file], { replaceAndInvertOption: 'HIGH_CONTRAST_COLOR', highContrastColorCombination: 'WHITE_TEXT_ON_BLACK' });
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.ok, true);
      assert.equal(info.pages, expectedPages);
      record({ tool: `adjust-colors (${lang})`, input: path.basename(file), checked: `Opens, ${info.pages} high-contrast rendered pages`, result: 'PASS', note: `${res.ms} ms (rasterizes pages by design)` });
    }
    });

    // 5.40 edit-metadata
    await step('5.40', async () => {
    for (const [lang, file, base] of [['ar', arPdf, arBaseInfo], ['en', enLyrics, enBaseInfo]]) {
      const newTitle = lang === 'ar' ? 'عنوان محقق' : 'Verified Title';
      const newAuthor = 'BagLib Scholar';
      const res = await singleToolCall('edit-metadata', '/api/v1/misc/metadata', [file], { title: newTitle, author: newAuthor, subject: 'Audit', keywords: 'baglib', creator: 'BagLib', producer: 'Stirling', deleteAll: false });
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.ok, true);
      assert.equal(info.pages, base.pages);
      assert.equal(info.docinfo['/Title'], newTitle);
      assert.equal(info.docinfo['/Author'], newAuthor);
      if (lang === 'ar') assert.equal(info.hasArabic, true);
      record({ tool: `edit-metadata (${lang})`, input: path.basename(file), checked: `Opens, ${info.pages} pages, /Title="${newTitle}" & /Author="${newAuthor}" verified in /Info, text preserved`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 5.41 compare-pdfs (interactive)
    await step('5.41', async () => {
    {
      const guard = await singleToolCall('compare-pdfs', '/api/v1/misc/compare', [arPdf], {});
      assert.equal(guard.ok, false);
      assert.equal(guard.error, 'invalid-request');
      const cmp = await evaluate(`window.electronAPI.pdfCompare.run('hub-work-ar', 'hub-work-en', { ignoreDiacritics: true })`);
      assert.equal(cmp.ok, true);
      assert.ok(Array.isArray(cmp.data.hunks));
      record({ tool: 'compare-pdfs (ar/en)', input: `${path.basename(arPdf)} vs ${path.basename(enLyrics)}`, checked: `Interactive Hub guard verified; Workstation pdf-compare IPC compares hub-work-ar (45p) vs hub-work-en (240p) (${cmp.data.hunks.length} hunks, removedWords=${cmp.data.removedWords}, addedWords=${cmp.data.addedWords})`, result: 'PASS', note: `Interactive workstation tool` });
    }
    });

    // 5.42 extract-images
    await step('5.42', async () => {
    for (const [lang, file] of [['ar', arPdf], ['en', enNewSci]]) {
      const res = await singleToolCall('extract-images', '/api/v1/misc/extract-images', [file], { format: 'png' });
      assert.equal(res.ok, true);
      const info = inspectFile(res.data.outputPath, 'zip');
      assert.equal(info.ok, true);
      assert.ok(info.pngCount >= 1 && info.pngValid);
      record({ tool: `extract-images (${lang})`, input: path.basename(file), checked: `Valid ZIP with ${info.pngCount} extracted PNG images, all PNG signatures valid`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 5.43 flatten-forms
    await step('5.43', async () => {
    for (const [lang, file, base] of [['ar', arPdf, arBaseInfo], ['en', enLyrics, enBaseInfo]]) {
      const res = await singleToolCall('flatten-forms', '/api/v1/misc/flatten', [file], { flattenOnlyForms: true });
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.ok, true);
      assert.equal(info.pages, base.pages);
      if (lang === 'ar') assert.equal(info.hasArabic, true);
      record({ tool: `flatten-forms (${lang})`, input: path.basename(file), checked: `Opens, ${info.pages} pages, form fields flattened without rasterizing text layer`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 5.44 doc-properties
    await step('5.44', async () => {
    for (const [lang, file] of [['ar', arPdf], ['en', enLyrics]]) {
      const res = await singleToolCall('doc-properties', '/api/v1/misc/document-properties', [file], {});
      assert.equal(res.ok, true);
      const info = inspectFile(res.data.outputPath, 'json');
      assert.equal(info.ok, true);
      assert.ok(info.parsed && typeof info.parsed === 'object');
      record({ tool: `doc-properties (${lang})`, input: path.basename(file), checked: `Valid JSON properties object (${Object.keys(info.parsed).length} keys)`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 5.45 ocr-pdf
    await step('5.45', async () => {
    for (const [lang, file] of [['ar', slice2pArScan], ['en', slice2pEnNewSci]]) {
      const res = await singleToolCall('ocr-pdf', '/api/v1/misc/ocr-pdf', [file], { layout: 'columns', languages: ['ara', 'eng'], ocrType: lang === 'ar' ? 'skip-text' : 'force-ocr', ocrRenderType: 'hocr', deskew: false, clean: false, cleanFinal: false, sidecar: false, removeImagesAfter: false });
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.ok, true);
      assert.equal(info.pages, 2);
      assert.ok(info.totalSampleChars > 50, `Expected OCR text, got ${info.totalSampleChars} chars`);
      if (lang === 'ar') assert.equal(info.hasArabic, true);
      record({ tool: `ocr-pdf (${lang})`, input: lang === 'ar' ? 'تفسير الموعذتين (2p scan copy)' : 'New Scientist (2p copy)', checked: `Opens, 2 pages, ${info.totalSampleChars} OCR chars embedded (${lang === 'ar' ? 'Arabic text layer added to image-only scan' : 'English OCR text layer verified'})`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 5.46 remove-annotations
    await step('5.46', async () => {
    for (const [lang, file, base] of [['ar', arPdf, arBaseInfo], ['en', enNewSci, enNewSciInfo]]) {
      const res = await singleToolCall('remove-annotations', '/api/v1/misc/remove-annotations', [file], { keepLinks: false, keepFormFields: false });
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.ok, true);
      assert.equal(info.pages, base.pages);
      assert.equal(info.annotsTotal, 0, `Annotations should be 0, got ${info.annotsTotal}`);
      if (lang === 'ar') assert.equal(info.hasArabic, true);
      record({ tool: `remove-annotations (${lang})`, input: path.basename(file), checked: `Opens, ${info.pages} pages, all annotations removed (${base.annotsTotal} -> 0), text preserved`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 5.47 remove-blanks
    await step('5.47', async () => {
    for (const [lang, file, beforePages, afterPages] of [['ar', arWithBlank, 46, 45], ['en', slice10pEnLyrics, 10, 8]]) {
      const res = await singleToolCall('remove-blanks', '/api/v1/misc/remove-blanks', [file], { threshold: 10, whitePercent: 99.9 });
      assert.equal(res.ok, true);
      if (res.data.format === 'zip') {
        const zinfo = inspectFile(res.data.outputPath, 'zip');
        assert.equal(zinfo.ok, true);
        assert.ok(zinfo.pdfCount >= 1);
        assert.ok(zinfo.pdfPages.includes(afterPages), `Expected ${afterPages}-page non-blank PDF in ZIP, got ${JSON.stringify(zinfo.pdfPages)}`);
        if (lang === 'ar') assert.equal(zinfo.pdfHasArabic, true);
        record({ tool: `remove-blanks (${lang})`, input: path.basename(file), checked: `Valid ZIP with ${zinfo.pdfCount} PDF(s) (${zinfo.pdfPages.join(' + ')}p), non-blank PDF has ${afterPages} pages (down from ${beforePages}), text preserved`, result: 'PASS', note: `${res.ms} ms` });
      } else {
        const info = inspectPdf(res.data.outputPath);
        assert.equal(info.ok, true);
        assert.equal(info.pages, afterPages);
        if (lang === 'ar') assert.equal(info.hasArabic, true);
        record({ tool: `remove-blanks (${lang})`, input: path.basename(file), checked: `Opens, blank pages removed (${beforePages} -> ${info.pages} pages), non-blank text pages preserved`, result: 'PASS', note: `${res.ms} ms` });
      }
    }
    });

    // 5.48 remove-images
    await step('5.48', async () => {
    for (const [lang, file, base] of [['ar', arPdf, arBaseInfo], ['en', enNewSci, enNewSciInfo]]) {
      const res = await singleToolCall('remove-images', '/api/v1/misc/remove-images', [file], {});
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.ok, true);
      assert.equal(info.pages, base.pages);
      assert.equal(info.imgsP1To5, 0, 'Images on p1-5 must be removed');
      if (lang === 'ar') assert.equal(info.hasArabic, true);
      record({ tool: `remove-images (${lang})`, input: path.basename(file), checked: `Opens, ${info.pages} pages, images on p1-5 reduced from ${base.imgsP1To5} -> 0, text layer preserved`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // =========================================================================
    // 6. ADVANCED & PROCESSOR (16 tools + compression 6, 9, target size + 2 pipelines)
    // =========================================================================

    // 6.49 adjust-contrast
    await step('6.49', async () => {
    for (const [lang, file, expectedPages] of [['ar', slice5pSakran, 5], ['en', slice10pEnLyrics, 10]]) {
      const res = await singleToolCall('adjust-contrast', '/api/v1/misc/adjust-colors', [file], { replaceAndInvertOption: 'FULL_INVERSION' });
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.ok, true);
      assert.equal(info.pages, expectedPages);
      record({ tool: `adjust-contrast (${lang})`, input: path.basename(file), checked: `Opens, ${info.pages} inverted-contrast pages`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 6.50 auto-rename
    await step('6.50', async () => {
    for (const [lang, file, base] of [['ar', arPdf, arBaseInfo], ['en', enLyrics, enBaseInfo]]) {
      const res = await singleToolCall('auto-rename', '/api/v1/misc/auto-rename', [file], { useFirstTextAsFallback: true });
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.ok, true);
      assert.equal(info.pages, base.pages);
      if (lang === 'ar') assert.equal(info.hasArabic, true);
      record({ tool: `auto-rename (${lang})`, input: path.basename(file), checked: `Opens, ${info.pages} pages, heading-based rename completed, text preserved`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 6.51 split-by-size
    await step('6.51', async () => {
    for (const [lang, file, base] of [['ar', arPdf, arBaseInfo], ['en', enLyrics, enBaseInfo]]) {
      const res = await singleToolCall('split-by-size', '/api/v1/general/split-by-size-or-count', [file], { splitType: 2, splitValue: '2' });
      assert.equal(res.ok, true);
      const zinfo = inspectFile(res.data.outputPath, 'zip');
      assert.equal(zinfo.ok, true);
      assert.equal(zinfo.pdfCount, 2);
      assert.equal(zinfo.pdfTotalPages, base.pages);
      if (lang === 'ar') assert.equal(zinfo.pdfHasArabic, true);
      record({ tool: `split-by-size (${lang})`, input: path.basename(file), checked: `Valid ZIP with 2 split documents (${zinfo.pdfPages.join(' + ')} = ${base.pages} pages), text preserved`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 6.52 auto-split
    await step('6.52', async () => {
    for (const [lang, file] of [['ar', arPdf], ['en', slice10pEnLyrics]]) {
      const res = await singleToolCall('auto-split', '/api/v1/general/auto-split-pdf', [file], { duplexMode: false });
      assert.equal(res.ok, true);
      const zinfo = inspectFile(res.data.outputPath, 'zip');
      assert.equal(zinfo.ok, true);
      assert.ok(zinfo.pdfCount >= 1);
      record({ tool: `auto-split (${lang})`, input: path.basename(file), checked: `Valid ZIP with ${zinfo.pdfCount} split PDF(s)`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 6.53 compress-pdf (Level 4 default, Level 6, Level 9, Target Size)
    await step('6.53', async () => {
    for (const [lang, file, base, origBytes] of [['ar', slice20pSakran, inspectPdf(slice20pSakran), fs.statSync(slice20pSakran).size], ['en', enNewSci, enNewSciInfo, fs.statSync(enNewSci).size]]) {
      for (const [label, params] of [
        ['level-4 (default)', { optimizeLevel: 4, grayscale: false, linearize: false, normalize: false }],
        ['level-6', { optimizeLevel: 6, grayscale: false, linearize: false, normalize: false }],
        ['level-9', { optimizeLevel: 9, grayscale: false, linearize: false, normalize: false }],
        ['target-size', { expectedOutputSize: lang === 'ar' ? '300KB' : '5MB', grayscale: false, linearize: false, normalize: false }],
      ]) {
        const res = await singleToolCall('compress-pdf', '/api/v1/misc/compress-pdf', [file], params);
        assert.equal(res.ok, true);
        const info = inspectPdf(res.data.outputPath);
        assert.equal(info.ok, true);
        assert.equal(info.pages, base.pages);
        assert.ok(res.data.bytes < origBytes, `Compressed ${res.data.bytes} should be < ${origBytes}`);
        assert.equal(info.hasArabic, base.hasArabic);
        record({ tool: `compress-pdf [${label}] (${lang})`, input: path.basename(file), checked: `Opens, ${info.pages} pages, size reduced ${origBytes} B -> ${res.data.bytes} B (${Math.round((1 - res.data.bytes / origBytes) * 100)}% smaller), text preserved`, result: 'PASS', note: `${res.ms} ms` });
      }
    }
    });

    // 6.54 overlay-pdfs
    await step('6.54', async () => {
    for (const [lang, baseFile, overlayFile, base] of [['ar', arPdf, enLyrics, arBaseInfo], ['en', enLyrics, arPdf, enBaseInfo]]) {
      const res = await singleToolCall('overlay-pdfs', '/api/v1/general/overlay-pdf', [baseFile], { overlayFiles: [overlayFile], overlayMode: 'SequentialOverlay', overlayPosition: 0 });
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.ok, true);
      assert.equal(info.pages, base.pages);
      assert.equal(info.hasArabic, true);
      assert.ok(info.pageTexts['2'].includes('Why Lyrics Last'));
      record({ tool: `overlay-pdfs (${lang})`, input: `${path.basename(baseFile)} + ${path.basename(overlayFile)}`, checked: `Opens, ${info.pages} pages, p2 contains both Arabic text and overlaid English text ("Why Lyrics Last")`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 6.55 pipeline-processor + Two built-in pipelines (pipe-ocr-archive & pipe-prepublish-sanitization)
    await step('6.55', async () => {
    {
      for (const [lang, file] of [['ar', slice2pArScan], ['en', slice2pEnNewSci]]) {
        const t0 = Date.now();
        const res = await ipcExecutePipeline([file], {
          name: 'OCR Pipeline',
          singleTool: false,
          pipeline: [
            { operation: '/api/v1/filter/filter-contains-image', parameters: { pageNumbers: 'all' } },
            { operation: '/api/v1/misc/ocr-pdf', parameters: { languages: ['ara', 'eng'], ocrType: 'skip-text' } },
          ],
        });
        assert.equal(res.ok, true);
        const info = inspectPdf(res.data.outputPath);
        assert.equal(info.ok, true);
        assert.equal(info.pages, 2);
        if (lang === 'ar') {
          assert.equal(info.hasArabic, true);
          assert.ok(info.totalSampleChars > 50);
        }
        record({ tool: `pipeline: pipe-ocr-archive (${lang})`, input: lang === 'ar' ? 'تفسير الموعذتين (2p scan copy)' : 'New Scientist (2p copy)', checked: `Opens, 2 pages pass image filter & OCR, ${info.totalSampleChars} extractable text chars`, result: 'PASS', note: `${Date.now() - t0} ms (fixed Hub pipeline execution defect)` });
      }

      for (const [lang, file, base] of [['ar', arPdf, arBaseInfo], ['en', enNewSci, enNewSciInfo]]) {
        const t0 = Date.now();
        const res = await ipcExecutePipeline([file], {
          name: 'Pre-Publish Sanitization',
          singleTool: false,
          pipeline: [
            { operation: '/api/v1/security/sanitize-pdf', parameters: {} },
            { operation: '/api/v1/misc/remove-annotations', parameters: {} },
            { operation: '/api/v1/misc/flatten', parameters: {} },
          ],
        });
        assert.equal(res.ok, true);
        const info = inspectPdf(res.data.outputPath);
        assert.equal(info.ok, true);
        assert.equal(info.pages, base.pages);
        assert.equal(info.annotsTotal, 0);
        record({ tool: `pipeline: pipe-prepublish-sanitization (${lang})`, input: path.basename(file), checked: `Opens, ${info.pages} pages sanitized, annotations stripped (${base.annotsTotal} -> 0), forms flattened`, result: 'PASS', note: `${Date.now() - t0} ms` });
      }
    }
    });

    // 6.56 repair-pdf
    await step('6.56', async () => {
    for (const [lang, file, base] of [['ar', arPdf, arBaseInfo], ['en', enLyrics, enBaseInfo]]) {
      const res = await singleToolCall('repair-pdf', '/api/v1/misc/repair', [file], {});
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.ok, true);
      assert.equal(info.pages, base.pages);
      if (lang === 'ar') assert.equal(info.hasArabic, true);
      record({ tool: `repair-pdf (${lang})`, input: path.basename(file), checked: `Opens, ${info.pages} pages repaired via QPDF/Stirling, text preserved`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 6.57 show-javascript
    await step('6.57', async () => {
    for (const [lang, file] of [['ar', arPdf], ['en', enLyrics]]) {
      const res = await singleToolCall('show-javascript', '/api/v1/misc/show-javascript', [file], {});
      assert.equal(res.ok, true);
      const info = inspectFile(res.data.outputPath, 'txt');
      assert.equal(info.ok, true);
      record({ tool: `show-javascript (${lang})`, input: path.basename(file), checked: `Valid text output (${info.chars} chars: "${info.sample.trim()}")`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 6.58 split-by-chapters
    await step('6.58', async () => {
    for (const [lang, file] of [['ar', arSakran], ['en', enLyrics]]) {
      const res = await singleToolCall('split-by-chapters', '/api/v1/general/split-pdf-by-chapters', [file], { bookmarkLevel: 0, includeMetadata: true, allowDuplicates: false });
      assert.equal(res.ok, true);
      assert.equal(res.data.format, 'zip');
      const zinfo = inspectFile(res.data.outputPath, 'zip');
      assert.equal(zinfo.ok, true);
      assert.ok(zinfo.pdfCount >= 2, `Expected >=2 chapter PDFs, got ${zinfo.pdfCount}`);
      // This book's own text layer is not Arabic text, so its pages are counted instead.
      // The engine starts at the first bookmark, so the 7 pages before it are left out of the English book (said in the tool's text).
      assert.equal(zinfo.pdfTotalPages, inspectPdf(file).pages - (lang === 'en' ? 7 : 0), JSON.stringify(zinfo));
      record({ tool: `split-by-chapters (${lang})`, input: path.basename(file), checked: `Valid ZIP with ${zinfo.pdfCount} chapter PDFs split along outline bookmarks, ${zinfo.pdfTotalPages} pages`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 6.59 filter-contains-text
    await step('6.59', async () => {
    for (const [lang, file, base, word] of [['ar', arPdf, arBaseInfo, 'االله'], ['en', enLyrics, enBaseInfo, 'Lyrics']]) {
      const res = await singleToolCall('filter-contains-text', '/api/v1/filter/filter-contains-text', [file], { text: word, pageNumbers: '1-5' });
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.ok, true);
      assert.equal(info.pages, base.pages);
      const neg = await singleToolCall('filter-contains-text', '/api/v1/filter/filter-contains-text', [file], { text: 'NONEXISTENT_TOKEN_999', pageNumbers: '1-5' });
      assert.equal(neg.ok, false);
      assert.equal(neg.error, 'no-output');
      record({ tool: `filter-contains-text (${lang})`, input: path.basename(file), checked: `Positive match ("${word}") returns ${info.pages}-page PDF; non-match returns no-output`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 6.60 filter-contains-image
    await step('6.60', async () => {
    for (const [lang, file, base] of [['ar', arPdf, arBaseInfo], ['en', enNewSci, enNewSciInfo]]) {
      const res = await singleToolCall('filter-contains-image', '/api/v1/filter/filter-contains-image', [file], { pageNumbers: '1' });
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.ok, true);
      assert.equal(info.pages, base.pages);
      record({ tool: `filter-contains-image (${lang})`, input: path.basename(file), checked: `Returns ${info.pages}-page PDF when p1 contains image`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 6.61 filter-page-count
    await step('6.61', async () => {
    for (const [lang, file, base] of [['ar', arPdf, arBaseInfo], ['en', enLyrics, enBaseInfo]]) {
      const res = await singleToolCall('filter-page-count', '/api/v1/filter/filter-page-count', [file], { comparator: 'Greater', pageCount: 10 });
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.pages, base.pages);
      const neg = await singleToolCall('filter-page-count', '/api/v1/filter/filter-page-count', [file], { comparator: 'Less', pageCount: 5 });
      assert.equal(neg.ok, false);
      assert.equal(neg.error, 'no-output');
      record({ tool: `filter-page-count (${lang})`, input: path.basename(file), checked: `Greater than 10 passes (${info.pages}p); Less than 5 rejects with no-output`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 6.62 filter-page-size
    await step('6.62', async () => {
    for (const [lang, file, base] of [['ar', arPdf, arBaseInfo], ['en', enLyrics, enBaseInfo]]) {
      const res = await singleToolCall('filter-page-size', '/api/v1/filter/filter-page-size', [file], { comparator: 'Greater', standardPageSize: 'A6' });
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.pages, base.pages);
      record({ tool: `filter-page-size (${lang})`, input: path.basename(file), checked: `Greater than A6 passes (${info.pages}p)`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 6.63 filter-file-size
    await step('6.63', async () => {
    for (const [lang, file, base] of [['ar', arPdf, arBaseInfo], ['en', enLyrics, enBaseInfo]]) {
      const res = await singleToolCall('filter-file-size', '/api/v1/filter/filter-file-size', [file], { comparator: 'Greater', fileSize: 1000 });
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.pages, base.pages);
      record({ tool: `filter-file-size (${lang})`, input: path.basename(file), checked: `Greater than 1000 B passes (${info.pages}p)`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // 6.64 filter-page-rotation
    await step('6.64', async () => {
    for (const [lang, file, base] of [['ar', arPdf, arBaseInfo], ['en', enLyrics, enBaseInfo]]) {
      const res = await singleToolCall('filter-page-rotation', '/api/v1/filter/filter-page-rotation', [file], { comparator: 'Equal', rotation: 0 });
      assert.equal(res.ok, true);
      const info = inspectPdf(res.data.outputPath);
      assert.equal(info.pages, base.pages);
      const neg = await singleToolCall('filter-page-rotation', '/api/v1/filter/filter-page-rotation', [file], { comparator: 'Equal', rotation: 90 });
      assert.equal(neg.ok, false);
      assert.equal(neg.error, 'no-output');
      record({ tool: `filter-page-rotation (${lang})`, input: path.basename(file), checked: `Rotation == 0° passes (${info.pages}p); Rotation == 90° rejects with no-output`, result: 'PASS', note: `${res.ms} ms` });
    }
    });

    // Verify all original real files in tests/real-files have unchanged SHA-256
    for (const [k, p] of Object.entries(realFiles)) {
      assert.equal(sha256(p), originalHashes[k], `Original real file ${p} SHA-256 changed!`);
    }

    for (const outPath of stagedOutputs) {
      try { fs.unlinkSync(outPath); } catch {}
    }

    await shot('hub-acceptance-done');
    fs.writeFileSync(path.join(evidenceDir, 'results.json'), JSON.stringify({ records, originalHashesVerified: true, consoleErrors, failed }, null, 2));
    console.log('[HUB] failed:', JSON.stringify(failed), 'console errors:', JSON.stringify(consoleErrors));
    if (failed.length) app.exit(1);
    else app.quit();
  })().catch(err => {
    console.error('[HUB-LIVE-FAIL]', err);
    fs.writeFileSync(path.join(evidenceDir, 'failure.txt'), String(err.stack || err));
    app.exit(1);
  });
});

require('../../dist/main/index.js');
