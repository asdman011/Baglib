import type { Text } from '@blocksuite/affine/store';
import type { ResearchSourceKind, ResearchSourceProps } from '../../../../src/shared/research-editor-sources';

/**
 * KEY-758: a Quran ayah, hadith, poetry passage or book quote written into the sentence instead of a card of its own:
 * the words in their marks, then the reference in brackets, linked to the source. Returns the caret after it.
 */
export function insertSourceInline(text: Text, index: number, kind: ResearchSourceKind | string, props: ResearchSourceProps): number {
  const words = kind === 'verse'
    ? props.verses.map(row => [row.sadr, row.ajuz].filter(Boolean).join(' … ')).filter(Boolean).join(' / ')
    : props.text.trim().replace(/\s*\n+\s*/gu, ' ');
  const marked = kind === 'ayah' ? `﴿${words}﴾` : kind === 'hadith' ? `«${words}»` : kind === 'verse' ? words : `“${words}”`;
  // Arabic words in an English sentence: invisible right-to-left marks keep ﴿ ﴾ and « » on their own sides.
  const body = /\p{Script=Arabic}/u.test(words) ? `\u200f${marked}\u200f` : marked;
  let at = Math.max(0, Math.min(index, text.length));
  const before = at > 0 ? text.toString()[at - 1] : '';
  const lead = before && !/\s/u.test(before) ? ' ' : '';
  // Plain parts are given empty formatting, or they would take on the link (or bold) of the text beside them.
  const insert = (value: string, attributes: Record<string, unknown> = {}) => { if (!value) return; text.insert(value, at, attributes as never); at += value.length; };
  insert(lead + body);
  if (props.label) {
    insert(' (');
    if (props.url) insert(props.label, { link: props.url }); else insert(props.label);
    insert(')');
  }
  const after = at < text.length ? text.toString()[at] : '';
  if (after && !/\s/u.test(after)) insert(' ');
  return at;
}
