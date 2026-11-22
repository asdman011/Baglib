// KEY-452 live verification in Electron (ar & en UI, Study Notes & Research Editor, stubbed Gemini in main).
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
const assert = require('node:assert/strict');

const mode = process.env.BAGLIB_KEY452_MODE || 'ar';
const profile = process.env.BAGLIB_KEY452_PROFILE;
const evidence = process.env.BAGLIB_KEY452_EVIDENCE;
assert.equal(path.dirname(profile), fs.realpathSync('.baglib-data'));

app.setPath('userData', profile);
app.setAppPath(process.cwd());

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
setTimeout(() => {
  console.error(`KEY-452 hard timeout (mode=${mode})`);
  app.exit(1);
}, 180_000).unref();

const stubStats = {
  geminiCalls: 0,
};

const nativeFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const href = String(url);
  if (href.startsWith('https://generativelanguage.googleapis.com/v1beta/models/') && href.endsWith(':generateContent')) {
    stubStats.geminiCalls++;
    const body = JSON.parse(String(init.body || '{}'));
    const userText = String(body.contents?.[0]?.parts?.[0]?.text || '');
    const sysText = String(body.systemInstruction?.parts?.[0]?.text || '');
    const match = /<TRANSCRIPT_CUES>\s*([\s\S]*?)\s*<\/TRANSCRIPT_CUES>/u.exec(userText);
    const cues = match ? JSON.parse(match[1]) : [];
    const isEssay = /Level: ESSAY/u.test(sysText);
    const isArabic = cues.some(c => /[\u0600-\u06FF]/u.test(c.text));

    if (isEssay) {
      const text = isArabic
        ? 'بسم الله الرحمن الرحيم، نبدأ هذا الدرس في أصول الفقه.'
        : 'In the name of God, we begin this lesson on jurisprudence.';
      return new Response(
        JSON.stringify({
          candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify({ paragraphs: [{ cueIds: cues.map(c => c.id), text }] }) }] }, finishReason: 'STOP' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const segments = cues.map((c, idx) => ({
      cueIds: [c.id],
      text: isArabic
        ? (idx === 0 ? 'بسم الله الرحمن الرحيم،' : 'هذا تسجيل تجريبي في أصول الفقه.')
        : (idx === 0 ? 'In the name of God,' : 'This is a sample recording on jurisprudence.'),
      ...(idx === 1 ? { paragraphBreak: true } : {}),
    }));

    return new Response(
      JSON.stringify({
        candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify({ segments }) }] }, finishReason: 'STOP' }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }
  return nativeFetch(url, init);
};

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
      console.error(`KEY-452 live failure (${mode}):`, err);
      try {
        fs.writeFileSync(
          path.join(evidence, `failure-${mode}.txt`),
          String(err?.stack || err) + '\nconsoleErrors=' + JSON.stringify(consoleErrors),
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

function createSilentWavBase64(seconds = 6) {
  const sampleRate = 8000;
  const numSamples = sampleRate * seconds;
  const dataBytes = numSamples * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);
  return buf.toString('base64');
}

async function run(win) {
  const evaluate = code => win.webContents.executeJavaScript(code, true);
  const until = async (code, timeout = 30_000, label = code) => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const value = await evaluate(code);
      if (value) return value;
      await pause(200);
    }
    throw new Error(`Timed out waiting for: ${label}`);
  };
  const shot = async name => {
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(evidence, `${name}.png`), img.toPNG());
  };

  const lang = mode === 'en' ? 'en' : 'ar';
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const isAr = lang === 'ar';

  await until('Boolean(window.electronAPI?.voiceNotes && window.electronAPI?.ai && document.querySelector("[data-nav-item]"))', 30_000, 'app ready');

  // Set UI language, dismiss onboarding, & configure stubbed Gemini provider
  await evaluate(`(async () => {
    localStorage.setItem('baglib-lang', ${JSON.stringify(lang)});
    localStorage.setItem('baglib_onboarding_completed', 'true');
    localStorage.setItem('baglib-onboarding-done', '1');
    await window.electronAPI.ai.saveSettings({
      enabled: true,
      provider: 'gemini',
      geminiApiKey: 'stub-gemini-key',
      geminiModel: 'gemini-flash-lite-latest',
      remoteConsent: 'gemini',
    });
    location.reload();
  })()`);
  await until(`document.documentElement.dir === ${JSON.stringify(dir)} && Boolean(document.querySelector('[data-nav-item="notes"]')) && Boolean(window.electronAPI?.voiceNotes)`, 45_000, 'reloaded in target lang');
  // Dismiss welcome modal if still shown
  await evaluate(`(() => {
    const skip = Array.from(document.querySelectorAll('button')).find(b => /skip|تخطي/i.test(b.textContent || ''));
    if (skip) skip.click();
  })()`);

  const wavBase64 = createSilentWavBase64(6);
  const studyVoiceId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const researchVoiceId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

  const initialCues = isAr
    ? [
        { id: 'c0', start: 0, end: 3, text: 'بسم الله الرحمن الرحيم' },
        { id: 'c1', start: 3, end: 6, text: 'هذا تسجيل تجريبي في اصول الفقه' },
      ]
    : [
        { id: 'c0', start: 0, end: 3, text: 'in the name of god' },
        { id: 'c1', start: 3, end: 6, text: 'this is a sample recording on jurisprudence' },
      ];

  // Create voice notes & a study note
  await evaluate(`(async () => {
    const a1 = await window.electronAPI.voiceNotes.saveAudio({
      voiceId: ${JSON.stringify(studyVoiceId)},
      audioBase64: ${JSON.stringify(wavBase64)},
      mimeType: 'audio/wav',
      durationSeconds: 6,
    });
    await window.electronAPI.voiceNotes.save({
      id: ${JSON.stringify(studyVoiceId)},
      audioFile: a1.audioFile,
      mimeType: 'audio/wav',
      durationSeconds: 6,
      language: ${JSON.stringify(lang)},
      model: 'ggml-small-q8_0.bin',
      cues: ${JSON.stringify(initialCues)},
    });

    const a2 = await window.electronAPI.voiceNotes.saveAudio({
      voiceId: ${JSON.stringify(researchVoiceId)},
      audioBase64: ${JSON.stringify(wavBase64)},
      mimeType: 'audio/wav',
      durationSeconds: 6,
    });
    await window.electronAPI.voiceNotes.save({
      id: ${JSON.stringify(researchVoiceId)},
      audioFile: a2.audioFile,
      mimeType: 'audio/wav',
      durationSeconds: 6,
      language: ${JSON.stringify(lang)},
      model: 'ggml-small-q8_0.bin',
      cues: ${JSON.stringify(initialCues)},
    });

    await window.electronAPI.studyNotes.save({
      title: ${JSON.stringify(isAr ? 'ملاحظة صوتية للتحسين' : 'Voice Cleanup Note')},
      content: ${JSON.stringify(`![[voice:${studyVoiceId}|${isAr ? 'تسجيل' : 'Voice'}]]`)},
      aliases: [],
      tags: [],
    });
  })()`);

  // 1. Open Study Notes & test suggestion, comparison, Reject, Accept + marker, Seek, Restore
  await evaluate(`document.querySelector('[data-nav-item="notes"]').click()`);
  await until('document.querySelectorAll("[data-study-note]").length > 0', 15_000, 'study note listed');
  await evaluate(`document.querySelector('[data-study-note]').click()`);
  await until('Boolean(document.querySelector("[data-voice-block]"))', 15_000, 'study note voice block');
  await until('Boolean(document.querySelector("[data-voice-improve-suggestion]"))', 10_000, 'study note suggestion banner');

  // Open setup via suggestion button
  await evaluate(`document.querySelector('[data-voice-improve-suggest-btn]').click()`);
  const noticeText = await until('document.querySelector("[data-voice-improve-provider-notice]")?.textContent', 10_000, 'provider notice');
  assert.ok(noticeText.includes('gemini-flash-lite-latest'), `Expected model in notice, got: ${noticeText}`);

  // Run & Reject
  await evaluate(`document.querySelector('[data-voice-improve-run]').click()`);
  await until('Boolean(document.querySelector("[data-voice-improve-review]")) && Boolean(document.querySelector("[data-voice-improve-diff]"))', 15_000, 'study note review diff');
  await shot(`${lang}-study-review`);
  await evaluate(`document.querySelector('[data-voice-improve-reject]').click()`);
  await pause(200);
  const afterReject = await evaluate(`({
    marker: Boolean(document.querySelector('[data-voice-ai-improved]')),
    cue0: document.querySelector('[data-voice-cue-input="0"]')?.value,
  })`);
  assert.equal(afterReject.marker, false, 'Reject must not add AI-improved marker');
  assert.equal(afterReject.cue0, initialCues[0].text, 'Reject must leave original transcript unchanged');

  // Re-run & Accept
  await evaluate(`document.querySelector('[data-voice-improve-btn]').click()`);
  await until('Boolean(document.querySelector("[data-voice-improve-run]"))', 5000, 'setup run btn');
  await evaluate(`document.querySelector('[data-voice-improve-run]').click()`);
  await until('Boolean(document.querySelector("[data-voice-improve-accept]"))', 15_000, 'accept btn');
  await evaluate(`document.querySelector('[data-voice-improve-accept]').click()`);
  await until('Boolean(document.querySelector("[data-voice-ai-improved]"))', 10_000, 'AI-improved marker');
  await shot(`${lang}-study-accepted`);

  // Seek on cue 1 (start: 3)
  const studySeekOk = await evaluate(`(async () => {
    const audio = document.querySelector('[data-voice-audio]');
    if (!audio) return false;
    if (audio.readyState < 1) {
      await new Promise(r => {
        audio.addEventListener('loadedmetadata', r, { once: true });
        setTimeout(r, 2000);
      });
    }
    const seekBtn = document.querySelectorAll('[data-voice-cue-seek]')[1];
    if (!seekBtn) return false;
    seekBtn.click();
    await new Promise(r => setTimeout(r, 200));
    return audio.currentTime >= 2.5;
  })()`);
  assert.equal(studySeekOk, true, 'Study note timestamps must still seek after AI cleanup');

  // Restore original
  await evaluate(`document.querySelector('[data-voice-restore-original]').click()`);
  await until('!document.querySelector("[data-voice-ai-improved]")', 10_000, 'marker removed on restore');
  const studyRestoredText = await evaluate(`document.querySelector('[data-voice-cue-input="0"]')?.value`);
  assert.equal(studyRestoredText, initialCues[0].text, 'Restore must bring back original transcript');

  // 2. Research Editor flow: seed manuscript chapter with baglib:voice-note block
  await evaluate(`(async () => {
    const ms = await window.electronAPI.manuscripts.create(${JSON.stringify(`Research ${lang}`)}, 'research');
    const doc = await window.electronAPI.manuscripts.createDocument(ms.id, ${JSON.stringify(`Chapter ${lang}`)}, null);
    const full = await window.electronAPI.manuscripts.document(doc.id);
    const snap = JSON.parse(full.snapshot);
    const blocks = snap.blocks;
    const noteBlock = blocks.children?.find(b => b.flavour === 'affine:note');
    if (noteBlock) {
      noteBlock.children = noteBlock.children || [];
      noteBlock.children.push({
        type: 'block',
        id: 'voice-blk-k452',
        flavour: 'baglib:voice-note',
        version: 1,
        props: {
          voiceId: ${JSON.stringify(researchVoiceId)},
          title: ${JSON.stringify(isAr ? 'تسجيل البحث' : 'Research Voice')},
          transcriptText: ${JSON.stringify(initialCues.map(c => c.text).join(' '))},
        },
        children: [],
      });
    }
    await window.electronAPI.manuscripts.save({
      id: doc.id,
      snapshot: JSON.stringify(snap),
      expectedRevision: full.revision,
    });
  })()`);

  await evaluate(`document.querySelector('[data-nav-item="notes-editor"]').click()`);
  await until('Boolean(document.querySelector("iframe[src*=research-editor]"))', 25_000, 'research editor iframe');
  await until(`Boolean([...document.querySelectorAll('.research-sidebar-manuscript-row')].find(el => (el.textContent || '').includes(${JSON.stringify(`Research ${lang}`)})))`, 20_000, 'research manuscript row');
  await evaluate(`[...document.querySelectorAll('.research-sidebar-manuscript-row')].find(el => (el.textContent || '').includes(${JSON.stringify(`Research ${lang}`)})).click()`);
  await until(`Boolean([...document.querySelectorAll('.research-sidebar-tree-row')].find(el => (el.textContent || '').includes(${JSON.stringify(`Chapter ${lang}`)})))`, 20_000, 'research chapter row');
  await evaluate(`[...document.querySelectorAll('.research-sidebar-tree-row')].find(el => (el.textContent || '').includes(${JSON.stringify(`Chapter ${lang}`)})).click()`);

  const reRoot = `(() => { const el = document.querySelector('iframe[src*="research-editor"]')?.contentDocument?.querySelector('baglib-voice-note'); return el ? (el.shadowRoot || el) : null; })()`;
  const reBlockReady = await until(`Boolean((${reRoot})?.querySelector('[data-voice-improve-suggestion]'))`, 30_000, 'research editor baglib-voice-note suggestion');
  assert.equal(reBlockReady, true);

  // Research Editor: open setup, run, reject
  await evaluate(`(${reRoot}).querySelector('[data-voice-improve-suggest-btn]').click()`);
  await until(`Boolean((${reRoot}).querySelector('[data-voice-improve-run]'))`, 5000, 're run btn');
  await evaluate(`(${reRoot}).querySelector('[data-voice-improve-run]').click()`);
  await until(`Boolean((${reRoot}).querySelector('[data-voice-improve-review]'))`, 15_000, 're review');
  await evaluate(`(${reRoot}).querySelector('[data-voice-improve-reject]').click()`);
  await pause(200);
  const reAfterReject = await evaluate(`(() => {
    const sr = ${reRoot};
    return {
      marker: Boolean(sr.querySelector('[data-voice-ai-improved]')),
      cue0: sr.querySelector('[data-voice-cue-input="0"]')?.value,
    };
  })()`);
  assert.equal(reAfterReject.marker, false);
  assert.equal(reAfterReject.cue0, initialCues[0].text);

  // Research Editor: re-run, accept, seek, restore
  await evaluate(`(${reRoot}).querySelector('[data-voice-improve-btn]').click()`);
  await until(`Boolean((${reRoot}).querySelector('[data-voice-improve-run]'))`, 5000, 're run btn 2');
  await evaluate(`(${reRoot}).querySelector('[data-voice-improve-run]').click()`);
  await until(`Boolean((${reRoot}).querySelector('[data-voice-improve-accept]'))`, 15_000, 're accept btn');
  await evaluate(`(${reRoot}).querySelector('[data-voice-improve-accept]').click()`);
  await until(`Boolean((${reRoot}).querySelector('[data-voice-ai-improved]'))`, 10_000, 're AI-improved marker');
  await shot(`${lang}-research-accepted`);

  const reSeekOk = await evaluate(`(async () => {
    const sr = ${reRoot};
    const audio = sr.querySelector('[data-voice-audio]');
    if (!audio) return false;
    if (audio.readyState < 1) {
      await new Promise(r => {
        audio.addEventListener('loadedmetadata', r, { once: true });
        setTimeout(r, 2000);
      });
    }
    const seekBtn = sr.querySelectorAll('[data-voice-cue-seek]')[1];
    if (!seekBtn) return false;
    seekBtn.click();
    await new Promise(r => setTimeout(r, 200));
    return audio.currentTime >= 2.5;
  })()`);
  assert.equal(reSeekOk, true, 'Research editor timestamps must still seek after AI cleanup');

  await evaluate(`(${reRoot}).querySelector('[data-voice-restore-original]').click()`);
  await until(`!(${reRoot}).querySelector('[data-voice-ai-improved]')`, 10_000, 're marker removed');

  assert.deepEqual(consoleErrors, [], `Expected 0 console errors, got: ${JSON.stringify(consoleErrors)}`);

  fs.writeFileSync(
    path.join(evidence, `result-${lang}.json`),
    JSON.stringify({
      lang,
      geminiCalls: stubStats.geminiCalls,
      studySeekOk,
      reSeekOk,
      consoleErrors,
    }, null, 2),
    'utf8'
  );

  app.exit(0);
}
