'use client';
import { useCallback, useEffect, useState } from 'react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Button } from '../ui';
import { PendingLibraryNotice, useBackupError, useByteSize } from '../sync/CloudBackupPanel';
import { ADVANCED_USER_SETTING, SQL_CONSOLE_LIMITS, type SqlCell, type SqlQueryResult } from '../../../shared/catalog-export';
import type { DriveBackupError, DriveBackupResult, DriveBackupStatus, KeptDatabase, PendingDatabase } from '../../../shared/drive-backup';

/** The advanced-user option (KEY-64) and what it shows. */
export function AdvancedUserTools() {
  const { t } = useThemeLanguage();
  const [on, setOn] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);
  const [status, setStatus] = useState<DriveBackupStatus | null>(null);
  useEffect(() => {
    let alive = true;
    void window.electronAPI.settings.get(ADVANCED_USER_SETTING, false).then(value => { if (alive) setOn(value === true); }, () => { if (alive) { setOn(false); setFailed(true); } });
    void window.electronAPI.driveBackup.status('google').then(result => { if (alive && result.ok) setStatus(result.data); }, () => {});
    return () => { alive = false; };
  }, []);
  const toggle = async (next: boolean) => {
    setFailed(false);
    try { if (await window.electronAPI.settings.set(ADVANCED_USER_SETTING, next) !== true) throw new Error(); setOn(next); }
    catch { setFailed(true); }
  };
  const prepared = useCallback(() => { void window.electronAPI.driveBackup.status('google').then(result => { if (result.ok) setStatus(result.data); }); }, []);
  return <div className="space-y-6">
    {status && <PendingLibraryNotice status={status} onStatus={setStatus} />}
    <section className="space-y-2 rounded-xl border border-subtle p-4">
      <label className="flex items-center gap-3 font-semibold leading-loose"><input data-advanced-user type="checkbox" checked={on === true} disabled={on === null} onChange={event => void toggle(event.target.checked)} />{t('advancedUser')}</label>
      <p className="text-sm leading-loose text-muted">{t('advancedUserHint')}</p>
      {failed && <p role="alert">{t('studyActionFailed')}</p>}
    </section>
    {on && <><SqlConsole /><ResetLibrary onPrepared={prepared} /><KeptLibraries onPrepared={prepared} /></>}
  </div>;
}

function SqlConsole() {
  const { t, lang } = useThemeLanguage();
  const [sql, setSql] = useState('SELECT name, type FROM sqlite_master ORDER BY name');
  const [result, setResult] = useState<SqlQueryResult | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (busy) return;
    setBusy(true); setResult(null);
    try { setResult(await window.electronAPI.advanced.query(sql)); }
    catch { setResult({ ok: false, error: 'failed' }); }
    finally { setBusy(false); }
  };
  const number = (value: number) => new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-US').format(value);
  const show = (cell: SqlCell) => cell === null ? <span className="text-muted">NULL</span> : typeof cell === 'object' ? <span className="text-muted">{t('advancedSqlBlob').replace('{bytes}', number(cell.blob))}</span> : String(cell);
  return <section data-sql-console className="min-w-0 space-y-3">
    <h3 className="font-semibold leading-loose">{t('advancedSql')}</h3>
    <p className="text-sm leading-loose text-muted">{t('advancedSqlHint')} {t('advancedSqlPrivacy')}</p>
    <label className="block space-y-1"><span className="text-xs font-semibold">{t('advancedSqlLabel')}</span>
      <textarea data-sql-input dir="ltr" rows={4} maxLength={SQL_CONSOLE_LIMITS.sql} spellCheck={false} value={sql} onChange={event => setSql(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void run(); } }} className="w-full rounded-lg border border-subtle bg-canvas p-2 font-mono text-xs leading-relaxed" /></label>
    <div className="flex flex-wrap gap-3">
      <Button data-sql-run loading={busy} onClick={() => void run()}>{t('advancedSqlRun')}</Button>
      {busy && <Button data-sql-stop variant="secondary" onClick={() => void window.electronAPI.advanced.cancelQuery()}>{t('advancedSqlStop')}</Button>}
    </div>
    {result?.ok === false && <div role="alert" data-sql-error={result.error} className="space-y-1 text-sm"><p>{t(`advancedSqlError_${result.error}`)}</p>{result.message && <pre dir="ltr" className="whitespace-pre-wrap break-words text-start text-xs">{result.message}</pre>}</div>}
    {result?.ok && <div data-sql-result={result.rows.length} className="min-w-0 space-y-2">
      <p role="status" className="text-xs leading-loose text-muted">{t('advancedSqlRows').replace('{rows}', number(result.rows.length)).replace('{ms}', number(result.ms))}{result.more && <> · {t('advancedSqlMore')}</>}</p>
      {result.rows.length ? <div dir="ltr" tabIndex={0} role="region" aria-label={t('advancedSql')} className="max-h-96 overflow-auto overscroll-contain rounded-lg border border-subtle">
        <table className="text-start text-xs leading-loose"><thead><tr>{result.columns.map((column, index) => <th key={index} scope="col" className="sticky top-0 bg-surface px-2 text-start font-mono">{column}</th>)}</tr></thead>
          <tbody>{result.rows.map((row, index) => <tr key={index} className="border-t border-subtle">{row.map((cell, at) => <td key={at} dir="auto" className="max-w-80 whitespace-pre-wrap break-words px-2 align-top">{show(cell)}</td>)}</tr>)}</tbody></table>
      </div> : <p>{t('advancedSqlNoRows')}</p>}
    </div>}
  </section>;
}

function usePrepare(onPrepared: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<DriveBackupError | null>(null);
  const prepare = async (call: () => Promise<DriveBackupResult<PendingDatabase>>) => {
    setBusy(true); setError(null);
    try { const result = await call(); if (result.ok === false) setError(result.error); else onPrepared(); return result.ok; }
    catch { setError('storage'); return false; }
    finally { setBusy(false); }
  };
  return { busy, error, prepare };
}

function ResetLibrary({ onPrepared }: { onPrepared: () => void }) {
  const { t, lang } = useThemeLanguage();
  const [phrase, setPhrase] = useState('');
  const words = useBackupError();
  const { busy, error, prepare } = usePrepare(onPrepared);
  return <section className="space-y-3">
    <h3 className="font-semibold leading-loose">{t('advancedReset')}</h3>
    <p className="text-sm leading-loose text-muted">{t('advancedResetHint')}</p>
    <label className="block space-y-1"><span className="text-xs font-semibold">{t('advancedResetType').replace('{phrase}', t('advancedResetPhrase'))}</span><input data-reset-phrase type="text" dir="auto" autoComplete="off" value={phrase} onChange={event => setPhrase(event.target.value)} className="w-full rounded-lg border border-subtle bg-canvas p-2 text-sm" /></label>
    <Button data-reset-prepare variant="danger" loading={busy} disabled={phrase.trim() !== t('advancedResetPhrase')} onClick={() => void prepare(() => window.electronAPI.advanced.prepareReset(phrase, lang)).then(ok => { if (ok) setPhrase(''); })}>{t('advancedResetPrepare')}</Button>
    {error && <p role="alert">{words(error)}</p>}
  </section>;
}

function KeptLibraries({ onPrepared }: { onPrepared: () => void }) {
  const { t, lang } = useThemeLanguage();
  const size = useByteSize();
  const [kept, setKept] = useState<KeptDatabase[] | null>(null);
  const words = useBackupError();
  const { busy, error, prepare } = usePrepare(onPrepared);
  useEffect(() => {
    let alive = true;
    void window.electronAPI.advanced.keptLibraries().then(value => { if (alive) setKept(value); }, () => { if (alive) setKept([]); });
    return () => { alive = false; };
  }, []);
  return <section className="space-y-3">
    <h3 className="font-semibold leading-loose">{t('advancedKept')}</h3>
    <p className="text-sm leading-loose text-muted">{t('advancedKeptHint')}</p>
    {kept && !kept.length && <p className="text-sm">{t('advancedKeptEmpty')}</p>}
    {!!kept?.length && <ul className="divide-y divide-subtle">{kept.map(item => <li key={item.name} data-kept-library={item.name} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm leading-loose">
      <span>{new Date(item.at).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' })} · {t(item.reason === 'reset' ? 'advancedKeptReset' : 'advancedKeptRestore')} · {size(item.bytes)}</span>
      <Button data-put-back size="sm" variant="secondary" disabled={busy} onClick={() => void prepare(() => window.electronAPI.advanced.preparePutBack(item.name))}>{t('advancedPutBack')}</Button>
    </li>)}</ul>}
    {error && <p role="alert">{words(error)}</p>}
  </section>;
}
