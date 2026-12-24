/** A box in the page's own pixels. */
export interface Box { left: number; top: number; right: number; bottom: number }
export interface WordBox extends Box { surah: number; ayah: number; word: number; line?: number }
export interface LineBand { top: number; bottom: number; left: number; right: number; words: WordBox[] }

/**
 * The lines of a page, each as high as the space up to its neighbours, so what is drawn on two lines meets without a gap or
 * an overlap. Lines are known by their number, or found from where the words stand.
 */
export function pageLines(words: readonly WordBox[]): LineBand[] {
  const boxes = words.filter(word => word.right > word.left && word.bottom > word.top);
  if (!boxes.length) return [];
  const middle = (word: Box) => (word.top + word.bottom) / 2;
  let groups: WordBox[][];
  if (boxes.every(word => word.line !== undefined)) {
    const lines = new Map<number, WordBox[]>();
    for (const word of boxes) lines.set(word.line!, [...lines.get(word.line!) ?? [], word]);
    groups = [...lines.values()];
  } else {
    const heights = boxes.map(word => word.bottom - word.top).sort((a, b) => a - b), typical = heights[Math.floor(heights.length / 2)];
    groups = [];
    for (const word of [...boxes].sort((a, b) => middle(a) - middle(b))) {
      const last = groups.at(-1);
      if (last && middle(word) - last.reduce((sum, item) => sum + middle(item), 0) / last.length < typical * .55) last.push(word); else groups.push([word]);
    }
  }
  const rows = groups.map(items => { const sorted = items.map(middle).sort((a, b) => a - b); return { items, at: sorted[Math.floor(sorted.length / 2)] }; }).sort((a, b) => a.at - b.at);
  const gaps = rows.slice(1).map((row, index) => row.at - rows[index].at).sort((a, b) => a - b);
  const pitch = gaps.length ? gaps[Math.floor(gaps.length / 2)] : Math.max(...boxes.map(word => word.bottom - word.top));
  return rows.map((row, index) => ({
    words: row.items, left: Math.min(...row.items.map(word => word.left)), right: Math.max(...row.items.map(word => word.right)),
    // A heading between two lines leaves more room than a line needs; the band keeps to its own line then.
    top: index && row.at - rows[index - 1].at < pitch * 1.5 ? (rows[index - 1].at + row.at) / 2 : row.at - pitch / 2,
    bottom: index < rows.length - 1 && rows[index + 1].at - row.at < pitch * 1.5 ? (rows[index + 1].at + row.at) / 2 : row.at + pitch / 2,
  }));
}

/** What the chosen words cover, one box a line. Where the choice goes on to the next line it reaches the edge of the text. */
export function regionBoxes(lines: readonly LineBand[], chosen: (word: WordBox) => boolean): (Box & { line: number })[] {
  const widest = Math.max(0, ...lines.map(line => line.right - line.left));
  const edge = { left: Math.min(...lines.map(line => line.left)), right: Math.max(...lines.map(line => line.right)) };
  const hits = lines.map(line => line.words.filter(chosen));
  return lines.flatMap((line, index) => {
    if (!hits[index].length) return [];
    // A short, centred line keeps its own width.
    const full = line.right - line.left > widest * .75 ? edge : line;
    return [{ line: index, top: line.top, bottom: line.bottom,
      right: hits[index - 1]?.length ? full.right : Math.max(...hits[index].map(word => word.right)),
      left: hits[index + 1]?.length ? full.left : Math.min(...hits[index].map(word => word.left)) }];
  });
}

/** One outline for boxes that follow each other down the page; pieces that do not touch become outlines of their own. */
export function regionPath(boxes: readonly (Box & { line: number })[], radius = 6): string {
  const chains: (Box & { line: number })[][] = [];
  for (const box of boxes) {
    const chain = chains.at(-1), last = chain?.at(-1);
    if (last && box.line === last.line + 1 && box.top - last.bottom < 1 && box.left < last.right && box.right > last.left) chain!.push(box); else chains.push([box]);
  }
  return chains.map(chain => {
    const points: [number, number][] = [];
    for (const box of chain) points.push([box.right, box.top], [box.right, box.bottom]);
    for (const box of [...chain].reverse()) points.push([box.left, box.bottom], [box.left, box.top]);
    const corners = points.filter((point, index) => { const next = points[(index + 1) % points.length]; return Math.hypot(point[0] - next[0], point[1] - next[1]) > .5; })
      .filter((point, index, all) => { const before = all.at(index - 1)!, after = all[(index + 1) % all.length]; return !(Math.abs(before[0] - point[0]) < .5 && Math.abs(after[0] - point[0]) < .5) && !(Math.abs(before[1] - point[1]) < .5 && Math.abs(after[1] - point[1]) < .5); });
    const round = (value: number) => Math.round(value * 10) / 10;
    return corners.map((corner, index) => {
      const before = corners.at(index - 1)!, after = corners[(index + 1) % corners.length];
      const toward = (other: [number, number]) => { const length = Math.hypot(other[0] - corner[0], other[1] - corner[1]), step = Math.min(radius, length / 2); return [corner[0] + (other[0] - corner[0]) * step / length, corner[1] + (other[1] - corner[1]) * step / length].map(round); };
      const [enter, leave] = [toward(before), toward(after)];
      return `${index ? 'L' : 'M'}${enter.join(' ')}Q${round(corner[0])} ${round(corner[1])} ${leave.join(' ')}`;
    }).join('') + 'Z';
  }).join('');
}

/**
 * Where the titles in the margin stand. Each begins beside its ayahs; one whose ayahs begin on the same line as, or just under,
 * another's moves down until it is clear of it. When they would run past the end of the page they are packed upwards again.
 */
export function stackTitles(wanted: readonly { top: number; height: number }[], end: number, gap = 6): number[] {
  const tops: number[] = [];
  wanted.forEach((title, index) => { tops.push(index ? Math.max(title.top, tops[index - 1] + wanted[index - 1].height + gap) : title.top); });
  for (let index = tops.length - 1, limit = end; index >= 0; index--) { tops[index] = Math.max(0, Math.min(tops[index], limit - wanted[index].height)); limit = tops[index] - gap; }
  // More titles than the page is high: they follow each other from the top rather than cover each other.
  for (let index = 1; index < tops.length; index++) tops[index] = Math.max(tops[index], tops[index - 1] + wanted[index - 1].height + gap);
  return tops;
}
