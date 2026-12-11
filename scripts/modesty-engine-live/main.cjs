// Live check (KEY-624): BagLib's own modesty engine (LiteRT + HaramBlur 0.6.14 models) judges test pictures.
// Off-screen, throwaway profile. Pictures: lead photos of Wikipedia articles, or files given in BAGLIB_PICTURES (;).
require('tsx/cjs');
const { app, protocol, net } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const directory = path.resolve(process.env.BAGLIB_LIVE_DIR || '.baglib-data/modesty-engine-live');
if (path.dirname(directory) !== fs.realpathSync('.baglib-data')) throw Error('throwaway profile only');
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
protocol.registerSchemesAsPrivileged([{ scheme: 'baglib-modesty', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);
const { modestyEngine } = require('../../src/main/services/modesty/engine-host.ts');
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 300_000).unref();
const PAGES = { Hijab: 'woman', Queen_Rania_of_Jordan: 'woman', Michelle_Obama: 'woman', Barack_Obama: 'man', Nobel_Prize: '?',  Marie_Curie: 'woman', Florence_Nightingale: 'woman', Malala_Yousafzai: 'woman', Ilhan_Omar: 'woman', Albert_Einstein: 'man', The_Beatles: 'men', Mount_Everest: 'none', Pierre_Curie: 'man' };
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const pictures = [];
  if (process.env.BAGLIB_PICTURES) for (const f of process.env.BAGLIB_PICTURES.split(';')) pictures.push({ name: path.basename(f), expect: '?', bytes: fs.readFileSync(f) });
  else for (const [page, expect] of Object.entries(PAGES)) {
    const html = await (await net.fetch(`https://en.wikipedia.org/wiki/${page}`)).text();
    const src = (html.match(/property="og:image" content="([^"]+)"/) || [])[1]?.replace(/&amp;/g, '&');
    if (src) pictures.push({ name: page, expect, bytes: Buffer.from(await (await net.fetch(src)).arrayBuffer()) });
  }
  const settings = process.env.BAGLIB_MODESTY_SETTINGS ? JSON.parse(process.env.BAGLIB_MODESTY_SETTINGS) : {};
  const rows = [];
  for (const p of pictures) {
    const r = await modestyEngine.check(p.bytes, settings);
    rows.push({ picture: p.name, expect: p.expect, verdict: r.verdict, boxes: r.boxes.map(b => `${b.cls === 0 ? 'F' : b.cls === 1 ? 'M' : 'X'}${b.score.toFixed(2)}`).join(' '), ms: Math.round(r.ms || 0), size: `${r.width}x${r.height}`, error: r.error });
  }
  const again = Date.now(); await modestyEngine.check(pictures[0].bytes, settings); const cachedMs = Date.now() - again;
  console.log('ENGINE', JSON.stringify(await modestyEngine.info()));
  console.table(rows);
  console.log('CACHED-MS', cachedMs);
  fs.writeFileSync(directory + '-result.json', JSON.stringify(rows, null, 1));
  app.exit(0);
});
