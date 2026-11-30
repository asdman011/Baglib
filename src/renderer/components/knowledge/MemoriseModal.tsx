'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { useWorkspace } from '../context/WorkspaceContext';
import { firstLetter, hiddenWords, memoriseLevels, memoriseWords, type MemoriseLevel, type MemoriseLine } from '../../../shared/memorise';
import { SURAH_NAMES_AR, SURAH_NAMES_EN } from '../../../shared/quran-wird';
import type { TranslationKey } from '../../translations';

const LEVEL_KEYS: Record<MemoriseLevel | 'none', TranslationKey> = {
  none: 'memoriseNone', few: 'memoriseFew', half: 'memoriseHalf', second: 'memoriseSecond', letters: 'memoriseLetters', all: 'memoriseAll',
};
const MAX_LINES = 40;

export interface MemoriseText {
  title: string;
  dir: 'rtl' | 'ltr';
  lang: string;
  fontFamily?: string;
  /** Lines in the whole text (the ayahs of the surah, the verses of the poem). One line has no range to choose. */
  total: number;
  from: number;
  to: number;
  load: (from: number, to: number) => MemoriseLine[] | Promise<MemoriseLine[]>;
}

const MEMORISE_EVENT = 'baglib:memorise';

export function openMemorise(text: MemoriseText): void {
  window.dispatchEvent(new CustomEvent<MemoriseText>(MEMORISE_EVENT, { detail: text }));
}

/** Mounted once; every reader opens the same window. */
export function MemoriseHost() {
  const [text, setText] = useState<MemoriseText | null>(null);
  useEffect(() => {
    const open = (event: Event) => setText((event as CustomEvent<MemoriseText>).detail);
    window.addEventListener(MEMORISE_EVENT, open);
    return () => window.removeEventListener(MEMORISE_EVENT, open);
  }, []);
  return text && <MemoriseModal text={text} onClose={() => setText(null)} />;
}

/** The ayahs of a surah from the open script, as many as the range asks for. */
export async function openAyahMemorise(input: { script: string; surah: number; ayah: number; language: string }): Promise<void> {
  const read = async (from: number) => {
    const result = await window.electronAPI.quran.read({ script: input.script, surah: input.surah, from });
    if (!result.ok) throw new Error(result.error);
    return result.data;
  };
  const first = await read(input.ayah);
  openMemorise({
    title: (input.language === 'ar' ? SURAH_NAMES_AR : SURAH_NAMES_EN)[input.surah - 1] ?? String(input.surah), dir: 'rtl', lang: 'ar', from: input.ayah, to: input.ayah,
    total: first.surahs.find(item => item.number === input.surah)?.count ?? input.ayah,
    load: async (from, to) => {
      const lines: MemoriseLine[] = [];
      for (let at: number | null = from; at !== null && at <= to;) {
        const data: Awaited<ReturnType<typeof read>> = await read(at);
        for (const ayah of data.ayahs) if (ayah.number >= at && ayah.number <= to) lines.push({ number: ayah.number, halves: [ayah.words.filter(word => !word.marker).map(word => word.text).join(' ')] });
        at = data.next !== null && data.next > at ? data.next : null;
      }
      return lines;
    },
  });
}

/** KEY-521: say a text from memory while more of its words are covered. Nothing is stored and the text is not changed. */
export function MemoriseModal({ text, onClose }: { text: MemoriseText; onClose: () => void }) {
  const { t, lang } = useWorkspace();
  const [range, setRange] = useState({ from: text.from, to: text.to });
  const [lines, setLines] = useState<MemoriseLine[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [level, setLevel] = useState<MemoriseLevel | 'none'>('none');
  const [seed, setSeed] = useState(0);
  const [seen, setSeen] = useState<ReadonlySet<number>>(new Set());
  const load = useRef(text.load);
  useEffect(() => { load.current = text.load; });
  const valid = Number.isInteger(range.from) && Number.isInteger(range.to) && range.from >= 1 && range.to >= range.from && range.to <= text.total && range.to - range.from < MAX_LINES;
  useEffect(() => {
    if (!valid) return;
    let alive = true;
    void Promise.resolve().then(() => load.current(range.from, range.to)).then(
      result => { if (alive) { setLines(result); setFailed(result.length === 0); setSeen(new Set()); } },
      () => { if (alive) { setLines([]); setFailed(true); } },
    );
    return () => { alive = false; };
  }, [range, valid]);
  const words = useMemo(() => memoriseWords(lines ?? []), [lines]);
  const hidden = useMemo(() => hiddenWords(words, level, seed), [words, level, seed]);
  const levels = useMemo(() => ['none', ...memoriseLevels(lines ?? [])] as const, [lines]);
  const number = (value: number) => value.toLocaleString(lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US', { useGrouping: false });
  const covered = [...hidden].filter(index => !seen.has(index)).sort((a, b) => a - b);
  const choose = (next: MemoriseLevel | 'none') => { setLevel(next); setSeen(new Set()); };
  const at = levels.indexOf(level as typeof levels[number]);
  const show = (index: number) => setSeen(current => new Set(current).add(index));
  return (
    <Modal open onClose={onClose} title={text.title} description={t('memoriseHint')} size="xl" className="sm:!max-w-4xl">
      <div data-memorise className="flex min-h-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label={t('memoriseLevel')} className="flex flex-wrap gap-1 rounded-xl border border-subtle bg-canvas p-1">
            {levels.map(item => (
              <button key={item} type="button" data-memorise-level={item} aria-pressed={level === item} onClick={() => choose(item)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-focus ${level === item ? 'bg-primary/15 text-primary-text' : 'text-muted hover:bg-surface'}`}>{t(LEVEL_KEYS[item])}</button>
            ))}
          </div>
          {text.total > 1 && (
            <div className="flex items-center gap-2 text-xs">
              {(['from', 'to'] as const).map(end => (
                <label key={end} className="flex items-center gap-1">{t(end === 'from' ? 'memoriseFrom' : 'memoriseTo')}
                  <input data-memorise-range={end} type="number" min={1} max={text.total} value={range[end]} onChange={event => setRange({ ...range, [end]: Number(event.target.value) })} className="w-20 rounded-lg border border-subtle bg-canvas p-1.5" />
                </label>
              ))}
            </div>
          )}
        </div>
        {!valid && <p role="alert" data-memorise-range-error className="text-xs text-red-600 dark:text-red-400">{t('memoriseRange', { max: number(MAX_LINES), total: number(text.total) })}</p>}
        {failed && <p role="alert" className="text-sm">{t('memoriseFailed')}</p>}
        <div data-memorise-text dir={text.dir} lang={text.lang} style={{ fontFamily: text.fontFamily }} className="min-h-32 rounded-xl border border-subtle bg-canvas p-4 font-reading text-2xl leading-[2.4]">
          {(lines ?? []).map((line, row) => (
            <p key={row} data-memorise-line className="break-words">
              {words[row]?.map((word, place) => {
                const gap = place > 0 && word.half !== words[row][place - 1].half;
                const closed = hidden.has(word.index) && !seen.has(word.index);
                return (
                  <React.Fragment key={word.index}>
                    {gap && <span aria-hidden="true" className="inline-block w-8" />}
                    {closed ? (
                      <button type="button" data-memorise-hidden={word.index} aria-label={t('memoriseHidden')} title={t('memoriseHidden')} onClick={() => show(word.index)}
                        className="relative cursor-pointer rounded-md border-b-2 border-dashed border-primary/60 bg-primary/5 px-1 hover:bg-primary/15 focus-visible:outline-2 focus-visible:outline-focus">
                        {/* The word keeps its place while it is covered. */}
                        <span aria-hidden="true" className="invisible select-none">{word.text}</span>
                        {level === 'letters' && <span aria-hidden="true" data-memorise-letter className="absolute inset-y-0 start-1 text-primary-text">{firstLetter(word.text)}</span>}
                      </button>
                    ) : <span data-memorise-word={word.index} className={hidden.has(word.index) ? 'rounded-md bg-amber-500/15 px-1' : undefined}>{word.text}</span>}{' '}
                  </React.Fragment>
                );
              })}
              {line.number !== undefined && <span className="px-1 text-base text-muted">({number(line.number)})</span>}
            </p>
          ))}
        </div>
        <div className="sticky -bottom-4 -mb-4 flex flex-wrap items-center justify-between gap-2 bg-surface py-3 sm:-bottom-5 sm:-mb-5">
          <p role="status" data-memorise-count className="text-xs text-muted">{level === 'none' ? t('memoriseRead') : t('memoriseCount', { seen: number(hidden.size - covered.length), total: number(hidden.size) })}</p>
          <div className="flex flex-wrap gap-2">
            {level !== 'none' && <Button type="button" size="sm" variant="ghost" data-memorise-other onClick={() => { setSeed(value => value + 1); setSeen(new Set()); }}>{t(level === 'few' || level === 'half' ? 'memoriseOther' : 'memoriseAgain')}</Button>}
            {covered.length > 0 && <Button type="button" size="sm" variant="ghost" data-memorise-next-word onClick={() => show(covered[0])}>{t('memoriseNextWord')}</Button>}
            {covered.length > 0 && <Button type="button" size="sm" variant="ghost" data-memorise-show-all onClick={() => setSeen(new Set(hidden))}>{t('memoriseShowAll')}</Button>}
            {at < levels.length - 1 && <Button type="button" size="sm" variant="primary" data-memorise-next-level onClick={() => choose(levels[at + 1])}>{t('memoriseNext')}</Button>}
          </div>
        </div>
      </div>
    </Modal>
  );
}
