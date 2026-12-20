'use client';

import React, { useState } from 'react';
import { Info, Pencil, Plus, Trash2, X } from 'lucide-react';
import type {
  FeedList,
  FeedRule,
  FeedRuleAction,
  FeedRuleMatchField,
} from '../../../shared/feed';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Modal } from '../ui/Modal';

interface FeedRulesModalProps {
  open: boolean;
  rules: FeedRule[];
  lists: FeedList[];
  onClose: () => void;
  onSaveRule: (rule: Omit<FeedRule, 'createdAt'>) => Promise<void>;
  onDeleteRule: (ruleId: string) => Promise<void>;
}

export const FeedRulesModal: React.FC<FeedRulesModalProps> = ({
  open,
  rules,
  lists,
  onClose,
  onSaveRule,
  onDeleteRule,
}) => {
  const { t, dir } = useThemeLanguage();
  const [name, setName] = useState('');
  const [pattern, setPattern] = useState('');
  const [isRegex, setIsRegex] = useState(false);
  const [matchField, setMatchField] = useState<FeedRuleMatchField>('any');
  const [action, setAction] = useState<FeedRuleAction>('star');
  const [targetListId, setTargetListId] = useState<string>('');
  // The rule being edited (its id and source scope are kept); null while adding a new one.
  const [editing, setEditing] = useState<FeedRule | null>(null);

  if (!open) return null;

  const fieldLabel: Record<FeedRuleMatchField, string> = {
    any: t('feedRuleFieldAny'),
    title: t('feedRuleFieldTitle'),
    summary: t('feedRuleFieldSummary'),
    author: t('feedRuleFieldAuthor'),
    url: t('feedRuleFieldUrl'),
  };
  const actionLabel: Record<FeedRuleAction, string> = {
    star: t('feedRuleActionStar'),
    save_later: t('feedRuleActionSaveLater'),
    mark_read: t('feedRuleActionMarkRead'),
    hide: t('feedRuleActionHide'),
    add_to_list: t('feedRuleActionAddList'),
  };

  const resetForm = () => {
    setEditing(null);
    setName('');
    setPattern('');
    setIsRegex(false);
    setMatchField('any');
    setAction('star');
    setTargetListId('');
  };

  const startEdit = (rule: FeedRule) => {
    setEditing(rule);
    setName(rule.name);
    setPattern(rule.pattern);
    setIsRegex(rule.isRegex);
    setMatchField(rule.matchField);
    setAction(rule.action);
    setTargetListId(rule.targetListId || '');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pattern.trim()) return;
    await onSaveRule({
      id: editing?.id || '',
      name: name.trim() || pattern.trim(),
      sourceId: editing?.sourceId ?? null,
      matchField,
      pattern: pattern.trim(),
      isRegex,
      action,
      targetListId: action === 'add_to_list' && targetListId ? targetListId : null,
      enabled: editing ? editing.enabled : true,
    });
    resetForm();
  };

  const toggleEnabled = (rule: FeedRule) => {
    void onSaveRule({
      id: rule.id,
      name: rule.name,
      sourceId: rule.sourceId,
      matchField: rule.matchField,
      pattern: rule.pattern,
      isRegex: rule.isRegex,
      action: rule.action,
      targetListId: rule.targetListId,
      enabled: !rule.enabled,
    });
  };

  return (
    <Modal open={open} onClose={onClose} size="lg" title={t('feedRulesTitle')}>
      <div dir={dir} className="flex flex-col max-h-[75vh]">
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="rounded-xl border border-primary/25 bg-primary/5 p-3 text-xs space-y-1 text-start">
            <div className="flex items-start gap-2 font-semibold text-text">
              <Info className="w-4 h-4 text-primary-text shrink-0 mt-0.5" />
              <span>{t('feedRulesInfoIntro')}</span>
            </div>
            <div className="ps-6 space-y-0.5 text-[11px] text-text-muted leading-relaxed">
              <div className="font-bold text-text">{t('feedRulesExamplesTitle')}</div>
              <div>{t('feedRulesExample1')}</div>
              <div>{t('feedRulesExample2')}</div>
            </div>
          </div>
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3 rounded-xl border border-border bg-canvas/60 p-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('feedRuleNamePlaceholder')}
                className="rounded-xl border border-border bg-surface px-3 py-2 text-xs text-text"
              />
              <input
                type="text"
                value={pattern}
                onChange={(e) => setPattern(e.target.value)}
                placeholder={t('feedRulePatternPlaceholder')}
                className="rounded-xl border border-border bg-surface px-3 py-2 text-xs text-text"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <select
                value={matchField}
                onChange={(e) => setMatchField(e.target.value as FeedRuleMatchField)}
                className="rounded-xl border border-border bg-surface px-3 py-2 text-xs text-text"
              >
                <option value="any">{t('feedRuleFieldAny')}</option>
                <option value="title">{t('feedRuleFieldTitle')}</option>
                <option value="summary">{t('feedRuleFieldSummary')}</option>
                <option value="author">{t('feedRuleFieldAuthor')}</option>
                <option value="url">{t('feedRuleFieldUrl')}</option>
              </select>

              <select
                value={action}
                onChange={(e) => setAction(e.target.value as FeedRuleAction)}
                className="rounded-xl border border-border bg-surface px-3 py-2 text-xs text-text"
              >
                <option value="star">{t('feedRuleActionStar')}</option>
                <option value="save_later">{t('feedRuleActionSaveLater')}</option>
                <option value="mark_read">{t('feedRuleActionMarkRead')}</option>
                <option value="hide">{t('feedRuleActionHide')}</option>
                {lists.length > 0 && <option value="add_to_list">{t('feedRuleActionAddList')}</option>}
              </select>

              {action === 'add_to_list' && lists.length > 0 ? (
                <select
                  value={targetListId}
                  onChange={(e) => setTargetListId(e.target.value)}
                  className="rounded-xl border border-border bg-surface px-3 py-2 text-xs text-text"
                >
                  <option value="">--</option>
                  {lists.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              ) : (
                <label className="inline-flex items-center gap-2 px-2 text-xs text-text cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isRegex}
                    onChange={(e) => setIsRegex(e.target.checked)}
                    className="accent-primary"
                  />
                  <span>{t('feedRuleRegex')}</span>
                </label>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                data-feed-rule-submit
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white cursor-pointer"
              >
                {editing ? <Pencil className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                <span>{editing ? t('feedRuleSaveChanges') : t('feedRuleAddBtn')}</span>
              </button>
              {editing && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-2 text-xs text-text cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>{t('feedRuleCancelEdit')}</span>
                </button>
              )}
            </div>
          </form>

          <div className="space-y-2">
            {rules.map((rule) => (
              <div
                key={rule.id}
                data-feed-rule={rule.id}
                className={`rounded-xl border p-3 flex items-center justify-between gap-2 ${
                  editing?.id === rule.id ? 'border-primary bg-primary/5' : 'border-border bg-canvas/50'
                } ${rule.enabled ? '' : 'opacity-60'}`}
              >
                <div className="min-w-0 text-start">
                  <div className="text-xs font-bold text-text truncate" dir="auto">{rule.name}</div>
                  <div className="text-[11px] text-text-muted truncate">
                    {fieldLabel[rule.matchField] ?? rule.matchField}:{' '}
                    <bdi dir="auto">{rule.isRegex ? `/${rule.pattern}/` : rule.pattern}</bdi>
                    <span aria-hidden="true">{dir === 'rtl' ? ' ← ' : ' → '}</span>
                    {actionLabel[rule.action] ?? rule.action}
                    {rule.action === 'add_to_list' && rule.targetListId
                      ? `: ${lists.find((l) => l.id === rule.targetListId)?.name ?? ''}`
                      : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <label className="inline-flex items-center gap-1 text-[11px] text-text-muted cursor-pointer">
                    <input
                      type="checkbox"
                      data-feed-rule-enabled
                      checked={rule.enabled}
                      onChange={() => toggleEnabled(rule)}
                      className="accent-primary"
                    />
                    <span>{t('feedRuleEnabled')}</span>
                  </label>
                  <button
                    type="button"
                    data-feed-rule-edit
                    aria-label={t('feedRuleEdit')}
                    title={t('feedRuleEdit')}
                    onClick={() => startEdit(rule)}
                    className="rounded-lg p-1 text-text-muted hover:text-text cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={t('feedDeleteConfirm')}
                    onClick={() => {
                      if (editing?.id === rule.id) resetForm();
                      void onDeleteRule(rule.id);
                    }}
                    className="rounded-lg p-1 text-text-muted hover:text-red-500 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
};
