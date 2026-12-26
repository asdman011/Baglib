import { SHOT_PICTURE } from '../../shared/note-pictures';
import type { ResearchEditorBlob } from '../../shared/research-editor';
import { localAssetUrl } from '../utils/file-path-helper';

/** KEY-836: a picture taken from a lecture before KEY-831, when it was a file in a folder of its own; undefined for another picture. */
export async function lectureShotFile(id: string): Promise<ResearchEditorBlob | null | undefined> {
  const shot = SHOT_PICTURE.exec(id)?.[3];
  if (!shot) return undefined;
  const directory = await window.electronAPI.lectures.shotsDirectory();
  const answer = await fetch(localAssetUrl(`${directory}/${shot}.png`));
  if (!answer.ok) return null;
  return { type: 'image/png', bytes: new Uint8Array(await answer.arrayBuffer()) };
}
