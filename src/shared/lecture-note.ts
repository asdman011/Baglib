import { NOTE_PICTURE_SOURCE, pictureText } from './note-pictures';

/**
 * A note written beside a lecture is its moment, then its words (`[[media:<lecture>:<seconds>|…]]`, blank line, text).
 * Such a note can be edited in place: the words change and the rest stays exactly as it is. Any other note that names
 * the lecture (several moments, screenshots, a moment in the middle of a text) is edited in the notes editor.
 * A picture of the moment stands between the two (KEY-831) and belongs to the moment.
 */
export function lectureNoteParts(content: string, lectureId: string): { moment: string; words: string } | null {
  const link = `!?\\[\\[(?:[^:\\]|\\n]+::)?media:${lectureId}:[^\\]\\n]+\\]\\]`;
  const match = new RegExp(`^(${link}\\s*(?:${NOTE_PICTURE_SOURCE}\\s*)?)([\\s\\S]*)$`, 'u').exec(content);
  if (!match || new RegExp(link, 'u').test(match[4])) return null;
  return { moment: match[1], words: match[4] };
}

/** Notes from before KEY-831 name a picture of the lecture by its file, which only the lecture page could show. */
const FILED_SHOT = /^!\[\[(media:[0-9a-f-]{36}:(\d{1,6})):([0-9a-f-]{36})\|([^\]\n]*)\]\][ \t]*$/gmu;
export const filedShots = (content: string): string[] => [...content.matchAll(FILED_SHOT)].map(match => match[3]);
/** The same note with each such picture as a picture of the note, after its moment. One whose file is gone stays as it is. */
export function shotsAsPictures(content: string, kept: (shot: string) => { id: string; width: number; height: number } | undefined): string {
  return content.replace(FILED_SHOT, (raw: string, moment: string, seconds: string, shot: string, label: string) => {
    const picture = kept(shot);
    return picture ? `[[${moment}|${label}]]\n\n${pictureText({ ...picture, caption: /\d+:\d\d(?::\d\d)?$/u.exec(label)?.[0] ?? `${Math.floor(+seconds / 60)}:${String(+seconds % 60).padStart(2, '0')}` })}` : raw;
  });
}
