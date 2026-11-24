import type { QuranPack, QuranResource } from '../../../shared/types/quran';
import { HAFS_READING_PROFILE, WARSH_READING_PROFILE } from '../../../shared/types/quran';

import { readerPresets } from '../../../shared/quran-resource-presets';
export { readerPresets } from '../../../shared/quran-resource-presets';

export function canonicalResourceId(id: string): string {
  return readerPresets.find(preset => preset.aliases?.includes(id))?.id || id;
}

export type ReaderPreset = (typeof readerPresets)[number];

/**
 * The reader role of an installed pack. Curated presets come first. Any other QUL tafsir or translation pack
 * downloaded from the catalogue (Tabari, Arberry, ...) shares the standard QUL schema (a `tafsir` table keyed by
 * ayah_key, or a `translation` table keyed by sura/ayah), so it is readable too. Pass the pack's SQLite table
 * names when known (from its manifest) so a word-by-word "translation" pack is not mistaken for a verse one.
 */
export function readerPreset(pack: QuranPack, tables?: readonly string[]): ReaderPreset | undefined {
  const canonical = canonicalResourceId(pack.resource.id);
  const curated = readerPresets.find(preset => {
    if (preset.id !== canonical) return false;
    if (preset.kind === 'mushaf-layout') return pack.files.some(file => file.type === 'svg');
    if (preset.kind === 'mutashabihat') return pack.files.some(file => file.type === 'json');
    if (preset.kind === 'font') return pack.files.some(file => file.type === 'font');
    return pack.files.some(file => file.type === 'sqlite');
  });
  if (curated || readerPresets.some(preset => preset.id === canonical)) return curated;
  const kind = pack.resource.category;
  if (kind !== 'tafsir' && kind !== 'translation') return undefined;
  if (pack.files.length !== 1 || pack.files[0].type !== 'sqlite') return undefined;
  if (tables && !tables.includes(kind)) return undefined;
  // QUL keys every tafsir and translation by the Hafs (Madani) ayah numbering.
  return { id: canonical, title: pack.resource.title, kind, filename: '', relative: '', profile: 'hafs' };
}

export function presetResource(id: string): QuranResource {
  const preset = readerPresets.find(value => value.id === canonicalResourceId(id));
  if (!preset) throw new Error('invalid-resource');
  const formats = preset.kind === 'mushaf-layout' ? ['SVG'] : preset.kind === 'font' ? ['WOFF2'] : preset.kind === 'mutashabihat' ? ['JSON'] : ['SQLite'];
  const profile = preset.profile === 'warsh' ? WARSH_READING_PROFILE : HAFS_READING_PROFILE;
  return {
    id: preset.id,
    category: preset.id.split('/')[0] as QuranResource['category'],
    title: preset.title,
    sourcePath: `/resources/${preset.id}`,
    tags: [preset.profile],
    formats,
    related: [],
    restricted: false,
    fetchedAt: new Date().toISOString(),
    profile,
  };
}
