'use client';

import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { SunnahGradingJudgment, SunnahMergedResearch } from '../../../shared/types/sunnah';
import type { TranslationKey } from '../../translations';
import type { SunnahTranslate } from './SunnahChapterView';

const scopeKeys: Record<string, TranslationKey> = { hadith: 'sunnahScopeHadith', isnad: 'sunnahScopeIsnad', transmission_attribution: 'sunnahScopeTransmission', mixed_isnad_and_attribution: 'sunnahScopeMixed' };
const partKeys: Record<string, TranslationKey> = { opening_report_of_row: 'sunnahPartOpening', report_inside_row: 'sunnahPartInner', source_record_longer_than_row: 'sunnahPartLonger', cited_report_not_chain_specific: 'sunnahPartCited' };

function Grader({ judgment, t }: { judgment: SunnahGradingJudgment; t: SunnahTranslate }) {
  if (!judgment.graderRaw) {
    return <strong className="font-normal text-muted">{t(judgment.graderRole === 'edition_note' ? 'sunnahGraderEditionNote' : 'sunnahGraderUnattributed')}</strong>;
  }
  if (judgment.graderAr) return <strong className="font-medium text-main" dir="rtl" lang="ar">{judgment.graderAr}</strong>;
  return <span className="inline-flex flex-wrap items-baseline gap-1.5"><strong className="font-medium text-main" dir="ltr" lang="en">{judgment.graderRaw}</strong><small className="text-xs text-muted">{t('sunnahGraderUnverifiedName')}</small></span>;
}

function Judgment({ judgment, names, t }: { judgment: SunnahGradingJudgment; names: Map<string, string>; t: SunnahTranslate }) {
  const unresolved = judgment.gradeArStatus === 'unresolved' || judgment.reviewStatus === 'needs_review';
  const showNonDefaultScope = judgment.scope !== 'hadith';
  const showPart = Boolean(partKeys[judgment.assessedPart]);
  const showSameLabel = judgment.sameLabelAs.length > 0;
  const hasAlertMeta = showNonDefaultScope || unresolved || showPart || showSameLabel;

  return (
    <li className="sunnah-judgment" data-origin={judgment.origin}>
      <div className="sunnah-judgment-row">
        <div className="min-w-0">
          <Grader judgment={judgment} t={t} />
        </div>
        <p className="sunnah-judgment-grade shrink-0">
          {judgment.gradeAr ? <span dir="rtl" lang="ar">{judgment.gradeAr}</span> : <span dir="auto">{judgment.gradeRaw}</span>}
        </p>
      </div>
      {hasAlertMeta && (
        <div className="sunnah-judgment-meta">
          {showNonDefaultScope && <span>{t(scopeKeys[judgment.scope] ?? 'sunnahScopeUnresolved')}</span>}
          {unresolved && <span className="is-unresolved">{t('sunnahGradeUnreviewed')}</span>}
          {showPart && <span>{t(partKeys[judgment.assessedPart])}</span>}
          {showSameLabel && <span>{t('sunnahGradeSameLabel', { names: judgment.sameLabelAs.map(name => names.get(name) ?? name).join('، ') })}</span>}
        </div>
      )}
    </li>
  );
}

/** Al-Albani's rulings come first (the user's choice, KEY-334); everything else keeps the corpus order. */
const isAlbani = (judgment: SunnahMergedResearch['judgments'][number]) => judgment.graderAr.trim() === 'الألباني' || /alban[iy]/iu.test(judgment.graderRaw);
export function orderJudgments(judgments: SunnahMergedResearch['judgments']) {
  return [...judgments.filter(isAlbani), ...judgments.filter(judgment => !isAlbani(judgment))];
}

export function SunnahGradingList({ data, t }: { data: SunnahMergedResearch; t: SunnahTranslate }) {
  const names = new Map(data.judgments.map(item => [item.graderRaw, item.graderAr || item.graderRaw]));
  const judgments = orderJudgments(data.judgments);
  return (
    <div>
      <h4 className="text-sm font-semibold text-main">{t('sunnahScholarsHeading')}</h4>
      <p className="mt-0.5 mb-2 text-xs text-muted">{data.opposed || data.wordingDiffers ? t('sunnahScholarsDiffersSub') : t('sunnahScholarsSub')}</p>
      {data.opposed ? <p className="sunnah-grading-flag is-opposed" role="note">{t('sunnahGradingOpposed')}</p> : data.wordingDiffers && <p className="sunnah-grading-flag" role="note">{t('sunnahGradingDiffers')}</p>}
      {judgments.length ? (
        <>
          <ol className="sunnah-judgments">
            {judgments.map(judgment => <Judgment key={judgment.id} judgment={judgment} names={names} t={t} />)}
          </ol>
          <details className="sunnah-rulings-origin mt-3 text-xs text-muted">
            <summary className="cursor-pointer py-1 hover:text-main">{t('sunnahRulingsOrigin')}</summary>
            <div className="mt-2 space-y-3 border-t border-subtle pt-2">
              {judgments.map(judgment => (
                <div key={judgment.id} className="space-y-1">
                  <div className="font-medium text-main">
                    {judgment.graderAr || judgment.graderRaw || t('sunnahGraderUnattributed')}
                    {' · '}
                    <span dir="auto">{judgment.gradeRaw}{judgment.gradeAlt && <> · {judgment.gradeAlt}</>}</span>
                  </div>
                  <div className="flex flex-wrap gap-x-2 text-muted">
                    <span>{t(scopeKeys[judgment.scope] ?? 'sunnahScopeUnresolved')}</span>
                    {judgment.gradeArStatus === 'glossary' && <span>· {t('sunnahGradeGlossary')}</span>}
                    {judgment.gradeArStatus === 'source_arabic' && <span>· {t('sunnahGradeSourceArabic')}</span>}
                  </div>
                  <div dir="ltr" className="text-[11px] text-muted break-all">
                    {[judgment.dataset, judgment.config, judgment.fieldPath, ...judgment.lineage].filter(Boolean).join(' · ')}
                  </div>
                  {judgment.note && <p dir="auto" lang="ar" className="text-muted">{judgment.note}</p>}
                </div>
              ))}
            </div>
          </details>
        </>
      ) : (
        <p className="sunnah-research-empty">{t('sunnahGradingEmpty')}</p>
      )}
    </div>
  );
}

function rulingsProviderName(data: SunnahMergedResearch): string {
  const joined = [
    ...data.datasets,
    ...data.judgments.map(j => `${j.dataset} ${j.origin}`),
  ].join(' ').toLowerCase();
  if (joined.includes('quranlab')) return 'QuranLab';
  if (joined.includes('fawazahmed0')) return 'fawazahmed0 Hadith API';
  const firstDataset = data.judgments.find(j => j.dataset)?.dataset;
  return firstDataset || 'QuranLab';
}

export function formatSunnahSourcesDetails(data: SunnahMergedResearch, t: SunnahTranslate): string {
  const lines: string[] = [t('sunnahSourcesHeading')];
  if (data.datasets.length) lines.push(`Datasets: ${data.datasets.join(', ')}`);
  for (const item of data.fieldSources) {
    lines.push(`${item.dataset || item.source} (${item.record} · ${item.transformation}): ${item.fields.join(', ')}`);
  }
  if (data.missingFields.length) {
    lines.push(`${t('sunnahMissingFields')}: ${data.missingFields.join(', ')}`);
  }
  for (const variant of data.variants) {
    lines.push(`Variant (${variant.sourceKey}): ${variant.attribution} [${variant.license}]`);
  }
  for (const exp of data.explanations) {
    lines.push(`Explanation (${exp.title}): ${exp.citation} — ${exp.attribution}`);
  }
  return lines.join('\n');
}

export function SunnahSourcesList({ data, hasCommentary, t }: { data: SunnahMergedResearch; hasCommentary?: boolean; t: SunnahTranslate }) {
  const [copied, setCopied] = useState(false);
  const hasUnresolved = data.fieldSources.some(item => item.unresolved);
  const commentaryLinked = hasCommentary ?? (data.explanations.length > 0 || data.fieldSources.some(item => item.fields.some(f => /tafseel|comment/iu.test(f))));

  const copyDetails = async () => {
    try {
      await navigator.clipboard.writeText(formatSunnahSourcesDetails(data, t));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="sunnah-sources space-y-3" data-sunnah-sources-plain>
      <h4 className="text-sm font-semibold text-main">{t('sunnahSourcesHeading')}</h4>
      <dl className="divide-y divide-subtle border-y border-subtle">
        <div className="py-2.5 space-y-0.5">
          <dt className="text-xs font-semibold text-main">{t('sunnahSourceTextHeading')}</dt>
          <dd className="text-xs text-muted">{t('sunnahSourceTextProvider')}</dd>
          <dd className="text-[11px] text-muted">{t('sunnahSourceTextNote')}</dd>
          {hasUnresolved && <dd className="text-[11px] is-unresolved">{t('sunnahUpstreamUnresolved')}</dd>}
        </div>
        <div className="py-2.5 space-y-0.5">
          <dt className="text-xs font-semibold text-main">{t('sunnahSourceCommentaryHeading')}</dt>
          <dd className="text-xs text-muted">{t('sunnahSourceCommentaryProvider')}</dd>
          {!commentaryLinked && <dd className="text-[11px] text-muted">{t('sunnahSourceCommentaryNone')}</dd>}
        </div>
        <div className="py-2.5 space-y-0.5">
          <dt className="text-xs font-semibold text-main">{t('sunnahSourceRulingsHeading')}</dt>
          <dd className="text-xs text-muted">{rulingsProviderName(data)}</dd>
          <dd className="text-[11px] text-muted">{data.judgments.length > 0 ? t('sunnahSourceRulingsNote') : t('sunnahSourceRulingsNone')}</dd>
        </div>
        <div className="py-2.5 space-y-0.5">
          <dt className="text-xs font-semibold text-main">{t('sunnahSourceSimilarHeading')}</dt>
          <dd className="text-xs text-muted">Itqan</dd>
          <dd className="text-[11px] text-muted">{t('sunnahSourceSimilarNote')}</dd>
        </div>
      </dl>
      {data.explanations.length > 0 && (
        <section className="space-y-2 pt-1">
          <h4 className="text-xs font-semibold text-main">{t('sunnahExplanation')}</h4>
          {data.explanations.map(item => (
            <div key={`${item.sourceKey}:${item.language}`} className="sunnah-source-text">
              <strong dir="auto" lang={item.language}>{item.title}</strong>
              <p dir="auto" lang={item.language}>{item.explanation}</p>
              <small dir="auto">{item.citation}</small>
              <small dir="ltr">{item.attribution}</small>
            </div>
          ))}
        </section>
      )}
      {data.variants.length > 0 && (
        <section className="space-y-2 pt-1">
          <h4 className="text-xs font-semibold text-main">{t('sunnahVariantEnglish')}</h4>
          {data.variants.map(item => (
            <div key={item.sourceKey} className="sunnah-source-text">
              <p dir="ltr" lang="en">{item.text}</p>
              <small dir="ltr">{item.attribution}</small>
              {item.license && <small dir="ltr">{item.license}</small>}
            </div>
          ))}
        </section>
      )}
      <div>
        <button
          type="button"
          data-sunnah-copy-sources
          onClick={() => void copyDetails()}
          className="inline-flex items-center gap-2 rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs font-medium text-main hover:bg-surface-raised"
        >
          {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          <span>{t(copied ? 'sunnahDetailsCopied' : 'sunnahCopyAllDetails')}</span>
        </button>
      </div>
    </div>
  );
}
