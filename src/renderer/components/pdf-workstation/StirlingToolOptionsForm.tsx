'use client';
import React, { useId, useState } from 'react';
import { AlertCircle, ArrowDown, ArrowUp, ChevronDown, Eye, EyeOff, Upload, X } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { STIRLING_TOOL_OPTIONS, applyToolOption, invalidToolOptions, isMoreOption, optionVisible, type ToolOption, type ToolOptionValues } from './stirling-tool-options';

interface StirlingToolOptionsFormProps {
  toolId: string;
  values: ToolOptionValues;
  onChange: (values: ToolOptionValues) => void;
}

const fileName = (filePath: string) => filePath.split(/[/\\]/u).pop();
const field = 'w-full p-2 rounded-lg border border-border bg-canvas text-text outline-none focus:border-primary text-xs';
const muted = 'text-[11px] leading-relaxed block text-text-muted';
const label = 'text-xs font-semibold block';
const small = 'rounded p-1 text-text-muted hover:text-text disabled:opacity-30 cursor-pointer disabled:cursor-default';

export function StirlingToolOptionsForm({ toolId, values, onChange }: StirlingToolOptionsFormProps) {
  const { t, dir } = useThemeLanguage();
  const [more, setMore] = useState(false);
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const formId = useId();
  const options = (STIRLING_TOOL_OPTIONS[toolId] ?? []).filter(option => optionVisible(option, values));
  if (!options.length) return <p data-stirling-no-options className={muted}>{t('stirlingOptNoOptions')}</p>;
  const fieldErrors = invalidToolOptions(toolId, values);
  const main = options.filter(option => !isMoreOption(toolId, option.name)), extra = options.filter(option => isMoreOption(toolId, option.name));
  const set = (name: string, value: ToolOptionValues[string]) => onChange(applyToolOption(toolId, values, name, value));

  const chooseFiles = async (option: ToolOption) => {
    const chosen = await window.electronAPI?.pdfEditor?.chooseToolFiles?.(option.extensions ?? ['pdf'], option.kind === 'files');
    if (chosen?.ok !== true || !chosen.data.length) return;
    if (option.kind === 'file') set(option.name, chosen.data[0]);
    else set(option.name, [...((values[option.name] as string[] | undefined) ?? []), ...chosen.data]);
  };

  const control = (option: ToolOption) => {
    const value = values[option.name];
    if (option.kind === 'select') {
      return (
        <select
          aria-label={t(option.label)}
          value={String(value ?? '')}
          onChange={event => set(option.name, option.choices?.find(choice => String(choice.value) === event.target.value)?.value ?? event.target.value)}
          className={field}
        >
          {option.choices?.map(choice => <option key={choice.value} value={choice.value}>{t(choice.label)}</option>)}
        </select>
      );
    }
    if (option.kind === 'textarea') return <textarea aria-label={t(option.label)} dir="auto" rows={3} value={String(value ?? '')} onChange={event => set(option.name, event.target.value)} className={field} />;
    if (option.kind === 'color') return <input aria-label={t(option.label)} type="color" value={String(value ?? '#000000')} onChange={event => set(option.name, event.target.value)} className="h-8 w-14 rounded border border-border bg-transparent cursor-pointer" />;
    if (option.kind === 'share') {
      const share = Math.round(Number(value ?? 0) * 100);
      return (
        <div className="flex items-center gap-3">
          <input aria-label={t(option.label)} type="range" min={5} max={100} step={5} value={share} onChange={event => set(option.name, Number(event.target.value) / 100)} className="flex-1 accent-primary cursor-pointer" />
          <span dir="ltr" className="w-10 text-xs tabular-nums">{share}%</span>
        </div>
      );
    }
    if (option.kind === 'file' || option.kind === 'files') {
      const files = option.kind === 'file' ? (value ? [String(value)] : []) : (value as string[] | undefined) ?? [];
      const move = (from: number, to: number) => { const next = [...files]; next.splice(to, 0, ...next.splice(from, 1)); set(option.name, next); };
      return (
        <div className="space-y-1.5">
          {files.map((file, index) => (
            <div key={`${file}:${index}`} className="flex items-center gap-1 rounded-lg border border-border bg-canvas ps-2.5 pe-1 py-1 text-xs">
              <span className="flex-1 min-w-0 truncate" title={file}><bdi>{fileName(file)}</bdi></span>
              {files.length > 1 && <>
                <button type="button" disabled={index === 0} aria-label={t('stirlingOptMoveUp')} title={t('stirlingOptMoveUp')} onClick={() => move(index, index - 1)} className={small}><ArrowUp size={13} /></button>
                <button type="button" disabled={index === files.length - 1} aria-label={t('stirlingOptMoveDown')} title={t('stirlingOptMoveDown')} onClick={() => move(index, index + 1)} className={small}><ArrowDown size={13} /></button>
              </>}
              <button type="button" aria-label={t('stirlingOptRemoveFile')} title={t('stirlingOptRemoveFile')} onClick={() => set(option.name, option.kind === 'file' ? '' : files.filter((_, at) => at !== index))} className={`${small} hover:text-danger`}><X size={13} /></button>
            </div>
          ))}
          {(option.kind === 'files' || !files.length) && (
            <button type="button" onClick={() => void chooseFiles(option)} className="flex items-center gap-1.5 rounded-lg border border-dashed border-border hover:border-primary px-3 py-2 text-xs font-semibold cursor-pointer">
              <Upload size={13} />
              {t(option.kind === 'files' ? 'stirlingOptChooseFiles' : 'stirlingOptChooseFile')}
            </button>
          )}
        </div>
      );
    }
    const numeric = option.kind === 'number', secret = option.kind === 'password';
    const hasError = Boolean(fieldErrors[option.name]);
    const errorId = hasError ? `${formId}-${option.name}-error` : undefined;
    const input = (
      <input
        aria-label={t(option.label)}
        aria-invalid={hasError || undefined}
        aria-describedby={errorId}
        data-option-input={option.name}
        type={secret && !shown[option.name] ? 'password' : numeric ? 'number' : 'text'}
        autoComplete="off"
        dir={secret || numeric || option.name === 'urlInput' || option.kind === 'pages' && !/[\u0600-\u06ff]/u.test(String(value)) ? 'ltr' : 'auto'}
        min={option.min}
        max={option.max}
        step={option.step}
        value={String(value ?? '')}
        onChange={event => set(option.name, numeric && event.target.value !== '' ? Number(event.target.value) : event.target.value)}
        className={`${field} ${hasError ? 'border-danger focus:border-danger' : ''} ${numeric ? 'max-w-40' : ''} ${dir === 'rtl' ? 'text-end' : ''}`}
      />
    );
    if (!secret) return input;
    const visible = shown[option.name];
    return (
      <div className="flex items-center gap-1">
        {input}
        <button type="button" aria-label={t(visible ? 'stirlingOptHidePassword' : 'stirlingOptShowPassword')} title={t(visible ? 'stirlingOptHidePassword' : 'stirlingOptShowPassword')} onClick={() => setShown({ ...shown, [option.name]: !visible })} className={small}>{visible ? <EyeOff size={15} /> : <Eye size={15} />}</button>
      </div>
    );
  };

  const row = (option: ToolOption) => {
    const fieldError = fieldErrors[option.name];
    const errorId = fieldError ? `${formId}-${option.name}-error` : undefined;
    return option.kind === 'toggle' ? (
      <label key={`${option.name}:${option.label}`} className="flex items-start gap-2 cursor-pointer select-none">
        <input type="checkbox" checked={values[option.name] === true} onChange={event => set(option.name, event.target.checked)} className="mt-0.5 rounded accent-primary cursor-pointer" />
        <span className="min-w-0">
          <span className={label}>{t(option.label)}</span>
          {option.hint && <span className={muted}>{t(option.hint)}</span>}
        </span>
      </label>
    ) : (
      <div key={`${option.name}:${option.label}`} className="space-y-1">
        <span className={label}>
          {t(option.label)}
          {option.required && <span aria-hidden="true" className="text-danger ms-0.5">*</span>}
        </span>
        {control(option)}
        {fieldError && (
          <p id={errorId} role="alert" data-option-error={option.name} className="flex items-start gap-1.5 text-xs leading-relaxed text-danger">
            <AlertCircle size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{t(fieldError)}</span>
          </p>
        )}
        {option.hint && <span className={muted}>{t(option.hint)}</span>}
      </div>
    );
  };

  return (
    <div data-stirling-tool-options className="space-y-3.5">
      {main.map(row)}
      {extra.length > 0 && (
        <div className={main.length ? 'border-t border-border pt-3' : ''}>
          <button type="button" data-tool-more aria-expanded={more} onClick={() => setMore(!more)} className="flex items-center gap-1.5 text-xs font-semibold text-primary-text cursor-pointer">
            <ChevronDown size={14} className={`transition-transform ${more ? 'rotate-180' : ''}`} />{t(more ? 'stirlingOptFewer' : 'stirlingOptMore')}
          </button>
          {more && <div className="space-y-3.5 mt-3">{extra.map(row)}</div>}
        </div>
      )}
    </div>
  );
}
