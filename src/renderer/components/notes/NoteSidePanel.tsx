'use client';
/**
 * KEY-337, KEY-821: a note or a comment on an ayah, a word, a hadith, a line of poetry or a lecture moment is written beside the
 * text in the note box, as the reader's comments are, so the reading position is never lost. The notes that are already on
 * the passage stand under it; pressing one goes on writing in it.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Check, PenLine, Trash2 } from 'lucide-react';
import { useThemeLanguage, useWorkspaceLibrary } from '../context/WorkspaceContext';
import type { MenuItemProps } from '../ui/Menu';
import { cite, passageOf, useSourceFacts } from '../../libs/source-facts';
import { noteHelp, type NoteHelp } from '../../libs/note-help';
import { useStudyNotes } from '../../hooks/useStudyNotes';
import { useUndoFeedback } from '../../hooks/useUndoFeedback';
import { usePassageHighlightActions, usePassageHighlights } from '../../hooks/usePassageHighlights';
import { noteHashtags, parsePoetryTarget, parseQuranTarget, studyLinkText, studyNoteExcerpt, studyNoteHeading, type StudyNote } from '../../../shared/study-notes';
import { quranRangeLocation, type PassageHighlightColor } from '../../../shared/passage-highlights';
import { COMMENTARY_KINDS, type CommentaryKind } from '../../../shared/personal-commentary';
import { passageTarget, sameWords, wordsOfTarget } from '../../../shared/passage-words';
import { noteSource, quotation, titleIsDerived, withSource } from '../../../shared/note-source';
import { notesForTarget } from '../../../shared/note-targets';
import type { CardSourceKind } from '../../../shared/types/knowledge-cards';
import type { Area } from '../../../shared/beside';
import type { TranslationKey } from '../../translations';
import { openStudyNote } from '../../utils/study-navigation';
import { NOTE_PANEL_EVENT, type NotePanelRequest } from '../actions/passage-actions';
import { NOTE_BOX_PARTS, NoteBox } from './NoteBox';

const KINDS: Record<CommentaryKind, TranslationKey> = { reflection: 'commentaryReflection', question: 'commentaryQuestion', research: 'commentaryResearch', 'cross-reference': 'commentaryCrossReference', insight: 'commentaryInsight', academic: 'commentaryAcademic' };
/** What was pressed for the note: the word, the ayah, the line, the hadith; and the page it is on. */
const WORDS = '[data-aya], [data-verse], [data-poetry-row], [data-hadith-id], [data-cue]';
const PAGE = '[data-quran-slot], [data-poetry-poem], [data-hadith-id], [data-lecture-transcript]';
interface Pressed { x: number; y: number; word: Element | null; /** The column of a hadith that was pressed: its words are beside a translation, which the box may lie on. */ column?: Element | null }

export function NoteSidePanel() {
  const [request, setRequest] = useState<(NotePanelRequest & { near: Pressed | null; session: number }) | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const pressed = useRef<Pressed | null>(null);
  const pinned = useRef(false);
  useEffect(() => {
    const press = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      // The menu the note was chosen from is not the passage.
      if (!target || target.closest(NOTE_BOX_PARTS)) return;
      pressed.current = { x: event.clientX, y: event.clientY, word: target.closest(WORDS), column: target.closest('.sunnah-hadith .sunnah-parallel > *') };
      if (!pinned.current) setRequest(null);
    };
    window.addEventListener('pointerdown', press, true);
    return () => window.removeEventListener('pointerdown', press, true);
  }, []);
  useEffect(() => {
    const open = (event: Event) => {
      opener.current = document.activeElement as HTMLElement | null;
      pinned.current = false;
      const detail = (event as CustomEvent<NotePanelRequest>).detail;
      setRequest(before => ({ ...detail, near: pressed.current, session: (before?.session ?? 0) + 1 }));
    };
    window.addEventListener(NOTE_PANEL_EVENT, open);
    return () => window.removeEventListener(NOTE_PANEL_EVENT, open);
  }, []);
  if (!request) return null;
  const close = () => {
    setRequest(null);
    if (opener.current?.isConnected) opener.current.focus({ preventScroll: true });
  };
  return <PassageNote key={request.session} request={request} near={request.near} onClose={close} onPinned={value => { pinned.current = value; }} />;
}

/** What is highlighted when a colour is chosen: the ayah or its word, the line or its word, the hadith. */
function markLocation(target: string): string | null {
  const quran = parseQuranTarget(target);
  if (quran) return quran.word ? quranRangeLocation(quran.profile, { surah: quran.surah, ayah: quran.from, word: quran.word }, { surah: quran.surah, ayah: quran.to, word: quran.lastWord ?? quran.word }) : target;
  // Several words of a line have no colour of their own yet: the line has it. A hadith's highlight is known by its words.
  const poetry = parsePoetryTarget(target);
  if (poetry) return poetry.lastWord ? passageTarget(target) : target;
  return target.startsWith('sunnah:') ? passageTarget(target) : null;
}
const cardKind = (target: string): CardSourceKind => target.startsWith('quran:') ? 'quran' : target.startsWith('sunnah:') ? 'hadith' : target.startsWith('poetry:') ? 'poetry' : 'note';
/** The kind of a personal comment, or null for a note. */
const kindOf = (note: StudyNote): CommentaryKind | null => note.sourceRef?.startsWith('commentary:') ? COMMENTARY_KINDS.find(kind => note.sourceRef!.endsWith(`:${kind}`)) ?? null : null;

function PassageNote({ request, near, onClose, onPinned }: { request: NotePanelRequest; near: Pressed | null; onClose: () => void; onPinned: (pinned: boolean) => void }) {
  const { notes, ready } = useStudyNotes();
  // Opened to read: the note that is there is the one in the box. The list is read first, so that no empty box flashes by.
  const [chosen, setChosen] = useState<string | null>(null);
  const existing = notesForTarget(notes.filter(note => !note.tags.includes('bookmark')), request.target);
  const [fresh] = useState(() => crypto.randomUUID());
  if (request.reading && !ready) return null;
  const id = chosen ?? (request.reading ? existing.find(note => Boolean(kindOf(note)) === Boolean(request.comment))?.id ?? existing[0]?.id : undefined) ?? fresh;
  return <PassageBox key={id} id={id} note={existing.find(note => note.id === id)} others={existing.filter(note => note.id !== id)} request={request} near={near} onChoose={setChosen} onClose={onClose} onPinned={onPinned} />;
}

function PassageBox({ id, note: found, others, request, near, onChoose, onClose, onPinned }: {
  id: string; note?: StudyNote; others: StudyNote[]; request: NotePanelRequest; near: Pressed | null; onChoose: (id: string) => void; onClose: () => void; onPinned: (pinned: boolean) => void;
}) {
  const { t, lang } = useThemeLanguage();
  const { books } = useWorkspaceLibrary();
  useSourceFacts([request.target]);
  const [opened] = useState(found);
  const [source] = useState(() => opened ? noteSource(opened.content, passageOf(request.target)) : null);
  const commentKind = opened ? kindOf(opened) : request.comment ? 'reflection' : null;
  const [kind, setKind] = useState<CommentaryKind | null>(commentKind);
  const kindRef = useRef(kind);
  const from = cite(request.target, request.label, { lang, t, books });
  const word = wordsOfTarget(request.target) ? request.text?.trim() || request.label.split(' · ').at(-1)!.trim() : '';
  const [help, setHelp] = useState<NoteHelp | null>(null);
  useEffect(() => {
    let alive = true;
    void noteHelp(request.target, word, lang, t).then(value => { if (alive) setHelp(value); }, () => {});
    return () => { alive = false; };
  }, [request.target, word, lang, t]);

  const location = markLocation(request.target);
  const highlights = usePassageHighlights(location ?? 'none:');
  const mark = highlights.find(item => item.location === location && (!request.target.startsWith('sunnah:') || !word || sameWords(item.quotedText, word)));
  const highlightActions = usePassageHighlightActions();
  const paint = async (tone: string) => {
    if (!location) return;
    if (mark) await highlightActions.remove([mark.id]);
    // The colour it has already is taken off again.
    if (mark?.color !== tone) await highlightActions.save(location, tone as PassageHighlightColor, word || request.text?.trim() || passageOf(request.target));
  };

  const revision = useRef<number | undefined>(opened?.revision ?? (opened ? undefined : 0));
  const lead = source?.lead ?? (opened ? '' : [studyLinkText(request.target, request.label, request.embed), quotation(request.text)].filter(Boolean).join('\n\n'));
  const whole = (words: string) => lead ? withSource({ lead }, words) : words;
  /** The title and the hashtags this box gave the note: they go on following its words. */
  const given = useRef<{ title: string | null; tags: string[] }>({ title: null, tags: [] });
  const save = async (words: string) => {
    if (kindRef.current) {
      const reference = (opened?.commentRef ?? opened?.sourceRef)?.slice('commentary:'.length).replace(/:[^:]+$/u, '') ?? request.comment!;
      const saved = await window.electronAPI.commentary.save({ ...(revision.current ? { id: commentId.current ?? id } : {}), reference, kind: kindRef.current, text: words, expectedRevision: revision.current || undefined });
      commentId.current = saved.id; setOwn(saved.id); revision.current = saved.revision;
      window.dispatchEvent(new CustomEvent('baglib:notes-changed'));
      return;
    }
    const content = whole(words);
    // A title the user gave stays; one that was the note's first words goes on being that.
    // Both are the note's as it is now: a title or a tag given in the Notes screen meanwhile is not put back (KEY-913).
    const own = live?.title && live.title !== given.current.title && !titleIsDerived(live.title, live.content, [from], live === opened ? source : noteSource(live.content, passageOf(request.target))) ? live.title : '';
    const title = own || studyNoteHeading(words) || from, hashtags = noteHashtags(words);
    const theirs = (live?.tags ?? []).filter(tag => !given.current.tags.includes(tag));
    const saved = await window.electronAPI.studyNotes.save({ id, title, content, aliases: live?.aliases ?? [], tags: [...new Set([...theirs, ...hashtags])], workId: live?.workId, expectedRevision: revision.current });
    revision.current = saved.revision;
    given.current = { title: own ? null : title, tags: hashtags.filter(tag => !theirs.includes(tag)) };
    window.dispatchEvent(new CustomEvent('baglib:notes-changed', { detail: { action: 'save', note: saved } }));
  };
  // Changed in the Notes screen meanwhile: what is written here next follows that.
  useEffect(() => { if (found?.revision !== undefined && found.revision > (revision.current ?? -1)) revision.current = found.revision; }, [found]);
  const commentId = useRef<string | null>(opened?.id ?? null);
  // A comment gets its id when it is first kept; it is not one of the earlier ones.
  const [own, setOwn] = useState<string | null>(null);
  const earlier = others.filter(note => note.id !== own);
  const removeWithUndo = useUndoFeedback();
  const kept = () => commentId.current ?? (revision.current ? id : null);
  const remove = async () => {
    const known = kept();
    if (known) await removeWithUndo(known, () => kindRef.current ? window.electronAPI.commentary.remove(known) : window.electronAPI.studyNotes.remove(known), () => { window.dispatchEvent(new CustomEvent('baglib:notes-changed')); });
    onClose();
  };
  const live = found ?? opened;
  // What this box put over the words is taken off again as it was put, also when the source's text is not known.
  const words = !live ? '' : lead && live.content.startsWith(lead) ? live.content.slice(lead.length).replace(/^(?:[ \t]*\n)+/u, '') : noteSource(live.content, passageOf(request.target))?.body ?? live.content;
  const current = useRef(words);
  const changeKind = async (next: CommentaryKind) => { kindRef.current = next; setKind(next); if (current.current.trim()) await save(current.current); };
  const menu: MenuItemProps[] = [
    ...(kind ? [{ id: 'note-kind', label: t('commentaryKind'), icon: <PenLine className="size-4" />, children: COMMENTARY_KINDS.map(item => ({ id: `note-kind-${item}`, label: t(KINDS[item]), icon: item === kind ? <Check className="size-4" /> : <span className="inline-block size-4" />, onClick: () => changeKind(item) })) }] : []),
    { id: 'note-delete', label: t('delete'), icon: <Trash2 className="size-4" />, danger: true, onClick: remove },
  ];
  const place = (): { words: Area; page: Area | null } => {
    const element = near?.word?.isConnected ? near.word : null, area = element?.getBoundingClientRect();
    const page = element?.closest(PAGE)?.getBoundingClientRect() ?? null;
    if (!near) return { words: { left: window.innerWidth / 2 - 160, right: window.innerWidth / 2 + 160, top: window.innerHeight / 4, bottom: window.innerHeight / 4 }, page: null };
    const column = near.column?.isConnected ? near.column.getBoundingClientRect() : null;
    if (column && column.width < window.innerWidth * 0.6) return { words: { left: column.left, right: column.right, top: Math.max(column.top, 0), bottom: Math.min(column.bottom, window.innerHeight) }, page };
    // A long passage is not the words that were pressed: the box opens by the line that was.
    return { words: area && area.height > 0 && area.height < 160 ? area : { left: near.x - 60, right: near.x + 60, top: near.y - 22, bottom: near.y + 22 }, page };
  };
  const date = (value: string) => { try { return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', { dateStyle: 'medium' }).format(new Date(value)); } catch { return ''; } };

  return <NoteBox label={t(kind ? 'commentOne' : 'notePanelTitle')} cite={from} help={help} place={place} words={words} level={150} host={document.fullscreenElement}
    marks={{ 'data-note-side-panel': true, 'data-note-target': request.target, 'data-note-id': opened?.id }}
    save={async value => { current.current = value; await save(value); }} onEmptied={() => void remove()} onClose={onClose} onPinned={onPinned}
    onOpenNotes={value => openStudyNote(kept() ? { id: kept()! } : { content: `${whole(value)}\n\n` })}
    tone={mark?.color ?? null} onTone={location ? tone => void paint(tone) : undefined}
    badge={kind && kind !== 'reflection' ? <span className="truncate rounded-full bg-text/7 px-2 text-[13px] text-text-muted">{t(KINDS[kind])}</span> : undefined}
    card={{ kind: cardKind(request.target), ref: request.target, label: from }} passage={word || request.text?.trim() || passageOf(request.target)} voiceOwner={`note:${id}`} more={menu}>
    {earlier.length > 0 && <section aria-label={t('notePanelExisting')} className="border-t border-border/70 px-1.5 pb-1.5 pt-1.5">
      <h3 className="px-2 font-sans text-[13px] font-normal text-text-muted">{t('notePanelExisting')}</h3>
      <ul data-note-panel-list>
        {earlier.map(note => <li key={note.id}><button type="button" data-note-panel-note={note.id} onClick={() => onChoose(note.id)} className="block w-full rounded-lg px-2 py-1 text-start hover:bg-text/7 focus-visible:outline-2 focus-visible:outline-focus">
          <span dir="auto" className="line-clamp-2 leading-relaxed">{studyNoteExcerpt(noteSource(note.content, passageOf(request.target))?.body ?? note.content.replace(/^(?:\s*!?\[\[[^\]]*\]\])+/u, ''), 220) || note.title}</span>
          <span className="block text-[13px] text-text-muted">{date(note.updatedAt)}</span>
        </button></li>)}
      </ul>
    </section>}
  </NoteBox>;
}

