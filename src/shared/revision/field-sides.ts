/**
 * Which side of a card each field of a note type shows on (2026-12-03), so the card editor can say "Front" or "Back"
 * next to every field, built-in note types (Quran, poems, hadith) included.
 *
 * Read from the note type's own card templates: a field named on a template's front is on the front; a field only on
 * its back (not counting {{FrontSide}}) is on the back. A field that is on the front of one card and the back of another
 * (a reversed card) is on both. A typed answer ({{type:Field}}) counts as the back: it is what the user has to recall. A cloze field is on the front with its hidden part shown on the back. Conditionals
 * ({{#Field}}, {{^Field}}) only decide whether something shows, so they do not count.
 */
import type { CardNoteType } from '../types/card-notes';
import { DEFAULT_CONTEXT_CLOZE_TEMPLATE } from './template-engine';

export type FieldSide = 'front' | 'back' | 'both' | 'cloze' | 'none';

const DEFAULT_CLOZE_TEMPLATE = { front: '{{cloze:Text}}', back: '{{cloze:Text}}\n\n<hr id=answer>\n\n{{Back Extra}}' };
/** The fields a progressive context-cloze card makes out of the poem field. */
const CONTEXT_FIELDS = new Set(['Context Before', 'Target', 'Context After']);

function references(template: string): { plain: Set<string>; cloze: Set<string>; typed: Set<string> } {
  const plain = new Set<string>(), cloze = new Set<string>(), typed = new Set<string>();
  for (const [, raw] of template.matchAll(/\{\{([^{}]+)\}\}/gu)) {
    const tag = raw.trim();
    if (!tag || /^[#^/!]/u.test(tag) || tag === 'FrontSide') continue;
    const parts = tag.split(':');
    const name = parts[parts.length - 1].trim();
    if (!name) continue;
    const filters = parts.slice(0, -1).map(filter => filter.trim());
    if (filters.includes('cloze')) cloze.add(name); else if (filters.includes('type')) typed.add(name); else plain.add(name);
  }
  return { plain, cloze, typed };
}

export function fieldSides(type: Pick<CardNoteType, 'kind' | 'fields' | 'templates'>): Record<string, FieldSide> {
  const templates = type.templates.length ? type.templates
    : type.kind === 'context_cloze' ? [DEFAULT_CONTEXT_CLOZE_TEMPLATE]
    : type.kind === 'cloze' || type.kind === 'image_occlusion' ? [DEFAULT_CLOZE_TEMPLATE] : [];
  const names = new Set(type.fields.map(field => field.name));
  // A context-cloze card shows the poem field through the fields it makes from it.
  const poemField = type.kind === 'context_cloze' ? ['Target', 'Poem', 'Text'].find(name => names.has(name)) ?? type.fields[0]?.name : undefined;
  const front = new Set<string>(), back = new Set<string>(), cloze = new Set<string>();
  const add = (set: Set<string>, name: string) => {
    if (poemField && CONTEXT_FIELDS.has(name)) { cloze.add(poemField); return; }
    set.add(name);
  };
  for (const template of templates) {
    const f = references(template.front), b = references(template.back);
    for (const name of f.cloze) add(cloze, name);
    for (const name of f.plain) add(front, name);
    for (const name of b.cloze) if (!f.cloze.has(name)) add(cloze, name);
    for (const name of b.plain) if (!f.plain.has(name)) add(back, name);
    // A typed answer is written on the front and checked against the field on the back.
    for (const name of f.typed) if (!f.plain.has(name)) add(back, name);
  }
  const sides: Record<string, FieldSide> = {};
  for (const { name } of type.fields) {
    sides[name] = cloze.has(name) ? 'cloze' : front.has(name) && back.has(name) ? 'both' : front.has(name) ? 'front' : back.has(name) ? 'back' : 'none';
  }
  return sides;
}
