import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import { getDatabase } from '../database/connection';
import { ManuscriptRepository } from '../database/repositories/manuscript.repository';

function repository(event: IpcMainInvokeEvent): ManuscriptRepository {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame) throw new Error('invalid-request');
  const url = new URL(frame.url);
  if (url.username || url.password || !(url.protocol === 'app:' && url.hostname === '-' || url.protocol === 'file:' && !url.hostname || url.origin === 'http://localhost:3000' || url.origin === 'http://127.0.0.1:3000')) throw new Error('invalid-request');
  return new ManuscriptRepository(getDatabase());
}

/** What was written in the Notes Editor before it was removed (KEY-837): only read, so that Notes can bring it in. */
export const MANUSCRIPT_CHANNELS = ['manuscripts:list', 'manuscripts:documents'] as const;

export function registerManuscriptIpc(): void {
  ipcMain.handle('manuscripts:list', event => repository(event).list(false));
  ipcMain.handle('manuscripts:documents', (event, id: string) => repository(event).documents(id, false));
}
