// KEY-757 live check: a voice recording in a note shows as a player with its transcript in the notes log, and the note
// keeps the recording when saved. One language per run (BAGLIB_VOICE_LANG). Needs the dev server on port 3000.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const profile = process.env.BAGLIB_DATA_DIR;
const evidence = process.env.BAGLIB_VOICE_EVIDENCE;
const lang = process.env.BAGLIB_VOICE_LANG || 'ar';
fs.mkdirSync(evidence, { recursive: true });
app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const hard = setTimeout(() => { console.error('[voice-live] hard timeout'); process.exit(1); }, 170_000);

let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const errors = [];
  win.webContents.on('console-message', (_e, level, message) => { if (level >= 3 && !/DevTools|favicon|net::ERR/u.test(message)) errors.push(message.slice(0, 300)); });
  win.webContents.on('did-finish-load', () => { win.webContents.executeJavaScript("window.electronAPI && window.electronAPI.settings.set('onboarding.v1',{seen:true})").catch(() => {}); });
  // The editor's own session, so a new recording can be put in as the record button does.
  win.webContents.on('dom-ready', () => { win.webContents.executeJavaScript(`(() => { const wait = setInterval(() => { const b = window.__baglibQuickNoteBridge; if (!b || b.__seen) return; b.__seen = true; const connect = b.connect; b.connect = s => { window.__session = s; return connect(s); }; clearInterval(wait); }, 5); })()`).catch(() => {}); });
  const evaluate = code => win.webContents.executeJavaScript(code, true);
  const until = async (code, ms = 30_000) => {
    const start = Date.now();
    while (Date.now() - start < ms) { try { const v = await evaluate(code); if (v) return v; } catch {} await pause(200); }
    throw new Error('Timeout waiting for: ' + code.slice(0, 200));
  };
  const shot = async name => { await pause(400); win.webContents.invalidate(); await pause(250); fs.writeFileSync(path.join(evidence, `${lang}-${name}.png`), (await win.webContents.capturePage()).toPNG()); };
  const inFrame = body => evaluate(`(async () => { const f = document.querySelector('[data-quicknote-frame]'); const d = f.contentDocument, w = f.contentWindow; ${body} })()`);
  const voiceInFrame = `const v = d.querySelector('baglib-voice-note'); if (!v) return null; const r = v.shadowRoot || v; return { audio: !!r.querySelector('audio'), src: r.querySelector('audio')?.getAttribute('src') || '', text: ((r.textContent || '') + ' ' + (v.innerText || '')).replace(/\\s+/g, ' ').trim() };`;

  (async () => {
    win.setContentSize(1300, 900);
    await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")');
    await evaluate(`localStorage.setItem('baglib-lang', ${JSON.stringify(lang)})`);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === ${JSON.stringify(lang)} && !!document.querySelector('[data-app-shell]')`);
    await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true");

    // A real two-second recording (a tone, as WAV) with a transcript, saved as the recorder saves it.
    const transcript = lang === 'ar' ? 'هذا نص التفريغ للتسجيل الصوتي' : 'This is the transcript of the voice recording';
    const voiceId = await evaluate(`(async () => {
      const id = crypto.randomUUID();
      const rate = 8000, seconds = 2, n = rate * seconds, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
      const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
      str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
      for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(Math.sin(i / rate * 2 * Math.PI * 440) * 8000), true);
      let bin = ''; const bytes = new Uint8Array(buf); for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      const saved = await window.electronAPI.voiceNotes.saveAudio({ voiceId: id, audioBase64: btoa(bin), mimeType: 'audio/wav', durationSeconds: seconds });
      const cues = [{ id: 'c0', start: 0, end: 2, text: ${JSON.stringify(transcript)} }];
      await window.electronAPI.voiceNotes.save({ id, audioFile: saved.audioFile, mimeType: 'audio/wav', durationSeconds: seconds, language: ${JSON.stringify(lang)}, model: 'live-check', cues, rawCues: cues });
      return id;
    })()`);
    const title = lang === 'ar' ? 'تسجيل صوتي' : 'Voice note';
    const token = `![[voice:${voiceId}|${title}]]`;
    const noteTitle = lang === 'ar' ? 'ملاحظة بتسجيل' : 'Note with a recording';
    const before = lang === 'ar' ? 'قبل التسجيل' : 'Before the recording';
    const after = lang === 'ar' ? 'بعد التسجيل' : 'After the recording';
    await evaluate(`window.electronAPI.studyNotes.save(${JSON.stringify({ id: 'voice-' + lang, title: noteTitle, content: `${before}\n\n${token}\n\n${after}`, aliases: [], tags: [], expectedRevision: 0 })})`);

    // Open it in the notes log.
    await evaluate("document.querySelector('[data-nav-item=notes]').click()");
    await until(`!!document.querySelector('[data-study-note="voice-${lang}"]')`);
    await evaluate(`document.querySelector('[data-study-note="voice-${lang}"]').click()`);
    await until(`(() => { const f = document.querySelector('[data-quicknote-frame]'); return !!f && getComputedStyle(f).visibility === 'visible' && !!f.contentDocument?.querySelector('.inline-editor'); })()`);
    await until(`(async () => { const f = document.querySelector('[data-quicknote-frame]'); const d = f.contentDocument; ${voiceInFrame.replace('return null', 'return false')} })().then(x => x && x.audio)`, 20_000);
    await pause(1500);
    const block = await inFrame(voiceInFrame);
    const raw = await inFrame(`return d.body.innerText;`);
    console.log('[voice-live] block', JSON.stringify(block));
    assert.ok(block && block.audio, 'the recording shows as a player');
    // The transcript sits in the block's own (nested) shadow roots and in its text fields.
    const shown = await inFrame(`const all = []; const walk = root => { for (const e of root.querySelectorAll('*')) { if (e.shadowRoot) { all.push(e.shadowRoot.textContent); walk(e.shadowRoot); } if ('value' in e && typeof e.value === 'string') all.push(e.value); } }; walk(d); return d.body.innerText + ' ' + all.join(' ');`);
    assert.ok(shown.includes(transcript), 'its transcript shows');
    assert.ok(!raw.includes('[[voice:'), 'no bare voice text is shown');
    assert.equal(await evaluate('document.querySelectorAll("[data-voice-block]").length'), 0, 'no second player under the note');
    await shot('note-with-recording');

    // Edit the note so it is saved again, then check the saved text still holds the recording.
    const end = await inFrame(`const last = [...d.querySelectorAll('.inline-editor')].pop(); const r = last.getBoundingClientRect(), fr = f.getBoundingClientRect(); return { x: Math.round(fr.left + r.left + r.width - 4), y: Math.round(fr.top + r.top + r.height / 2) };`);
    win.webContents.sendInputEvent({ type: 'mouseDown', x: end.x, y: end.y, button: 'left', clickCount: 1 });
    win.webContents.sendInputEvent({ type: 'mouseUp', x: end.x, y: end.y, button: 'left', clickCount: 1 });
    await pause(200);
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'End' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'End' });
    for (const ch of ' ok') { win.webContents.sendInputEvent({ type: 'char', keyCode: ch }); await pause(20); }
    await pause(600);
    await evaluate("dispatchEvent(new Event('blur'))");
    await until(`window.electronAPI.studyNotes.list().then(all => (all.find(n => n.id === 'voice-${lang}')?.content || '').includes(' ok'))`, 15_000);
    const content = await evaluate(`window.electronAPI.studyNotes.list().then(all => all.find(n => n.id === 'voice-${lang}').content)`);
    console.log('[voice-live] saved', JSON.stringify(content));
    assert.ok(content.includes(`![[voice:${voiceId}|`), 'the saved note keeps the recording');
    assert.ok(content.includes(before) && content.includes(after), 'the text around it is kept');
    assert.ok(!content.includes('\\\\[') && !/^> /mu.test(content), 'no escaped or quoted copy instead');

    // Opened again, it is still a player.
    await evaluate("document.querySelector('[data-nav-item=quran]')?.click()");
    await pause(800);
    await evaluate("document.querySelector('[data-nav-item=notes]').click()");
    await until(`!!document.querySelector('[data-study-note="voice-${lang}"]')`);
    await evaluate(`document.querySelector('[data-study-note="voice-${lang}"]').click()`);
    await until(`(async () => { const f = document.querySelector('[data-quicknote-frame]'); const d = f?.contentDocument; if (!d) return false; ${voiceInFrame.replace('return null', 'return false')} })().then(x => x && x.audio)`, 20_000);
    await shot('reopened');

    // KEY-833: as the note box keeps it, with the person's words right under and over it, without an empty line.
    const tight = `${token}\n${after}\n\n\n${before}\n${token}\n${after}`;
    await evaluate(`window.electronAPI.studyNotes.save(${JSON.stringify({ id: 'tight-' + lang, title: noteTitle + ' 2', content: tight, aliases: [], tags: [], expectedRevision: 0 })})`);
    await evaluate("dispatchEvent(new CustomEvent('baglib:notes-changed'))");
    await until(`!!document.querySelector('[data-study-note="tight-${lang}"]')`);
    await evaluate(`document.querySelector('[data-study-note="tight-${lang}"]').click()`);
    await until(`(document.querySelector('[data-quicknote-frame]')?.contentDocument?.querySelectorAll('.inline-editor').length ?? 0) >= 3 && document.querySelector('[data-quicknote-frame]').contentDocument.body.innerText.includes(${JSON.stringify(after)})`, 20_000);
    await pause(1500); await shot('words-right-under');
    const packed = await inFrame("return { players: d.querySelectorAll('baglib-voice-note').length, code: d.body.innerText.includes('[[voice:') };");
    console.log('[voice-live] words right under it', JSON.stringify(packed));
    assert.deepEqual(packed, { players: 2, code: false }, 'a recording with words right under it is a player');
    assert.equal(await evaluate(`window.electronAPI.studyNotes.list().then(all => all.find(n => n.id === 'tight-${lang}').content)`), tight, 'looking at it does not change the note');
    await evaluate(`document.querySelector('[data-study-note="voice-${lang}"]').click()`); await pause(2500);

    // A new recording while the note is open goes in as a player too, and is saved as its voice text.
    const second = await evaluate(`(async () => {
      const id = crypto.randomUUID();
      const saved = await window.electronAPI.voiceNotes.saveAudio({ voiceId: id, audioBase64: 'UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=', mimeType: 'audio/wav', durationSeconds: 1 });
      const cues = [{ id: 'c0', start: 0, end: 1, text: 'second' }];
      await window.electronAPI.voiceNotes.save({ id, audioFile: saved.audioFile, mimeType: 'audio/wav', durationSeconds: 1, language: ${JSON.stringify(lang)}, model: 'live-check', cues, rawCues: cues });
      await window.__session.insertVoiceNote(id, ${JSON.stringify(title)}, 'second');
      return id;
    })()`);
    await until(`(async () => { const d = document.querySelector('[data-quicknote-frame]').contentDocument; return d.querySelectorAll('baglib-voice-note').length === 2; })()`, 10_000);
    await evaluate("dispatchEvent(new Event('blur'))");
    await until(`window.electronAPI.studyNotes.list().then(all => (all.find(n => n.id === 'voice-${lang}')?.content || '').includes(${JSON.stringify(second)}))`, 15_000);
    console.log('[voice-live] inserted', JSON.stringify(await evaluate(`window.electronAPI.studyNotes.list().then(all => all.find(n => n.id === 'voice-${lang}').content)`)));

    const real = errors.filter(message => !/Failed to load resource/u.test(message));
    assert.deepEqual(real, [], 'no console errors');
    console.log(`[voice-live] ${lang} passed`);
    clearTimeout(hard);
    app.exit(0);
  })().catch(async error => {
    console.error(`[voice-live error] ${error.stack || error}`);
    if (errors.length) console.error('[console errors]', errors.slice(0, 8).join('\n'));
    try { await shot('failure'); } catch {}
    app.exit(1);
  });
});

require('../../dist/main/index.js');
