// Shared parts of the checks that open notes in the Notes screen and read what is really on the screen.
const fs = require('node:fs'), path = require('node:path');
exports.start = ({ app, name, limit = 420_000, run }) => {
  const root = path.resolve(__dirname, '../..'), args = process.argv;
  const lang = args.includes('ar') ? 'ar' : 'en', theme = args.includes('dark') ? 'dark' : 'light';
  const profile = path.join(root, '.baglib-data', `${name}-live-${lang}`), evidence = path.join(root, '.baglib-data', `${name}-evidence`);
  for (const folder of [profile, evidence]) fs.mkdirSync(folder, { recursive: true });
  require('../lib/live-cleanup.cjs')(profile);
  app.setPath('userData', profile); app.setAppPath(root);
  for (const flag of ['use-fake-device-for-media-stream', 'use-fake-ui-for-media-stream']) app.commandLine.appendSwitch(flag);
  Object.assign(process.env, { BAGLIB_RENDERER: 'export', BAGLIB_REGISTER_PROTOCOL: '0' });
  setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, limit).unref();
  const failures = [], pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const check = (label, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${lang}: ${label} ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`); if (!ok) failures.push(label); };
  app.on('browser-window-created', (_event, win) => {
    if (app.checkStarted) return;
    app.checkStarted = true;
    const errors = [];
    win.webContents.on('console-message', event => { if (event.level === 'error') errors.push(String(event.message).slice(0, 240)); });
    const js = code => win.webContents.executeJavaScript(code, true).catch(error => { throw new Error(`${error.message}: ${code.slice(0, 220)}`); });
    const until = async (code, label, ms = 20_000) => { const end = Date.now() + ms; while (Date.now() < end) { const value = await js(code).catch(() => false); if (value) return value; await pause(120); } throw new Error(`timed out: ${label}`); };
    const shot = async label => { win.webContents.invalidate(); await pause(250); fs.writeFileSync(path.join(evidence, `${label}-${lang}-${theme}.png`), (await win.webContents.capturePage()).toPNG()); };
    const mouse = (x, y, button = 'left') => { for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button, clickCount: 1 }); };
    const place = selector => js(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(selector)})].find(e => e.checkVisibility() && e.getBoundingClientRect().width > 1); if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
    const press = async (selector, button) => { const r = await place(selector); if (!r) throw new Error('nothing to press: ' + selector); mouse(r.x + r.w / 2, r.y + r.h / 2, button); await pause(300); };
    const key = async (keyCode, modifiers = []) => { for (const type of ['keyDown', ...(keyCode === 'Return' && !modifiers.length ? ['char'] : []), 'keyUp']) win.webContents.sendInputEvent({ type, keyCode, modifiers }); await pause(200); };
    const type = async text => { await win.webContents.insertText(text); await pause(150); };
    const drag = async (from, to) => { mouse(from.x, from.y); win.webContents.sendInputEvent({ type: 'mouseDown', x: Math.round(from.x), y: Math.round(from.y), button: 'left', clickCount: 1 }); for (let i = 1; i <= 8; i++) { win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(from.x + (to.x - from.x) * i / 8), y: Math.round(from.y + (to.y - from.y) * i / 8), button: 'left', modifiers: ['leftButtonDown'] }); await pause(25); } win.webContents.sendInputEvent({ type: 'mouseUp', x: Math.round(to.x), y: Math.round(to.y), button: 'left', clickCount: 1 }); await pause(300); };
    const go = async id => { await js("document.querySelector('[data-app-launcher]').click()"); await until(`!!document.querySelector('[data-app-launcher-panel=open] [data-nav-item="${id}"]')`, 'the places'); await js(`document.querySelector('[data-app-launcher-panel=open] [data-nav-item="${id}"]').click()`); await pause(900); };
    const notes = () => js('window.electronAPI.studyNotes.list()');
    /** All that the Notes screen lists: also comments on ayahs and on books. */
    const everything = async () => { const own = await notes(), have = new Set(own.map(note => note.id)); return [...own, ...(await js("window.electronAPI.knowledge.getAll().then(all => all.filter(i => ['note', 'study_note', 'reading_reflection'].includes(i.knowledgeType) && typeof i.noteContent === 'string').map(i => ({ id: i.id, title: i.title || '', content: i.noteContent, workId: i.workId, sourceRef: i.location, comment: true })))")).filter(note => !have.has(note.id))]; };
    const ready = async () => {
      win.setContentSize(1440, 900);
      await until('!!window.electronAPI?.settings', 'the app', 60_000);
      await js("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true, guides: { library: true, reader: true, notes: true, cards: true, sunnah: true, quran: true, bayan: true } })");
      await js(`localStorage.setItem('baglib-lang', '${lang}'); localStorage.setItem('baglib-theme', '${theme}'); setTimeout(() => location.reload(), 30)`); await pause(1500);
      await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-launcher]')`, 'the language', 40_000);
      await js("document.querySelector('[data-welcome-leave]')?.click()");
      // A profile used again (BAGLIB_KEEP_PROFILE=1) starts without the notes of the run before.
      for (const note of await everything()) await js(`(${JSON.stringify(Boolean(note.workId || note.comment))} ? window.electronAPI.knowledge.delete(${JSON.stringify(note.knowledgeId ?? note.id)}) : window.electronAPI.studyNotes.remove(${JSON.stringify(note.id)})).then(() => 0, () => 0)`);
    };
    const quran = () => until("window.electronAPI.quran.readerCatalog().then(r => r.ok && ['mushaf-layout', 'tafsir', 'ayah-topics'].every(kind => r.data.sources.some(s => s.kind === kind)))", 'the Quran is unpacked', 170_000);
    /** Opens a note in Notes, waits for the editor, and reads all that is drawn there, also inside the editor's own parts. */
    const look = async (id, wait = 900) => {
      win.webContents.send('study:navigate', 'note:' + id);
      const note = (await everything()).find(item => item.id === id), title = note?.title ?? '';
      await until(`document.querySelector('[data-note-editor-pane]')?.dataset.noteOpen === ${JSON.stringify(id)}`, 'the note ' + title, 15_000);
      await until("(() => { const f = document.querySelector('[data-quicknote-frame]'); return (f && getComputedStyle(f).visibility === 'visible' && !!f.contentDocument?.querySelector('.inline-editor')) || !!document.querySelector('[data-note-editor-pane] .cm-content'); })()", 'its editor', 25_000).catch(() => {});
      await pause(wait);
      return js(`(() => {
        const frame = document.querySelector('[data-quicknote-frame]'), shown = frame && getComputedStyle(frame).visibility === 'visible', doc = shown ? frame.contentDocument : null;
        const texts = []; const count = {}; let pictures = 0, broken = 0;
        const walk = root => { for (const node of root.childNodes) {
          if (node.nodeType === 3) { texts.push(node.data); continue; }
          if (node.nodeType !== 1 || /^(STYLE|SCRIPT|TEMPLATE)$/.test(node.tagName)) continue;
          const tag = node.tagName.toLowerCase(); if (/^(baglib-|affine-(list|image|table|database|code|callout|bookmark|embed|divider|latex|attachment|surface-ref))/.test(tag)) count[tag] = (count[tag] ?? 0) + 1;
          if (tag === 'img') { node.complete && node.naturalWidth ? pictures++ : broken++; }
          if (/^(affine-paragraph|affine-list|baglib-.*)$/.test(tag)) texts.push('\\n');
          if (node.shadowRoot) walk(node.shadowRoot); walk(node);
        } };
        const view = doc?.querySelector('.affine-page-viewport, affine-page-root, .affine-page-root-block-container, .edgeless-container') ?? doc?.body; if (view) walk(view);
        const plain = document.querySelector('[data-note-editor-pane] .cm-content');
        const row = document.querySelector('[data-study-note="${id}"]');
        return { tall: Math.max(0, ...[...(doc?.querySelectorAll('affine-table tr') ?? [])].map(e => e.getBoundingClientRect().height)), text: texts.join('').replace(/[\\u200b\\ufeff]/g, '').replace(/\\n+/g, '\\n').trim(), plain: plain ? plain.innerText : null, count, pictures, broken, row: row ? row.innerText.replace(/\\n+/g, ' / ') : null, head: document.querySelector('[data-note-head]')?.innerText.replace(/\\n+/g, ' / ') ?? null, title: document.querySelector('[data-note-editor-title]')?.value ?? null,
          marks: [document.querySelector('[data-note-head] mark[data-note-words]')?.innerText ?? '', row?.querySelector('mark[data-note-words]')?.innerText ?? ''], quote: document.querySelector('[data-note-head] blockquote')?.innerText ?? '', from: document.querySelector('[data-note-head] [data-note-source]')?.innerText ?? '', color: document.querySelector('[data-note-head] [data-note-quote]')?.dataset.noteQuote ?? '', mine: document.querySelector('[data-note-head] [data-note-mine]')?.innerText ?? '', reference: row?.querySelector('[data-note-reference]')?.innerText ?? '', has: [...(row?.querySelectorAll('[data-note-has]') ?? [])].map(e => e.dataset.noteHas), voices: document.querySelectorAll('[data-voice-block]').length };
      })()`);
    };
    /** Real files for a note, from tests/real-files: { name, type, data } with the bytes in base64. */
    const realFile = (...parts) => { const file = path.join(root, 'tests/real-files', ...parts); return { name: path.basename(file), type: { '.jpg': 'image/jpeg', '.pdf': 'application/pdf' }[path.extname(file)], data: fs.readFileSync(file).toString('base64') }; };
    const cover = () => lang === 'ar' ? realFile('cover-photos/ar/ar-alrisala-shafii.jpg') : realFile('cover-photos/en/en-1984-orwell.jpg');
    /** Code that makes a File of one in the page. */
    const fileOf = file => `new File([Uint8Array.from(atob('${file.data}'), c => c.charCodeAt(0))], ${JSON.stringify(file.name)}, { type: '${file.type}' })`;
    /** What must never be read by a person: code of a link, a picture, a recording, or Markdown signs. */
    const RAW = [['a table in code', /\|\s*:?-+:?\s*(?:\||$)/u], ['a link in code', /\[\[[^\]\n]*\]\]|\[\[(?:quran|sunnah|poetry|book|note|media|voice):/u], ['a picture in code', /baglib-image:|!\\?\[[^\]]*\]\(/u], ['a hidden sign', /baglib-link:|baglib-heading/u], ['Markdown signs', /\*\*\S|(^|\n)#{1,6} \S|(^|\n)> |==\S+==|~~\S|\\[[\]#*_]/u], ['HTML', /<\/?(?:u|b|i|br|div|span|mark|sup|a)\b[^>]*>/iu], ['a paragraph name', / \^[A-Za-z0-9-]{4,}/u], ['an id', /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/u]];
    const raw = text => RAW.filter(([, sign]) => sign.test(text ?? '')).map(([label]) => label);
    const world = { win, js, until, shot, mouse, place, press, key, type, drag, go, notes, everything, ready, quran, look, raw, realFile, cover, fileOf, check, pause, lang, theme, root, profile, evidence, errors };
    win.webContents.once('did-finish-load', () => run(world).catch(async error => { console.log('FAIL', error.message); failures.push('error'); await shot('fault').catch(() => {}); }).finally(() => { console.log(failures.length ? `FAILED ${failures.length}: ${failures.join(' | ')}` : 'ALL PASSED'); app.exit(failures.length ? 1 : 0); }));
  });
  require(path.join(root, require(path.join(root, 'package.json')).main));
};
