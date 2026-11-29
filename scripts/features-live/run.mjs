// KEY-260 / KEY-470 in the real app, ar and en: every optional part is treated as left out, the signed links file comes from a
// local stand-in, and one real part (the research editor) is downloaded and installed. Throwaway profile; needs the dev server
// on port 3000 and research-editor/dist. Nothing outside this computer is reached.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import electron from 'electron';

const data = path.resolve('.baglib-data');
const directory = fs.mkdtempSync(path.join(data, 'KEY-470-live-'));
const evidence = path.join(data, 'KEY-470-evidence');
fs.mkdirSync(evidence, { recursive: true });
let code = 1;
let server;
try {
  const source = path.join(directory, 'pack');
  fs.cpSync('research-editor/dist', path.join(source, 'research-editor'), { recursive: true });
  const zip = path.join(directory, 'editor.zip');
  const made = spawnSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-a', '--options', 'zip:hdrcharset=UTF-8', '-cf', zip, '-C', source, 'research-editor'], { stdio: 'inherit' });
  if (made.status) throw new Error('tar');
  fs.rmSync(source, { recursive: true, force: true });
  const bytes = fs.readFileSync(zip);
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  server = http.createServer((request, response) => {
    if (request.url === '/editor.zip') { response.writeHead(200); response.end(bytes); return; }
    if (request.url !== '/feed.json') { response.writeHead(404); response.end(); return; }
    const origin = `http://127.0.0.1:${server.address().port}`;
    const payload = Buffer.from(JSON.stringify({ version: 1, serial: 7, updated: '2027-01-01', sources: { libgen: ['https://libgen-new.example'], annas: ['https://annas-new.example'], downloads: ['https://files.example'] }, features: { researchEditor: { urls: [`${origin}/editor.zip`], bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') } }, videos: { pdfTools: { en: 'dQw4w9WgXcQ' }, researchEditor: { ar: 'dQw4w9WgXcQ', en: 'dQw4w9WgXcQ' } } }));
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ payload: payload.toString('base64'), signature: sign(null, payload, privateKey).toString('base64') }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const env = { ...process.env, BAGLIB_DATA_DIR: directory, BAGLIB_KEY470_DIR: directory, BAGLIB_KEY470_EVIDENCE: evidence, BAGLIB_FEATURES_MISSING: 'quran,sunnah,poetry,pdfTools,ocr,transcription,researchEditor', BAGLIB_FEED_KEY: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'), BAGLIB_FEED_ADDRESSES: `http://127.0.0.1:${server.address().port}/feed.json` };
  delete env.ELECTRON_RUN_AS_NODE;
  for (const phase of ['first', 'restart', 'removed']) {
    code = await new Promise(resolve => {
      const child = spawn(electron, ['scripts/features-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion'], { env: { ...env, BAGLIB_KEY470_PHASE: phase }, stdio: 'inherit', windowsHide: true });
      const timeout = setTimeout(() => child.kill(), 240000);
      child.once('exit', value => { clearTimeout(timeout); resolve(value ?? 1); });
    });
    if (code) break;
  }
} finally {
  server?.closeAllConnections(); server?.close();
  if (path.dirname(directory) === data && path.basename(directory).startsWith('KEY-470-live-')) fs.rmSync(directory, { recursive: true, force: true });
  console.log(JSON.stringify({ profileDeleted: !fs.existsSync(directory) }));
}
process.exit(code);
