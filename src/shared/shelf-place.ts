/**
 * KEY-861: where a paper book stands. A shelf, by any name the reader likes, and a number on it; a room only for those who
 * need one. It took the place of room, bookcase, shelf and section.
 */
export const LARGEST_SHELF_NUMBER = 99999;

const digits = (value: string) => value.replace(/[٠-٩]/gu, char => String(char.charCodeAt(0) - 0x660)).replace(/[۰-۹]/gu, char => String(char.charCodeAt(0) - 0x6f0));

/** A typed number in any script, or undefined when there is none. */
export function shelfNumber(value: unknown): number | undefined {
  const number = typeof value === 'number' ? value : typeof value === 'string' && /^\s*\d{1,5}\s*$/u.test(digits(value)) ? Number(digits(value)) : NaN;
  return Number.isInteger(number) && number >= 1 && number <= LARGEST_SHELF_NUMBER ? number : undefined;
}

/** The old bookcase, shelf and section as one name. Nothing is said twice. */
export function joinedShelf(...parts: (string | null | undefined)[]): string | undefined {
  const kept: string[] = [];
  for (const part of parts) { const text = typeof part === 'string' ? part.trim() : ''; if (text && !kept.includes(text)) kept.push(text); }
  return kept.join(' - ') || undefined;
}

export interface UsedShelf { shelf: string; room?: string; books: number; /** The largest number on it. */ last?: number }

/** Numbers for a row of books: they follow from `first`, except where the reader set one, and what follows goes on from there. */
export function numberInRow(own: readonly (number | null | undefined)[], first: number | undefined): (number | undefined)[] {
  let next = first;
  return own.map(set => { const number = set ?? next; if (number !== undefined) next = number + 1; return number ?? undefined; });
}
