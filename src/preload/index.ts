import type { ResearchEditorAPI } from '../shared/research-editor';
import type { ShamelaCatalogue, ShamelaDownloadResult, ShamelaOnDisk, ShamelaStatus } from '../shared/shamela-books';
import type { AnnasDownloadRequest, AnnasDownloadResult, AnnasDownloadStatus } from '../shared/annas-download';
import type { ManuscriptsAPI } from '../shared/manuscripts';
import type { AdvancedAPI, RebuildProgress } from '../shared/catalog-export';
import type { NotificationRecord } from '../shared/notifications';
import type { NotificationsAPI } from '../shared/notification-sources';
import { contextBridge, ipcRenderer as _electronIpcRenderer, webUtils } from 'electron';
import { ADDON_DISABLED_ERROR, addonIdForIpcChannel } from '../shared/addons';

// KEY-763: when an optional add-on is disabled at launch, its IPC registrar is deferred rather than loaded.
// Any direct invoke to that add-on's unregistered channel still surfaces the standard `addon-disabled` error.
// Methods delegate lazily so Node-only tests importing `API` without Electron's runtime ipcRenderer still load.
const ipcRenderer = {
  invoke: ((channel: string, ...args: unknown[]) =>
    _electronIpcRenderer.invoke(channel, ...args).catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err ?? '');
      if (/No handler registered/i.test(msg) && addonIdForIpcChannel(channel)) {
        throw new Error(`Error invoking remote method '${channel}': Error: ${ADDON_DISABLED_ERROR}`);
      }
      throw err;
    })) as typeof _electronIpcRenderer.invoke,
  on: ((...args: Parameters<typeof _electronIpcRenderer.on>) => _electronIpcRenderer.on(...args)) as typeof _electronIpcRenderer.on,
  once: ((...args: Parameters<typeof _electronIpcRenderer.once>) => _electronIpcRenderer.once(...args)) as typeof _electronIpcRenderer.once,
  off: ((...args: Parameters<typeof _electronIpcRenderer.off>) => _electronIpcRenderer.off(...args)) as typeof _electronIpcRenderer.off,
  send: ((...args: Parameters<typeof _electronIpcRenderer.send>) => _electronIpcRenderer.send(...args)) as typeof _electronIpcRenderer.send,
  sendSync: ((...args: Parameters<typeof _electronIpcRenderer.sendSync>) => _electronIpcRenderer.sendSync(...args)) as typeof _electronIpcRenderer.sendSync,
  removeListener: ((...args: Parameters<typeof _electronIpcRenderer.removeListener>) => _electronIpcRenderer.removeListener(...args)) as typeof _electronIpcRenderer.removeListener,
  removeAllListeners: ((...args: Parameters<typeof _electronIpcRenderer.removeAllListeners>) => _electronIpcRenderer.removeAllListeners(...args)) as typeof _electronIpcRenderer.removeAllListeners,
};
import type { SunnahAPI } from '../shared/types/sunnah';
import type { QuranAPI } from '../shared/types/quran';
import type { AthanAPI, AthanAlertPayload, PrayerStatusSnapshot } from '../shared/types/athan';
import type { StudyNoteInput } from '../shared/study-notes';
import type { PdfEditorAPI } from '../shared/types/pdf-editor';
import type { PdfCloudAPI } from '../shared/types/pdf-cloud';
import type { DriveBackupAPI, DriveBackupProgress } from '../shared/drive-backup';
import type { PdfCollaborationAPI } from '../shared/types/pdf-collaboration';

const notifications: NotificationsAPI = {
  history: () => ipcRenderer.invoke('notifications:history'),
  action: (id, action) => ipcRenderer.invoke('notifications:action', id, action),
  clear: source => ipcRenderer.invoke('notifications:clear', source),
  seenAt: () => ipcRenderer.invoke('notifications:seen-at'),
  markSeen: () => ipcRenderer.invoke('notifications:mark-seen'),
  systemSound: () => ipcRenderer.invoke('notifications:system-sound'),
  setContext: context => ipcRenderer.invoke('notifications:context', context),
  onReceived: callback => {
    const handler = (_: unknown, record: NotificationRecord) => callback(record);
    ipcRenderer.on('notifications:received', handler);
    return () => { ipcRenderer.removeListener('notifications:received', handler); };
  },
  onOpen: callback => {
    const handler = (_: unknown, record: NotificationRecord) => callback(record);
    ipcRenderer.on('notifications:open', handler);
    return () => { ipcRenderer.removeListener('notifications:open', handler); };
  },
  lockState: () => ipcRenderer.invoke('notifications:lock-state'),
  lockBypass: () => ipcRenderer.invoke('notifications:lock-bypass'),
  onLockChanged: callback => {
    const handler = (_: unknown, status: import('../shared/quiet-times').LockStatus) => callback(status);
    ipcRenderer.on('notifications:lock-changed', handler);
    return () => { ipcRenderer.removeListener('notifications:lock-changed', handler); };
  },
};

const athan: AthanAPI = {
  notificationHistory: () => ipcRenderer.invoke('notifications:history'),
  notificationAction: (id, action) => ipcRenderer.invoke('notifications:action', id, action),
  setNotificationContext: context => ipcRenderer.invoke('notifications:context', context),
  onNotification: callback => {
    const handler = (_: unknown, record: NotificationRecord) => callback(record);
    ipcRenderer.on('notifications:received', handler);
    return () => { ipcRenderer.removeListener('notifications:received', handler); };
  },
  onNotificationOpen: callback => {
    const handler = (_: unknown, record: NotificationRecord) => callback(record);
    ipcRenderer.on('notifications:open', handler);
    return () => { ipcRenderer.removeListener('notifications:open', handler); };
  },
  getState: () => ipcRenderer.invoke('athan:get-state'),
  updateSettings: (partial) => ipcRenderer.invoke('athan:update-settings', partial),
  detectAutoLocation: () => ipcRenderer.invoke('athan:detect-auto-location'),
  syncMawaqit: (mosqueIdOrSlug) => ipcRenderer.invoke('athan:sync-mawaqit', mosqueIdOrSlug),
  triggerTestAlert: (prayer, type) => ipcRenderer.invoke('athan:trigger-test-alert', prayer, type),
  toggleMiniWidget: () => ipcRenderer.invoke('athan:toggle-mini-widget'),
  chooseRecording: () => ipcRenderer.invoke('athan:choose-recording'),
  listRecordings: () => ipcRenderer.invoke('athan:recordings-list'),
  downloadRecording: (id) => ipcRenderer.invoke('athan:recording-download', id),
  cancelRecording: (id) => ipcRenderer.invoke('athan:recording-cancel', id),
  useRecording: (id) => ipcRenderer.invoke('athan:recording-use', id),
  deleteRecording: (id) => ipcRenderer.invoke('athan:recording-delete', id),
  onRecordingProgress: (callback) => {
    const sub = (_: unknown, data: { id: string; received: number; total: number }) => callback(data);
    ipcRenderer.on('athan:recording-progress', sub);
    return () => { ipcRenderer.removeListener('athan:recording-progress', sub); };
  },
  onAlert: (callback) => {
    const sub = (_: unknown, payload: AthanAlertPayload) => callback(payload);
    ipcRenderer.on('athan:alert', sub);
    return () => { ipcRenderer.removeListener('athan:alert', sub); };
  },
  onStateChanged: (callback) => {
    const sub = (_: unknown, state: PrayerStatusSnapshot) => callback(state);
    ipcRenderer.on('athan:state-changed', sub);
    return () => { ipcRenderer.removeListener('athan:state-changed', sub); };
  },
};

const quranOnline: import('../shared/quran-online').QuranOnlineAPI = {
  state: () => ipcRenderer.invoke('quran-online:state'),
  setEnabled: enabled => ipcRenderer.invoke('quran-online:set-enabled', enabled),
  editions: kind => ipcRenderer.invoke('quran-online:editions', kind),
  text: query => ipcRenderer.invoke('quran-online:text', query),
  search: query => ipcRenderer.invoke('quran-online:search', query),
};

const quran: QuranAPI = {
  khatmahList: () => ipcRenderer.invoke('quran:khatmah-list'),
  khatmahMutate: query => ipcRenderer.invoke('quran:khatmah-mutate', query),
  signIn: () => ipcRenderer.invoke('quran:sign-in'),
  signInState: () => ipcRenderer.invoke('quran:sign-in-state'),
  signOut: () => ipcRenderer.invoke('quran:sign-out'),
  inspectAyah: query => ipcRenderer.invoke('quran:inspect-ayah', query),
  downloadBatch: ids => ipcRenderer.invoke('quran:download-batch', ids),
  downloadRecitation: query => ipcRenderer.invoke('quran:download-recitation', query),
  copyText: text => ipcRenderer.invoke('quran:copy', text),
  readerCatalog: () => ipcRenderer.invoke('quran:reader-catalog'),
  read: query => ipcRenderer.invoke('quran:read', query),
  phrase: query => ipcRenderer.invoke('quran:phrase', query),
  wordFamily: word => ipcRenderer.invoke('quran:word-family', word),
  renderings: query => ipcRenderer.invoke('quran:renderings', query),
  searchAyahs: query => ipcRenderer.invoke('quran:search-ayahs', query),
  frequency: query => ipcRenderer.invoke('quran:frequency', query),
  frequencyPlaces: query => ipcRenderer.invoke('quran:frequency-places', query),
  commentary: query => ipcRenderer.invoke('quran:commentary', query),
  mushafPage: query => ipcRenderer.invoke('quran:mushaf-page', query),
  mushafPageForAyah: query => ipcRenderer.invoke('quran:mushaf-page-for-ayah', query),
  recitationAudio: query => ipcRenderer.invoke('quran:recitation-audio', query),
  recitationSurah: query => ipcRenderer.invoke('quran:recitation-surah', query),
  cacheAudio: query => ipcRenderer.invoke('quran:cache-audio', query),
  surahAudioStatus: query => ipcRenderer.invoke('quran:surah-audio-status', query),
  downloadSurahAudio: query => ipcRenderer.invoke('quran:download-surah-audio', query),
  surahIntro: query => ipcRenderer.invoke('quran:surah-intro', query),
  ayahThemes: query => ipcRenderer.invoke('quran:ayah-themes', query),
  morphology: query => ipcRenderer.invoke('quran:morphology', query),
  mutashabihat: query => ipcRenderer.invoke('quran:mutashabihat', query),
  ayahTopics: query => ipcRenderer.invoke('quran:ayah-topics', query),
  searchTopics: query => ipcRenderer.invoke('quran:search-topics', query),
  topicList: query => ipcRenderer.invoke('quran:topic-list', query),
  ayahLines: query => ipcRenderer.invoke('quran:ayah-lines', query),
  topics: query => ipcRenderer.invoke('quran:topics', query),
  mushafPagesForAyahs: query => ipcRenderer.invoke('quran:mushaf-pages-for-ayahs', query),
  structure: () => ipcRenderer.invoke('quran:structure'),
  similarAyahs: query => ipcRenderer.invoke('quran:similar-ayahs', query),
  setup: ids => ipcRenderer.invoke('quran:setup', ids),
  library: query => ipcRenderer.invoke('quran:library', query),
  refresh: category => ipcRenderer.invoke('quran:refresh', category),
  download: id => ipcRenderer.invoke('quran:download', id),
  importFile: id => ipcRenderer.invoke('quran:import', id),
  cancel: id => ipcRenderer.invoke('quran:cancel', id),
  remove: id => ipcRenderer.invoke('quran:remove', id),
  chooseDirectory: () => ipcRenderer.invoke('quran:directory'),
  onChanged: listener => { const handler = () => listener(); ipcRenderer.on('quran:changed', handler); return () => { ipcRenderer.removeListener('quran:changed', handler); }; },
};

const sunnah: SunnahAPI = {
  share: text => ipcRenderer.invoke('sunnah:share', text),
  catalog: () => ipcRenderer.invoke('sunnah:catalog'),
  research: id => ipcRenderer.invoke('sunnah:research', id),
  places: ids => ipcRenderer.invoke('sunnah:places', ids),
  openSource: (id, kind) => ipcRenderer.invoke('sunnah:source', id, kind),
  narrator: id => ipcRenderer.invoke('sunnah:narrator', id),
  search: query => ipcRenderer.invoke('sunnah:search', query),
  phrase: query => ipcRenderer.invoke('sunnah:phrase', query),
  pairs: query => ipcRenderer.invoke('sunnah:pairs', query),
  narratorSearch: text => ipcRenderer.invoke('sunnah:narrator-search', text),
  narratorConnection: (from, to) => ipcRenderer.invoke('sunnah:narrator-connection', from, to),
  statistics: () => ipcRenderer.invoke('sunnah:statistics'),
  importCorpus: language => ipcRenderer.invoke('sunnah:import', language),
  chapter: (collection, number) => ipcRenderer.invoke('sunnah:chapter', collection, number),
};

const manuscripts: ManuscriptsAPI = {
  list: () => ipcRenderer.invoke('manuscripts:list'),
  documents: (id) => ipcRenderer.invoke('manuscripts:documents', id),
};

let windowReadyPromise: Promise<import('../shared/workspace-window-transfer').WorkspaceWindowInfo> | undefined;
export const API = {
  // AnkiConnect through the main process: it refuses BagLib's page origins when called directly.
  ankiConnect: (payload: { action: string; version: number; params?: Record<string, unknown> }): Promise<{ ok: boolean; status: number; body?: unknown; error?: string }> =>
    ipcRenderer.invoke('pkm:anki-connect', payload),
  researchEditor: {
    available: () => ipcRenderer.invoke('researchEditor.available'),
    blobs: {
      get: id => ipcRenderer.invoke('researchEditor.blob.get', id),
      set: (id, value) => ipcRenderer.invoke('researchEditor.blob.set', id, value),
      delete: id => ipcRenderer.invoke('researchEditor.blob.delete', id),
      list: () => ipcRenderer.invoke('researchEditor.blob.list'),
    },
    linkPreview: (url: string) => ipcRenderer.invoke('researchEditor.linkPreview', url),
  } satisfies ResearchEditorAPI,
  manuscripts,
  notifications,
  athan,
  quran,
  quranOnline,
  sunnah,
  poetry: {
    saveKnowledge: (input: import('../shared/types/poetry').PoetrySaveInput): ReturnType<import('../shared/types/poetry').PoetryAPI['saveKnowledge']> => ipcRenderer.invoke('poetry:save-knowledge', input),
    saved: (offset?: number): ReturnType<import('../shared/types/poetry').PoetryAPI['saved']> => ipcRenderer.invoke('poetry:saved', offset),
    provision: (): ReturnType<import('../shared/types/poetry').PoetryAPI['provision']> => ipcRenderer.invoke('poetry:provision'),
    status: (): ReturnType<import('../shared/types/poetry').PoetryAPI['status']> => ipcRenderer.invoke('poetry:status'),
    importPack: (language: 'ar' | 'en'): ReturnType<import('../shared/types/poetry').PoetryAPI['importPack']> => ipcRenderer.invoke('poetry:import-pack', language),
    cancelImport: (): ReturnType<import('../shared/types/poetry').PoetryAPI['cancelImport']> => ipcRenderer.invoke('poetry:import-cancel'),
    importBundled: (): ReturnType<import('../shared/types/poetry').PoetryAPI['importBundled']> => ipcRenderer.invoke('poetry:import-bundled'),
    poets: (query: import('../shared/types/poetry').PoetQuery): ReturnType<import('../shared/types/poetry').PoetryAPI['poets']> => ipcRenderer.invoke('poetry:poets', query),
    facets: (language?: 'ar' | 'en'): ReturnType<import('../shared/types/poetry').PoetryAPI['facets']> => ipcRenderer.invoke('poetry:facets', language),
    variants: (): ReturnType<import('../shared/types/poetry').PoetryAPI['variants']> => ipcRenderer.invoke('poetry:variants'),
    search: (query: import('../shared/types/poetry').PoetryQuery): ReturnType<import('../shared/types/poetry').PoetryAPI['search']> => ipcRenderer.invoke('poetry:search', query),
    word: (word: string): ReturnType<import('../shared/types/poetry').PoetryAPI['word']> => ipcRenderer.invoke('poetry:word', word),
    phrase: (query: import('../shared/phrase-search').PhraseQuery): ReturnType<import('../shared/types/poetry').PoetryAPI['phrase']> => ipcRenderer.invoke('poetry:phrase', query),
    detail: (id: number): ReturnType<import('../shared/types/poetry').PoetryAPI['detail']> => ipcRenderer.invoke('poetry:detail', id),
    narrations: (poemId: number): ReturnType<import('../shared/types/poetry').PoetryAPI['narrations']> => ipcRenderer.invoke('poetry:narrations', poemId),
    importNarrationFile: (input: Parameters<import('../shared/types/poetry').PoetryAPI['importNarrationFile']>[0]): ReturnType<import('../shared/types/poetry').PoetryAPI['importNarrationFile']> => ipcRenderer.invoke('poetry:narration-import-file', input),
    saveNarrationRecording: (input: Parameters<import('../shared/types/poetry').PoetryAPI['saveNarrationRecording']>[0]): ReturnType<import('../shared/types/poetry').PoetryAPI['saveNarrationRecording']> => ipcRenderer.invoke('poetry:narration-save-recording', input),
    addNarrationLink: (input: Parameters<import('../shared/types/poetry').PoetryAPI['addNarrationLink']>[0]): ReturnType<import('../shared/types/poetry').PoetryAPI['addNarrationLink']> => ipcRenderer.invoke('poetry:narration-add-link', input),
    deleteNarration: (id: string): ReturnType<import('../shared/types/poetry').PoetryAPI['deleteNarration']> => ipcRenderer.invoke('poetry:narration-delete', id),
  },
  getSystemInfo: () => ipcRenderer.invoke('system:get-info') as Promise<{ platform: string; arch: string; version: string; dataLocation: string; logsLocation: string }>,
  openLogsFolder: () => ipcRenderer.invoke('system:open-logs') as Promise<string>,
  reportRendererError: (payload: { event: 'window.onerror' | 'unhandledrejection'; message: string; stack?: string; source?: string; line?: number; column?: number }) =>
    ipcRenderer.invoke('system:report-renderer-error', payload) as Promise<boolean>,
  openFileDialog: () => ipcRenderer.invoke('system:open-file-dialog', document.documentElement.lang),
  locateBookFile: (formatHint?: string) => ipcRenderer.invoke('system:locate-book-file', document.documentElement.lang, formatHint) as Promise<string | null>,
  fileExists: (filePath: string) => ipcRenderer.invoke('system:file-exists', filePath) as Promise<boolean>,
  openFilesDialog: () => ipcRenderer.invoke('system:open-files-dialog', document.documentElement.lang),
  openDirectoryDialog: () => ipcRenderer.invoke('system:open-directory-dialog', document.documentElement.lang),
  getPathForFile: (file: File & { path?: string }): string => {
    try {
      if (webUtils && typeof webUtils.getPathForFile === 'function') {
        const p = webUtils.getPathForFile(file);
        if (p && typeof p === 'string' && p.trim().length > 0) {
          return p;
        }
      }
    } catch (e) {
      console.warn('[preload] webUtils.getPathForFile error:', e);
    }
    return file?.path || '';
  },
  saveDroppedFileBuffer: (name: string, buffer: Uint8Array) =>
    ipcRenderer.invoke('system:save-file-buffer', { name, buffer }),
  readPdfBase64: (filePath: string) => ipcRenderer.invoke('system:read-pdf-base64', filePath),
  renderDocxViewPdf: (filePath: string) => ipcRenderer.invoke('system:render-docx-view-pdf', filePath) as Promise<{ pdfPath: string; cached: boolean } | null>,
  cancelSlashSearch: (requestId: string) => ipcRenderer.invoke('slash:cancel', requestId),
  extractPdfText: (filePath: string, password?: string) => ipcRenderer.invoke('system:extract-pdf-text', filePath, password),

  advanced: {
    exportCatalog: (format, language) => ipcRenderer.invoke('advanced:export', format, language),
    health: () => ipcRenderer.invoke('advanced:health'),
    query: sql => ipcRenderer.invoke('advanced:query', sql),
    cancelQuery: () => ipcRenderer.invoke('advanced:query-cancel'),
    prepareReset: (phrase, language) => ipcRenderer.invoke('advanced:prepare-reset', phrase, language),
    keptLibraries: () => ipcRenderer.invoke('advanced:kept'),
    preparePutBack: name => ipcRenderer.invoke('advanced:prepare-put-back', name),
    rebuildSearch: () => ipcRenderer.invoke('advanced:rebuild'),
    onRebuildProgress: callback => {
      const handler = (_: unknown, progress: RebuildProgress) => callback(progress);
      ipcRenderer.on('advanced:rebuild-progress', handler);
      return () => { ipcRenderer.removeListener('advanced:rebuild-progress', handler); };
    },
  } satisfies AdvancedAPI,
  // Database
  getDatabaseStatus: () => ipcRenderer.invoke('database:get-status'),
  getAllBooks: () => ipcRenderer.invoke('library:get-all-books'),
  getBookDetailSummary: (workId: string): Promise<import('../shared/types/work').BookDetailSummary | null> => ipcRenderer.invoke('library:get-detail-summary', workId),
  getBookSource: (workId: string, sourceId: string): Promise<import('../shared/types/work').BookItem | null> => ipcRenderer.invoke('library:get-book-source', workId, sourceId),
  addBook: (bookData: unknown) => ipcRenderer.invoke('library:add-book', bookData),
  updateBook: (bookData: unknown) => ipcRenderer.invoke('library:update-book', bookData),
  deleteBook: (bookId: string, permanent?: boolean) => ipcRenderer.invoke('library:delete-book', bookId, permanent),
  restoreBook: (bookId: string) => ipcRenderer.invoke('library:restore-book', bookId),
  permanentlyDeleteBook: (bookId: string) => ipcRenderer.invoke('library:permanently-delete', bookId),
  getTrashWorks: () => ipcRenderer.invoke('library:get-trash-works'),
  getTrashCount: () => ipcRenderer.invoke('library:get-trash-count'),
  emptyTrash: () => ipcRenderer.invoke('library:empty-trash'),
  updateReadingStatus: (bookId: string, status: string, progress?: number) =>
    ipcRenderer.invoke('library:update-reading-status', bookId, status, progress),

  // Annotations, Highlights, Margin Notes & Freehand Ink (Story 2.1 / KEY-137)
  getAnnotations: (bookId: string) => ipcRenderer.invoke('library:get-annotations', bookId),
  getAllAnnotations: () => ipcRenderer.invoke('library:get-all-annotations'),
  saveAnnotation: (payload: unknown) => ipcRenderer.invoke('library:save-annotation', payload),
  deleteAnnotation: (annotationId: string) => ipcRenderer.invoke('library:delete-annotation', annotationId),
  getFilteredAnnotations: (filter: unknown) => ipcRenderer.invoke('library:get-filtered-annotations', filter),

  // Full-Text Search Engine (KEY-140)
  indexBookContent: (bookId: string, pages: unknown[]) => ipcRenderer.invoke('search:index-book-content', bookId, pages),
  indexLectureTranscript: (lectureId: string, cues: unknown[]) => ipcRenderer.invoke('search:index-lecture-transcript', lectureId, cues),
  reindexPageContent: (bookId: string, page: import('../shared/types/full-text-search').IndexedBookPage) => ipcRenderer.invoke('search:reindex-page-content', bookId, page),
  getPageContent: (bookId: string, pageNumber: number) => ipcRenderer.invoke('search:get-page-content', bookId, pageNumber),
  deleteBookContentIndex: (bookId: string) => ipcRenderer.invoke('search:delete-book-content', bookId),
  isBookIndexed: (bookId: string) => ipcRenderer.invoke('search:is-book-indexed', bookId),
  searchLibraryFullText: (query: string, options?: Omit<import('../shared/types/full-text-search').LibraryFtsQuery, 'query'>) => ipcRenderer.invoke('search:library-full-text', query, options),
  searchLibraryFullTextCount: (query: string, options?: Omit<import('../shared/types/full-text-search').LibraryFtsQuery, 'query'>): Promise<number> => ipcRenderer.invoke('search:library-full-text-count', query, options),
  searchIndex: {
    status: (): Promise<import('../shared/types/full-text-search').SearchIndexStatus> => ipcRenderer.invoke('search:index-status'),
    request: (bookId: string): Promise<void> => ipcRenderer.invoke('search:index-request', bookId),
    setAll: (on: boolean): Promise<void> => ipcRenderer.invoke('search:index-all', on),
    getBookTextStatus: (bookId: string): Promise<import('../shared/book-text-status').BookTextStatusRecord | null> => ipcRenderer.invoke('search:book-text-status', bookId),
    unsearchedSummary: (): Promise<import('../shared/book-text-status').BookTextStatusSummary> => ipcRenderer.invoke('search:unsearched-books'),
    onChanged: (callback: () => void) => { const listener = () => callback(); ipcRenderer.on('search:index-changed', listener); return () => { ipcRenderer.removeListener('search:index-changed', listener); }; },
  },
  getFtsStats: () => ipcRenderer.invoke('search:get-fts-stats'),

  // Local OCR Engine for Scanned Documents & Manuscripts (Story 3.2 / KEY-141)
  saveReaderPicture: (picture: { bytes: Uint8Array; type: string; name: string }): Promise<boolean> => ipcRenderer.invoke('reader:save-picture', picture),
  ocrIsSupported: () => ipcRenderer.invoke('ocr:is-supported'),
  ocrGetEngineInfo: () => ipcRenderer.invoke('ocr:get-engine-info'),
  ocrGetEngines: () => ipcRenderer.invoke('ocr:get-engines'),
  ocrGetPreferredEngine: () => ipcRenderer.invoke('ocr:get-preferred-engine'),
  ocrGetLayout: (): Promise<'lines' | 'columns'> => ipcRenderer.invoke('ocr:get-layout'),
  ocrSetLayout: (layout: 'lines' | 'columns'): Promise<'lines' | 'columns'> => ipcRenderer.invoke('ocr:set-layout', layout),
  ocrSetPreferredEngine: (engine: import('../shared/types/ocr').OcrEngineId) => ipcRenderer.invoke('ocr:set-preferred-engine', engine),
  ocrDownloadModel: () => ipcRenderer.invoke('ocr:download-model'),
  onOcrDownloadProgress: (callback: (payload: import('../shared/types/ocr').OcrModelDownloadProgress) => void) => {
    const subscription = (_: unknown, value: Parameters<typeof callback>[0]) => callback(value);
    ipcRenderer.on('ocr:download-progress', subscription);
    return () => { ipcRenderer.removeListener('ocr:download-progress', subscription); };
  },
  ocrGetAvailableLanguages: () => ipcRenderer.invoke('ocr:get-available-languages'),
  ocrRecognizePage: (params: import('../shared/types/ocr').OcrRecognizePageParams) =>
    ipcRenderer.invoke('ocr:recognize-page', params),
  ocrRecognizeDocument: (params: import('../shared/types/ocr').OcrRecognizeDocumentParams) =>
    ipcRenderer.invoke('ocr:recognize-document', params),
  ocrCancel: (bookIdOrPath?: string) => ipcRenderer.invoke('ocr:cancel', bookIdOrPath),
  onOcrProgress: (callback: (payload: import('../shared/types/ocr').OcrProgressPayload) => void) => {
    const subscription = (_: unknown, value: Parameters<typeof callback>[0]) => callback(value);
    ipcRenderer.on('ocr:progress', subscription);
    return () => { ipcRenderer.removeListener('ocr:progress', subscription); };
  },

  // Pluggable Offline Dictionary & Encyclopedia Lookup (Story 3.3 / KEY-142 / KEY-413)
  dictionaryLookup: (word: string, options?: { lang?: string; uiLang?: 'ar' | 'en'; includeWikipedia?: boolean; science?: string; workId?: string }) =>
    ipcRenderer.invoke('dictionary:lookup', word, options),
  dictionaryShamela: (choose?: boolean): Promise<import('../shared/types/dictionary').ShamelaLibrary | null> => ipcRenderer.invoke('dictionary:shamela', choose === true),
  dictionaryShamelaImport: (ids: string[], science?: string): Promise<import('../shared/types/dictionary').ShamelaImportResult> => ipcRenderer.invoke('dictionary:shamela-import', ids, science),
  onDictionaryShamelaProgress: (listener: (progress: import('../shared/types/dictionary').ShamelaImportProgress) => void): (() => void) => {
    const handler = (_event: unknown, progress: import('../shared/types/dictionary').ShamelaImportProgress) => listener(progress);
    ipcRenderer.on('dictionary:shamela-progress', handler);
    return () => { ipcRenderer.removeListener('dictionary:shamela-progress', handler); };
  },
  dictionaryChooseImport: (science?: string) => ipcRenderer.invoke('dictionary:choose-import', science),
  dictionarySetScience: (id: string, science: string | null) => ipcRenderer.invoke('dictionary:set-science', id, science),
  dictionaryWikipedia: (word: string, lang?: string) =>
    ipcRenderer.invoke('dictionary:wikipedia', word, lang),
  wikipediaSearch: (query: string, lang?: 'ar' | 'en', limit?: number): Promise<import('../shared/types/dictionary').WikipediaSearchResult> =>
    ipcRenderer.invoke('dictionary:wikipedia-search', query, lang, limit),
  peopleSearch: (query: string, limit?: number): Promise<{ ok: true; data: import('../shared/types/dictionary').PersonSearchItem[] } | { ok: false; error: string }> =>
    ipcRenderer.invoke('people:search', query, limit),
  personDetail: (target: string): Promise<{ ok: true; data: import('../shared/types/dictionary').PersonDetail | null } | { ok: false; error: string }> =>
    ipcRenderer.invoke('people:detail', target),
  dictionaryList: (lang?: 'ar' | 'en') => ipcRenderer.invoke('dictionary:list', lang),
  dictionaryImport: (options: import('../shared/types/dictionary').ImportDictionaryOptions) =>
    ipcRenderer.invoke('dictionary:import', options),
  dictionaryDelete: (id: string) => ipcRenderer.invoke('dictionary:delete', id),
  dictionaryToggle: (id: string, isEnabled: boolean) =>
    ipcRenderer.invoke('dictionary:toggle', id, isEnabled),
  dictionaryImportArabicLexicons: (options?: { sourcePath?: string; arEnDir?: string | null; lang?: 'ar' | 'en' }) =>
    ipcRenderer.invoke('dictionary:import-arabic-lexicons', options) as Promise<import('../shared/types/dictionary').DictionaryItem[] | null>,
  dictionaryRemoveArabicLexicons: () =>
    ipcRenderer.invoke('dictionary:remove-arabic-lexicons') as Promise<boolean>,
  dictionaryRootFamily: (dictId: string, entryId: number) =>
    ipcRenderer.invoke('dictionary:root-family', dictId, entryId) as Promise<import('../shared/types/dictionary').DictionaryRootFamily | null>,
  // KEY-414: suggestions, dictionary order, lookup history, Reading pad.
  dictionaryFeatures: {
    suggest: (query: string) => ipcRenderer.invoke('dictionary:suggest', query) as Promise<{ ok: true; data: string[] } | { ok: false; error: string }>,
    setOrder: (ids: string[]) => ipcRenderer.invoke('dictionary:set-order', ids) as Promise<{ ok: true; data: boolean } | { ok: false; error: string }>,
    history: () => ipcRenderer.invoke('dictionary:history') as Promise<{ ok: true; data: import('../shared/dictionary-features').LookupHistoryEntry[] } | { ok: false; error: string }>,
    addHistory: (entry: { word: string; dictionary?: string }) => ipcRenderer.invoke('dictionary:history-add', entry) as Promise<{ ok: true; data: import('../shared/dictionary-features').LookupHistoryEntry[] } | { ok: false; error: string }>,
    removeHistory: (word: string) => ipcRenderer.invoke('dictionary:history-remove', word) as Promise<{ ok: true; data: import('../shared/dictionary-features').LookupHistoryEntry[] } | { ok: false; error: string }>,
    clearHistory: () => ipcRenderer.invoke('dictionary:history-clear') as Promise<{ ok: true; data: import('../shared/dictionary-features').LookupHistoryEntry[] } | { ok: false; error: string }>,
  },
  onArabicLexiconsImportProgress: (callback: (progress: import('../shared/types/dictionary').ArabicLexiconsImportProgress) => void) => {
    const sub = (_: unknown, progress: Parameters<typeof callback>[0]) => callback(progress);
    ipcRenderer.on('dictionary:arabic-lexicons-progress', sub);
    return () => { ipcRenderer.removeListener('dictionary:arabic-lexicons-progress', sub); };
  },

  // Story 9 Pagination & Bulk Operations
  getPaginatedWorks: (options: import('../shared/types/library-views').WorkQueryOptions) =>
    ipcRenderer.invoke('library:get-paginated-works', options),
  bulkUpdateCategory: (input: { workIds: string[]; categoryId: string }) =>
    ipcRenderer.invoke('library:bulk-update-category', input),
  bulkUpdateShelf: (input: { workIds: string[]; shelf: string }) =>
    ipcRenderer.invoke('library:bulk-update-shelf', input) as Promise<{ success: boolean; updated: number; skipped: number; error?: string }>,
  bulkUpdateReadingStatus: (input: { workIds: string[]; readingStatus: string; readingProgress?: number }) =>
    ipcRenderer.invoke('library:bulk-update-reading-status', input),
  bulkAddTags: (input: { workIds: string[]; tags: string[] }) =>
    ipcRenderer.invoke('library:bulk-add-tags', input),
  bulkDelete: (input: { workIds: string[]; permanent?: boolean }) =>
    ipcRenderer.invoke('library:bulk-delete', input),
  bulkRestore: (input: { workIds: string[] }) =>
    ipcRenderer.invoke('library:bulk-restore', input),

  // Lending Management
  recordLoan: (workId: string, loanData: Partial<import('../shared/types/metadata').LendingRecord>) => ipcRenderer.invoke('library:record-loan', workId, loanData),
  returnLoan: (loanId: string, returnDate?: string, condition?: string) =>
    ipcRenderer.invoke('library:return-loan', loanId, returnDate, condition),
  getLendingHistory: (workId: string) => ipcRenderer.invoke('library:get-lending-history', workId),
  getActiveLoans: () => ipcRenderer.invoke('library:get-active-loans'),

  // Online Metadata & External Repositories (Story 5)
  searchLibgen: (query: string, maxResults?: number) =>
    ipcRenderer.invoke('library:search-libgen', query, maxResults),
  lookupLibgenHash: (hash: string, hashType?: 'md5' | 'sha1' | 'sha256') =>
    ipcRenderer.invoke('library:lookup-libgen-hash', hash, hashType),
  lookupLibgenIdentifier: (identifier: string, type?: 'isbn' | 'doi') =>
    ipcRenderer.invoke('library:lookup-libgen-identifier', identifier, type),
  downloadLibgen: (options: {
    md5: string;
    ipfsCid?: string;
    filename: string;
    expectedFormat?: string;
    expectedFilesize?: number;
  }) => ipcRenderer.invoke('library:download-libgen', options),
  onLibgenDownloadProgress: (callback: (progress: { md5: string; bytesTransferred: number; totalBytes: number; percent: number }) => void) => {
    const sub = (_: unknown, data: Parameters<typeof callback>[0]) => callback(data);
    ipcRenderer.on('libgen:download-progress', sub);
    return () => { ipcRenderer.removeListener('libgen:download-progress', sub); };
  },
  searchAnnasArchive: (query: string, maxResults?: number) =>
    ipcRenderer.invoke('library:search-annas', query, maxResults),
  downloadAnnas: (request: AnnasDownloadRequest): Promise<AnnasDownloadResult> =>
    ipcRenderer.invoke('library:download-annas', request),
  cancelAnnasDownload: (md5: string): Promise<boolean> => ipcRenderer.invoke('library:cancel-annas-download', md5),
  onAnnasDownloadStatus: (callback: (status: AnnasDownloadStatus) => void) => {
    const sub = (_: unknown, data: AnnasDownloadStatus) => callback(data);
    ipcRenderer.on('annas:download-status', sub);
    return () => { ipcRenderer.removeListener('annas:download-status', sub); };
  },
  /** KEY-798: the teaching book, added to the library if it isn't there. */
  ensureFirstBook: (lang: 'en' | 'ar'): Promise<import('../shared/types/work').BookItem> => ipcRenderer.invoke('first-book:ensure', lang),
  /** KEY-803: the two demo books in this language, added to the library if they aren't there. */
  ensureDemoBooks: (lang: 'en' | 'ar'): Promise<import('../shared/types/work').BookItem[]> => ipcRenderer.invoke('first-book:ensure-demo', lang),
  shamela: {
    catalogue: (): Promise<ShamelaCatalogue | null> => ipcRenderer.invoke('shamela:catalogue'),
    onDisk: (): Promise<ShamelaOnDisk> => ipcRenderer.invoke('shamela:on-disk'),
    openProgram: (): Promise<boolean> => ipcRenderer.invoke('shamela:open-program'),
    download: (id: number): Promise<ShamelaDownloadResult> => ipcRenderer.invoke('shamela:download', id),
    cancel: (id: number): Promise<boolean> => ipcRenderer.invoke('shamela:cancel', id),
    exportTable: (): Promise<{ saved: boolean; filePath?: string; error?: boolean }> => ipcRenderer.invoke('shamela:export'),
    onStatus: (callback: (status: ShamelaStatus) => void) => {
      const sub = (_: unknown, data: ShamelaStatus) => callback(data);
      ipcRenderer.on('shamela:status', sub);
      return () => { ipcRenderer.removeListener('shamela:status', sub); };
    },
  },
  searchBibliographic: (query: unknown, maxResults?: number) =>
    ipcRenderer.invoke('library:search-bibliographic', query, maxResults),
  getBibliographicDetails: (workId: string) =>
    ipcRenderer.invoke('library:get-bibliographic-details', workId),
  searchBibliographicByIsbn: (isbn: string) =>
    ipcRenderer.invoke('library:search-bibliographic-isbn', isbn),
  lookupMetadata: (params: { isbn?: string; title?: string; author?: string; query?: string; filePath?: string; filename?: string }) =>
    ipcRenderer.invoke('library:lookup-metadata', params),
  parseFilename: (filename: string) =>
    ipcRenderer.invoke('library:parse-filename', filename),
  resolveCover: (options: unknown) =>
    ipcRenderer.invoke('library:resolve-cover', options),
  extractOfflineMetadata: (params: { filePath?: string; filename?: string; offlineOnly?: boolean }) =>
    ipcRenderer.invoke('library:extract-offline-metadata', params),
  discoverMetadata: (params: { filePath?: string; filename?: string; title?: string; author?: string; isbn?: string; page?: number; deeper?: boolean; offlineOnly?: boolean }) =>
    ipcRenderer.invoke('library:discover-metadata', params),
  extractPdfCoverPages: (filePath: string) => ipcRenderer.invoke('library:extract-pdf-cover-pages', filePath),
  extractPdfCover: (filePath: string, pageIndex?: number) =>
    ipcRenderer.invoke('library:extract-pdf-cover', filePath, pageIndex),
  extractEpubCover: (filePath: string) =>
    ipcRenderer.invoke('library:extract-epub-cover', filePath),
  safeDownload: (url: string, filename: string) =>
    ipcRenderer.invoke('library:safe-download', url, filename),
  showItemInFolder: (filePath: string) =>
    ipcRenderer.invoke('library:show-item-in-folder', filePath),
  openFile: (filePath: string) =>
    ipcRenderer.invoke('library:open-file', filePath),
  openExternal: (url: string) =>
    ipcRenderer.invoke('system:open-external', url),
  getContentShieldStatus: () =>
    ipcRenderer.invoke('system:get-shield-status'),

  // Digital E-Book File Validation & Ingestion (Story 6)
  validateDigitalFile: (filePath: string) =>
    ipcRenderer.invoke('digital:validate-file', filePath),
  discoverDigitalFiles: (paths: string[]): Promise<import('../shared/types/digital-file').ImportFileDiscovery> => ipcRenderer.invoke('digital:discover-files', paths),
  validateDigitalFiles: (filePaths: string[]) =>
    ipcRenderer.invoke('digital:validate-files', filePaths),
  getSupportedDigitalFormats: () =>
    ipcRenderer.invoke('digital:get-supported-formats'),
  importDigitalFile: (options: import('../shared/types/digital-file').DigitalImportOptions) =>
    ipcRenderer.invoke('digital:import-file', options),
  importDigitalFiles: (optionsList: unknown[], jobId?: string) =>
    ipcRenderer.invoke('digital:import-files', optionsList, jobId),
  cancelDigitalImport: (jobId: string): Promise<boolean> =>
    ipcRenderer.invoke('digital:cancel-import', jobId),
  extractDigitalMetadata: (filePath: string, formatHint?: string) =>
    ipcRenderer.invoke('digital:extract-metadata', filePath, formatHint),
  checkDigitalDuplicates: (inputs: unknown[]) =>
    ipcRenderer.invoke('digital:check-duplicates', inputs),
  verifyFileStorage: (workId: string) =>
    ipcRenderer.invoke('digital:verify-file', workId),
  verifyAllFilesStorage: () =>
    ipcRenderer.invoke('digital:verify-files'),
  onDigitalImportProgress: (callback: (progress: import('../shared/types/digital-file').ImportProgressEvent) => void) => {
    const listener = (_e: unknown, progress: Parameters<typeof callback>[0]) => callback(progress);
    ipcRenderer.on('digital:import-progress', listener);
    return () => {
      ipcRenderer.removeListener('digital:import-progress', listener);
    };
  },

  // Settings > Storage: space used, limit, browser caches, moving the data folder (KEY-623)
  appStorage: {
    report: (fresh?: boolean): Promise<import('../shared/app-storage').AppStorageReport & { moveError?: string }> => ipcRenderer.invoke('app-storage:report', fresh === true),
    setLimit: (gb: number): Promise<import('../shared/app-storage').AppStorageReport> => ipcRenderer.invoke('app-storage:set-limit', gb),
    clearCaches: (): Promise<import('../shared/app-storage').AppStorageReport> => ipcRenderer.invoke('app-storage:clear-caches'),
    openFolder: (): Promise<string> => ipcRenderer.invoke('app-storage:open-folder'),
    chooseMove: (): Promise<import('../shared/app-storage').MoveCheckResult | null> => ipcRenderer.invoke('app-storage:choose-move'),
    moveBackCheck: (): Promise<import('../shared/app-storage').MoveCheckResult> => ipcRenderer.invoke('app-storage:move-back-check'),
    move: (target: string): Promise<import('../shared/app-storage').MoveCheckResult> => ipcRenderer.invoke('app-storage:move', target),
  },

  // Storage Management (Story 7 / KEY-7)
  storage: {
    getHealthSummary: () => ipcRenderer.invoke('storage:get-health-summary'),
    verifyAll: () => ipcRenderer.invoke('storage:verify-all'),
    verifyFile: (workId: string) => ipcRenderer.invoke('storage:verify-file', workId),
    relinkFile: (workId: string, newFilePath: string) =>
      ipcRenderer.invoke('storage:relink-file', workId, newFilePath),
    batchAutoRebind: (searchDirectory: string) =>
      ipcRenderer.invoke('storage:batch-auto-rebind', searchDirectory),
    getAnalytics: () => ipcRenderer.invoke('storage:get-analytics'),
    pruneDuplicate: (options: unknown) =>
      ipcRenderer.invoke('storage:prune-duplicate', options),
  },

  // Physical Library & Shelving (Story 8 / KEY-5)
  physical: {
    getLocations: () => ipcRenderer.invoke('physical:get-locations'),
    getInventoryStats: () => ipcRenderer.invoke('physical:get-inventory-stats'),
    updateLocation: (input: import('../shared/types/physical-library').UpdatePhysicalLocationInput) => ipcRenderer.invoke('physical:update-location', input),
  },

  // Lending Lifecycle & Borrowers (Story 8 / KEY-5)
  lending: {
    borrowBook: (input: import('../shared/types/physical-library').BorrowBookInput) => ipcRenderer.invoke('lending:borrow-book', input),
    returnBook: (input: import('../shared/types/physical-library').ReturnBookInput) => ipcRenderer.invoke('lending:return-book', input),
    checkOverdue: () => ipcRenderer.invoke('lending:check-overdue'),
    getHistory: (workId: string) => ipcRenderer.invoke('lending:get-history', workId),
    getAllLoans: (filter?: 'all' | 'active' | 'overdue' | 'returned') => ipcRenderer.invoke('lending:get-all-loans', filter),
    getBorrowers: () => ipcRenderer.invoke('lending:get-borrowers'),
  },


  // Categories & Tags (Story 10 / KEY-10)
  categories: {
    getTree: (options?: { includeCounts?: boolean }) =>
      ipcRenderer.invoke('categories:get-tree', options),
    getAll: () =>
      ipcRenderer.invoke('categories:get-all'),
    getBreadcrumbs: (categoryId: string) =>
      ipcRenderer.invoke('categories:get-breadcrumbs', categoryId),
    create: (input: import('../shared/types/category').CategoryCreateInput) =>
      ipcRenderer.invoke('categories:create', input),
    update: (id: string, input: import('../shared/types/category').CategoryUpdateInput) =>
      ipcRenderer.invoke('categories:update', id, input),
    delete: (id: string, strategy?: import('../shared/types/category').CategoryDeleteStrategy, reassignToId?: string) =>
      ipcRenderer.invoke('categories:delete', id, strategy, reassignToId),
    reorder: (orderedIds: string[]) =>
      ipcRenderer.invoke('categories:reorder', orderedIds),
  },
  tags: {
    getAll: () =>
      ipcRenderer.invoke('tags:get-all'),
    getPopular: (limit?: number) =>
      ipcRenderer.invoke('tags:get-popular', limit),
    create: (name: string, category?: string) =>
      ipcRenderer.invoke('tags:create', name, category),
    update: (id: string, name: string) =>
      ipcRenderer.invoke('tags:update', id, name),
    delete: (id: string) =>
      ipcRenderer.invoke('tags:delete', id),
    merge: (sourceTagId: string, targetTagId: string) =>
      ipcRenderer.invoke('tags:merge', sourceTagId, targetTagId),
  },

  // Legacy Category Helpers
  getCategoryTree: (options?: { includeCounts?: boolean }) => ipcRenderer.invoke('categories:get-tree', options),
  getCategoryBreadcrumbs: (categoryId: string) => ipcRenderer.invoke('categories:get-breadcrumbs', categoryId),
  getSubtreeWorkIds: (categoryId: string) => ipcRenderer.invoke('library:get-subtree-work-ids', categoryId),


  // Knowledge Layer
  getAllNotes: () => ipcRenderer.invoke('library:get-all-notes'),
  addNote: (noteData: unknown) => ipcRenderer.invoke('library:add-note', noteData),
  deleteNote: (noteId: string) => ipcRenderer.invoke('library:delete-note', noteId),

  // Application Settings & View Preferences (Story 9)
  settings: {
    get: (key: string, defaultValue?: unknown) => ipcRenderer.invoke('settings:get', key, defaultValue),
    set: (key: string, value: unknown) => ipcRenderer.invoke('settings:set', key, value),
    getAll: () => ipcRenderer.invoke('settings:get-all'),
    delete: (key: string) => ipcRenderer.invoke('settings:delete', key),
    getViewPreferences: () => ipcRenderer.invoke('settings:get-view-preferences'),
    saveViewPreferences: (prefs: Partial<import('../shared/types/library-views').ViewPreferences>) => ipcRenderer.invoke('settings:save-view-preferences', prefs),
    onChanged: (callback: (payload: { key: string; value: unknown }) => void) => {
      const listener = (_: unknown, payload: { key: string; value: unknown }) => callback(payload);
      ipcRenderer.on('settings:changed', listener);
      return () => { ipcRenderer.removeListener('settings:changed', listener); };
    },
  },
  // KEY-679: Standalone Settings window (?widget=settings)
  settingsWindow: {
    open: (options?: { section?: string; panel?: string; query?: string }): Promise<{ open: boolean; reused: boolean }> =>
      ipcRenderer.invoke('settings-window:open', options),
    state: (): Promise<{ open: boolean }> =>
      ipcRenderer.invoke('settings-window:state'),
    close: (): Promise<{ open: boolean }> =>
      ipcRenderer.invoke('settings-window:close'),
    dispatch: (action: import('../main/ipc/settings-window').SettingsWindowMainAction): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke('settings-window:dispatch', action),
    onNavigate: (callback: (payload: import('../main/ipc/settings-window').SettingsWindowNavigatePayload) => void) => {
      const listener = (_: unknown, payload: import('../main/ipc/settings-window').SettingsWindowNavigatePayload) => callback(payload);
      ipcRenderer.on('settings-window:navigate', listener);
      return () => { ipcRenderer.removeListener('settings-window:navigate', listener); };
    },
    onAction: (callback: (action: import('../main/ipc/settings-window').SettingsWindowMainAction) => void) => {
      const listener = (_: unknown, action: import('../main/ipc/settings-window').SettingsWindowMainAction) => callback(action);
      ipcRenderer.on('settings-window:action', listener);
      return () => { ipcRenderer.removeListener('settings-window:action', listener); };
    },
  },

  // Quota & Rate-Limiter Tracking
  getQuotaStatus: () => ipcRenderer.invoke('metadata:get-quota-status'),
  setQuotaCountTest: (count: number, date?: string) =>
    ipcRenderer.invoke('metadata:set-quota-count-test', count, date),
  onQuotaWarning: (callback: (payload: import('../main/services/metadata/quotaTracker').QuotaWarningPayload) => void) => {
    const subscription = (_: unknown, value: Parameters<typeof callback>[0]) => callback(value);
    ipcRenderer.on('metadata:quota-warning', subscription);
    return () => { ipcRenderer.removeListener('metadata:quota-warning', subscription); };
  },

  // Provider Priority & Configuration
  getProviderConfig: () =>
    ipcRenderer.invoke('metadata:get-provider-config'),
  updateProviderConfig: (configs: unknown) =>
    ipcRenderer.invoke('metadata:update-provider-config', configs),

  // Unified Multi-Provider Search & Discovery (Story 11)
  search: {
    query: (query: import('../shared/types/search').UnifiedSearchQuery, options?: { timeoutMs?: number; searchId?: string }) =>
      ipcRenderer.invoke('search:query', query, options),
    cancel: (searchId?: string) =>
      ipcRenderer.invoke('search:cancel', searchId),
    getProviders: () =>
      ipcRenderer.invoke('search:get-providers'),
    setProviderEnabled: (providerId: string, enabled: boolean) =>
      ipcRenderer.invoke('search:set-provider-enabled', providerId, enabled),
    importResult: (input: import('../shared/types/search').ImportSearchResultInput) =>
      ipcRenderer.invoke('search:import-result', input),
    onProgress: (callback: (update: import('../shared/types/search').SearchProgressUpdate) => void) => {
      const subscription = (_: unknown, value: Parameters<typeof callback>[0]) => callback(value);
      ipcRenderer.on('search:progress', subscription);
      return () => { ipcRenderer.removeListener('search:progress', subscription); };
    },
  },
  // KEY-581: Standalone keep-on-top global grouped search window (?widget=search)
  searchWindow: {
    toggle: (options?: { focusOnly?: boolean; initialQuery?: string }): Promise<{ open: boolean; alwaysOnTop: boolean }> =>
      ipcRenderer.invoke('search-window:toggle', options),
    state: (): Promise<{ open: boolean; alwaysOnTop: boolean }> =>
      ipcRenderer.invoke('search-window:state'),
    setAlwaysOnTop: (pinned: boolean): Promise<{ open: boolean; alwaysOnTop: boolean }> =>
      ipcRenderer.invoke('search-window:set-always-on-top', pinned),
    dispatch: (action: import('../shared/global-search').GlobalSearchMainAction): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke('search-window:dispatch', action),
    copyText: (text: string): Promise<boolean> =>
      ipcRenderer.invoke('search-window:copy', text),
    setNoteState: (state: { open: boolean; title?: string }): Promise<void> =>
      ipcRenderer.invoke('search-window:set-note-state', state),
    getNoteState: (): Promise<{ open: boolean; title?: string }> =>
      ipcRenderer.invoke('search-window:get-note-state'),
    onAction: (callback: (action: import('../shared/global-search').GlobalSearchMainAction) => void) => {
      const listener = (_: unknown, action: import('../shared/global-search').GlobalSearchMainAction) => callback(action);
      ipcRenderer.on('search-window:action', listener);
      return () => { ipcRenderer.removeListener('search-window:action', listener); };
    },
    onNoteStateChanged: (callback: (state: { open: boolean; title?: string }) => void) => {
      const listener = (_: unknown, state: { open: boolean; title?: string }) => callback(state);
      ipcRenderer.on('search-window:note-state-changed', listener);
      return () => { ipcRenderer.removeListener('search-window:note-state-changed', listener); };
    },
    onSetQuery: (callback: (query: string) => void) => {
      const listener = (_: unknown, query: string) => callback(query);
      ipcRenderer.on('search-window:set-query', listener);
      return () => { ipcRenderer.removeListener('search-window:set-query', listener); };
    },
  },

  // Online Metadata Enrichment & Safe Merge (Story 12 / KEY-3)
  enrichment: {
    findOnlineEditions: (input: { workId?: string; book?: unknown }) =>
      ipcRenderer.invoke('enrichment:find-online-editions', input),
    computeDiffs: (input: { workId?: string; book?: unknown; candidate: unknown }) =>
      ipcRenderer.invoke('enrichment:compute-diffs', input),
    applyMerge: (request: import('../shared/types/enrichment').ApplyEnrichmentRequest) =>
      ipcRenderer.invoke('enrichment:apply-merge', request),
    fetchAndCacheCover: (request: import('../shared/types/enrichment').CoverFetchRequest) =>
      ipcRenderer.invoke('enrichment:fetch-and-cache-cover', request),
    attachDigitalCopy: (input: { workId: string; downloadUrl: string; format: string; title?: string }) =>
      ipcRenderer.invoke('enrichment:attach-digital-copy', input),
    bulkEnrichWorks: (input: { workIds: string[] }) =>
      ipcRenderer.invoke('enrichment:bulk-enrich-works', input),
    refreshWork: (input: { workId: string; autoApply?: boolean }) =>
      ipcRenderer.invoke('enrichment:refresh-work', input),
    onBulkProgress: (callback: (progress: { current: number; total: number; bookTitle?: string; status: string }) => void) => {
      const listener = (_e: unknown, progress: Parameters<typeof callback>[0]) => callback(progress);
      ipcRenderer.on('enrichment:bulk-progress', listener);
      return () => {
        ipcRenderer.removeListener('enrichment:bulk-progress', listener);
      };
    },
  },

  onNotification: (callback: (message: string) => void) => {
    const subscription = (_: unknown, value: string) => callback(value);
    ipcRenderer.on('system:notification', subscription);
    return () => { ipcRenderer.removeListener('system:notification', subscription); };
  },

  onStudyNavigate: (callback: (target: string) => void) => {
    const subscription = (_: unknown, target: string) => callback(target);
    ipcRenderer.on('study:navigate', subscription);
    ipcRenderer.send('study:navigation-ready');
    return () => { ipcRenderer.removeListener('study:navigate', subscription); };
  },

  onReaderOpenFile: (callback: (filePath: string) => void) => {
    const subscription = (_: unknown, filePath: string) => callback(filePath);
    ipcRenderer.on('reader:open-file', subscription);
    return () => { ipcRenderer.removeListener('reader:open-file', subscription); };
  },

  // BYOK AI Research Assistant & Translation (KEY-143)
  ai: {
    getSettings: () =>
      ipcRenderer.invoke('ai:get-settings'),
    saveSettings: (settings: Partial<import('../shared/types/ai').AISettings>) =>
      ipcRenderer.invoke('ai:save-settings', settings),
    testConnection: (customSettings?: import('../shared/types/ai').AISettings) =>
      ipcRenderer.invoke('ai:test-connection', customSettings),
    /** KEY-385: chat models offered by an OpenAI-compatible service (uses the draft settings being edited). */
    listModels: (draft?: import('../shared/types/ai').AISettings) =>
      ipcRenderer.invoke('ai:list-models', draft) as Promise<{ ok: true; models: string[] } | { ok: false; message: string }>,
    executeTool: (payload: import('../shared/types/ai').AIResearchQueryPayload) =>
      ipcRenderer.invoke('ai:execute-tool', payload),
    translate: (options: unknown) =>
      ipcRenderer.invoke('ai:translate', options),
  },

  // KEY-437 (AI Task 3): Explain it back
  explainBack: {
    evaluate: (request: import('../shared/ai-explain-back').ExplainBackRequest): Promise<import('../shared/ai-explain-back').ExplainBackResponse> =>
      ipcRenderer.invoke('explain-back:evaluate', request),
    saveNote: (request: import('../shared/ai-explain-back').ExplainBackSaveNoteRequest): Promise<{ ok: true; data: import('../shared/study-notes').StudyNote } | { ok: false; error: string }> =>
      ipcRenderer.invoke('explain-back:save-note', request),
  },

  // KEY-439 (AI Task 5, Phase 1): AI Actions
  aiActions: {
    plan: (request: import('../shared/ai-actions').AiActionPlanRequest): Promise<import('../shared/ai-actions').AiActionPlanResponse> =>
      ipcRenderer.invoke('ai-actions:plan', request),
    confirm: (request: import('../shared/ai-actions').AiActionConfirmRequest): Promise<import('../shared/ai-actions').AiActionConfirmResponse> =>
      ipcRenderer.invoke('ai-actions:confirm', request),
    undo: (request: import('../shared/ai-actions').AiActionUndoRequest): Promise<import('../shared/ai-actions').AiActionUndoResponse> =>
      ipcRenderer.invoke('ai-actions:undo', request),
    openOutput: (request: import('../shared/ai-actions').AiActionOutputRequest): Promise<import('../shared/ai-actions').AiActionOpenOutputResponse> =>
      ipcRenderer.invoke('ai-actions:open-output', request),
    showOutputInFolder: (request: import('../shared/ai-actions').AiActionOutputRequest): Promise<import('../shared/ai-actions').AiActionShowOutputResponse> =>
      ipcRenderer.invoke('ai-actions:show-in-folder', request),
    addOutputToLibrary: (request: import('../shared/ai-actions').AiActionOutputRequest): Promise<import('../shared/ai-actions').AiActionAddOutputToLibraryResponse> =>
      ipcRenderer.invoke('ai-actions:add-to-library', request),
    chooseOutputFolder: (): Promise<{ canceled: boolean; folderPath?: string }> =>
      ipcRenderer.invoke('ai-actions:choose-output-folder'),
  },

  // Text-to-Speech (TTS), Audiobook Playback & SMIL Overlays (KEY-145)
  audio: {
    getPairing: (bookId: string) => ipcRenderer.invoke('audio:get-pairing', bookId),
    savePairing: (payload: import('../shared/types/audio').SaveAudiobookPairingPayload) => ipcRenderer.invoke('audio:save-pairing', payload),
    deletePairing: (bookId: string) => ipcRenderer.invoke('audio:delete-pairing', bookId),
    getProgress: (bookId: string) => ipcRenderer.invoke('audio:get-progress', bookId),
    saveProgress: (progress: import('../shared/types/audio').AudiobookPlaybackProgress) => ipcRenderer.invoke('audio:save-progress', progress),
    parseSmil: (smilXml: string, smilHref?: string) => ipcRenderer.invoke('audio:parse-smil', smilXml, smilHref),
    scanLocalAudioFiles: (folderPath: string) => ipcRenderer.invoke('audio:scan-local-files', folderPath),
    queryAudiobookshelf: (serverUrl: string, apiKey: string, query?: string) =>
      ipcRenderer.invoke('audio:query-abs', serverUrl, apiKey, query),
    tts: {
      getStatus: () => ipcRenderer.invoke('tts:get-status'),
      getVoices: () => ipcRenderer.invoke('tts:get-voices'),
      init: (options?: import('../shared/types/tts-provider').TTSProviderInitOptions) =>
        ipcRenderer.invoke('tts:init', options),
      loadVoice: (options: import('../shared/types/tts-provider').TTSProviderVoiceOptions) =>
        ipcRenderer.invoke('tts:load-voice', options),
      synthesize: (request: Omit<import('../shared/types/tts-provider').TTSProviderSynthesisRequest, 'jobId'> & { jobId?: string }) =>
        ipcRenderer.invoke('tts:synthesize', request),
      stop: (jobId?: string) => ipcRenderer.invoke('tts:stop', jobId),
      release: () => ipcRenderer.invoke('tts:release'),
      onChunk: (callback: (chunk: import('../shared/types/tts-provider').TTSProviderAudioChunk) => void) => {
        const subscription = (_: unknown, chunk: import('../shared/types/tts-provider').TTSProviderAudioChunk) => callback(chunk);
        ipcRenderer.on('tts:chunk', subscription);
        return () => { ipcRenderer.removeListener('tts:chunk', subscription); };
      },
      onComplete: (callback: (event: { jobId: string }) => void) => {
        const subscription = (_: unknown, event: { jobId: string }) => callback(event);
        ipcRenderer.on('tts:complete', subscription);
        return () => { ipcRenderer.removeListener('tts:complete', subscription); };
      },
      onError: (callback: (event: { jobId: string; message: string }) => void) => {
        const subscription = (_: unknown, event: { jobId: string; message: string }) => callback(event);
        ipcRenderer.on('tts:error', subscription);
        return () => { ipcRenderer.removeListener('tts:error', subscription); };
      },
    },
  },

  // Cloud Backup & Version Snapshots (KEY-147)
  cloudSync: {
    getCloudConfig: () => ipcRenderer.invoke('sync:cloud-get-config'),
    saveCloudConfig: (config: Partial<import('../shared/types/cloud-sync').CloudConfig>) => ipcRenderer.invoke('sync:cloud-save-config', config),
    testCloudConnection: (customConfig?: import('../shared/types/cloud-sync').CloudConfig) => ipcRenderer.invoke('sync:cloud-test', customConfig),
    listCloudFiles: (remotePath?: string) => ipcRenderer.invoke('sync:cloud-list-files', remotePath),
    backupToCloud: (targetFileName?: string) => ipcRenderer.invoke('sync:cloud-backup', targetFileName),
    restoreFromCloud: (remoteFileName: string) => ipcRenderer.invoke('sync:cloud-restore', remoteFileName),
    importBookFromCloud: (remotePath: string) => ipcRenderer.invoke('sync:cloud-import-book', remotePath),

    createSnapshot: (description?: string) => ipcRenderer.invoke('sync:snapshot-create', description),
    listSnapshots: () => ipcRenderer.invoke('sync:snapshot-list'),
    restoreSnapshot: (snapshotFileName: string) => ipcRenderer.invoke('sync:snapshot-restore', snapshotFileName),
    deleteSnapshot: (snapshotFileName: string) => ipcRenderer.invoke('sync:snapshot-delete', snapshotFileName),
    exportSnapshot: (snapshotFileName: string, destinationDir: string) =>
      ipcRenderer.invoke('sync:snapshot-export', snapshotFileName, destinationDir),
  },

  // OPDS 1.2 / 2.0 Catalog & Local Feed Server (KEY-148)
  opds: {
    getPresets: () => ipcRenderer.invoke('opds:get-presets'),
    browseCatalog: (url: string, catalog?: Partial<import('../shared/types/opds').OPDSCatalog>) => ipcRenderer.invoke('opds:browse-catalog', url, catalog),
    searchCatalog: (searchTemplate: string, query: string, catalog?: Partial<import('../shared/types/opds').OPDSCatalog>) =>
      ipcRenderer.invoke('opds:search-catalog', searchTemplate, query, catalog),
    downloadBook: (downloadUrl: string, catalog?: Partial<import('../shared/types/opds').OPDSCatalog>, suggestedFileName?: string) =>
      ipcRenderer.invoke('opds:download-book', downloadUrl, catalog, suggestedFileName),
    startServer: (port?: number) => ipcRenderer.invoke('opds:server-start', port),
    stopServer: () => ipcRenderer.invoke('opds:server-stop'),
    getServerStatus: () => ipcRenderer.invoke('opds:server-status'),
    setServerConfig: (config: Partial<import('../shared/types/opds').OPDSServerConfig>) => ipcRenderer.invoke('opds:server-set-config', config),
  },

  // Web Clipper & Serialized Novel Ingestion (KEY-148)
  clipper: {
    clipUrl: (options: import('../shared/types/web-clipper').ClipOptions) => ipcRenderer.invoke('clipper:clip-url', options),
    clipHtml: (options: import('../shared/types/web-clipper').ClipOptions) => ipcRenderer.invoke('clipper:clip-html', options),
    scrapeNovel: (options: import('../shared/types/web-clipper').SerializedNovelOptions) => ipcRenderer.invoke('clipper:scrape-novel', options),
    openBrowser: (initialUrl?: string) => ipcRenderer.invoke('clipper:open-browser', initialUrl),
    clipBrowser: (targetFormat?: string, contentsLabel?: string) => ipcRenderer.invoke('clipper:clip-browser', targetFormat, contentsLabel),
  },

  // WeasyPrint PDF export from the reader
  pdfExport: {
    saveBook: (input: import('../shared/types/web-clipper').PdfExportBookInput) => ipcRenderer.invoke('pdf-export:book', input),
    saveHtml: (input: import('../shared/types/web-clipper').PdfExportHtmlInput) => ipcRenderer.invoke('pdf-export:html', input),
    saveDocx: (input: { filePath: string; title?: string }): Promise<import('../shared/types/web-clipper').PdfExportResult> => ipcRenderer.invoke('pdf-export:docx', input),
  },

  // Reading Statistics & Analytics Dashboard (KEY-149)
  statistics: {
    workspace: (): Promise<import('../shared/statistics-workspace').StatisticsSnapshot> => ipcRenderer.invoke('statistics:workspace'),
    startSession: (payload: unknown) => ipcRenderer.invoke('statistics:start-session', payload),
    turnPage: (page: number, totalPages?: number) => ipcRenderer.invoke('statistics:turn-page', page, totalPages),
    heartbeat: () => ipcRenderer.invoke('statistics:heartbeat'),
    endSession: () => ipcRenderer.invoke('statistics:end-session'),
    recordProgress: (payload: import('../shared/types/reading-statistics').RecordReadingProgressPayload) => ipcRenderer.invoke('statistics:record-progress', payload),
    getBookStats: (bookId: string) => ipcRenderer.invoke('statistics:get-book-stats', bookId),
    getAllBookStats: (since?: number) => ipcRenderer.invoke('statistics:get-all-book-stats', since),
    getDailyHeatmap: (days?: number) => ipcRenderer.invoke('statistics:get-daily-heatmap', days),
    getStreakStats: () => ipcRenderer.invoke('statistics:get-streak-stats'),
    getMedianPageDuration: (bookId: string) => ipcRenderer.invoke('statistics:get-median-page-duration', bookId),
  },

  // App Lock Security & Native Biometrics (KEY-149)
  appLock: {
    getBiometricCapability: () => ipcRenderer.invoke('security:get-biometric-capability'),
    promptBiometricAuth: (promptMessage?: string) => ipcRenderer.invoke('security:prompt-biometric-auth', promptMessage),
    verifyMasterPin: (pin: string) => ipcRenderer.invoke('security:verify-master-pin', pin),
    setMasterPin: (pin: string) => ipcRenderer.invoke('security:set-master-pin', pin),
    clearMasterPin: () => ipcRenderer.invoke('security:clear-master-pin'),
    getLockConfig: () => ipcRenderer.invoke('security:get-lock-config'),
    setLockConfig: (config: Partial<import('../shared/types/app-lock').AppLockConfig>) => ipcRenderer.invoke('security:set-lock-config', config),
    getLockState: () => ipcRenderer.invoke('security:get-lock-state'),
    lock: (reason?: string) => ipcRenderer.invoke('security:lock', reason),
    onChanged: (listener: (state: import('../shared/types/app-lock').AppLockState) => void) => {
      const handler = (_event: unknown, state: import('../shared/types/app-lock').AppLockState) => listener(state);
      ipcRenderer.on('security:changed', handler);
      return () => { ipcRenderer.removeListener('security:changed', handler); };
    },
  },

  // Reader Plugins & Extensibility (KEY-149)
  plugins: {
    list: () => ipcRenderer.invoke('plugins:list'),
    enable: (id: string, enabled: boolean) => ipcRenderer.invoke('plugins:enable', id, enabled),
    getStyles: () => ipcRenderer.invoke('plugins:get-styles'),
    lookupWord: (word: string, lang?: string) => ipcRenderer.invoke('plugins:lookup-word', word, lang),
    getTtsVoices: () => ipcRenderer.invoke('plugins:get-tts-voices'),
  },

  // General-purpose unpacked browser extension loader
  modesty: {
    status: (): Promise<{ settings: import('../shared/modesty').ModestySettings; available: boolean; active: boolean }> =>
      ipcRenderer.invoke('modesty:status'),
    warm: (): Promise<boolean> => ipcRenderer.invoke('modesty:warm'),
    setSettings: (patch: Partial<import('../shared/modesty').ModestySettings>): Promise<{ settings: import('../shared/modesty').ModestySettings; available: boolean; active: boolean }> =>
      ipcRenderer.invoke('modesty:set-settings', patch),
    checkUrl: (url: string): Promise<import('../shared/modesty').ModestyResult> => ipcRenderer.invoke('modesty:check-url', url),
    checkBytes: (bytes: Uint8Array, video = false): Promise<import('../shared/modesty').ModestyResult> => ipcRenderer.invoke('modesty:check-bytes', bytes, video),
    pdfRecall: (address: string, settingsKey: string): Promise<Record<string, { pictures: import('../shared/reader-picture').PagePicture[]; results: import('../shared/modesty').ModestyResult[] }>> => ipcRenderer.invoke('modesty:pdf-recall', address, settingsKey),
    pdfRemember: (address: string, settingsKey: string, page: number, record: { pictures: import('../shared/reader-picture').PagePicture[]; results: import('../shared/modesty').ModestyResult[] }): Promise<boolean> => ipcRenderer.invoke('modesty:pdf-remember', address, settingsKey, page, record),
  },
  browserExtensions: {
    list: (): Promise<import('../shared/browser-extensions').BrowserExtensionStatus[]> =>
      ipcRenderer.invoke('browser-extensions:list'),
    systemInfo: (): Promise<import('../shared/browser-extensions').BrowserExtensionSystemInfo> =>
      ipcRenderer.invoke('browser-extensions:system-info'),
    waitUntilReady: (): Promise<boolean> =>
      ipcRenderer.invoke('browser-extensions:wait-until-ready'),
    dismissSafeMode: (): Promise<boolean> =>
      ipcRenderer.invoke('browser-extensions:dismiss-safe-mode'),
    pickAndAdd: (): Promise<import('../shared/browser-extensions').BrowserExtensionActionResult<import('../shared/browser-extensions').BrowserExtensionStatus | null>> =>
      ipcRenderer.invoke('browser-extensions:pick-and-add'),
    pickAndInstallArchive: (): Promise<import('../shared/browser-extensions').BrowserExtensionActionResult<import('../shared/browser-extensions').BrowserExtensionStatus | null>> =>
      ipcRenderer.invoke('browser-extensions:pick-and-install-archive'),
    addPath: (dirPath: string): Promise<import('../shared/browser-extensions').BrowserExtensionActionResult<import('../shared/browser-extensions').BrowserExtensionStatus>> =>
      ipcRenderer.invoke('browser-extensions:add-path', dirPath),
    setEnabled: (id: string, enabled: boolean): Promise<import('../shared/browser-extensions').BrowserExtensionActionResult<import('../shared/browser-extensions').BrowserExtensionStatus>> =>
      ipcRenderer.invoke('browser-extensions:set-enabled', id, enabled),
    setScope: (id: string, scope: import('../shared/browser-extensions').BrowserExtensionScope): Promise<import('../shared/browser-extensions').BrowserExtensionActionResult<import('../shared/browser-extensions').BrowserExtensionStatus>> =>
      ipcRenderer.invoke('browser-extensions:set-scope', id, scope),
    reload: (id: string): Promise<import('../shared/browser-extensions').BrowserExtensionActionResult<import('../shared/browser-extensions').BrowserExtensionStatus>> =>
      ipcRenderer.invoke('browser-extensions:reload', id),
    remove: (id: string): Promise<import('../shared/browser-extensions').BrowserExtensionActionResult<void>> =>
      ipcRenderer.invoke('browser-extensions:remove', id),
    openFolder: (id: string): Promise<boolean> =>
      ipcRenderer.invoke('browser-extensions:open-folder', id),
    openOptions: (id: string): Promise<boolean> =>
      ipcRenderer.invoke('browser-extensions:open-options', id),
  },

  // Core Knowledge Layer (highlights, notes, quotes, bookmarks, questions)
  pdfEditor: {
    viewSource: input => ipcRenderer.invoke('pdf-editor:view-source', input),
    releaseViewSource: id => ipcRenderer.invoke('pdf-editor:release-view-source', id),
    evictViewSource: id => ipcRenderer.invoke('pdf-editor:evict-view-source', id),
    saveViewPreview: (id, page, preview) => ipcRenderer.invoke('pdf-editor:save-view-preview', id, page, preview),
    onViewSourceChanged: callback => {
      const listener = (_: unknown, id: string) => callback(id);
      ipcRenderer.on('pdf-editor:view-source-changed', listener);
      return () => { ipcRenderer.removeListener('pdf-editor:view-source-changed', listener); };
    },
    capabilities: () => ipcRenderer.invoke('pdf-editor:capabilities'),
    engineStatus: () => ipcRenderer.invoke('pdf-editor:engine-status'),
    onEngineStatusChanged: (callback: (info: import('../shared/types/pdf-editor').StirlingEngineInfo) => void) => {
      const listener = (_: unknown, info: unknown) => callback(info as import('../shared/types/pdf-editor').StirlingEngineInfo);
      ipcRenderer.on('pdf-editor:engine-status-changed', listener);
      return () => { ipcRenderer.removeListener('pdf-editor:engine-status-changed', listener); };
    },
    open: input => ipcRenderer.invoke('pdf-editor:open', input),
    sources: workId => ipcRenderer.invoke('pdf-editor:sources', workId),
    start: input => ipcRenderer.invoke('pdf-editor:start', input),
    status: id => ipcRenderer.invoke('pdf-editor:status', id),
    cancel: id => ipcRenderer.invoke('pdf-editor:cancel', id),
    chooseSource: () => ipcRenderer.invoke('pdf-editor:choose-source'),
    blankSession: () => ipcRenderer.invoke('pdf-editor:blank-session'),
    chooseAsset: kind => ipcRenderer.invoke('pdf-editor:choose-asset', kind),
    warmEngine: () => ipcRenderer.invoke('pdf-editor:warm-engine'),
    chooseToolFiles: (extensions, multiple) => ipcRenderer.invoke('pdf-editor:choose-tool-files', extensions, multiple),
    clipboard: () => ipcRenderer.invoke('pdf-editor:clipboard'),
    save: input => ipcRenderer.invoke('pdf-editor:save', input),
    saveCopy: id => ipcRenderer.invoke('pdf-editor:save-copy', id),
    close: id => ipcRenderer.invoke('pdf-editor:close', id),
    audit: () => ipcRenderer.invoke('pdf-editor:audit'),
    listPipelines: () => ipcRenderer.invoke('pdf-editor:pipelines:list'),
    savePipeline: (pipeline: unknown) => ipcRenderer.invoke('pdf-editor:pipelines:save', pipeline),
    deletePipeline: (id: string) => ipcRenderer.invoke('pdf-editor:pipelines:delete', id),
    executePipeline: (input: unknown) => ipcRenderer.invoke('pdf-editor:pipelines:execute', input),
    toolResult: (input: unknown) => ipcRenderer.invoke('pdf-editor:tool-result', input),
    getProcessorTelemetry: () => ipcRenderer.invoke('pdf-editor:processor:telemetry'),
    getPolicies: () => ipcRenderer.invoke('pdf-editor:processor:policies'),
    savePolicies: (policies: unknown) => ipcRenderer.invoke('pdf-editor:processor:save-policies', policies),
    getWatchedFolders: () => ipcRenderer.invoke('pdf-editor:processor:folders'),
    saveWatchedFolders: (folders: unknown) => ipcRenderer.invoke('pdf-editor:processor:save-folders', folders),
    exportPipelineAutomate: (pipeline: unknown) => ipcRenderer.invoke('pdf-editor:pipelines:export-automate', pipeline),
    exportPipelineFolderScan: (folder: unknown, pipeline: unknown) => ipcRenderer.invoke('pdf-editor:pipelines:export-folder-scan', folder, pipeline),
    importPipeline: (jsonContent: string) => ipcRenderer.invoke('pdf-editor:pipelines:import', jsonContent),
    checkWatchedFolders: () => ipcRenderer.invoke('pdf-editor:processor:check-folders'),
    listVersions: (sessionId: string) => ipcRenderer.invoke('pdf-editor:versions:list', sessionId),
    restoreVersion: (sessionId: string, versionFilename: string) => ipcRenderer.invoke('pdf-editor:versions:restore', sessionId, versionFilename),
    undoChange: (sessionId: string) => ipcRenderer.invoke('pdf-editor:undo-change', sessionId),
    undoVersion: (sessionId: string) => ipcRenderer.invoke('pdf-editor:versions:undo', sessionId),
    deleteVersion: (sessionId: string, versionFilename: string) => ipcRenderer.invoke('pdf-editor:versions:delete', sessionId, versionFilename),
    accessibilityCheck: (input: { path: string; runVeraPdf?: boolean }) => ipcRenderer.invoke('pdf-editor:accessibility-check', input),
    fixAccessibility: (input: { path: string; language?: string; title?: string }) => ipcRenderer.invoke('pdf-editor:fix-accessibility', input),
    saveAccessibilityFix: (input: { path: string; stagedPath: string }) => ipcRenderer.invoke('pdf-editor:save-accessibility-fix', input),
    onSourceChanged: callback => {
      const listener = (_: unknown, source: { workId: string | null; sourceId: string | null }) => callback(source);
      ipcRenderer.on('pdf-editor:source-changed', listener);
      return () => { ipcRenderer.removeListener('pdf-editor:source-changed', listener); };
    },
  } satisfies PdfEditorAPI,
  pdfCloud: {
    status: provider => ipcRenderer.invoke('pdf-cloud:status', provider),
    configure: (provider, config) => ipcRenderer.invoke('pdf-cloud:configure', provider, config),
    connect: (provider, language) => ipcRenderer.invoke('pdf-cloud:connect', provider, language),
    cancelLogin: provider => ipcRenderer.invoke('pdf-cloud:cancel-login', provider),
    reopenLogin: provider => ipcRenderer.invoke('pdf-cloud:reopen-login', provider),
    disconnect: provider => ipcRenderer.invoke('pdf-cloud:disconnect', provider),
    list: (provider, folder, next) => ipcRenderer.invoke('pdf-cloud:list', provider, folder, next),
    import: (provider, remoteId, workId) => ipcRenderer.invoke('pdf-cloud:import', provider, remoteId, workId),
    export: (provider, sessionId, folder, name) => ipcRenderer.invoke('pdf-cloud:export', provider, sessionId, folder, name),
    exportOutput: (provider, jobId, index, folder, name) => ipcRenderer.invoke('pdf-cloud:export-output', provider, jobId, index, folder, name),
    links: () => ipcRenderer.invoke('pdf-cloud:links'),
    link: (provider, sessionId, remoteId) => ipcRenderer.invoke('pdf-cloud:link', provider, sessionId, remoteId),
    setSync: (id, enabled) => ipcRenderer.invoke('pdf-cloud:set-sync', id, enabled),
    unlink: id => ipcRenderer.invoke('pdf-cloud:unlink', id),
    sync: id => ipcRenderer.invoke('pdf-cloud:sync', id),
  } satisfies PdfCloudAPI,
  // Backups in the user's Google Drive (KEY-64)
  driveBackup: {
    status: provider => ipcRenderer.invoke('drive-backup:status', provider),
    setSecret: (provider, secret) => ipcRenderer.invoke('drive-backup:set-secret', provider, secret),
    setAppId: (provider, id) => ipcRenderer.invoke('drive-backup:set-app-id', provider, id),
    connect: (provider, language, server) => ipcRenderer.invoke('drive-backup:connect', provider, language, server),
    reopen: provider => ipcRenderer.invoke('drive-backup:reopen', provider),
    cancel: provider => ipcRenderer.invoke('drive-backup:cancel', provider),
    disconnect: provider => ipcRenderer.invoke('drive-backup:disconnect', provider),
    list: provider => ipcRenderer.invoke('drive-backup:list', provider),
    backup: provider => ipcRenderer.invoke('drive-backup:backup', provider),
    restore: (provider, id) => ipcRenderer.invoke('drive-backup:restore', provider, id),
    cancelPending: provider => ipcRenderer.invoke('drive-backup:cancel-pending', provider),
    restart: provider => ipcRenderer.invoke('drive-backup:restart', provider),
    onProgress: callback => {
      const handler = (_: unknown, progress: DriveBackupProgress) => callback(progress);
      ipcRenderer.on('drive-backup:progress', handler);
      return () => { ipcRenderer.removeListener('drive-backup:progress', handler); };
    },
  } satisfies DriveBackupAPI,
  pdfCollaboration: {
    reviews: session => ipcRenderer.invoke('pdf-collab:list', session),
    saveReview: (session, input) => ipcRenderer.invoke('pdf-collab:add', session, input),
    reply: (session, id, author, text, expected) => ipcRenderer.invoke('pdf-collab:reply', session, id, author, text, expected),
    reviewStatus: (session, id, status, expected) => ipcRenderer.invoke('pdf-collab:status', session, id, status, expected),
    exportReviews: (session, language) => ipcRenderer.invoke('pdf-collab:export', session, language),
    ask: (session, question, language, allowRemote, password, options) => ipcRenderer.invoke('pdf-collab:ask', session, question, language, allowRemote, password, options),
  } satisfies PdfCollaborationAPI,
  planner: {
    lists: () => ipcRenderer.invoke('study-planner:lists'),
    saveList: input => ipcRenderer.invoke('study-planner:save-list', input),
    removeList: (id, expected) => ipcRenderer.invoke('study-planner:remove-list', id, expected),
    renameGroup: (name, nextName) => ipcRenderer.invoke('study-planner:rename-group', name, nextName),
    list: (): Promise<import('../shared/study-planner').StudyTask[]> => ipcRenderer.invoke('study-planner:list'),
    save: input => ipcRenderer.invoke('study-planner:save', input),
    remove: (id, expected) => ipcRenderer.invoke('study-planner:remove', id, expected),
    restore: id => ipcRenderer.invoke('study-planner:restore', id),
    logTime: input => ipcRenderer.invoke('study-planner:log-time', input),
    timeTotals: () => ipcRenderer.invoke('study-planner:time-totals'),
    toggleMiniWindow: () => ipcRenderer.invoke('study-planner:toggle-mini'),
  } satisfies import('../shared/study-planner').PlannerAPI,
  // KEY-50: registered RSS and Atom feeds.
  rss: {
    list: (): Promise<import('../shared/rss').RssFeed[]> => ipcRenderer.invoke('rss:list'),
    add: (url: string): Promise<import('../shared/rss').RssFeed> => ipcRenderer.invoke('rss:add', url),
    remove: (id: string): Promise<boolean> => ipcRenderer.invoke('rss:remove', id),
    items: (): Promise<{ items: import('../shared/rss').RssItem[]; failed: { feedId: string; error: string }[] }> => ipcRenderer.invoke('rss:items'),
    checkNow: (): Promise<number> => ipcRenderer.invoke('rss:check-now'),
  },
  feed: {
    getBootstrap: (lang?: 'ar' | 'en'): Promise<import('../shared/feed').FeedBootstrapPayload> =>
      ipcRenderer.invoke('feed:get-bootstrap', lang),
    completeOnboarding: (payload: {
      interests: import('../shared/feed').ScholarlyInterestTag[];
      enableRaqaiqWird: boolean;
      lang?: 'ar' | 'en';
    }): Promise<import('../shared/feed').FeedBootstrapPayload> =>
      ipcRenderer.invoke('feed:complete-onboarding', payload),
    updateOnboarding: (
      patch: Partial<import('../shared/feed').FeedOnboardingState>,
    ): Promise<import('../shared/feed').FeedOnboardingState> =>
      ipcRenderer.invoke('feed:update-onboarding', patch),
    toggleRaqaiq: (payload: {
      enabled: boolean;
      lang?: 'ar' | 'en';
    }): Promise<import('../shared/feed').FeedBootstrapPayload> =>
      ipcRenderer.invoke('feed:toggle-raqaiq', payload),
    listDirectory: (): Promise<import('../shared/feed').FeedDirectoryEntry[]> =>
      ipcRenderer.invoke('feed:list-directory'),
    subscribeCatalog: (payload: {
      catalogId: string;
      lang?: 'ar' | 'en';
    }): Promise<import('../shared/feed').FeedSource | null> =>
      ipcRenderer.invoke('feed:subscribe-catalog', payload),
    resolveUrl: (url: string): Promise<import('../shared/feed').FeedResolveResult> =>
      ipcRenderer.invoke('feed:resolve-url', url),
    previewSelector: (payload: {
      url: string;
      selectorConfig: import('../shared/feed').SelectorConfig;
    }): Promise<{ items: unknown[]; count: number }> =>
      ipcRenderer.invoke('feed:preview-selector', payload),
    addSource: (input: {
      title: string;
      url: string;
      feedUrl: string;
      sourceType: import('../shared/feed').FeedSourceType;
      domainPillar: import('../shared/feed').FeedDomainPillar;
      categorySlug?: string;
      selectorConfig?: import('../shared/feed').SelectorConfig | null;
      isRaqaiqWird?: boolean;
    }): Promise<import('../shared/feed').FeedSource> =>
      ipcRenderer.invoke('feed:add-source', input),
    updateSource: (payload: {
      id: string;
      patch: Partial<{
        title: string;
        url: string;
        feedUrl: string;
        sourceType: import('../shared/feed').FeedSourceType;
        domainPillar: import('../shared/feed').FeedDomainPillar;
        categorySlug: string;
        selectorConfigJson: string | null;
        enabled: boolean;
        isRaqaiqWird: boolean;
        bypassExtensions: boolean;
        subjectMode: import('../shared/feed').FeedSourceSubjectMode | null;
      }>;
    }): Promise<import('../shared/feed').FeedSource | null> =>
      ipcRenderer.invoke('feed:update-source', payload),
    getSourceRemovalSummary: (sourceId: string): Promise<import('../shared/feed').FeedSourceRemovalSummary> =>
      ipcRenderer.invoke('feed:source-removal-summary', sourceId),
    removeSource: (sourceId: string): Promise<boolean> =>
      ipcRenderer.invoke('feed:remove-source', sourceId),
    listItems: (filter?: import('../shared/feed').FeedQueryFilter): Promise<import('../shared/feed').FeedItem[]> =>
      ipcRenderer.invoke('feed:list-items', filter),
    getItem: (itemId: string): Promise<import('../shared/feed').FeedItem | null> =>
      ipcRenderer.invoke('feed:get-item', itemId),
    getCounts: (): Promise<import('../shared/feed').FeedCountsSnapshot> =>
      ipcRenderer.invoke('feed:get-counts'),
    updateItemFlags: (payload: {
      itemId: string;
      patch: { isRead?: boolean; isFavorite?: boolean; isSavedLater?: boolean; isHidden?: boolean };
    }): Promise<import('../shared/feed').FeedItem | null> =>
      ipcRenderer.invoke('feed:update-item-flags', payload),
    setItemSubjects: (payload: {
      itemId: string;
      subjects: import('../shared/feed').ScholarlyInterestTag[];
    }): Promise<import('../shared/feed').FeedItem | null> =>
      ipcRenderer.invoke('feed:set-item-subjects', payload),
    markAllRead: (scope?: {
      sourceId?: string;
      pillar?: import('../shared/feed').FeedDomainPillar;
      categorySlug?: string;
      listId?: string;
      smartView?: import('../shared/feed').FeedQueryFilter['smartView'];
    }): Promise<number> =>
      ipcRenderer.invoke('feed:mark-all-read', scope),
    markAllReadWithIds: (scope?: {
      sourceId?: string;
      pillar?: import('../shared/feed').FeedDomainPillar;
      categorySlug?: string;
      listId?: string;
      smartView?: import('../shared/feed').FeedQueryFilter['smartView'];
    }): Promise<import('../shared/feed').FeedMarkAllReadResult> =>
      ipcRenderer.invoke('feed:mark-all-read-with-ids', scope),
    markItemsUnread: (itemIds: string[]): Promise<number> =>
      ipcRenderer.invoke('feed:mark-items-unread', itemIds),
    getCleanup: (): Promise<{ days: import('../shared/feed').FeedCleanupDays }> =>
      ipcRenderer.invoke('feed:get-cleanup'),
    previewCleanup: (days: import('../shared/feed').FeedCleanupDays): Promise<{ count: number }> =>
      ipcRenderer.invoke('feed:preview-cleanup', days),
    setCleanup: (days: import('../shared/feed').FeedCleanupDays, removeOld: boolean): Promise<{ days: import('../shared/feed').FeedCleanupDays; removed: number }> =>
      ipcRenderer.invoke('feed:set-cleanup', days, removeOld),
    makeFlashcards: (payload: { feedItemId?: string; deckName: string }): Promise<{ deckName: string; added: number; alreadyMade: number; skipped: number }> =>
      ipcRenderer.invoke('feed:make-flashcards', payload),
    findOpenAccess: (itemId: string): Promise<import('../shared/feed').FeedOpenAccessResult> => ipcRenderer.invoke('feed:find-open-access', itemId),
    registryStatus: (): Promise<import('../shared/feed').FeedRegistryStatus> => ipcRenderer.invoke('feed:registry-status'),
    registryCheck: (): Promise<import('../shared/feed').FeedRegistryStatus & { changed: boolean; failed: boolean; addedDefaults: number }> =>
      ipcRenderer.invoke('feed:registry-check'),
    setRegistryAuto: (on: boolean): Promise<import('../shared/feed').FeedRegistryStatus> => ipcRenderer.invoke('feed:registry-auto', on),
    getRssHub: (): Promise<{ custom: string[]; all: string[] }> => ipcRenderer.invoke('feed:get-rsshub'),
    setRssHub: (servers: string[]): Promise<{ custom: string[]; all: string[] }> => ipcRenderer.invoke('feed:set-rsshub', servers),
    getReaderBlur: (): Promise<{ mode: import('../shared/feed').FeedReaderBlurMode; extensionOn: boolean; active: boolean; smart?: boolean }> =>
      ipcRenderer.invoke('feed:get-reader-blur'),
    setReaderBlur: (mode: import('../shared/feed').FeedReaderBlurMode): Promise<{ mode: import('../shared/feed').FeedReaderBlurMode; extensionOn: boolean; active: boolean; smart?: boolean }> =>
      ipcRenderer.invoke('feed:set-reader-blur', mode),
    extractReader: (payload: {
      itemId: string;
      forceRefresh?: boolean;
    }): Promise<{
      contentHtml: string;
      contentMarkdown: string;
      title?: string;
      author?: string;
      coverImageUrl?: string | null;
      cached: boolean;
      partial?: boolean;
    }> =>
      ipcRenderer.invoke('feed:extract-reader', payload),
    refresh: (req?: import('../shared/feed').FeedRefreshRequest): Promise<import('../shared/feed').FeedSyncResult> =>
      ipcRenderer.invoke('feed:refresh', req),
    listLists: (): Promise<import('../shared/feed').FeedList[]> =>
      ipcRenderer.invoke('feed:list-lists'),
    createList: (name: string): Promise<import('../shared/feed').FeedList> =>
      ipcRenderer.invoke('feed:create-list', name),
    deleteList: (listId: string): Promise<boolean> =>
      ipcRenderer.invoke('feed:delete-list', listId),
    setItemList: (payload: { itemId: string; listId: string; include: boolean }): Promise<boolean> =>
      ipcRenderer.invoke('feed:set-item-list', payload),
    listRules: (): Promise<import('../shared/feed').FeedRule[]> =>
      ipcRenderer.invoke('feed:list-rules'),
    saveRule: (input: Omit<import('../shared/feed').FeedRule, 'createdAt'>): Promise<import('../shared/feed').FeedRule> =>
      ipcRenderer.invoke('feed:save-rule', input),
    deleteRule: (ruleId: string): Promise<boolean> =>
      ipcRenderer.invoke('feed:delete-rule', ruleId),
    exportOpml: (): Promise<string> => ipcRenderer.invoke('feed:export-opml'),
    importOpml: (xmlText: string): Promise<{ importedCount: number }> =>
      ipcRenderer.invoke('feed:import-opml', xmlText),
    exportPack: (title?: string): Promise<string> =>
      ipcRenderer.invoke('feed:export-pack', title),
    importPack: (jsonText: string): Promise<{ importedCount: number }> =>
      ipcRenderer.invoke('feed:import-pack', jsonText),
    knowledgeSave: (input: {
      feedItemId: string;
      feedItemUrl: string;
      feedItemTitle: string;
      knowledgeType: 'highlight' | 'quote' | 'note';
      quotedText?: string;
      noteContent?: string;
      color?: string;
      anchorKind?: 'selection' | 'overview' | 'timestamp';
      timestampSeconds?: number | null;
      author?: string | null;
    }): Promise<import('../shared/feed').FeedKnowledgeAnchor> =>
      ipcRenderer.invoke('feed:knowledge-save', input),
    knowledgeList: (feedItemId?: string): Promise<import('../shared/feed').FeedKnowledgeAnchor[]> =>
      ipcRenderer.invoke('feed:knowledge-list', feedItemId),
    knowledgeDelete: (knowledgeId: string): Promise<boolean> =>
      ipcRenderer.invoke('feed:knowledge-delete', knowledgeId),
    promoteToLibrary: (payload: {
      itemId: string;
      preferPdf?: boolean;
    }): Promise<import('../shared/feed').FeedPromoteResult> =>
      ipcRenderer.invoke('feed:promote-to-library', payload),
    browserOpen: (payload: {
      url: string;
      bounds?: import('../shared/feed').FeedBrowserBounds;
      cacheKey?: string;
    }): Promise<import('../shared/feed').FeedBrowserState> =>
      ipcRenderer.invoke('feed:browser-open', payload),
    browserBounds: (bounds: import('../shared/feed').FeedBrowserBounds): Promise<import('../shared/feed').FeedBrowserState> =>
      ipcRenderer.invoke('feed:browser-bounds', bounds),
    browserHide: (hidden: boolean): Promise<import('../shared/feed').FeedBrowserState> =>
      ipcRenderer.invoke('feed:browser-hide', hidden),
    browserNav: (action: 'back' | 'forward' | 'reload'): Promise<import('../shared/feed').FeedBrowserState> =>
      ipcRenderer.invoke('feed:browser-nav', action),
    browserState: (): Promise<import('../shared/feed').FeedBrowserState> =>
      ipcRenderer.invoke('feed:browser-state'),
    browserPicker: (active: boolean): Promise<import('../shared/feed').FeedBrowserState> =>
      ipcRenderer.invoke('feed:browser-picker', active),
    browserConsumePick: (): Promise<import('../shared/feed').SelectorConfig | null> =>
      ipcRenderer.invoke('feed:browser-consume-pick'),
    browserSelection: (): Promise<string> => ipcRenderer.invoke('feed:browser-selection'),
    browserMediaTime: (): Promise<number | null> => ipcRenderer.invoke('feed:browser-media-time'),
    browserMediaSeek: (seconds: number): Promise<boolean> =>
      ipcRenderer.invoke('feed:browser-media-seek', seconds),
    onBrowserState: (callback: (state: import('../shared/feed').FeedBrowserState) => void): (() => void) => {
      const handler = (_ev: unknown, state: import('../shared/feed').FeedBrowserState) => callback(state);
      ipcRenderer.on('feed:browser-state', handler);
      return () => { ipcRenderer.removeListener('feed:browser-state', handler); };
    },
    onBrowserAction: (callback: (action: import('../shared/feed').FeedBrowserActionEvent) => void): (() => void) => {
      const handler = (_ev: unknown, action: import('../shared/feed').FeedBrowserActionEvent) => callback(action);
      ipcRenderer.on('feed:browser-action', handler);
      return () => { ipcRenderer.removeListener('feed:browser-action', handler); };
    },
    browserSavePage: (payload?: { url?: string; title?: string }): Promise<import('../shared/feed').FeedSavePageResult> =>
      ipcRenderer.invoke('feed:browser-save-page', payload),
    browserClose: (): Promise<boolean> => ipcRenderer.invoke('feed:browser-close'),
  },
  pageSave: {
    page: as => ipcRenderer.invoke('page-save:page', as),
    feedItem: (itemId, as) => ipcRenderer.invoke('page-save:feed-item', itemId, as),
    drop: request => ipcRenderer.invoke('page-save:drop', request),
    onAct: listener => { const tell = (_event: unknown, act: import('../shared/save-drop').DropAct) => listener(act); ipcRenderer.on('page-save:act', tell); return () => { ipcRenderer.removeListener('page-save:act', tell); }; },
    onDownload: listener => { const tell = (_event: unknown, download: import('../shared/save-drop').PageDownload) => listener(download); ipcRenderer.on('page-save:download', tell); return () => { ipcRenderer.removeListener('page-save:download', tell); }; },
    cancelDownload: id => ipcRenderer.invoke('page-save:cancel-download', id),
  } satisfies import('../shared/save-drop').PageSaveAPI,
  site: {
    open: (url, bounds) => ipcRenderer.invoke('site:open', url, bounds),
    bounds: bounds => ipcRenderer.invoke('site:bounds', bounds),
    go: where => ipcRenderer.invoke('site:go', where),
    leave: () => ipcRenderer.invoke('site:leave'),
    onState: listener => { const tell = (_event: unknown, state: import('../shared/feed').FeedBrowserState) => listener(state); ipcRenderer.on('feed:browser-state', tell); return () => { ipcRenderer.removeListener('feed:browser-state', tell); }; },
  } satisfies import('../shared/save-drop').SiteAPI,
  onlineSearch: {
    ask: (place, words) => ipcRenderer.invoke('online-search:ask', place, words),
    add: hitId => ipcRenderer.invoke('online-search:add', hitId),
  } satisfies import('../shared/online-search').OnlineSearchAPI,
  addMaterial: {
    choose: (folder, language) => ipcRenderer.invoke('add-material:choose', folder, language),
    paths: request => ipcRenderer.invoke('add-material:paths', request),
    cancel: jobId => ipcRenderer.invoke('add-material:cancel', jobId),
    onProgress: listener => { const tell = (_event: unknown, progress: import('../shared/add-material').AddProgress) => listener(progress); ipcRenderer.on('add-material:progress', tell); return () => { ipcRenderer.removeListener('add-material:progress', tell); }; },
    look: url => ipcRenderer.invoke('add-material:look', url),
    saveText: url => ipcRenderer.invoke('add-material:save-text', url),
    savePdf: (url, pageUrl, title) => ipcRenderer.invoke('add-material:save-pdf', url, pageUrl, title),
    undo: what => ipcRenderer.invoke('add-material:undo', what),
    toPathway: what => ipcRenderer.invoke('add-material:to-pathway', what),
    folders: () => ipcRenderer.invoke('add-material:folders'),
    stopFolder: id => ipcRenderer.invoke('add-material:stop-folder', id),
    onFolderBrought: listener => { const tell = (_event: unknown, brought: import('../shared/add-material').FolderBrought) => listener(brought); ipcRenderer.on('add-material:folder-brought', tell); return () => { ipcRenderer.removeListener('add-material:folder-brought', tell); }; },
  } satisfies import('../shared/add-material').AddMaterialAPI,
  documentScan: {
    list: () => ipcRenderer.invoke('document-scan:list'),
    open: (id, name, forWork) => ipcRenderer.invoke('document-scan:open', id, name, forWork),
    rename: (id, name) => ipcRenderer.invoke('document-scan:rename', id, name),
    discard: id => ipcRenderer.invoke('document-scan:discard', id),
    restore: id => ipcRenderer.invoke('document-scan:restore', id),
    phoneStart: (id, address, lang) => ipcRenderer.invoke('document-scan:phone-start', id, address, lang),
    phoneStop: () => ipcRenderer.invoke('document-scan:phone-stop'),
    addPhotos: (id, photos) => ipcRenderer.invoke('document-scan:add-photos', id, photos),
    picture: (id, pageId, which) => ipcRenderer.invoke('document-scan:picture', id, pageId, which),
    made: (id, pageId, version, made) => ipcRenderer.invoke('document-scan:made', id, pageId, version, made),
    change: (id, pageId, change) => ipcRenderer.invoke('document-scan:change', id, pageId, change),
    order: (id, pageIds) => ipcRenderer.invoke('document-scan:order', id, pageIds),
    split: (id, pageId, rightFirst) => ipcRenderer.invoke('document-scan:split', id, pageId, rightFirst),
    remove: (id, pageId) => ipcRenderer.invoke('document-scan:remove', id, pageId),
    putBack: (id, page, at) => ipcRenderer.invoke('document-scan:put-back', id, page, at),
    again: (id, pageId) => ipcRenderer.invoke('document-scan:again', id, pageId),
    save: (id, name) => ipcRenderer.invoke('document-scan:save', id, name),
    undo: id => ipcRenderer.invoke('document-scan:undo', id),
    onChange: listener => { const tell = (_event: unknown, scan: import('../shared/document-scan').DocumentScan) => listener(scan); ipcRenderer.on('document-scan:changed', tell); return () => { ipcRenderer.removeListener('document-scan:changed', tell); }; },
    onPhone: listener => { const tell = (_event: unknown, state: { id: string; connected: boolean; stopped?: boolean }) => listener(state); ipcRenderer.on('document-scan:phone', tell); return () => { ipcRenderer.removeListener('document-scan:phone', tell); }; },
  } satisfies import('../shared/document-scan').DocumentScanAPI,
  pathways: {
    list: () => ipcRenderer.invoke('pathways:list'),
    get: id => ipcRenderer.invoke('pathways:get', id),
    save: input => ipcRenderer.invoke('pathways:save', input),
    remove: id => ipcRenderer.invoke('pathways:remove', id),
    restore: key => ipcRenderer.invoke('pathways:restore', key),
    taskSteps: () => ipcRenderer.invoke('pathways:task-steps'),
    addItem: input => ipcRenderer.invoke('pathways:add-item', input),
    addStep: (id, section, title) => ipcRenderer.invoke('pathways:add-step', id, section, title),
    removeItem: id => ipcRenderer.invoke('pathways:remove-item', id),
    setPinned: (id, pinned) => ipcRenderer.invoke('pathways:set-pinned', id, pinned),
    setDone: (id, done) => ipcRenderer.invoke('pathways:set-done', id, done),
    setParts: (stepId, parts) => ipcRenderer.invoke('pathways:set-parts', stepId, parts),
    renameStep: (id, title) => ipcRenderer.invoke('pathways:rename-step', id, title),
    holding: reference => ipcRenderer.invoke('pathways:holding', reference),
    place: input => ipcRenderer.invoke('pathways:place', input),
    unplace: placed => ipcRenderer.invoke('pathways:unplace', placed),
    stepsOf: reference => ipcRenderer.invoke('pathways:steps-of', reference),
    reach: (partId, place, total) => ipcRenderer.invoke('pathways:reach', partId, place, total),
    undoDone: stepId => ipcRenderer.invoke('pathways:undo-done', stepId),
    reorder: (id, ids) => ipcRenderer.invoke('pathways:reorder', id, ids),
    exportReferences: (id, format) => ipcRenderer.invoke('pathways:export', id, format),
    templates: () => ipcRenderer.invoke('pathways:templates'),
    saveTemplate: input => ipcRenderer.invoke('pathways:save-template', input),
    removeTemplate: id => ipcRenderer.invoke('pathways:remove-template', id),
    draft: (subject, language) => ipcRenderer.invoke('pathways:draft', subject, language),
  } satisfies import('../shared/pathways').PathwaysAPI,
  /** KEY-724: choose a picture for a lecture course or pathway; resolves to the profile copy's path, or null. */
  coursePictures: {
    choose: (): Promise<string | null> => ipcRenderer.invoke('course-pictures:choose'),
  },
  pathwayPrerequisites: {
    get: (pathwayId: string): Promise<import('../shared/study-prerequisites').PrerequisitesMap> =>
      ipcRenderer.invoke('pathways:get-prerequisites', pathwayId),
    save: (
      pathwayId: string,
      map: import('../shared/study-prerequisites').PrerequisitesMap
    ): Promise<{ success: boolean; cycle?: string[]; error?: string }> =>
      ipcRenderer.invoke('pathways:save-prerequisites', pathwayId, map),
    renameSection: (pathwayId: string, oldSection: string, newSection: string): Promise<void> =>
      ipcRenderer.invoke('pathways:rename-section', pathwayId, oldSection, newSection),
    deleteSection: (pathwayId: string, section: string): Promise<string> =>
      ipcRenderer.invoke('pathways:delete-section', pathwayId, section),
    getHints: (): Promise<import('../shared/study-prerequisites').PrerequisiteHint[]> =>
      ipcRenderer.invoke('pathways:get-prerequisite-hints'),
    dismissHint: (
      pathwayId: string,
      failingSection: string,
      weakestPrerequisite: string,
      currentFailureCount: number
    ): Promise<void> =>
      ipcRenderer.invoke(
        'pathways:dismiss-prerequisite-hint',
        pathwayId,
        failingSection,
        weakestPrerequisite,
        currentFailureCount
      ),
  },
  pathwayExam: {
    getConfig: (pathwayId: string): Promise<import('../shared/curriculum-exam').CurriculumExamConfig> =>
      ipcRenderer.invoke('pathways:get-exam-config', pathwayId),
    saveConfig: (config: unknown): Promise<import('../shared/curriculum-exam').CurriculumExamConfig> =>
      ipcRenderer.invoke('pathways:save-exam-config', config),
    previewReplan: (
      pathwayId: string,
      lang: 'ar' | 'en',
      draft?: unknown
    ): Promise<import('../shared/curriculum-exam').ReplanResult> =>
      ipcRenderer.invoke('pathways:get-replan-preview', pathwayId, lang, draft),
    applyReplan: (pathwayId: string, schedule: { taskId: string; date: string }[]): Promise<void> =>
      ipcRenderer.invoke('pathways:apply-replan', pathwayId, schedule),
  },
  lectures: {
    series: {
      list: (): Promise<import('../shared/lecture-series').LectureSeries[]> => ipcRenderer.invoke('lectures:series-list'),
      create: name => ipcRenderer.invoke('lectures:series-create', name),
      update: (id, changes) => ipcRenderer.invoke('lectures:series-update', id, changes),
      remove: id => ipcRenderer.invoke('lectures:series-remove', id),
      assign: (workId, seriesId) => ipcRenderer.invoke('lectures:series-assign', workId, seriesId),
      reorder: (id, workIds) => ipcRenderer.invoke('lectures:series-reorder', id, workIds),
    },
    online: {
      find: address => ipcRenderer.invoke('lectures:online-find', address),
      add: request => ipcRenderer.invoke('lectures:online-add', request),
      refresh: (seriesId, videoIds) => ipcRenderer.invoke('lectures:online-refresh', seriesId, videoIds),
      check: lectureId => ipcRenderer.invoke('lectures:online-check', lectureId),
      onProgress: listener => {
        const told = (_event: Electron.IpcRendererEvent, progress: import('../shared/online-lectures').OnlineProgress) => listener(progress);
        ipcRenderer.on('lectures:online-progress', told);
        return () => { ipcRenderer.removeListener('lectures:online-progress', told); };
      },
    },
    subtitles: (id, choose = false) => ipcRenderer.invoke('lectures:subtitles', id, choose),
    correct: (id, cue, text) => ipcRenderer.invoke('lectures:correct', id, { start: cue.start, end: cue.end }, text),
    list: () => ipcRenderer.invoke('lectures:list'),
    add: (folder?: boolean) => ipcRenderer.invoke('lectures:add', folder),
    addPaths: paths => ipcRenderer.invoke('lectures:add-paths', paths),
    relink: (id: string, newPath?: string) => ipcRenderer.invoke('lectures:relink', id, newPath),
    remove: id => ipcRenderer.invoke('lectures:remove', id),
    update: (id, changes) => ipcRenderer.invoke('lectures:update', id, changes),
    progress: id => ipcRenderer.invoke('lectures:progress', id),
    saveProgress: (id, progress) => ipcRenderer.invoke('lectures:save-progress', id, progress),
    saveDuration: (id, seconds) => ipcRenderer.invoke('lectures:save-duration', id, seconds),
    embeddedCover: id => ipcRenderer.invoke('lectures:embedded-cover', id),
    saveCoverFrame: (id, png) => ipcRenderer.invoke('lectures:save-cover-frame', id, png),
    shotsDirectory: () => ipcRenderer.invoke('lectures:shots-directory'),
  } satisfies import('../shared/lectures').LecturesAPI,
  transcription: {
    status: (preferredModel?: string) => ipcRenderer.invoke('transcription:status', preferredModel),
    getSettings: () => ipcRenderer.invoke('transcription:get-settings'),
    saveSettings: input => ipcRenderer.invoke('transcription:save-settings', input),
    beginWavUpload: options => ipcRenderer.invoke('transcription:begin-wav-upload', options),
    appendWavChunk: (uploadId, pcm16Base64) => ipcRenderer.invoke('transcription:append-wav-chunk', uploadId, pcm16Base64),
    abortWavUpload: uploadId => ipcRenderer.invoke('transcription:abort-wav-upload', uploadId),
    transcribeFile: request => ipcRenderer.invoke('transcription:transcribe-file', request),
    transcribeChunk: request => ipcRenderer.invoke('transcription:transcribe-chunk', request),
    cancel: (jobId?: string) => ipcRenderer.invoke('transcription:cancel', jobId),
    onProgress: callback => {
      const listener = (_event: Electron.IpcRendererEvent, progress: import('../shared/transcription').TranscriptionProgress) => callback(progress);
      ipcRenderer.on('transcription:progress', listener);
      return () => {
        ipcRenderer.removeListener('transcription:progress', listener);
      };
    },
  } satisfies import('../shared/transcription').TranscriptionAPI,
  voiceNotes: {
    saveAudio: request => ipcRenderer.invoke('voice-notes:save-audio', request),
    save: request => ipcRenderer.invoke('voice-notes:save', request),
    get: voiceId => ipcRenderer.invoke('voice-notes:get', voiceId),
    getAudioPath: voiceId => ipcRenderer.invoke('voice-notes:audio-path', voiceId),
    updateTranscript: (voiceId, cues) => ipcRenderer.invoke('voice-notes:update-transcript', voiceId, cues),
    applyCleaned: (voiceId, cleaned) => ipcRenderer.invoke('voice-notes:apply-cleaned', voiceId, cleaned),
    restoreOriginal: voiceId => ipcRenderer.invoke('voice-notes:restore-original', voiceId),
    getCleanupProviderInfo: () => ipcRenderer.invoke('voice-notes:cleanup-provider-info'),
    runCleanup: request => ipcRenderer.invoke('voice-notes:cleanup-run', request),
    cancelCleanup: (jobId?: string) => ipcRenderer.invoke('voice-notes:cleanup-cancel', jobId),
    onCleanupProgress: callback => {
      const listener = (_event: Electron.IpcRendererEvent, progress: import('../shared/voice-transcript-cleanup').VoiceCleanupProgress) => callback(progress);
      ipcRenderer.on('voice-notes:cleanup-progress', listener);
      return () => {
        ipcRenderer.removeListener('voice-notes:cleanup-progress', listener);
      };
    },
    remove: voiceId => ipcRenderer.invoke('voice-notes:remove', voiceId),
    listAll: () => ipcRenderer.invoke('voice-notes:list-all'),
  } satisfies import('../shared/voice-notes').VoiceNotesAPI,
  courses: {
    account: () => ipcRenderer.invoke('courses:account'),
    saveAccount: account => ipcRenderer.invoke('courses:save-account', account),
    forget: () => ipcRenderer.invoke('courses:forget'),
    importProgress: () => ipcRenderer.invoke('courses:import'),
    importExportFile: (filePath?: string) => ipcRenderer.invoke('courses:import-export', filePath),
    sessionStatus: () => ipcRenderer.invoke('courses:session-status'),
    openSignIn: () => ipcRenderer.invoke('courses:open-signin'),
    syncSession: () => ipcRenderer.invoke('courses:sync-session'),
    signOutSession: () => ipcRenderer.invoke('courses:sign-out'),
    notes: () => ipcRenderer.invoke('courses:notes'),
    syncNotes: (courseId, language) => ipcRenderer.invoke('courses:sync-notes', courseId, language),
    onNotesProgress: listener => {
      const handler = (_event: Electron.IpcRendererEvent, progress: { done: number; total: number }) => listener(progress);
      ipcRenderer.on('courses:notes-progress', handler);
      return () => { ipcRenderer.removeListener('courses:notes-progress', handler); };
    },
    snapshot: () => ipcRenderer.invoke('courses:snapshot'),
    viewShow: bounds => ipcRenderer.invoke('courses:view-show', bounds),
    viewBounds: bounds => ipcRenderer.send('courses:view-bounds', bounds),
    viewHide: () => ipcRenderer.send('courses:view-hide'),
    viewClose: () => ipcRenderer.send('courses:view-close'),
    viewCommand: command => ipcRenderer.invoke('courses:view-command', command),
    viewOpen: url => ipcRenderer.invoke('courses:view-open', url),
    viewSnapshot: () => ipcRenderer.invoke('courses:view-snapshot'),
    viewSelection: () => ipcRenderer.invoke('courses:view-selection'),
    viewFrame: () => ipcRenderer.invoke('courses:view-frame'),
    onViewState: listener => {
      const handler = (_event: Electron.IpcRendererEvent, state: import('../shared/courses').CourseraViewState) => listener(state);
      ipcRenderer.on('courses:view-state', handler);
      return () => { ipcRenderer.removeListener('courses:view-state', handler); };
    },
  } satisfies import('../shared/courses').CoursesAPI,
  features: {
    edition: () => ipcRenderer.invoke('features:edition'),
    list: language => ipcRenderer.invoke('features:list', language),
    install: id => ipcRenderer.invoke('features:install', id),
    installFile: id => ipcRenderer.invoke('features:install-file', id),
    cancel: id => ipcRenderer.invoke('features:cancel', id),
    remove: id => ipcRenderer.invoke('features:remove', id),
    onChanged: listener => {
      const handler = () => listener();
      ipcRenderer.on('features:changed', handler);
      return () => { ipcRenderer.removeListener('features:changed', handler); };
    },
  } satisfies import('../shared/features').FeaturesAPI,
  addons: {
    list: () => ipcRenderer.invoke('addons:list'),
    setEnabled: (id, enabled, options) => ipcRenderer.invoke('addons:set-enabled', id, enabled, options),
    onChanged: listener => {
      const handler = () => listener();
      ipcRenderer.on('addons:changed', handler);
      return () => { ipcRenderer.removeListener('addons:changed', handler); };
    },
  } satisfies import('../shared/addons').AddonsAPI,
  sources: {
    get: () => ipcRenderer.invoke('sources:get'),
    feed: () => ipcRenderer.invoke('sources:feed'),
    checkFeed: () => ipcRenderer.invoke('sources:feed-check'),
    setFeedAutomatic: automatic => ipcRenderer.invoke('sources:feed-auto', automatic),
    importFile: () => ipcRenderer.invoke('sources:import-file'),
    update: address => ipcRenderer.invoke('sources:update', address),
    reset: () => ipcRenderer.invoke('sources:reset'),
  } satisfies import('../shared/source-urls').SourceUrlsAPI,
  /** KEY-626..KEY-633, KEY-854: paper books, photographed with the phone (add-on `bookScanner`). */
  bookScanner: {
    open: () => ipcRenderer.invoke('book-scanner:open'),
    setChoices: (id, choices) => ipcRenderer.invoke('book-scanner:set-choices', id, choices),
    setRow: (id, row) => ipcRenderer.invoke('book-scanner:set-row', id, row),
    addPhotos: (id, photos) => ipcRenderer.invoke('book-scanner:add-photos', id, photos),
    picture: (id, itemId, which) => ipcRenderer.invoke('book-scanner:picture', id, itemId, which),
    trimmed: (id, itemId, cover, version) => ipcRenderer.invoke('book-scanner:trimmed', id, itemId, cover, version),
    findCovers: (id, itemId) => ipcRenderer.invoke('book-scanner:find-covers', id, itemId),
    takeCover: (id, itemId, index) => ipcRenderer.invoke('book-scanner:take-cover', id, itemId, index),
    change: (id, itemId, change) => ipcRenderer.invoke('book-scanner:change', id, itemId, change),
    chooseCover: (id, itemId, picture) => ipcRenderer.invoke('book-scanner:choose-cover', id, itemId, picture),
    searchByPhoto: (id, itemId) => ipcRenderer.invoke('book-scanner:search-by-photo', id, itemId),
    remove: (id, itemId) => ipcRenderer.invoke('book-scanner:remove', id, itemId),
    putBack: (id, itemId) => ipcRenderer.invoke('book-scanner:put-back', id, itemId),
    add: id => ipcRenderer.invoke('book-scanner:add', id),
    undo: (id, workIds) => ipcRenderer.invoke('book-scanner:undo', id, workIds),
    setPhotoKey: key => ipcRenderer.invoke('book-scanner:set-photo-key', key),
    hasPhotoKey: () => ipcRenderer.invoke('book-scanner:has-photo-key'),
    phoneStart: (id, address, lang) => ipcRenderer.invoke('book-scanner:phone-start', id, address, lang),
    phoneStop: () => ipcRenderer.invoke('book-scanner:phone-stop'),
    onChange: listener => { const on = (_event: unknown, value: Parameters<typeof listener>[0]) => listener(value); ipcRenderer.on('book-scanner:changed', on); return () => { ipcRenderer.removeListener('book-scanner:changed', on); }; },
    onPhone: listener => { const on = (_event: unknown, value: Parameters<typeof listener>[0]) => listener(value); ipcRenderer.on('book-scanner:phone', on); return () => { ipcRenderer.removeListener('book-scanner:phone', on); }; },
    onDigital: listener => { const on = (_event: unknown, value: Parameters<typeof listener>[0]) => listener(value); ipcRenderer.on('book-scanner:digital', on); return () => { ipcRenderer.removeListener('book-scanner:digital', on); }; },
  } satisfies import('../shared/paper-books').PaperBooksAPI as import('../shared/paper-books').PaperBooksAPI,
  studyInsights: {
    setPaused: paused => ipcRenderer.invoke('study-planner:pause', paused),
    summary: (): Promise<import('../shared/study-insights').StudyInsights> => ipcRenderer.invoke('study-planner:summary'),
    preferences: (): Promise<import('../shared/study-insights').StudyPreferences> => ipcRenderer.invoke('study-planner:preferences'),
    savePreferences: input => ipcRenderer.invoke('study-planner:save-preferences', input),
    words: bookId => ipcRenderer.invoke('study-planner:words', bookId),
    rhythmDailyActivity: days => ipcRenderer.invoke('study-planner:rhythm-activity', days),
    progressTargets: () => ipcRenderer.invoke('study-planner:progress-targets'),
    progressSummary: (targetKind, targetId) => ipcRenderer.invoke('study-planner:progress-summary', targetKind, targetId),
  } satisfies import('../shared/study-insights').StudyInsightsAPI,
  studyWird: {
    getConfig: (): Promise<import('../shared/quran-wird').QuranWirdConfig> => ipcRenderer.invoke('study-planner:wird-get-config'),
    saveConfig: (input: unknown): Promise<import('../shared/quran-wird').QuranWirdConfig> => ipcRenderer.invoke('study-planner:wird-save-config', input),
    syncToday: (todayStr: string): Promise<import('../shared/quran-wird').TodayWirdSyncResult | null> => ipcRenderer.invoke('study-planner:wird-sync-today', todayStr),
    complete: (todayStr: string, taskId?: string): Promise<import('../shared/quran-wird').TodayWirdSyncResult> => ipcRenderer.invoke('study-planner:wird-complete', todayStr, taskId),
    hasLayout: (profile: import('../shared/quran-wird').QuranWirdProfile): Promise<boolean> => ipcRenderer.invoke('study-planner:wird-has-layout', profile),
  },
  knowledgeCards: {
    decks: () => ipcRenderer.invoke('knowledge-cards:decks'),
    generateDeck: input => ipcRenderer.invoke('knowledge-cards:generate-deck', input),
    generateAyahDeck: input => ipcRenderer.invoke('knowledge-cards:generate-ayah-deck', input),
    generateHadithDeck: input => ipcRenderer.invoke('knowledge-cards:generate-hadith-deck', input),
    exportDeck: id => ipcRenderer.invoke('knowledge-cards:export-deck', id),
    recordAttempt: input => ipcRenderer.invoke('knowledge-cards:attempt', input),
    judgeAttempt: input => ipcRenderer.invoke('knowledge-cards:judge-attempt', input),
    listAttempts: query => ipcRenderer.invoke('knowledge-cards:attempts', query),
    clearPracticeHistory: confirmed => ipcRenderer.invoke('knowledge-cards:clear-practice', confirmed),
    update: (id, input, revision) => ipcRenderer.invoke('knowledge-cards:update', id, input, revision),
    reviewQueue: (deckId?: string | null) => ipcRenderer.invoke('knowledge-cards:review-queue', deckId),
    gradeReview: input => ipcRenderer.invoke('knowledge-cards:grade-review', input),
    undoReview: () => ipcRenderer.invoke('knowledge-cards:undo-review'),
    deckTree: () => ipcRenderer.invoke('knowledge-cards:deck-tree'),
    createDeck: input => ipcRenderer.invoke('knowledge-cards:create-deck', input),
    createFilteredDeck: input => ipcRenderer.invoke('knowledge-cards:create-filtered-deck', input),
    renameDeck: (id, name) => ipcRenderer.invoke('knowledge-cards:rename-deck', id, name),
    moveDeck: (id, parentId) => ipcRenderer.invoke('knowledge-cards:move-deck', id, parentId),
    deleteDeck: (id, confirmWithCards?: boolean) => ipcRenderer.invoke('knowledge-cards:delete-deck', id, confirmWithCards),
    deleteDeckAndCards: (id: string, keepIn: string | null) => ipcRenderer.invoke('knowledge-cards:delete-deck-and-cards', id, keepIn),
    undoDeleteDeck: () => ipcRenderer.invoke('knowledge-cards:undo-delete-deck'),
    getCard: (id: string) => ipcRenderer.invoke('knowledge-cards:get-card', id),
    countSearch: (search: string) => ipcRenderer.invoke('knowledge-cards:count-search', search),
    assignPreset: (deckId, presetId) => ipcRenderer.invoke('knowledge-cards:assign-preset', deckId, presetId),
    listPresets: (): Promise<import('../shared/srs').SrsPreset[]> => ipcRenderer.invoke('knowledge-cards:list-presets'),
    savePreset: (input): Promise<import('../shared/srs').SrsPreset> => ipcRenderer.invoke('knowledge-cards:save-preset', input),
    copyPreset: (id: string, newName?: string): Promise<import('../shared/srs').SrsPreset> => ipcRenderer.invoke('knowledge-cards:copy-preset', id, newName),
    deletePreset: (id: string): Promise<boolean> => ipcRenderer.invoke('knowledge-cards:delete-preset', id),
    browse: (query?: import('../shared/revision-browser').RevisionBrowseQuery): Promise<import('../shared/revision-browser').RevisionBrowseResult> =>
      ipcRenderer.invoke('knowledge-cards:browse', query),
    bulkAction: (input: import('../shared/revision-browser').RevisionBulkAction): Promise<import('../shared/revision-browser').RevisionBulkResult> =>
      ipcRenderer.invoke('knowledge-cards:bulk-action', input),
    buryCard: (cardId: string, deckId?: string | null) => ipcRenderer.invoke('knowledge-cards:bury-card', cardId, deckId),
    buryNoteSiblings: (cardId: string, deckId?: string | null) => ipcRenderer.invoke('knowledge-cards:bury-siblings', cardId, deckId),
    unbury: (deckId?: string | null, cardId?: string | null) => ipcRenderer.invoke('knowledge-cards:unbury', deckId, cardId),
    suspendCard: (cardId: string, suspended: boolean, deckId?: string | null) => ipcRenderer.invoke('knowledge-cards:suspend-card', cardId, suspended, deckId),
    forgetCard: (cardId: string, deckId?: string | null) => ipcRenderer.invoke('knowledge-cards:forget-card', cardId, deckId),
    setDueDate: (cardId: string, days: number, deckId?: string | null) => ipcRenderer.invoke('knowledge-cards:set-due-date', cardId, days, deckId),
    getBalance: (): Promise<import('../shared/srs-balance').SrsBalance> => ipcRenderer.invoke('knowledge-cards:get-balance'),
    setBalance: (balance: import('../shared/srs-balance').SrsBalance): Promise<import('../shared/srs-balance').SrsBalance> => ipcRenderer.invoke('knowledge-cards:set-balance', balance),
    getRolloverHour: (): Promise<number> => ipcRenderer.invoke('knowledge-cards:get-rollover-hour'),
    setRolloverHour: (hour: number): Promise<number> => ipcRenderer.invoke('knowledge-cards:set-rollover-hour', hour),
    deckOverview: (deckId: string) => ipcRenderer.invoke('knowledge-cards:deck-overview', deckId),
    studiedToday: (deckId?: string | null) => ipcRenderer.invoke('knowledge-cards:studied-today', deckId),
    updateDeckMeta: (input: import('../shared/srs').UpdateDeckMetaInput) =>
      ipcRenderer.invoke('knowledge-cards:update-deck-meta', input),
    assignPresetToSubtree: (deckId: string, presetId: string | null): Promise<number> =>
      ipcRenderer.invoke('knowledge-cards:assign-preset-subtree', deckId, presetId),
    getCollectionOptions: () => ipcRenderer.invoke('knowledge-cards:get-collection-options'),
    setCollectionOptions: (
      patch: Partial<import('../shared/srs-options').SrsCollectionOptions>,
    ) => ipcRenderer.invoke('knowledge-cards:set-collection-options', patch),
    customStudy: (input: import('../shared/srs').CustomStudyInput) =>
      ipcRenderer.invoke('knowledge-cards:custom-study', input),
    rebuildFilteredDeck: (deckId: string) =>
      ipcRenderer.invoke('knowledge-cards:rebuild-filtered-deck', deckId),
    emptyFilteredDeck: (deckId: string) =>
      ipcRenderer.invoke('knowledge-cards:empty-filtered-deck', deckId),
    reschedulePreset: (presetId: string) =>
      ipcRenderer.invoke('knowledge-cards:reschedule-preset', presetId),
    cardInfo: (cardId: string) => ipcRenderer.invoke('knowledge-cards:card-info', cardId),
    list: query => ipcRenderer.invoke('knowledge-cards:list', query),
    save: input => ipcRenderer.invoke('knowledge-cards:save', input),
    listPreserved: () => ipcRenderer.invoke('knowledge-cards:preserved'),
    remove: id => ipcRenderer.invoke('knowledge-cards:remove', id),
    setMemorizing: (id, memorizing) => ipcRenderer.invoke('knowledge-cards:set-memorizing', id, memorizing),
    forWork: (workId) => ipcRenderer.invoke('knowledge-cards:for-work', workId),
  } satisfies import('../shared/types/knowledge-cards').KnowledgeCardsAPI,
  cardNotes: {
    listTypes: () => ipcRenderer.invoke('card-notes:list-types'),
    getType: (id: string) => ipcRenderer.invoke('card-notes:get-type', id),
    saveType: (input: unknown) => ipcRenderer.invoke('card-notes:save-type', input),
    deleteType: (id: string) => ipcRenderer.invoke('card-notes:delete-type', id),
    listNotes: (query?: unknown) => ipcRenderer.invoke('card-notes:list-notes', query),
    getNote: (id: string) => ipcRenderer.invoke('card-notes:get-note', id),
    saveNote: (input: unknown) => ipcRenderer.invoke('card-notes:save-note', input),
    forkNote: (noteId: string, deckId: string) => ipcRenderer.invoke('card-notes:fork-note', noteId, deckId),
    restoreSourceText: (noteId: string) => ipcRenderer.invoke('card-notes:restore-source-text', noteId),
    getCards: (noteId: string) => ipcRenderer.invoke('card-notes:get-cards', noteId),
    getDecks: (noteId: string) => ipcRenderer.invoke('card-notes:get-decks', noteId),
    linkDeck: (noteId: string, deckId: string) => ipcRenderer.invoke('card-notes:link-deck', noteId, deckId),
  } satisfies import('../shared/types/card-notes').CardNotesAPI,
  // KEY-401: biography decks from library authors and Wikipedia quick-cards.
  personDecks: {
    authorDeck: (input: { deckName: string; categoryId?: string | null; language: 'ar' | 'en' }): Promise<{ ok: true; data: { deckId: string; people: number; added: number; updated: number; linked: number } } | { ok: false; error: string }> => ipcRenderer.invoke('person-decks:author-deck', input),
    wikipediaCard: (input: { title: string; lang: string; language: 'ar' | 'en'; deckId?: string | null }): Promise<{ ok: true; data: { deckId: string; noteId: string; created: boolean; title: string } } | { ok: false; error: string }> => ipcRenderer.invoke('person-decks:wikipedia-card', input),
  },
  // KEY-400: lexicon vocabulary decks, translation cards, quick-add lookups, Quranic roots & tafsir cards.
  lexiconDecks: {
    importDictionary: (input: { dictId: string; deckId?: string | null; deckName?: string | null; filterMode?: 'prefix' | 'list'; prefix?: string; wordList?: string[] | string; limit?: number; reversed?: boolean | null; language: 'ar' | 'en' }): Promise<{ ok: true; data: { deckId: string; noteTypeId: 'stock-basic' | 'stock-basic-reversed'; reversed: boolean; totalMatched: number; added: number; updated: number; skipped: number } } | { ok: false; error: string }> => ipcRenderer.invoke('lexicon-decks:import-dictionary', input),
    quickAdd: (input: { word: string; meaning: string; source: string; kind?: 'dictionary' | 'quran-word'; deckId?: string | null; reversed?: boolean; language: 'ar' | 'en' }): Promise<{ ok: true; data: { deckId: string; deckName: string; noteId: string; duplicate: boolean } } | { ok: false; error: string }> => ipcRenderer.invoke('lexicon-decks:quick-add', input),
    lastDeck: (): Promise<{ ok: true; data: string | null } | { ok: false; error: string }> => ipcRenderer.invoke('lexicon-decks:last-deck'),
    rootCard: (input: { root: string; deckId?: string | null; deckName?: string | null; language: 'ar' | 'en' }): Promise<{ ok: true; data: { deckId: string; noteId: string; dashedRoot: string; created: boolean; hasLexiconSource: boolean; wordCount: number } } | { ok: false; error: string }> => ipcRenderer.invoke('lexicon-decks:root-card', input),
    rootDeck: (input: { deckName: string; surah?: number | null; limit?: number; language: 'ar' | 'en' }): Promise<{ ok: true; data: { deckId: string; roots: number; added: number; updated: number; linked: number } } | { ok: false; error: string }> => ipcRenderer.invoke('lexicon-decks:root-deck', input),
    tafsirWorks: (): Promise<{ ok: true; data: Array<{ id: string; title: string; annotationCount: number; isTafsirCategory: boolean }> } | { ok: false; error: string }> => ipcRenderer.invoke('lexicon-decks:tafsir-works'),
    tafsirDeck: (input: { deckName: string; workId?: string | null; includeQuranAnnotations?: boolean; language: 'ar' | 'en' }): Promise<{ ok: true; data: { deckId: string; total: number; added: number; updated: number; linked: number } } | { ok: false; error: string }> => ipcRenderer.invoke('lexicon-decks:tafsir-deck', input),
  },
  // KEY-412: "Revise next" rule-based recommendations.
  // KEY-392: lossless Anki package (.apkg/.colpkg) import and .apkg export.
  ankiPackage: {
    import: (input?: { filePath?: string; policy?: 'if-newer' | 'always' | 'never'; mergeNoteTypes?: boolean; language?: 'ar' | 'en' }): Promise<{ ok: true; data: import('../main/services/anki/apkg-import').AnkiImportReport | null } | { ok: false; error: string }> =>
      ipcRenderer.invoke('anki-package:import', input ?? {}),
    export: (input?: { filePath?: string; deckIds?: string[]; includeScheduling?: boolean; includeMedia?: boolean; defaultName?: string; language?: 'ar' | 'en' }): Promise<{ ok: true; data: import('../main/services/anki/apkg-export').AnkiExportReport | null } | { ok: false; error: string }> =>
      ipcRenderer.invoke('anki-package:export', input ?? {}),
    cancel: (): Promise<boolean> => ipcRenderer.invoke('anki-package:cancel'),
    onProgress: (callback: (progress: import('../shared/anki-package').AnkiPackageProgress) => void) => {
      const sub = (_: unknown, data: import('../shared/anki-package').AnkiPackageProgress) => callback(data);
      ipcRenderer.on('anki-package:progress', sub);
      return () => { ipcRenderer.removeListener('anki-package:progress', sub); };
    },
  },
  // KEY-386: personal lists (Starred plus named lists of books, ayahs, hadith and poems).
  personalLists: {
    invoke: <T = unknown>(action: 'all' | 'create' | 'rename' | 'remove' | 'reorder' | 'items' | 'add' | 'add-many' | 'remove-item' | 'reorder-items' | 'toggle-star' | 'membership' | 'filter', ...args: unknown[]): Promise<{ ok: true; data: T } | { ok: false; error: string }> =>
      ipcRenderer.invoke(`personal-lists:${action}`, ...args),
  },
  // KEY-529: series of any material in the library.
  librarySeries: {
    list: () => ipcRenderer.invoke('library-series:list'),
    create: (name, workIds, id) => ipcRenderer.invoke('library-series:create', name, workIds, id),
    rename: (id, name) => ipcRenderer.invoke('library-series:rename', id, name),
    remove: id => ipcRenderer.invoke('library-series:remove', id),
    add: (id, workIds) => ipcRenderer.invoke('library-series:add', id, workIds),
    take: (id, workId) => ipcRenderer.invoke('library-series:take', id, workId),
    reorder: (id, workIds) => ipcRenderer.invoke('library-series:reorder', id, workIds),
  } satisfies import('../shared/library-series').LibrarySeriesAPI as import('../shared/library-series').LibrarySeriesAPI,
  // KEY-427 (WS-12): move tabs between app windows, persist secondary windows, and receive dragged/closed tabs.
  workspaceWindow: {
    isSecondary: process.argv.includes('--baglib-secondary-window'),
    holdScreenGuides: process.argv.includes('--baglib-hold-screen-guides'),
    moveTab: (payload: import('../shared/workspace-window-transfer').TabMoveRequest): Promise<import('../shared/workspace-window-transfer').MoveTabResult> =>
      ipcRenderer.invoke('workspace:move-tab-to-new-window', payload),
    // Memoized: main hands the waiting tab over once, and React may run the effect that asks twice in development.
    ready: (): Promise<import('../shared/workspace-window-transfer').WorkspaceWindowInfo> =>
      (windowReadyPromise ??= ipcRenderer.invoke('workspace:window-ready')),
    saveTabs: (state: import('../shared/workspace-tabs').TabsState): Promise<boolean> =>
      ipcRenderer.invoke('workspace:save-window-tabs', state),
    onReceiveTab: (callback: (payload: import('../shared/workspace-window-transfer').TabTransferPayload) => void): (() => void) => {
      const listener = (_event: unknown, payload: import('../shared/workspace-window-transfer').TabTransferPayload) => callback(payload);
      ipcRenderer.on('workspace:receive-tab', listener);
      return () => ipcRenderer.removeListener('workspace:receive-tab', listener);
    },
    onAppendClosedTabs: (callback: (tabs: import('../shared/workspace-tabs').WorkspaceTab[]) => void): (() => void) => {
      const listener = (_event: unknown, tabs: import('../shared/workspace-tabs').WorkspaceTab[]) => callback(tabs);
      ipcRenderer.on('workspace:append-closed-tabs', listener);
      return () => ipcRenderer.removeListener('workspace:append-closed-tabs', listener);
    },
  },
  revisionRecommendations: {
    list: (): Promise<{ ok: true; data: import('../shared/revision-recommendations').Recommendation[] } | { ok: false; error: string }> => ipcRenderer.invoke('revision-recommendations:list'),
    dismiss: (id: string): Promise<{ ok: true; data: null } | { ok: false; error: string }> => ipcRenderer.invoke('revision-recommendations:dismiss', id),
  },
  // KEY-398: book revision — book/category decks, AI questions (accepted before saving), "time to revise".
  bookRevision: {
    bookDeck: (workId: string): Promise<{ ok: true; data: { deckId: string; added: number; created: boolean } } | { ok: false; error: string; detail?: string }> => ipcRenderer.invoke('book-revision:book-deck', workId),
    categoryDeck: (categoryId: string, language: 'ar' | 'en'): Promise<{ ok: true; data: { deckId: string; books: number; added: number } } | { ok: false; error: string; detail?: string }> => ipcRenderer.invoke('book-revision:category-deck', categoryId, language),
    sources: (workId: string): Promise<{ ok: true; data: { count: number } } | { ok: false; error: string }> => ipcRenderer.invoke('book-revision:sources', workId),
    generate: (input: { workId: string; language: 'ar' | 'en'; allowRemote: boolean; kinds: Array<'qa' | 'choice'> }): Promise<{ ok: true; data: { suggestions: import('../shared/book-questions').BookQuestionSuggestion[]; sources: number } } | { ok: false; error: string; detail?: string }> => ipcRenderer.invoke('book-revision:generate', input),
    accept: (input: { workId: string; deckId?: string | null; language: 'ar' | 'en'; questions: import('../shared/book-questions').AcceptedQuestion[] }): Promise<{ ok: true; data: { deckId: string; added: number } } | { ok: false; error: string; detail?: string }> => ipcRenderer.invoke('book-revision:accept', input),
    finishedPrompt: (value?: boolean): Promise<boolean> => ipcRenderer.invoke('book-revision:finished-prompt', value),
    onBookFinished: (callback: (event: { workId: string; title: string }) => void): (() => void) => {
      const listener = (_event: unknown, payload: { workId: string; title: string }) => callback(payload);
      ipcRenderer.on('book-revision:finished', listener);
      return () => ipcRenderer.removeListener('book-revision:finished', listener);
    },
  },
  deckSync: {
    list: (deckId?: string): Promise<import('../main/services/deck-sync').DeckSubscription[]> => ipcRenderer.invoke('deck-sync:list', deckId),
    subscribe: (input: { deckId: string; sourceKind: 'book_highlights' | 'book_comments' | 'sunnah_book' | 'sunnah_bab' | 'hadith_collection' | 'poem' | 'poet' | 'list' | 'lexicon'; sourceRef: string; newItems: 'silent' | 'toast'; cards?: Array<'full' | 'matn' | 'isnad'>; noteTypeId?: 'stock-context-cloze' | 'stock-poem-whole' | 'stock-basic' | 'stock-basic-reversed'; prompt?: 'ajuz' | 'verse'; chunk?: number; prefix?: string; limit?: number }): Promise<{ subscription: import('../main/services/deck-sync').DeckSubscription; result: import('../main/services/deck-sync').SyncResult }> => ipcRenderer.invoke('deck-sync:subscribe', input),
    unsubscribe: (id: string): Promise<boolean> => ipcRenderer.invoke('deck-sync:unsubscribe', id),
    setPolicy: (id: string, newItems: 'silent' | 'toast'): Promise<import('../main/services/deck-sync').DeckSubscription> => ipcRenderer.invoke('deck-sync:set-policy', id, newItems),
    syncNow: (id: string): Promise<import('../main/services/deck-sync').SyncResult> => ipcRenderer.invoke('deck-sync:sync-now', id),
    pending: (): Promise<ReturnType<import('../main/services/deck-sync').DeckSyncService['pending']>> => ipcRenderer.invoke('deck-sync:pending'),
    resolveChange: (noteId: string, choice: 'update' | 'keep'): Promise<boolean> => ipcRenderer.invoke('deck-sync:resolve-change', noteId, choice),
    resolveOrphan: (noteId: string, choice: 'delete' | 'keep'): Promise<boolean> => ipcRenderer.invoke('deck-sync:resolve-orphan', noteId, choice),
    generateNarratorDeck: (input: { deckName: string; source: { kind: 'mastered' } | { kind: 'sunnah_book' | 'sunnah_bab'; ref: string }; fields: Array<'kunya' | 'nasab' | 'laqab' | 'tabaqah' | 'death' | 'grade' | 'teachers' | 'students'> }): Promise<{ deckId: string; added: number; updated: number; linked: number; narrators: number }> => ipcRenderer.invoke('knowledge-cards:generate-narrator-deck', input),
    onChanged: (listener: (result: import('../main/services/deck-sync').SyncResult) => void) => {
      const handler = (_: unknown, result: import('../main/services/deck-sync').SyncResult) => listener(result);
      ipcRenderer.on('deck-sync:changed', handler);
      return () => { ipcRenderer.removeListener('deck-sync:changed', handler); };
    },
  },
  cardMedia: {
    pickImage: (): Promise<{ name: string; dataUrl: string } | null> => ipcRenderer.invoke('card-media:pick-image'),
    saveBytes: (bytes: Uint8Array): Promise<{ name: string; dataUrl: string }> => ipcRenderer.invoke('card-media:save-bytes', bytes),
    read: (name: string): Promise<{ name: string; dataUrl: string } | null> => ipcRenderer.invoke('card-media:read', name),
  },
  knowledgeHistory: {
    versions: (id:string,before?:number)=>ipcRenderer.invoke('knowledge-history:request','versions',{id,before}),
    snapshot: (id,revision)=>ipcRenderer.invoke('knowledge-history:request','snapshot',{id,revision}),
    restore: (id,revision,expected,keepExistingAssociations)=>ipcRenderer.invoke('knowledge-history:request','restore',{id,revision,expected,keepExistingAssociations}),
    trash: ()=>ipcRenderer.invoke('knowledge-history:request','trash'),
    erase: (id,removeManagedBackups)=>ipcRenderer.invoke('knowledge-history:request','erase',{id,removeManagedBackups}),
    questions: ()=>ipcRenderer.invoke('knowledge-history:request','questions'),
    setQuestion: (id,status)=>ipcRenderer.invoke('knowledge-history:request','question-set',{id,status}),
    captureEnabled: ()=>ipcRenderer.invoke('knowledge-history:request','capture-enabled'),
    setCapture: enabled=>ipcRenderer.invoke('knowledge-history:request','capture-set',{enabled}),
    conversionReport: ()=>ipcRenderer.invoke('knowledge-history:request','conversion-report'),
    reading: workId=>ipcRenderer.invoke('knowledge-history:request','reading',{workId}),
    saveReflection: input=>ipcRenderer.invoke('knowledge-history:request','reflection-save',input),
    addAction: (id,title)=>ipcRenderer.invoke('knowledge-history:request','action',{id,title}),
    addQuote: (id,text)=>ipcRenderer.invoke('knowledge-history:request','quote',{id,text}),
    addComment: (id,text,options?)=>ipcRenderer.invoke('knowledge-history:request','comment',{id,text,...(options?.parentId?{parentId:options.parentId}:{}),...(options?.anchor?{anchor:options.anchor}:{}),...(options?.actor?{actor:options.actor}:{})}),
    comments: id=>ipcRenderer.invoke('knowledge-history:request','comments',{id}),
    commentCounts: ()=>ipcRenderer.invoke('knowledge-history:request','comment-counts'),
    commentTotals: ()=>ipcRenderer.invoke('knowledge-history:request','comment-totals') as Promise<Record<string,{open:number;total:number}>>,
    editComment: (commentId,text,actor)=>ipcRenderer.invoke('knowledge-history:request','comment-edit',{commentId,text,actor}),
    resolveComment: (commentId,resolved,actor)=>ipcRenderer.invoke('knowledge-history:request','comment-resolve',{commentId,resolved,actor}),
    removeComment: (commentId,actor)=>ipcRenderer.invoke('knowledge-history:request','comment-remove',{commentId,actor}),
  } satisfies import('../shared/knowledge-history').HistoryAPI,
  commentary: {
    list: reference=>ipcRenderer.invoke('knowledge-history:request','commentary-list',{reference}),
    search: query=>ipcRenderer.invoke('knowledge-history:request','commentary-search',{query}),
    save: input=>ipcRenderer.invoke('knowledge-history:request','commentary-save',input),
    remove: id=>ipcRenderer.invoke('knowledge-history:request','commentary-remove',{id}),
  } satisfies import('../shared/personal-commentary').CommentaryAPI,
  studyNotes: {
    list: () => ipcRenderer.invoke('study-notes:list') as Promise<import('../shared/study-notes').StudyNote[]>,
    save: (input: StudyNoteInput) => ipcRenderer.invoke('study-notes:save', input) as Promise<import('../shared/study-notes').StudyNote>,
    remove: (id: string) => ipcRenderer.invoke('study-notes:remove', id) as Promise<void>,
    canvas: {
      get: (id: string) => ipcRenderer.invoke('study-notes:canvas-get', id) as Promise<import('../shared/study-notes').StudyNoteCanvas | null>,
      save: (id: string, value: { snapshot: string; markdownHash: string; mode: 'page' | 'edgeless' }) => ipcRenderer.invoke('study-notes:canvas-save', id, value) as Promise<void>,
      ids: () => ipcRenderer.invoke('study-notes:canvas-ids') as Promise<string[]>,
    },
    exportMarkdown: (ids?: string[]) => ipcRenderer.invoke('study-notes:export-markdown', ids) as Promise<{ folder: string; count: number } | null>,
    exportOpenFormat: (ids: string[], format: 'markdown' | 'csv' | 'latex', canvas?: 'ar' | 'en') => ipcRenderer.invoke('study-notes:export-open-format', ids, format, null, canvas) as Promise<({ folder: string; count: number } & { canvases?: number; canvasesFailed?: number }) | null>,
    importMarkdown: () => ipcRenderer.invoke('study-notes:import-markdown') as Promise<{ count: number } | null>,
    exportFolders: (ids: string[], folders: Record<string, string[]>, canvas?: 'ar' | 'en') => ipcRenderer.invoke('study-notes:export-open-format', ids, 'markdown', folders, canvas) as Promise<({ folder: string; count: number } & { canvases?: number; canvasesFailed?: number }) | null>,
    importPrepare: (kind: 'markdown' | 'folder' | 'docx' | 'csv') => ipcRenderer.invoke('study-notes:import-prepare', kind) as Promise<{ token: string; count: number; titles: string[] } | null>,
    importCommit: (token: string, attach?: { target: string; label: string }) => ipcRenderer.invoke('study-notes:import-commit', token, attach) as Promise<{ count: number }>,
    exportPdf: (title: string, html: string, language: string, layout?: import('../shared/word-export').WordLayout) => ipcRenderer.invoke('study-notes:export-pdf', title, html, language, layout) as Promise<{ file: string } | null>,
    exportWord: (ids: string[], language: string, layout?: import('../shared/word-export').WordLayout, canvas?: 'ar' | 'en') => ipcRenderer.invoke('study-notes:export-word', ids, language, layout, canvas) as Promise<({ file: string; count: number } & { canvases?: number; canvasesFailed?: number }) | null>,
    onChanged: (callback: (payload?: { action: 'save'; note: import('../shared/study-notes').StudyNote } | { action: 'remove'; id: string }) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, payload?: { action: 'save'; note: import('../shared/study-notes').StudyNote } | { action: 'remove'; id: string }) => callback(payload);
      ipcRenderer.on('study-notes:changed', listener);
      return () => { ipcRenderer.removeListener('study-notes:changed', listener); };
    },
  },
  writingExport: {
    exportZip: (lang?: 'ar' | 'en') =>
      ipcRenderer.invoke('writing-export:export-zip', lang) as Promise<import('../shared/writing-export').WritingExportResult>,
    cancel: () => ipcRenderer.invoke('writing-export:cancel') as Promise<void>,
    onProgress: (callback: (progress: import('../shared/writing-export').WritingExportProgress) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, progress: import('../shared/writing-export').WritingExportProgress) => callback(progress);
      ipcRenderer.on('writing-export:progress', listener);
      return () => { ipcRenderer.removeListener('writing-export:progress', listener); };
    },
  } satisfies import('../shared/writing-export').WritingExportAPI,
  dataExport: {
    estimate: () =>
      ipcRenderer.invoke('data-export:estimate') as Promise<import('../shared/data-export').DataExportEstimate>,
    run: (request: import('../shared/data-export').DataExportRequest) =>
      ipcRenderer.invoke('data-export:run', request) as Promise<import('../shared/data-export').DataExportResult>,
    cancel: () => ipcRenderer.invoke('data-export:cancel') as Promise<void>,
    openOutput: (targetPath: string) =>
      ipcRenderer.invoke('data-export:open-output', targetPath) as Promise<void>,
    onProgress: (callback: (progress: import('../shared/data-export').DataExportProgress) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, progress: import('../shared/data-export').DataExportProgress) => callback(progress);
      ipcRenderer.on('data-export:progress', listener);
      return () => { ipcRenderer.removeListener('data-export:progress', listener); };
    },
  } satisfies import('../shared/data-export').DataExportAPI,
  pdfCompare: {
    run: (workA: string, workB: string, options?: { ignoreDiacritics?: boolean; passwordA?: string; passwordB?: string }) => ipcRenderer.invoke('pdf-compare:run', workA, workB, options) as Promise<{ ok: true; data: import('../shared/text-compare').CompareResult & { limited: boolean } } | { ok: false; error: string }>,
  },
  appClose: {
    /** An active manuscript save must finish before the native window closes. */
    hold: () => ipcRenderer.send('app:close-hold'),
    /** The window asks before closing; answer with answer(true) to close or answer(false) to stay. */
    onRequested: (listener: () => void) => { const wrapped = () => listener(); ipcRenderer.on('app:close-requested', wrapped); return () => { ipcRenderer.removeListener('app:close-requested', wrapped); }; },
    answer: (close: boolean) => ipcRenderer.send('app:close-answer', close),
  },
  materialSave: (() => {
    type R<T> = Promise<{ ok: true; data: T } | { ok: false; error: string }>;
    return {
      policy: () => ipcRenderer.invoke('material-save:policy') as R<{ policy: import('../shared/material-save').SavePolicy; backupFolder: string; defaultFolder: string }>,
      setPolicy: (policy: import('../shared/material-save').SavePolicy) => ipcRenderer.invoke('material-save:set-policy', policy) as R<import('../shared/material-save').SavePolicy>,
      chooseFolder: (language: string) => ipcRenderer.invoke('material-save:choose-folder', language) as R<string | null>,
      status: (workId: string) => ipcRenderer.invoke('material-save:status', workId) as R<import('../shared/material-save').MaterialSaveStatus>,
      save: (workId: string) => ipcRenderer.invoke('material-save:save', workId) as R<{ written: boolean; reason?: string; externalChange?: boolean; ocrEmbedded?: number }>,
      queueOcrEmbed: (workId: string, pages?: number[]) => ipcRenderer.invoke('material-save:queue-ocr-embed', workId, pages) as R<{ queuedPages: number[] }>,
      exportCopy: (workId: string, options: import('../shared/material-save').ExportOptions, language: string) => ipcRenderer.invoke('material-save:export', workId, options, language) as R<{ path: string; items: number; bookmarks: number; covered?: number } | null>,
      restoreEmergency: (workId: string) => ipcRenderer.invoke('material-save:restore-emergency', workId) as R<void>,
      resolveIncident: (workId: string) => ipcRenderer.invoke('material-save:resolve', workId) as R<void>,
      undo: (workId: string) => ipcRenderer.invoke('material-save:undo', workId) as R<{ batch: string; items: number; action: string }>,
      redo: (workId: string) => ipcRenderer.invoke('material-save:redo', workId) as R<{ batch: string; items: number; action: string }>,
      history: (workId: string, limit?: number) => ipcRenderer.invoke('material-save:history', workId, limit) as R<Array<{ batch: string; at: string; action: string; kind: string; shape: string | null; page: number | null; preview: string; origin: 'reader' | 'notes'; items: number; status: 'active' | 'undone' | 'branch'; undone: boolean }>>,
      revertBatch: (workId: string, batch: string) => ipcRenderer.invoke('material-save:revert-batch', workId, batch) as R<{ reverted: number }>,
      redoBatch: (workId: string, batch: string) => ipcRenderer.invoke('material-save:redo-batch', workId, batch) as R<{ redone: number }>,
      restoreBatch: (workId: string, batch: string) => ipcRenderer.invoke('material-save:restore-batch', workId, batch) as R<{ restored: number }>,
    };
  })(),
  studyAssistant: {
    resumeExplainBack: (id:string) => ipcRenderer.invoke('study-assistant:resume-explain-back',id) as Promise<import('../shared/explain-back').ExplainResult<import('../shared/explain-back').ExplainCheck>>,
    explainBack: (request: import('../shared/explain-back').ExplainRequest) => ipcRenderer.invoke('study-assistant:explain-back',request) as Promise<import('../shared/explain-back').ExplainResult<import('../shared/explain-back').ExplainCheck>>,
    acceptExplainBack: (input: import('../shared/explain-back').ExplainAcceptance) => ipcRenderer.invoke('study-assistant:accept-explain-back',input) as Promise<import('../shared/explain-back').ExplainResult<{attempt: import('../shared/practice').PracticeAttempt;note: import('../shared/study-notes').StudyNote}>>,
    ask: (request: import('../shared/study-assistant').AssistantRequest) => ipcRenderer.invoke('study-assistant:ask', request) as Promise<{ ok: true; data: import('../shared/study-assistant').AssistantAnswer } | { ok: false; error: string; target?: string; detail?: string }>,
    /** KEY-384: the app-wide assistant chat. */
    chat: (request: import('../shared/assistant-chat').ChatRequest) => ipcRenderer.invoke('assistant:chat', request) as Promise<import('../shared/assistant-chat').ChatResponse>,
  },
  boards: {
    list: () => ipcRenderer.invoke('boards:list') as Promise<import('../shared/boards').BoardSummary[]>,
    get: (id: string) => ipcRenderer.invoke('boards:get', id) as Promise<import('../shared/boards').Board | null>,
    save: (input: import('../shared/boards').BoardInput) => ipcRenderer.invoke('boards:save', input) as Promise<import('../shared/boards').Board>,
    remove: (id: string) => ipcRenderer.invoke('boards:remove', id) as Promise<void>,
    onChanged: (callback: () => void) => {
      const listener = () => callback();
      ipcRenderer.on('boards:changed', listener);
      return () => { ipcRenderer.removeListener('boards:changed', listener); };
    },
  },
  knowledge: {
    getByWork: (workId: string, type?: string) => ipcRenderer.invoke('knowledge:get-by-work', workId, type),
    getAll: (types?: readonly import('../shared/types/knowledge').KnowledgeType[]) => ipcRenderer.invoke('knowledge:get-all', types),
    save: (payload: unknown) => ipcRenderer.invoke('knowledge:save', payload),
    delete: (knowledgeId: string, actor?: 'reader') => ipcRenderer.invoke('knowledge:delete', knowledgeId, actor),
  },

  // Reader Session & Continuous Location Tracking
  reader: {
    getRecentActivity: (): Promise<import('../shared/recent-books').RecentReadingActivity[]> => ipcRenderer.invoke('reader:get-recent-activity'),
    recordSession: (session: import('../shared/types/knowledge').RecordReadingSessionPayload) => ipcRenderer.invoke('reader:record-session', session),
    getSessions: (workId: string) => ipcRenderer.invoke('reader:get-sessions', workId),
    updateLastLocation: (workId: string, location: string) => ipcRenderer.invoke('reader:update-last-location', workId, location),
    getLastLocation: (workId: string) => ipcRenderer.invoke('reader:get-last-location', workId),
  },
};

if (typeof window !== 'undefined' && typeof customElements !== 'undefined') {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const browserActionMod = require('electron-chrome-extensions/browser-action') as {
      injectBrowserAction?: () => void;
    };
    browserActionMod?.injectBrowserAction?.();
  } catch (err) {
    console.warn('[baglib:preload] Failed to inject <browser-action-list> custom element:', err);
  }
}

if (typeof contextBridge !== 'undefined' && contextBridge?.exposeInMainWorld) {
  contextBridge.exposeInMainWorld('electronAPI', API);
  contextBridge.exposeInMainWorld('baglib', {
    extensions: API.browserExtensions,
  });
}

export type ElectronAPI = typeof API;


