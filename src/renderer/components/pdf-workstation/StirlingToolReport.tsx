'use client';
import React from 'react';
import { CheckCircle2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import type { TranslationKey } from '../../translations';
import { formatBytes } from './StirlingToolWindow';

interface Facts {
  pages: number; bytes: number; version: string; title: string; author: string; subject: string; keywords: string; creator: string; producer: string; created: string | null; modified: string | null;
  sizes: { width: number; height: number; pages: number }[]; text: 'all' | 'some' | 'none'; chapters: number; pictures: number; fonts: string[]; notes: number; fields: number; signatures: number;
  attachments: number; scripts: number; encrypted: boolean; limits: string[];
}
interface Scripts { scripts: { where: string; code: string }[] }
interface Signature { signerName?: string; valid?: boolean; coversEntireDocument?: boolean; trustValid?: boolean; notExpired?: boolean; selfSigned?: boolean; signatureDate?: string; reason?: string; location?: string; issuerDN?: string; validUntil?: string; errorMessage?: string | null }

const isFacts = (value: unknown): value is Facts => Boolean(value && typeof value === 'object' && 'pages' in value && 'sizes' in value);
const isScripts = (value: unknown): value is Scripts => Boolean(value && typeof value === 'object' && Array.isArray((value as Scripts).scripts));
const isSignatures = (value: unknown): value is Signature[] => Array.isArray(value) && value.every(item => item && typeof item === 'object' && 'valid' in item);
export const isToolReport = (value: unknown) => isFacts(value) || isScripts(value) || isSignatures(value);

const LIMITS: Record<string, TranslationKey> = { print: 'pdfReportLimitPrint', copy: 'pdfReportLimitCopy', change: 'pdfReportLimitChange', comment: 'pdfReportLimitComment' };
const PLACES: Record<string, TranslationKey> = { open: 'pdfReportScriptOpen', document: 'pdfReportScriptDocument', page: 'pdfReportScriptPage', field: 'pdfReportScriptField', button: 'pdfReportScriptButton' };

function Rows({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="rounded-lg border border-border bg-canvas divide-y divide-border text-xs">
      {rows.map(([label, value]) => (
        <div key={label} className="flex gap-3 px-3 py-1.5">
          <dt className="w-32 shrink-0 text-text-muted">{label}</dt>
          <dd className="min-w-0 flex-1 font-medium break-words"><bdi>{value}</bdi></dd>
        </div>
      ))}
    </dl>
  );
}

/** What an information tool found, in words a reader understands. */
export function ToolReport({ report }: { report: unknown }) {
  const { t, lang } = useWorkspace();
  const date = (value?: string | null) => {
    const at = value ? new Date(value.replace(/ [A-Z]{2,5} (\d{4})$/u, ' $1')) : null;
    return at && !Number.isNaN(at.getTime()) ? new Intl.DateTimeFormat(lang === 'ar' ? 'ar-u-nu-latn-ca-gregory' : 'en', { dateStyle: 'medium', timeStyle: 'short' }).format(at) : value ?? '';
  };

  if (isScripts(report)) {
    if (!report.scripts.length) return <p className="flex items-center gap-2 text-xs"><ShieldCheck size={16} className="text-primary-text" />{t('pdfReportNoScripts')}</p>;
    return (
      <div className="space-y-2">
        <p className="flex items-center gap-2 text-xs"><ShieldAlert size={16} className="text-warning" />{t('pdfReportScriptsFound', { count: report.scripts.length })}</p>
        {report.scripts.map((script, index) => (
          <div key={index} className="rounded-lg border border-border bg-canvas p-2.5 space-y-1">
            <p className="text-[11px] font-semibold">{t(PLACES[script.where] ?? 'pdfReportScriptDocument')}</p>
            <pre dir="ltr" className="text-[11px] font-mono whitespace-pre-wrap break-all max-h-40 overflow-y-auto select-text">{script.code}</pre>
          </div>
        ))}
      </div>
    );
  }
  if (isSignatures(report)) {
    if (!report.length) return <p className="text-xs">{t('pdfReportNoSignatures')}</p>;
    return (
      <div className="space-y-2">
        {report.map((signature, index) => {
          const intact = signature.valid === true && signature.coversEntireDocument !== false;
          return (
            <div key={index} className="space-y-2">
              <p className="flex items-center gap-2 text-xs font-bold">{intact ? <CheckCircle2 size={16} className="text-primary-text" /> : <ShieldAlert size={16} className="text-danger" />}
                {t(intact ? 'pdfReportSignatureIntact' : signature.valid ? 'pdfReportSignatureAdded' : 'pdfReportSignatureBroken')}</p>
              <Rows rows={([
                [t('pdfReportSigner'), signature.signerName],
                [t('pdfReportSignedOn'), date(signature.signatureDate)],
                [t('stirlingOptSignReason'), signature.reason],
                [t('stirlingOptSignLocation'), signature.location],
                [t('pdfReportIdentity'), t(signature.selfSigned ? 'pdfReportSelfSigned' : signature.trustValid ? 'pdfReportTrusted' : 'pdfReportNotTrusted')],
                [t('pdfReportCertificate'), t(signature.notExpired === false ? 'pdfReportExpired' : 'pdfReportCurrent')],
              ] as [string, string | undefined][]).filter((row): row is [string, string] => Boolean(row[1]))} />
            </div>
          );
        })}
      </div>
    );
  }
  if (!isFacts(report)) return null;
  const millimetres = (points: number) => Math.round(points * 25.4 / 72);
  const count = (value: number) => value ? String(value) : t('pdfReportNone');
  const rows: [string, React.ReactNode][] = [
    [t('stirlingOptMetaTitle'), report.title], [t('stirlingOptMetaAuthor'), report.author], [t('stirlingOptMetaSubject'), report.subject], [t('stirlingOptMetaKeywords'), report.keywords],
    [t('pdfReportPages'), String(report.pages)], [t('pdfReportFileSize'), formatBytes(report.bytes, lang)],
    [t('pdfReportPageSize'), report.sizes.map(size => t('pdfReportPageSizeValue', { size: `${millimetres(size.width)} × ${millimetres(size.height)}`, pages: size.pages })).join(lang === 'ar' ? '، ' : ', ')],
    [t('pdfReportText'), t(report.text === 'all' ? 'pdfReportTextAll' : report.text === 'some' ? 'pdfReportTextSome' : 'pdfReportTextNone')],
    [t('pdfReportChapters'), count(report.chapters)], [t('pdfReportPictures'), count(report.pictures)], [t('pdfReportNotes'), count(report.notes)],
    ...(report.fields ? [[t('pdfReportFields'), String(report.fields)] as [string, string]] : []), ...(report.signatures ? [[t('pdfReportSignatures'), String(report.signatures)] as [string, string]] : []),
    [t('pdfReportProtection'), !report.encrypted ? t('pdfReportNotLocked') : report.limits.length ? report.limits.map(limit => t(LIMITS[limit] ?? 'pdfReportLocked')).join(lang === 'ar' ? '، ' : ', ') : t('pdfReportLocked')],
    ...(report.attachments ? [[t('pdfReportAttachments'), String(report.attachments)] as [string, string]] : []), ...(report.scripts ? [[t('pdfReportScripts'), String(report.scripts)] as [string, string]] : []),
    [t('stirlingOptMetaCreated'), date(report.created)], [t('stirlingOptMetaModified'), date(report.modified)], [t('stirlingOptMetaCreator'), report.creator], [t('stirlingOptMetaProducer'), report.producer],
    [t('pdfReportFonts'), report.fonts.join(', ')], [t('pdfReportVersion'), report.version],
  ];
  return <Rows rows={rows.filter(([, value]) => value)} />;
}
