import { pageWord } from '../services/dialog-words';
import { keepOwnPages } from '../ipc-guard';
import { inQuietTime, notificationLanguage, notificationPreferences, notificationService, setPrayerTimesProvider } from './notifications';
import { DEFAULT_DHIKR_REMINDERS, dhikrSchedule } from '../../shared/notifications';
import { dhikrTitle, notificationMinutes } from '../../shared/notification-text';
import { translations } from '../../renderer/translations';
import { buildPrayerStatusSnapshot, formatPrayerTimeLocalized, prayerClock, PRAYER_LABELS } from '../../shared/athan-calculator';
import { DEFAULT_STUDY_RHYTHM, RHYTHM_SETTINGS_KEY, WEEKLY_RHYTHM_SETTINGS_KEY, type StudyRhythm, type WeeklyRhythmConfig } from '../../shared/study-rhythm';
/**
 * Baglib — Athan & Prayer Times IPC Registration & Companion Mini-Window
 */

import { app, BrowserWindow, dialog, ipcMain, powerMonitor, screen } from 'electron';
import { placeOnScreen } from '../services/window-position';

// KEY-464: the companion overlay reopens where the user last dragged it.
const COMPANION_POSITION_KEY = 'companion.widget.position.v1';
import { confirmedQuitCleanup } from '../services/quit-cleanup';
import path from 'node:path';
import { settingsRepository } from '../database/repositories/settings.repository';
import { AthanService, type NotificationDispatcher } from '../services/athan';
import { AthanRecordingStore } from '../services/athan/athan-recordings';
import type { AthanSettings, PrayerName } from '../../shared/types/athan';

let athanServiceInstance: AthanService | null = null;
let miniWidgetWindow: BrowserWindow | null = null;


function createElectronDispatcher(): NotificationDispatcher {
  return {
    showNotification: () => {},
    broadcastAlert: (alert) => {
      const lang = notificationLanguage();
      const text = translations[lang];
      const prayer = PRAYER_LABELS[alert.prayer][lang];
      const title = alert.type === 'athan' ? text.notificationPrayer.replace('{prayer}', prayer)
        : text.notificationPrePrayer.replace('{prayer}', prayer).replace('{minutes}', notificationMinutes(alert.minutesRemaining ?? 0, lang));
      if (getAthanService().getSettings().notifications.enabled) notificationService.publish({ key: alert.scheduleKey ?? alert.id, kind: 'prayer', title, body: formatPrayerTimeLocalized(alert.scheduledTime, getAthanService().getSettings().localization.timeFormat, lang), target: 'dashboard' });
      // Quiet hours silence everything. In focus mode the Athan sound plays only if the user chose 'sound' (KEY-601).
      // KEY-606: during the prayer-time lock the Athan still plays; only a quiet time silences it.
      if (inQuietTime()) return;
      if (notificationService.isFocused() && notificationPreferences().sources.athan.duringFocus !== 'sound') return;

      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) {
          win.webContents.send('athan:alert', alert);
        }
      }
    },
    broadcastState: (state) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) {
          win.webContents.send('athan:state-changed', state);
        }
      }
    },
  };
}

export function getAthanService(): AthanService {
  if (!athanServiceInstance) {
    athanServiceInstance = new AthanService(
      settingsRepository,
      () => new Date(),
      undefined,
      createElectronDispatcher()
    );
  }
  return athanServiceInstance;
}

let athanSchedulerCleanup: (() => void) | null = null;
let athanQuitCleanupRegistered = false;

export function isAthanSchedulerRunning(): boolean {
  return athanSchedulerCleanup !== null;
}

export function stopAthanScheduler(): void {
  if (athanSchedulerCleanup) {
    const cleanup = athanSchedulerCleanup;
    athanSchedulerCleanup = null;
    cleanup();
  }
  if (miniWidgetWindow && !miniWidgetWindow.isDestroyed()) {
    miniWidgetWindow.close();
    miniWidgetWindow = null;
  }
}

export function startAthanScheduler(): void {
  if (athanSchedulerCleanup) return;
  const service = getAthanService();
  service.startScheduler(15_000);
  // KEY-740: the reminders below match whole minutes, so the full check (three days of prayer times and two settings
  // reads) runs once per new minute; snoozes are still checked every second.
  let lastMinute = -1;
  const checkOtherReminders = () => {
    try {
      notificationService.checkSnoozes();
      const minuteNow = Math.floor(Date.now() / 60_000);
      if (minuteNow === lastMinute) return;
      lastMinute = minuteNow;
      const state = service.getState();
      const now = new Date();
      const clock = prayerClock(now, state.coordinates.timezone);
      const minute = clock.hour * 60 + clock.minute;
      const lang = notificationLanguage();
      const timeFormat = state.settings.localization.timeFormat;
      for (const delta of [-1, 0, 1]) {
        const snapshot = delta === 0 ? state : buildPrayerStatusSnapshot(state.settings, new Date(now.getTime() + delta * 86_400_000));
        for (const entry of dhikrSchedule(snapshot.times, state.settings.dhikrReminders ?? DEFAULT_DHIKR_REMINDERS)) {
          if (entry.dayOffset !== -delta || entry.minute !== minute || !entry.reminder) continue;
          notificationService.publish({ key: entry.key, kind: 'dhikr', title: dhikrTitle(entry.reminder, lang), body: entry.reminder.prayer ? PRAYER_LABELS[entry.reminder.prayer][lang] : formatPrayerTimeLocalized(entry.reminder.time, timeFormat, lang), target: 'dashboard' });
        }
      }
      const rhythm = settingsRepository.get<StudyRhythm>(RHYTHM_SETTINGS_KEY, DEFAULT_STUDY_RHYTHM);
      const time = `${String(clock.hour).padStart(2, '0')}:${String(clock.minute).padStart(2, '0')}`;
      const displayTime = formatPrayerTimeLocalized(time, timeFormat, lang);
      if (rhythm?.enabled) {
        for (const kind of ['zikr', 'wird'] as const) {
          if (rhythm[kind] !== time) continue;
          notificationService.publish({ key: `${state.times.date}:rhythm:${kind}`, kind: kind === 'zikr' ? 'dhikr' : 'wird', title: kind === 'zikr' ? translations[lang].rhythmZikr : translations[lang].rhythmWird, body: displayTime, target: kind === 'wird' ? 'quran' : 'dashboard' });
        }
      }
      const weekly = settingsRepository.get<WeeklyRhythmConfig>(WEEKLY_RHYTHM_SETTINGS_KEY);
      if (weekly?.dailyReminderTime === time) notificationService.publish({ key: `${state.times.date}:study`, kind: 'study', title: translations[lang].todayDailyReminder, body: displayTime, target: 'planner' });
    } catch (error) { console.warn('[baglib:notifications] Schedule check failed', error); }
  };
  const otherTimer = setInterval(checkOtherReminders, 1000);
  otherTimer.unref();
  powerMonitor.on('resume', checkOtherReminders);

  const onResume = () => {
    try {
      service.checkReminders();
    } catch {}
  };
  powerMonitor.on('resume', onResume);

  athanSchedulerCleanup = () => {
    clearInterval(otherTimer);
    powerMonitor.removeListener('resume', checkOtherReminders);
    service.stopScheduler();
    powerMonitor.removeListener('resume', onResume);
  };

  if (!athanQuitCleanupRegistered) {
    athanQuitCleanupRegistered = true;
    confirmedQuitCleanup.register(() => stopAthanScheduler());
  }
}

export function registerAthanIpc(): void {
  setPrayerTimesProvider(() => getAthanService().getState().times);
  ipcMain.handle('athan:choose-recording', async event => {
    const result = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: await pageWord(event, 'dialogFilterAudio'), extensions: ['mp3', 'wav', 'ogg', 'm4a'] }] });
    if (result.canceled || !result.filePaths[0]) return null;
    const service = getAthanService();
    return service.updateSettings({ audio: { ...service.getSettings().audio, enabled: true, muted: false, soundPreset: 'custom', customAudioPath: `baglib-asset://${encodeURI(result.filePaths[0].replace(/\\/g, '/')).replace(/#/g, '%23').replace(/\?/g, '%3F')}` } });
  });
  // KEY-465: on-demand athan recordings (praytimes.org), kept in userData, never in the installer.
  let recordings: AthanRecordingStore | null = null;
  const store = () => (recordings ??= new AthanRecordingStore(path.join(app.getPath('userData'), 'athan-recordings')));
  ipcMain.handle('athan:recordings-list', () => store().list());
  ipcMain.handle('athan:recording-download', async (event, id: string) => {
    try {
      let last = 0;
      const recording = await store().download(String(id), (received, total) => {
        const now = Date.now();
        if (now - last < 200 && received < total) return;
        last = now;
        if (!event.sender.isDestroyed()) event.sender.send('athan:recording-progress', { id, received, total });
      });
      return { ok: true, recording };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });
  ipcMain.handle('athan:recording-cancel', (_event, id: string) => store().cancel(String(id)));
  ipcMain.handle('athan:recording-use', (_event, id: string) => {
    const item = store().list().find(entry => entry.id === id);
    if (!item?.downloaded || !item.url) throw new Error('not-downloaded');
    const service = getAthanService();
    return service.updateSettings({ audio: { ...service.getSettings().audio, enabled: true, muted: false, soundPreset: 'downloaded', downloadedRecordingId: item.id, downloadedAudioPath: item.url } });
  });
  ipcMain.handle('athan:recording-delete', (_event, id: string) => {
    const service = getAthanService();
    const list = store().remove(String(id));
    const audio = service.getSettings().audio;
    // Deleting the recording in use falls back to the Madinah recording that ships with BagLib.
    const state = audio.soundPreset === 'downloaded' && audio.downloadedRecordingId === id
      ? service.updateSettings({ audio: { ...audio, soundPreset: 'madinah-recorded', downloadedRecordingId: undefined, downloadedAudioPath: undefined } })
      : service.getState();
    return { recordings: list, state };
  });
  ipcMain.handle('athan:get-state', () => {
    return getAthanService().getState();
  });

  ipcMain.handle('athan:update-settings', (_event, partial: Partial<AthanSettings>) => {
    return getAthanService().updateSettings(partial || {});
  });

  ipcMain.handle('athan:detect-auto-location', async () => {
    return getAthanService().detectAutoLocation({ save: false });
  });

  ipcMain.handle('athan:sync-mawaqit', async (_event, mosqueIdOrSlug?: string) => {
    return getAthanService().syncMawaqit(mosqueIdOrSlug);
  });

  ipcMain.handle(
    'athan:trigger-test-alert',
    (_event, prayer?: PrayerName, type?: 'athan' | 'pre-reminder') => {
      return getAthanService().triggerTestAlert(prayer, type);
    }
  );

  ipcMain.handle('athan:toggle-mini-widget', async () => {
    if (miniWidgetWindow && !miniWidgetWindow.isDestroyed()) {
      miniWidgetWindow.close();
      miniWidgetWindow = null;
      return { open: false };
    }

    const size = { width: 340, height: 220 };
    const saved = placeOnScreen(settingsRepository.get<{ x: number; y: number }>(COMPANION_POSITION_KEY), size, screen.getAllDisplays().map(display => display.workArea));
    miniWidgetWindow = new BrowserWindow({
      ...size,
      ...(saved ?? {}),
      frame: false,
      resizable: false,
      alwaysOnTop: true,
      skipTaskbar: false,
      transparent: false,
      webPreferences: {
        preload: path.join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    keepOwnPages(miniWidgetWindow.webContents);
    // The page marks its surface as a drag area; remember where it ends up.
    let moveTimer: NodeJS.Timeout | null = null;
    miniWidgetWindow.on('moved', () => {
      if (moveTimer) clearTimeout(moveTimer);
      moveTimer = setTimeout(() => {
        if (!miniWidgetWindow || miniWidgetWindow.isDestroyed()) return;
        const [x, y] = miniWidgetWindow.getPosition();
        try { settingsRepository.set(COMPANION_POSITION_KEY, { x, y }); } catch { /* position is a convenience */ }
      }, 300);
    });

    miniWidgetWindow.on('closed', () => {
      miniWidgetWindow = null;
    });

    const isDev = !app.isPackaged;
    const url = isDev ? 'http://localhost:3000/?widget=companion' : 'app://-/?widget=companion';
    try {
      await miniWidgetWindow.loadURL(url);
    } catch (err) {
      console.warn('[baglib:athan-ipc] Mini-widget loadURL warning:', err);
    }

    return { open: true };
  });
}
