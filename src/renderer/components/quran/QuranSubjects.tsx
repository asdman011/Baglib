'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, BookOpen, ExternalLink, ListPlus, Rows3 } from 'lucide-react';
import type { QuranTopic, QuranTopicList } from '../../../shared/types/quran';
import type { TranslationKey } from '../../translations';
import type { Point } from './quran-ayah-menu';
import type { QuranScope } from './quran-view-prefs';
import { useAyahLines } from './useAyahLines';
import { Menu } from '../ui/Menu';

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;
type Reference = { surah: number; ayah: number };
/** Some ayahs of one surah. */
export interface SubjectScope { surah: number; from: number; to: number }
const STEP = 60, AYAHS = 40;
const SOURCE = 'https://qul.tarteel.ai/resources/ayah-topics/45';

/** What is said when there is nothing: one line, and the next wider choice. */
export function Nothing({ scope, text, onScope, t }: { scope: QuranScope; text: string; onScope?: (scope: QuranScope) => void; t: Translate }) {
  return <div data-quran-nothing className="px-1.5 py-2 text-xs leading-relaxed text-muted"><p>{text}</p>{onScope && scope !== 'quran' && <button type="button" data-quran-wider onClick={() => onScope(scope === 'page' ? 'surah' : 'quran')} className="mt-1 cursor-pointer rounded font-semibold text-primary-text hover:underline focus-visible:outline-2 focus-visible:outline-focus">{t(scope === 'page' ? 'quranShowSurah' : 'quranShowQuran')}</button>}</div>;
}

/** KEY-817: the subjects of the Quran, after the reader's own lists and apart from them: a dataset, named for what it is. */
export function QuranSubjects({ scope, page, surah, query, pack, script, profile, onGo, onMore, onAddToList, onScope, nameOf, number, lang, dir, t }: {
  scope: QuranScope; page: readonly SubjectScope[]; surah: number; query: string; pack?: string; script: string; profile: 'hafs' | 'warsh';
  onGo: (reference: Reference) => void; onMore: (reference: Reference) => void; onAddToList: (reference: Reference, at: Point) => void; onScope: (scope: QuranScope) => void;
  nameOf: (surah: number) => string; number: (value: number) => string; lang: 'ar' | 'en'; dir: 'rtl' | 'ltr'; t: Translate;
}) {
  const [most, setMost] = useState(STEP);
  const [open, setOpen] = useState<QuranTopicList['topics'][number] | null>(null);
  const ranges = scope === 'quran' ? undefined : scope === 'surah' ? [{ surah, from: 1, to: 300 }] : page.length ? [...page] : null;
  const asked = JSON.stringify([pack, ranges, query.trim()]);
  const [was, setWas] = useState(asked);
  if (was !== asked) { setWas(asked); setMost(STEP); }
  const [found, setFound] = useState<{ asked: string; list: QuranTopicList | null } | null>(null);
  useEffect(() => {
    const [from, wanted, text] = JSON.parse(asked) as [string | undefined, SubjectScope[] | null | undefined, string];
    if (!from || wanted === null && scope !== 'quran') return;
    let alive = true;
    const timer = setTimeout(() => void window.electronAPI.quran.topicList({ pack: from, ranges: wanted ?? undefined, text, limit: Math.min(200, most) }).then(result => { if (alive) setFound({ asked, list: result.ok ? result.data : null }); }).catch(() => { if (alive) setFound({ asked, list: null }); }), text ? 250 : 60);
    return () => { alive = false; clearTimeout(timer); };
  }, [asked, most, scope]);
  const title = (topic: { name: string; arabicName: string | null }) => (lang === 'ar' && topic.arabicName) || topic.name;
  const heading = <div className="mt-3 border-t border-subtle px-1.5 pt-2"><h3 className="text-[11px] font-semibold text-muted">{t('quranSubjects')}</h3><p className="text-[10px] leading-relaxed text-muted">{t('quranSubjectsSource')} <a href={SOURCE} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 underline">QUL<ExternalLink className="size-2.5" aria-hidden="true" /></a></p></div>;
  if (profile !== 'hafs' || !pack) return <section data-quran-subjects="none">{heading}<p className="px-1.5 py-2 text-xs leading-relaxed text-muted">{t(profile === 'hafs' ? 'quranSubjectsMissing' : 'quranCompatibleStudyUnavailable')}</p></section>;
  if (open) return <section data-quran-subject={open.topicId}>{heading}<Subject topic={open} title={title(open)} pack={pack} script={script} scope={scope} page={page} surah={surah} onBack={() => setOpen(null)} onGo={onGo} onMore={onMore} onAddToList={onAddToList} nameOf={nameOf} number={number} dir={dir} t={t} /></section>;
  const list = found?.list;
  return <section data-quran-subjects={found?.asked === asked ? 'ready' : 'loading'} aria-label={t('quranSubjects')}>{heading}
    {!found ? <p role="status" className="px-1.5 py-2 text-xs text-muted">{t('quranLoading')}</p> : !list ? <p role="alert" className="px-1.5 py-2 text-xs text-muted">{t('quranReaderError')}</p>
      : list.topics.length ? <>{list.topics.map(topic => <button key={topic.topicId} type="button" data-quran-topic={topic.topicId} onClick={() => setOpen(topic)} className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1 text-start leading-6 hover:bg-canvas focus-visible:outline-2 focus-visible:outline-focus"><span dir="auto" className="min-w-0 flex-1 truncate">{title(topic)}</span><span className="text-[11px] tabular-nums text-muted">{number(topic.count)}</span></button>)}
        {list.total > list.topics.length && (most < 200 ? <button type="button" data-quran-topics-more onClick={() => setMost(before => before + STEP)} className="w-full cursor-pointer rounded-lg px-1.5 py-1.5 text-xs font-semibold text-primary-text hover:bg-canvas">{t('quranSubjectsMore', { count: number(list.total - list.topics.length) })}</button> : <p className="px-1.5 py-1.5 text-xs text-muted">{t('quranSubjectsSearch', { count: number(list.total - list.topics.length) })}</p>)}</>
        : <Nothing scope={scope} text={t(query.trim() ? 'quranNothingFound' : scope === 'page' ? 'quranNothingOnPage' : 'quranNothingInSurah')} onScope={onScope} t={t} />}
  </section>;
}

/** One subject: its ayahs themselves, a surah after another. They are drawn and read a few at a time as the list is scrolled. */
function Subject({ topic, title, pack, script, scope, page, surah, onBack, onGo, onMore, onAddToList, nameOf, number, dir, t }: { topic: { topicId: number }; title: string; pack: string; script: string; scope: QuranScope; page: readonly SubjectScope[]; surah: number; onBack: () => void; onGo: (reference: Reference) => void; onMore: (reference: Reference) => void; onAddToList: (reference: Reference, at: Point) => void; nameOf: (surah: number) => string; number: (value: number) => string; dir: 'rtl' | 'ltr'; t: Translate }) {
  const [full, setFull] = useState<QuranTopic | null | undefined>(undefined);
  const [drawn, setDrawn] = useState(AYAHS);
  const [menu, setMenu] = useState<{ at: Point; reference: Reference } | null>(null);
  useEffect(() => { let alive = true; void window.electronAPI.quran.topics({ ids: [topic.topicId], pack }).then(result => { if (alive) setFull(result.ok ? result.data[0] ?? null : null); }).catch(() => { if (alive) setFull(null); }); return () => { alive = false; }; }, [topic.topicId, pack]);
  const ayahs = useMemo(() => {
    const seen = new Set<string>();
    return (full?.ayahs ?? []).filter(item => { const key = `${item.surah}:${item.ayah}`; if (seen.has(key)) return false; seen.add(key); return scope === 'quran' || (scope === 'surah' ? item.surah === surah : page.some(part => part.surah === item.surah && item.ayah >= part.from && item.ayah <= part.to)); }).sort((a, b) => a.surah - b.surah || a.ayah - b.ayah);
  }, [full, scope, surah, page]);
  const shown = ayahs.slice(0, drawn);
  const lines = useAyahLines(script, shown.map(item => `${item.surah}:${item.ayah}`));
  const end = useRef<HTMLDivElement>(null), more = drawn < ayahs.length;
  useEffect(() => {
    if (!more || !end.current || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) setDrawn(before => before + AYAHS); }, { rootMargin: '500px 0px' });
    observer.observe(end.current);
    return () => observer.disconnect();
  }, [more, drawn]);
  const tool = 'inline-flex cursor-pointer items-center justify-center rounded-md p-1 text-muted hover:bg-surface hover:text-main focus-visible:outline-2 focus-visible:outline-focus';
  const under = (event: React.MouseEvent<HTMLElement>): Point => { const box = event.currentTarget.getBoundingClientRect(); return { x: dir === 'rtl' ? box.right : box.left, y: box.bottom + 4 }; };
  return <div>
    <div className="sticky top-0 z-10 flex items-center gap-1 bg-surface py-1"><button type="button" autoFocus data-quran-subject-back onClick={onBack} title={t('quranSubjectsBack')} aria-label={t('quranSubjectsBack')} className={tool}><ArrowLeft className="size-4 rtl:rotate-180" /></button><h4 dir="auto" className="min-w-0 flex-1 truncate font-semibold">{title}</h4><span className="px-1 text-[11px] tabular-nums text-muted">{number(ayahs.length)}</span></div>
    {full === undefined ? <p role="status" className="px-1.5 py-2 text-xs text-muted">{t('quranLoading')}</p> : full === null ? <p role="alert" className="px-1.5 py-2 text-xs text-muted">{t('quranReaderError')}</p>
      : shown.map((item, index) => <React.Fragment key={`${item.surah}:${item.ayah}`}>
        {(index === 0 || shown[index - 1].surah !== item.surah) && <h5 dir="auto" className="px-1.5 pb-0.5 pt-2 text-xs font-semibold text-primary-text">{t('quranSubjectSurah', { name: nameOf(item.surah) })}</h5>}
        <div data-quran-subject-ayah={`${item.surah}:${item.ayah}`} className="group/row flex items-start gap-1 rounded-lg px-1.5 py-1 hover:bg-canvas focus-within:bg-canvas">
          <p dir="rtl" lang="ar" className="min-h-7 min-w-0 flex-1 text-start font-reading text-[15px] leading-7">{lines(`${item.surah}:${item.ayah}`) || <span aria-hidden="true" className="inline-block h-2.5 w-3/4 rounded-full bg-current opacity-10" />} <span className="font-sans text-[10px] text-muted">({number(item.ayah)})</span></p>
          <span className="flex shrink-0 flex-col"><button type="button" data-subject-add onClick={event => onAddToList(item, under(event))} title={t('quranMenuSave')} aria-label={`${t('quranMenuSave')} ${number(item.surah)}:${number(item.ayah)}`} className={tool}><ListPlus className="size-3.5" /></button>
            <button type="button" data-subject-open aria-haspopup="menu" onClick={event => setMenu({ at: under(event), reference: item })} title={t('quranOpenAyah')} aria-label={`${t('quranOpenAyah')} ${number(item.surah)}:${number(item.ayah)}`} className={tool}><BookOpen className="size-3.5" /></button></span></div>
      </React.Fragment>)}
    {full && !ayahs.length && <p className="px-1.5 py-2 text-xs text-muted">{t(scope === 'page' ? 'quranNothingOnPage' : 'quranNothingInSurah')}</p>}
    {more && <div ref={end} className="h-6" />}
    {menu && <Menu portal anchor={menu.at} onClose={() => setMenu(null)} items={[{ id: 'open-mushaf', label: t('quranOpenInMushaf'), icon: <BookOpen size={15} />, onClick: () => onGo(menu.reference) }, { id: 'open-more', label: t('quranVerseMore'), icon: <Rows3 size={15} />, onClick: () => onMore(menu.reference) }]} />}
  </div>;
}
