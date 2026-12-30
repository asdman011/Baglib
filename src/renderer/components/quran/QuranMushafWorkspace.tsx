'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import type { QuranAyahTheme, QuranMushafPage } from '../../../shared/types/quran';
import type { TranslationKey } from '../../translations';
import { wordInRange, type PassageHighlightColor, type WordRef } from '../../../shared/passage-highlights';
import type { PassageHighlight } from '../../hooks/usePassageHighlights';
import { drawnText } from '../../utils/quran-reference-label';
import { Menu, type MenuItemProps } from '../ui/Menu';
import type { VerseTab } from './quran-reading-mode';
import type { QuranViewPrefs } from './quran-view-prefs';
import type { AyahActions, AyahPick, Point } from './quran-ayah-menu';
import type { Box } from './quran-regions';
import type { Metadata, Selection } from './QuranStudyContent';
import { QuranAyahBar } from './QuranAyahBar';
import { QuranMushafStrip } from './QuranMushafStrip';
import { QuranMushafView, QuranPageSkeleton } from './QuranMushafView';
import { pageRatio } from './quran-page-frame';
import { NOTE_ROOM, THEME_ROOM } from './QuranPageMarks';
import { groupThemeLabels } from './quran-theme-labels';
import type { HoveredWord } from './QuranWordActions';
import type { QuranNoteMark } from './useQuranNotes';
import { placesOnPage, type QuranPlaceMark } from './useQuranPlaces';

type Reference = { surah: number; ayah: number; word?: number; wordText?: string; range?: { start: WordRef; end: WordRef } };

/** The Mushaf: the pages, what is marked on them, and the bar and the menu of what is chosen. */
export function QuranMushafWorkspace({ pages, failedPages, onRetryPage, onGetMushaf, page, onPage, total, layout, metadata, selection, surahs, t, lang, dir, view, onZoom, selected, onSelect, glow, activeAudio, actions, menu, onMenu, word, highlights, notes, onOpenNotes, places, onOpenPlaces, labelOf, onOpenVerse }: {
  pages: ReadonlyMap<number, QuranMushafPage>; failedPages?: ReadonlySet<number>; onRetryPage?: (page: number) => void; onGetMushaf?: () => void; page: number; onPage: (page: number) => void; total: number; layout?: string;
  selection: Selection; metadata: Metadata; surahs: { number: number; count: number; arabic?: string; name?: string }[]; lang: 'ar' | 'en'; dir: 'rtl' | 'ltr';
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
  view: Pick<QuranViewPrefs, 'themes' | 'zoom' | 'floating'>; onZoom: (step: 1 | -1) => void;
  selected: { surah: number; ayah: number } | null; onSelect: (reference: { surah: number; ayah: number } | null) => void; glow?: { surah: number; ayah: number; key: number } | null;
  activeAudio?: React.ComponentProps<typeof QuranMushafView>['activeAudio'];
  actions: AyahActions; menu: (pick: AyahPick, at: Point) => MenuItemProps[]; onMenu: (open: boolean) => void;
  word: { show: (word: HoveredWord) => void; release: () => void; clear: () => void };
  highlights: PassageHighlight[]; notes: readonly QuranNoteMark[]; onOpenNotes: (notes: QuranNoteMark[], at: Point) => void;
  places: readonly QuranPlaceMark[]; onOpenPlaces: (places: readonly QuranPlaceMark[], at: Point) => void;
  labelOf: (pick: AyahPick) => string; onOpenVerse: (pick: AyahPick, tab: VerseTab) => void;
}) {
  const current = pages.get(page) ?? null, profile = current?.profile ?? 'hafs';
  const [chosenAt, setChosen] = useState<{ pick: AyahPick; at: Box; page: number } | null>(null);
  const [menuAt, setMenu] = useState<{ pick: AyahPick; at: Point; page: number } | null>(null);
  // Both belong to the page they were opened on, and the bar to the choice.
  const chosen = chosenAt?.page === page && selected ? chosenAt : null;
  const opened = menuAt?.page === page ? menuAt : null;
  const told = useRef(onMenu), open = opened !== null || chosen !== null;
  useEffect(() => { told.current = onMenu; });
  useEffect(() => { told.current(open); }, [open]);
  const pickOf = useCallback((reference: Reference): AyahPick => {
    const words = (current?.words ?? []).filter(item => item.type !== 'aya-mark' && (reference.range ? wordInRange({ surah: item.surah, ayah: item.ayah, word: item.wordIndex }, reference.range) : item.surah === reference.surah && item.ayah === reference.ayah));
    const place = (at: { surah: number; ayah: number; word: number }) => current?.words.find(item => item.surah === at.surah && item.ayah === at.ayah && item.wordIndex === at.word)?.position ?? at.word;
    // Several ayahs are named from the first of them, whichever was pressed.
    const range = reference.range, first = range?.start ?? reference, here = first.surah === reference.surah && first.ayah === reference.ayah;
    return { surah: first.surah, ayah: first.ayah, word: here && reference.word ? place({ surah: reference.surah, ayah: reference.ayah, word: reference.word }) : undefined, wordText: here ? reference.wordText : undefined, range, ...(range ? { places: { from: place(range.start), to: place(range.end) } } : {}), text: drawnText(words) };
  }, [current]);
  const { clear: forget } = word;
  const select = useCallback((reference: Reference | null, at?: Box) => { forget(); onSelect(reference && { surah: reference.surah, ayah: reference.ayah }); setChosen(reference && at ? { pick: pickOf(reference), at, page } : null); }, [onSelect, page, pickOf, forget]);
  const clear = useCallback(() => select(null), [select]);

  // The ayah themes of the surahs on these pages, each surah asked for once.
  const [themes, setThemes] = useState<Record<string, QuranAyahTheme[]>>({});
  const askedThemes = useRef(new Set<string>());
  useEffect(() => {
    if (!view.themes || profile !== 'hafs' || !window.electronAPI?.quran) return;
    for (const surah of new Set([...pages.values()].flatMap(item => item.words.map(entry => entry.surah)))) {
      const key = `${metadata.themes ?? ''}:${surah}`;
      if (askedThemes.current.has(key)) continue;
      askedThemes.current.add(key);
      void window.electronAPI.quran.ayahThemes({ surah, pack: metadata.themes }).then(result => { if (result.ok) setThemes(before => ({ ...before, [key]: groupThemeLabels(result.data) })); }).catch(() => askedThemes.current.delete(key));
    }
  }, [view.themes, pages, profile, metadata.themes]);
  const extras = useMemo(() => new Map([...pages].map(([number, item]) => {
    const ayahs = new Set(item.words.map(entry => `${entry.surah}:${entry.ayah}`));
    const onPageThemes = view.themes ? [...new Set(item.words.map(entry => entry.surah))].flatMap(surah => (themes[`${metadata.themes ?? ''}:${surah}`] ?? []).filter(theme => item.words.some(entry => entry.surah === Number(theme.surahNumber) && entry.ayah >= theme.ayahFrom && entry.ayah <= theme.ayahTo))) : undefined;
    return [number, { notes: notes.filter(note => ayahs.has(`${note.surah}:${note.from}`)), themes: onPageThemes, places: placesOnPage(places, item, layout) }] as const;
  })), [pages, notes, themes, view.themes, metadata.themes, places, layout]);
  const { show, release } = word;
  // The word the button stood by is gone with its page.
  useEffect(() => { forget(); }, [page, forget]);
  const hoverWord = useCallback((item: { surah: number; ayah: number; word: number; text: string; element: Element } | null) => { if (!item) release(); else if (item.word > 0) show({ pick: pickOf({ surah: item.surah, ayah: item.ayah, word: item.word, wordText: item.text }), element: item.element }); }, [show, release, pickOf]);

  return <div className="relative h-full min-h-0" data-quran-workspace data-page-profile={profile}>
    <QuranMushafStrip page={page} total={total} ratio={pageRatio(current ?? pages.values().next().value)} zoom={view.zoom} floating={view.floating} margin={view.themes ? NOTE_ROOM + THEME_ROOM : NOTE_ROOM + 4} onPage={onPage} onZoom={onZoom} t={t} renderPage={(number, width, idle) => {
      const item = pages.get(number), extra = extras.get(number);
      return item ? <QuranMushafView page={item} width={width} idle={idle} surahs={surahs} t={t} lang={lang} dir={dir} cardSource={selection} highlights={highlights} activeAudio={activeAudio}
        themes={extra?.themes} notes={extra?.notes} onOpenNotes={onOpenNotes} places={extra?.places} onOpenPlaces={onOpenPlaces} glow={idle ? null : glow}
        selectedAyah={idle ? null : selected} onSelectAyah={select} onHoverWord={hoverWord}
        onContextAyah={(reference, at) => { forget(); setChosen(null); setMenu({ pick: pickOf(reference), at, page }); }} onExploreAyah={reference => onOpenVerse(pickOf(reference), 'meanings')} />
        : !idle && failedPages?.has(number) ? <div dir={dir} role="alert" data-quran-page-error={number} className="mx-auto flex min-h-[24rem] w-full max-w-md items-center justify-center px-4 py-8">
          <div className="w-full rounded-2xl border border-subtle bg-surface p-8 text-center text-main shadow-sm">
            <AlertTriangle className="mx-auto mb-3 size-7 text-main" aria-hidden="true" />
            <h2 className="font-display text-lg font-semibold leading-relaxed">{t('quranPageErrorTitle')}</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">{t('quranPageErrorBody')}</p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              {onRetryPage && <button type="button" data-quran-page-retry onClick={() => onRetryPage(number)} className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-contrast focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"><RefreshCw className="size-4" aria-hidden="true" />{t('quranPageTryAgain')}</button>}
              {onGetMushaf && <button type="button" data-quran-page-get-mushaf onClick={onGetMushaf} className="cursor-pointer rounded-xl px-3 py-2 text-sm font-medium text-main hover:bg-canvas focus-visible:outline-2 focus-visible:outline-focus">{t('quranGetMushafAgain')}</button>}
            </div>
          </div>
        </div>
        : <div className="mx-auto text-main" style={{ width }}><QuranPageSkeleton /></div>;
    }} />
    {chosen && !opened && <QuranAyahBar at={chosen.at} label={labelOf(chosen.pick)} t={t} marked={actions.marked(chosen.pick)} saved={actions.isSaved(chosen.pick)}
      onPlay={actions.recite ? () => actions.recite!(chosen.pick) : undefined} onAbout={() => actions.more(chosen.pick)}
      onHighlight={(color: PassageHighlightColor | null) => void actions.highlight(chosen.pick, color)} onNote={() => actions.note(chosen.pick)}
      onSave={at => actions.lists(chosen.pick, at)} onPlace={at => actions.place(chosen.pick, at)}
      onCopy={() => void actions.copy(chosen.pick)} onMore={at => setMenu({ pick: chosen.pick, at, page })} onClose={clear} />}
    {opened && <Menu portal anchor={opened.at} items={menu(opened.pick, opened.at)} onClose={() => { setMenu(null); clear(); }} />}
  </div>;
}
