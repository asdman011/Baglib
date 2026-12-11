import { app } from 'electron';
import fs from 'node:fs';
import { BROWSER_CACHE_CAP_BYTES } from '../shared/app-storage';
import { locationFileFor, readDataLocation } from './services/app-storage';

/**
 * KEY-623: imported first by the main entry, before anything reads the data folder. When the user
 * moved BagLib's data to another drive, Electron is pointed there; a folder that is missing (an
 * unplugged drive) is reported at start instead of silently starting an empty library.
 */
// Outside Electron (unit tests import modules that import this one) there is nothing to set up.
const inElectron = typeof app?.getPath === 'function';
const standard = inElectron ? app.getPath('userData') : '';
const file = inElectron ? locationFileFor(standard) : '';
let missing: string | null = null;
if (inElectron) {
  const location = readDataLocation(file);
  if (location.path) {
    if (fs.existsSync(location.path)) app.setPath('userData', location.path);
    else missing = location.path;
  }
  // Caps Chromium's HTTP cache for every browser profile (the app, Feed, Courses).
  app.commandLine.appendSwitch('disk-cache-size', String(BROWSER_CACHE_CAP_BYTES));
}

export const dataLocation = { standard, file, missing };
