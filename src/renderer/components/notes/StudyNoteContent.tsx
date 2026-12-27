'use client';
import { relationLabel } from '../../utils/relation-labels';
import React, { useEffect, useId, useRef, useState } from 'react';
import { studyLinks, type StudyNote } from '../../../shared/study-notes';
import type { TranslationKey } from '../../translations';
import { localAssetUrl } from '../../utils/file-path-helper';
import { useWorkspace } from '../context/WorkspaceContext';
import { ContextMenu } from '../ui/ContextMenu';
import { useOpenStudyLink, type LinkOpenOptions } from '../../utils/use-study-link';
import { studyLinkWords } from '../../utils/study-link-words';
import { previewStudyTarget, type StudyPreview } from '../../utils/corpus-lookup';
import { collectionKeys } from '../../utils/sunnah-collections';
import { PARAGRAPH_ANCHOR, findParagraph, noteParagraphs, parseNoteTarget, stripParagraphAnchors } from '../../../shared/note-paragraphs';
import { normalizeCalloutKind } from '../../../shared/note-callouts';
import { NOTE_PICTURE_SOURCE, readPicture, replacePictures } from '../../../shared/note-pictures';
import { isCourseraPage } from '../../../shared/course-notes';
import { NotePictureView } from './NotePictureView';
import { VoiceNoteBlockView } from './VoiceNoteBlockView';

// Corpus text does not change while the app runs; notes do, so they are never cached.
const previewCache = new Map<string, StudyPreview | null>();

/** A study link with a hover and focus card showing the linked text, so the reader need not leave the note. */
function StudyLinkButton({ target, label, relation, notes, onOpen }: { target: string; label: string; relation?: string; notes: StudyNote[]; onOpen: (target: string, options?: LinkOpenOptions) => void }) {
  const { books, lang, t } = useWorkspace();
  const { linkHandlers, linkMenuItems } = useOpenStudyLink();
  const [preview, setPreview] = useState<StudyPreview | null | 'loading' | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const id = useId();
  const show = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const cached = previewCache.get(target);
      if (cached !== undefined && !target.startsWith('note:')) { setPreview(cached); return; }
      setPreview('loading');
      void previewStudyTarget(target, notes, books, collection => t(collectionKeys[collection])).then(result => {
        if (!target.startsWith('note:')) previewCache.set(target, result);
        setPreview(current => current === undefined ? current : result);
      }, () => setPreview(current => current === undefined ? current : null));
    }, 350);
  };
  const hide = React.useCallback(() => { if (timer.current) clearTimeout(timer.current); setPreview(undefined); }, []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const handleOpen = React.useCallback((opts: LinkOpenOptions) => { setPreview(undefined); onOpen(target, opts); }, [onOpen, target]);
  return <span className="relative" onMouseEnter={show} onMouseLeave={hide}>
    <ContextMenu as="span" tabIndex={-1} className="inline" items={linkMenuItems(target, { onOpen: handleOpen })}>
      <button type="button" dir="auto" data-study-link={target} aria-describedby={preview !== undefined ? id : undefined} onFocus={show} onBlur={hide} onKeyDown={event => { if (event.key === 'Escape') hide(); }} className="text-emerald-700 dark:text-emerald-300 underline underline-offset-2 text-start break-words" {...linkHandlers(target, { onOpen: handleOpen })}>{studyLinkWords(target, label, lang)}</button>
    </ContextMenu>
    {preview !== undefined && <span role="tooltip" id={id} data-study-link-preview className="absolute z-50 top-full mt-1 start-0 block w-72 max-w-[80vw] rounded-xl border border-subtle bg-surface p-3 text-main shadow-2xl whitespace-normal">
      {preview === 'loading' ? <span className="text-xs text-muted">{t('studyPreviewLoading')}</span>
        : preview === null ? <span className="text-xs text-muted">{t('studyPreviewUnavailable')}</span>
        : <>
          <span dir="auto" className="block text-xs font-bold leading-relaxed">
            {relation && <span data-preview-relation={relation} className="me-1.5 inline-block rounded bg-emerald-500/15 px-1.5 py-0.5 text-[0.75em] font-semibold text-emerald-700 dark:text-emerald-300">{relationLabel(t, relation)}</span>}
            {preview.title}{preview.meta ? <span className="ms-2 font-normal text-muted">· {preview.meta}</span> : null}
          </span>
          {preview.body && <span dir="auto" className="mt-1 block max-h-48 overflow-auto whitespace-pre-wrap text-sm leading-loose">{preview.body}</span>}
        </>}
    </span>}
  </span>;
}

// KEY-467: also ~~strike~~, <u>underline</u>, <sup>superscript</sup> and #tags (written by the quick-note toolbar).
// KEY-506: and pictures, which come first.
const INLINE = new RegExp(String.raw`(?<picture>${NOTE_PICTURE_SOURCE})|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*([^*]+)\*\*|\*([^*]+)\*|\x60([^\x60]+)\x60|\[\^([\w-]{1,20})\]|~~([^~]+)~~|<u>([^<]+)<\/u>|<sup>([^<]+)<\/sup>|(?<=^|[\s(،,])#([\p{L}\p{N}_-]{1,60})|(?<!=)==(?=[^\s=])([^=\n]*[^\s=])==(?!=)`, 'gu');

const calloutKeys: Record<string, TranslationKey> = {
  ayah: 'calloutAyah', hadith: 'calloutHadith', poem: 'calloutPoem', question: 'calloutQuestion',
  note: 'calloutNote', warning: 'calloutWarning', summary: 'calloutSummary', tip: 'calloutTip',
};

/** A Coursera page opens in BagLib's Coursera tab (KEY-507); another address in the browser. */
function WebLink({ url, label }: { url: string; label: string }) {
  const { setViewMode } = useWorkspace();
  return <button type="button" className="underline text-emerald-700 dark:text-emerald-300" onClick={() => {
    if (!isCourseraPage(url)) { void window.electronAPI?.openExternal(url); return; }
    setViewMode('coursera');
    void window.electronAPI?.courses.viewOpen(url).catch(() => {});
  }}>{label}</button>;
}

function formatted(text: string, t: (key: TranslationKey) => string): React.ReactNode {
  return text.split('\n').map((line, index) => {
    // Obsidian-style callout header `> [!ayah] Title`, and footnote definitions `[^1]: text`.
    const callout = /^>\s*\[!([^\]\n]+)\]\s*(.*)$/u.exec(line);
    if (callout) {
      const rawType = callout[1].trim();
      const type = normalizeCalloutKind(rawType) ?? rawType.toLowerCase();
      return <React.Fragment key={index}>{index > 0 && '\n'}<span data-callout={type} className="inline-block border-s-2 border-amber-500 ps-2"><span className="rounded bg-amber-500/15 px-2 text-xs font-bold not-italic">{calloutKeys[type] ? t(calloutKeys[type]) : rawType}</span>{callout[2] && <span className="ms-2 font-bold">{callout[2]}</span>}</span></React.Fragment>;
    }
    const footnote = /^\[\^([\w-]{1,20})\]:\s*(.*)$/u.exec(line);
    if (footnote) return <React.Fragment key={index}>{index > 0 && '\n'}<span data-footnote={footnote[1]} className="text-xs text-muted"><sup className="me-1">{footnote[1]}</sup>{footnote[2]}</span></React.Fragment>;
    // Paragraph anchors are for links only; readers never see them.
    line = line.replace(PARAGRAPH_ANCHOR, '');
    const heading = /^#{1,3}\s/u.test(line);
    const quote = /^>\s/u.test(line);
    const list = /^[-*]\s/u.test(line);
    line = line.replace(/^#{1,3}\s|^>\s|^[-*]\s/u, '');
    const tokens: React.ReactNode[] = [];
    let cursor = 0;
    for (const found of line.matchAll(INLINE)) {
      tokens.push(line.slice(cursor, found.index));
      cursor = found.index! + found[0].length;
      if (found.groups?.picture) { tokens.push(<NotePictureView key={found.index} picture={readPicture(found[2], found[3])} />); continue; }
      // The groups of the rest, from 1 on.
      const match = Object.assign(found.slice(3), { index: found.index });
      tokens.push(match[11] ? <mark key={match.index} className="rounded bg-amber-300/40 px-0.5 text-inherit">{match[11]}</mark> : match[10] ? <span key={match.index} data-note-tag={match[10]} className="rounded bg-emerald-500/10 px-1 text-emerald-700 dark:text-emerald-300">#{match[10]}</span> : match[7] ? <s key={match.index}>{match[7]}</s> : match[8] ? <u key={match.index}>{match[8]}</u> : match[9] ? <sup key={match.index}>{match[9]}</sup> : match[6] ? <sup key={match.index} data-footnote-ref={match[6]} className="text-emerald-700 dark:text-emerald-300">{match[6]}</sup> : match[2] ? <WebLink key={match.index} url={match[2]} label={match[1]} /> : match[3] ? <strong key={match.index}>{match[3]}</strong> : match[4] ? <em key={match.index}>{match[4]}</em> : <code key={match.index} className="rounded bg-canvas px-1">{match[5]}</code>);
    }
    tokens.push(line.slice(cursor));
    return <React.Fragment key={index}>{index > 0 && '\n'}<span className={heading ? 'font-bold text-base' : quote ? 'border-s-2 border-amber-500 ps-2 italic text-muted' : undefined}>{list && '• '}{tokens}</span></React.Fragment>;
  });
}

let shots: Promise<string> | null = null;
/** A lecture screenshot embed: media:<lecture>:<seconds>:<shot>. */
export function LectureShot({ shot }: { shot: string }) {
  const [directory, setDirectory] = useState<string | null>(null);
  useEffect(() => { void (shots ??= window.electronAPI.lectures.shotsDirectory()).then(setDirectory).catch(() => {}); }, []);
  if (!directory) return null;
  return <img src={localAssetUrl(`${directory}/${shot}.png`)} alt="" data-lecture-shot={shot} className="block my-2 max-h-72 max-w-full rounded-lg border border-subtle" />;
}

/** Text of an embedded note, or only the linked paragraph of it; a missing anchor shows the whole note. */
function embeddedText(target: string, notes: StudyNote[]): string | null {
  const parsed = parseNoteTarget(target);
  const note = parsed && notes.find(item => item.id === parsed.id);
  if (!note) return null;
  const paragraph = parsed.anchor ? findParagraph(note.content, parsed.anchor) : undefined;
  return replacePictures(stripParagraphAnchors(paragraph ? paragraph.text : note.content), picture => picture.caption || '🖼').slice(0, 1200);
}

function renderSegment(content: string, notes: StudyNote[], onOpen: (target: string, options?: LinkOpenOptions) => void, t: (key: TranslationKey) => string, key: string): React.ReactNode[] {
  const pieces: React.ReactNode[] = [];
  let end = 0;
  for (const link of studyLinks(content)) {
    pieces.push(<React.Fragment key={`${key}-before-${link.start}`}>{formatted(content.slice(end, link.start), t)}</React.Fragment>);
    const embedded = link.embed && link.target.startsWith('note:') ? embeddedText(link.target, notes) : null;
    pieces.push(<span key={`${key}-${link.start}`} className={link.embed ? 'block my-2 border-s-2 border-amber-500 ps-3' : ''}>
      {link.relation && <span data-link-relation={link.relation} dir="auto" className="me-1 rounded bg-emerald-500/15 px-1.5 text-[0.75em] font-semibold text-emerald-700 dark:text-emerald-300">{relationLabel(t, link.relation)}</span>}
      <StudyLinkButton target={link.target} label={link.label} relation={link.relation} notes={notes} onOpen={onOpen} />
      {link.embed && link.target.startsWith('media:') && link.target.split(':').length === 4 ? <LectureShot shot={link.target.split(':')[3]} />
        : link.embed && link.target.startsWith('voice:') ? <VoiceNoteBlockView voiceId={link.target.slice(6)} />
        : link.embed && <span dir="auto" data-embedded-note={link.target} className="block text-sm text-muted whitespace-pre-wrap leading-loose">{embedded ?? t('studyEmbedUnavailable')}</span>}
    </span>);
    end = link.end;
  }
  pieces.push(<React.Fragment key={`${key}-tail`}>{formatted(content.slice(end), t)}</React.Fragment>);
  return pieces;
}

export function StudyNoteContent({ content, notes, onOpen, t, short = false }: { content: string; /** A few words of the reader's own, in the letters they were written in. */ short?: boolean; notes: StudyNote[]; onOpen: (target: string, options?: LinkOpenOptions) => void; t: (key: TranslationKey) => string }) {
  // Each anchored paragraph is wrapped so a paragraph link can scroll to it and highlight it.
  const pieces: React.ReactNode[] = [];
  let end = 0;
  for (const paragraph of noteParagraphs(content)) {
    if (!paragraph.anchor) continue;
    pieces.push(...renderSegment(content.slice(end, paragraph.start), notes, onOpen, t, `gap-${end}`));
    pieces.push(<span key={`p-${paragraph.start}`} data-paragraph={paragraph.anchor} className="rounded transition-colors duration-700">{renderSegment(content.slice(paragraph.start, paragraph.end), notes, onOpen, t, `p-${paragraph.start}`)}</span>);
    end = paragraph.end;
  }
  pieces.push(...renderSegment(content.slice(end), notes, onOpen, t, `rest-${end}`));
  return <div dir="auto" className={`whitespace-pre-wrap break-words text-base select-text ${short ? 'leading-[1.6]' : 'leading-[2.2]'}`} style={short ? undefined : { fontFamily: "var(--font-amiri, 'Amiri', 'Traditional Arabic', serif)" }}>{pieces}</div>;
}
