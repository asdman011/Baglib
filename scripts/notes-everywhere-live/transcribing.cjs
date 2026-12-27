// KEY-839: nothing is written down unless the reader asks. Adds real lectures through the screen (none, then two, one of
// them chosen), records a voice note with and without "Transcribe", and transcribes a kept recording afterwards.
// Run: npx electron scripts/notes-everywhere-live/transcribing.cjs en|ar [dark]
// BAGLIB_WHISPER_ROOT is the folder of the transcription engine (else .baglib-data/whisper).
const { app, dialog } = require('electron'), fs = require('node:fs'), path = require('node:path');
const arabic = process.argv.includes('ar'), root = path.resolve(__dirname, '../..');
const files = process.env.BAGLIB_REAL_FILES || path.join(root, 'tests/real-files');
const film = lang => { const folder = path.join(files, 'video', lang); return path.join(folder, fs.readdirSync(folder).find(name => name.endsWith('.mp4'))); };
// What the microphone hears: a few seconds of the lecture, written there before the first recording.
const speech = path.join(root, '.baglib-data', `transcribing-live-${arabic ? 'ar' : 'en'}`, 'speech.wav');
app.commandLine.appendSwitch('use-file-for-fake-audio-capture', speech);
let chosen = []; dialog.showOpenDialog = async () => ({ canceled: !chosen.length, filePaths: chosen });
require('./lib.cjs').start({ app, name: 'transcribing', limit: 200_000, run: async w => {
  const { win, js, until, check, lang, shot, press, go, pause } = w, ar = lang === 'ar', mine = film(lang), other = film(ar ? 'en' : 'ar');
  const title = file => path.basename(file, '.mp4').replace(/^\d+\./u, ''), said = id => js(`window.electronAPI.lectures.subtitles(${JSON.stringify(id)}).then(found => found?.cues.length ?? 0)`);
  const add = async paths => { chosen = paths; if (await js("!!document.querySelector('[data-lecture-add-first]')")) await press('[data-lecture-add-first]'); else { await press('[data-lecture-add]'); await until("!!document.querySelector('[data-lecture-add-file]')", 'the ways to add'); await press('[data-lecture-add-file]'); } };
  const question = () => js("(() => { const e = document.querySelector('[data-lecture-ask-transcribe]')?.closest('[role=dialog]'); return e && { text: e.innerText, items: e.querySelectorAll('[data-lecture-ask-item]').length, focus: document.activeElement?.hasAttribute('data-lecture-ask-no') }; })()");
  await w.ready();
  check('The engine is here', await js("window.electronAPI.transcription.status().then(status => status.available)"));
  check('By default nothing is transcribed and lectures are asked about', JSON.stringify(await js("window.electronAPI.transcription.getSettings().then(s => [s.recordings, s.lectures])")) === '[false,"ask"]');

  // One lecture, answered with no.
  await go('lectures'); await until("!!document.querySelector('[data-lecture-add], [data-lecture-add-first]')", 'Lectures'); await pause(500);
  await add([mine]); await until("!!document.querySelector('[data-lecture-ask-transcribe]')", 'the question', 15_000); await pause(500);
  const one = await question(); check('One lecture: asked, with its name, and "no" is ready to press', one.text.includes(title(mine).slice(0, 12)) && one.items === 0 && one.focus, one); await shot('ask-one');
  await press('[data-lecture-ask-no]'); await pause(800);
  check('"No" starts nothing', await js("!document.querySelector('[data-lecture-ask-transcribe], [data-lecture-transcribing]') && !!document.querySelector('[data-lecture-no-transcript]')")); await shot('after-no');
  const first = (await js('window.electronAPI.lectures.list()'))[0];
  // What the microphone will hear.
  const wav = await js(`(async () => { const src = document.querySelector('[data-lecture-player]').currentSrc || document.querySelector('[data-lecture-player]').src, sound = await new AudioContext({ sampleRate: 16000 }).decodeAudioData(await (await fetch(src)).arrayBuffer());
    const from = 16000 * 40, n = 16000 * 12, data = sound.getChannelData(0), v = new DataView(new ArrayBuffer(44 + n * 2)), str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, data[from + i] ?? 0)) * 32767, true);
    const bytes = new Uint8Array(v.buffer); let text = ''; for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(text); })()`);
  fs.writeFileSync(speech, Buffer.from(wav, 'base64'));

  // Two lectures, one of them chosen.
  await js(`window.electronAPI.lectures.remove(${JSON.stringify(first.id)}).then(() => true)`); await js('window.__baglibTranscribeMaxSeconds = 25; true');
  await go('notes'); await go('lectures'); await pause(700); await js("document.querySelector('[data-lecture-back-to-list]')?.click()"); await pause(700);
  await add([mine, other]); await until("document.querySelectorAll('[data-lecture-ask-item]').length === 2", 'the question about two', 15_000); await pause(500);
  const both = await js('window.electronAPI.lectures.list()'), ours = both.find(item => item.path === mine), theirs = both.find(item => item.path === other);
  await press(`[data-lecture-ask-item="${theirs.id}"]`); await shot('ask-two'); check('Several: each can be left out', /1.*2|١.*٢/su.test(await js("document.querySelector('[data-lecture-ask-count]').innerText")));
  await press('[data-lecture-ask-yes]'); await until("document.querySelector('[data-lecture-transcribing]')?.dataset.lectureTranscribing === 'working'", 'the work begins', 8000); await pause(700); await shot('working');
  await press('[data-lecture-transcribing-fold]'); await shot('folded'); await go('notes'); const still = await js("document.querySelector('[data-lecture-transcribing]')?.dataset.lectureTranscribing ?? 'gone'"); check('It goes on while another screen is open', /^(working|ended)$/u.test(still), still); // A short piece may be done by then.
  await until("document.querySelector('[data-lecture-transcribing]')?.dataset.lectureTranscribing === 'ended'", 'the end', 90_000); await shot('ended');
  check('The chosen one has its text, the other has none', await said(ours.id) > 0 && await said(theirs.id) === 0, { ours: await said(ours.id), theirs: await said(theirs.id) });

  // A recording in a note: the sound only.
  const frame = "document.querySelector('[data-quicknote-frame]')", player = `(() => { const all = [...(${frame}?.contentDocument?.querySelectorAll('baglib-voice-note') ?? [])]; const e = all.at(-1); return e && (e.shadowRoot ?? e); })()`;
  const record = async write => {
    await press('[data-note-menu]'); await pause(400); if (await js("!document.querySelector('[data-menu-action=record]')")) { await press('[data-menu-action="more-actions"]'); await pause(400); } await press('[data-menu-action=record]');
    await until("!!document.querySelector('[data-voice-record-btn]')", 'the recorder', 10_000); const off = await js("document.querySelector('[data-voice-transcribe]')?.getAttribute('aria-pressed')");
    await press('[data-voice-record-btn]'); await until("!!document.querySelector('[data-voice-stop-btn]')", 'recording', 10_000); if (write) await press('[data-voice-transcribe]');
    await pause(write ? 9000 : 6000); const live = await js("!!document.querySelector('[data-voice-live-transcript]')"); await shot(write ? 'recording-with-text' : 'recording');
    const before = await js(`${frame}.contentDocument.querySelectorAll('baglib-voice-note').length`), at = Date.now(); await press('[data-voice-stop-btn]');
    await until(`${frame}.contentDocument.querySelectorAll('baglib-voice-note').length > ${before}`, 'the player', 90_000); const took = Date.now() - at; await pause(1500);
    return { off, live, took };
  };
  const newest = () => js("window.electronAPI.voiceNotes.listAll().then(all => all.sort((a, b) => a.createdAt < b.createdAt ? 1 : -1).map(item => ({ id: item.id, text: item.text, cues: item.cues.length }))[0])");
  await press('[data-new-note-button]'); await until(`(() => { const f = ${frame}; return !!document.querySelector('[data-note-editor-pane]') && !!f && getComputedStyle(f).visibility === 'visible' && !!f.contentDocument?.querySelector('.inline-editor'); })()`, 'the new note', 20_000); await pause(800);
  const plain = await record(false), kept = await newest();
  check('A recording is off by default, keeps the sound, and is there at once', plain.off === 'false' && !plain.live && kept.cues === 0 && plain.took < 5000, { ...plain, ...kept });
  const quiet = await js(`(() => { const r = ${player}; return { audio: !!r.querySelector('audio'), button: r.querySelector('[data-voice-retranscribe]')?.innerText, model: !!r.querySelector('[data-voice-block-model]'), text: r.querySelector('.voice-card').innerText }; })()`);
  check('The recording stands on the side of the interface', await js(`getComputedStyle(${player}.querySelector('.voice-card')).direction`) === (ar ? 'rtl' : 'ltr'));
  check('Its player has one button for the words, and says nothing of missing text', quiet.audio && quiet.button === (ar ? 'بدء التفريغ' : 'Transcribe') && !quiet.model, quiet); await shot('player');
  await js(`${player}.querySelector('[data-voice-retranscribe]').click()`); await until(`!!${player}.querySelector('[data-voice-transcribing]')`, 'it says that it works', 4000); await shot('player-working');
  await until(`!!${player}.querySelector('[data-voice-cue-list]')`, 'the words', 60_000); const words = await newest(); check('Pressing it writes the words', words.cues > 0 && words.text.trim().length > 8, words); await shot('player-with-text');
  const spoken = await record(true), after = await newest();
  check('"Transcribe" while recording writes them down', after.id !== kept.id && after.cues > 0, { ...spoken, ...after });

  // The settings, as the Settings window draws them.
  const address = new URL(win.webContents.getURL()); address.searchParams.set('widget', 'settings'); address.searchParams.set('section', 'notes'); address.hash = '';
  await win.loadURL(address.href); await until("!!document.querySelector('[data-settings-entry=transcribeRecordings]:not(:disabled)')", 'the settings of Notes', 40_000);
  await js("document.querySelector('[data-settings-entry=transcribeRecordings]').scrollIntoView({ block: 'center' })"); await shot('settings-notes'); await press('[data-settings-entry=transcribeRecordings]'); await pause(500);
  await press('[data-settings-section=library]'); await until("!!document.querySelector('[data-settings-entry=transcribeLectures]:not(:disabled)')", 'the settings of the library', 8000); await js("document.querySelector('[data-settings-entry=transcribeLectures]').scrollIntoView({ block: 'center' })"); await shot('settings-library');
  check('Both choices are in the settings', JSON.stringify(await js("window.electronAPI.transcription.getSettings().then(s => [s.recordings, s.lectures])")) === '[true,"ask"]');
} });
