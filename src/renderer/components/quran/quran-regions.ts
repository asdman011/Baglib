/** A box in the page's own pixels. */
export interface Box { left: number; top: number; right: number; bottom: number }
export interface WordBox extends Box { surah: number; ayah: number; word: number; /** Its place in the text of the ayah, when the drawing counts words differently. */ position?: number; line?: number }
export interface LineBand { top: number; bottom: number; left: number; right: number; words: WordBox[] }

/**
 * The lines of a page. Two lines meet halfway between the letters of one and the letters of the other, so what is drawn on both
 * has no gap and no overlap; `ink` is how far the letters and their signs really reach, for the outer edges of what is marked.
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
    // Small signs that stand over a word do not make a line, and do not pull one: they go to the word they stand over.
    const small = boxes.filter(word => word.bottom - word.top < typical * .65), whole = small.length < boxes.length ? boxes.filter(word => !small.includes(word)) : boxes;
    for (const word of [...whole].sort((a, b) => middle(a) - middle(b))) {
      const last = groups.at(-1);
      if (last && middle(word) - last.reduce((sum, item) => sum + middle(item), 0) / last.length < typical * .55) last.push(word); else groups.push([word]);
    }
    if (whole !== boxes) for (const sign of small) {
      const own = groups.find(group => group.some(word => word.surah === sign.surah && word.ayah === sign.ayah && Math.abs(word.word - sign.word) === 1 && word.left < sign.right + typical && word.right > sign.left - typical));
      (own ?? groups.reduce((near, group) => Math.abs(middle(group[0]) - middle(sign)) < Math.abs(middle(near[0]) - middle(sign)) ? group : near)).push(sign);
    }
  }
  const at = (values: number[], part: number) => { const sorted = values.sort((a, b) => a - b); return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * part))]; };
  const rows = groups.map(items => ({ items, at: at(items.map(middle), .5), high: at(items.map(word => word.top), .2), low: at(items.map(word => word.bottom), .8) })).sort((a, b) => a.at - b.at);
  const gaps = rows.slice(1).map((row, index) => row.at - rows[index].at).sort((a, b) => a - b);
  const pitch = gaps.length ? gaps[Math.floor(gaps.length / 2)] : Math.max(...boxes.map(word => word.bottom - word.top));
  // Between the low letters of a line and the high signs of the next, but never far from the middle of the two lines.
  const between = (over: typeof rows[number], under: typeof rows[number]) => { const half = (over.at + under.at) / 2; return Math.max(half - pitch * .2, Math.min(half + pitch * .2, (over.low + under.high) / 2)); };
  return rows.map((row, index) => ({
    words: row.items, left: Math.min(...row.items.map(word => word.left)), right: Math.max(...row.items.map(word => word.right)),
    // A heading between two lines leaves more room than a line needs; the band keeps to its own line then.
    top: index && row.at - rows[index - 1].at < pitch * 1.5 ? between(rows[index - 1], row) : row.at - pitch / 2,
    bottom: index < rows.length - 1 && rows[index + 1].at - row.at < pitch * 1.5 ? between(row, rows[index + 1]) : row.at + pitch / 2,
  }));
}

/**
 * What the chosen words cover, one box a line. Where the choice goes on to the next line it reaches the edge of the text; at its
 * top and its end it takes in the whole of its letters, with the signs over and under them.
 */
export function regionBoxes(lines: readonly LineBand[], chosen: (word: WordBox) => boolean, /** Tints that stand against each other keep to their lines. */ whole = true): (Box & { line: number })[] {
  const widest = Math.max(0, ...lines.map(line => line.right - line.left));
  const edge = { left: Math.min(...lines.map(line => line.left)), right: Math.max(...lines.map(line => line.right)) };
  const hits = lines.map(line => line.words.filter(chosen));
  const boxes = lines.flatMap((line, index) => {
    if (!hits[index].length) return [];
    // A short, centred line keeps its own width.
    const full = line.right - line.left > widest * .75 ? edge : line;
    return [{ line: index, top: line.top, bottom: line.bottom,
      right: hits[index - 1]?.length ? full.right : Math.max(...hits[index].map(word => word.right)),
      left: hits[index + 1]?.length ? full.left : Math.min(...hits[index].map(word => word.left)) }];
  });
  const joined = (over: typeof boxes[number] | undefined, under: typeof boxes[number] | undefined) => !!over && !!under && under.line === over.line + 1 && under.top - over.bottom < 1 && under.left < over.right && under.right > over.left;
  if (!whole) return boxes;
  return boxes.map((box, index) => ({ ...box,
    top: joined(boxes[index - 1], box) ? box.top : Math.min(box.top, ...hits[box.line].map(word => word.top - 1)),
    bottom: joined(box, boxes[index + 1]) ? box.bottom : Math.max(box.bottom, ...hits[box.line].map(word => word.bottom + 1)),
  }));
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

/** Which notes share the mark of a line: a note stands where its ayah begins, or by its word when the ayah began a page before. */
export function lineNotes<Note extends { surah: number; from: number; word?: number }>(lines: readonly LineBand[], notes: readonly Note[]): { line: number; notes: Note[] }[] {
  const rows = new Map<number, Note[]>();
  for (const note of notes) {
    const at = (chosen: (word: WordBox) => boolean) => lines.findIndex(line => line.words.some(word => word.surah === note.surah && word.ayah === note.from && chosen(word)));
    let line = at(word => word.word === 1);
    if (line < 0 && note.word) line = at(word => (word.position ?? word.word) === note.word);
    if (line >= 0) rows.set(line, [...rows.get(line) ?? [], note]);
  }
  return [...rows].sort((a, b) => a[0] - b[0]).map(([line, items]) => ({ line, notes: items }));
}

/** What a page has at its top: its width, where the name in the right corner ends, and where the first line begins. */
export interface PageFrame { width: number; nameRight: number | null; nameTop: number | null; firstTop: number; /** The room over the page up to the edge it hangs from, when that is near. */ head?: number }
/** The space over the page itself, inside which the ribbons begin. */
export const PAGE_HEAD = 16;
/**
 * Where the ribbons hang: side by side in the page's right corner, beside the name there. They end before the first line. More
 * than there is room for are gathered in the last one.
 */
export function ribbonRow(count: number, frame: PageFrame): { shown: number; gathered: boolean; width: number; gap: number; right: number; top: number; length: number } | null {
  if (!count) return null;
  const width = Math.max(8, Math.min(11, frame.width * .022)), gap = Math.max(2, width * .25), right = Math.max(2, frame.width * .006), head = frame.head ?? PAGE_HEAD;
  // Without a name in the corner there is room for a few; with one, only what is left of the corner.
  const room = (frame.nameRight === null ? frame.width * .2 : frame.width - frame.nameRight - 3) - right;
  const beside = Math.floor((room + gap) / (width + gap)), most = Math.max(1, Math.min(4, beside));
  // A page too narrow for even one beside the name: the ribbon ends over the name.
  const end = beside < 1 && frame.nameTop !== null ? frame.nameTop - 2 : frame.firstTop - 5;
  const length = Math.max(8, Math.min(width * 4.2 + head - PAGE_HEAD, end + head));
  return { shown: Math.min(count, most), gathered: count > most, width, gap, right, top: -head, length };
}
