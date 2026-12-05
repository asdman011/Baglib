const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const srcPreload = path.join(
  rootDir,
  'node_modules',
  'electron-chrome-extensions',
  'dist',
  'chrome-extension-api.preload.js',
);

if (fs.existsSync(srcPreload)) {
  const targets = [
    path.join(rootDir, 'dist', 'main', 'chrome-extension-api.preload.js'),
    path.join(rootDir, 'dist', 'main', 'dist', 'chrome-extension-api.preload.js'),
    path.join(rootDir, 'dist', 'chrome-extension-api.preload.js'),
  ];
  for (const dest of targets) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(srcPreload, dest);
  }
}
