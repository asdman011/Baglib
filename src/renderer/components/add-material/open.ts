import type { AddContext } from '../../../shared/add-material';

/** What the "Add material" window opens with (KEY-843). */
export type AddView = 'main' | 'online' | 'scan' | 'books';
export interface AddRequest {
  view?: AddView;
  /** A link or words, already in the box. */ text?: string;
  /** Files that were dropped somewhere else: they are added at once, without the window. */ paths?: string[];
  /** The pathway the material also goes to. */ context?: AddContext;
  /** The unfinished scan to go on with. */ scan?: string;
  /** The paper book the scanned document belongs to. */ forWork?: { id: string; title: string };
  /** Told of what was added, after it is in the library. */ onAdded?: (added: { workIds: string[]; seriesId?: string | null }) => void;
  /** Shown as a way back, for a window that was opened from another one. */ onBack?: () => void;
}
export const ADD_MATERIAL_EVENT = 'baglib:add-material';
/** Something was added, taken back or put in a pathway: lists that are open read themselves again. */
export const MATERIAL_ADDED_EVENT = 'baglib:material-added';

/** Opens the one window everything is added in. */
export function openAddMaterial(request: AddRequest = {}): void {
  window.dispatchEvent(new CustomEvent<AddRequest>(ADD_MATERIAL_EVENT, { detail: request }));
}
