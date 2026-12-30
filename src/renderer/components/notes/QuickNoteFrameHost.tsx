'use client';

import React, { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { useWorkspace } from '../context/WorkspaceContext';
import { useToastOptional } from '../ui/Toast';
import { keptPictures } from '../../libs/note-pictures';
import { MAX_NOTE_FILE_BYTES, MAX_PICTURE_BYTES, PICTURE_TYPES } from '../../../shared/note-pictures';
import type { ResearchEditorBridge } from '../../../shared/research-editor';
import { createResearchSourceSearch } from '../../libs/source-search';
import { currentEdition } from '../../hooks/useEdition';
import { collectionKeys } from '../../utils/sunnah-collections';
import { loadedTranslations as translations } from '../../locales/loader';
import { useOpenStudyLink } from '../../utils/use-study-link';
import { retranscribeVoiceNote } from '../../utils/voice-recorder';
import { localAssetUrl } from '../../utils/file-path-helper';
import { quoteInline } from '../../libs/quote-insert-preference';
import { cite, passageOf, readyFacts } from '../../libs/source-facts';
import { noteSummaries } from '../../libs/note-summaries';
import { lectureShotFile } from '../../libs/lecture-shot';
import { lendFonts } from '../../libs/frame-fonts';
import {
  quickNoteFrame,
  type QuickNoteFormatCommand,
  type QuickNoteFormatState,
  type QuickNoteSlotCallbacks,
} from '../../libs/quick-note-frame';

export { quickNoteFrame, type QuickNoteFormatCommand, type QuickNoteFormatState, type QuickNoteSlotCallbacks };

interface QuickNoteBridgeWindow extends Window {
  __baglibQuickNoteBridge?: ResearchEditorBridge;
}

/** The search in the Quran, the Sunnah, the poetry and the books that the notes' editor uses. */
export const noteSources = () => typeof window === 'undefined' ? undefined : (window as QuickNoteBridgeWindow).__baglibQuickNoteBridge?.sources;

const subscribeDemand = (listener: () => void) => quickNoteFrame.subscribeDemand(listener);
const getDemand = () => quickNoteFrame.hasDemand();
const getServerDemand = () => false;

/**
 * KEY-477 / KEY-594: Keeps a single BlockSuite quick-note iframe alive at app level once
 * a quick-note or note editor is actually engaged, avoiding loading the research editor at launch.
 */
export const QuickNoteFrameHost: React.FC = () => {
  const { theme, lang, dir, t, books } = useWorkspace();
  // KEY-715: the notes log's "/" menu lists resources (Quran, hadith, poetry, books…) as the Editor's does.
  const { openLink } = useOpenStudyLink();
  const current = useRef({ books, lang, openLink, t });
  useLayoutEffect(() => { current.current = { books, lang, openLink, t }; }, [books, lang, openLink, t]);
  const toast = useToastOptional();
  const needed = useSyncExternalStore(subscribeDemand, getDemand, getServerDemand);
  const warn = useRef((_why: 'kind' | 'size') => {});
  useEffect(() => { warn.current = why => toast?.showToast({ message: t(why === 'size' ? 'notePictureTooLarge' : 'noteFilesNotKept'), type: 'warning', duration: 8000 }); });
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    quickNoteFrame.setAppearance({ theme, lang, dir, fontScale: 1 });
  }, [theme, lang, dir]);

  useLayoutEffect(() => {
    if (!needed) return;
    const win = window as QuickNoteBridgeWindow;
    let cards = 0;
    quoteInline(); // loads the choice now, so the first insertion already follows it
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
        // KEY-836: a lecture's picture from before KEY-831 is still a file of its own.
        get: async id => {
          const shot = await lectureShotFile(id);
          return shot === undefined ? window.electronAPI.researchEditor.blobs.get(id) : shot;
        },
        set: async (id, value) => {
          const picture = PICTURE_TYPES[value.type], size = value.bytes.byteLength;
          const why = picture ? size > MAX_PICTURE_BYTES ? 'size' : null : !quickNoteFrame.keepsFiles() ? 'kind' : size > MAX_NOTE_FILE_BYTES ? 'size' : null;
          if (why) { warn.current(why); throw new Error('picture-not-kept'); }
          return window.electronAPI.researchEditor.blobs.set(id, value);
        },
        delete: async () => {},
        list: () => window.electronAPI.researchEditor.blobs.list(),
      },
      sources: createResearchSourceSearch(
        window.electronAPI,
        () => current.current.books,
        url => current.current.openLink(url),
        id => {
          const key = collectionKeys[id as keyof typeof collectionKeys];
          return key ? translations[current.current.lang][key] : id;
        },
        () => current.current.lang,
      ),
      // KEY-758: the user's choice of card or sentence for an ayah, hadith or poem; present, so cards offer the move.
      quoteInline: () => quoteInline(),
      // KEY-819: a link to a source reads as its citation.
      citation: (target, label) => cite(target, label, current.current),
      passage: passageOf,
      // KEY-836: a web card has the page's own title, as in the Editor.
      linkPreview: url => window.electronAPI.researchEditor.linkPreview?.(url) ?? Promise.resolve({ title: null, description: null, icon: null, image: null }),
      // KEY-836: another note, live in this one, as the Editor has it.
      notes: noteSummaries((target, label) => cite(target, label, current.current), id => current.current.openLink(`note:${id}`)),
      // KEY-757: a recording in a note plays here and shows its transcript, as in the research editor.
      voiceNotes: {
        get: id => window.electronAPI.voiceNotes.get(id),
        getAudioUrl: async id => {
          const p = await window.electronAPI.voiceNotes.getAudioPath(id);
          return p ? localAssetUrl(p) : null;
        },
        updateTranscript: (id, cues) => window.electronAPI.voiceNotes.updateTranscript(id, cues),
        applyCleaned: (id, cleaned) => window.electronAPI.voiceNotes.applyCleaned(id, cleaned),
        restoreOriginal: id => window.electronAPI.voiceNotes.restoreOriginal(id),
        getCleanupProviderInfo: () => window.electronAPI.voiceNotes.getCleanupProviderInfo(),
        runCleanup: request => window.electronAPI.voiceNotes.runCleanup(request),
        cancelCleanup: jobId => window.electronAPI.voiceNotes.cancelCleanup(jobId),
        onCleanupProgress: cb => window.electronAPI.voiceNotes.onCleanupProgress(cb),
        retranscribe: (id, opts) => retranscribeVoiceNote(id, opts.language, opts.model, { signal: opts.signal, onProgress: opts.onProgress }),
        transcriptionStatus: () => currentEdition().featuresSoon.includes('transcription')
          ? Promise.resolve({ available: false, soon: true, binaryFound: false, modelFound: false, root: '', binaryPath: '', selectedModel: '', modelPath: null, models: [] })
          : window.electronAPI.transcription.status(),
        // "Voice" in the "/" menu: the note that has the editor opens its recorder.
        requestRecord: () => { window.dispatchEvent(new CustomEvent('baglib:note-record')); },
        // The block asks first ("Delete this voice recording and its audio file?").
        remove: id => window.electronAPI.voiceNotes.remove(id),
        subscribe: listener => {
          const handler = (event: Event) => {
            const voiceId = (event as CustomEvent<{ voiceId?: string }>).detail?.voiceId;
            if (voiceId) listener(voiceId);
          };
          window.addEventListener('baglib:voice-transcript-finalized', handler);
          return () => window.removeEventListener('baglib:voice-transcript-finalized', handler);
        },
      },
      quickNote: {
        onMarkdownChange: md => {
          quickNoteFrame.emitMarkdownChange(md);
          // A note kept as text alone has no place for other files: they would be gone when it is opened again (KEY-505).
          const held = iframeRef.current?.contentDocument?.querySelectorAll('affine-attachment').length ?? 0;
          if (held > cards && !quickNoteFrame.keepsFiles()) warn.current('kind');
          cards = held;
        },
        onHashQuery: query => quickNoteFrame.emitHashQuery(query),
        onFormatState: state => quickNoteFrame.emitFormatState(state),
        onSaveShortcut: () => quickNoteFrame.emitSaveShortcut(),
        onDocChange: () => quickNoteFrame.emitDocChange(),
      },
    };
    quickNoteFrame.prepare = readyFacts;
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
  }, [needed]);

  if (!needed) return null;

  return (
    <iframe
      ref={iframeRef}
      data-quicknote-frame
      title={t('dashScratchpadTitle')}
      src="/research-editor/index.html?mode=quicknote"
      onLoad={event => {
        const frame = event.currentTarget.contentWindow;
        if (!frame) return;
        lendFonts(frame as Window & typeof globalThis);
        frame.document.addEventListener('scroll', event => { const box = event.target as HTMLElement; if (box.matches?.('.affine-page-viewport')) quickNoteFrame.emitScroll(box.scrollTop, box.scrollHeight - box.clientHeight); }, { capture: true, passive: true });
        // Files are put in here, so that a picture copied from a page is the picture itself and not its web address,
        // and a file a note cannot keep is refused before it is shown.
        const take = (action: Event, data: DataTransfer | null, dropped = false) => {
          const files = [...data?.files ?? []];
          if (!files.length) return;
          // Text copied with a picture of itself (from Word, for instance) is pasted as text.
          if (data!.types.includes('text/plain')) return;
          const html = data!.getData('text/html');
          if (html && new DOMParser().parseFromString(html, 'text/html').body.textContent?.trim()) return;
          const { pictures, refused } = keptPictures(files, quickNoteFrame.keepsFiles());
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
