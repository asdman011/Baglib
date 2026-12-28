/**
 * KEY-885: many Arabic fonts draw two or three letters as one sign («في», «هي», «لم»). pdf.js 4 takes such a sign apart
 * and then turns it round together with the rest of the line, which it holds in the order it is drawn, so «العالمين» was read
 * as «العاملني». Older versions turned the letters of the sign first; that step is put back here when the reader's files are
 * made, and node_modules is left as it is.
 */
const MARK = '/* baglib-letter-order 1 */';
const SIGN = 'const glyphUnicode = glyph.unicode;\n        if (saveLastChar(glyphUnicode)) {';
const NORMALIZE = 'function normalizeUnicode(str) {';

function withLetterOrder(source) {
  const text = source.replace(/\r\n/g, '\n');
  for (const part of [SIGN, NORMALIZE]) if (text.split(part).length !== 2) throw new Error(`[baglib] pdf.js has changed; the order of Arabic letters cannot be kept: ${part.split('\n')[0]}`);
  return text
    .replace(SIGN, () => SIGN.replace('glyph.unicode', 'baglibDrawnOrder(glyph.unicode)'))
    .replace(NORMALIZE, () => `function baglibDrawnOrder(sign) {
  if (sign.length === 1 && sign < "\\ufb1d") return sign;
  const letters = normalizeUnicode(sign);
  return letters.length > 1 && /[\\u0590-\\u08ff\\ufb1d-\\ufdff\\ufe70-\\ufefc]/.test(letters) ? [...letters].reverse().join("") : sign;
}
${NORMALIZE}`);
}

module.exports = { withLetterOrder, MARK };
