import { ipcMain, net, type IpcMainInvokeEvent } from 'electron';
import { settingsRepository } from '../database/repositories/settings.repository';
import { QuranOnlineFailure, QuranOnlineService } from '../services/quran/quran-online';
import { QURAN_ONLINE_SETTING, type QuranOnlineResult } from '../../shared/quran-online';

const enabled = () => settingsRepository.get(QURAN_ONLINE_SETTING) === true;
/** KEY-489: one client for the reader and the assistant. The switch is checked here, on every request. */
export const quranOnline = new QuranOnlineService((url, init) => net.fetch(url, init), enabled);

const authorize = (event: IpcMainInvokeEvent) => {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame) throw new QuranOnlineFailure('invalid-request');
  const url = new URL(frame.url);
  if (url.username || url.password || !(url.protocol === 'app:' && url.hostname === '-' || url.protocol === 'file:' && !url.hostname || url.origin === 'http://localhost:3000')) throw new QuranOnlineFailure('invalid-request');
};

export function registerQuranOnlineIpc(): void {
  const handle = <Input, Value>(channel: string, action: (input: Input) => Promise<Value> | Value) => {
    ipcMain.handle(channel, async (event, input: Input): Promise<QuranOnlineResult<Value>> => {
      try {
        authorize(event);
        return { ok: true, data: await action(input) };
      } catch (error) {
        return { ok: false, error: error instanceof QuranOnlineFailure ? error.code : 'failed' };
      }
    });
  };
  handle('quran-online:state', enabled);
  handle('quran-online:set-enabled', (value: unknown) => {
    if (typeof value !== 'boolean') throw new QuranOnlineFailure('invalid-request');
    settingsRepository.set(QURAN_ONLINE_SETTING, value);
    if (!value) quranOnline.forget();
    return value;
  });
  handle('quran-online:editions', (kind: Parameters<QuranOnlineService['editions']>[0]) => quranOnline.editions(kind));
  handle('quran-online:text', (query: Parameters<QuranOnlineService['text']>[0]) => quranOnline.text(query));
  handle('quran-online:search', (query: Parameters<QuranOnlineService['search']>[0]) => quranOnline.search(query));
}
