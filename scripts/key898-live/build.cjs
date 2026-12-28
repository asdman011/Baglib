// Builds an isolated copy of BagLib (main, preload, workers, pdfjs assets, static renderer export)
// into .baglib-data/key898-build/ws so the user's running dev server and dist/out are untouched.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { buildSync } = require('esbuild');

const root = path.resolve(__dirname, '../..');
const ws = path.join(root, '.baglib-data', 'key898-build', 'ws');

fs.rmSync(ws, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
fs.mkdirSync(ws, { recursive: true });

for (const dir of ['node_modules', 'assets', 'samples', 'scripts']) {
  const src = path.join(root, dir);
  if (fs.existsSync(src)) fs.symlinkSync(src, path.join(ws, dir), 'junction');
}
for (const file of ['package.json', 'tsconfig.json', 'postcss.config.mjs', 'tailwind.config.ts', 'baglib_library_repository_interfaces_sprint_1.ts']) {
  const src = path.join(root, file);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(ws, file));
}

fs.cpSync(path.join(root, 'src'), path.join(ws, 'src'), { recursive: true });

// Copy existing prebuilt pdfjs vendor assets (cmaps, standard_fonts, pdf.worker.*) then rebuild our changed worker/cover files
const srcPdfjs = path.join(root, 'src', 'renderer', 'public', 'vendor', 'pdfjs');
const dstPdfjs = path.join(ws, 'src', 'renderer', 'public', 'vendor', 'pdfjs');
fs.mkdirSync(dstPdfjs, { recursive: true });
if (fs.existsSync(srcPdfjs)) {
  fs.cpSync(srcPdfjs, dstPdfjs, { recursive: true });
}
buildSync({
  entryPoints: [path.join(root, 'assets', 'pdf-raster-worker.ts')],
  outfile: path.join(dstPdfjs, 'pdf.raster.worker.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'chrome128',
  minify: true,
});
fs.copyFileSync(path.join(root, 'assets', 'pdf-cover-frame.js'), path.join(dstPdfjs, 'pdf-cover-frame.js'));

// Write isolated tsup config without onSuccess (which would write into root)
const tsupRaw = fs.readFileSync(path.join(root, 'tsup.config.ts'), 'utf8')
  .replace(/^\s*onSuccess:.*$/m, '');
fs.writeFileSync(path.join(ws, 'tsup.config.ts'), tsupRaw);

// Write isolated next.config.ts with turbopack.root = root
fs.writeFileSync(
  path.join(ws, 'next.config.ts'),
  `import type { NextConfig } from 'next';
const nextConfig: NextConfig = {
  output: 'export',
  distDir: '../../out',
  agentRules: false,
  images: { unoptimized: true },
  turbopack: { root: ${JSON.stringify(root)} },
};
export default nextConfig;
`,
);

console.log('[key898-build] Running tsup in isolated workspace...');
execFileSync(process.execPath, [path.join(root, 'node_modules', 'tsup', 'dist', 'cli-default.js')], {
  cwd: ws,
  stdio: 'inherit',
  timeout: 180_000,
});

// Copy extension preload + modesty engine + pdf-text-reader if present in root dist
for (const rel of [
  path.join('dist', 'main', 'pdf-text-reader.mjs'),
  path.join('dist', 'main', 'modesty-engine.js'),
  path.join('dist', 'preload', 'chrome-extension-api.preload.js'),
]) {
  const from = path.join(root, rel);
  const to = path.join(ws, rel);
  if (fs.existsSync(from)) {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
  }
}

console.log('[key898-build] Running next build src/renderer in isolated workspace...');
execFileSync(process.execPath, [path.join(root, 'node_modules', 'next', 'dist', 'bin', 'next'), 'build', 'src/renderer'], {
  cwd: ws,
  stdio: 'inherit',
  timeout: 300_000,
});

console.log('[key898-build] Isolated build complete:', ws);
process.exit(0);
