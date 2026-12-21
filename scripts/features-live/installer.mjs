// KEY-260 / KEY-470: builds a small throwaway installer from the real installer.nsh (own app ID, dummy parts, a fake file type),
// installs it silently in a temporary folder, and checks that left-out parts are removed, remembered, and come back. Windows only.
// The user's BagLib, its settings and file types are not touched. No window is shown.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import yaml from 'js-yaml';

const require = createRequire(import.meta.url);
const work = fs.mkdtempSync(path.resolve('.baglib-data', 'KEY-470-installer-'));
const name = 'BaglibPartsCheck';
const guid = 'b1f6f2c4-9d0e-4b8e-9a51-470470470470';
const registry = `HKCU\\Software\\${guid}\\Setup`;
const target = path.join(work, 'installed');
const reg = (...args) => spawnSync('reg', args, { windowsHide: true, encoding: 'utf8' });
const run = (file, args) => { const done = spawnSync(file, args, { windowsHide: true, timeout: 180000 }); assert.equal(done.status, 0, `${path.basename(file)} ${args.join(' ')}: ${done.status} ${done.error ?? ''}`); };
const parts = { SkipQuran: ['quran'], SkipSunnah: ['sunnah'], SkipPoetry: ['poetry-pack'], SkipPdfTools: ['java', 'stirling', 'verapdf', 'poppler', 'ghostscript', 'weasyprint', 'python'].map(item => `pdf-engine/${item}`), SkipOcr: ['tesseract', 'ocr-best', 'tessdata', 'waraqa'].map(item => `pdf-engine/${item}`), SkipTranscription: ['whisper'], SkipResearchEditor: ['research-editor'] };
let uninstaller = null;
try {
  const app = path.join(work, 'app');
  fs.mkdirSync(path.join(app, 'resources'), { recursive: true });
  fs.copyFileSync('node_modules/electron/dist/electron.exe', path.join(app, `${name}.exe`));
  for (const folder of Object.values(parts).flat()) { fs.mkdirSync(path.join(app, 'resources', folder), { recursive: true }); fs.writeFileSync(path.join(app, 'resources', folder, 'file.txt'), 'x'); }
  // The real script, with the app's file types replaced by a fake one so no real association is ever touched.
  const script = fs.readFileSync('assets/installer/installer.nsh', 'utf8').replace(/; associations-begin[\s\S]*; associations-end/u, '; associations-begin\n  !insertmacro baglibUnregisterFileType "baglibcheck" "Baglib Check"\n  ; associations-end');
  fs.writeFileSync(path.join(work, 'installer.nsh'), script);
  const config = yaml.load(fs.readFileSync('electron-builder.yml', 'utf8'));
  const build = { appId: 'com.Baglib.partscheck', productName: name, npmRebuild: false, directories: { output: path.join(work, 'out') }, win: { icon: path.resolve(config.win.icon), target: ['nsis'], signAndEditExecutable: false }, nsis: { ...config.nsis, guid, shortcutName: name, createDesktopShortcut: false, createStartMenuShortcut: false, runAfterFinish: false, include: path.join(work, 'installer.nsh'), warningsAsErrors: false, differentialPackage: false }, fileAssociations: [{ ext: 'baglibcheck', name: 'Baglib Check', role: 'Viewer' }], publish: null };
  fs.writeFileSync(path.join(work, 'build.json'), JSON.stringify(build));
  const built = spawnSync(process.execPath, [require.resolve('electron-builder/cli.js'), '--win', 'nsis', '--prepackaged', app, '--config', path.join(work, 'build.json'), '--publish', 'never'], { encoding: 'utf8', windowsHide: true, timeout: 400000 });
  if (built.status !== 0) { console.error(built.stdout?.slice(-3000), built.stderr?.slice(-3000)); throw new Error('build'); }
  const warnings = `${built.stdout}${built.stderr}`.split('\n').filter(line => /warning \d|unknown variable/iu.test(line));
  assert.ok(!warnings.some(line => /baglib/iu.test(line)), warnings.join('\n'));
  const setup = path.join(work, 'out', fs.readdirSync(path.join(work, 'out')).find(file => file.endsWith('.exe') && /setup/iu.test(file)));
  const install = () => run(setup, ['/S', '/currentuser', `/D=${target}`]);
  const has = folder => fs.existsSync(path.join(target, 'resources', folder, 'file.txt'));
  install();
  uninstaller = path.join(target, fs.readdirSync(target).find(file => /^Uninstall.*\.exe$/u.test(file)));
  for (const folder of Object.values(parts).flat()) assert.ok(has(folder), `${folder} installed by default`);
  // Each part on its own: its folders go, the others stay, and the choice is remembered.
  for (const [key, folders] of Object.entries(parts)) {
    reg('add', registry, '/v', key, '/t', 'REG_SZ', '/d', '1', '/f');
    install();
    for (const [other, list] of Object.entries(parts)) for (const folder of list) assert.equal(has(folder), other !== key, `${key}: ${folder}`);
    for (const folder of folders) assert.ok(!fs.existsSync(path.join(target, 'resources', folder)), folder);
    assert.match(reg('query', registry, '/v', key).stdout, /REG_SZ\s+1/u);
    reg('delete', registry, '/v', key, '/f');
    install();
    for (const folder of folders) assert.ok(has(folder), `${folder} came back`);
  }
  run(uninstaller, ['/S', '/currentuser', `_?=${target}`]);
  assert.notEqual(reg('query', registry).status, 0, 'choices removed with the app');
  console.log(JSON.stringify({ passed: 'installer', parts: Object.keys(parts).length }));
} finally {
  if (uninstaller && fs.existsSync(uninstaller)) spawnSync(uninstaller, ['/S', '/currentuser', `_?=${target}`], { windowsHide: true, timeout: 120000 });
  reg('delete', `HKCU\\Software\\${guid}`, '/f');
  if (path.dirname(work) === path.resolve('.baglib-data')) fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}
