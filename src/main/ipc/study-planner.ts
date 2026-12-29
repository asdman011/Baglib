import { keepOwnPages } from '../ipc-guard';
import { app, BrowserWindow, ipcMain, screen, type IpcMainInvokeEvent } from 'electron';
import { placeOnScreen } from '../services/window-position';
import fs from 'node:fs';
import path from 'node:path';
import { getDatabase } from '../database/connection';
import { StudyPlannerRepository } from '../database/repositories/study-planner.repository';
import { validateTask } from '../../shared/study-planner';
import { StudyInsightsService } from '../services/statistics/study-insights.service';
import { StudyProgressService } from '../services/statistics/study-progress.service';
import { readingTrackerService } from '../services/statistics/reading-tracker.service';
import { SqliteSettingsRepository } from '../database/repositories/settings.repository';
import { PlannerReminderScheduler } from '../services/planner-reminders';
import { notificationService, notificationLanguage } from './notifications';
import { translations } from '../../renderer/translations';
import { confirmedQuitCleanup } from '../services/quit-cleanup';
import { QuranWirdService } from '../services/quran-wird.service';
import { khatmahService } from '../services/quran/khatmah-reminders';
import { localDate } from '../../shared/khatmah';

function repository(event: IpcMainInvokeEvent): StudyPlannerRepository {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame) throw new Error('invalid-request');
  const url = new URL(frame.url);
  if (url.username || url.password || !(url.protocol === 'app:' && url.hostname === '-' || url.protocol === 'file:' && !url.hostname || url.origin === 'http://localhost:3000')) throw new Error('invalid-request');
  return new StudyPlannerRepository(getDatabase());
}

/** Reminders start once the database is migrated; a new profile has no planner tables before that. */
export function startPlannerReminders(): void {
  const reminderScheduler = new PlannerReminderScheduler(new StudyPlannerRepository(getDatabase()), notificationService,
    new SqliteSettingsRepository(getDatabase()), () => translations[notificationLanguage()].plannerReminderTitle);
  const checkReminders = () => {
    try {
      notificationService.checkSnoozes();
      reminderScheduler.check();
    } catch (error) { console.warn('[baglib:planner] Reminder check failed', error); }
  };
  checkReminders();
  const reminderTimer = setInterval(checkReminders, 15_000);
  confirmedQuitCleanup.register(() => clearInterval(reminderTimer));
}

export function registerStudyPlannerIpc(): void {
  const insights = (event: IpcMainInvokeEvent) => { repository(event); return new StudyInsightsService(getDatabase()); };
  ipcMain.handle('study-planner:lists', event => repository(event).lists());
  ipcMain.handle('study-planner:save-list', (event, input) => repository(event).saveList(input));
  ipcMain.handle('study-planner:remove-list', (event, id, expected) => repository(event).removeList(id, expected));
  ipcMain.handle('study-planner:rename-group', (event, name, nextName) => repository(event).renameGroup(name, nextName));
  ipcMain.handle('study-planner:list', event => repository(event).list());
  ipcMain.handle('study-planner:save', (event, input: unknown) => repository(event).save(validateTask(input)));
  ipcMain.handle('study-planner:remove', (event, id: string, expected: string) => repository(event).remove(id, expected));
  ipcMain.handle('study-planner:restore', (event, id: string) => repository(event).restore(id));
  // KEY-469: study-time log for the task timer.
  ipcMain.handle('study-planner:log-time', (event, input: { taskId: string | null; startedAt: string; endedAt: string }) => {
    const result = repository(event).logTime(input);
    for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send('study-planner:changed');
    return result;
  });
  ipcMain.handle('study-planner:time-totals', event => repository(event).timeTotals());
  // KEY-469: the keep-on-top planner mini window (tasks, and a timer for a task).
  let miniWindow: BrowserWindow | null = null;
  const MINI_POSITION_KEY = 'planner.mini.position.v1';
  ipcMain.handle('study-planner:toggle-mini', async event => {
    repository(event);
    if (miniWindow && !miniWindow.isDestroyed()) { miniWindow.close(); miniWindow = null; return { open: false }; }
    const settings = new SqliteSettingsRepository(getDatabase());
    const size = { width: 340, height: 460 };
    const saved = placeOnScreen(settings.get<{ x: number; y: number }>(MINI_POSITION_KEY), size, screen.getAllDisplays().map(display => display.workArea));
    miniWindow = new BrowserWindow({
      ...size, ...(saved ?? {}), minWidth: 280, minHeight: 240, frame: false, alwaysOnTop: true, skipTaskbar: false,
      webPreferences: { preload: path.join(__dirname, '../preload/index.js'), contextIsolation: true, nodeIntegration: false },
    });
    keepOwnPages(miniWindow.webContents);
    let moveTimer: NodeJS.Timeout | null = null;
    miniWindow.on('moved', () => {
      if (moveTimer) clearTimeout(moveTimer);
      moveTimer = setTimeout(() => { if (miniWindow && !miniWindow.isDestroyed()) { const [x, y] = miniWindow.getPosition(); try { settings.set(MINI_POSITION_KEY, { x, y }); } catch { /* convenience */ } } }, 300);
    });
    miniWindow.on('closed', () => { miniWindow = null; });
    const url = app.isPackaged ? 'app://-/?widget=planner' : 'http://localhost:3000/?widget=planner';
    await miniWindow.loadURL(url).catch(error => console.warn('[baglib:planner] mini window', error));
    return { open: true };
  });
  ipcMain.handle('study-planner:summary', event => insights(event).summary());
  ipcMain.handle('study-planner:preferences', event => insights(event).preferences());
  ipcMain.handle('study-planner:save-preferences', (event, input: unknown) => insights(event).savePreferences(input));
  ipcMain.handle('study-planner:words', (event, bookId?: string) => insights(event).words(bookId));
  ipcMain.handle('study-planner:rhythm-activity', (event, days?: unknown) => {
    return insights(event).rhythmDailyActivity(typeof days === 'number' && days > 0 && days <= 60 ? days : 14);
  });
  ipcMain.handle('study-planner:pause', (event, paused: unknown) => {
    repository(event);
    if (typeof paused !== 'boolean') throw new Error('invalid-request');
    readingTrackerService.setPaused(paused);
  });
  const progressService = (event: IpcMainInvokeEvent) => {
    repository(event);
    return new StudyProgressService(getDatabase());
  };
  ipcMain.handle('study-planner:progress-targets', event => progressService(event).listTargets());
  ipcMain.handle('study-planner:progress-summary', (event, targetKind: unknown, targetId: unknown) => {
    if (targetKind !== 'pathway' && targetKind !== 'book') throw new Error('invalid-request');
    if (typeof targetId !== 'string' || !targetId) throw new Error('invalid-request');
    return progressService(event).getProgress(targetKind, targetId);
  });
  const wirdService = (event: IpcMainInvokeEvent) => {
    repository(event);
    const db = getDatabase();
    let quranDir = path.join(app.getPath('userData'), 'quran');
    try {
      const locFile = path.join(app.getPath('userData'), 'quran-location.json');
      if (fs.existsSync(locFile)) {
        const config = JSON.parse(fs.readFileSync(locFile, 'utf8'));
        if (typeof config.directory === 'string' && path.isAbsolute(config.directory)) {
          quranDir = config.directory;
        }
      }
    } catch {}
    return new QuranWirdService({
      settingsRepo: new SqliteSettingsRepository(db),
      plannerRepo: new StudyPlannerRepository(db),
      quranDirectory: quranDir,
      khatmah: khatmahService,
    });
  };
  ipcMain.handle('study-planner:wird-get-config', event => wirdService(event).currentConfig(localDate()));
  ipcMain.handle('study-planner:wird-save-config', (event, input: unknown) => wirdService(event).saveConfig(input));
  ipcMain.handle('study-planner:wird-sync-today', (event, todayStr: unknown) => {
    if (typeof todayStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(todayStr)) throw new Error('invalid-request');
    // A page-based wird without an installed mushaf layout is an expected state, not a failure: report "nothing to
    // show" instead of an IPC error (the Today panel treats null as no wird step).
    return wirdService(event).syncTodayWird(todayStr).catch((error: unknown) => {
      if (error && typeof error === 'object' && (error as { error?: unknown }).error === 'missing-layout') return null;
      throw error;
    });
  });
  ipcMain.handle('study-planner:wird-complete', (event, todayStr: unknown, taskId?: unknown) => {
    if (typeof todayStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(todayStr)) throw new Error('invalid-request');
    return wirdService(event).completeWird(todayStr, typeof taskId === 'string' ? taskId : undefined);
  });
  ipcMain.handle('study-planner:wird-has-layout', (event, profile: unknown) => {
    if (profile !== 'hafs' && profile !== 'warsh') throw new Error('invalid-request');
    return wirdService(event).hasLayout(profile);
  });
}
