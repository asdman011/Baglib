/**
 * A note written beside a lecture is its moment, then its words (`[[media:<lecture>:<seconds>|…]]`, blank line, text).
 * Such a note can be edited in place: the words change and the rest stays exactly as it is. Any other note that names
 * the lecture (several moments, screenshots, a moment in the middle of a text) is edited in the notes editor.
 */
export function lectureNoteParts(content: string, lectureId: string): { moment: string; words: string } | null {
  const link = `!?\\[\\[(?:[^:\\]|\\n]+::)?media:${lectureId}:[^\\]\\n]+\\]\\]`;
  const match = new RegExp(`^(${link}\\s*)([\\s\\S]*)$`, 'u').exec(content);
  if (!match || new RegExp(link, 'u').test(match[2])) return null;
  return { moment: match[1], words: match[2] };
}
