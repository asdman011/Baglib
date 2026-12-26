import { fromEditorMarkdown, keptByEditor, toEditorMarkdown } from '../../shared/note-editor-markdown';
import type { QuickNoteFormatCommand, QuickNoteFormatState, ResearchEditorAppearance, ResearchEditorSession } from '../../shared/research-editor';
import { markdownHolds, type NoteBlock } from '../../shared/note-rich';
import { noteMarkdownHash, type StudyNoteCanvas, type StudyNoteCanvasMode } from '../../shared/study-notes';

export type { QuickNoteFormatCommand, QuickNoteFormatState };

export interface QuickNoteSlotCallbacks {
  initialMarkdown: string;
  autoFocus?: boolean;
  onChange: (markdown: string) => void;
  onHashQuery: (query: string | null) => void;
  /** KEY-482: styles and line kind at the caret, for the toolbar's pressed states. */
  onFormatState?: (state: QuickNoteFormatState) => void;
  onSaveShortcut: () => void;
  onReady?: () => void;
  /** The note as it is now, for when the editor comes back to this place. */
  content?: () => string;
  /** Whether this place has the editor; only one has it at a time. */
  onActive?: (active: boolean) => void;
  /** The editor cannot give this note back as it is: edit it as Markdown instead (KEY-505). */
  onUnsafe?: () => void;
  /** The last text has been handed over and the place is free. */
  onReleased?: () => void;
  /** KEY-715: the note's saved canvas, read when the note is opened here. */
  loadCanvas?: () => Promise<StudyNoteCanvas | null>;
  /** KEY-715: something in the note changed, also when only the canvas changed. */
  onDocChange?: () => void;
  /** KEY-819: how far the note's text is scrolled, and how much of it is out of sight. */
  onScroll?: (top: number, room: number) => void;
}

class QuickNoteFrameController {
  private iframe: HTMLIFrameElement | null = null;
  private session: ResearchEditorSession | null = null;
  private activeSlot: HTMLElement | null = null;
  private callbacks: QuickNoteSlotCallbacks | null = null;
  private appearanceValue: ResearchEditorAppearance = { theme: 'dark', lang: 'en', dir: 'ltr', fontScale: 1 };
  private appearanceListeners = new Set<(value: ResearchEditorAppearance) => void>();
  private demandListeners = new Set<() => void>();
  private needed = false;
  private resizeObserver: ResizeObserver | null = null;
  private pendingLoad: { markdown: string; autoFocus?: boolean } | null = null;
  private syncing = false;

  /** KEY-594: true once any note slot has actually acquired the frame (never true at launch). */
  hasDemand(): boolean {
    return this.needed;
  }

  subscribeDemand(listener: () => void): () => void {
    this.demandListeners.add(listener);
    return () => { this.demandListeners.delete(listener); };
  }

  private markNeeded() {
    if (this.needed) return;
    this.needed = true;
    for (const listener of this.demandListeners) listener();
  }

  attachIframe(iframe: HTMLIFrameElement | null) {
    this.iframe = iframe;
    this.syncGeometry();
  }

  connectSession(session: ResearchEditorSession) {
    this.session = session;
    const pending = this.pendingLoad;
    this.pendingLoad = null;
    if (pending && this.activeSlot) {
      // Read the latest text from the active slot so anything typed while the iframe booted is kept.
      const latestMarkdown = this.callbacks?.content?.() ?? pending.markdown;
      void this.inTurn(() => this.applyLoad(latestMarkdown, pending.autoFocus));
    } else if (this.activeSlot) {
      this.shownOnce = true;
      this.syncGeometry();
      this.callbacks?.onReady?.();
    }
  }

  disconnectSession() {
    this.session = null;
    this.shownOnce = false;
  }

  /** The editor stays out of sight until it has drawn its first note, so a blank white page never flashes (2026-12-17). */
  private shownOnce = false;

  setAppearance(value: ResearchEditorAppearance) {
    this.appearanceValue = value;
    for (const listener of this.appearanceListeners) listener(value);
  }

  getAppearance(): ResearchEditorAppearance {
    return this.appearanceValue;
  }

  subscribeAppearance(listener: (value: ResearchEditorAppearance) => void): () => void {
    this.appearanceListeners.add(listener);
    return () => { this.appearanceListeners.delete(listener); };
  }

  /** KEY-819: reads what a note's links are about, so that they are shown as citations from the start. */
  prepare: ((markdown: string) => Promise<void>) | null = null;

  private places = new Map<HTMLElement, QuickNoteSlotCallbacks>();
  private queue: Promise<unknown> = Promise.resolve();
  /** What the editor gave back right after loading: until it says something else, nothing was edited. */
  private baseline: string | null = null;

  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work);
    this.queue = next.catch(error => { console.error('[baglib/quick-note-frame]', error); });
    return next;
  }

  acquire(slot: HTMLElement, callbacks: QuickNoteSlotCallbacks) {
    this.markNeeded();
    this.places.set(slot, callbacks);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver ??= new ResizeObserver(() => { this.syncGeometry(); this.toVisible(); });
      this.resizeObserver.observe(slot);
    }
    this.activate(slot, callbacks.initialMarkdown);
  }

  /** Gives the editor to this place. The place that had it keeps its text, and gets the editor back later. */
  activate(slot: HTMLElement, markdown?: string) {
    const callbacks = this.places.get(slot);
    if (!callbacks || this.activeSlot === slot) return;
    void this.inTurn(async () => {
      await this.handOver();
      if (this.places.get(slot) !== callbacks) return;
      this.activeSlot = slot;
      this.callbacks = callbacks;
      callbacks.onActive?.(true);
      this.syncGeometry();
      const text = markdown ?? callbacks.content?.() ?? callbacks.initialMarkdown;
      if (this.session) await this.applyLoad(text, callbacks.autoFocus);
      else this.pendingLoad = { markdown: text, autoFocus: callbacks.autoFocus };
    });
  }

  /** The editor goes to a place that can be seen when its own is out of sight (a tab in the background, or gone). */
  private toVisible() {
    const shown = (place: HTMLElement | null) => Boolean(place?.isConnected && place.getClientRects().length && place.getBoundingClientRect().width >= 10);
    if (shown(this.activeSlot)) return;
    const next = [...this.places.keys()].reverse().find(shown);
    if (next) this.activate(next);
  }

  /** The last words written, to the place they were written in. */
  private async handOver() {
    this.clearFocusRetry();
    const callbacks = this.callbacks;
    if (!this.activeSlot || !callbacks) return;
    if (this.session && !this.pendingLoad && this.baseline !== null) {
      const markdown = await this.read();
      if (markdown !== null && markdown !== this.baseline) { this.baseline = markdown; callbacks.onChange(markdown); }
    }
    this.activeSlot = null;
    this.callbacks = null;
    this.pendingLoad = null;
    this.baseline = null;
    callbacks.onActive?.(false);
  }

  release(slot: HTMLElement) {
    const callbacks = this.places.get(slot);
    if (!callbacks) return;
    // Out of sight at once; the text follows.
    if (this.activeSlot === slot && this.iframe) { this.iframe.style.visibility = 'hidden'; this.iframe.style.pointerEvents = 'none'; }
    void this.inTurn(async () => {
      if (this.activeSlot === slot) {
        await this.handOver();
        this.syncGeometry();
      }
      if (this.places.get(slot) === callbacks) { this.places.delete(slot); this.resizeObserver?.unobserve(slot); }
      callbacks.onReleased?.();
      if (this.activeSlot) return;
      setTimeout(() => this.toVisible(), 0);
    });
  }

  private async read(): Promise<string | null> {
    if (!this.session?.getMarkdown) return null;
    return fromEditorMarkdown(await this.session.getMarkdown());
  }

  private focusRetryTimer: ReturnType<typeof setTimeout> | null = null;

  private clearFocusRetry() {
    if (this.focusRetryTimer) {
      clearTimeout(this.focusRetryTimer);
      this.focusRetryTimer = null;
    }
  }

  private async applyLoad(markdown: string, autoFocus?: boolean) {
    if (!this.session) return;
    this.syncing = true;
    this.baseline = null;
    this.clearFocusRetry();
    try {
      const [canvas] = await Promise.all([this.callbacks?.loadCanvas?.().catch(() => null) ?? null, this.prepare?.(markdown).catch(() => undefined)]);
      // The kept copy says the same as the text: it is the note, whatever way its text was written then.
      const same = Boolean(canvas && this.session.loadNoteCanvas && canvas.markdownHash === noteMarkdownHash(markdown));
      if (canvas && this.session.loadNoteCanvas) {
        await this.session.loadNoteCanvas(canvas.snapshot, toEditorMarkdown(markdown), canvas.mode, same);
      } else {
        await this.session.loadMarkdown?.(toEditorMarkdown(markdown));
      }
      const back = await this.read() ?? '';
      if (!same && markdown.trim() && !keptByEditor(markdown, back)) { this.callbacks?.onUnsafe?.(); return; }
      this.baseline = back;
      this.shownOnce = true;
      this.syncGeometry();
      this.callbacks?.onReady?.();
      if (autoFocus) {
        this.scheduleFocus(this.activeSlot);
      }
    } finally {
      this.syncing = false;
    }
  }

  /** KEY-594: Focuses the active slot after the host commits any loading-overlay unmount. */
  focusSlot(slot: HTMLElement | null) {
    if (!slot || this.activeSlot !== slot || !this.session) return;
    this.clearFocusRetry();
    this.focusWithCaret(slot, 0);
  }

  private scheduleFocus(slot: HTMLElement | null) {
    this.clearFocusRetry();
    this.focusRetryTimer = setTimeout(() => {
      this.focusRetryTimer = null;
      this.focusWithCaret(slot, 0);
    }, 32);
  }

  private findFocusHost(): HTMLElement | null {
    const doc = this.iframe?.contentDocument;
    if (!doc) return null;
    const inline = doc.querySelector('affine-note .inline-editor') as HTMLElement | null;
    // BlockSuite sets contenteditable="true" on <affine-page-root>, making it the outermost editing host;
    // calling .focus() on a nested .inline-editor is a no-op in Chromium, so focus the editing host itself.
    return (inline?.closest('affine-page-root') ?? doc.querySelector('affine-page-root') ?? inline) as HTMLElement | null;
  }

  private placeDomCaretInNote(): boolean {
    const doc = this.iframe?.contentDocument;
    if (!doc) return false;
    const noteInline = doc.querySelector('affine-note .inline-editor') as HTMLElement | null;
    if (!noteInline) return false;
    const sel = doc.getSelection();
    if (!sel) return false;
    const vTexts = noteInline.querySelectorAll('[data-v-text="true"]');
    const targetRoot = (vTexts.length ? vTexts[vTexts.length - 1] : noteInline) as Node;
    const walker = doc.createTreeWalker(targetRoot, NodeFilter.SHOW_TEXT);
    let lastText: Text | null = null;
    let node = walker.nextNode();
    while (node) {
      // Cross-realm check: iframe Text nodes are not `instanceof window.Text`.
      if (node.nodeType === 3) lastText = node as Text;
      node = walker.nextNode();
    }
    const range = doc.createRange();
    if (lastText) {
      range.setStart(lastText, lastText.length);
    } else {
      range.selectNodeContents(noteInline);
      range.collapse(false);
    }
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    return true;
  }

  private isCaretInNote(): boolean {
    const doc = this.iframe?.contentDocument;
    const sel = doc?.getSelection?.();
    if (!sel || sel.rangeCount === 0) return false;
    const anchor = sel.anchorNode;
    // Cross-realm check: iframe Element nodes are not `instanceof window.Element`.
    const anchorEl = (anchor && anchor.nodeType === 1 ? anchor : anchor?.parentElement) as Element | null;
    return Boolean(anchorEl?.closest?.('affine-note .inline-editor'));
  }

  /**
   * KEY-594: Places focus and caret inside the BlockSuite note inline editor (never the hidden doc-title)
   * once Lit finishes mounting newly loaded blocks, retrying briefly if the inline editor is not yet ready.
   */
  private focusWithCaret(slot: HTMLElement | null, attempt = 0) {
    if (!slot || this.activeSlot !== slot || !this.session) return;
    const doc = this.iframe?.contentDocument;
    const host = this.findFocusHost();
    const isActiveOk = () => {
      const active = doc?.activeElement as HTMLElement | null;
      return Boolean(host && active && (active === host || host.contains(active) || active.isContentEditable));
    };
    if (!isActiveOk() || !this.isCaretInNote()) {
      this.focus();
    }
    const caretReady = Boolean(isActiveOk() && this.isCaretInNote());
    if (caretReady || attempt >= 16) return;
    this.focusRetryTimer = setTimeout(() => {
      this.focusRetryTimer = null;
      this.focusWithCaret(slot, attempt + 1);
    }, 50);
  }

  async loadMarkdown(slot: HTMLElement, markdown: string, autoFocus?: boolean) {
    await this.inTurn(async () => {
      if (this.activeSlot !== slot) return;
      if (!this.session) { this.pendingLoad = { markdown, autoFocus }; return; }
      await this.applyLoad(markdown, autoFocus);
    });
  }

  /** The text of this place, or null when the editor is not here or its note is not loaded. */
  async getMarkdown(slot: HTMLElement | null): Promise<string | null> {
    return this.inTurn(async () => {
      if (!slot || this.activeSlot !== slot || this.baseline === null) return null;
      const markdown = await this.read();
      // Nothing new since the last change: the place has the text already, as the note wrote it.
      if (markdown === null || markdown === this.baseline) return null;
      this.baseline = markdown;
      this.callbacks?.onChange(markdown);
      return markdown;
    });
  }

  focus() {
    try {
      this.iframe?.focus();
      this.iframe?.contentWindow?.focus();
      const doc = this.iframe?.contentDocument;
      const host = this.findFocusHost();
      if (host && doc && doc.activeElement !== host && !host.contains(doc.activeElement)) {
        host.focus({ preventScroll: true });
      }
      if (!this.isCaretInNote() && this.placeDomCaretInNote()) {
        return;
      }
    } catch {}
    this.session?.focusEditor?.();
  }

  private here(slot: HTMLElement | null): boolean { return Boolean(slot && this.activeSlot === slot); }

  execFormat(slot: HTMLElement | null, command: QuickNoteFormatCommand): boolean {
    return this.here(slot) && (this.session?.execFormat?.(command) ?? false);
  }

  /** The editor is in this place and its note is loaded; before that, inserted text would be replaced by the load. */
  isReady(slot: HTMLElement | null): boolean {
    return Boolean(this.session && this.here(slot) && !this.pendingLoad && !this.syncing && this.baseline !== null);
  }

  insertText(slot: HTMLElement | null, text: string): boolean {
    if (!this.isReady(slot)) return false;
    return this.session?.insertText?.(text) ?? false;
  }

  /** The words chosen in the note, for the assistant. */
  selectedText(slot: HTMLElement | null): string { return this.isReady(slot) ? this.session?.selectedText?.() ?? '' : ''; }

  /** KEY-837: whether the note that is open here is kept whole, with files attached to it, and not as text alone. */
  keepsFiles(): boolean { return Boolean(this.callbacks?.loadCanvas); }

  insertPicturesHere(files: File[]): Promise<boolean> { return this.insertPictures(this.activeSlot, files); }

  /** KEY-757: a voice recording as a playable block with its transcript. False when the editor is not here. */
  async insertVoiceNote(slot: HTMLElement | null, voiceId: string, title: string, transcriptText = ''): Promise<boolean> {
    if (!this.isReady(slot) || !this.session?.insertVoiceNote) return false;
    try { await this.session.insertVoiceNote(voiceId, title, transcriptText); return true; } catch { return false; }
  }

  /** KEY-506: picture files, under the caret's line. False when the editor is not here or could not take them. */
  async insertPictures(slot: HTMLElement | null, files: File[]): Promise<boolean> {
    if (!this.isReady(slot)) return false;
    return await this.session?.insertPictures?.(files) ?? false;
  }

  replaceHashTag(slot: HTMLElement | null, tag: string): boolean {
    return this.here(slot) && (this.session?.replaceHashTag?.(tag) ?? false);
  }

  emitScroll(top: number, room: number) { if (!this.syncing) this.callbacks?.onScroll?.(top, room); }

  /** KEY-715: the note changed in the editor (text or canvas). */
  emitDocChange() {
    if (this.syncing || this.baseline === null) return;
    this.callbacks?.onDocChange?.();
  }

  /** KEY-715: which view the note shows: its page or its canvas. */
  get mode(): StudyNoteCanvasMode {
    return this.session?.mode === 'edgeless' ? 'edgeless' : 'page';
  }

  /** KEY-715: shows the note's page or its canvas; the same note, two views. */
  setMode(mode: StudyNoteCanvasMode): Promise<void> {
    return this.inTurn(async () => { await this.session?.setMode?.(mode); this.syncGeometry(); });
  }

  /** KEY-776: the Editor's canvas tools, here for the note in this place. False when the editor is not here. */
  canvasTool(slot: HTMLElement | null, tool: 'fit' | 'zoomIn' | 'zoomOut'): boolean {
    if (!this.isReady(slot) || this.mode !== 'edgeless' || !this.session) return false;
    if (tool === 'fit') { if (!this.session.fitToScreen) return false; this.session.fitToScreen(); return true; }
    const zoom = tool === 'zoomIn' ? this.session.zoomIn : this.session.zoomOut;
    if (!zoom) return false;
    zoom.call(this.session);
    return true;
  }

  /** KEY-776: lays the note's quoted sources out on the canvas in frames, as the Editor's "Arrange sources" does. */
  arrangeSources(slot: HTMLElement | null, lang: 'ar' | 'en'): Promise<{ arranged: boolean; counts: Record<string, number> } | null> {
    return this.inTurn(async () => {
      if (!this.isReady(slot) || !this.session?.arrangeSources) return null;
      const result = await this.session.arrangeSources({ lang });
      return { arranged: result.arranged, counts: result.counts };
    });
  }

  undoArrange(slot: HTMLElement | null): Promise<boolean> {
    return this.inTurn(async () => Boolean(this.isReady(slot) && this.session?.undoArrange && await this.session.undoArrange()));
  }

  /** KEY-776: a task board (to do, doing, done) on the note's canvas. */
  insertTaskBoard(slot: HTMLElement | null, title: string, lang: 'ar' | 'en'): Promise<boolean> {
    return this.inTurn(async () => {
      if (!this.isReady(slot) || !this.session?.insertKanban) return false;
      await this.session.insertKanban(title, { lang });
      return true;
    });
  }

  /** KEY-776: the note as HTML (the block editor's own export), for a web page or a PDF. */
  exportHtml(slot: HTMLElement | null): Promise<string | null> {
    return this.inTurn(async () => {
      if (!this.isReady(slot) || !this.session?.exportSources) return null;
      return (await this.session.exportSources()).html;
    });
  }

  /** KEY-836: the headings of the note that is open here, and going to one of them. */
  headings(slot: HTMLElement | null): { id: string; title: string; level: number }[] {
    return this.isReady(slot) ? this.session?.headings?.() ?? [] : [];
  }
  showHeading(slot: HTMLElement | null, id: string) { if (this.isReady(slot)) this.session?.scrollToBlock?.(id); }

  /** KEY-836: a note or a source on the canvas of the note that is open here. */
  insertCanvasLink(slot: HTMLElement | null, target: { url: string; title: string; kind: 'note' | 'source'; noteId?: string }): Promise<boolean> {
    return this.inTurn(async () => {
      if (!this.isReady(slot) || !this.session?.insertCanvasLink) return false;
      await this.session.insertCanvasLink(target);
      return true;
    });
  }

  /**
   * KEY-836: the text of documents that were made in the Editor, read one after another by the notes' own editor, so it is
   * the text they would have if they had been written in Notes. The note that is open here comes back as it was.
   */
  readDocuments(documents: { snapshot: string; mode: StudyNoteCanvasMode; settings?: unknown }[]): Promise<{ markdown: string; snapshot: string }[]> {
    this.markNeeded();
    return this.inTurn(async () => {
      for (let tries = 0; !this.session && tries < 300; tries++) await new Promise(resolve => setTimeout(resolve, 100));
      const session = this.session;
      if (!session?.loadNoteCanvas || !session.snapshot) throw new Error('no-editor');
      const callbacks = this.callbacks, open = Boolean(this.activeSlot && this.baseline !== null);
      if (open) { const markdown = await this.read(); if (markdown !== null && markdown !== this.baseline) callbacks!.onChange(markdown); }
      this.syncing = true;
      this.baseline = null;
      const read: { markdown: string; snapshot: string }[] = [];
      try {
        for (const document of documents) {
          const value = JSON.parse(document.snapshot) as { meta?: Record<string, unknown> };
          if (value.meta && document.settings) value.meta.apparatus = document.settings;
          await session.loadNoteCanvas(JSON.stringify(value), '', document.mode, true);
          read.push({ markdown: await this.read() ?? '', snapshot: JSON.stringify(await session.snapshot()) });
        }
      } finally {
        this.syncing = false;
        if (open && this.callbacks === callbacks) await this.applyLoad(callbacks!.content?.() ?? callbacks!.initialMarkdown);
      }
      return read;
    });
  }

  /** Which of the Editor's tools this editor offers. */
  offers(tool: 'arrange' | 'taskBoard' | 'fit' | 'zoom' | 'html'): boolean {
    const session = this.session;
    if (!session) return false;
    if (tool === 'arrange') return Boolean(session.arrangeSources);
    if (tool === 'taskBoard') return Boolean(session.insertKanban);
    if (tool === 'fit') return Boolean(session.fitToScreen);
    if (tool === 'zoom') return Boolean(session.zoomIn && session.zoomOut);
    return Boolean(session.exportSources);
  }

  /** KEY-715: the note as a snapshot (text and canvas) for keeping beside its Markdown, or null while none is open. */
  noteSnapshot(slot: HTMLElement | null, always = true): Promise<{ snapshot: string; mode: StudyNoteCanvasMode; markdownHash: string } | null> {
    return this.inTurn(async () => {
      if (!slot || this.activeSlot !== slot || !this.session?.snapshot || this.baseline === null) return null;
      const value = await this.session.snapshot();
      // KEY-836: a note that Markdown holds whole needs no second copy.
      if (!always && markdownHolds((value as { blocks?: NoteBlock } | null)?.blocks)) return null;
      const markdown = await this.read();
      return value && markdown !== null ? { snapshot: JSON.stringify(value), mode: this.mode, markdownHash: noteMarkdownHash(markdown) } : null;
    });
  }

  emitMarkdownChange(raw: string) {
    if (this.syncing || this.baseline === null) return;
    const markdown = fromEditorMarkdown(raw);
    if (markdown === this.baseline) return;
    this.baseline = markdown;
    this.callbacks?.onChange(markdown);
  }

  emitHashQuery(query: string | null) {
    this.callbacks?.onHashQuery(query);
  }

  emitSaveShortcut() {
    this.callbacks?.onSaveShortcut();
  }

  emitFormatState(state: QuickNoteFormatState) {
    this.callbacks?.onFormatState?.(state);
  }

  syncGeometry() {
    const iframe = this.iframe;
    if (!iframe) return;
    const slot = this.activeSlot;
    if (!slot || !slot.isConnected) {
      iframe.style.visibility = 'hidden';
      iframe.style.pointerEvents = 'none';
      iframe.style.clipPath = 'inset(50%)';
      iframe.style.zIndex = '-1';
      iframe.style.left = '0px';
      iframe.style.top = '0px';
      iframe.style.width = '400px';
      iframe.style.height = '180px';
      return;
    }
    const rect = slot.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) {
      iframe.style.visibility = 'hidden';
      iframe.style.pointerEvents = 'none';
      iframe.style.clipPath = 'inset(50%)';
      iframe.style.zIndex = '-1';
      return;
    }
    // The editor floats over the page, so a scrolling panel does not hide it. Trim it to what its place
    // shows inside every scrolling parent, or it covers the cards around it (2026-12-17).
    let visTop = rect.top, visBottom = rect.bottom, visLeft = rect.left, visRight = rect.right;
    for (let parent = slot.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      if (!/(auto|scroll|hidden|clip)/.test(`${style.overflowY}${style.overflowX}`)) continue;
      const box = parent.getBoundingClientRect();
      visTop = Math.max(visTop, box.top); visBottom = Math.min(visBottom, box.bottom);
      visLeft = Math.max(visLeft, box.left); visRight = Math.min(visRight, box.right);
    }
    if (!this.shownOnce || visBottom - visTop < 4 || visRight - visLeft < 4) {
      iframe.style.visibility = 'hidden';
      iframe.style.pointerEvents = 'none';
      return;
    }
    iframe.style.position = 'fixed';
    iframe.style.clipPath = visTop > rect.top || visBottom < rect.bottom || visLeft > rect.left || visRight < rect.right
      ? `inset(${Math.round(visTop - rect.top)}px ${Math.round(rect.right - visRight)}px ${Math.round(rect.bottom - visBottom)}px ${Math.round(visLeft - rect.left)}px)`
      : '';
    iframe.style.zIndex = slot.closest('[data-floating-note]') ? '71' : '20';
    iframe.style.left = `${Math.round(rect.left)}px`;
    iframe.style.top = `${Math.round(rect.top)}px`;
    iframe.style.width = `${Math.round(rect.width)}px`;
    iframe.style.height = `${Math.round(rect.height)}px`;
    iframe.style.visibility = 'visible';
    iframe.style.pointerEvents = 'auto';
    this.followPlace();
  }

  private following = 0;
  /** While the editor is shown, it checks once a frame whether its place moved, and follows it. */
  private followPlace() {
    if (this.following || typeof requestAnimationFrame === 'undefined') return;
    let last = '';
    const step = () => {
      const slot = this.activeSlot;
      if (!slot || !slot.isConnected || !this.iframe || this.iframe.style.visibility === 'hidden') { this.following = 0; return; }
      const r = slot.getBoundingClientRect();
      const now = `${r.left},${r.top},${r.width},${r.height}`;
      if (last && now !== last) { last = now; this.following = 0; this.syncGeometry(); return; }
      last = now;
      this.following = requestAnimationFrame(step);
    };
    this.following = requestAnimationFrame(step);
  }
}

export const quickNoteFrame = new QuickNoteFrameController();
