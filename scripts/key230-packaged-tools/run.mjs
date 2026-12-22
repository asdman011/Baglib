// KEY-230 check of a packaged build: PDF tools present, clip to PDF and OCR work, in Arabic and English.
// The packaged app is driven over the DevTools protocol with a throwaway profile; its window is moved off-screen.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const exe = path.resolve(process.argv[2] || 'release/key591/win-unpacked/Baglib.exe');
const evidence = path.resolve('docs/agent-ops/reports/KEY-230-packaged');
fs.mkdirSync(evidence, { recursive: true });
const arBook = path.resolve('tests/real-files/pdf/ar/text-layer/مآلات الخطاب المدني _إبراهيم السكران.pdf');
const enBook = path.resolve('tests/real-files/pdf/en/text-layer/Why lyrics last_ evolution, cognition, and Shakesp.pdf');
const scanned = path.resolve('tests/real-files/pdf/ar/scanned-image-only/تهافت الفلاسفة.pdf');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function runOne(lang, port) {
  const profile = fs.mkdtempSync(path.resolve('.baglib-data/key230-tools-'));
  // Only Windows' own folders on PATH, so the app can use nothing but the tools it ships with.
  const env = { ...process.env, BAGLIB_REGISTER_PROTOCOL: '0', PATH: 'C:\\Windows\\System32;C:\\Windows' };
  delete env.Path;
  delete env.ELECTRON_RUN_AS_NODE; // set in a terminal started from Electron; it would run the app as plain Node
  const child = spawn(exe, [`--user-data-dir=${profile}`, `--remote-debugging-port=${port}`], { env, stdio: 'ignore', windowsHide: true });
  const result = { lang, checks: {}, errors: [] };
  try {
    let target;
    for (let i = 0; i < 240 && !target; i++) {
      await pause(500);
      try {
        const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
        target = list.find(item => item.type === 'page' && item.url.startsWith('app://'));
      } catch {}
    }
    if (!target) throw new Error('no page');
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    let id = 0;
    const waiting = new Map();
    ws.onmessage = event => {
      const message = JSON.parse(event.data);
      if (message.id && waiting.has(message.id)) { waiting.get(message.id)(message); waiting.delete(message.id); }
      if (message.method === 'Runtime.exceptionThrown') result.errors.push(message.params.exceptionDetails.text);
      if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') result.errors.push(message.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 300));
    };
    const send = (method, params = {}) => new Promise(resolve => { const n = ++id; waiting.set(n, resolve); ws.send(JSON.stringify({ id: n, method, params })); });
    const evaluate = async expression => {
      const reply = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (reply.result?.exceptionDetails) throw new Error(`${reply.result.exceptionDetails.text}: ${expression.slice(0, 120)}`);
      return reply.result?.result?.value;
    };
    const until = async (expression, label, tries = 120) => {
      for (let i = 0; i < tries; i++) { try { if (await evaluate(expression)) return; } catch {} await pause(500); }
      throw new Error(`timed out: ${label}`);
    };
    // Off the screen at once, so the check does not cover the user's work.
    const { windowId } = (await send('Browser.getWindowForTarget')).result ?? {};
    if (windowId) await send('Browser.setWindowBounds', { windowId, bounds: { left: -3000, top: 0, width: 1440, height: 960 } });
    await send('Runtime.enable');

    await until('!!window.electronAPI?.settings', 'api');
    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true, guides: { library: true, reader: true, notes: true, cards: true, sunnah: true } })");
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await evaluate('location.reload()').catch(() => undefined);
    await pause(1500);
    await until(`document.documentElement.lang === '${lang}' && !!window.electronAPI?.pdfEditor`, 'shell');
    result.checks.shell = true;
    // PDF tools the Hub offers in the installed app.
    const engine = await evaluate('window.electronAPI.pdfEditor.engineStatus().then(value => JSON.stringify(value))');
    const caps = await evaluate('window.electronAPI.pdfEditor.capabilities().then(value => JSON.stringify(value))');
    result.engine = JSON.parse(engine);
    result.capabilities = JSON.parse(caps);
    // One Hub tool through Stirling-PDF (started on demand), on a real book of this language.
    const toolSource = lang === 'ar' ? arBook : enBook;
    const toolStarted = Date.now();
    const tool = JSON.parse(await evaluate(`window.electronAPI.pdfEditor.executePipeline(${JSON.stringify({ filePaths: [toolSource], pipelineConfig: { name: 'Standalone: extract-pages', singleTool: true, pipeline: [{ operation: '/api/v1/general/extract-pages', parameters: { pageNumbers: '1,2' } }] } })}).then(value => JSON.stringify(value)).catch(error => JSON.stringify({ ok: false, error: String(error) }))`));
    result.tool = { ok: tool.ok, error: tool.error, seconds: Math.round((Date.now() - toolStarted) / 1000), output: tool.data?.outputPath };
    result.checks.hubTool = tool.ok === true && !!tool.data?.outputPath && fs.existsSync(tool.data.outputPath) && fs.readFileSync(tool.data.outputPath).subarray(0, 5).toString() === '%PDF-';
    // Clip a page to PDF (WeasyPrint), with Arabic or English text.
    const html = lang === 'ar'
      ? '<html lang="ar" dir="rtl"><head><title>اختبار القص</title></head><body><article><h1>اختبار القص إلى PDF</h1><p>هذه فقرة عربية لاختبار تحويل صفحة ويب إلى ملف PDF داخل البرنامج المثبت. ' + 'الكلمات العربية يجب أن تظهر متصلة. '.repeat(20) + '</p></article></body></html>'
      : '<html lang="en"><head><title>Clip test</title></head><body><article><h1>Clip to PDF test</h1><p>' + 'This paragraph checks that a web page becomes a PDF inside the installed app. '.repeat(20) + '</p></article></body></html>';
    const clip = JSON.parse(await evaluate(`window.electronAPI.clipper.clipHtml(${JSON.stringify({ url: 'https://example.com/key230-' + lang, html, targetFormat: 'pdf', downloadImages: false, importToLibrary: false, language: lang })}).then(value => JSON.stringify(value)).catch(error => JSON.stringify({ success: false, error: String(error) }))`));
    result.clip = clip;
    result.checks.clipToPdf = clip.success === true && (clip.fileSizeBytes ?? 0) > 1000;
    if (clip.filePath && fs.existsSync(clip.filePath)) result.checks.clipIsPdf = fs.readFileSync(clip.filePath).subarray(0, 5).toString() === '%PDF-';
    // OCR: a page of the real scanned Arabic book, or an English page drawn here (no English scanned book exists).
    let ocrParams;
    if (lang === 'ar') ocrParams = { filePath: scanned, pageNumber: 50, language: 'ar' };
    else {
      const png = await evaluate(`(() => { const c = document.createElement('canvas'); c.width = 1400; c.height = 500; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000'; g.font = '44px Georgia, serif'; ['The quick brown fox jumps over the lazy dog.', 'Reading carefully builds lasting knowledge.', 'BagLib checks optical character recognition.'].forEach((line, i) => g.fillText(line, 60, 120 + i * 110)); return c.toDataURL('image/png').split(',')[1]; })()`);
      ocrParams = { imageBufferOrBase64: png, language: 'en' };
    }
    const started = Date.now();
    const ocr = JSON.parse(await evaluate(`window.electronAPI.ocrRecognizePage(${JSON.stringify(ocrParams)}).then(value => JSON.stringify({ engine: value.engine, words: value.words?.length ?? 0, text: (value.text || '').slice(0, 160) })).catch(error => JSON.stringify({ error: String(error) }))`));
    ocr.seconds = Math.round((Date.now() - started) / 1000);
    result.ocr = ocr;
    result.checks.ocr = !ocr.error && ocr.words > (lang === 'ar' ? 50 : 10) && (lang === 'ar' ? /[\u0600-\u06FF]/u.test(ocr.text) : /quick|brown|knowledge/iu.test(ocr.text));
    ws.close();
  } catch (error) {
    result.error = String(error?.message || error);
  } finally {
    child.kill();
    await pause(1500);
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
  return result;
}

let failed = false;
for (const [lang, port] of [['ar', 9361], ['en', 9362]]) {
  const result = await runOne(lang, port);
  fs.writeFileSync(path.join(evidence, `result-${lang}.json`), JSON.stringify(result, null, 2));
  console.log(`[key230-tools] ${lang}:`, JSON.stringify(result.checks), JSON.stringify(result.ocr), JSON.stringify(result.tool), result.clip?.error || '', result.error ? `ERROR ${result.error}` : '', 'errors', result.errors.length);
  if (result.error || Object.values(result.checks).some(ok => ok !== true)) failed = true;
}
process.exit(failed ? 1 : 0);
