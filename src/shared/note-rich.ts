/**
 * KEY-836: a note is kept as Markdown, and some of what the block editor can hold has no place in it: cards of ayahs and
 * hadiths, citations, the contents list, colours, web cards, drawings. Such a note is kept as the editor has it as well
 * (`study_note_canvas`), so nothing of it is lost when it is opened again.
 */
import { NOTE_EMBED_FLAVOUR } from './manuscript-notes';
import { VOICE_NOTE_FLAVOUR } from './voice-notes';

export interface NoteBlock { id?: string; flavour: string; props?: Record<string, unknown>; children?: NoteBlock[] }
interface Delta { insert?: unknown; attributes?: Record<string, unknown> }

const PLAIN_BLOCKS = new Set(['affine:page', 'affine:surface', 'affine:note', 'affine:paragraph', 'affine:list', 'affine:code', 'affine:divider', 'affine:latex', 'affine:image', 'affine:table', 'affine:callout', VOICE_NOTE_FLAVOUR, NOTE_EMBED_FLAVOUR]);
const PLAIN_FORMATS = new Set(['bold', 'italic', 'strike', 'code', 'link', 'latex', 'underline']);
const LISTS = new Set(['bulleted', 'numbered', 'todo']);

const deltasOf = (value: unknown): Delta[] => {
  if (!value || typeof value !== 'object') return [];
  if (Array.isArray((value as { delta?: unknown }).delta)) return (value as { delta: Delta[] }).delta;
  return Object.values(value).flatMap(deltasOf);
};
const plainFormats = (delta: Delta) => typeof delta.insert === 'string' && Object.entries(delta.attributes ?? {}).every(([name, value]) => value === null || value === undefined || value === false || PLAIN_FORMATS.has(name));

const drawings = (surface: NoteBlock) => {
  const elements = surface.props?.elements;
  return elements && typeof elements === 'object' ? Object.keys(elements).length : 0;
};

/** Whether something is drawn or placed on the canvas of a note, beside its page. */
export function hasDrawing(root: NoteBlock | null | undefined): boolean {
  const children = root?.children ?? [];
  let pages = 0;
  return children.some(child => child.flavour === 'affine:surface' ? drawings(child) > 0 || (child.children?.length ?? 0) > 0
    : child.flavour !== 'affine:note' || child.props?.displayMode === 'edgeless' || ++pages > 1);
}

/** Whether Markdown holds all that this note has, so that it can be kept as Markdown alone. */
export function markdownHolds(root: NoteBlock | null | undefined): boolean {
  if (!root) return true;
  if (hasDrawing(root)) return false;
  const holds = (block: NoteBlock): boolean => {
    const props = block.props ?? {};
    if (!PLAIN_BLOCKS.has(block.flavour)) return false;
    if (props.collapsed === true || props.textAlign && !['left', 'start'].includes(String(props.textAlign))) return false;
    if (block.flavour === 'affine:list' && !LISTS.has(String(props.type ?? 'bulleted'))) return false;
    // Lines set in under a line are only kept by a list.
    if (block.flavour === 'affine:paragraph' && block.children?.length) return false;
    if (block.flavour === 'affine:code' && typeof props.caption === 'string' && props.caption) return false;
    if (block.flavour === 'affine:callout' && props.backgroundColorName && props.backgroundColorName !== 'grey') return false;
    if (block.flavour === 'affine:table' && /"(?:backgroundColor|width)":(?!null|undefined|"")/u.test(JSON.stringify([props.columns, props.rows]) ?? '')) return false;
    if (block.flavour !== 'affine:page' && !deltasOf([props.text, props.cells]).every(plainFormats)) return false;
    return (block.children ?? []).every(holds);
  };
  return holds(root);
}

/** The same question about a kept copy, which may be one from an older BagLib: what cannot be read counts as drawn. */
export function snapshotHasDrawing(snapshot: string): boolean {
  try { return hasDrawing((JSON.parse(snapshot) as { blocks?: NoteBlock }).blocks ?? { flavour: '', children: [{ flavour: '' }] }); }
  catch { return true; }
}
