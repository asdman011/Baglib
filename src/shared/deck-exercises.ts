/**
 * Exercises made from the cards of a deck (KEY-535): match, choose, true or false, and the missing word. They are practice
 * only: nothing is graded in the review schedule, and no result is kept.
 */
export const EXERCISES = ['match', 'choose', 'truth', 'gap'] as const;
export type ExerciseKind = typeof EXERCISES[number];
export interface ExerciseItem { id: string; front: string; back: string }
export interface ExerciseQuestion { item: ExerciseItem; prompt: string; options: string[]; answer: number }

export const MATCH_PAIRS = 5;
export const ROUND = 10;
/** What an exercise needs; fewer, and it is said why it is not offered. */
export const NEEDED: Record<ExerciseKind, number> = { match: MATCH_PAIRS, choose: 4, truth: 2, gap: 4 };
const MAX_TEXT = 240;

/** A back begins with its front, up to the line of the answer; where a card came from is no part of its answer. */
const answerOf = (html: string): string => /<hr[^>]*\bid\s*=\s*["']?answer/iu.test(html) ? html.replace(/^[\s\S]*?<hr[^>]*\bid\s*=\s*["']?answer[^>]*>/iu, '') : html;
const plain = (html: string): string => html.replace(/<(\w+)[^>]*\bclass\s*=\s*["'][^"']*source[^"']*["'][^>]*>[\s\S]*?<\/\1>/giu, ' ').replace(/\[sound:[^\]]*\]/giu, ' ').replace(/<br\s*\/?>|<\/(?:p|div|li|tr|h\d)>/giu, ' ').replace(/<[^>]*>/gu, '').replace(/&nbsp;/gu, ' ').replace(/&lt;/gu, '<').replace(/&gt;/gu, '>').replace(/&quot;/gu, '"').replace(/&#39;/gu, "'").replace(/&amp;/gu, '&').replace(/\s+/gu, ' ').trim();
const same = (text: string): string => text.normalize('NFC').toLowerCase();

/** Cards with words on both sides, a card and its reverse counted once; a side that says the same as another card's would have two right answers. */
export function exerciseItems(cards: readonly { id: string; front: string; back: string }[]): ExerciseItem[] {
  const fronts = new Set<string>(), backs = new Set<string>();
  const items: ExerciseItem[] = [];
  for (const card of cards) {
    const front = plain(card.front), back = plain(answerOf(card.back));
    if (!front || !back || front.length > MAX_TEXT || back.length > MAX_TEXT || /\{\{c\d+::/u.test(card.front) || fronts.has(same(front)) || backs.has(same(back)) || same(front) === same(back) || fronts.has(same(back)) || backs.has(same(front))) continue;
    fronts.add(same(front)); backs.add(same(back));
    items.push({ id: card.id, front, back });
  }
  return items;
}

export type Random = () => number;
/** The same seed gives the same order, so a round can be made again. */
export function seeded(seed: number): Random {
  let state = seed >>> 0;
  return () => { state = (state + 0x6d2b79f5) >>> 0; let value = Math.imul(state ^ (state >>> 15), 1 | state); value ^= value + Math.imul(value ^ (value >>> 7), 61 | value); return ((value ^ (value >>> 14)) >>> 0) / 4294967296; };
}
export function shuffled<T>(items: readonly T[], random: Random): T[] {
  const next = [...items];
  for (let i = next.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [next[i], next[j]] = [next[j], next[i]]; }
  return next;
}

const words = (text: string): string[] => text.match(/[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N}'’-]*/gu) ?? [];
const gapWords = (item: ExerciseItem): string[] => { const all = words(item.back); return all.length < 4 ? [] : [...new Set(all.filter(word => [...word.replace(/\p{M}/gu, '')].length > 2))]; };

export function available(items: readonly ExerciseItem[]): Record<ExerciseKind, number> {
  return { match: items.length, choose: items.length, truth: items.length, gap: items.filter(item => gapWords(item).length > 0).length };
}

function withOthers(answer: string, others: readonly string[], random: Random, count: number): { options: string[]; answer: number } {
  const options = shuffled([answer, ...shuffled([...new Set(others)].filter(other => same(other) !== same(answer)), random).slice(0, count)], random);
  return { options, answer: options.indexOf(answer) };
}

/** A round of questions. For `truth` the options are `['true', 'false']` and the prompt holds both sides. */
export function makeRound(kind: Exclude<ExerciseKind, 'match'>, items: readonly ExerciseItem[], seed: number): ExerciseQuestion[] {
  const random = seeded(seed);
  if (kind === 'gap') {
    const pool = items.filter(item => gapWords(item).length > 0);
    const all = pool.flatMap(gapWords);
    return shuffled(pool, random).slice(0, ROUND).map(item => {
      const own = gapWords(item), word = own[Math.floor(random() * own.length)];
      const pattern = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${word.replace(/[\\^$.|?*+()[\]{}]/gu, '\\$&')}(?![\\p{L}\\p{M}\\p{N}])`, 'u');
      // The other words are not in this text, so only one fits what the card says.
      const others = all.filter(other => !own.some(mine => same(mine) === same(other)));
      return { item, prompt: item.back.replace(pattern, '____'), ...withOthers(word, others, random, 3) };
    }).filter(question => question.options.length > 1);
  }
  return shuffled(items, random).slice(0, ROUND).map(item => {
    if (kind === 'choose') return { item, prompt: item.front, ...withOthers(item.back, items.map(other => other.back), random, 3) };
    const right = random() < 0.5;
    const other = shuffled(items.filter(each => each.id !== item.id), random)[0];
    return { item, prompt: `${item.front}\n${right || !other ? item.back : other.back}`, options: ['true', 'false'], answer: right || !other ? 0 : 1 };
  });
}

export function makeMatch(items: readonly ExerciseItem[], seed: number): { pairs: ExerciseItem[]; backs: ExerciseItem[] } {
  const random = seeded(seed);
  const pairs = shuffled(items, random).slice(0, MATCH_PAIRS);
  return { pairs, backs: shuffled(pairs, random) };
}
