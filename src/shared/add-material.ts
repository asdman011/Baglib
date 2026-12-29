/**
 * KEY-843: the one "Add material" window. What its box understands, and what the two sides say to each other.
 */
import { readOnlineAddress, type OnlineAddress } from './online-lectures';

export type AddText =
  | { kind: 'empty' }
  | { kind: 'words'; words: string }
  | { kind: 'link'; url: string }
  | { kind: 'youtube'; address: OnlineAddress; url: string };

const YOUTUBE_HOST = /^(?:[\w-]+\.)*(?:youtube\.com|youtube-nocookie\.com|youtu\.be)$/iu;
/** "islamweb.net/ar/fatwa/1": an address copied without its beginning. Words with a dot in them are not one. */
const BARE_ADDRESS = /^(?:[\p{L}\p{N}-]+\.)+[\p{L}]{2,}(?::\d{1,5})?(?:[/?#]\S*)?$/u;
const FILE_NAME = /\.(?:pdf|epub|mobi|azw3?|prc|docx?|txt|html?|fb2|cbz|mp3|mp4|m4a|mkv|wav)$/iu;

/** What was pasted or typed: a playlist or a video of YouTube, another link, or words to search for. */
export function readAddText(text: string): AddText {
  const value = text.trim();
  if (!value) return { kind: 'empty' };
  const withScheme = /^https?:\/\//iu.test(value);
  if (/\s/u.test(value) || value.length > 2000 || (!withScheme && (!BARE_ADDRESS.test(value) || (FILE_NAME.test(value) && !value.includes('/'))))) return { kind: 'words', words: value.slice(0, 300) };
  let url: URL;
  try { url = new URL(withScheme ? value : `https://${value}`); } catch { return { kind: 'words', words: value.slice(0, 300) }; }
  if (YOUTUBE_HOST.test(url.hostname)) {
    const address = readOnlineAddress(url.href);
    if (address) return { kind: 'youtube', address, url: url.href };
  }
  return { kind: 'link', url: url.href };
}

/** The pathway that new material also goes to. */
export interface AddContext { pathwayId: string; pathwayName: string; /** The stage it is added in; none for the whole pathway. */ section?: string }

export interface AddPathsRequest {
  jobId: string; paths: string[];
  /** A folder that stays up to date: files added to it later are added here. */ keepUpToDate?: boolean;
  /** Files that are already here are added once more. */ anyway?: boolean;
  pathwayId?: string; section?: string;
}
export interface AddProgress { jobId: string; done: number; total: number }
export interface AddPathsResult {
  added: string[]; /** How many of them are lectures: audio or video. */ media: number; /** Paths of files that were already in the library. */ alreadyHere: string[];
  /** Details of files that were already in the library, so the message can name and open them (ADD-03). */
  alreadyHereWorks?: { path: string; workId?: string; title: string }[];
  failed: { name: string; code: string }[]; cancelled: boolean;
  folder: WatchedFolder | null;
}
export interface WatchedFolder { id: string; path: string; name: string }
/** A watched folder brought new material by itself. */
export interface FolderBrought { folder: WatchedFolder; added: string[] }

export interface WebPageLook {
  kind: 'article' | 'pdf'; url: string; title: string; site: string; /** A file the page offers, or the file itself. */ pdfUrl: string | null;
}
export type WebFault = 'unreachable' | 'refused' | 'empty' | 'not-a-file' | 'save-failed';
export interface WebSaved { workId: string; title: string; /** False when it was here before. */ fresh: boolean; /** It is a PDF, whatever was asked for: a paper is kept as the file it is. */ pdf?: boolean }

export interface UndoAdded { workIds: string[]; seriesId?: string | null; folderId?: string | null }

export interface AddMaterialAPI {
  /** The system's own window for choosing; empty when it is closed without choosing. */
  choose(folder: boolean, language: string): Promise<string[]>;
  paths(request: AddPathsRequest): Promise<AddPathsResult>;
  cancel(jobId: string): Promise<void>;
  onProgress(listener: (progress: AddProgress) => void): () => void;
  look(url: string): Promise<WebPageLook>;
  saveText(url: string): Promise<WebSaved>;
  savePdf(url: string, pageUrl?: string, title?: string): Promise<WebSaved>;
  /** Takes back what this window has just added. Only what was added since BagLib was opened can be taken back. */
  undo(what: UndoAdded): Promise<number>;
  /** Tags the material with the pathway's name and lists it among its sources. */
  toPathway(what: { workIds: string[]; seriesId?: string | null; pathwayId: string; section?: string }): Promise<void>;
  folders(): Promise<WatchedFolder[]>;
  stopFolder(id: string): Promise<void>;
  onFolderBrought(listener: (brought: FolderBrought) => void): () => void;
}
