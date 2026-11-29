/** A stretch of real reading: from the first sign of the reader to the last one before a pause. */
export interface ReadingSegment { startedAt: number; endedAt: number; pages: number; from: number; to: number }

export const READING_PAUSE_MS = 180_000;
const SHORTEST_MS = 5_000;

/**
 * Turns signs of reading (a page turn, a key, the pointer over the book, narration) into sessions. A book left open
 * is not being read: after three minutes without a sign the session ends at the last one.
 */
export class ReadingSegments {
  private start: number | null = null;
  private last = 0;
  private from = 1;
  private to = 1;
  private visited = new Set<number>();
  constructor(private readonly emit: (segment: ReadingSegment) => void) {}

  sign(now: number, page: number): void {
    if (this.start !== null && now - this.last > READING_PAUSE_MS) this.end();
    if (this.start === null) { this.start = now; this.from = page; this.visited.clear(); }
    this.last = now;
    this.to = page;
    this.visited.add(page);
  }
  /** Called now and then: ends a session whose last sign is long ago. */
  check(now: number): void { if (this.start !== null && now - this.last > READING_PAUSE_MS) this.end(); }
  /** The book closes, or is hidden. Pages read are the ones left behind: the page still open is not counted. */
  end(): void {
    if (this.start === null) return;
    const segment = { startedAt: this.start, endedAt: this.last, pages: Math.max(0, this.visited.size - 1), from: this.from, to: this.to };
    this.start = null;
    if (segment.endedAt - segment.startedAt >= SHORTEST_MS) this.emit(segment);
  }
}
