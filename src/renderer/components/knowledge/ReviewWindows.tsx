import React, { useEffect, useId, useState } from 'react';
import { CheckCircle } from 'lucide-react';
import { deckDisplayName } from '../../../shared/deck-display-name';
import type { CardInfoData, DeckTreeNode, ReviewRating, StudiedTodayStats } from '../../../shared/srs';
import type { TranslationKey } from '../../translations';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { ChoiceCard } from './ChoiceCard';
import { DeckExercisesDialog } from './DeckExercisesDialog';

const DAY = 86_400_000;
const localeOf = (lang: string) => (lang === 'ar' ? 'ar-EG' : 'en-GB');
const startOfDay = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate());
export const daysFromToday = (value: Date, today = new Date()) => Math.round((startOfDay(value).getTime() - startOfDay(today).getTime()) / DAY);
const addDays = (days: number) => { const day = startOfDay(new Date()); day.setDate(day.getDate() + days); return day; };
const asInput = (day: Date) => `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;

export const RATING_WORD: Record<ReviewRating, TranslationKey> = { 1: 'srsAgain', 2: 'srsHard', 3: 'srsGood', 4: 'srsEasy' };
const RATING_COLOUR: Record<ReviewRating, string> = {
  1: 'text-rose-700 dark:text-rose-300', 2: 'text-amber-700 dark:text-amber-300', 3: 'text-emerald-700 dark:text-emerald-300', 4: 'text-sky-700 dark:text-sky-300',
};

/** REV-10: a day, not a number of days. */
export function ReviewDayDialog({ onClose, onChoose }: { onClose: () => void; onChoose: (days: number) => Promise<unknown> }) {
  const { t, dir, lang } = useThemeLanguage();
  const group = useId();
  const [choice, setChoice] = useState<number | 'own'>(1);
  const [own, setOwn] = useState(() => asInput(addDays(14)));
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const date = new Intl.DateTimeFormat(localeOf(lang), { weekday: 'long', day: 'numeric', month: 'long' });
  const [year, month, day] = own.split('-').map(Number);
  const ownDays = own ? daysFromToday(new Date(year, month - 1, day)) : -1;
  const days = choice === 'own' ? ownDays : choice;
  const valid = Number.isFinite(days) && days >= 0 && days <= 36500;
  const save = async () => {
    if (!valid) return;
    setBusy(true);
    setFailed(false);
    try { await onChoose(days); } catch { setFailed(true); setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={t('reviewDayTitle')} size="md">
      <div dir={dir} data-review-day className="space-y-4">
        <div role="radiogroup" aria-label={t('reviewDayTitle')} className="space-y-2.5">
          {([[0, 'reviewDayToday'], [1, 'reviewDayTomorrow'], [7, 'reviewDayWeek']] as const).map(([value, label]) => (
            <ChoiceCard key={value} name={group} data-review-days={value} checked={choice === value} onChoose={() => setChoice(value)} title={t(label)} end={date.format(addDays(value))} />
          ))}
          <ChoiceCard name={group} data-review-days="own" checked={choice === 'own'} onChoose={() => setChoice('own')} title={t('reviewDayOwn')}>
            <input type="date" data-review-date aria-label={t('reviewDayOwn')} min={asInput(addDays(0))} value={own} onChange={event => setOwn(event.target.value)}
              className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text focus-visible:outline-2 focus-visible:outline-focus" />
          </ChoiceCard>
        </div>
        {failed && <p role="alert" className="text-sm text-danger">{t('srsFailed')}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>{t('cancel')}</Button>
          <Button data-review-day-save loading={busy} disabled={!valid} onClick={() => void save()}>{t('reviewDaySave')}</Button>
        </div>
      </div>
    </Modal>
  );
}

/** "once", "3 times": the word of the language for how often. */
const timesWord = (t: (key: TranslationKey, params?: Record<string, string | number>) => string, lang: string, count: number) =>
  t(`reviewTimes_${new Intl.PluralRules(lang).select(count)}` as TranslationKey, { count: count.toLocaleString(localeOf(lang)) });

/** REV-16: what you did with this card and when it comes back, in words. */
export function CardInfoDialog({ info, interval, onClose }: { info: CardInfoData | null; /** 1 day, 6 min … */ interval: (minutes: number) => string; onClose: () => void }) {
  const { t, dir, lang } = useThemeLanguage();
  const time = new Intl.DateTimeFormat(localeOf(lang), { hour: '2-digit', minute: '2-digit' });
  const day = new Intl.DateTimeFormat(localeOf(lang), { weekday: 'long', day: 'numeric', month: 'long' });
  const relative = new Intl.RelativeTimeFormat(localeOf(lang), { numeric: 'auto' });
  const when = (iso: string) => { const date = new Date(iso), days = daysFromToday(date); return `${days > -7 ? relative.format(days, 'day') : day.format(date)}${lang === 'ar' ? '، ' : ', '}${time.format(date)}`; };
  const seen = info ? (info.reviews.length < 50 ? info.reviews.length : Math.max(info.reps, info.reviews.length)) : 0;
  const forgotten = info ? Math.max(info.lapses, info.reviews.filter(row => row.rating === 1).length) : 0;
  const until = info ? daysFromToday(new Date(info.dueAt)) : 0;
  const back = !info ? '' : info.suspended ? t('reviewInfoPaused') : info.state === 'new' ? t('reviewInfoNew')
    : until <= 0 ? t('reviewInfoToday') : t('reviewInfoBack', { day: day.format(new Date(info.dueAt)), when: relative.format(until, 'day') });
  return (
    <Modal open onClose={onClose} title={t('reviewInfoTitle')} description={info ? <bdi>{info.deckName}</bdi> : undefined} size="lg">
      <div dir={dir} data-card-info-modal className="space-y-4">
        {info ? (
          <>
            <div className="space-y-1.5 text-sm leading-relaxed">
              {seen > 0 && <p data-card-info-seen>{t('reviewInfoSeen', { times: timesWord(t, lang, seen) })} {forgotten ? t('reviewInfoForgotten', { times: timesWord(t, lang, forgotten) }) : t('reviewInfoNeverForgotten')}</p>}
              <p data-card-info-back>{back}</p>
            </div>
            {info.reviews.length > 0 && (
              <div className="border-t border-border pt-3">
                <h3 className="mb-1 text-[13px] font-semibold text-text-muted">{t('reviewInfoAnswers')}</h3>
                <ul>
                  {info.reviews.slice(0, 6).map(row => (
                    <li key={row.id} className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 border-b border-border/60 py-2 text-[13px] last:border-0">
                      <span className="tabular-nums">{when(row.reviewedAt)}</span>
                      <strong className={RATING_COLOUR[row.rating]}>{t(RATING_WORD[row.rating])}</strong>
                      <span className="text-end text-text-muted tabular-nums">{t('reviewInfoAfter', { time: interval(row.scheduledDays < 0 ? Math.max(1, -row.scheduledDays / 60) : row.scheduledDays * 1440) })}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        ) : (
          <p className="py-4 text-center text-sm text-text-muted">{t('cardsUnreadableTitle')}</p>
        )}
      </div>
    </Modal>
  );
}

const waiting = (deck: DeckTreeNode) => deck.newCount + deck.learningCount + deck.dueCount;
const flat = (nodes: DeckTreeNode[]): DeckTreeNode[] => nodes.flatMap(node => [node, ...flat(node.children)]);

/** REV-18 and REV-20: how it went, what comes tomorrow, the next deck and the exercises. */
export function ReviewEnd({ deckId, circle, onDecks, onDeck }: { deckId: string | null; circle: React.ReactNode; onDecks: () => void; onDeck?: (id: string) => void }) {
  const { t, dir, lang } = useThemeLanguage();
  const [today, setToday] = useState<StudiedTodayStats | null>(null);
  const [decks, setDecks] = useState<DeckTreeNode[]>([]);
  const [exercises, setExercises] = useState(false);
  useEffect(() => {
    let alive = true;
    const api = window.electronAPI?.knowledgeCards;
    void api?.studiedToday?.(deckId).then(value => { if (alive) setToday(value); }, () => {});
    void api?.deckTree?.().then(value => { if (alive && Array.isArray(value)) setDecks(value); }, () => {});
    return () => { alive = false; };
  }, [deckId]);
  const number = (value: number) => value.toLocaleString(localeOf(lang));
  const words = (key: string, count: number) => t(`${key}_${new Intl.PluralRules(lang).select(count)}` as TranslationKey, { count: number(count) });
  const name = (deck: DeckTreeNode) => deckDisplayName(deck, t('highlightCardDefaultDeck'));
  const deck = deckId ? flat(decks).find(row => row.id === deckId) ?? null : null;
  const next = decks.find(row => row.kind === 'normal' && waiting(row) > 0 && !flat([row]).some(inner => inner.id === deckId)) ?? null;
  const seconds = Math.max(1, today?.timeSeconds ?? 0);
  const spent = seconds < 60 ? words('reviewSeconds', seconds) : words('reviewMinutes', Math.round(seconds / 60));
  const row = 'flex items-center gap-3 px-4 py-3.5 text-start';
  return (
    <div dir={dir} data-review-end className="mx-auto w-full max-w-[520px] space-y-6 text-center">
      <div className="space-y-2.5">
        <CheckCircle className="mx-auto size-11 text-success" strokeWidth={1.6} aria-hidden="true" />
        <h2 className="font-display text-2xl font-semibold leading-relaxed">{deck ? t('reviewEndDeck', { name: name(deck) }) : t('reviewEndAll')}</h2>
        {today && today.cards > 0 && <p className="text-[15px] leading-relaxed text-text-muted">{t('reviewEndAnswers', { answers: words('reviewAnswers', today.cards), time: spent })} {t('reviewEndKnown', { known: number(today.cards - today.againCount), all: number(today.cards) })}</p>}
        {today?.tomorrow !== undefined && <p data-review-tomorrow className="text-[15px] leading-relaxed text-text-muted">{today.tomorrow ? t('reviewEndTomorrow', { cards: words('reviewCards', today.tomorrow) }) : t('reviewEndTomorrowNone')}</p>}
        <div className="flex justify-center empty:hidden">{circle}</div>
      </div>
      {(next && onDeck || deck && deck.totalCardsCount > 1) && (
        <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
          {next && onDeck && (
            <div className={row}>
              <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold"><bdi>{name(next)}</bdi></p><p className="text-[13px] text-text-muted">{words('reviewCards', waiting(next))}</p></div>
              <Button data-review-next={next.id} onClick={() => onDeck(next.id)}>{t('reviewEndGoOn')}</Button>
            </div>
          )}
          {deck && deck.totalCardsCount > 1 && (
            <div className={row}>
              <div className="min-w-0 flex-1"><p className="text-sm font-semibold">{t('reviewEndPractise')}</p><p className="text-[13px] text-text-muted">{t('reviewEndPractiseHint')}</p></div>
              <Button variant="secondary" data-review-exercises onClick={() => setExercises(true)}>{t('ankiToolExercises')}</Button>
            </div>
          )}
        </div>
      )}
      <Button variant="ghost" data-srs-return-button onClick={onDecks}>{t('reviewEndBack')}</Button>
      {exercises && deck && <DeckExercisesDialog deck={deck} onClose={() => setExercises(false)} />}
    </div>
  );
}
