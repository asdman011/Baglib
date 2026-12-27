import { replacePictures } from './note-pictures';

const RECORDING = /!?\[\[(?:[^:\s|[\]]{1,24}::)?voice:[0-9a-f-]{36}(?:\|[^\]\n]*)?\]\]/giu;

/** KEY-838: what a note has beside its words, for a line about it: how many recordings and pictures, and the words without them. */
export function noteMedia(content: string): { words: string; recordings: number; pictures: number } {
  let pictures = 0, recordings = 0;
  const words = replacePictures(content, picture => { pictures++; return picture.caption; }).replace(RECORDING, () => { recordings++; return ''; });
  return { words, recordings, pictures };
}
