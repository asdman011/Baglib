// Draws the pages of the designs to pictures: electron render.cjs <key,key,...> [regex] [--all]
// Input: docs/design/canvases/<key>/*.dc.html. Output: docs/design/previews/<key>/*.webp. Hidden windows, no internet, a profile of its own.
// Only pages that changed since the last time are drawn; --all draws every one. Pages that hold only a note are skipped: their words are in the outline.
const { app, BrowserWindow, session } = require('electron');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), os = require('node:os');
const sharp = require('sharp');
const root = path.resolve(__dirname, '..'), args = process.argv.slice(2).filter(a => !a.startsWith('--') && a !== __filename), all = process.argv.includes('--all');
const keys = args[0].split(','), only = args[1] ? new RegExp(args[1]) : null, profile = process.env.BAGLIB_DESIGN_PROFILE || fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-design-'));
app.setPath('userData', profile); app.disableHardwareAcceleration(); app.commandLine.appendSwitch('force-device-scale-factor', '1');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json' };
const inside = (dir, rel) => { const f = path.join(dir, rel); return f.startsWith(dir + path.sep) ? f : null; };
const server = http.createServer((q, r) => {
  const part = q.url.match(/^\/(_shared|_blob)\/([\w./-]+)$/);
  if (part) { // letters and the pictures that were put into an artifact as assets
    const dir = path.join(root, 'canvases', '_shared'), s = part[1] === '_blob' ? ['.jpg', '.png', '.webp'].map(e => path.join(dir, 'blob', part[2] + e)).find(f => fs.existsSync(f)) : inside(dir, part[2]);
    if (!s || !fs.existsSync(s)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(s)] ?? 'application/octet-stream' }); return r.end(fs.readFileSync(s));
  }
  const [, key, ...rest] = decodeURIComponent(new URL(q.url, 'http://x').pathname).split('/'), rel = rest.join('/'), base = path.join(root, 'canvases');
  const f = rel === 'support.js' ? path.join(base, '_shared', 'support.js') : inside(path.join(base, key), rel);
  if (!f || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  let b = fs.readFileSync(f); if (f.endsWith('.dc.html')) b = Buffer.from(b.toString('utf8').replace(/<link [^>]*fonts\.googleapis[^>]*>/g, '').replace('<head>', '<head><link rel="stylesheet" href="/_shared/fonts.css">'));
  r.writeHead(200, { 'content-type': types[path.extname(f)] ?? 'application/octet-stream' }); r.end(b);
});
const { stamp, isNote } = require('./stamp.cjs');
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  await new Promise(ok => server.listen(0, '127.0.0.1', ok)); const port = server.address().port, bad = []; let drawn = 0, same = 0;
  session.defaultSession.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(http:\/\/127\.0\.0\.1:|data:|blob:|devtools:)/.test(d.url) }));
  const jobs = [], made = {};
  for (const key of keys) {
    const dir = path.join(root, 'canvases', key), out = path.join(root, 'previews', key), rec = path.join(out, '.made.json'), c = JSON.parse(fs.readFileSync(path.join(dir, 'canvas.json'), 'utf8'));
    fs.mkdirSync(out, { recursive: true }); const was = fs.existsSync(rec) ? JSON.parse(fs.readFileSync(rec, 'utf8')) : {}; made[key] = { rec, now: {} };
    for (const [f, b] of Object.entries(c.boards)) { const name = f.replace('.dc.html', ''); if (isNote(name, c.boards)) continue; const s = stamp(dir, f), pic = path.join(out, name + '.webp'); if (!all && was[name] === s && fs.existsSync(pic) || only && !only.test(name)) { made[key].now[name] = was[name]; same++; continue; } jobs.push({ key, f, b, name, s, pic }); }
    for (const f of fs.readdirSync(out)) if (f.endsWith('.webp') && !c.boards[f.replace('.webp', '.dc.html')]) fs.unlinkSync(path.join(out, f));
  }
  const pack = []; const work = async () => {
    const w = new BrowserWindow({ show: false, width: 1440, height: 900, webPreferences: { offscreen: true, sandbox: true } }); w.webContents.setFrameRate(30); w.webContents.setAudioMuted(true);
    for (let j; (j = jobs.shift());) try {
      w.setContentSize(j.b.w, j.b.h); await w.loadURL(`http://127.0.0.1:${port}/${j.key}/${j.f}`);
      const ok = await w.webContents.executeJavaScript(`(async()=>{const nap=n=>new Promise(r=>setTimeout(r,n)),fine=()=>(document.body.innerText.trim().length>2||document.images.length>0)&&[...document.images].every(i=>i.complete&&i.naturalWidth);let n=0;for(let i=0;i<70&&n<3;i++){n=fine()?n+1:0;await nap(40)}await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode().catch(()=>0)));await nap(40);return n>=3})()`);
      if (!ok) bad.push(j.key + '/' + j.name + ': empty, or a picture is missing');
      let img = await w.webContents.capturePage(); for (let n = 0; n < 8 && (img.getSize().height !== j.b.h || img.getSize().width !== j.b.w); n++) { await new Promise(r => setTimeout(r, 100)); img = await w.webContents.capturePage(); }
      const { width, height } = img.getSize(); if (width !== j.b.w || height !== j.b.h) bad.push(`${j.key}/${j.name}: ${width}x${height} in place of ${j.b.w}x${j.b.h}`);
      const raw = img.toBitmap(); for (let i = 0; i < raw.length; i += 4) { const t = raw[i]; raw[i] = raw[i + 2]; raw[i + 2] = t; }
      pack.push(sharp(raw, { raw: { width, height, channels: 4 } }).removeAlpha().webp({ quality: 78, effort: 2 }).toFile(j.pic).then(() => { made[j.key].now[j.name] = j.s; drawn++; }));
      if (pack.length > 6) await pack.shift();
    } catch (e) { bad.push(j.key + '/' + j.name + ': ' + e.message); }
    w.destroy();
  };
  await Promise.all([work(), work(), work()]); await Promise.all(pack);
  for (const m of Object.values(made)) fs.writeFileSync(m.rec, JSON.stringify(m.now));
  console.log(`${drawn} drawn, ${same} unchanged${bad.length ? '\n' + bad.join('\n') : ''}`); server.close(); app.exit(bad.length ? 1 : 0);
});
process.on('exit', () => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} });
