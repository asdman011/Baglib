// A second account cannot open the artifacts of the first. This prepares its own set from docs/design/canvases, which stays as it is.
//   node docs/design/tools/own-set.mjs list                      what is still missing
//   node docs/design/tools/own-set.mjs add <key> <slug> <url>    note the new artifact of a design
//   node docs/design/tools/own-set.mjs make <key|all>            write the pages with the new addresses, and the lists of files to send
//   node docs/design/tools/own-set.mjs sent <key>                note that they were sent, so that the next "make" lists only what changed
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
const design = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), canvases = path.join(design, 'canvases'), book = path.join(design, 'own-set.json');
const out = process.env.OWN_SET_OUT ?? path.resolve(design, '../../.baglib-data/own-set'), [command, key, slug, url] = process.argv.slice(2);
const designs = JSON.parse(fs.readFileSync(path.join(design, 'designs.json'), 'utf8')).designs, own = process.env.OWN_SET_BOOK ? JSON.parse(fs.readFileSync(process.env.OWN_SET_BOOK, 'utf8')) : fs.existsSync(book) ? JSON.parse(fs.readFileSync(book, 'utf8')) : {};
const idOf = address => address.match(/\/artifact\/([\w-]+)/)?.[1], hash = data => crypto.createHash('sha1').update(data).digest('hex').slice(0, 12);
const missing = designs.filter(d => !own[d.key]);
const known = k => designs.some(d => d.key === k) || (console.error('no design has the key', k), process.exit(1));

if (command === 'list') {
  for (const d of designs) console.log(own[d.key] ? 'has one' : 'missing', d.key, '-', `BagLib ${d.no} · ${d.name}`, own[d.key]?.url ?? '');
} else if (command === 'add') {
  known(key); if (!slug || !idOf(url ?? '')) { console.error('give the slug and the claude.ai/artifact/ address'); process.exit(1); }
  if (designs.some(d => d.slug === slug || idOf(d.url) === idOf(url))) { console.error('this is an artifact of the first account'); process.exit(1); }
  own[key] = { slug, url }; fs.writeFileSync(book, JSON.stringify(own, null, 2) + '\n'); console.log('noted', key);
} else if (command === 'make') {
  if (key !== 'all') known(key);
  if (missing.length) console.log('links to these still lead to the first account; make again when they have an artifact:', missing.map(d => d.key).join(', '));
  const change = new Map(designs.filter(d => own[d.key]).flatMap(d => [[idOf(d.url), idOf(own[d.key].url)], [d.slug, own[d.key].slug]]).filter(([before]) => before)); // an older design has no slug
  const ids = change.size ? new RegExp([...change.keys()].join('|'), 'g') : null, blobs = fs.readdirSync(path.join(canvases, '_shared/blob'));
  for (const d of designs.filter(d => key === 'all' || d.key === key)) {
    const from = path.join(canvases, d.key), to = path.join(out, d.key), now = {}, sentFile = path.join(to, '.sent.json');
    const write = (name, data) => { const file = path.join(to, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, data); now[name] = hash(data); };
    for (const name of fs.readdirSync(from).filter(f => f.endsWith('.dc.html') || f === 'canvas.json')) {
      let text = fs.readFileSync(path.join(from, name), 'utf8');
      text = text.replace(/\/_blob\/([0-9a-f]+)/g, (_, id) => { const file = blobs.find(b => b.startsWith(id)); if (!file) throw new Error(`${d.key}/${name}: the picture ${id} is missing`); if (!now['shots/' + file]) write('shots/' + file, fs.readFileSync(path.join(canvases, '_shared/blob', file))); return 'shots/' + file; });
      if (ids) text = text.replace(ids, id => change.get(id));
      for (const [shot] of text.matchAll(/shots\/[\w.-]+/g)) if (!now[shot]) write(shot, fs.readFileSync(path.join(from, shot)));
      write(name, text);
    }
    const sent = fs.existsSync(sentFile) ? JSON.parse(fs.readFileSync(sentFile, 'utf8')) : {}, send = Object.keys(now).filter(f => now[f] !== sent[f]), gone = Object.keys(sent).filter(f => !now[f]);
    fs.writeFileSync(path.join(to, '.now.json'), JSON.stringify(now));
    for (const f of fs.readdirSync(to).filter(f => /^\.send-\d+\.json$/.test(f))) fs.rmSync(path.join(to, f));
    // publish_files takes 256 files at a time
    const parts = Math.ceil(send.length / 200); for (let i = 0; i < parts; i++) fs.writeFileSync(path.join(to, `.send-${i + 1}.json`), JSON.stringify(send.slice(i * 200, i * 200 + 200).map(f => ({ as: 'project/' + f, path: path.join(to, f).replaceAll('\\', '/') }))));
    console.log(`${d.key}: ${send.length} files to send in ${parts} lists (${to.replaceAll('\\', '/')}/.send-N.json)`, gone.length ? 'remove ' + JSON.stringify(gone.map(f => 'project/' + f)) : '');
  }
} else if (command === 'sent') { known(key); fs.copyFileSync(path.join(out, key, '.now.json'), path.join(out, key, '.sent.json')); console.log('noted', key); } else console.log('list | add <key> <slug> <url> | make <key|all> | sent <key>');
