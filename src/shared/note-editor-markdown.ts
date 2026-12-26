import { NOTE_PICTURE_SOURCE } from './note-pictures';

/**
 * Notes are kept as Markdown, and the block editor reads and writes Markdown of its own kind (KEY-505). What it would
 * drop (images, footnotes, inline HTML) is given to it as plain text, and what it escapes is put back, so that
 * opening and editing a note changes only what was edited. `keptByEditor` says whether that worked for a given note;
 * when it did not, the note is edited as Markdown instead.
 */

// One group around the whole picture, for `split`.
const PICTURE = new RegExp(`(${NOTE_PICTURE_SOURCE.replace('((?:', '(?:(?:').replace('([a-z', '(?:[a-z')})`, 'u');
const OWN_LINE = new RegExp(`^(?:${NOTE_PICTURE_SOURCE}|!\\[\\[voice:[0-9a-f-]{36}(?:\\|[^\\]\\n]*)?\\]\\])[ \\t]*$`, 'iu');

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

/** A picture, or a voice recording (KEY-833), on a line of its own is a block of its own in the editor. */
function ownLines(markdown: string): string {
  let fence = '';
  return markdown.split('\n').map(line => {
    const mark = /^\s{0,3}(`{3,}|~{3,})/u.exec(line)?.[1];
    if (fence) { if (mark && mark[0] === fence[0] && mark.length >= fence.length && /^\s*[`~]+\s*$/u.test(line)) fence = ''; return line; }
    if (mark) fence = mark;
    return OWN_LINE.test(line) ? `\n${line}\n` : line;
  }).join('\n');
}

/** A note's Markdown as the block editor is given it. */
export function toEditorMarkdown(markdown: string): string {
  return outsideCode(ownLines(markdown), text => text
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
      case '#': case '+': case '-': case '>': case '=': return start ? whole : sign;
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
  }).filter(line => line.trim() !== '').join('\n').replace(/[ \t]+/gu, ' ').trim();
}

/** Whether the block editor gave the note back as it was. */
export const keptByEditor = (note: string, returned: string): boolean => sense(note) === sense(returned);
