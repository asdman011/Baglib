// KEY-451 live verification in Electron (ar & en UI, real Arabic & English audio via Chromium fake mic).
const { app, clipboard } = require('electron');
const { guardClipboard } = require('../lib/clipboard-guard.cjs');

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

const mode = process.env.BAGLIB_KEY451_MODE || 'ar';
const profile = process.env.BAGLIB_KEY451_PROFILE;
const evidence = process.env.BAGLIB_KEY451_EVIDENCE;
assert.equal(path.dirname(profile), fs.realpathSync('.baglib-data'));

app.setPath('userData', profile);
app.setAppPath(process.cwd());

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
setTimeout(() => {
  console.error(`KEY-451 hard timeout (mode=${mode})`);
  app.exit(1);
}, 180_000).unref();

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
      console.error(`KEY-451 live failure (${mode}):`, err);
      try {
        const diag = await win.webContents.executeJavaScript(`(() => ({
          voiceState: document.querySelector('[data-voice-recorder]')?.getAttribute('data-voice-state'),
          voiceStopStep: window.__baglibVoiceStopStep,
          voiceError: document.querySelector('[data-voice-error]')?.textContent,
          voiceBlocks: document.querySelectorAll('[data-voice-block]').length,
          editorVal: document.querySelector('[data-study-note-editor]')?.value,
        }))()`, true).catch(() => ({}));
        fs.writeFileSync(
          path.join(evidence, `failure-${mode}.txt`),
          String(err?.stack || err) + '\ndiag=' + JSON.stringify(diag) + '\nconsoleErrors=' + JSON.stringify(consoleErrors),
          'utf8'
        );
        const img = await win.webContents.capturePage();
        fs.writeFileSync(path.join(evidence, `failure-${mode}.png`), img.toPNG());
      } catch {
        // Ignore screenshot failure
      }
      app.exit(1);
    });
  });
});

require('../../dist/main/index.js');

async function decodeToWavInBrowser(evaluate, inputPath, outWavPath, maxSeconds = 12) {
  const wavBase64 = await evaluate(`(async () => {
    const url = 'baglib-asset:///' + ${JSON.stringify(inputPath.replace(/\\/g, '/'))};
    const res = await fetch(url);
    if (!res.ok) throw new Error('fetch-failed-' + res.status);
    const buf = await res.arrayBuffer();
    const ctx = new AudioContext();
    let decoded;
    try {
      decoded = await ctx.decodeAudioData(buf.slice(0));
    } finally {
      await ctx.close().catch(() => {});
    }
    const dur = Math.min(decoded.duration, ${maxSeconds});
    const srcFrames = Math.max(1, Math.min(decoded.length, Math.ceil(dur * decoded.sampleRate)));
    const targetFrames = Math.max(1, Math.ceil(dur * 16000));
    const offline = new OfflineAudioContext(1, targetFrames, 16000);
    const mono = offline.createBuffer(1, srcFrames, decoded.sampleRate);
    const out = mono.getChannelData(0);
    const chs = Math.max(1, decoded.numberOfChannels);
    for (let ch = 0; ch < chs; ch++) {
      const data = decoded.getChannelData(ch);
      for (let i = 0; i < srcFrames; i++) out[i] += data[i] / chs;
    }
    const src = offline.createBufferSource();
    src.buffer = mono;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    const samples = rendered.getChannelData(0);
    const pcmBytes = new Uint8Array(samples.length * 2);
    const view = new DataView(pcmBytes.buffer);
    for (let i = 0; i < samples.length; i++) {
      const clamped = Math.max(-1, Math.min(1, samples[i]));
      const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
      view.setInt16(i * 2, Math.max(-32768, Math.min(32767, int16)), true);
    }
    const wav = new Uint8Array(44 + pcmBytes.byteLength);
    const wv = new DataView(wav.buffer);
    wav.set([0x52,0x49,0x46,0x46], 0);
    wv.setUint32(4, 36 + pcmBytes.byteLength, true);
    wav.set([0x57,0x41,0x56,0x45,0x66,0x6d,0x74,0x20], 8);
    wv.setUint32(16, 16, true);
    wv.setUint16(20, 1, true);
    wv.setUint16(22, 1, true);
    wv.setUint32(24, 16000, true);
    wv.setUint32(28, 32000, true);
    wv.setUint16(32, 2, true);
    wv.setUint16(34, 16, true);
    wav.set([0x64,0x61,0x74,0x61], 36);
    wv.setUint32(40, pcmBytes.byteLength, true);
    wav.set(pcmBytes, 44);
    let bin = '';
    for (let i = 0; i < wav.byteLength; i += 0x8000) {
      bin += String.fromCharCode(...wav.subarray(i, Math.min(i + 0x8000, wav.byteLength)));
    }
    return btoa(bin);
  })()`);
  fs.writeFileSync(outWavPath, Buffer.from(wavBase64, 'base64'));
}

async function run(win) {
  win.setSize(1360, 900);

  const evaluate = code => win.webContents.executeJavaScript(code, true);
  const until = async (expr, timeoutMs = 45000, label = expr) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const val = await evaluate(expr);
        if (val) return val;
      } catch {
        // Ignore transient evaluation errors
      }
      await pause(200);
    }
    throw new Error(`Timed out waiting for: ${label}`);
  };

  const shot = async name => {
    await pause(250);
    const image = await win.webContents.capturePage();
    fs.writeFileSync(path.join(evidence, `${name}.png`), image.toPNG());
  };

  await until('Boolean(window.electronAPI && window.electronAPI.transcription && window.electronAPI.voiceNotes)', 45000, 'electronAPI ready');

  if (mode === 'prep') {
    await decodeToWavInBrowser(evaluate, realArVideo, path.join(evidence, 'ar-sample.wav'), 12);
    await decodeToWavInBrowser(evaluate, realEnVideo, path.join(evidence, 'en-sample.wav'), 12);
    assert.equal(sha256File(realArVideo), arHashBefore);
    assert.equal(sha256File(realEnVideo), enHashBefore);
    app.exit(0);
    return;
  }

  const lang = mode === 'ar' ? 'ar' : 'en';
  const dir = lang === 'ar' ? 'rtl' : 'ltr';

  await evaluate(`(async () => {
    localStorage.setItem('baglib-lang', ${JSON.stringify(lang)});
    await window.electronAPI.settings.set('onboarding.v1', true);
    await window.electronAPI.transcription.saveSettings({ language: ${JSON.stringify(lang)} });
  })()`);
  win.webContents.reload();
  await until(`document.documentElement.dir === ${JSON.stringify(dir)} && Boolean(document.querySelector('[data-nav-item="notes"]')) && Boolean(window.electronAPI?.voiceNotes)`, 45000, 'reloaded in target lang');
  await evaluate(`(() => {
    const skip = Array.from(document.querySelectorAll('button')).find(b => /تخطي الدليل|skip tour/i.test(b.textContent || ''));
    if (skip) skip.click();
  })()`);
  await pause(200);

  // 0. Verify non-media permissions still work (navigator.clipboard.writeText + requestFullscreen)
  // Emulate Blink page focus via CDP so navigator.clipboard.writeText runs in an off-screen inactive window
  // without stealing OS focus; this still exercises the real session permission handler.
  const expectedClip = `baglib-key451-clip-${lang}-${Date.now()}`;
  // The real clipboard is needed here; the user's content is kept and put back.
  const kept = await guardClipboard();
  win.webContents.debugger.attach('1.3');
  try {
    await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
    await evaluate(`navigator.clipboard.writeText(${JSON.stringify(expectedClip)})`);
  } finally {
    if (win.webContents.debugger.isAttached()) {
      win.webContents.debugger.detach();
    }
  }
  let actualClip = '';
  for (let i = 0; i < 10; i++) {
    actualClip = clipboard.readText();
    if (actualClip === expectedClip) break;
    await pause(50);
  }
  await kept.release();
  assert.equal(actualClip, expectedClip, 'navigator.clipboard.writeText must succeed and match main clipboard.readText()');

  const fullscreenOk = await evaluate(`(async () => {
    await document.documentElement.requestFullscreen();
    const active = Boolean(document.fullscreenElement);
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
    }
    return active;
  })()`);
  assert.equal(fullscreenOk, true, 'document.documentElement.requestFullscreen() must resolve and enter fullscreen');

  // 1. Navigate to Notes & create a new study note
  await evaluate(`document.querySelector('[data-nav-item="notes"]').click()`);
  await until('Boolean(document.querySelector("[data-notes-list-pane]") || document.querySelector("[data-voice-record-btn]"))', 20000, 'notes view');
  await evaluate(`(() => {
    const nb = Array.from(document.querySelectorAll('button')).find(b => /new note|ملاحظة جديدة/i.test(b.textContent || b.getAttribute('aria-label') || ''));
    if (nb) nb.click();
  })()`);
  await until('Boolean(document.querySelector("[data-voice-record-btn]"))', 20000, 'voice record button in NoteEditorPane');

  // 2. Start recording & assert live provisional text arrives during recording
  await evaluate(`document.querySelector('[data-voice-record-btn]').click()`);
  const liveText = await until(`(() => {
    const cues = Array.from(document.querySelectorAll('[data-voice-live-cue]'));
    return cues.length > 0 ? cues.map(c => c.textContent.trim()).join(' | ') : '';
  })()`, 30000, 'live provisional cue during recording');
  await shot(`${lang}-study-recording-live`);

  // 3. Stop recording & assert final cues replace provisional text
  await evaluate(`document.querySelector('[data-voice-stop-btn]').click()`);
  const voiceBlockInfo = await until(`(() => {
    const block = document.querySelector('[data-voice-block]');
    if (!block) return null;
    const cues = Array.from(block.querySelectorAll('[data-voice-cue-input]')).map(el => el.value.trim()).filter(Boolean);
    if (cues.length === 0) return null;
    return { voiceId: block.getAttribute('data-voice-block'), cues };
  })()`, 45000, 'final voice block with cues');
  assert.ok(voiceBlockInfo.voiceId, 'voiceId must exist');
  assert.ok(voiceBlockInfo.cues.length > 0, 'final cues must not be empty');
  await shot(`${lang}-study-voice-block`);

  // 4. Verify audio file exists on disk in userData/note-voice
  const audioPath = await evaluate(`window.electronAPI.voiceNotes.getAudioPath(${JSON.stringify(voiceBlockInfo.voiceId)})`);
  assert.ok(audioPath && fs.existsSync(audioPath), 'Audio file must exist on disk');

  // 5. Click a cue seek button and verify audio.currentTime seeks
  const seekOk = await evaluate(`(async () => {
    const btn = document.querySelector('[data-voice-cue-seek]');
    const audio = document.querySelector('[data-voice-audio]');
    if (!btn || !audio) return false;
    const target = Number(btn.getAttribute('data-voice-cue-seek')) || 0;
    btn.click();
    await new Promise(r => setTimeout(r, 150));
    return Math.abs(audio.currentTime - target) < 1.5;
  })()`);
  assert.equal(seekOk, true, 'Clicking a cue must seek the audio element');

  // 6. Save the study note, then search for a word from the transcript in Notes search
  await evaluate(`(() => {
    const title = document.querySelector('[data-note-editor-title]');
    if (title) {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(title, ${JSON.stringify(`Voice Note ${lang}`)});
      title.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const saveBtn = Array.from(document.querySelectorAll('[data-note-editor-actions] button')).find(b => /save|حفظ/i.test(b.textContent || ''));
    if (saveBtn) saveBtn.click();
  })()`);
  await pause(600);

  const firstWord = voiceBlockInfo.cues[0].split(/\s+/u).find(w => w.length >= 2) || voiceBlockInfo.cues[0];
  const searchFound = await evaluate(`(async () => {
    const input = document.querySelector('[data-notes-list-pane] input[type="search"], [data-notes-list-pane] input[type="text"]');
    if (!input) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, ${JSON.stringify(firstWord)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 400));
    return document.querySelectorAll('[data-study-note]').length > 0;
  })()`);
  assert.equal(searchFound, true, `Note search must find transcript word "${firstWord}"`);

  // 7. Delete the study note and verify the audio file is cleaned up (no orphan!)
  await evaluate(`(async () => {
    const notes = await window.electronAPI.studyNotes.list();
    for (const n of notes) {
      await window.electronAPI.studyNotes.remove(n.id);
    }
  })()`);
  await pause(500);
  assert.equal(fs.existsSync(audioPath), false, 'Audio file must be cleaned up when note is deleted');

  // 8. Open Research Editor, create a manuscript/chapter, record voice, verify <baglib-voice-note> block, then delete
  await evaluate(`(async () => {
    const ms = await window.electronAPI.manuscripts.create(${JSON.stringify(`Research ${lang}`)}, 'research');
    await window.electronAPI.manuscripts.createDocument(ms.id, ${JSON.stringify(`Chapter ${lang}`)}, null);
  })()`);
  await evaluate(`document.querySelector('[data-nav-item="notes-editor"]').click()`);
  await until('Boolean(document.querySelector("iframe[src*=research-editor]"))', 25000, 'research editor iframe');
  await until(`Boolean([...document.querySelectorAll('.research-sidebar-manuscript-row')].find(el => (el.textContent || '').includes(${JSON.stringify(`Research ${lang}`)})))`, 20000, 'research manuscript row');
  await evaluate(`[...document.querySelectorAll('.research-sidebar-manuscript-row')].find(el => (el.textContent || '').includes(${JSON.stringify(`Research ${lang}`)})).click()`);
  await until(`Boolean([...document.querySelectorAll('.research-sidebar-tree-row')].find(el => (el.textContent || '').includes(${JSON.stringify(`Chapter ${lang}`)})))`, 20000, 'research chapter row');
  await evaluate(`[...document.querySelectorAll('.research-sidebar-tree-row')].find(el => (el.textContent || '').includes(${JSON.stringify(`Chapter ${lang}`)})).click()`);
  await until('Boolean(document.querySelector("[data-research-voice-record]"))', 30000, 'research topbar voice record button');
  await evaluate(`document.querySelector('[data-research-voice-record]').click()`);
  await until('Boolean(document.querySelector("[data-voice-record-btn]"))', 15000, 'research voice recorder panel');
  await evaluate(`document.querySelector('[data-voice-record-btn]').click()`);
  await until('document.querySelectorAll("[data-voice-live-cue]").length > 0', 45000, 'research live provisional cue');
  await evaluate(`document.querySelector('[data-voice-stop-btn]').click()`);

  const researchVoiceId = await until(`(() => {
    const iframe = document.querySelector('iframe[src*="research-editor"]');
    const block = iframe?.contentDocument?.querySelector('baglib-voice-note');
    return block ? (block.shadowRoot?.querySelector('[data-voice-block]')?.getAttribute('data-voice-block') || 'present') : null;
  })()`, 45000, 'baglib-voice-note block in research editor');
  assert.ok(researchVoiceId, 'baglib-voice-note block must be inserted in research editor');
  await shot(`${lang}-research-voice-block`);

  if (researchVoiceId !== 'present') {
    const reAudio = await evaluate(`window.electronAPI.voiceNotes.getAudioPath(${JSON.stringify(researchVoiceId)})`);
    assert.ok(reAudio && fs.existsSync(reAudio), 'Research voice audio must exist');
    await evaluate(`window.electronAPI.voiceNotes.remove(${JSON.stringify(researchVoiceId)})`);
    assert.equal(fs.existsSync(reAudio), false, 'Research voice audio must be cleaned up on remove');
  }

  assert.equal(sha256File(realArVideo), arHashBefore);
  assert.equal(sha256File(realEnVideo), enHashBefore);
  assert.deepEqual(consoleErrors, [], `Expected 0 console errors, got: ${JSON.stringify(consoleErrors)}`);

  fs.writeFileSync(
    path.join(evidence, `result-${lang}.json`),
    JSON.stringify({
      lang,
      clipboardOk: actualClip === expectedClip,
      fullscreenOk,
      liveText,
      finalCues: voiceBlockInfo.cues,
      seekOk,
      searchFound,
      researchVoiceId,
      consoleErrors,
    }, null, 2),
    'utf8'
  );

  app.exit(0);
}
