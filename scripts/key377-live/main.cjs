// KEY-377 live verification in Electron (ar & en UI, real Arabic & English lecture videos from tests/real-files).
const { app } = require('electron');

process.on('uncaughtException', error => {
  console.error(error);
  app.exit(1);
});
process.on('unhandledRejection', error => {
  console.error(error);
  app.exit(1);
});

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');

const profile = process.env.BAGLIB_KEY377_PROFILE;
const evidence = process.env.BAGLIB_KEY377_EVIDENCE;
assert.equal(path.dirname(profile), fs.realpathSync('.baglib-data'));

app.setPath('userData', profile);
app.setAppPath(process.cwd());

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
setTimeout(() => {
  console.error('KEY-377 hard timeout');
  app.exit(1);
}, 200_000).unref();

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

const realArVideo = path.resolve('tests/real-files/video/ar/6.طريقة تربية الطفل  ايمن عبدالرحيم.mp4');
const realEnVideo = path.resolve('tests/real-files/video/en/10.A Plea for Balance.mp4');
assert.ok(fs.existsSync(realArVideo), 'Arabic real video must exist');
assert.ok(fs.existsSync(realEnVideo), 'English real video must exist');

const arHashBefore = sha256File(realArVideo);
const enHashBefore = sha256File(realEnVideo);

let running = false;
const consoleErrors = [];

app.on('browser-window-created', (_, win) => {
  win.webContents.on('console-message', (_event, level, message) => {
    if (level >= 3 && !message.includes('Download the React DevTools')) {
      consoleErrors.push(message);
    }
  });
  win.webContents.on('did-finish-load', () => {
    if (running || win.webContents.getURL().startsWith('devtools:')) return;
    running = true;
    run(win).catch(async err => {
      console.error('KEY-377 live failure:', err);
      try {
        fs.writeFileSync(
          path.join(evidence, 'failure.txt'),
          String(err?.stack || err) + '\nconsoleErrors=' + JSON.stringify(consoleErrors),
          'utf8'
        );
        const img = await win.webContents.capturePage();
        fs.writeFileSync(path.join(evidence, 'failure.png'), img.toPNG());
      } catch {
        // Ignore screenshot failure
      }
      app.exit(1);
    });
  });
});

require('../../dist/main/index.js');

async function run(win) {
  win.setSize(1360, 900);

  const evaluate = code => win.webContents.executeJavaScript(code, true);
  const openMore = async () => { await evaluate(`document.querySelector("[data-lecture-more]").click(); true;`); await new Promise(resolve => setTimeout(resolve, 400)); };
  const until = async (expr, timeoutMs = 45000, label = expr) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const val = await evaluate(expr);
        if (val) return val;
      } catch {
        // Ignore transient evaluation errors during reload
      }
      await pause(150);
    }
    throw new Error(`Timed out waiting for: ${label}`);
  };

  const shot = async name => {
    await pause(250);
    const image = await win.webContents.capturePage();
    fs.writeFileSync(path.join(evidence, `${name}.png`), image.toPNG());
  };

  await until('Boolean(window.electronAPI && window.electronAPI.transcription && window.electronAPI.lectures)', 45000, 'electronAPI ready');

  await evaluate(`(async () => {
    await window.electronAPI.settings.set("onboarding.v1", { seen: true });
    await window.electronAPI.settings.set("workspace.tabs.v1", null);
    await window.electronAPI.settings.set("workspace.closed.v1", null);
    localStorage.setItem('baglib-lang', 'ar');
  })()`);
  await evaluate('location.reload()');
  await until('Boolean(window.electronAPI?.transcription) && Boolean(document.querySelector("[data-nav-item=lectures]"))', 45000, 'reloaded in Arabic');

  // Limit live test clip decoding to first 25 seconds of each real lecture video for bounded speed
  await evaluate('window.__baglibTranscribeMaxSeconds = 25; true;');

  // Verify whisper availability
  const status = await evaluate('window.electronAPI.transcription.status()');
  assert.equal(status.available, true, 'Whisper binary and ggml-small-q8_0.bin must be available');
  assert.equal(status.selectedModel, 'ggml-small-q8_0.bin');

  // Add the real Arabic and English lecture videos
  const addedLectures = await evaluate(
    `window.electronAPI.lectures.addPaths(${JSON.stringify([realArVideo, realEnVideo])})`
  );
  assert.equal(addedLectures.length, 2, 'Both real Arabic and English videos added');
  const arLecture = addedLectures.find(l => l.path.includes('ايمن عبدالرحيم') || l.title.includes('تربية'));
  const enLecture = addedLectures.find(l => l.path.includes('A Plea for Balance') || l.title.includes('Plea for Balance'));
  assert.ok(arLecture, 'Arabic lecture found');
  assert.ok(enLecture, 'English lecture found');

  // =========================================================================
  // 1. ARABIC UI (RTL) — Cancel test + Real Arabic video transcription
  // =========================================================================
  await evaluate('document.querySelector("[data-nav-item=lectures]").click(); true;');
  await until(`Boolean(document.querySelector('[data-lecture-row="${arLecture.id}"] [data-lecture-select]'))`, 20000, 'Arabic lecture row visible');
  await evaluate(`document.querySelector('[data-lecture-row="${arLecture.id}"] [data-lecture-select]').click(); true;`);
  await until('Boolean(document.querySelector("[data-lecture-more]"))', 20000, 'Arabic lecture player ready');

  // Open Auto-Transcribe dialog
  await openMore();
  await evaluate('document.querySelector("[data-lecture-transcribe]").click(); true;');
  await until('Boolean(document.querySelector("[data-auto-transcribe-dialog]"))', 10000, 'Auto-transcribe dialog open (ar)');

  // Select 'ar' language
  await evaluate(`
    (() => {
      const sel = document.querySelector('[data-transcribe-language]');
      sel.value = 'ar';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    })();
    true;
  `);

  // 1a. Start and Cancel while running
  await evaluate('document.querySelector("[data-transcribe-start]").click(); true;');
  await until('Boolean(document.querySelector("[data-transcribe-cancel]"))', 15000, 'Cancel button visible during job');
  await pause(300);
  await evaluate('document.querySelector("[data-transcribe-cancel]").click(); true;');
  await until('Boolean(document.querySelector("[data-transcribe-cancelled]"))', 15000, 'Cancelled status shown');
  await shot('01-transcribe-cancelled-ar');

  // 1b. Run full transcription of the 25s real Arabic clip
  const arStartWall = Date.now();
  await evaluate('document.querySelector("[data-transcribe-start]").click(); true;');
  await until('Boolean(document.querySelector("[data-transcribe-done]"))', 120000, 'Arabic transcription completed');
  const arElapsedMs = Date.now() - arStartWall;
  await shot('02-transcribe-done-ar');

  // Click "Open transcript"
  await evaluate('document.querySelector("[data-transcribe-open]").click(); true;');
  await until('!document.querySelector("[data-auto-transcribe-dialog]")', 10000, 'Dialog closed after Open transcript');
  await until('document.querySelectorAll("[data-transcript-cue]").length > 0', 15000, 'Arabic transcript cues shown in panel');
  await shot('03-transcript-panel-ar');

  const arSubtitles = await evaluate(`window.electronAPI.lectures.subtitles(${JSON.stringify(arLecture.id)})`);
  assert.ok(arSubtitles && arSubtitles.cues && arSubtitles.cues.length > 0, 'Arabic subtitles persisted & loaded');

  // Click first cue to verify click-to-seek and verify search box in transcript panel
  await evaluate('document.querySelectorAll("[data-transcript-cue]")[0].click(); true;');
  const firstArWord = arSubtitles.cues[0].text.trim().split(/\s+/u)[0] || '';
  if (firstArWord.length >= 2) {
    await evaluate(`
      (() => {
        const input = document.querySelector('[data-transcript-search]');
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(input, ${JSON.stringify(firstArWord)});
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })();
      true;
    `);
    await pause(200);
    const filteredCount = await evaluate('document.querySelectorAll("[data-transcript-cue]").length');
    assert.ok(filteredCount >= 1, 'Arabic transcript search finds matching cue');
    await evaluate(`
      (() => {
        const input = document.querySelector('[data-transcript-search]');
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(input, '');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })();
      true;
    `);
  }

  // Verify slash search FTS indexing for the transcribed Arabic lecture
  const arFtsIndexed = await evaluate(`window.electronAPI.isBookIndexed(${JSON.stringify(arLecture.id)})`);
  assert.equal(arFtsIndexed, true, 'Arabic lecture transcript indexed in FTS for slash search');

  // =========================================================================
  // 2. ENGLISH UI (LTR) — Real English video transcription + Unavailable state
  // =========================================================================
  await evaluate(`(async () => {
    await window.electronAPI.settings.set('workspace.tabs.v1', null);
    localStorage.setItem('baglib-lang', 'en');
  })()`);
  await evaluate('location.reload()');
  await until('Boolean(window.electronAPI?.transcription) && Boolean(document.querySelector("[data-nav-item=lectures]"))', 45000, 'reloaded in English');
  await evaluate('window.__baglibTranscribeMaxSeconds = 25; true;');

  await evaluate('document.querySelector("[data-nav-item=lectures]").click(); true;');
  await until(`Boolean(document.querySelector('[data-lecture-row="${enLecture.id}"] [data-lecture-select]'))`, 20000, 'English lecture row visible');
  await evaluate(`document.querySelector('[data-lecture-row="${enLecture.id}"] [data-lecture-select]').click(); true;`);
  await until('Boolean(document.querySelector("[data-lecture-more]"))', 20000, 'English lecture player ready');

  // Open Auto-Transcribe dialog for English lecture
  await openMore();
  await evaluate('document.querySelector("[data-lecture-transcribe]").click(); true;');
  await until('Boolean(document.querySelector("[data-auto-transcribe-dialog]"))', 10000, 'Auto-transcribe dialog open (en)');

  await evaluate(`
    (() => {
      const sel = document.querySelector('[data-transcribe-language]');
      sel.value = 'en';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    })();
    true;
  `);

  const enStartWall = Date.now();
  await evaluate('document.querySelector("[data-transcribe-start]").click(); true;');
  await until('Boolean(document.querySelector("[data-transcribe-done]"))', 120000, 'English transcription completed');
  const enElapsedMs = Date.now() - enStartWall;
  await shot('04-transcribe-done-en');

  await evaluate('document.querySelector("[data-transcribe-open]").click(); true;');
  await until('!document.querySelector("[data-auto-transcribe-dialog]")', 10000, 'Dialog closed after Open transcript (en)');
  await until('document.querySelectorAll("[data-transcript-cue]").length > 0', 15000, 'English transcript cues shown in panel');
  await shot('05-transcript-panel-en');

  const enSubtitles = await evaluate(`window.electronAPI.lectures.subtitles(${JSON.stringify(enLecture.id)})`);
  assert.ok(enSubtitles && enSubtitles.cues && enSubtitles.cues.length > 0, 'English subtitles persisted & loaded');
  const enFtsIndexed = await evaluate(`window.electronAPI.isBookIndexed(${JSON.stringify(enLecture.id)})`);
  assert.equal(enFtsIndexed, true, 'English lecture transcript indexed in FTS for slash search');

  // 2b. Verify unavailable component state (when optional installer component is skipped)
  process.env.BAGLIB_WHISPER_ROOT = path.join(profile, 'missing-whisper-component');
  await openMore();
  await evaluate('document.querySelector("[data-lecture-transcribe]").click(); true;');
  await until('Boolean(document.querySelector("[data-transcribe-unavailable]"))', 10000, 'Unavailable state rendered cleanly');
  await shot('06-transcribe-unavailable-en');
  await evaluate('document.querySelector("[data-transcribe-close]").click(); true;');
  await until('!document.querySelector("[data-auto-transcribe-dialog]")', 10000, 'Unavailable dialog closed');
  delete process.env.BAGLIB_WHISPER_ROOT;

  // Verify original real files were not modified
  assert.equal(sha256File(realArVideo), arHashBefore, 'Real Arabic video SHA-256 unchanged');
  assert.equal(sha256File(realEnVideo), enHashBefore, 'Real English video SHA-256 unchanged');

  const result = {
    passed: true,
    model: 'ggml-small-q8_0.bin',
    clipDurationSeconds: 25,
    ar: {
      lectureTitle: arLecture.title,
      elapsedMs: arElapsedMs,
      audioMinutesPerWallMinute: Math.round(((25 / (arElapsedMs / 1000)) * 100)) / 100,
      cueCount: arSubtitles.cues.length,
      cues: arSubtitles.cues,
      ftsIndexed: arFtsIndexed,
    },
    en: {
      lectureTitle: enLecture.title,
      elapsedMs: enElapsedMs,
      audioMinutesPerWallMinute: Math.round(((25 / (enElapsedMs / 1000)) * 100)) / 100,
      cueCount: enSubtitles.cues.length,
      cues: enSubtitles.cues,
      ftsIndexed: enFtsIndexed,
    },
    consoleErrors,
  };
  fs.writeFileSync(path.join(evidence, 'result.json'), JSON.stringify(result, null, 2), 'utf8');
  console.log('KEY-377 LIVE RESULT:', JSON.stringify(result, null, 2));
  app.exit(0);
}
