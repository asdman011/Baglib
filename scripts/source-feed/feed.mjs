// KEY-260: the maintainer's tool for the links file every installed BagLib reads.
//
//   node scripts/source-feed/feed.mjs init <address> [more addresses]
//       Makes the key pair once. The private key stays in <home>/.baglib/source-feed-key.pem and never enters the project;
//       the public key and the https address(es) of the signed file are written into src/shared/source-feed-key.ts.
//   node scripts/source-feed/feed.mjs pack
//       Builds one ZIP per optional part into release/features and records its size and SHA-256 in links.json.
//   node scripts/source-feed/feed.mjs sign
//       Checks links.json, raises its serial, signs it and writes release/source-feed.json. Upload that one file to the
//       address given to init; every copy picks it up within 12 hours, or at once from "Check now".
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, createPrivateKey, generateKeyPairSync, sign } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { buildSync } from 'esbuild';
import yaml from 'js-yaml';

const root = path.resolve(import.meta.dirname, '../..');
const linksFile = process.env.BAGLIB_FEED_LINKS || path.join(root, 'scripts/source-feed/links.json');
const keyFile = process.env.BAGLIB_FEED_PRIVATE_KEY || path.join(os.homedir(), '.baglib', 'source-feed-key.pem');
const publicFile = path.join(root, 'src/shared/source-feed-key.ts');
const [command, ...args] = process.argv.slice(2);

async function shared() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-feed-'));
  try {
    const out = path.join(directory, 'feed.mjs');
    buildSync({ stdin: { contents: "export * from './src/shared/source-feed'; export * from './src/shared/features';", resolveDir: root }, bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
    return await import(pathToFileURL(out).href);
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
}

if (command === 'init') {
  const { validHttpsUrl } = await shared();
  const addresses = args.map(value => validHttpsUrl(value));
  if (!addresses.length) throw new Error('Give the https address the signed file will have.');
  if (fs.existsSync(keyFile)) throw new Error(`A key already exists at ${keyFile}. Copies in use trust it; keep it.`);
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  fs.mkdirSync(path.dirname(keyFile), { recursive: true });
  fs.writeFileSync(keyFile, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' });
  const source = fs.readFileSync(publicFile, 'utf8')
    .replace(/FEED_PUBLIC_KEY = '[^']*'/u, `FEED_PUBLIC_KEY = '${publicKey.export({ type: 'spki', format: 'der' }).toString('base64')}'`)
    .replace(/FEED_ADDRESSES: readonly string\[\] = \[[^\]]*\]/u, `FEED_ADDRESSES: readonly string[] = ${JSON.stringify(addresses)}`);
  fs.writeFileSync(publicFile, source);
  console.log(`Private key: ${keyFile}\nKeep a backup of it. Without it, installed copies can never be updated this way again.`);
} else if (command === 'pack') {
  const { FEATURES } = await shared();
  const config = yaml.load(fs.readFileSync(path.join(root, 'electron-builder.yml'), 'utf8'));
  const links = JSON.parse(fs.readFileSync(linksFile, 'utf8'));
  const output = path.join(root, 'release', 'features');
  fs.mkdirSync(output, { recursive: true });
  const only = args.length ? args : FEATURES.map(feature => feature.id);
  for (const feature of FEATURES.filter(item => only.includes(item.id))) {
    const staging = fs.mkdtempSync(path.join(root, '.baglib-data', 'feature-pack-'));
    try {
      // The same files the installer would ship, at the same places.
      for (const entry of config.extraResources) {
        if (!feature.parts.some(part => entry.to === part || entry.to.startsWith(`${part}/`))) continue;
        const from = path.join(root, entry.from), to = path.join(staging, entry.to);
        if (!fs.existsSync(from)) throw new Error(`Missing ${entry.from}`);
        const filters = (entry.filter ?? ['**/*']).map(glob => ({ not: glob.startsWith('!'), match: file => path.matchesGlob(file, glob.replace(/^!/u, '')) }));
        const wanted = file => filters.reduce((keep, rule) => rule.match(file) ? !rule.not : keep, !filters.some(rule => !rule.not));
        if (fs.statSync(from).isFile()) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.linkSync(from, to); continue; }
        for (const item of fs.readdirSync(from, { recursive: true, withFileTypes: true })) {
          if (!item.isFile()) continue;
          const full = path.join(item.parentPath, item.name);
          const relative = path.relative(from, full).split(path.sep).join('/');
          if (!wanted(relative)) continue;
          const target = path.join(to, relative);
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.linkSync(full, target);
        }
      }
      if (!fs.existsSync(path.join(staging, feature.probe))) throw new Error(`${feature.id}: ${feature.probe} is not there`);
      const file = path.join(output, `baglib-${feature.id}.zip`);
      fs.rmSync(file, { force: true });
      const made = spawnSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-a', '--options', 'zip:hdrcharset=UTF-8', '-cf', file, '-C', staging, ...fs.readdirSync(staging)], { stdio: 'inherit' });
      if (made.status !== 0) throw new Error('tar failed');
      const hash = createHash('sha256');
      for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
      links.features = { ...links.features, [feature.id]: { urls: links.features?.[feature.id]?.urls ?? [], bytes: fs.statSync(file).size, sha256: hash.digest('hex') } };
      console.log(feature.id, links.features[feature.id]);
    } finally { fs.rmSync(staging, { recursive: true, force: true }); }
  }
  fs.writeFileSync(linksFile, `${JSON.stringify(links, null, 2)}\n`);
  console.log('Upload the ZIP files and put their https addresses in "urls" in links.json, then run sign.');
} else if (command === 'sign') {
  const { validFeedPayload } = await shared();
  const links = JSON.parse(fs.readFileSync(linksFile, 'utf8'));
  // A part without an address yet is simply not offered.
  for (const [id, item] of Object.entries(links.features ?? {})) if (!item.urls?.length) delete links.features[id];
  const next = { ...links, serial: (links.serial ?? 0) + 1, updated: new Date().toISOString().slice(0, 10) };
  validFeedPayload(next, process.env.BAGLIB_FEED_ALLOW_LOCAL === '1');
  const payload = Buffer.from(JSON.stringify(next), 'utf8');
  const envelope = { payload: payload.toString('base64'), signature: sign(null, payload, createPrivateKey(fs.readFileSync(keyFile))).toString('base64') };
  const output = process.env.BAGLIB_FEED_OUTPUT || path.join(root, 'release', 'source-feed.json');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, `${JSON.stringify(envelope)}\n`);
  const kept = JSON.parse(fs.readFileSync(linksFile, 'utf8'));
  fs.writeFileSync(linksFile, `${JSON.stringify({ ...kept, serial: next.serial, updated: next.updated }, null, 2)}\n`);
  console.log(`Signed serial ${next.serial}: ${output}`);
} else {
  console.log('Use: init <https address> | pack [part ...] | sign');
  process.exitCode = 1;
}
