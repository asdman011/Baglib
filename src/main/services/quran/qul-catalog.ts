import type { PhraseSlot, TextWord } from '../../../shared/phrase-search';
import { parseHTML } from '../../lazy-libs';
import { QURAN_CATEGORIES, type QuranCategory, type QuranResource } from '../../../shared/types/quran';

export const QUL_ORIGIN = 'https://qul.tarteel.ai';

export function normalizeQuranSearch(text: string): string {
  return text.normalize('NFKC').replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').toLowerCase();
}

// Vowel marks and Quranic annotation signs, but not the small alif (U+0670) or the small waw and yeh (U+06E5 to U+06E7),
// which stand for letters that ordinary spelling sometimes writes.
const QURAN_MARKS = /[ؐ-ًؚ-ٟۖ-ۤۨ-ۭـ]/gu;

/**
 * Every ordinary spelling a Uthmani word may be searched by, for the search index (queries use `normalizeQuranSearch`).
 * The small alif is written as alif in some words (ٱلۡعَٰلَمِينَ → العالمين, ٱلۡكِتَٰبُ → الكتاب) and dropped in others
 * (ٱلرَّحۡمَٰنِ → الرحمن, هَٰذَا → هذا); waw with a small alif is read as alif (ٱلصَّلَوٰةَ → الصلاة); small yeh and waw
 * can be full letters (إِبۡرَٰهِـۧمَ → ابراهيم). Indexing each form lets either spelling match.
 */
export function quranSearchForms(word: string): string[] {
  const base = word.normalize('NFKC').replace(QURAN_MARKS, '');
  const full = base.replace(/ۥ/gu, 'و').replace(/[ۦۧ]/gu, 'ي');
  const forms = new Set<string>();
  for (const source of [base, full]) {
    forms.add(normalizeQuranSearch(source));
    forms.add(normalizeQuranSearch(source.replace(/ٰ/gu, 'ا')));
    const wawAlif = source.replace(/وٰ/gu, 'ا');
    forms.add(normalizeQuranSearch(wawAlif));
    forms.add(normalizeQuranSearch(wawAlif.replace(/ٰ/gu, 'ا')));
  }
  return [...forms].filter(Boolean);
}

/** Text for the `normalized` column of the Quran search index: each word with all its search forms. */
export function quranSearchText(text: string): string {
  return text.split(/\s+/u).filter(Boolean).flatMap(quranSearchForms).join(' ');
}

const ARABIC_SEARCH_WORD = /^[\u0621-\u064A]+$/u;
const QURAN_SINGLE_PROCLITICS = ['و', 'ف', 'ب', 'ل', 'ك'] as const;
const QURAN_DOUBLE_PROCLITICS = ['وب', 'فب', 'ول', 'فل', 'وك', 'فك'] as const;

/**
 * Search forms for one normalized Quran query term (KEY-936): the exact word plus forms with
 * attached Arabic proclitics (و ف ب ل ك, and و/ف + ب ل ك; ل + ال is written لل, and ل + الل as لل/ل).
 * Terms of 3 letters or fewer stay exact unless they begin with ال, preventing short root words
 * (such as رب → كرب) from matching unrelated roots.
 */
export function quranSearchTermForms(term: string): string[] {
  const clean = normalizeQuranSearch(term).trim();
  if (!clean) return [];
  if (!ARABIC_SEARCH_WORD.test(clean)) return [clean];
  const hasArticle = clean.startsWith('ال') && clean.length >= 3;
  if (clean.length <= 3 && !hasArticle) return [clean];

  const forms = new Set<string>([clean]);
  if (hasArticle) {
    const rest = clean.slice(2);
    for (const prefix of ['و', 'ف', 'ب', 'ك', 'وب', 'فب', 'وك', 'فك']) {
      forms.add(prefix + clean);
    }
    forms.add('لل' + rest);
    forms.add('ولل' + rest);
    forms.add('فلل' + rest);
    if (rest.startsWith('ل')) {
      forms.add('ل' + rest);
      forms.add('ول' + rest);
      forms.add('فل' + rest);
    }
  } else {
    for (const prefix of QURAN_SINGLE_PROCLITICS) forms.add(prefix + clean);
    for (const prefix of QURAN_DOUBLE_PROCLITICS) forms.add(prefix + clean);
  }
  // A query copied with its conjunction still finds the bare word, as before KEY-936 (وتواصوا → تواصوا).
  if (clean.startsWith('و') && clean.length > 3) forms.add(clean.slice(1));
  return [...forms];
}

export function category(value: unknown): QuranCategory {
  if (!QURAN_CATEGORIES.includes(value as QuranCategory)) throw new Error('invalid-resource');
  return value as QuranCategory;
}

export function sourcePath(value: unknown): string {
  if (typeof value !== 'string' || !/^\/resources\/[a-z-]+\/[a-zA-Z0-9_-]+$/.test(value)) throw new Error('invalid-resource');
  category(value.split('/')[2]);
  return value;
}

export function parseResourceListing(html: string, kind: QuranCategory): QuranResource[] {
  const { document } = parseHTML(html);
  const resources = new Map<string, QuranResource>();
  for (const heading of document.querySelectorAll('h2 a[href], h3 a[href], h4 a[href]')) {
    const href = heading.getAttribute('href') || '';
    if (!new RegExp(`^/resources/${kind}/[a-zA-Z0-9_-]+$`).test(href)) continue;
    const title = heading.textContent.trim().replace(/\s+/g, ' ');
    if (!title || title.length > 500) continue;
    const id = `${kind}/${href.split('/').at(-1)}`;
    const card = heading.closest('li,article,[data-resource-id]') || heading.parentElement!;
    const links = [...card.querySelectorAll('a[href]')];
    const downloads = links.filter(link => /^Download\b/i.test(link.textContent.trim()));
    const tags = links.filter(link => /tags/.test(link.getAttribute('href') || '')).map(link => link.textContent.trim()).filter(Boolean).slice(0, 40);
    const related = links.map(link => link.getAttribute('href') || '').filter(link => /^\/resources\/[a-z-]+\/[a-zA-Z0-9_-]+$/.test(link) && link !== href).map(link => link.slice('/resources/'.length));
    const signIn = downloads.some(link => /^\/users\/sign_in(?:\?|$)/.test(link.getAttribute('data-url') || ''));
    resources.set(id, { id, category: kind, title, sourcePath: href, tags, formats: [...new Set(downloads.map(link => link.textContent.trim().replace(/\s+/g, ' ')))], related: [...new Set(related)].slice(0, 50), restricted: /This resource is\s*©?\s*copyrighted/i.test(card.textContent), downloadAccess: signIn ? 'sign-in-required' : 'unknown',
      profile: { key: `qul:${id}:unverified`, qiraah: null, riwayah: null, tariq: null, numbering: null, segmentation: null, script: null, verified: false }, fetchedAt: new Date().toISOString() });
  }
  return [...resources.values()];
}

export function parseResourceDetails(html: string, resource: QuranResource): { resource: QuranResource; downloads: string[] } {
  const { document } = parseHTML(html);
  const tags = [...document.querySelectorAll('a[href*="tags"]')].map(node => node.textContent.trim()).filter(Boolean).slice(0, 40);
  const downloads: string[] = [];
  const formats: string[] = [];
  const related = new Set<string>();
  let signIn = Boolean(document.querySelector('form[action="/users/sign_in"]'));
  for (const anchor of document.querySelectorAll('a[href]')) {
    const href = anchor.getAttribute('href') || '';
    if (/^\/users\/sign_in(?:\?|$)/.test(href)) signIn = true;
    if (/^Download\b/i.test(anchor.textContent.trim()) && /^\/users\/sign_in(?:\?|$)/.test(anchor.getAttribute('data-url') || '')) { signIn = true; formats.push(anchor.textContent.trim().replace(/\s+/g, ' ')); }
    if (new RegExp(`^/resources/${resource.category}/[a-f0-9]{32}/download$`).test(href)) { downloads.push(href); formats.push(anchor.textContent.trim().replace(/\s+/g, ' ')); }
    else if (/^\/resources\/[a-z-]+\/[a-zA-Z0-9_-]+$/.test(href) && href !== resource.sourcePath) related.add(href.slice('/resources/'.length));
  }
  // Shown to the user; since 2026-11-29 (the user's decision) it no longer stops a download.
  const restricted = /This resource is\s*©?\s*copyrighted/i.test(document.body.textContent || document.documentElement.textContent);
  return { resource: { ...resource, tags, formats: [...new Set(formats)], related: [...related].slice(0, 50), restricted, downloadAccess: signIn && !downloads.length ? 'sign-in-required' : downloads.length ? 'link-available' : 'unknown', fetchedAt: new Date().toISOString() }, downloads };
}

export function validateSourceUrl(raw: string): URL {
  const url = new URL(raw, QUL_ORIGIN);
  if (url.origin !== QUL_ORIGIN || url.username || url.password) throw new Error('invalid-resource');
  return url;
}

/** The words of an ayah for phrase search (KEY-531). The Uthmani spelling writes the calling "ya" in one word with what follows it. */
export function ayahWords(text: string): TextWord[] {
  return [...text.matchAll(/\S+/gu)].filter(match => /\p{L}/u.test(match[0])).flatMap(match => {
    const word = { text: match[0], from: match.index, to: match.index + match[0].length, forms: quranSearchForms(match[0]) };
    const call = /^يَ?ٰ[ٓۤ]?(?=\p{L})/u.exec(match[0]);
    if (!call) return [word];
    const cut = word.from + call[0].length, rest = match[0].slice(call[0].length);
    return [{ text: call[0], from: word.from, to: cut, forms: ['يا'] }, { text: rest, from: cut, to: word.to, forms: quranSearchForms(rest) }];
  });
}
/** The same for the index, which holds the two as one word. */
export function joinVocative(slots: readonly PhraseSlot[]): PhraseSlot[] {
  return slots.flatMap((slot, i): PhraseSlot[] => {
    const before = slots[i - 1];
    const calls = (item: PhraseSlot | undefined) => item?.kind === 'word' && item.words.length === 1 && item.words[0] === 'يا';
    if (calls(slot)) return [];
    return slot.kind === 'word' && calls(before) ? [{ kind: 'word', words: slot.words.map(word => 'يا' + word) }] : [slot];
  });
}
