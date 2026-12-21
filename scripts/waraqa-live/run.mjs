// KEY-688 live check: OCR in the real app with Waraqa as the default engine, UI in Arabic then English, off-screen.
// Arabic: a real image-only scan from tests/real-files (copied into the throwaway profile; the file itself is untouched).
// English: no English scan exists in tests/real-files and text-layer PDFs must never be OCRed, so a page of the real
// English PDF rendered and degraded by scripts/ocr-scenarios/build_english.py is wrapped as an image-only PDF.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import electron from 'electron';
import { rendererAnswers } from '../lib/renderer.mjs';

const directory = fs.mkdtempSync(path.resolve('.baglib-data/waraqa-live-'));
const evidence = path.resolve('.baglib-data/waraqa-live-evidence');
fs.mkdirSync(evidence, { recursive: true });
fs.copyFileSync(path.resolve('tests/real-files/pdf/ar/scanned-image-only/تفسير الموعذتين لابن تيمية.pdf'), path.join(directory, 'arabic-scan.pdf'));
const englishPage = path.resolve('.baglib-data/ocr-gt-en/pages/newsci_p20.png');
execFileSync(path.resolve('.baglib-data/pdf-engine/venv/Scripts/python.exe'), ['-c', 'import img2pdf,sys; open(sys.argv[2],"wb").write(img2pdf.convert(sys.argv[1], layout_fun=img2pdf.get_fixed_dpi_layout_fun((300,300))))', englishPage, path.join(directory, 'english-scan.pdf')]);

const nextProcess = (await rendererAnswers()) ? null : spawn(process.execPath,
  ['node_modules/next/dist/bin/next', 'dev', 'src/renderer', '-p', '3000', '-H', '127.0.0.1'], { stdio: 'ignore', windowsHide: true });
for (let i = 0; i < 90 && !(await rendererAnswers()); i++) await new Promise(resolve => setTimeout(resolve, 1000));
const run = lang => new Promise((resolve, reject) => {
  const env = { ...process.env, BAGLIB_DATA_DIR: path.join(directory, lang), WARAQA_LIVE_FILES: directory, WARAQA_LIVE_EVIDENCE: evidence, WARAQA_LIVE_LANG: lang, BAGLIB_REGISTER_PROTOCOL: '0' };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(electron, ['scripts/waraqa-live/main.cjs'], { stdio: 'inherit', env });
  child.on('exit', code => (code === 0 ? resolve() : reject(new Error(`${lang} exited with ${code}`))));
});
try { await run(process.env.ONLY || 'ar'); if (!process.env.ONLY) await run('en'); console.log(`[waraqa-live] both passed; evidence in ${evidence}`); process.exitCode = 0; }
catch (error) { console.error(error); process.exitCode = 1; }
finally {
  try { nextProcess?.kill('SIGTERM'); } catch {}
  try { fs.rmSync(directory, { recursive: true, force: true }); } catch {}
  setTimeout(() => process.exit(process.exitCode ?? 0), 500);
}
