/**
 * KEY-836: how a source is named while a note's own text is written: by a link of BagLib's own (`[[quran:hafs:1:2|…]]`), so
 * the note is found from the ayah, the hadith or the book. An export for other apps has an ordinary link instead.
 */
let noteText = false;
export async function asNoteText<T>(write: () => Promise<T>): Promise<T> { noteText = true; try { return await write(); } finally { noteText = false; } }
export const writingNoteText = () => noteText;
export const noteLink = (url: string, title: string) => `[[${url}|${(title || url).replace(/[[\]|\r\n]/gu, ' ').trim()}]]`;
