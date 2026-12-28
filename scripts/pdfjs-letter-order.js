/**
 * The two steps BagLib adds to pdf.js so that Arabic is read as it is written. They are put in when the reader's files are
 * made, and node_modules is left as it is.
 *
 * KEY-885: many Arabic fonts draw two or three letters as one sign («في», «هي», «لم»). pdf.js 4 takes such a sign apart
 * and then turns it round together with the rest of the line, which it holds in the order it is drawn, so «العالمين» was read
 * as «العاملني». Older versions turned the letters of the sign first; that step is put back here.
 *
 * KEY-908: a letter with its vowel marks, or one drawn as a shape and its dots, is several signs, and the signs alone have no
 * name or stand at heights of their own. Browsers write beside them what they say (/ActualText); pdf.js does not read it.
 * Here such a group is one piece of text: what it says, at the place of its last sign, which is the letter itself (the marks and
 * dots are drawn before it). A program that writes this also writes every space, so a small gap in such a page is none.
 */
const MARK = '/* baglib-letter-order 2 */';
const SIGN = 'const glyphUnicode = glyph.unicode;\n        if (saveLastChar(glyphUnicode)) {';
const NORMALIZE = 'function normalizeUnicode(str) {';
const BUILD = '      extraSpacing\n    }) {\n      const font = textState.font;\n';
const GAP = '    function addFakeSpaces(width, transf, textOrientation) {\n';
const EOL = '    function appendEOL() {\n';
const BEGIN = 'case OPS.beginMarkedContent:\n            flushTextContentItem();\n';
const BEGIN_PROPS = 'case OPS.beginMarkedContentProps:\n            flushTextContentItem();\n';
const END = 'case OPS.endMarkedContent:\n            flushTextContentItem();\n';

const ORDER = `function baglibDrawnOrder(sign) {
  if (sign.length === 1 && sign < "\\ufb1d") return sign;
  const letters = normalizeUnicode(sign);
  return letters.length > 1 && /[\\u0590-\\u08ff\\ufb1d-\\ufdff\\ufe70-\\ufefc]/.test(letters) ? [...letters].reverse().join("") : sign;
}
`;

// Only a few Arabic letters at a time: other programs write whole lines there, which have no single place on the page.
const SPOKEN = `    let baglibDepth = 0, baglibGroup = null, baglibNamed = false;
    function baglibOpen(props) {
      baglibDepth++;
      if (baglibGroup || !(props instanceof Dict)) return;
      const actual = props.get("ActualText");
      if (typeof actual !== "string" || actual.length > 40) return;
      const text = stringToPDFString(actual);
      if (/^[\\u0600-\\u08ff\\ufb50-\\ufdff\\ufe70-\\ufefc\\u200c\\u200d]{1,12}$/.test(text)) baglibGroup = { text, depth: baglibDepth, signs: [] };
      if (baglibGroup) baglibNamed = true;
    }
    function baglibDraw(chars, extraSpacing) {
      const font = textState.font, scale = textState.fontMatrix[0] * textState.fontSize;
      if (!chars) {
        textState.translateTextMatrix((textState.charSpacing + extraSpacing) * textState.textHScale, 0);
        return;
      }
      const glyphs = font.charsToGlyphs(chars);
      glyphs.forEach((glyph, at) => {
        const width = glyph.width * scale * textState.textHScale, from = getCurrentTextTransform();
        ensureTextContentItem();
        textContentItem.initialized = false;
        textState.translateTextMatrix(width, 0);
        if (width || !baglibGroup.signs.length) baglibGroup.signs.push({ from, to: getCurrentTextTransform(), height: textContentItem.height, fontName: textContentItem.fontName });
        const spacing = textState.charSpacing + (at + 1 === glyphs.length ? extraSpacing : 0);
        if (spacing) textState.translateTextMatrix(spacing * textState.textHScale, 0);
      });
    }
    function baglibClose() {
      const group = baglibGroup;
      if (group && group.depth === baglibDepth) {
        baglibGroup = null;
        const sign = group.signs.at(-1), level = sign && !sign.from[1] && !sign.from[2];
        // Several letters on one line are one piece from the first to the last; marks and dots stand at heights of their own.
        const row = level ? group.signs.filter(other => Math.abs(other.from[5] - sign.from[5]) < 0.01) : [sign];
        const first = sign && row.reduce((a, b) => b.from[4] < a.from[4] ? b : a), end = sign && row.reduce((a, b) => b.to[4] > a.to[4] ? b : a);
        if (sign && first.from[4] >= viewBox[0] && first.from[4] <= viewBox[2] && first.from[5] >= viewBox[1] && first.from[5] <= viewBox[3]) {
          const { from, height, fontName } = first, { to } = end, last = textContentItem.prevTransform;
          const apart = (a, b) => level ? Math.abs(a[4] - b[4]) : Math.hypot(a[4] - b[4], a[5] - b[5]);
          if (last && shouldAddWhitepsace()) pushWhitespace({ width: apart(from, last), transform: last, fontName });
          textContent.items.push({ str: group.text, dir: "rtl", width: apart(to, from), height, transform: from, fontName, hasEOL: false });
          textContentItem.prevTransform = to;
          resetLastChars();
          saveLastChar(group.text);
        }
      }
      if (baglibDepth > 0) baglibDepth--;
    }
`;

function withLetterOrder(source) {
  const text = source.replace(/\r\n/g, '\n');
  for (const part of [SIGN, NORMALIZE, BUILD, GAP, EOL, BEGIN, BEGIN_PROPS, END]) if (text.split(part).length !== 2) throw new Error(`[baglib] pdf.js has changed; the order of Arabic letters cannot be kept: ${part.split('\n')[0]}`);
  return text
    .replace(SIGN, () => SIGN.replace('glyph.unicode', 'baglibDrawnOrder(glyph.unicode)'))
    .replace(NORMALIZE, () => ORDER + NORMALIZE)
    .replace(BUILD, () => `${BUILD}      if (baglibGroup && !font.vertical) return baglibDraw(chars, extraSpacing);\n`)
    .replace(GAP, () => `${GAP}      if (baglibNamed && !textContentItem.vertical && !shouldAddWhitepsace() && Math.abs(width) < textState.fontSize * 0.25) {
        if (textContentItem.initialized) textContentItem.width += width;
        return true;
      }
`)
    .replace(EOL, () => SPOKEN + EOL)
    .replace(BEGIN, () => `${BEGIN}            baglibOpen(null);\n`)
    .replace(BEGIN_PROPS, () => `${BEGIN_PROPS}            baglibOpen(args[1]);\n`)
    .replace(END, () => `${END}            baglibClose();\n`);
}

module.exports = { withLetterOrder, MARK };
