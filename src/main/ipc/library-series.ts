import { ipcMain } from 'electron';
import { getDatabase } from '../database/connection';
import { LibrarySeriesRepository } from '../database/repositories/library-series.repository';

/** Series of the library (KEY-529). The repository checks what it is given. */
export function registerLibrarySeriesIpc(): void {
  const series = () => new LibrarySeriesRepository(getDatabase());
  ipcMain.handle('library-series:list', () => series().list());
  ipcMain.handle('library-series:create', (_event, name: unknown, workIds: unknown, id: unknown) => series().create(name, workIds ?? [], id));
  ipcMain.handle('library-series:rename', (_event, id: unknown, name: unknown) => series().rename(id, name));
  ipcMain.handle('library-series:remove', (_event, id: unknown) => series().remove(id));
  ipcMain.handle('library-series:add', (_event, id: unknown, workIds: unknown) => series().add(id, workIds));
  ipcMain.handle('library-series:take', (_event, id: unknown, workId: unknown) => series().take(id, workId));
  ipcMain.handle('library-series:reorder', (_event, id: unknown, workIds: unknown) => series().reorder(id, workIds));
}
