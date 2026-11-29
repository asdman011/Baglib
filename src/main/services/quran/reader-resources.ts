import type { QuranPack, QuranResource } from '../../../shared/types/quran';
import { HAFS_READING_PROFILE, WARSH_READING_PROFILE } from '../../../shared/types/quran';

import { readerPresets } from '../../../shared/quran-resource-presets';
export { readerPresets } from '../../../shared/quran-resource-presets';

export function canonicalResourceId(id: string): string {
  return readerPresets.find(preset => preset.aliases?.includes(id))?.id || id;
}

export type ReaderPreset = (typeof readerPresets)[number];

/** Where QUL keeps recordings. Nothing else is ever fetched for a recitation. */
export const recitationAudioOrigins: ReadonlySet<string> = new Set(['https://audio-cdn.tarteel.ai', 'https://qul.tarteel.ai', 'https://s3.us-east-1.wasabisys.com']);

/** Names of readings other than Hafs, as QUL writes them in a recitation's title or address. */
const otherReading = /warsh|q[aou]+l[ou]+n|d[ou]+ri|s[ou]+si|shu['’`]?bah?|k[ai]saa?['’`]?[eiy]+|haarith|khalaf|hamzah|hisham|qunbul|bazzi/iu;
export const namesOtherReading = (text: string): boolean => otherReading.test(text);

/** QUL's table names for the kinds that can be read without a curated preset. */
const standardTables: { category: QuranResource['category']; table: string; kind: ReaderPreset['kind'] }[] = [
  { category: 'tafsir', table: 'tafsir', kind: 'tafsir' },
  { category: 'translation', table: 'translation', kind: 'translation' },
  { category: 'translation', table: 'word_translation', kind: 'word-translation' },
  { category: 'transliteration', table: 'transliterations', kind: 'ayah-transliteration' },
  { category: 'transliteration', table: 'word_transliteration', kind: 'word-transliteration' },
  { category: 'surah-info', table: 'surah_infos', kind: 'surah-info' },
  { category: 'recitation', table: 'verses', kind: 'recitation' },
];

/**
 * The reader role of an installed pack. Curated presets come first. Any other QUL pack of a kind listed above
 * (Tabari, Arberry, ...) shares the standard QUL schema, so it is readable too. Pass the pack's SQLite table
 * names when known (from its manifest) so a word-by-word "translation" pack is not mistaken for a verse one.
 * A recitation also needs its rows checked by the reader, because its table name alone says little.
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
  if (pack.files.length !== 1 || pack.files[0].type !== 'sqlite') return undefined;
  const kind = standardTables.find(entry => entry.category === pack.resource.category && (!tables || tables.includes(entry.table)))?.kind;
  if (!kind || (kind === 'recitation' && namesOtherReading(pack.resource.title))) return undefined;
  // QUL keys all of these by the Hafs (Madani) ayah numbering.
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
