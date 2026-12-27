// KEY-857: a step's part in words: "Pages 24 to 31", "12:40 – 25:00", "12 cards", "5 parts".
import { useCallback } from 'react';
import { useThemeLanguage } from '../../context/WorkspaceContext';
import { clock, isWholeLecture, partLeft, partSize, type StepPart } from '../../../../shared/step-parts';
import type { SourceKind } from './pathway-sources';
import type { TranslationKey } from '../../../translations';

/** 12:40 – 25:00 keeps its order in an Arabic line. */
const span = (start: number, end: number | null) => `\u2066${clock(start)}${end === null ? '' : ` – ${clock(end)}`}\u2069`;

export function usePartWords() {
  const { t, lang } = useThemeLanguage();
  const number = useCallback((value: number) => new Intl.NumberFormat(lang === 'ar' ? 'ar' : 'en-GB').format(value), [lang]);
  const count = useCallback((what: 'Pages' | 'Minutes' | 'Cards' | 'Parts' | 'Lessons', value: number) =>
    t(`step${what}_${new Intl.PluralRules(lang).select(value)}` as TranslationKey, { count: number(value) }), [t, lang, number]);
  const amount = (part: StepPart, value: number | null) => value === null ? '' : part.unit === 'pages' ? count('Pages', value)
    : part.unit === 'seconds' ? count('Minutes', Math.max(1, Math.round(value / 60))) : part.unit === 'cards' ? count('Cards', value) : part.unit === 'parts' ? count('Parts', value) : '';
  return {
    count,
    /** Which part it is. */
    where(part: StepPart): string {
      if (part.unit === 'pages') {
        if (part.start === null && part.end === null) return '';
        const from = part.start ?? 1;
        return part.end === null ? t('stepFromPage', { page: number(from) }) : part.end === from ? t('stepOnePage', { page: number(from) }) : t('stepPageRange', { from: number(from), to: number(part.end) });
      }
      if (isWholeLecture(part)) return amount(part, part.end);
      if (part.unit === 'seconds') return part.start === null && part.end === null ? '' : span(part.start ?? 0, part.end);
      return part.end === null ? '' : amount(part, part.end);
    },
    /** What its button says: it names what it opens. */
    open(part: StepPart | null, kind: SourceKind): string {
      if (part?.unit === 'pages' && part.end !== null) return part.end === (part.start ?? 1) ? t('stepReadPage', { page: number(part.end) }) : t('stepReadRange', { from: number(part.start ?? 1), to: number(part.end) });
      if (part?.unit === 'seconds' && part.start !== null && part.end !== null) return t('stepListenRange', { from: `\u2066${clock(part.start ?? 0)}\u2069`, to: `\u2066${clock(part.end)}\u2069` });
      if (part?.unit === 'cards' && part.end !== null) return t('stepReviewSome', { cards: amount(part, part.end) });
      return kind === 'course' ? t('stepGoOnCourse') : t('pwOpenSource');
    },
    /** One word for a button beside the part's own words. */
    verb: (kind: SourceKind): string => t(kind === 'lecture' ? 'stepListen' : kind === 'deck' ? 'stepReview' : kind === 'book' || kind === 'article' ? 'stepRead' : 'pathwayMenuOpen'),
    left(part: StepPart): string {
      const left = partLeft(part);
      return left === null ? '' : t('stepLeft', { amount: part.unit === 'seconds' ? count('Minutes', Math.max(1, Math.ceil(left / 60))) : part.unit === 'parts' ? t('stepOfParts', { left: number(left), parts: amount(part, part.end) }) : amount(part, left) });
    },
    size: (part: StepPart): string => amount(part, partSize(part)),
  };
}
export type PartWords = ReturnType<typeof usePartWords>;
