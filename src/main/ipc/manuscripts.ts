import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import { getDatabase } from '../database/connection';
import { ManuscriptRepository } from '../database/repositories/manuscript.repository';
import { registerManuscriptExportIpc } from './manuscript-export';
import { getVoiceNotesService } from './transcription';

function extractVoiceIdsFromSnapshot(snapshot: string): string[] {
  const ids = new Set<string>();
  const re = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/giu;
  try {
    const parsed = JSON.parse(snapshot) as unknown;
    const walk = (node: unknown) => {
      if (!node || typeof node !== 'object') return;
      const obj = node as Record<string, unknown>;
      if (obj.flavour === 'baglib:voice-note' && obj.props && typeof obj.props === 'object') {
        const vid = (obj.props as Record<string, unknown>).voiceId;
        if (typeof vid === 'string' && re.test(vid)) ids.add(vid.toLowerCase());
      }
      if (Array.isArray(obj.children)) obj.children.forEach(walk);
    };
    walk((parsed as Record<string, unknown>).blocks);
  } catch {
    // Ignore parse failure; repository.save validates snapshot.
  }
  return [...ids];
}

function repository(event: IpcMainInvokeEvent): ManuscriptRepository {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame) throw new Error('invalid-request');
  const url = new URL(frame.url);
  if (url.username || url.password || !(url.protocol === 'app:' && url.hostname === '-' || url.protocol === 'file:' && !url.hostname || url.origin === 'http://localhost:3000' || url.origin === 'http://127.0.0.1:3000')) throw new Error('invalid-request');
  return new ManuscriptRepository(getDatabase());
}
/**
 * KEY-598: Read-only manuscript and export channels that stay on even when the
 * `researchEditor` add-on is turned off. Editing, creating, saving, trashing,
 * and importing channels stay guarded behind the add-on switch.
 */
export const MANUSCRIPT_READ_ONLY_CHANNELS = [
  'manuscripts:list',
  'manuscripts:documents',
  'manuscripts:document',
  'manuscripts:export',
] as const;

export function registerManuscriptIpc(): void {
  ipcMain.handle('manuscripts:updateSettings', (event, id, settings) => repository(event).updateSettings(id, settings));
  ipcMain.handle('manuscripts:list', (event, trashed) => repository(event).list(trashed === true));
  ipcMain.handle('manuscripts:create', (event, title, kind) => repository(event).create(title, kind));
  ipcMain.handle('manuscripts:rename', (event, id, title) => repository(event).rename(id, title));
  ipcMain.handle('manuscripts:trash', (event, id) => {
    const repo = repository(event);
    // Recordings stay: the manuscript can be restored.
    repo.trash(id);
  });
  ipcMain.handle('manuscripts:restore', (event, id) => repository(event).restore(id));
  ipcMain.handle('manuscripts:documents', (event, id, trashed) => repository(event).documents(id, trashed === true));
  ipcMain.handle('manuscripts:document', (event, id) => repository(event).document(id));
  ipcMain.handle('manuscripts:createDocument', (event, id, title, parentId) => repository(event).createDocument(id, title, parentId));
  ipcMain.handle('manuscripts:renameDocument', (event, id, title) => repository(event).renameDocument(id, title));
  ipcMain.handle('manuscripts:moveDocument', (event, id, parentId, position) => repository(event).moveDocument(id, parentId, position));
  ipcMain.handle('manuscripts:trashDocument', (event, id) => {
    repository(event).trashDocument(id);
  });
  ipcMain.handle('manuscripts:restoreDocument', (event, id) => repository(event).restoreDocument(id));
  ipcMain.handle('manuscripts:save', (event, input) => {
    const saved = repository(event).save(input);
    const voiceIds = extractVoiceIdsFromSnapshot(saved.snapshot);
    const ownerRef = `manuscript:${saved.id}`;
    void getVoiceNotesService()
      .attachOwner(voiceIds, ownerRef)
      .then(() => getVoiceNotesService().cleanupRemovedForOwner(ownerRef, voiceIds))
      .catch(() => {});
    return saved;
  });
  ipcMain.handle('manuscripts:checkpoint', (event, id) => repository(event).checkpoint(id));
  ipcMain.handle('manuscripts:history', (event, id) => repository(event).history(id));
  ipcMain.handle('manuscripts:restoreVersion', (event, id, revision) => repository(event).restoreVersion(id, revision));
  ipcMain.handle('manuscripts:search', (event, query, id) => repository(event).search(query, id));
  ipcMain.handle('manuscripts:backlinks', (event, target) => repository(event).backlinks(target));
  ipcMain.handle('manuscripts:links', (event, id) => repository(event).links(id));
  registerManuscriptExportIpc();
}
