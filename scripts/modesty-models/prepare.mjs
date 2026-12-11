// KEY-624: prepare BagLib's modesty models from HaramBlur 0.6.14 (reused with the owner's permission, see
// docs/features/modesty-filter/PLAN.md). Decrypts src/mdls/*.bin into plain TFLite files in
// .baglib-data/modesty-models (never committed; packaging ships that folder as resources/modesty-models).
// Usage: node scripts/modesty-models/prepare.mjs [path-to-HaramBlur-0.6.14-chrome]
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '../..');
const source = path.resolve(process.argv[2] || path.join(root, 'extensions/HaramBlur-0.6.14-chrome'));
const config = fs.readFileSync(path.join(source, 'src/mdls/models-config.js'), 'utf8');
const part = name => (config.match(new RegExp(`${name}[^'"]*['"]([0-9a-f]{16})['"]`)) || [])[1];
const key = Buffer.from(['_k1', '_k2', '_k3', '_k4'].map(part).join(''), 'hex');
const iv = Buffer.from(['_i1', '_i2'].map(part).join(''), 'hex');
if (key.length !== 32 || iv.length !== 16) throw Error('Could not read the model key from models-config.js');
const models = { 'detector-640.tflite': '284e48c9ce57.bin', 'detector-416.tflite': '5631f16686ad.bin', 'detector-320.tflite': '877e548af0ae.bin', 'nsfw-224.tflite': '62973e4442df.bin' };
const out = path.join(root, '.baglib-data', 'modesty-models');
fs.mkdirSync(out, { recursive: true });
for (const [file, bin] of Object.entries(models)) {
  const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
  const plain = Buffer.concat([decipher.update(fs.readFileSync(path.join(source, 'src/mdls', bin))), decipher.final()]);
  if (plain.subarray(4, 8).toString() !== 'TFL3') throw Error(`${bin} is not a TFLite model after decryption`);
  fs.writeFileSync(path.join(out, file), plain);
  console.log(file, (plain.length / 1048576).toFixed(1), 'MB');
}
