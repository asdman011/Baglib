import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { AddonStateService } from '../services/addons';
import { edition } from '../services/edition';
import { FeatureService, unpackZip } from '../services/features';
import { SourceFeed } from '../services/source-feed';
import { sourceUrls } from '../services/source-urls';
import { enabledFeatureDependents } from '../../shared/addons';
import { featureSpec, type FeatureId } from '../../shared/features';
import { authorizeAppFrame } from './app-frame';

const FIRST_CHECK_MS = 30_000;
const CHECK_EVERY_MS = 12 * 60 * 60 * 1000;

export function registerFeatureIpc(): void {
  // A development run can point at a local stand-in; installed builds use only the built-in key and addresses.
  const test = !app.isPackaged && process.env.BAGLIB_FEED_KEY ? { publicKey: process.env.BAGLIB_FEED_KEY, addresses: (process.env.BAGLIB_FEED_ADDRESSES ?? '').split(',').filter(Boolean), allowLocal: true } : {};
  const feed = new SourceFeed(undefined, undefined, test);
  sourceUrls.useFeed(() => feed.payload());
  const changed = () => { for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send('features:changed'); };
  const userData = app.getPath('userData');
  const addonState = new AddonStateService();
  const hasQuranPacks = () => { try { return fs.readdirSync(path.join(userData, 'quran', 'packs')).length > 0; } catch { return false; } };
  const features = new FeatureService({ packaged: app.isPackaged, resourcesPath: process.resourcesPath, userData, appPath: app.getAppPath() }, {
    offer: id => feed.payload()?.features[id],
    video: (id, language) => { const video = feed.payload()?.videos[id]; return video?.[language] ?? video?.en ?? video?.ar ?? null; },
    inUse: id => id === 'poetry' ? fs.existsSync(path.join(userData, 'partitions', 'bayan_poetry.sqlite')) : id === 'sunnah' ? fs.existsSync(path.join(userData, 'sunnah', 'sunnah_merged_quranlab_v1.sqlite')) : id === 'quran' ? hasQuranPacks() : false,
    requiredBy: featureId => enabledFeatureDependents(featureId, addonState.getState()),
    fetch, changed, unpack: unpackZip,
    freeBytes: async directory => { const info = await fs.promises.statfs(directory); return info.bavail * info.bsize; },
  });
  const id = (value: unknown): FeatureId => { const spec = featureSpec(value); if (!spec) throw new Error('invalid-request'); return spec.id; };

  ipcMain.handle('features:edition', event => { authorizeAppFrame(event); return edition(); });
  ipcMain.handle('features:list', (event, language: unknown) => { authorizeAppFrame(event); return features.list(language === 'ar' ? 'ar' : 'en'); });
  ipcMain.handle('features:install', (event, value: unknown) => { authorizeAppFrame(event); return features.install(id(value)); });
  ipcMain.handle('features:install-file', async (event, value: unknown) => {
    authorizeAppFrame(event);
    const feature = id(value);
    const options = { properties: ['openFile' as const], filters: [{ name: 'ZIP', extensions: ['zip'] }] };
    const owner = BrowserWindow.fromWebContents(event.sender);
    const choice = await (owner ? dialog.showOpenDialog(owner, options) : dialog.showOpenDialog(options));
    if (choice.canceled || !choice.filePaths[0]) return false;
    await features.installFile(feature, choice.filePaths[0]);
    return true;
  });
  ipcMain.handle('features:cancel', (event, value: unknown) => { authorizeAppFrame(event); features.cancel(id(value)); });
  ipcMain.handle('features:remove', (event, value: unknown) => { authorizeAppFrame(event); return features.remove(id(value)); });

  ipcMain.handle('sources:feed', event => { authorizeAppFrame(event); return feed.state(); });
  ipcMain.handle('sources:feed-check', async event => { authorizeAppFrame(event); if (await feed.check()) changed(); return feed.state(); });
  ipcMain.handle('sources:feed-auto', (event, value: unknown) => { authorizeAppFrame(event); feed.setAutomatic(value === true); return feed.state(); });

  // Quietly, and only when the user has not turned it off. Live test harnesses never reach the network by themselves.
  const harness = process.argv.some(arg => /(^|[\\/])scripts[\\/][^\\/]+[\\/][^\\/]+\.c?js$/u.test(arg));
  const check = () => { if (feed.automatic()) void feed.check().then(taken => { if (taken) changed(); }).catch(() => undefined); };
  if (!harness) { setTimeout(check, FIRST_CHECK_MS).unref(); setInterval(check, CHECK_EVERY_MS).unref(); }
}
