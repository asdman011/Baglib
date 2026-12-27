'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { SunnahNarrator, SunnahResearchNode, SunnahSearchHit } from '../../../shared/types/sunnah';
import { isnadNodeFor } from '../../libs/sunnah/text';
import { cardPosition } from '../../libs/knowledge-card-context';
import { Modal } from '../ui/Modal';
import { collectionKeys } from '../../utils/sunnah-collections';
import { SunnahNarratorCard, tierKeys } from './SunnahNarratorCard';
import { featureEnabled } from '../../../shared/feature-flags';
import type { SunnahTranslate } from './SunnahChapterView';

/**
 * Resting the pointer on a name in an Arabic isnad (2026-12-03) shows who the narrator is: a small card with the full
 * name, death, standing and a few teachers and students, read from the hadith's own resolved chain. "View more" opens
 * the full narrator window (sources, all teachers and students, the path between two narrators, his hadiths). A name the
 * chain does not identify says so, with a search by name the user chooses from: nothing is guessed.
 * While `narratorInfo` is off (2026-12-27) the card only gives the name and says that this is coming soon.
 */
const HOVER_DELAY_MS = 450;
const CLOSE_DELAY_MS = 250;
const SHOWN_LINKS = 3;
const CARD_WIDTH = 300;

const chains = new Map<number, Promise<SunnahResearchNode[]>>();
const profiles = new Map<string, Promise<SunnahNarrator | null>>();
const chainOf = (researchId: number) => {
  if (!chains.has(researchId)) chains.set(researchId, (window.electronAPI.sunnah.research?.(researchId) ?? Promise.resolve(null)).then(result => result?.ok && result.data ? result.data.nodes : []).catch(() => []));
  return chains.get(researchId)!;
};
const profileOf = (id: string) => {
  if (!profiles.has(id)) profiles.set(id, (window.electronAPI.sunnah.narrator?.(id) ?? Promise.resolve(null)).then(result => result?.ok ? result.data : null).catch(() => null));
  return profiles.get(id)!;
};

type Hover = { name: string; x: number; y: number; node: SunnahResearchNode | null; profile: SunnahNarrator | null; loading: boolean };

function Links({ label, total, names }: { label: string; total: number; names: string[] }) {
  if (!total) return null;
  return <p className="sunnah-narrator-hover-links"><span>{label}</span> <bdi dir="rtl" lang="ar">{names.join('، ')}</bdi></p>;
}

export function NarratorHover({ t }: { t: SunnahTranslate }) {
  const [hover, setHover] = useState<Hover | null>(null);
  const [window_, setWindow] = useState<{ id: string | null; name: string } | null>(null);
  const openTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const target = useRef<Element | null>(null);
  // Measured by a callback ref, so the card can be placed above the name when it would run off the bottom.
  const [height, setHeight] = useState(180);
  const measure = (element: HTMLDivElement | null) => { if (element && element.offsetHeight && element.offsetHeight !== height) setHeight(element.offsetHeight); };
  const clear = (timer: typeof openTimer) => { if (timer.current) clearTimeout(timer.current); timer.current = null; };

  useEffect(() => {
    const onOver = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      const element = event.target as Element;
      if (element.closest?.('[data-narrator-hover-card]')) { clear(closeTimer); return; }
      const name = element.closest?.('[data-narrator-name]');
      if (name === target.current) return;
      target.current = name ?? null;
      clear(openTimer);
      if (!name) { if (!closeTimer.current) closeTimer.current = setTimeout(() => { closeTimer.current = null; setHover(null); }, CLOSE_DELAY_MS); return; }
      clear(closeTimer);
      // Another name: the last card goes at once, the new one comes after the delay.
      setHover(null);
      openTimer.current = setTimeout(() => {
        if (!window.getSelection()?.isCollapsed) return;
        const text = name.textContent?.trim() ?? '';
        const research = Number(name.closest<HTMLElement>('[data-hadith-research]')?.dataset.hadithResearch);
        const bounds = name.getBoundingClientRect();
        const known = featureEnabled('narratorInfo');
        const base: Hover = { name: text, x: bounds.left + bounds.width / 2, y: bounds.bottom, node: null, profile: null, loading: known };
        setHover(base);
        if (!known) return;
        void (async () => {
          const node = Number.isInteger(research) && research > 0 ? isnadNodeFor(text, await chainOf(research)) : null;
          // The chain stores ids as numbers; the narrator lookup takes text.
          const profile = node?.rijal_id ? await profileOf(String(node.rijal_id)) : null;
          if (target.current === name) setHover({ ...base, node, profile, loading: false });
        })();
      }, HOVER_DELAY_MS);
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setHover(null); };
    document.addEventListener('pointerover', onOver);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerover', onOver); document.removeEventListener('keydown', onKey); clear(openTimer); clear(closeTimer); };
  }, []);

  const place = hover ? cardPosition(hover.x, hover.y, CARD_WIDTH, height, window.innerWidth, window.innerHeight) : null;
  const profile = hover?.profile;
  const death = profile ? profile.deathText || (profile.deathYear ? t('sunnahNarratorDeath', { year: profile.deathYear }) : '') : hover?.node?.death_ah ? t('sunnahNarratorDeath', { year: hover.node.death_ah }) : '';
  const linkNames = (links: SunnahNarrator['teachers'], total: number) => [...links.slice(0, SHOWN_LINKS).map(link => link.name), ...(total > SHOWN_LINKS ? [t('sunnahNarratorHoverMore', { count: total - SHOWN_LINKS })] : [])];

  return <>
    {hover && place && <div ref={measure} role="tooltip" data-narrator-hover-card className="sunnah-narrator-hover" style={{ left: place.left, top: place.top, width: CARD_WIDTH }}
      onPointerEnter={() => clear(closeTimer)}>
      {!featureEnabled('narratorInfo') ? <>
        <strong dir="rtl" lang="ar">{hover.name}</strong>
        <p className="text-muted" data-narrators-soon>{t('sunnahNarratorsSoon')}</p>
      </> : hover.loading ? <p role="status">{t('sunnahNarratorHoverLoading')}</p> : <>
        <strong dir="rtl" lang="ar">{profile?.name || hover.node?.resolved_name || hover.name}</strong>
        {profile ? <>
          {death && <p><span>{t('sunnahNarratorDied')}:</span> <bdi dir="auto">{death}</bdi></p>}
          <p><span>{t('sunnahNarratorTier')}:</span> {t(tierKeys[profile.tier] || 'sunnahTierUngraded')}{profile.tabaqah && <> · <bdi dir="rtl" lang="ar">{profile.tabaqah}</bdi></>}</p>
          <Links label={t('sunnahNarratorTeachers', { count: profile.teacherCount })} total={profile.teacherCount} names={linkNames(profile.teachers, profile.teacherCount)} />
          <Links label={t('sunnahNarratorStudents', { count: profile.studentCount })} total={profile.studentCount} names={linkNames(profile.students, profile.studentCount)} />
        </> : <>
          {death && <p><span>{t('sunnahNarratorDied')}:</span> <bdi dir="auto">{death}</bdi></p>}
          <p className="text-muted">{hover.node && (hover.node.candidate_count ?? 0) > 1 ? t('sunnahNarratorHoverCandidates', { count: hover.node.candidate_count! }) : t('sunnahNarratorHoverUnknown')}</p>
        </>}
        <button type="button" className="sunnah-button" data-narrator-view-more onClick={() => { setWindow({ id: profile?.id ?? null, name: hover.node?.resolved_name || hover.name }); setHover(null); }}>
          {profile ? t('sunnahNarratorViewMore') : t('sunnahNarratorFind')}
        </button>
      </>}
    </div>}
    {window_ && <NarratorWindow key={`${window_.id}:${window_.name}`} start={window_} t={t} onClose={() => setWindow(null)} />}
  </>;
}

/** The full narrator window: the profile card, or for an unidentified name a search the user picks from. */
function NarratorWindow({ start, t, onClose }: { start: { id: string | null; name: string }; t: SunnahTranslate; onClose: () => void }) {
  const [id, setId] = useState(start.id);
  const [found, setFound] = useState<{ id: string; name: string; detail?: string }[] | null>(null);
  const [hits, setHits] = useState<SunnahSearchHit[] | null>(null);
  useEffect(() => {
    if (id) return;
    let alive = true;
    void (window.electronAPI.sunnah.narratorSearch?.(start.name) ?? Promise.resolve(null)).then(result => { if (alive) setFound(result?.ok ? result.data ?? [] : []); }).catch(() => { if (alive) setFound([]); });
    return () => { alive = false; };
  }, [id, start.name]);
  const showHadiths = (narratorId: string) => { void (window.electronAPI.sunnah.search?.({ narratorId, limit: 50 }) ?? Promise.resolve(null)).then(result => setHits(result?.ok ? result.data : [])).catch(() => setHits([])); };
  return <Modal open onClose={onClose} title={t('sunnahNarratorWindow')} size="xl">
    <div className="sunnah-narrator-window" data-narrator-window>
      {id ? <SunnahNarratorCard key={id} id={id} t={t} onHadiths={narratorId => showHadiths(narratorId)} /> : <>
        <p className="text-muted">{t('sunnahNarratorFindHint')}</p>
        {found === null ? <p role="status">{t('sunnahNarratorHoverLoading')}</p> : found.length ? <ul className="sunnah-narrator-choices">{found.map(item => <li key={item.id}>
          <button type="button" className="sunnah-button" onClick={() => setId(item.id)}><bdi dir="rtl" lang="ar">{item.name}</bdi>{item.detail && <small dir="auto"> · {item.detail}</small>}</button>
        </li>)}</ul> : <p>{t('sunnahNarratorFindEmpty')}</p>}
      </>}
      {hits && <ol className="sunnah-narrator-hits">{hits.map(hit => <li key={hit.hadith.id}><span>{t(collectionKeys[hit.chapter.collection])} · {hit.hadith.number}</span> <bdi dir="rtl" lang="ar">{(hit.hadith.text.ar.matn || hit.hadith.text.ar.full || '').slice(0, 140)}</bdi></li>)}</ol>}
    </div>
  </Modal>;
}
