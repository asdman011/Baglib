'use client';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlertTriangle, BookOpen, BookPlus, CheckCircle2, ExternalLink, FileText, FolderOpen, LayoutGrid, RotateCcw, Save, Search, Upload, X } from 'lucide-react';
import { Button } from '../ui/Button';
import { Layer } from '../ui/Layer';
import { Modal } from '../ui/Modal';
import { useWorkspace } from '../context/WorkspaceContext';
import type { PdfToolResult } from '../../../shared/types/pdf-editor';
import { STIRLING_INTERACTIVE_ENDPOINTS } from '../../../shared/stirling-contract';
import { resolveDroppedFilePath } from '../../utils/file-path-helper';
import { StirlingToolOptionsForm } from './StirlingToolOptionsForm';
import { ToolReport, isToolReport } from './StirlingToolReport';
import { pdfNotice, pdfToolErrorKey } from './pdf-reasons';
import { ADDITIONAL_FILES, TOOLS_WITHOUT_INPUT_FILE, TOOL_INPUT_TYPES, buildHubPipelineConfig, defaultToolValues, invalidToolOption, missingToolOption, type ToolOptionValues } from './stirling-tool-options';

export interface ToolWindowTool {
  id: string;
  endpoint: string;
  icon: React.ComponentType<{ className?: string; size?: number }>;
  pipelineSteps?: { operation: string; parameters: Record<string, unknown> }[];
}

interface Props {
  tool: ToolWindowTool;
  name: string;
  englishName: string;
  description: string;
  /** The book open in the reader, chosen for the person already. */
  initialBookId?: string;
  onClose: () => void;
  onFinished?: () => void;
  /** Opens a library file in the reader. Missing where the window already belongs to the reader. */
  onOpenInReader?: (filePath: string) => void;
  /** PDF-12: opens an interactive tool directly in the open reader beside the book. */
  onOpenInThisReader?: (toolId: string, filePath?: string) => void;
}

const PDF_ONLY = ['pdf'];
const fileName = (file: string) => file.split(/[/\\]/u).pop() ?? file;

export function formatBytes(bytes: number, lang: 'ar' | 'en'): string {
  const unit = bytes >= 1024 * 1024 ? 'megabyte' : bytes >= 1024 ? 'kilobyte' : 'byte';
  const value = bytes / (unit === 'megabyte' ? 1024 * 1024 : unit === 'kilobyte' ? 1024 : 1);
  return new Intl.NumberFormat(lang === 'ar' ? 'ar-u-nu-latn' : 'en', { style: 'unit', unit, unitDisplay: 'short', maximumFractionDigits: value < 10 && unit !== 'byte' ? 1 : 0 }).format(value);
}

export function StirlingToolWindow({ tool, name, englishName, description, initialBookId, onClose, onFinished, onOpenInReader, onOpenInThisReader }: Props) {
  const { t, lang, dir, books, theme } = useWorkspace();
  const isDark = theme === 'dark';
  const needsFile = !TOOLS_WITHOUT_INPUT_FILE.has(tool.id);
  const interactive = STIRLING_INTERACTIVE_ENDPOINTS.has(tool.endpoint);
  const types = TOOL_INPUT_TYPES[tool.id] ?? PDF_ONLY;
  const library = useMemo(() => books.filter(book => book.filePath && types.includes(book.filePath.split('.').pop()?.toLowerCase() ?? '')), [books, types]);
  const [chosen, setChosen] = useState<{ path: string; title: string } | null>(() => {
    const open = initialBookId ? library.find(book => book.id === initialBookId) : undefined;
    return open?.filePath ? { path: open.filePath, title: open.title } : null;
  });
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState('');
  const [values, setValues] = useState<ToolOptionValues>(() => defaultToolValues(tool.id, lang));
  const [running, setRunning] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [result, setResult] = useState<(PdfToolResult & { report?: unknown }) | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [addedPath, setAddedPath] = useState('');
  const [dragging, setDragging] = useState(false);
  const searchId = useId();
  const outcome = useRef<HTMLDivElement>(null);
  const missing = missingToolOption(tool.id, values), invalid = invalidToolOption(tool.id, values);

  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(() => setSeconds(value => value + 1), 1000);
    return () => clearInterval(timer);
  }, [running]);
  useEffect(() => { if (result || error) outcome.current?.scrollIntoView({ block: 'nearest' }); }, [result, error]);

  // Editing starts from what the file already says, so nothing is lost by saving.
  useEffect(() => {
    if (tool.id !== 'edit-metadata' || !chosen) return undefined;
    let current = true;
    void (async () => {
      const editor = window.electronAPI?.pdfEditor;
      const facts = await editor?.executePipeline?.({ filePaths: [chosen.path], pipelineConfig: { name: englishName, singleTool: true, pipeline: [{ operation: '/api/v1/analysis/document-properties', parameters: {} }] } });
      const read = facts?.ok === true ? await editor?.toolResult?.({ path: facts.data.outputPath, action: 'read' }) : undefined;
      if (!current || read?.ok !== true || !read.data.text) return;
      const found = JSON.parse(read.data.text) as Record<string, string | null>;
      const date = (value: string | null) => { const at = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}:\d{2}))?/u.exec(value ?? ''); return at ? `${at[1]}/${at[2]}/${at[3]} ${at[4] ?? '00:00'}:00` : ''; };
      const text = Object.fromEntries(['title', 'author', 'subject', 'keywords', 'creator', 'producer'].map(name => [name, found[name] ?? '']));
      setValues(previous => ({ ...previous, ...text, creationDate: date(found.created), modificationDate: date(found.modified) }));
    })().catch(() => {});
    return () => { current = false; };
  }, [tool.id, chosen, englishName]);

  const matches = useMemo(() => {
    const plain = (value: string) => value.normalize('NFKD').replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/gu, '').replace(/[أإآٱ]/gu, 'ا').replace(/ى/gu, 'ي').toLowerCase();
    const words = plain(query).split(/\s+/u).filter(Boolean);
    return library.filter(book => words.every(word => plain(`${book.title} ${book.author ?? ''}`).includes(word))).slice(0, 60);
  }, [library, query]);

  const clearOutcome = () => { setResult(null); setError(''); setNote(''); setAddedPath(''); };
  const choose = (path: string, title: string) => { setChosen({ path, title }); setPicking(false); setQuery(''); clearOutcome(); };
  const browse = async () => {
    const picked = await window.electronAPI?.pdfEditor?.chooseToolFiles?.(types, false).catch(() => null);
    if (picked?.ok === true && picked.data[0]) choose(picked.data[0], fileName(picked.data[0]));
  };
  const drop = async (event: React.DragEvent) => {
    event.preventDefault();
    // The Hub renders inside the library, whose own drop handler would import this file.
    event.stopPropagation();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (!file) return;
    if (!types.includes(file.name.split('.').pop()?.toLowerCase() ?? '')) { setError(t('pdfToolWrongFileType', { types: types.join(', ') })); return; }
    choose(await resolveDroppedFilePath(file), file.name);
  };

  const run = async () => {
    const editor = window.electronAPI?.pdfEditor;
    if (!editor?.executePipeline || needsFile && !chosen) return;
    clearOutcome();
    setSeconds(0);
    setRunning(true);
    try {
      const answer = await editor.executePipeline({
        filePaths: needsFile ? [chosen!.path, ...((values[ADDITIONAL_FILES] as string[] | undefined) ?? [])] : [],
        pipelineConfig: { ...buildHubPipelineConfig(tool, englishName, values), label: name, language: lang, ...(chosen ? { book: chosen.title.replace(/\.[a-z]{2,5}$/iu, '') } : {}) },
      });
      if (answer.ok) {
        const report = answer.data.format === 'json' ? await editor.toolResult?.({ path: answer.data.outputPath, action: 'read' }) : undefined;
        const read = report?.ok === true && report.data.text !== undefined ? JSON.parse(report.data.text) as unknown : undefined;
        setResult({ ...answer.data, ...(isToolReport(read) ? { report: read } : {}) });
        onFinished?.();
      } else setError(t(pdfToolErrorKey(answer.error, tool.id)));
    } catch { setError(t(pdfToolErrorKey(undefined, tool.id))); } finally { setRunning(false); }
  };

  const act = async (action: 'save' | 'open' | 'reveal' | 'add') => {
    if (!result) return;
    setNote('');
    const answer = await window.electronAPI?.pdfEditor?.toolResult?.({ path: result.outputPath, action, ...(action === 'add' ? { title: result.name.replace(/\.pdf$/iu, '') } : {}) }).catch(() => null);
    if (answer?.ok !== true) { setNote(t(action === 'save' ? 'pdfResultNotSaved' : 'pdfResultActionFailed')); return; }
    if (action === 'save' && answer.data.saved) setNote(t('pdfResultSaved', { name: fileName(answer.data.path ?? '') }));
    if (action === 'add' && answer.data.path) { setAddedPath(answer.data.path); setNote(t('pdfResultAdded')); onFinished?.(); }
  };

  const surface = isDark ? 'bg-canvas border-border text-white' : 'bg-white border-border text-text';
  const blocked = running || needsFile && !chosen || !interactive && (Boolean(missing) || Boolean(invalid));
  // PDF-18: format validation messages stand right under their field, so only missing-file/required hints sit in the footer.
  const why = needsFile && !chosen ? t('pdfToolChooseFirst') : interactive ? '' : missing ? t('stirlingOptRequired', { name: t(missing.label) }) : '';
  const shrunk = result?.sourceBytes && tool.id === 'compress-pdf' ? Math.round((1 - result.bytes / result.sourceBytes) * 100) : 0;
  const unsure = result?.notice === 'words-unsure' || result?.notice === 'words-left';

  return (
    <Layer><div data-stirling-tool-modal className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <Modal asChild open onClose={() => { if (!running) onClose(); }} label={name}><div dir={dir} className={`w-full max-w-xl max-h-[92vh] rounded-2xl border shadow-2xl flex flex-col overflow-hidden ${surface}`}>
        <div className="p-4 border-b border-border flex items-start gap-3">
          <span className="size-10 shrink-0 rounded-xl bg-primary/10 text-primary-text flex items-center justify-center">{React.createElement(tool.icon, { size: 20 })}</span>
          <div className="min-w-0 flex-1">
            <h3 className="font-bold text-base leading-snug">{name}</h3>
            <p className="text-xs leading-relaxed text-text-muted mt-0.5">{description}</p>
          </div>
          <Button variant="ghost" size="sm" aria-label={t('close')} title={t('close')} disabled={running} onClick={onClose}><X size={16} /></Button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1">
          {needsFile && (
            <section className="space-y-2" aria-label={t('pdfToolFile')}>
              {chosen && !picking ? (
                <div data-tool-file className="flex items-center gap-3 rounded-xl border border-border bg-canvas p-3">
                  <FileText size={18} className="shrink-0 text-primary-text" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold truncate" title={chosen.path}><bdi>{chosen.title}</bdi></p>
                    {fileName(chosen.path) !== chosen.title && <p className="text-[11px] text-text-muted truncate"><bdi>{fileName(chosen.path)}</bdi></p>}
                  </div>
                  <Button variant="secondary" size="sm" disabled={running} onClick={() => setPicking(true)}>{t('pdfToolChangeFile')}</Button>
                </div>
              ) : (
                <div
                  data-tool-picker
                  onDragOver={event => { event.preventDefault(); event.stopPropagation(); setDragging(true); }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={event => void drop(event)}
                  className={`rounded-xl border-2 border-dashed p-3 space-y-3 transition-colors ${dragging ? 'border-primary bg-primary/10' : 'border-border'}`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Upload size={18} className="text-text-muted" />
                    <p className="text-xs flex-1 min-w-40">{t('pdfToolDropHere')}</p>
                    <Button variant={library.length ? 'secondary' : 'primary'} size="sm" icon={<FolderOpen size={14} />} onClick={() => void browse()}>{t('pdfToolBrowse')}</Button>
                  </div>
                  {library.length > 0 && (
                    <div className="space-y-1.5">
                      <label htmlFor={searchId} className="text-[11px] font-semibold text-text-muted">{t('pdfToolFromLibrary')}</label>
                      <div className="relative">
                        <Search size={14} className="absolute inset-y-0 start-2.5 my-auto text-text-muted" />
                        <input id={searchId} type="search" dir="auto" value={query} onChange={event => setQuery(event.target.value)} placeholder={t('pdfToolSearchBooks')} className="w-full rounded-lg border border-border bg-canvas py-2 ps-8 pe-2 text-xs outline-none focus:border-primary" />
                      </div>
                      <ul className="max-h-44 overflow-y-auto rounded-lg border border-border divide-y divide-border">
                        {matches.map(book => (
                          <li key={book.id}><button type="button" data-tool-book={book.id} onClick={() => choose(book.filePath!, book.title)} className="w-full text-start px-3 py-2 hover:bg-primary/10 focus-visible:bg-primary/10 cursor-pointer">
                            <span className="block text-xs font-semibold truncate"><bdi>{book.title}</bdi></span>
                            {book.author && <span className="block text-[11px] text-text-muted truncate"><bdi>{book.author}</bdi></span>}
                          </button></li>
                        ))}
                        {!matches.length && <li className="px-3 py-2 text-xs text-text-muted">{t('pdfToolNoBookFound')}</li>}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {interactive
            ? <p className="text-xs leading-relaxed text-text-muted">{t(onOpenInThisReader ? 'pdfToolWorksInThisReader' : 'pdfToolWorksInReader')}</p>
            : <StirlingToolOptionsForm toolId={tool.id} values={values} onChange={next => { setValues(next); setError(''); }} />}

          <div ref={outcome} aria-live="polite">
            {running && (
              <div role="status" className="rounded-xl bg-primary/10 p-4 space-y-2">
                <p className="text-sm font-semibold">{t('pdfToolWorking')}</p>
                <div className="h-1.5 rounded-full bg-border overflow-hidden"><div className="h-full w-1/3 rounded-full bg-primary animate-pulse" /></div>
                {seconds >= 5 && <p className="text-[11px] text-text-muted">{t(tool.id === 'ocr-pdf' ? 'pdfToolWorkingOcr' : 'pdfToolWorkingLong', { time: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` })}</p>}
              </div>
            )}
            {error && !running && (
              <div role="alert" data-tool-error className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/10 p-3 text-xs leading-relaxed">
                <AlertTriangle size={16} className="shrink-0 mt-0.5 text-danger" /><span>{error}</span>
              </div>
            )}
            {result && !running && (
              <div data-tool-result className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-3">
                <div className="flex items-start gap-2.5">
                  {unsure ? <AlertTriangle size={20} className="shrink-0 text-danger" /> : <CheckCircle2 size={20} className="shrink-0 text-primary-text" />}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold">{t(unsure ? 'pdfToolCheckPages' : result.report !== undefined ? 'pdfToolFound' : result.unchanged && tool.id === 'compress-pdf' ? 'pdfToolAlreadySmall' : 'pdfToolDone')}</p>
                    {result.report === undefined && <p className="text-xs truncate mt-0.5" title={result.name}><bdi>{result.name}</bdi></p>}
                    {result.report === undefined && <p className="text-[11px] text-text-muted mt-0.5">
                      {shrunk > 0 ? t('pdfToolSmallerBy', { before: formatBytes(result.sourceBytes!, lang), after: formatBytes(result.bytes, lang), percent: shrunk }) : formatBytes(result.bytes, lang)}
                      {result.format === 'zip' && ` · ${t('pdfToolZipNote')}`}
                    </p>}
                  </div>
                </div>
                {result.notice && <p role={unsure ? 'alert' : 'status'} data-tool-notice={result.notice} className="text-xs leading-relaxed">{pdfNotice(t, lang, result.notice, result.noticePages)}</p>}
                {result.report !== undefined && <ToolReport report={result.report} />}
                <div className="flex flex-wrap gap-2">
                  <Button variant={result.report === undefined ? 'primary' : 'secondary'} size="sm" icon={<Save size={14} />} data-tool-save onClick={() => void act('save')}>{t('pdfResultSaveAs')}</Button>
                  {result.report === undefined && <Button variant="secondary" size="sm" icon={<ExternalLink size={14} />} data-tool-open onClick={() => void act('open')}>{t('pdfResultOpen')}</Button>}
                  {result.format === 'pdf' && !addedPath && <Button variant="secondary" size="sm" icon={<BookPlus size={14} />} data-tool-add onClick={() => void act('add')}>{t('pdfResultAddToLibrary')}</Button>}
                  {addedPath && onOpenInReader && <Button variant="secondary" size="sm" icon={<BookOpen size={14} />} onClick={() => onOpenInReader(addedPath)}>{t('pdfResultRead')}</Button>}
                  {result.report === undefined && <Button variant="ghost" size="sm" icon={<FolderOpen size={14} />} onClick={() => void act('reveal')}>{t('pdfResultShowInFolder')}</Button>}
                </div>
                {note && <p role="status" data-tool-note className="text-xs font-semibold">{note}</p>}
              </div>
            )}
          </div>
        </div>

        <div className="p-4 border-t border-border flex flex-wrap items-center justify-end gap-2">
          {why && !running && <span role="status" className="me-auto text-[11px] text-text-muted">{why}</span>}
          <Button variant="secondary" size="sm" disabled={running} onClick={onClose}>{t(result ? 'close' : 'cancel')}</Button>
          {interactive
            ? onOpenInThisReader
              ? <Button size="sm" data-tool-run data-tool-open-beside disabled={needsFile && !chosen} icon={<LayoutGrid size={14} />} onClick={() => onOpenInThisReader(tool.id, chosen?.path)}>{t('pdfToolOpenBesideBook')}</Button>
              : onOpenInReader && <Button size="sm" data-tool-run disabled={!chosen} icon={<BookOpen size={14} />} onClick={() => chosen && onOpenInReader(chosen.path)}>{t('pdfToolOpenReader')}</Button>
            : <Button size="sm" data-tool-run loading={running} disabled={blocked} variant={result ? 'secondary' : 'primary'} icon={result ? <RotateCcw size={14} /> : undefined} onClick={() => void run()}>{result ? t('pdfToolRunAgain') : name}</Button>}
        </div>
      </div></Modal>
    </div></Layer>
  );
}
