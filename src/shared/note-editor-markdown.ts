import { NOTE_PICTURE_SOURCE } from './note-pictures';

/**
 * Notes are kept as Markdown, and the block editor reads and writes Markdown of its own kind (KEY-505). What it would
 * drop (images, footnotes, inline HTML) is given to it as plain text, and what it escapes is put back, so that
 * opening and editing a note changes only what was edited. `keptByEditor` says whether that worked for a given note;
 * when it did not, the note is edited as Markdown instead.
 */

// One group around the whole picture, for `split`.
const PICTURE = new RegExp(`(${NOTE_PICTURE_SOURCE.replace('((?:', '(?:(?:').replace('([a-z', '(?:[a-z')})`, 'u');
const ID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
/** A picture, a recording, and a lecture's picture as it was kept before KEY-831. One group, for `split`. */
const OWN = new RegExp(`(${NOTE_PICTURE_SOURCE.replace('((?:', '(?:(?:').replace('([a-z', '(?:[a-z')}|!\\[\\[(?:voice:${ID}|media:${ID}:\\d{1,6}:${ID})(?:\\|[^\\]\\n]*)?\\]\\])`, 'iu');
/** Another note or a passage put in whole, alone on its line. */
const EMBED_LINE = /^!\[\[(?!voice:)[^\]\n]+\]\][ \t]*$/iu;

/** Runs `change` on the text outside fenced and inline code, and outside BagLib's own pictures (KEY-506). */
function outsideCode(text: string, change: (part: string) => string): string {
  const lines = text.split('\n');
  const out: string[] = [];
  let open: string[] = [], fence = '';
  const flush = () => {
    if (!open.length) return;
    out.push(open.join('\n').split(/(`+[^`\n]+`+)/u).map((part, at) => at % 2 ? part : part.split(PICTURE).map((piece, index) => index % 2 ? piece : change(piece)).join('')).join(''));
    open = [];
  };
  for (const line of lines) {
    const mark = /^\s{0,3}(`{3,}|~{3,})/u.exec(line)?.[1];
    if (fence) { out.push(line); if (mark && mark[0] === fence[0] && mark.length >= fence.length && /^\s*[`~]+\s*$/u.test(line)) fence = ''; continue; }
    if (mark) { flush(); fence = mark; out.push(line); continue; }
    open.push(line);
  }
  flush();
  return out.join('\n');
}

/** Runs `change` on every line outside fenced code; it may give back more lines than one. */
function eachPlainLine(markdown: string, change: (line: string, before: string) => string[]): string {
  let fence = '', before = '';
  return markdown.split('\n').flatMap(line => {
    const mark = /^\s{0,3}(`{3,}|~{3,})/u.exec(line)?.[1];
    if (fence) { if (mark && mark[0] === fence[0] && mark.length >= fence.length && /^\s*[`~]+\s*$/u.test(line)) fence = ''; before = ''; return [line]; }
    if (mark) { fence = mark; before = ''; return [line]; }
    const out = change(line, before);
    before = out[out.length - 1] ?? '';
    return out;
  }).join('\n');
}

/** What begins a line: its quote signs, and its list sign. */
const LEAD = /^([ \t]*(?:>[ \t]?)*)((?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)?/u;

/**
 * A picture and a voice recording (KEY-833) are blocks of their own in the editor. One that stands in a sentence, a list or
 * a quote gets its own line there (KEY-836); before, it was shown as the code it is kept in. Tables and code stay as they are.
 */
function ownLines(markdown: string): string {
  return eachPlainLine(markdown, line => {
    if (EMBED_LINE.test(line)) return ['', line, ''];
    if (/^\s*\|/u.test(line)) return [line];
    const pieces = line.split(OWN);
    if (pieces.length < 3 || (line.match(/`+[^`\n]+`+/gu) ?? []).some(code => OWN.test(code))) return [line];
    const [lead, quote = ''] = LEAD.exec(line) ?? [''];
    pieces[0] = pieces[0].slice(lead.length);
    const out: string[] = [];
    let first = true;
    pieces.forEach((piece, at) => {
      if (at % 2) { out.push('', piece, ''); return; }
      if (!piece.trim()) return;
      out.push((first ? lead : quote.includes('>') ? quote : '') + piece.trim());
      first = false;
    });
    return out;
  });
}

/** Words right under a quoted line belong to the quote in Markdown, with its sign or without: here they all get it (KEY-836). */
const quoteLines = (markdown: string) => eachPlainLine(markdown, (line, before) =>
  /^\s{0,3}>\s*\S/u.test(before) && line.trim() && !/^\s{0,3}(?:>|#{1,6}\s|[-*+]\s|\d+[.)]\s|\||(?:[-*_]\s*){3,}$)/u.test(line) ? [`> ${line.trimStart()}`] : [line]);

const laidOut = (markdown: string) => ownLines(quoteLines(markdown.replace(/\r\n?/gu, '\n')));

/** A note's Markdown as the block editor is given it. */
export function toEditorMarkdown(markdown: string): string {
  return outsideCode(laidOut(markdown), text => text
    .replace(/(?<!\\)!\[(?!\[)([^\]\n]*)\]\(/gu, '!\\[$1](')
    .replace(/(?<!\\)\[\^/gu, '\\[^')
    .replace(/(?<!\\)<(?=\/?[a-zA-Z][^<>\n]*>|!--)/gu, '\\<'));
}

/** The block editor's Markdown as it is kept in a note. */
export function fromEditorMarkdown(markdown: string): string {
  return outsideCode(markdown, text => text
    .replace(/^<a id="baglib-heading-[^"]*"><\/a>\n*/gmu, '')
    // A web address shown as itself.
    .replace(/\[(https?:\/\/[^\]\s]+)\]\((https?:\/\/[^)\s]+)\)/gu, (whole, shown: string, target: string) => plain(shown) === plain(target) ? plain(target) : whole)
    .replace(/<(https?:\/\/[^>\s]+)>/gu, '$1')
    .replace(/^(\s*)\* (?=\S)/gmu, '$1- ')
    .replace(/^(\s*)\*( *\n|\s*$)/gmu, '$1-$2')
    .replace(/^\*\*\*$/gmu, '---')
    .split('\n').map(unescapeLine).join('\n'))
    .replace(/\n+$/u, '');
}

const plain = (text: string) => text.replace(/\\([\p{P}\p{S}])/gu, '$1');
const WORD = /[\p{L}\p{N}]/u;

/** Takes back the escapes that only keep signs from being read as Markdown where they would not be anyway. */
function unescapeLine(line: string): string {
  const table = /^\s*\|.*\|\s*$/u.test(line);
  return line.replace(/\\([[\]()&<>!:^@"'_*#~|{}+.=-])/gu, (whole, sign: string, at: number) => {
    const before = line[at - 1] ?? ' ', after = line[at + 2] ?? ' ';
    const start = line.slice(0, at).trim() === '' || /^\s*>[\s>]*$/u.test(line.slice(0, at));
    switch (sign) {
      case '_': return WORD.test(before) && WORD.test(after) || /#[\p{L}\p{N}_\\]*$/u.test(line.slice(0, at)) ? sign : whole;
      case '*': return !start && /\s/u.test(before) && /\s/u.test(after) ? sign : whole;
      // A highlight at the start of a line (`==…==`) is not the line under a heading.
      case '=': return start && !/^==[^\s=].*==/u.test(line.slice(at + 1)) ? whole : sign;
      case '#': case '+': case '-': case '>': return start ? whole : sign;
      case '.': return /^\s*\d+$/u.test(line.slice(0, at)) ? whole : sign;
      case '~': return before === '~' || after === '~' || after === '\\' ? whole : sign;
      case '|': return table ? whole : sign;
      default: return sign;
    }
  });
}

/** What a note says, without how Markdown is laid out: spacing, bullet signs, table widths. */
function sense(markdown: string): string {
  return markdown.replace(/\r\n?/gu, '\n').split('\n').map(line => {
    let text = line.trimEnd();
    if (/^\s*\|.*\|$/u.test(text)) text = text.split('|').map(cell => /^\s*:?-+:?\s*$/u.test(cell) ? cell.trim().replace(/-+/u, '-') : cell.trim()).join('|');
    text = text.replace(/^(\s*)[*+-] (?=\S)/u, '$1- ').replace(/^(\s*)[*+-]\s*$/u, '$1-').replace(/^(\s*)(\d+)[.)] /u, '$1$2. ').replace(/^\s*(?:\*\s*\*\s*\*[\s*]*|_\s*_\s*_[\s_]*|-\s*-\s*-[\s-]*)$/u, '---');
    text = text.replace(/^```(?:js|javascript)$/u, '```js').replace(/^```(?:ts|typescript)$/u, '```ts').replace(/^\s*(`{3,}|~{3,})/u, '```');
    return text.replace(/^(\s*)/u, indent => ' '.repeat(Math.round(indent.replace(/\t/gu, '    ').length / 2))).replace(/__([^_\n]+)__/gu, '**$1**').replace(/(?<![\p{L}\p{N}_])_([^_\n]+)_(?![\p{L}\p{N}_])/gu, '*$1*').replace(/\\([\p{P}\p{S}])/gu, '$1');
  }).filter(line => line.replace(/>/gu, '').trim() !== '').join('\n').replace(/[ \t]+/gu, ' ').trim();
}

/** Whether the block editor gave the note back as it was. */
export const keptByEditor = (note: string, returned: string): boolean => sense(laidOut(note)) === sense(laidOut(returned));
/** The lines of a text by what they say, to find the same passage in two texts. */
export const sameLines = (markdown: string): string[] => sense(laidOut(markdown)).split('\n').filter(Boolean);
