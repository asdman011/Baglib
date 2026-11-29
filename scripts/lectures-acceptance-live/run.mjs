import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import electron from 'electron';
import { createHash } from 'node:crypto';
import { rendererAnswers } from '../lib/renderer.mjs';

const FFMPEG = "C:\\Users\\Ammar's\\.stacher\\ffmpeg.exe";

// Only other throwaway live runs (a .baglib-data profile) hold the slot; the user's own open app is left alone.
const existingApps = () => execFileSync('powershell.exe', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"name='electron.exe' or name='Baglib.exe'\" | Where-Object { $_.CommandLine -like '*.baglib-data*' } | Select-Object -ExpandProperty ProcessId; exit 0"], { encoding: 'utf8', windowsHide: true }).trim();
const waitForSlot = async () => {
  while (existingApps()) {
    console.log('KEY-502 waiting for existing Electron/Baglib throwaway processes');
    await new Promise(resolve => setTimeout(resolve, 15000));
  }
};
await waitForSlot();

const data = path.resolve('.baglib-data');
fs.mkdirSync(data, { recursive: true });
const profile = fs.mkdtempSync(path.join(data, 'k502-live-'));
const evidence = path.join(data, 'KEY-502-evidence');
fs.mkdirSync(evidence, { recursive: true });
const logPath = path.join(evidence, 'live.log');
fs.writeFileSync(logPath, '');

const manifest = JSON.parse(fs.readFileSync('tests/real-files/manifest.json', 'utf8'));
const arVideoEntry = manifest.files.find(file => file.kind === 'video' && file.lang === 'ar');
const enVideoEntry = manifest.files.find(file => file.kind === 'video' && file.lang === 'en');
const enAudioWmaEntry = manifest.files.find(file => file.kind === 'audio' && file.lang === 'en');
const arPdfEntry = manifest.files.find(file => file.kind === 'pdf' && file.lang === 'ar' && file.textLayer === 'yes');
assert.ok(arVideoEntry && enVideoEntry && enAudioWmaEntry && arPdfEntry, 'real media and pdf entries found in manifest.json');

const realEntries = [arVideoEntry, enVideoEntry, enAudioWmaEntry, arPdfEntry].map(entry => {
  const original = path.resolve('tests/real-files', entry.path);
  return { ...entry, beforeSha256: createHash('sha256').update(fs.readFileSync(original)).digest('hex') };
});

const mediaDir = path.join(profile, 'media');
const folderImportDir = path.join(mediaDir, 'دورة التربية Course');
const moveTargetDir = path.join(mediaDir, 'moved');
fs.mkdirSync(folderImportDir, { recursive: true });
fs.mkdirSync(moveTargetDir, { recursive: true });

// 1. Copy real Arabic and English videos from tests/real-files
const arVideoCopy = path.join(mediaDir, '6.طريقة تربية الطفل  ايمن عبدالرحيم.mp4');
const enVideoCopy = path.join(mediaDir, '10.A Plea for Balance.mp4');
fs.copyFileSync(path.resolve('tests/real-files', arVideoEntry.path), arVideoCopy);
fs.copyFileSync(path.resolve('tests/real-files', enVideoEntry.path), enVideoCopy);

// 2. Special filename with Arabic, quotes (' and “”), # and %
const specialNameVideo = path.join(mediaDir, "محاضرة 'العلم' “١” #1 %20.mp4");
fs.copyFileSync(arVideoCopy, specialNameVideo);

// 3. Real playable audio copies (.mp3 and .m4a) using local ffmpeg from real audio (WMA) and real Arabic video
assert.ok(fs.existsSync(FFMPEG), 'ffmpeg available at ' + FFMPEG);
const enAudioMp3 = path.join(mediaDir, '01 An Encounter in the Churchyard.mp3');
const arAudioM4a = path.join(mediaDir, 'طريقة تربية الطفل - صوتي.m4a');
execFileSync(FFMPEG, ['-y', '-i', path.resolve('tests/real-files', enAudioWmaEntry.path), '-t', '35', '-vn', '-c:a', 'libmp3lame', '-b:a', '96k', enAudioMp3], { stdio: 'ignore', windowsHide: true });
execFileSync(FFMPEG, ['-y', '-i', arVideoCopy, '-t', '35', '-vn', '-c:a', 'aac', '-b:a', '96k', arAudioM4a], { stdio: 'ignore', windowsHide: true });

// 4. Folder of files for folder import & natural sort order
fs.copyFileSync(arAudioM4a, path.join(folderImportDir, '10 - الدرس العاشر.m4a'));
fs.copyFileSync(enAudioMp3, path.join(folderImportDir, '2 - الدرس الثاني.mp3'));

// 5. Very long file (>= 3 hours: 10806s = 3h 00m 06s) built by stream-copying the real Arabic AAC audio track
const longMediaFile = path.join(mediaDir, 'محاضرة طويلة جدا 3 ساعات.m4a');
execFileSync(FFMPEG, ['-y', '-stream_loop', '320', '-i', arAudioM4a, '-t', '10806', '-c', 'copy', longMediaFile], { stdio: 'ignore', windowsHide: true });

// 6. Broken media file (valid extension, corrupt bytes)
const brokenMediaFile = path.join(mediaDir, 'ملف تالف broken.mp4');
fs.writeFileSync(brokenMediaFile, Buffer.from('NOT_A_VALID_MP4_HEADER_CORRUPT_STREAM_000000000000000000'));

// 7. Real PDF book copy to link to a lecture
const bookPdfCopy = path.join(mediaDir, path.basename(arPdfEntry.path));
fs.copyFileSync(path.resolve('tests/real-files', arPdfEntry.path), bookPdfCopy);

// 8. Subtitles:
// (a) Companion UTF-8 with BOM Arabic .srt next to arVideoCopy
const bomSrtPath = path.join(mediaDir, '6.طريقة تربية الطفل  ايمن عبدالرحيم.ar.srt');
const bomSrtContent = '\uFEFF1\r\n00:00:01,000 --> 00:00:08,000\r\nبِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ — مقدمة المحاضرة\r\n\r\n2\r\n00:00:09,000 --> 00:00:18,000\r\nأهمية تَرْبِيَةُ الطِّفْلِ على القراءة والعلم\r\n\r\n3\r\n00:00:19,000 --> 00:00:30,000\r\nخاتمة الفصل الأول من الدَّرْس\r\n';
fs.writeFileSync(bomSrtPath, bomSrtContent, 'utf8');

// (b) Windows-1256 encoded Arabic .srt
const win1256SrtPath = path.join(mediaDir, 'subtitles-win1256.srt');
// Map Unicode Arabic chars to Windows-1256 single-byte encoding using TextEncoder fallback table
const WIN1256_MAP = new Map([
  ['ء', 0xc1], ['آ', 0xc2], ['أ', 0xc3], ['ؤ', 0xc4], ['إ', 0xc5], ['ئ', 0xc6], ['ا', 0xc7], ['ب', 0xc8],
  ['ة', 0xc9], ['ت', 0xca], ['ث', 0xcb], ['ج', 0xcc], ['ح', 0xcd], ['خ', 0xce], ['د', 0xcf], ['ذ', 0xd0],
  ['ر', 0xd1], ['ز', 0xd2], ['س', 0xd3], ['ش', 0xd4], ['ص', 0xd5], ['ض', 0xd6], ['ط', 0xd8], ['ظ', 0xd9],
  ['ع', 0xda], ['غ', 0xdb], ['ـ', 0xdc], ['ف', 0xdd], ['ق', 0xde], ['ك', 0xdf], ['ل', 0xe1], ['م', 0xe3],
  ['ن', 0xe4], ['ه', 0xe5], ['و', 0xe6], ['ى', 0xec], ['ي', 0xed],
]);
function encodeWin1256(str) {
  const bytes = [];
  for (const ch of str) {
    const code = ch.charCodeAt(0);
    if (code < 0x80) bytes.push(code);
    else if (WIN1256_MAP.has(ch)) bytes.push(WIN1256_MAP.get(ch));
    else bytes.push(0x20);
  }
  return Buffer.from(bytes);
}
const win1256Text = '1\r\n00:00:01,000 --> 00:00:10,000\r\nترجمة عربية بترميز ويندوز القديم\r\n\r\n2\r\n00:00:11,000 --> 00:00:22,000\r\nالسطر الثاني من ملف الترجمة\r\n';
fs.writeFileSync(win1256SrtPath, encodeWin1256(win1256Text));

// (c) WebVTT (.vtt) with unordered and overlapping cues
const overlappingVttPath = path.join(mediaDir, 'overlapping-unordered.vtt');
const overlappingVttContent = `WEBVTT

00:00:22.000 --> 00:00:30.000
Third cue (placed first in file, unordered)

00:00:05.000 --> 00:00:20.000
Outer overlapping cue (5s to 20s) — المبحث الأول

00:00:10.000 --> 00:00:15.000
Inner overlapping cue (10s to 15s) — تفصيل النقطة
`;
fs.writeFileSync(overlappingVttPath, overlappingVttContent, 'utf8');

const movedTargetFile = path.join(moveTargetDir, "01 An Encounter Moved 'Quote' #2 %25.mp3");

const inputs = {
  arVideoCopy,
  enVideoCopy,
  specialNameVideo,
  enAudioMp3,
  arAudioM4a,
  folderImportDir,
  longMediaFile,
  brokenMediaFile,
  bookPdfCopy,
  bomSrtPath,
  win1256SrtPath,
  overlappingVttPath,
  movedTargetFile,
};
fs.writeFileSync(path.join(profile, 'inputs.json'), JSON.stringify(inputs, null, 2));

let renderer = null;
let exitCode = 1;
const hardTimer = setTimeout(() => {
  console.error('KEY-502 hard timeout exceeded');
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  process.exit(124);
}, 420_000);

try {
  if (!await rendererAnswers()) {
    const logFd = fs.openSync(logPath, 'a');
    renderer = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', 'src/renderer', '-p', '3000', '-H', 'localhost'], { stdio: ['ignore', logFd, logFd], windowsHide: true });
    fs.closeSync(logFd);
    for (let attempt = 0; attempt < 60 && !await rendererAnswers(); attempt++) {
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    assert.ok(await rendererAnswers(), 'Next.js renderer ready on port 3000');
  }

  for (const phase of ['main', 'after-kill']) {
    await waitForSlot();
    const logFd = fs.openSync(logPath, 'a');
    const env = {
      ...process.env,
      BAGLIB_DATA_DIR: profile,
      BAGLIB_K502_PROFILE: profile,
      BAGLIB_K502_EVIDENCE: evidence,
      BAGLIB_K502_PHASE: phase,
      BAGLIB_REGISTER_PROTOCOL: '0',
    };
    delete env.ELECTRON_RUN_AS_NODE;

    const code = await new Promise(resolve => {
      const child = spawn(
        electron,
        [
          'scripts/lectures-acceptance-live/main.cjs',
          '--user-data-dir=' + profile,
          '--disable-features=CalculateNativeWinOcclusion',
          '--autoplay-policy=no-user-gesture-required',
        ],
        { env, stdio: ['ignore', logFd, logFd], windowsHide: true }
      );
      const timer = setTimeout(() => {
        spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      }, 240_000);
      child.once('exit', value => {
        clearTimeout(timer);
        fs.closeSync(logFd);
        resolve(value ?? 1);
      });
    });

    if (phase === 'main' && fs.existsSync(path.join(profile, 'killed.json'))) {
      console.log('KEY-502 phase main exited via intentional SIGKILL while playing');
    } else {
      assert.equal(code, 0, `KEY-502 phase ${phase} failed with exit code ${code}; see ${logPath}`);
    }
  }
  exitCode = 0;
} finally {
  // Verify original tests/real-files SHA-256 hashes are completely untouched before vs after run
  for (const entry of realEntries) {
    const original = path.resolve('tests/real-files', entry.path);
    const actualSha = createHash('sha256').update(fs.readFileSync(original)).digest('hex');
    assert.equal(actualSha, entry.beforeSha256, `original file unchanged: ${entry.path}`);
  }
  if (renderer?.pid) {
    try { execFileSync('taskkill', ['/pid', String(renderer.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); } catch {}
  }
  assert.equal(path.dirname(path.resolve(profile)), data);
  assert.ok(path.basename(profile).startsWith('k502-live-'));
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch {}
  clearTimeout(hardTimer);
  console.log(JSON.stringify({ exitCode, profileDeleted: !fs.existsSync(profile), evidence }));
}
process.exit(exitCode);
