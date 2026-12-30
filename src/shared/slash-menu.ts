/**
 * NOT-03: how the "/" menu of a note is arranged. The editor hands over about sixty commands, sorted by the names of its
 * own parts and named in English. Here they get a place in one of four groups, a name in the language of the app and the
 * short word that finds them. Nothing is left out: what has no place of its own comes under "More".
 */
export type SlashMenuGroup = 'library' | 'write' | 'add' | 'more';
export interface SlashMenuEntry { name: string; group?: string; searchAlias?: readonly string[] }
export interface ArrangedSlashItem<T> { item: T; key: string; group: SlashMenuGroup; name: string; hint: string; terms: string[] }

/** English name, Arabic name, and what stands at the end of the line: the word to type, or the signs that do the same. */
type Line = readonly [en: string, ar: string, hint?: string | readonly [en: string, ar: string]];

const LIBRARY: Record<string, Line> = {
  ayah: ['Ayah', 'آية', ['/ayah', '/آية']],
  hadith: ['Hadith', 'حديث', ['/hadith', '/حديث']],
  poetry: ['Verses of poetry', 'أبيات من الشعر', ['/poetry', '/شعر']],
  book: ['Passage from a book', 'فقرة من كتاب', ['/book', '/كتاب']],
  dictionary: ['Word from a dictionary', 'كلمة من المعجم', ['/dictionary', '/معجم']],
  note: ['One of my notes', 'من ملاحظاتي', ['/note', '/ملاحظة']],
  people: ['Scholar or narrator', 'عالم أو راوٍ', ['/people', '/علماء']],
  wikipedia: ['Wikipedia', 'ويكيبيديا', ['/wiki', '/ويكي']],
};
const WRITE: Record<string, Line> = {
  'Heading 1': ['Large heading', 'عنوان كبير', '#'],
  'Heading 2': ['Heading', 'عنوان', '##'],
  'Heading 3': ['Small heading', 'عنوان صغير', '###'],
  'Bulleted List': ['List', 'قائمة', '-'],
  'Numbered List': ['Numbered list', 'قائمة مرقّمة', '1.'],
  'To-do List': ['Tasks to tick', 'مهام تُؤشَّر', '[ ]'],
  Quote: ['Quote', 'اقتباس', '>'],
  Table: ['Table', 'جدول'],
  Callout: ['Box to remember', 'مربع للتذكير'],
  Divider: ['Line between parts', 'خط فاصل', '---'],
  Text: ['Plain text', 'نص عادي'],
};
const ADD: Record<string, Line> = {
  Image: ['Picture', 'صورة'],
  voice: ['Voice note', 'ملاحظة صوتية', ['/voice', '/صوت']],
  Attachment: ['File', 'ملف'],
  PDF: ['PDF', 'ملف PDF'],
  Link: ['Link', 'رابط'],
  YouTube: ['YouTube video', 'مقطع من يوتيوب'],
};
const MORE: Record<string, Line> = {
  Equation: ['Equation', 'معادلة'], 'Inline equation': ['Equation in the line', 'معادلة داخل السطر'],
  'Heading 4': ['Heading 4', 'عنوان من المستوى الرابع', '####'], 'Heading 5': ['Heading 5', 'عنوان من المستوى الخامس', '#####'], 'Heading 6': ['Heading 6', 'عنوان من المستوى السادس', '######'],
  'Code Block': ['Code', 'نص برمجي', '```'],
  Bold: ['Bold', 'غامق'], Italic: ['Italic', 'مائل'], Underline: ['Underline', 'تحته خط'], Strikethrough: ['Strikethrough', 'يتوسطه خط'],
  'Align left': ['Align left', 'محاذاة إلى اليسار'], 'Align center': ['Align center', 'توسيط'], 'Align right': ['Align right', 'محاذاة إلى اليمين'],
  Today: ['Today', 'تاريخ اليوم'], Tomorrow: ['Tomorrow', 'تاريخ الغد'], Yesterday: ['Yesterday', 'تاريخ الأمس'], Now: ['Date and time now', 'التاريخ والوقت الآن'],
  'Table View': ['Database as a table', 'قاعدة بيانات: جدول'], 'Calendar View': ['Database as a calendar', 'قاعدة بيانات: تقويم'], 'Kanban View': ['Database as a board', 'قاعدة بيانات: لوحة'], Todo: ['Tasks as a board', 'المهام على لوحة'],
  Embed: ['Page from a website', 'صفحة من موقع'], Figma: ['Figma', 'Figma'], GitHub: ['GitHub', 'GitHub'], Loom: ['Loom', 'Loom'],
  Frame: ['Frame', 'إطار'], 'Mind Map': ['Mind map', 'خريطة ذهنية'],
  'Move Up': ['Move up', 'نقل إلى أعلى'], 'Move Down': ['Move down', 'نقل إلى أسفل'], Copy: ['Copy', 'نسخ'], Duplicate: ['Duplicate', 'تكرار'], Delete: ['Delete', 'حذف'],
  'New Doc': ['New document', 'مستند جديد'], 'Linked Doc': ['Linked document', 'مستند مرتبط'],
};
const GROUPS: readonly [SlashMenuGroup, Record<string, Line>][] = [['library', LIBRARY], ['write', WRITE], ['add', ADD], ['more', MORE]];
export const SLASH_GROUP_NAMES: Record<SlashMenuGroup, readonly [en: string, ar: string]> = {
  library: ['From your library', 'من مكتبتك'], write: ['Write', 'اكتب'], add: ['Add', 'أضف'], more: ['More', 'المزيد'],
};

/** BagLib's own commands are named in the language of the app, so they are known by the first word that finds them. */
const keyOf = (item: SlashMenuEntry) => {
  const first = item.searchAlias?.[0] ?? '';
  return first in LIBRARY || first === 'voice' ? first : item.name.trim();
};

export function arrangeSlashItems<T extends SlashMenuEntry>(items: readonly T[], lang: 'ar' | 'en'): ArrangedSlashItem<T>[] {
  const pick = (pair: readonly [string, string]) => pair[lang === 'ar' ? 1 : 0];
  const placed = items.map((item, index) => {
    const key = keyOf(item), at = GROUPS.findIndex(([, lines]) => Object.hasOwn(lines, key)), group = at < 0 ? 'more' : GROUPS[at][0], line = at < 0 ? undefined : GROUPS[at][1][key];
    const titled = /^(Frame|Group): (.*)$/su.exec(item.name);
    const name = line ? pick([line[0], line[1]]) : titled && lang === 'ar' ? `${titled[1] === 'Frame' ? 'إطار' : 'مجموعة'}: ${titled[2]}` : item.name;
    const hint = !line?.[2] ? '' : typeof line[2] === 'string' ? line[2] : pick(line[2] as readonly [string, string]);
    const terms = [...new Set([name, item.name, ...(line ? [line[0], line[1]] : []), ...(item.searchAlias ?? [])])];
    return { item, key, group, name, hint, terms, order: (at < 0 ? GROUPS.length - 1 : at) * 1000 + (line ? Object.keys(GROUPS[at][1]).indexOf(key) : 500), index };
  });
  return placed.sort((a, b) => a.order - b.order || a.index - b.index).map(({ item, key, group, name, hint, terms }) => ({ item, key, group, name, hint, terms }));
}

/** What fits the typed letters: words that begin with them first, each in the order of the menu. */
export function findSlashItems<T>(items: readonly ArrangedSlashItem<T>[], query: string, normalize: (value: string) => string): ArrangedSlashItem<T>[] {
  const wanted = normalize(query).toLowerCase().trim();
  if (!wanted) return [...items];
  const rank = (entry: ArrangedSlashItem<T>) => Math.min(...entry.terms.map(term => {
    const value = normalize(term).toLowerCase();
    return value.startsWith(wanted) ? 0 : value.split(/\s+/u).some(word => word.startsWith(wanted)) ? 1 : value.includes(wanted) ? 2 : 3;
  }));
  return items.map((entry, index) => ({ entry, index, rank: rank(entry) })).filter(found => found.rank < 3).sort((a, b) => a.rank - b.rank || a.index - b.index).map(found => found.entry);
}
