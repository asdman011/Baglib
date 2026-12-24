/**
 * The drawn Mushaf and the text of the Quran part an ayah into words differently: the drawing has "wa" and each pause sign by
 * themselves. Their letters are the same, so a drawn word belongs to the word of the text that holds its letters. Meanings,
 * notes on a word and the word being recited all go by the words of the text.
 */
const plain = (text: string) => text.normalize('NFC').replace(/[^\p{L}]/gu, '').replace(/[ۥۦـ]/gu, '').replace(/[أإآٱ]/gu, 'ا');
const letters = (text: string) => plain(text).length;

export function alignWords(drawn: readonly { index: number; text: string }[], words: readonly { position: number; text: string }[]): Map<number, number> {
  const places = new Map<number, number>();
  if (!words.length) return places;
  const ends: number[] = [];
  let total = 0;
  for (const word of words) ends.push(total += letters(word.text));
  const all = drawn.reduce((sum, word) => sum + letters(word.text), 0);
  // Where the two spellings differ by a letter or so, the rest of the ayah still falls in its place.
  const scale = all ? total / all : 1;
  let passed = 0, last = 0;
  for (const word of drawn) {
    const count = letters(word.text);
    // A sign without letters stands over the word before it.
    if (count) {
      const middle = (passed + count / 2) * scale, at = ends.findIndex(end => middle < end);
      last = at < 0 ? words.length - 1 : at;
      // One letter by itself begins a word, so a word near by that begins with it is the one.
      if (count === 1 && plain(words[last].text)[0] !== plain(word.text) && middle > ends[last] - 1.6 && words[last + 1] && plain(words[last + 1].text)[0] === plain(word.text)) last++;
    }
    places.set(word.index, words[last].position);
    passed += count;
  }
  return places;
}
