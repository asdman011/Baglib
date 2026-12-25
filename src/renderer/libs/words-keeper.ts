export type WordsState = 'idle' | 'writing' | 'saved' | 'failed';

/**
 * Keeps what is written in the note box (KEY-821): there is no Save. The words are saved when the writer pauses, and at once
 * when the box closes. One save runs at a time, so the words of a slower one never come after newer ones. An emptied box
 * is not saved: the note stays as it was until it is deleted by name.
 */
export class WordsKeeper {
  private waiting: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<boolean> | null = null;
  state: WordsState = 'idle';
  /** Something was kept from this box. */
  kept = false;

  constructor(private save: (words: string) => Promise<unknown>, private onState: (state: WordsState) => void = () => {}, private pause = 700) {}

  /** The way to save from now on: the box is drawn again as the note changes. */
  use(save: (words: string) => Promise<unknown>): void { this.save = save; }

  private set(state: WordsState) { if (state !== this.state) { this.state = state; this.onState(state); } }

  change(words: string): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!words.trim()) { this.waiting = null; this.set('idle'); return; }
    this.waiting = words;
    this.set('writing');
    this.timer = setTimeout(() => void this.flush(), this.pause);
  }

  /** Saves now. True when nothing is left unsaved. */
  async flush(): Promise<boolean> {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (this.running) await this.running;
    // Another caller that waited as well has taken it.
    if (this.running) return this.running;
    if (this.waiting === null) return this.state !== 'failed';
    this.running = this.write(this.waiting);
    try { return await this.running; } finally { this.running = null; }
  }

  private async write(words: string): Promise<boolean> {
    try {
      await this.save(words);
      this.kept = true;
      if (this.waiting === words) { this.waiting = null; this.set('saved'); return true; }
      return false;
    } catch {
      this.set('failed');
      return false;
    }
  }
}
