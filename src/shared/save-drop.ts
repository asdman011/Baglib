/**
 * KEY-858: the small menu and the message that drop down under the one Save button. The same few lines of HTML are drawn in BagLib's own page and in
 * the small view that stands over an open web page, because nothing of BagLib's page can be drawn over that one.
 */
export type SaveAs = 'text' | 'pdf';
export type DropAct = 'text' | 'pdf' | 'undo' | 'open' | 'cancel' | 'close' | 'retry';
type DropIcon = 'file-text' | 'image' | 'circle-check' | 'download' | 'circle-alert' | 'undo-2' | 'book-open' | 'loader';

export type DropState =
  | { kind: 'menu'; label: string; items: { act: SaveAs; icon: DropIcon; label: string; hint: string }[] }
  | { kind: 'note'; icon: DropIcon; alert?: boolean; head: string; detail: string; closeLabel: string; /** 0 to 1; negative while the size is not known. */ progress?: number; acts: { act: DropAct; label: string; icon?: DropIcon; main?: boolean }[] };

const ICONS: Record<DropIcon | 'x', string> = {
  'file-text': '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4M10 9H8M16 13H8M16 17H8"/>',
  image: '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
  'circle-check': '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  'circle-alert': '<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>',
  download: '<path d="M12 15V3M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5"/>',
  'undo-2': '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  'book-open': '<path d="M12 7v14M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
  loader: '<path d="M21 12a9 9 0 1 1-6.2-8.6"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
};
const safe = (text: string) => text.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;');
const icon = (name: DropIcon | 'x', size: number) => `<svg aria-hidden="true" class="sd-i${name === 'loader' ? ' sd-spin' : ''}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;

export const DROP_WIDTH = { menu: 300, note: 400 } as const;

export function dropHtml(state: DropState): string {
  if (state.kind === 'menu') return `<div class="sd sd-menu" role="menu" tabindex="-1" aria-label="${safe(state.label)}" data-save-drop="menu">${state.items.map(item => `<button type="button" role="menuitem" class="sd-way" data-act="${item.act}">${icon(item.icon, 22)}<span><b>${safe(item.label)}</b><small>${safe(item.hint)}</small></span></button>`).join('')}</div>`;
  const bar = state.progress === undefined ? '' : `<span class="sd-bar${state.progress < 0 ? ' sd-unknown' : ''}" role="progressbar" aria-label="${safe(state.head)}" aria-valuemin="0" aria-valuemax="100"${state.progress < 0 ? '' : ` aria-valuenow="${Math.round(state.progress * 100)}"`}><span style="width:${state.progress < 0 ? 35 : Math.max(3, Math.round(state.progress * 100))}%"></span></span>`;
  return `<div class="sd sd-note" role="${state.alert ? 'alert' : 'status'}" data-save-drop="note"><div class="sd-top">${icon(state.icon, 26)}<div class="sd-say"><b>${safe(state.head)}</b><small><bdi>${safe(state.detail)}</bdi></small></div>${state.alert ? `<button type="button" class="sd-x" data-act="close" aria-label="${safe(state.closeLabel)}">${icon('x', 18)}</button>` : ''}</div>${bar}${state.acts.length ? `<div class="sd-acts">${state.acts.map(item => `<button type="button" class="${item.main ? 'sd-main' : 'sd-plain'}" data-act="${item.act}">${item.icon ? icon(item.icon, 18) : ''}<span>${safe(item.label)}</span></button>`).join('')}</div>` : ''}</div>`;
}

/** The colours are BagLib's own, given to the small view as they are at that moment. */
export const DROP_COLORS = ['raised', 'text', 'muted', 'line', 'canvas', 'primary', 'on', 'ptext', 'focus', 'danger'] as const;
export type DropColors = Record<(typeof DROP_COLORS)[number], string>;

export const DROP_CSS = `
.sd,.sd *{box-sizing:border-box}
.sd{border-radius:16px;background:var(--sd-raised);color:var(--sd-text);border:1px solid var(--sd-line);box-shadow:0 12px 32px rgba(20,14,8,.22);font-family:var(--sd-font),sans-serif;font-size:16px;text-align:start}
.sd button{font:inherit;color:inherit;cursor:pointer;margin:0}
.sd button:focus-visible{outline:2px solid var(--sd-focus);outline-offset:1px}
.sd-i{flex:none;color:var(--sd-ptext)}
.sd-menu{outline:none;width:${DROP_WIDTH.menu}px;padding:6px}
.sd-way{display:flex;align-items:center;gap:14px;width:100%;min-height:60px;padding:8px 12px;border:0;border-radius:10px;background:transparent;text-align:start}
.sd-way:hover,.sd-way:focus-visible{background:color-mix(in srgb,var(--sd-text) 6%,transparent)}
.sd-way span{display:flex;flex-direction:column;gap:1px}
.sd-way b{line-height:1.4;font-weight:700}.sd small{font-size:14px;line-height:1.45;color:var(--sd-muted);overflow-wrap:anywhere}
.sd-note{width:${DROP_WIDTH.note}px;max-width:100%;padding:16px 18px;display:flex;flex-direction:column;gap:14px}
.sd-top{display:flex;align-items:center;gap:14px}.sd-say{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}.sd-say b{font-size:17px;line-height:1.45;font-weight:700}
.sd-say small{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}
.sd-note[role=alert] .sd-top>.sd-i{color:var(--sd-danger)}
.sd-x{align-self:flex-start;display:grid;place-items:center;width:28px;height:28px;border:0;border-radius:8px;background:transparent;margin-inline-end:-8px!important}.sd-x .sd-i{color:var(--sd-muted)}.sd-x:hover{background:color-mix(in srgb,var(--sd-text) 6%,transparent)}
.sd-acts{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap}
.sd-acts button{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 16px;border-radius:12px;font-weight:700;white-space:nowrap}
.sd-plain{background:var(--sd-raised);border:1px solid color-mix(in srgb,var(--sd-muted) 40%,var(--sd-line))}.sd-plain .sd-i{color:inherit}.sd-main{background:var(--sd-primary);color:var(--sd-on)!important;border:1px solid var(--sd-primary)}.sd-main .sd-i{color:inherit}
.sd-bar{display:block;height:6px;border-radius:3px;background:var(--sd-canvas);overflow:hidden}.sd-bar span{display:block;height:100%;border-radius:3px;background:var(--sd-ptext)}
.sd-unknown span{animation:sd-go 1.4s ease-in-out infinite alternate}@keyframes sd-go{from{margin-inline-start:0}to{margin-inline-start:65%}}
.sd-spin{animation:sd-turn 1s linear infinite}@keyframes sd-turn{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.sd-unknown span,.sd-spin{animation:none}}
`;

export interface DropRequest { state: DropState | null; /** Where it hangs, in the window: the lower edge of the button and its outer end. */ top: number; end: number; dir: 'rtl' | 'ltr'; colors: DropColors; /** Put the keyboard into the menu. */ focus?: boolean; /** The typeface of BagLib, as styles; sent with the first one. */ fonts?: string }

/** The item the arrow keys go to; nothing is chosen while the menu itself has the keyboard. */
export const nextItem = (at: number, count: number, down: boolean) => down ? (at + 1) % count : at <= 0 ? count - 1 : at - 1;

export type SaveFault = import('./add-material').WebFault;
export interface PageDownload { id: string; name: string; state: 'going' | 'adding' | 'done' | 'failed' | 'cancelled'; /** 0 to 1, or -1. */ progress: number; saved?: import('./add-material').WebSaved }
export interface PageSaveAPI {
  /** The page that is open in the browser. */ page(as: SaveAs): Promise<import('./add-material').WebSaved>;
  /** An article of the Feed, with what was marked in it. */ feedItem(itemId: string, as: SaveAs): Promise<import('./add-material').WebSaved>;
  drop(request: DropRequest): Promise<void>;
  onAct(listener: (act: DropAct) => void): () => void;
  onDownload(listener: (download: PageDownload) => void): () => void;
  cancelDownload(id: string): Promise<void>;
}
export interface SiteAPI {
  open(url: string, bounds: import('./feed').FeedBrowserBounds): Promise<import('./feed').FeedBrowserState>;
  /** null while something of BagLib is over the page. */
  bounds(bounds: import('./feed').FeedBrowserBounds | null): Promise<import('./feed').FeedBrowserState>;
  go(where: 'back' | 'forward' | 'reload'): Promise<import('./feed').FeedBrowserState>;
  leave(): Promise<void>;
  onState(listener: (state: import('./feed').FeedBrowserState) => void): () => void;
}
