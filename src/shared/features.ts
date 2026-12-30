/**
 * KEY-260 / KEY-470: the parts of BagLib that can be left out at install time and added later from inside the app.
 * `parts` are the folders the installer ships under its resources; a downloaded part has the same folders under
 * `<profile>/features`. tests/services/features.test.ts keeps this list, the installer script and electron-builder.yml
 * in step.
 */
export const FEATURE_IDS = ['quran', 'sunnah', 'poetry', 'pdfTools', 'ocr', 'transcription', 'researchEditor'] as const;
export type FeatureId = typeof FEATURE_IDS[number];

export interface FeatureSpec {
  id: FeatureId;
  /** Data shows a small real sample while it is missing; a tool shows what it does, with a video when there is one. */
  kind: 'data' | 'tool';
  parts: readonly string[];
  /** The part is there when this exists under a resource root. */
  probe: string;
  /** Size on disk, rounded, as the installer says it. */
  megabytes: number;
  /** The value name the installer keeps for a part that was left out. */
  skipKey: string;
}

export const FEATURES: readonly FeatureSpec[] = [
  { id: 'quran', kind: 'data', parts: ['quran'], probe: 'quran/QUL Developer Resources', megabytes: 290, skipKey: 'SkipQuran' },
  { id: 'sunnah', kind: 'data', parts: ['sunnah'], probe: 'sunnah/sunnah_merged_quranlab_v1.sqlite', megabytes: 1225, skipKey: 'SkipSunnah' },
  { id: 'poetry', kind: 'data', parts: ['poetry-pack'], probe: 'poetry-pack/bayan_poetry-v1.pack.json', megabytes: 530, skipKey: 'SkipPoetry' },
  { id: 'pdfTools', kind: 'tool', parts: ['java', 'stirling', 'verapdf', 'poppler', 'ghostscript', 'weasyprint', 'python'].map(name => `pdf-engine/${name}`), probe: 'pdf-engine/python', megabytes: 1230, skipKey: 'SkipPdfTools' },
  { id: 'ocr', kind: 'tool', parts: ['tesseract', 'ocr-best', 'tessdata', 'waraqa'].map(name => `pdf-engine/${name}`), probe: 'pdf-engine/tesseract', megabytes: 180, skipKey: 'SkipOcr' },
  { id: 'transcription', kind: 'tool', parts: ['whisper'], probe: 'whisper', megabytes: 260, skipKey: 'SkipTranscription' },
  { id: 'researchEditor', kind: 'tool', parts: ['research-editor'], probe: 'research-editor/index.html', megabytes: 10, skipKey: 'SkipResearchEditor' },
];

export const featureSpec = (id: unknown): FeatureSpec | undefined => FEATURES.find(feature => feature.id === id);

/** One downloadable part. The size and hash are checked before anything is unpacked. */
export interface FeaturePackage { urls: string[]; bytes: number; sha256: string }

export type FeaturePhase = 'idle' | 'downloading' | 'checking' | 'unpacking' | 'failed';
export type FeatureError = 'network' | 'space' | 'integrity' | 'unpack' | 'cancelled' | 'not-offered' | 'wrong-file' | 'failed';
export interface FeatureStatus {
  id: FeatureId;
  kind: 'data' | 'tool';
  installed: boolean;
  /** It can be fetched now: the signed links file offers it. */
  offered: boolean;
  bytes: number;
  phase: FeaturePhase;
  received: number;
  error: FeatureError | null;
  /** A YouTube video that shows the part, when the links file names one. */
  video: string | null;
  /** The part came through the app and can be removed again. */
  removable: boolean;
  /** In use now, so it goes when BagLib starts again. */
  removing: boolean;
  /** Installed now, used after BagLib starts again. */
  restart: boolean;
  /** Not in this version yet (KEY-981). */
  soon?: boolean;
}

export interface FeaturesAPI {
  edition(): Promise<import('./edition').Edition>;
  list(language: 'ar' | 'en'): Promise<FeatureStatus[]>;
  install(id: FeatureId): Promise<void>;
  installFile(id: FeatureId): Promise<boolean>;
  cancel(id: FeatureId): Promise<void>;
  remove(id: FeatureId): Promise<void>;
  onChanged(listener: () => void): () => void;
}
