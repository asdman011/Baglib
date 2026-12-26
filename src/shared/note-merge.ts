/**
 * KEY-836: a note that is also kept as the editor has it, whose text was then changed in another place (the box beside a
 * book, "add to the open note"). Its new text comes from the Markdown; every part that still says the same keeps what
 * Markdown cannot hold: its card, its colours, its citations.
 */
export interface MergePart<T> { block: T; /** What it says, line by line. */ lines: string[] }

export function mergeParts<T>(kept: (MergePart<T> & { /** It has no text of its own, and must stay all the same. */ silent?: boolean })[], fresh: MergePart<T>[]): T[] {
  const taken = new Map<number, { until: number; block: T }>(), after = new Map<number, T[]>();
  let from = 0;
  const runAt = (start: number, lines: string[]): number => {
    let at = 0, index = start;
    while (index < fresh.length && at < lines.length) {
      const own = fresh[index].lines;
      if (own.length > lines.length - at || own.some((line, i) => line !== lines[at + i])) return -1;
      at += own.length; index++;
    }
    return at === lines.length ? index : -1;
  };
  for (const part of kept) {
    if (!part.lines.length) { if (part.silent) after.set(from, [...after.get(from) ?? [], part.block]); continue; }
    for (let start = from; start < fresh.length; start++) {
      if (!fresh[start].lines.length) continue;
      const until = runAt(start, part.lines);
      if (until < 0) continue;
      taken.set(start, { until, block: part.block });
      from = until;
      break;
    }
  }
  const out: T[] = [];
  for (let at = 0; at <= fresh.length;) {
    out.push(...after.get(at) ?? []);
    if (at === fresh.length) break;
    const run = taken.get(at);
    out.push(run ? run.block : fresh[at].block);
    at = run ? run.until : at + 1;
  }
  return out;
}
