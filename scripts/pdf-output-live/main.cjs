// Runs every PDF tool on copies of the real books, through the app itself, and keeps each result for validate.py.
// Run (after npm run build and prepare.py): npx electron scripts/pdf-output-live/main.cjs <group,group|job ids> [lanes=3]
// Results: .baglib-data/pdf-output/out/<job>.<ext> and .baglib-data/pdf-output/journal/<job>.json
const { app, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { buildSync } = require('esbuild');
const { jobs } = require('./jobs.cjs');
const root = path.resolve(__dirname, '../..');
const base = path.join(root, '.baglib-data/pdf-output'), work = path.join(base, 'work'), out = path.join(base, 'out'), journal = path.join(base, 'journal');
const wanted = (process.argv.find((arg, i) => i > 1 && !arg.includes('=') && !arg.endsWith('main.cjs')) || '').split(',').filter(Boolean);
const lanes = Number((process.argv.find(arg => arg.startsWith('lanes=')) || 'lanes=3').slice(6));
const chosen = jobs.filter(job => !wanted.length || wanted.includes(job.group) || wanted.includes(job.id));
const profile = path.join(base, `profile-${process.pid}`);
for (const folder of [out, journal, profile]) fs.mkdirSync(folder, { recursive: true });
app.setPath('userData', profile);
app.setAppPath(root);
process.env.BAGLIB_RENDERER = 'export';
process.env.BAGLIB_REGISTER_PROTOCOL = '0';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const file = name => name.startsWith('@') ? result(name.slice(1)) : path.join(work, name);
const readJournal = id => { try { return JSON.parse(fs.readFileSync(path.join(journal, `${id}.json`), 'utf8')); } catch { return null; } };
const result = id => { const entry = readJournal(id); if (!entry?.outputs?.length) throw new Error(`the earlier step ${id} made nothing`); return path.join(out, entry.outputs[0]); };

// The forms' own code turns the values into what is sent, so this sends what the screen sends.
const built = path.join(profile, 'options.cjs');
buildSync({ entryPoints: [path.join(root, 'src/renderer/components/pdf-workstation/stirling-tool-options.ts')], outfile: built, bundle: true, platform: 'node', format: 'cjs', logLevel: 'error' });
const { ADDITIONAL_FILES, applyToolOption, defaultToolValues, invalidToolOption, missingToolOption, toolParameters } = require(built);
const hub = fs.readFileSync(path.join(root, 'src/renderer/components/pdf-workstation/StirlingToolsHub.tsx'), 'utf8');
const endpoints = Object.fromEntries([...hub.matchAll(/id: '([a-z0-9-]+)',\s*category: '[^']+',\s*nameKey: '[^']+',\s*descKey: '[^']+',\s*endpoint: '([^']+)'/gu)].map(m => [m[1], m[2]]));

// The app's own Save and Open windows, answered for the user.
let saveTo = null, openFile = null;
dialog.showSaveDialog = async () => ({ canceled: false, filePath: saveTo });
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [openFile] });

app.on('browser-window-created', (_event, win) => {
  if (app.toolsStarted) return;
  app.toolsStarted = true;
  win.webContents.once('did-finish-load', () => run(win).catch(error => console.log('STOPPED', error)).finally(() => app.exit(0)));
});

async function run(win) {
  const js = code => win.webContents.executeJavaScript(code, true);
  const call = (method, ...args) => js(`window.electronAPI.pdfEditor.${method}(${args.map(arg => JSON.stringify(arg)).join(',')})`);
  for (let i = 0; i < 100 && !await js('!!window.electronAPI?.pdfEditor').catch(() => false); i++) await pause(200);
  let saving = Promise.resolve();
  const alone = body => { const next = saving.then(body, body); saving = next.catch(() => {}); return next; };

  const runHub = async job => {
    let values = defaultToolValues(job.tool);
    const isFile = name => /File$|Image$|Files$/u.test(name) && name !== 'removeEmbeddedFiles';
    for (const [name, value] of Object.entries(job.set)) values = applyToolOption(job.tool, values, name === 'additionalFiles' ? ADDITIONAL_FILES : name, isFile(name) && typeof value !== 'boolean' ? (Array.isArray(value) ? value.map(file) : file(value)) : value);
    const problem = missingToolOption(job.tool, values)?.name || invalidToolOption(job.tool, values);
    if (problem) throw new Error(`the form would not send this: ${problem}`);
    if (!endpoints[job.tool]) throw new Error(`no such tool: ${job.tool}`);
    const filePaths = [...job.input.map(file), ...(values[ADDITIONAL_FILES] || [])];
    return call('executePipeline', { filePaths, pipelineConfig: { name: `Standalone: ${job.tool}`, singleTool: true, pipeline: [{ operation: endpoints[job.tool], parameters: toolParameters(job.tool, values) }] } });
  };
  const keep = (id, from) => { const name = `${id}${path.extname(from)}`; fs.copyFileSync(from, path.join(out, name)); return name; };

  const open = async source => {
    const id = `w-${crypto.randomUUID()}`;
    await js(`window.electronAPI.addBook(${JSON.stringify({ id, title: id, author: 'x', workType: 'book', bookType: 'digital', digitalFormat: 'PDF', filePath: source })})`);
    const session = await call('open', { workId: id });
    if (!session.ok) throw new Error(`open: ${session.error}`);
    return session.data;
  };
  const runReader = async (job, entry) => {
    const copy = path.join(profile, `${job.id}.pdf`); fs.copyFileSync(file(job.input[0]), copy);
    const session = await open(copy), opened = [session.id];
    try {
      const payload = structuredClone(job.payload);
      const asset = async name => alone(async () => { openFile = path.join(work, name); const picked = await call('chooseAsset', name.endsWith('.p12') ? 'certificate' : 'image'); if (!picked.ok) throw new Error(`asset: ${picked.error}`); return picked.data.id; });
      for (const key of ['image', 'certificate']) if (typeof payload[key] === 'string' && payload[key].startsWith('$')) payload[key] = await asset(payload[key].slice(1));
      if (payload.rect === '$firstImage') payload.rect = JSON.parse(fs.readFileSync(path.join(work, 'first-image.json'), 'utf8'));
      for (const page of payload.pages || []) if (page.sessionId) { const other = path.join(profile, `${job.id}-2.pdf`); if (!fs.existsSync(other)) { fs.copyFileSync(path.join(work, page.sessionId.slice(9)), other); const second = await open(other); opened.push(second.id); payload.second = second.id; } page.sessionId = payload.second; }
      delete payload.second;
      let started;
      do { started = await call('start', { sessionId: session.id, operation: job.reader, language: 'en', ...(job.password ? { password: job.password } : {}), payload }); if (started.error === 'busy') await pause(300); } while (started.error === 'busy');
      if (!started.ok) return started;
      let state = started.data;
      while (state.state === 'running' || state.state === 'queued') { await pause(150); const next = await call('status', state.id); if (!next.ok) return next; state = next.data; }
      if (state.state !== 'completed') return { ok: false, error: state.error || state.state };
      const { outputs, ...rest } = state.result || {};
      entry.answer = rest;
      entry.outputs = [];
      for (const [index, item] of (outputs || []).entries()) {
        const name = `${job.id}${index ? `-${index + 1}` : ''}.${item.format}`;
        await alone(async () => { saveTo = path.join(out, name); fs.rmSync(saveTo, { force: true }); const saved = await call('save', { jobId: state.id, outputIndex: index, mode: 'copy' }); if (!saved.ok || !saved.data.saved) throw new Error(`save: ${saved.error || 'not saved'}`); });
        entry.outputs.push(name);
      }
      return { ok: true };
    } finally { for (const id of opened) await call('close', id).catch(() => {}); fs.rmSync(copy, { force: true }); }
  };

  const pipelines = Object.fromEntries((await call('listPipelines')).data.map(item => [item.id, item]));
  const queue = [...chosen];
  const running = new Set();
  const lane = async () => {
    while (queue.length) {
      const index = queue.findIndex(job => !JSON.stringify([job.input, job.set || {}]).match(/"@([\w-]+)"/u) || !running.has(JSON.stringify(job.input).match(/"@([\w-]+)"/u)?.[1]) && !queue.some(other => other.id === JSON.stringify(job.input).match(/"@([\w-]+)"/u)?.[1]));
      if (index < 0) { await pause(200); continue; }
      const [job] = queue.splice(index, 1); running.add(job.id);
      const entry = { ...job, at: new Date().toISOString() }, begun = Date.now();
      try {
        const sources = job.input.map(file); const before = sources.map(sha);
        let answer;
        if (job.compare) {
          const ids = []; for (const source of sources) { const id = `c-${crypto.randomUUID()}`; ids.push(id); await js(`window.electronAPI.addBook(${JSON.stringify({ id, title: id, author: 'x', workType: 'book', bookType: 'digital', digitalFormat: 'PDF', filePath: source })})`); }
          answer = await js(`window.electronAPI.pdfCompare.run('${ids[0]}', '${ids[1]}', { ignoreDiacritics: true })`);
          if (answer.ok) { const { hunks, ...rest } = answer.data; entry.answer = { ...rest, hunks: hunks.length, first: JSON.stringify(hunks[0] || null).slice(0, 400) }; }
        } else if (job.reader) answer = await runReader(job, entry);
        else answer = job.pipeline ? await call('executePipeline', { filePaths: sources, pipelineConfig: { name: pipelines[job.pipeline].name, pipeline: pipelines[job.pipeline].steps.map(({ operation, parameters }) => ({ operation, parameters })) } }) : await runHub(job);
        entry.ok = answer.ok; if (!answer.ok) entry.error = answer.error;
        if (answer.ok && !job.reader && !job.compare) { entry.outputs = [keep(job.id, answer.data.outputPath)]; entry.reported = answer.data; entry.name = path.basename(answer.data.outputPath); fs.rmSync(answer.data.outputPath, { force: true }); }
        entry.sourceChanged = sources.some((source, i) => sha(source) !== before[i]);
      } catch (error) { entry.ok = false; entry.error = `test: ${String(error.message).slice(0, 300)}`; }
      entry.ms = Date.now() - begun;
      fs.writeFileSync(path.join(journal, `${job.id}.json`), JSON.stringify(entry, null, 1));
      running.delete(job.id);
      console.log(`${entry.ok ? 'made' : job.refuse ? 'refused' : 'ERROR'} ${job.id} ${entry.ms}ms ${entry.error || (entry.outputs || []).join(' ')}`);
    }
  };
  await Promise.all(Array.from({ length: lanes }, lane));
  console.log(`DONE ${chosen.length}`);
}
require(path.join(root, 'dist/main/index.js'));
