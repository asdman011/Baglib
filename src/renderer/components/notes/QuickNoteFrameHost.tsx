'use client';

import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { useWorkspace } from '../context/WorkspaceContext';
import { useToastOptional } from '../ui/Toast';
import { keptPictures } from '../../libs/note-pictures';
import { MAX_PICTURE_BYTES, PICTURE_TYPES } from '../../../shared/note-pictures';
import { fromEditorMarkdown, keptByEditor, toEditorMarkdown } from '../../../shared/note-editor-markdown';
import type { QuickNoteFormatCommand, QuickNoteFormatState, ResearchEditorAppearance, ResearchEditorBridge, ResearchEditorSession } from '../../../shared/research-editor';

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
}

interface QuickNoteBridgeWindow extends Window {
  __baglibQuickNoteBridge?: ResearchEditorBridge;
}

class QuickNoteFrameController {
  private iframe: HTMLIFrameElement | null = null;
  private session: ResearchEditorSession | null = null;
  private activeSlot: HTMLElement | null = null;
  private callbacks: QuickNoteSlotCallbacks | null = null;
  private appearanceValue: ResearchEditorAppearance = { theme: 'dark', lang: 'en', dir: 'ltr', fontScale: 1 };
  private appearanceListeners = new Set<(value: ResearchEditorAppearance) => void>();
  private resizeObserver: ResizeObserver | null = null;
  private pendingLoad: { markdown: string; autoFocus?: boolean } | null = null;
  private syncing = false;

  attachIframe(iframe: HTMLIFrameElement | null) {
    this.iframe = iframe;
    this.syncGeometry();
  }

  connectSession(session: ResearchEditorSession) {
    this.session = session;
    const pending = this.pendingLoad;
    this.pendingLoad = null;
    if (pending && this.activeSlot) {
      void this.inTurn(() => this.applyLoad(pending.markdown, pending.autoFocus));
    } else if (this.activeSlot) {
      this.callbacks?.onReady?.();
    }
  }

  disconnectSession() {
    this.session = null;
  }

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
    this.places.set(slot, callbacks);
    this.resizeObserver ??= new ResizeObserver(() => { this.syncGeometry(); this.toVisible(); });
    this.resizeObserver.observe(slot);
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

  private async applyLoad(markdown: string, autoFocus?: boolean) {
    if (!this.session) return;
    this.syncing = true;
    this.baseline = null;
    try {
      await this.session.loadMarkdown?.(toEditorMarkdown(markdown));
      const back = await this.read() ?? '';
      if (markdown.trim() && !keptByEditor(markdown, back)) { this.callbacks?.onUnsafe?.(); return; }
      this.baseline = back;
      if (autoFocus) this.session.focusEditor?.();
      this.callbacks?.onReady?.();
    } finally {
      this.syncing = false;
    }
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

  insertPicturesHere(files: File[]): Promise<boolean> { return this.insertPictures(this.activeSlot, files); }

  /** KEY-506: picture files, under the caret's line. False when the editor is not here or could not take them. */
  async insertPictures(slot: HTMLElement | null, files: File[]): Promise<boolean> {
    if (!this.isReady(slot)) return false;
    return await this.session?.insertPictures?.(files) ?? false;
  }

  replaceHashTag(slot: HTMLElement | null, tag: string): boolean {
    return this.here(slot) && (this.session?.replaceHashTag?.(tag) ?? false);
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
    const inCompanion = !!slot.closest('[data-companion-pane]');
    iframe.style.position = 'fixed';
    iframe.style.clipPath = '';
    iframe.style.zIndex = slot.closest('[data-floating-note]') ? '71' : inCompanion ? '61' : '20';
    iframe.style.left = `${Math.round(rect.left)}px`;
    iframe.style.top = `${Math.round(rect.top)}px`;
    iframe.style.width = `${Math.round(rect.width)}px`;
    iframe.style.height = `${Math.round(rect.height)}px`;
    iframe.style.visibility = 'visible';
    iframe.style.pointerEvents = 'auto';
  }
}

export const quickNoteFrame = new QuickNoteFrameController();

/**
 * KEY-477: Keeps a single BlockSuite quick-note iframe alive at app level so opening
 * the dashboard scratchpad or side note is instant (< 50 ms) with zero reload.
 */
export const QuickNoteFrameHost: React.FC = () => {
  const { theme, lang, dir, t } = useWorkspace();
  const toast = useToastOptional();
  const warn = useRef((_why: 'kind' | 'size') => {});
  useEffect(() => { warn.current = why => toast?.showToast({ message: t(why === 'size' ? 'notePictureTooLarge' : 'noteFilesNotKept'), type: 'warning', duration: 8000 }); });
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    quickNoteFrame.setAppearance({ theme, lang, dir, fontScale: 1 });
  }, [theme, lang, dir]);

  useLayoutEffect(() => {
    const win = window as QuickNoteBridgeWindow;
    let cards = 0;
    win.__baglibQuickNoteBridge = {
      appearance: () => quickNoteFrame.getAppearance(),
      subscribeAppearance: listener => quickNoteFrame.subscribeAppearance(listener),
      connect: async session => {
        quickNoteFrame.connectSession(session);
      },
      change: () => {},
      explicitSave: async () => {
        quickNoteFrame.emitSaveShortcut();
      },
      error: error => {
        console.error('[baglib/quick-note-frame]', error);
      },
      blobs: {
        // KEY-506: pictures are kept where manuscripts keep theirs, so a backup holds them. Nothing here takes one away:
        // another note, the trash or the history may name the same picture.
        get: id => window.electronAPI.researchEditor.blobs.get(id),
        set: async (id, value) => {
          const why = !PICTURE_TYPES[value.type] ? 'kind' : value.bytes.byteLength > MAX_PICTURE_BYTES ? 'size' : null;
          if (why) { warn.current(why); throw new Error('picture-not-kept'); }
          return window.electronAPI.researchEditor.blobs.set(id, value);
        },
        delete: async () => {},
        list: () => window.electronAPI.researchEditor.blobs.list(),
      },
      quickNote: {
        onMarkdownChange: md => {
          quickNoteFrame.emitMarkdownChange(md);
          // Other files are not kept in a note: they would be gone when it is opened again (KEY-505).
          const held = iframeRef.current?.contentDocument?.querySelectorAll('affine-attachment').length ?? 0;
          if (held > cards) warn.current('kind');
          cards = held;
        },
        onHashQuery: query => quickNoteFrame.emitHashQuery(query),
        onFormatState: state => quickNoteFrame.emitFormatState(state),
        onSaveShortcut: () => quickNoteFrame.emitSaveShortcut(),
      },
    };
    quickNoteFrame.attachIframe(iframeRef.current);
    const sync = () => quickNoteFrame.syncGeometry();
    window.addEventListener('resize', sync);
    window.addEventListener('scroll', sync, true);
    return () => {
      window.removeEventListener('resize', sync);
      window.removeEventListener('scroll', sync, true);
      quickNoteFrame.disconnectSession();
      quickNoteFrame.attachIframe(null);
      delete win.__baglibQuickNoteBridge;
    };
  }, []);

  return (
    <iframe
      ref={iframeRef}
      data-quicknote-frame
      title={t('dashScratchpadTitle')}
      src="/research-editor/index.html?mode=quicknote"
      onLoad={event => {
        const frame = event.currentTarget.contentWindow;
        if (!frame) return;
        // Files are put in here, so that a picture copied from a page is the picture itself and not its web address,
        // and a file a note cannot keep is refused before it is shown.
        const take = (action: Event, data: DataTransfer | null, dropped = false) => {
          const files = [...data?.files ?? []];
          if (!files.length) return;
          // Text copied with a picture of itself (from Word, for instance) is pasted as text.
          if (data!.types.includes('text/plain')) return;
          const html = data!.getData('text/html');
          if (html && new DOMParser().parseFromString(html, 'text/html').body.textContent?.trim()) return;
          const { pictures, refused } = keptPictures(files);
          // The editor itself puts a dropped picture where it was dropped.
          if (dropped && !refused) return;
          action.preventDefault();
          action.stopImmediatePropagation();
          if (refused) warn.current(refused);
          if (pictures.length) void quickNoteFrame.insertPicturesHere(pictures).then(done => { if (!done) warn.current('kind'); }, () => warn.current('kind'));
        };
        frame.addEventListener('paste', action => take(action, action.clipboardData), true);
        frame.addEventListener('drop', action => take(action, action.dataTransfer, true), true);
      }}
      className="border-0 bg-transparent rounded-t-lg"
      style={{
        position: 'fixed',
        left: '0px',
        top: '0px',
        width: '400px',
        height: '180px',
        clipPath: 'inset(50%)',
        zIndex: -1,
        visibility: 'hidden',
        pointerEvents: 'none',
      }}
    />
  );
};
