/**
 * Turns one page of a Shamela book into the paragraphs, headings and notes Shamela 4 itself shows (KEY-495). The rules were
 * read from the program (adjust, superscript and adjustPageContent of its textmanager module) and checked on its screen.
 * Words are never changed; only Shamela's own marks are.
 */

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/gu;
const escape = (text: string): string => text.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;');
export const escapeText = (text: string): string => escape(text.replace(CONTROL, ''));
export const arabicDigits = (text: string): string => text.replace(/\d/gu, digit => '٠١٢٣٤٥٦٧٨٩'[Number(digit)]);

/** As Shamela's contents list spells them out, where a small font would not show the sign. */
const SIGNS: Record<string, string> = {
  'ﷺ': 'صلى الله عليه وسلم', 'ﷻ': 'جل جلاله', '﷽': 'بسم الله الرحمن الرحيم', '﷾': 'سبحانه وتعالى', '﷿': 'عز وجل', '﵀': 'رحمه الله', '﵁': 'رضي الله عنه', '﵂': 'رضي الله عنها',
  '﵃': 'رضي الله عنهم', '﵄': 'رضي الله عنهما', '﵅': 'رضي الله عنهن', '﵇': 'عليه السلام', '﵈': 'عليهم السلام', '﵉': 'عليهما السلام', '﵊': 'عليه الصلاة والسلام', '﵌': 'صلى الله عليه وآله وسلم',
  '﵍': 'عليها السلام', '﵎': 'تبارك وتعالى', '﵏': 'رحمهم الله',
};
export const spellSigns = (text: string): string => text.replace(/[ﷺﷻ﷽﷾﷿﵀-﵏]/gu, sign => SIGNS[sign] ?? sign);

/** The newer signs are in few fonts, BagLib's reading font among those without them: they are written out, with room around them. */
const spellNewSigns = (text: string): string => text.replace(/ ?([\uFD40-\uFD4F]) ?/gu, (whole, sign: string) => SIGNS[sign] ? ` ${SIGNS[sign]} ` : whole).replace(/ (?=[.،؛:)\]»﴾])/gu, (space, at: number, all: string) => Object.values(SIGNS).some(words => all.slice(0, at).endsWith(words)) ? '' : space);

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", nbsp: ' ' };
const unescape = (text: string): string => text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,6}));/giu, (whole, decimal?: string, hex?: string, name?: string) => {
  if (name) return ENTITIES[name.toLowerCase()] ?? whole;
  const code = decimal ? Number(decimal) : parseInt(hex!, 16);
  return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : '';
});

/** Invisible marks Shamela drops, its comma and its ellipsis, and the page numbers of another edition inside the text. */
const tidy = (text: string): string => spellNewSigns(text)
  .replace(/(?!۝)[\u0001-\u0008\u001e\u001f\p{Cf}]/gu, '')
  .replace(/,/gu, '،')
  .replace(/(^|[^.])\.\.\.(?=$|[^.])/gu, '$1…')
  .replace(/⦗([\d٠-٩]+)⦘/gu, '⦗ص: $1⦘');

// Between these a note's number is raised, as Shamela raises it.
const UP = '\u0001', DOWN = '\u0002';
const notes = (line: string): string => line
  .replace(/¬ \(¬/gu, ' (¬')
  .replace(/(?<!^) *([[(]¬[*\d٠-٩]+[\])])/gu, `${UP}$1${DOWN}`)
  .replace(/¬/gu, '');

const TAG = /<\/?\s*[A-Za-z][^<>]*>/gu;
const RULE = /^(?:ـ+|={3,}|_{3,})$/u;
const raise = (html: string): string => html.replaceAll(UP, '<sup>').replaceAll(DOWN, '</sup>');

interface Open { heading: boolean }

/** One line of a page. A line that is nothing but headings becomes one; a heading inside a line is only made bold. */
function paragraph(line: string, shorts: Readonly<Record<string, string>>, open: Open, anchors: number[]): string {
  let html = '', outside = '', inside = '', at = 0;
  let here = open.heading;
  if (here) html += '<b>';
  const add = (text: string) => {
    if (!text) return;
    if (here) inside += text; else outside += text;
    html += raise(escapeText2(text));
  };
  for (const match of line.matchAll(TAG)) {
    add(line.slice(at, match.index));
    at = match.index + match[0].length;
    const tag = match[0];
    const short = /^<s(\d+)>$/u.exec(tag);
    if (short) { const name = shorts[short[1]] ?? ''; if (name) { html += `<b>${escapeText(name)}</b>`; inside += name; } continue; }
    if (/^<span\b[^>]*(?:data-type=["']?title|class=["']title["'])/u.test(tag)) {
      const id = /\bid=["']?toc-(\d+)/u.exec(tag)?.[1];
      if (here) html += '</b>';
      if (id) anchors.push(Number(id));
      html += `<b${id ? ` id="toc-${id}"` : ''}>`;
      here = true;
    } else if (/^<\/span/u.test(tag) && here) { html += '</b>'; here = false; }
  }
  add(line.slice(at));
  if (here) html += '</b>';
  open.heading = here;
  const body = html.replace(/<b><\/b>/gu, '').trim();
  if (!(outside + inside).trim() && !/ id="/u.test(body)) return '';
  const alone = inside.trim() !== '' && !/[\p{L}\p{N}]/u.test(outside.replace(new RegExp(`${UP}[^${DOWN}]*${DOWN}`, 'gu'), ''));
  return alone ? `<h3>${body}</h3>` : `<p>${body}</p>`;
}
// The raised marks are control characters, which plain escaping would drop.
const escapeText2 = (text: string): string => escape(text.replace(/[\u0000\u0003-\u0008\u000b\u000c\u000e-\u001f￾￿]/gu, ''));

function paragraphs(text: string, shorts: Readonly<Record<string, string>>, anchors: number[]): string[] {
  const open: Open = { heading: false };
  const out: string[] = [];
  for (const raw of text.split(/\r\n?|\n/gu)) {
    // The text of marks that were written as text ("&lt;/ToRem&gt;") is hidden by Shamela as well; Arabic in <> is not a mark.
    const line = notes(tidyLine(unescape(raw))).trim();
    if (!line) continue;
    if (RULE.test(line)) { if (out.length && out[out.length - 1] !== '<hr/>') out.push('<hr/>'); continue; }
    const html = paragraph(line, shorts, open, anchors);
    if (html) out.push(html);
  }
  while (out[out.length - 1] === '<hr/>') out.pop();
  return out;
}
/** `tidy` outside the marks only: their attributes are not text. */
function tidyLine(line: string): string {
  let out = '', at = 0;
  for (const match of line.matchAll(TAG)) { out += tidy(line.slice(at, match.index)) + match[0]; at = match.index + match[0].length; }
  return out + tidy(line.slice(at));
}

/** Notes are smaller, in any reader, with or without the file's own style. */
const small = (html: string): string => html.replace(/^<p>([\s\S]*)<\/p>$/u, '<p><small>$1</small></p>');

export interface RenderedPage { html: string; anchors: number[] }

/** A page as Shamela stores it: the body, its notes, and the names of the note groups of this book. */
export function renderPage(body: string, foot: string, shorts: Readonly<Record<string, string>> = {}): RenderedPage {
  const anchors: number[] = [];
  const main = paragraphs(body, shorts, anchors);
  const below = paragraphs(foot, shorts, anchors);
  // With no body the notes are the page, as Shamela shows it.
  const html = main.length && below.length ? [...main, '<hr/>', '<div class="notes">', ...below.map(small), '</div>'] : [...main, ...below];
  return { html: html.join('\n'), anchors };
}

/** Where the dataset puts a heading; it does not say where the heading ends, so no text is set apart as one. */
export const DATASET_HEADING = /[‌‍]+(?: [‌‍]+)+/gu;

/**
 * A page of the flattened dataset. It turned the digits into Latin ones, numbered the notes itself and dropped the printed
 * numbers after the first; both are put back where the page shows it is right. Lost paragraph breaks cannot be.
 */
export function renderFlatPage(text: string, foot: string | null, heading: (first: string) => string | null): string {
  const out: string[] = [];
  const parts = text.split(DATASET_HEADING);
  const body = arabicDigits(text);
  parts.forEach((part, index) => {
    for (const [at, raw] of part.split('\n').entries()) {
      const line = tidy(arabicDigits(raw)).trim();
      if (!line) continue;
      const id = index > 0 && at === 0 ? heading(line) : null;
      out.push(`<p${id ? ` id="${id}"` : ''}>${escapeText(line)}</p>`);
    }
  });
  if (foot) {
    const lines = foot.split('\n').map(line => line.trim()).filter(Boolean).map((line, index) => {
      const own = new RegExp(`^${index + 1}\\.\\s*`, 'u').exec(line);
      const rest = arabicDigits(own ? line.slice(own[0].length) : line).trim();
      // "[٢] .text" keeps the dataset's own full stop.
      if (/^[[(]\s*[٠-٩*]+\s*[\])]/u.test(rest)) return rest.replace(/^([[(]\s*[٠-٩*]+\s*[\])]) \./u, '$1 ');
      const number = `(${arabicDigits(String(index + 1))})`;
      return own && body.includes(number) ? `${number} ${rest}` : rest;
    }).filter(Boolean);
    if (lines.length) out.push(...(out.length ? ['<hr/>', '<div class="notes">'] : []), ...lines.map(line => out.length ? small(`<p>${escapeText(tidy(line))}</p>`) : `<p>${escapeText(tidy(line))}</p>`), ...(out.length ? ['</div>'] : []));
  }
  return out.join('\n');
}
