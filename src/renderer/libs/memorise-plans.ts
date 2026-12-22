'use client';

import { useEffect, useState } from 'react';
import { MEMORISE_PLANS_SETTING, afterSession, readPlans, type MemorisePlan, type MemoriseSource, type MemoriseTask } from '../../shared/memorise-plan';
import type { MemoriseLine } from '../../shared/memorise';
import { featureEnabled } from '../../shared/feature-flags';
import { SURAH_NAMES_AR, SURAH_NAMES_EN } from '../../shared/quran-wird';
import { poetryDisplayText } from '../../shared/poetry';
import type { SunnahCollectionId } from '../../shared/types/sunnah';
import { buildPoetryRows } from '../components/poetry/poetry-layout';
import { splitSunnahPassage } from './sunnah/text';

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
  /** Where the text is, so that a plan can read it again on another day. */
  source?: MemoriseSource;
  /** A session of a plan (KEY-532): the steps are led, and the result is kept. */
  session?: { planId: string; index: number; kind: MemoriseTask['kind']; weak: number[] };
}

export const MEMORISE_EVENT = 'baglib:memorise';

export function openMemorise(text: MemoriseText): void {
  window.dispatchEvent(new CustomEvent<MemoriseText>(MEMORISE_EVENT, { detail: text }));
}

/** The memorising plans (KEY-532), in step in every tab. */
export const MEMORISE_PLANS_CHANGED = 'baglib:memorise-plans-changed';

/**
 * KEY-775: the plans shown to the user. Quran plans are hidden while Quran memorisation is off; they stay stored, and
 * `changePlans` still reads and writes every plan.
 */
export const shownPlans = (plans: MemorisePlan[]): MemorisePlan[] => featureEnabled('quranMemorisation') ? plans : plans.filter(plan => plan.source.kind !== 'quran');

export const loadPlans = async (): Promise<MemorisePlan[]> => readPlans(await window.electronAPI?.settings?.get(MEMORISE_PLANS_SETTING));
/** Reads what is kept before it changes it, so two windows do not undo each other. */
export async function changePlans(change: (plans: MemorisePlan[]) => MemorisePlan[]): Promise<void> {
  await window.electronAPI.settings.set(MEMORISE_PLANS_SETTING, change(await loadPlans()));
  window.dispatchEvent(new Event(MEMORISE_PLANS_CHANGED));
}
export const saveSession = (planId: string, index: number, result: { seen: number; words: number; weak: number[] }, today: string): Promise<void> => changePlans(plans => plans.map(plan => plan.id !== planId ? plan
  : { ...plan, portions: plan.portions.map((portion, i) => i === index ? afterSession(portion, result, today) : portion) }));

export function useMemorisePlans(): MemorisePlan[] {
  const [plans, setPlans] = useState<MemorisePlan[]>([]);
  useEffect(() => {
    let alive = true;
    const load = () => void loadPlans().then(value => { if (alive) setPlans(shownPlans(value)); }, () => {});
    load();
    window.addEventListener(MEMORISE_PLANS_CHANGED, load);
    return () => { alive = false; window.removeEventListener(MEMORISE_PLANS_CHANGED, load); };
  }, []);
  return plans;
}

export async function quranLines(script: string, surah: number, from: number, to: number): Promise<MemoriseLine[]> {
  const lines: MemoriseLine[] = [];
  for (let at: number | null = from; at !== null && at <= to;) {
    const result = await window.electronAPI.quran.read({ script, surah, from: at });
    if (!result.ok) throw new Error(result.error);
    for (const ayah of result.data.ayahs) if (ayah.number >= at && ayah.number <= to) lines.push({ number: ayah.number, halves: [ayah.words.filter(word => !word.marker).map(word => word.text).join(' ')] });
    at = result.data.next !== null && result.data.next > at ? result.data.next : null;
  }
  return lines;
}

/** The text a plan is about, read anew from its source. */
export async function planText(source: MemoriseSource, title: string, language: string): Promise<Omit<MemoriseText, 'from' | 'to'>> {
  if (source.kind === 'quran') {
    const catalog = await window.electronAPI.quran.readerCatalog();
    const script = catalog.ok ? catalog.data.sources.find(item => item.kind === 'script' && item.profile === 'hafs') : undefined;
    if (!script) throw new Error('missing-source');
    const first = await window.electronAPI.quran.read({ script: script.id, surah: source.surah, from: 1 });
    if (!first.ok) throw new Error(first.error);
    return { source, title: (language === 'ar' ? SURAH_NAMES_AR : SURAH_NAMES_EN)[source.surah - 1] ?? title, dir: 'rtl', lang: 'ar', total: first.data.surahs.find(item => item.number === source.surah)?.count ?? 1, load: (from, to) => quranLines(script.id, source.surah, from, to) };
  }
  if (source.kind === 'poem') {
    const result = await window.electronAPI.poetry.detail(source.id);
    if (!result.ok || !result.data) throw new Error('missing-source');
    const poem = result.data, verses: unknown = JSON.parse(poem.verses_json);
    if (!Array.isArray(verses)) throw new Error('missing-source');
    const rows = buildPoetryRows(verses as string[], poem.language === 'ar' && poem.layout_type === 'bayt');
    return { source, title: [poem.title, poem.poet_name].filter(Boolean).join(' — '), dir: poem.language === 'ar' ? 'rtl' : 'ltr', lang: poem.language, fontFamily: `"Baglib Poetry ${poem.language === 'ar' ? 'Amiri' : 'EB Garamond'}", serif`, total: rows.length,
      load: (from, to) => rows.slice(from - 1, to).filter(row => row.sadr.trim() || row.ajuz?.trim()).map(row => ({ halves: [row.sadr, ...(row.ajuz === null ? [] : [row.ajuz])].map(half => poetryDisplayText(half, true)) })) };
  }
  const [, collection, chapter, ...rest] = source.target.split(':');
  const result = await window.electronAPI.sunnah.chapter(collection as SunnahCollectionId, Number(chapter));
  const hadith = result.ok ? result.data.hadiths.find(item => item.id === rest.join(':')) : undefined;
  if (!hadith) throw new Error('missing-source');
  const lang = hadith.text.ar.full || hadith.text.ar.matn ? 'ar' : 'en';
  return { source, title, dir: lang === 'ar' ? 'rtl' : 'ltr', lang, total: 1, load: () => hadithLines(hadith.text[lang]) };
}

/** The matn alone when the source tells it from its chain; otherwise the text as it stands. */
export function hadithLines(passage: Parameters<typeof splitSunnahPassage>[0]): MemoriseLine[] {
  return (passage.matn && passage.isnad ? passage.matn : splitSunnahPassage(passage).matn || passage.full).split(/\n+/u).filter(line => line.trim()).map(line => ({ halves: [line] }));
}

export async function taskText(task: MemoriseTask, language: string): Promise<MemoriseText> {
  const text = await planText(task.plan.source, task.plan.title, language);
  return { ...text, from: task.portion.from, to: task.portion.to, session: { planId: task.plan.id, index: task.index, kind: task.kind, weak: task.portion.weak } };
}
