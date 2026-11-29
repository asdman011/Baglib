'use client';

import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { useWorkspace } from '../context/WorkspaceContext';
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
      void this.applyLoad(pending.markdown, pending.autoFocus);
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

  acquire(slot: HTMLElement, callbacks: QuickNoteSlotCallbacks) {
    this.activeSlot = slot;
    this.callbacks = callbacks;
    this.resizeObserver?.disconnect();
    this.resizeObserver = new ResizeObserver(() => this.syncGeometry());
    this.resizeObserver.observe(slot);
    this.syncGeometry();
    if (this.session) {
      void this.applyLoad(callbacks.initialMarkdown, callbacks.autoFocus);
    } else {
      this.pendingLoad = { markdown: callbacks.initialMarkdown, autoFocus: callbacks.autoFocus };
    }
  }

  release(slot: HTMLElement) {
    if (this.activeSlot !== slot) return;
    this.activeSlot = null;
    this.callbacks = null;
    this.pendingLoad = null;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.syncGeometry();
  }

  private async applyLoad(markdown: string, autoFocus?: boolean) {
    if (!this.session) return;
    this.syncing = true;
    try {
      await this.session.loadMarkdown?.(markdown);
      if (autoFocus) this.session.focusEditor?.();
      this.callbacks?.onReady?.();
    } finally {
      this.syncing = false;
    }
  }

  async loadMarkdown(slot: HTMLElement, markdown: string, autoFocus?: boolean) {
    if (this.activeSlot !== slot) return;
    if (!this.session) {
      this.pendingLoad = { markdown, autoFocus };
      return;
    }
    await this.applyLoad(markdown, autoFocus);
  }

  async getMarkdown(): Promise<string> {
    if (!this.session?.getMarkdown) return '';
    return this.session.getMarkdown();
  }

  focus() {
    this.session?.focusEditor?.();
  }

  execFormat(command: QuickNoteFormatCommand): boolean {
    return this.session?.execFormat?.(command) ?? false;
  }

  /** The editor is there and its note is loaded; before that, inserted text would be replaced by the load. */
  isReady(): boolean {
    return Boolean(this.session && this.activeSlot && !this.pendingLoad && !this.syncing);
  }

  insertText(text: string): boolean {
    if (!this.isReady()) return false;
    return this.session?.insertText?.(text) ?? false;
  }

  replaceHashTag(tag: string): boolean {
    return this.session?.replaceHashTag?.(tag) ?? false;
  }

  emitMarkdownChange(markdown: string) {
    if (this.syncing) return;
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
      iframe.style.left = '-9999px';
      iframe.style.top = '-9999px';
      iframe.style.width = '400px';
      iframe.style.height = '180px';
      return;
    }
    const rect = slot.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) {
      iframe.style.visibility = 'hidden';
      iframe.style.pointerEvents = 'none';
      return;
    }
    const inCompanion = !!slot.closest('[data-companion-pane]');
    iframe.style.position = 'fixed';
    iframe.style.zIndex = inCompanion ? '61' : '20';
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
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    quickNoteFrame.setAppearance({ theme, lang, dir, fontScale: 1 });
  }, [theme, lang, dir]);

  useLayoutEffect(() => {
    const win = window as QuickNoteBridgeWindow;
    const memoryBlobs = new Map<string, { bytes: Uint8Array; type: string }>();
    let seq = 0;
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
        get: async id => memoryBlobs.get(id) ?? null,
        set: async (id, value) => {
          const key = id || `qn-${++seq}`;
          memoryBlobs.set(key, value);
          return key;
        },
        delete: async id => { memoryBlobs.delete(id); },
        list: async () => [...memoryBlobs.keys()],
      },
      quickNote: {
        onMarkdownChange: md => quickNoteFrame.emitMarkdownChange(md),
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
      className="border-0 bg-transparent rounded-t-lg"
      style={{
        position: 'fixed',
        left: '-9999px',
        top: '-9999px',
        width: '400px',
        height: '180px',
        visibility: 'hidden',
        pointerEvents: 'none',
      }}
    />
  );
};
