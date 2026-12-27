import React from 'react';
import type { MarkedPassage } from '../../../shared/passage-words';

/**
 * KEY-838: a passage with the words a note is about marked in it: a tint and a line under them, so that they are seen without
 * the colour as well.
 */
export function PassageText({ passage, line = false }: { passage: MarkedPassage; /** All on one line: lines of a poem have a sign between them. */ line?: boolean }) {
  // Signs of direction that stand alone between two spaces leave a hole in the line.
  const shown = (text: string) => { const tidy = text.replace(/ (?:[\u200e\u200f]+ )+/gu, ' '); return line ? tidy.replace(/\n/gu, ' … ') : tidy; };
  return <>{shown(passage.before)}{passage.marked && <mark data-note-words>{shown(passage.marked)}</mark>}{shown(passage.after)}</>;
}
