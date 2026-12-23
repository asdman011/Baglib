// Live check: closing BagLib's main window ends the app even though a hidden helper window is still open.
// Runs the built app off-screen with a throwaway profile. Exit code 0 = it quit by itself; 3 = it stayed running.
// Run: npx electron scripts/last-window-live/main.cjs   (after npm run build)
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '../..');
const profile = path.join(root, '.baglib-data', `last-window-live-${process.pid}`);
fs.mkdirSync(profile, { recursive: true });
app.setPath('userData', profile);
app.setAppPath(root);
process.env.BAGLIB_RENDERER = 'export';
setTimeout(() => { console.log('TIMEOUT before the main window closed'); app.exit(2); }, 50_000).unref();
app.on('browser-window-created', (_event, win) => {
  if (app.lastWindowLiveSeen) return;
  app.lastWindowLiveSeen = true;
  win.webContents.once('did-finish-load', () => setTimeout(async () => {
    const helper = new BrowserWindow({ show: false });
    await helper.loadURL('about:blank');
    win.once('closed', () => {
      console.log('main window closed; hidden windows left:', BrowserWindow.getAllWindows().length);
      setTimeout(() => { console.log('FAIL still running 10 s after the main window closed'); app.exit(3); }, 10_000).unref();
    });
    win.close();
  }, 4000));
});
app.on('quit', (_event, code) => { if (code === 0) console.log('PASS the app quit by itself'); });
require(path.join(root, 'dist/main/index.js'));
