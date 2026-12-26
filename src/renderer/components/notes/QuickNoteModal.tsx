'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Plus, Save, Tag } from 'lucide-react';
import { useWorkspace, useThemeLanguage } from '../context/WorkspaceContext';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Chip } from '../ui/Chip';
import { useToastOptional } from '../ui/Toast';
import { detectTextDirection } from '../dashboard/QuickNoteScratchpad';
import { MAX_NOTE_LENGTH } from '../../libs/note-keeper';
import { studyNoteHeading } from '../../../shared/study-notes';
import { QUICK_NOTE_OPEN } from '../../utils/study-navigation';

function splitCommaList(value: string): string[] {
  return [...new Set(value.split(/[,،]/u).map((part) => part.trim()).filter(Boolean))];
}

interface QuickNoteFormProps {
  bodyRef: React.RefObject<HTMLTextAreaElement | null>;
  onClose: () => void;
  text: string;
}

const QuickNoteForm: React.FC<QuickNoteFormProps> = ({ bodyRef, onClose, text }) => {
  const { books, dir, t, refreshTags, viewMode, activeBook } = useWorkspace();
  const toast = useToastOptional();

  const [title, setTitle] = useState('');
  const [content, setContent] = useState(text);
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState('');
  const [aliasesInput, setAliasesInput] = useState('');
  // KEY-836: a note begun while a book is being read belongs to that book, until the reader takes it off.
  const [workId, setWorkId] = useState(() => viewMode === 'reader' && activeBook ? activeBook.id : '');
  const [showMore, setShowMore] = useState(false);
  const [saving, setSaving] = useState(false);

  const commitTags = (raw: string) => {
    const incoming = splitCommaList(raw);
    if (!incoming.length) return;
    setTags((prev) => [...new Set([...prev, ...incoming])]);
    setTagDraft('');
  };

  const removeTag = (target: string) => {
    setTags((prev) => prev.filter((item) => item !== target));
  };

  const canSave = !saving && (Boolean(title.trim()) || Boolean(content.trim()));

  const handleSave = async () => {
    if (!canSave) return;

    if (content.length > MAX_NOTE_LENGTH) {
      toast?.showToast({ message: t('noteTooLong'), type: 'danger' });
      return;
    }

    const finalTags = [...new Set([...tags, ...splitCommaList(tagDraft)])];
    const finalAliases = splitCommaList(aliasesInput);
    const derivedTitle = title.trim() || studyNoteHeading(content);
    const finalContent = content.trim() ? content : derivedTitle;

    setSaving(true);
    try {
      const id = typeof globalThis.crypto?.randomUUID === 'function'
        ? globalThis.crypto.randomUUID()
        : undefined;
      await window.electronAPI.studyNotes.save({
        ...(id ? { id } : {}),
        title: derivedTitle,
        content: finalContent,
        aliases: finalAliases,
        tags: finalTags,
        workId: workId || undefined,
      });
      refreshTags();
      window.dispatchEvent(new CustomEvent('baglib:notes-changed'));
      toast?.showToast({ message: t('notePanelSaved'), type: 'success' });
      onClose();
    } catch (error) {
      console.error('Failed to save quick note:', error);
      toast?.showToast({ message: t('studySaveFailed'), type: 'danger' });
    } finally {
      setSaving(false);
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      void handleSave();
    }
  };

  return (
    <div
      data-quick-note-form
      dir={dir}
      onKeyDown={handleKeyDown}
      className="flex flex-col gap-3"
    >
      {/* Optional Title */}
      <input
        type="text"
        value={title}
        dir={detectTextDirection(title, dir)}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={t('quickNoteTitlePlaceholder')}
        aria-label={t('quickNoteTitlePlaceholder')}
        data-quick-note-title
        className="w-full bg-transparent border-b border-subtle pb-2 font-display text-base sm:text-lg font-bold text-main placeholder:text-muted outline-none focus:border-primary transition-colors"
      />

      {/* Primary Focus: Spacious Note Body */}
      <textarea
        ref={bodyRef}
        value={content}
        dir={detectTextDirection(content, dir)}
        onChange={(e) => setContent(e.target.value)}
        placeholder={t('quickNoteBodyPlaceholder')}
        aria-label={t('quickNoteBodyPlaceholder')}
        data-quick-note-body
        maxLength={MAX_NOTE_LENGTH}
        className="w-full min-h-[260px] sm:min-h-[300px] resize-y rounded-xl border border-subtle bg-canvas p-3.5 font-reading text-base leading-loose text-main placeholder:text-muted outline-none transition-colors"
      />

      {/* Compact Tags + More Fields Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
          {workId && books.some(book => book.id === workId) && <span data-quick-note-source={workId}><Chip label={`📖 ${books.find(book => book.id === workId)!.title}`} removable onRemove={() => setWorkId('')} /></span>}
          <Tag className="size-3.5 text-muted shrink-0" aria-hidden="true" />
          {tags.map((tag) => (
            <Chip
              key={tag}
              label={`#${tag}`}
              removable
              onRemove={() => removeTag(tag)}
            />
          ))}
          <div className="inline-flex items-center gap-1 rounded-lg border border-subtle bg-canvas px-2 py-1">
            <input
              type="text"
              value={tagDraft}
              dir="auto"
              onChange={(e) => {
                const val = e.target.value;
                if (val.includes(',') || val.includes('،')) {
                  commitTags(val);
                } else {
                  setTagDraft(val);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !(e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  commitTags(tagDraft);
                }
              }}
              placeholder={t('addTagPlaceholder')}
              aria-label={t('tagsTab')}
              data-quick-note-tag-input
              className="w-36 sm:w-44 bg-transparent text-xs text-main placeholder:text-muted outline-none"
            />
            {tagDraft.trim() && (
              <button
                type="button"
                onClick={() => commitTags(tagDraft)}
                aria-label={t('bulkAddTagsBtn')}
                title={t('bulkAddTagsBtn')}
                className="inline-flex items-center justify-center rounded p-0.5 text-primary-text hover:bg-surface cursor-pointer"
              >
                <Plus className="size-3" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowMore((prev) => !prev)}
          aria-expanded={showMore}
          data-quick-note-more-toggle
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-muted hover:text-main hover:bg-canvas transition-colors cursor-pointer shrink-0"
        >
          <span>{t('quickNoteMoreFields')}</span>
          <ChevronDown
            className={`size-3.5 transition-transform ${showMore ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>
      </div>

      {/* Collapsible Optional Metadata */}
      {showMore && (
        <div
          data-quick-note-more-fields
          className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-subtle bg-canvas/60 p-3 text-xs"
        >
          <label className="flex flex-col gap-1">
            <span className="font-medium text-muted">{t('quickNoteAliasesLabel')}</span>
            <input
              type="text"
              value={aliasesInput}
              dir={detectTextDirection(aliasesInput, dir)}
              onChange={(e) => setAliasesInput(e.target.value)}
              placeholder={t('quickNoteAliasesPlaceholder')}
              data-quick-note-aliases
              className="rounded-lg border border-subtle bg-surface px-2.5 py-1.5 text-xs text-main placeholder:text-muted outline-none focus:border-primary"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-medium text-muted">{t('notesSourceAttached')}</span>
            <select
              value={workId}
              aria-label={t('notesSourceAttached')}
              onChange={(e) => setWorkId(e.target.value)}
              data-quick-note-book
              className="rounded-lg border border-subtle bg-surface px-2.5 py-1.5 text-xs text-main outline-none focus:border-primary cursor-pointer"
            >
              <option value="">{t('dashScratchpadAttachBook')}</option>
              {books.map((book) => (
                <option key={book.id} value={book.id}>
                  {book.title}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {/* Footer Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-subtle/70">
        <span className="text-[11px] text-muted">{t('quickNoteSaveHint')}</span>
        <div className="flex items-center gap-2 ms-auto">
          <Button
            variant="secondary"
            size="sm"
            onClick={onClose}
            disabled={saving}
            data-quick-note-cancel
          >
            {t('cancel')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => void handleSave()}
            disabled={!canSave}
            loading={saving}
            icon={<Save className="size-3.5" />}
            data-quick-note-save
          >
            {t('save')}
          </Button>
        </div>
      </div>
    </div>
  );
};

export const QuickNoteModal: React.FC<{ initialOpen?: boolean; initialText?: string }> = ({ initialOpen = false, initialText = '' }) => {
  const { t } = useThemeLanguage();
  const [open, setOpen] = useState(initialOpen);
  const [text, setText] = useState(initialText);
  const [sessionKey, setSessionKey] = useState(initialOpen ? 1 : 0);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const handleOpen = (event: Event) => {
      setText((event as CustomEvent<string | undefined>).detail || '');
      setSessionKey((k) => k + 1);
      setOpen(true);
    };
    window.addEventListener(QUICK_NOTE_OPEN, handleOpen);
    return () => window.removeEventListener(QUICK_NOTE_OPEN, handleOpen);
  }, []);

  const handleClose = () => {
    setOpen(false);
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={t('studyNewNote')}
      size="xl"
      initialFocus={bodyRef}
    >
      <QuickNoteForm key={sessionKey} text={text} bodyRef={bodyRef} onClose={handleClose} />
    </Modal>
  );
};
