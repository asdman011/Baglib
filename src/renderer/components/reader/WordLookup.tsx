'use client';

/**
 * Baglib — Alt + click a word anywhere you read to see its meaning (KEY-595). Replaces the Reading pad:
 * the same small card (top dictionary results, "Add to revision", "Open in the dictionary window"), but on
 * the text you are already reading: books (also inside the EPUB frames), Quran, Sunnah, poetry, articles
 * and notes. Text pasted from outside BagLib can be read the same way by pasting it into a note.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookA, Layers, Loader2, X } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import type { AggregateDictionaryLookupResult } from '../../../shared/types/dictionary';
import { OPEN_DICTIONARY_EVENT, revisionMeaning } from '../../../shared/dictionary-features';
import { lookupForms, readableWord, wordAround, wordFromPieces, type TextPiece } from '../../../shared/word-at-point';

interface Card {
  word: string;
  /** Other spellings to look up when the first finds nothing (PDF text layers). */
  alternatives: string[];
  x: number;
  y: number;
  result: AggregateDictionaryLookupResult | null;
  status: string | null;
  failed: boolean;
}

const isArabic = (text: string) => /[؀-ۿ]/u.test(text);
const CARD_WIDTH = 352;

const ARABIC_LETTER_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/gu;
const LATIN_LETTER_RE = /[A-Za-z\u00C0-\u024F\u1E00-\u1EFF]/gu;
const ARABIC_RUN_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]+(?:[ \t]+[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]+)*/gu;
const ENGLISH_TARGET_DICT_IDS = new Set(['arlex-hanswehr', 'arlex-lane', 'arlex-direct']);
const LRM = '\u200E';
const RLI = '\u2067';
const PDI = '\u2069';

/**
 * Determines the base reading direction of a dictionary definition (KEY-935).
 * English-target dictionaries (explicit `targetLang === 'en'`, built-in bilingual lexicons,
 * or clearly mostly Latin text) run LTR even when they begin with an Arabic headword.
 */
export function definitionDirection(
  definitionText: string,
  options?: { dictId?: string; targetLang?: string }
): 'ltr' | 'rtl' {
  const target = options?.targetLang?.trim().toLowerCase();
  if (target === 'en' || target?.startsWith('en-')) return 'ltr';
  if (target === 'ar' || target?.startsWith('ar-')) return 'rtl';
  if (options?.dictId && ENGLISH_TARGET_DICT_IDS.has(options.dictId)) return 'ltr';

  const arabicCount = (definitionText.match(ARABIC_LETTER_RE) ?? []).length;
  const latinCount = (definitionText.match(LATIN_LETTER_RE) ?? []).length;
  if (latinCount > 0 && latinCount >= arabicCount * 1.5) return 'ltr';
  if (arabicCount > 0) return 'rtl';
  return 'ltr';
}

/**
 * Isolates Arabic runs inside plain LTR explanation text with Unicode RLI/PDI and marks
 * each non-empty line with LRM so `dir="auto"` containers (such as revision cards) resolve LTR.
 */
export function formatLtrBidiText(text: string): string {
  if (!text) return text;
  return text
    .split('\n')
    .map((line) => {
      if (!line.trim()) return line;
      const isolated = line.includes(RLI)
        ? line
        : line.replace(ARABIC_RUN_RE, (run) => `${RLI}${run}${PDI}`);
      return isolated.startsWith(LRM) ? isolated : `${LRM}${isolated}`;
    })
    .join('\n');
}

/**
 * Wraps contiguous Arabic runs inside LTR definition HTML in `<bdi dir="rtl" lang="ar">`
 * without touching HTML tags or double-wrapping existing `<bdi>` elements.
 */
export function isolateArabicInLtrHtml(html: string): string {
  if (!html) return html;
  const parts = html.split(/(<[^>]+>)/gu);
  let bdiDepth = 0;
  return parts
    .map((part) => {
      if (part.startsWith('<')) {
        if (/^<bdi\b/iu.test(part) && !part.endsWith('/>')) bdiDepth++;
        else if (/^<\/bdi\s*>/iu.test(part) && bdiDepth > 0) bdiDepth--;
        return part;
      }
      if (bdiDepth > 0 || !part) return part;
      return part.replace(ARABIC_RUN_RE, (run) => `<bdi dir="rtl" lang="ar">${run}</bdi>`);
    })
    .join('');
}

/** The word in a PDF text layer under the pointer, judged by each box's and letter's real place on screen. */
function pdfWordAtPoint(layer: Element, x: number, y: number, offsetX: number, offsetY: number): { words: string[]; x: number; y: number } | null {
  const doc = layer.ownerDocument;
  const spans = [...layer.querySelectorAll('span')].filter(span => span.childNodes.length === 1 && span.firstChild?.nodeType === Node.TEXT_NODE && span.textContent);
  const boxes = spans.map(span => span.getBoundingClientRect());
  const pieces: TextPiece[] = spans.map((span, i) => ({ text: span.textContent ?? '', left: boxes[i].left, right: boxes[i].right, top: boxes[i].top, bottom: boxes[i].bottom }));
  // Boxes overlap; the narrowest box with letters under the pointer is the one meant.
  let hit = -1;
  pieces.forEach((piece, i) => {
    if (!piece.text.trim() || x < piece.left - 1 || x > piece.right + 1 || y < piece.top - 1 || y > piece.bottom + 1) return;
    if (hit < 0 || piece.right - piece.left < pieces[hit].right - pieces[hit].left) hit = i;
  });
  if (hit < 0) return null;
  const node = spans[hit].firstChild!;
  const text = pieces[hit].text;
  const range = doc.createRange();
  let offset = 0;
  let best = Infinity;
  for (let i = 0; i < text.length && i < 4000; i++) {
    range.setStart(node, i);
    range.setEnd(node, i + 1);
    const r = range.getBoundingClientRect();
    if (!r.width) continue;
    const distance = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
    if (distance < best) { best = distance; offset = i; }
    if (distance === 0) break;
  }
  const found = wordFromPieces(pieces, hit, offset);
  if (!found) return null;
  const box = pieces[hit];
  return { words: found.words, x: (box.left + box.right) / 2 + offsetX, y: box.bottom + 6 + offsetY };
}

/** The word under the pointer, in viewport coordinates of the top window. */
function wordAtPoint(doc: Document, x: number, y: number, offsetX: number, offsetY: number): { words: string[]; x: number; y: number } | null {
  const layer = doc.elementFromPoint(x, y)?.closest('.textLayer');
  if (layer) return pdfWordAtPoint(layer, x, y, offsetX, offsetY);
  const caret = (doc as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null }).caretPositionFromPoint?.(x, y);
  const range = caret ? null : doc.caretRangeFromPoint?.(x, y);
  const node = caret?.offsetNode ?? range?.startContainer;
  const offset = caret?.offset ?? range?.startOffset ?? 0;
  if (!node || node.nodeType !== Node.TEXT_NODE) return null;
  const found = wordAround(node.textContent ?? '', offset);
  if (!found) return null;
  const wordRange = doc.createRange();
  wordRange.setStart(node, found.start);
  wordRange.setEnd(node, found.end);
  const rect = wordRange.getBoundingClientRect();
  // A caret that snapped to a word far from the pointer (empty space, end of a line) is not a click on it.
  if (rect.width === 0 || x < rect.left - 4 || x > rect.right + 4 || y < rect.top - 4 || y > rect.bottom + 4) return null;
  return { words: [readableWord(found.word)], x: rect.left + rect.width / 2 + offsetX, y: rect.bottom + 6 + offsetY };
}

export function WordLookup() {
  const { t, dir, lang } = useThemeLanguage();
  const [card, setCard] = useState<Card | null>(null);
  const [dictTargetLangs, setDictTargetLangs] = useState<Record<string, string | undefined>>({});
  const cardRef = useRef<HTMLDivElement>(null);
  const seq = useRef(0);

  const lookUp = useCallback(
    (words: string[], x: number, y: number) => {
      const id = ++seq.current;
      const word = words[0];
      setCard({ word, alternatives: words.slice(1), x, y, result: null, status: null, failed: false });
      const api = window.electronAPI;
      if (!api?.dictionaryLookup) return;
      if (api.dictionaryList) {
        void Promise.resolve(api.dictionaryList(lang === 'en' ? 'en' : 'ar'))
          .then(items => {
            if (!Array.isArray(items)) return;
            const next: Record<string, string | undefined> = {};
            for (const item of items) next[item.id] = item.targetLang;
            setDictTargetLangs(next);
          })
          .catch(() => undefined);
      }
      void (async () => {
        let result: AggregateDictionaryLookupResult | null = null;
        let shown = word;
        search: for (const spelling of words) {
          for (const form of lookupForms(spelling)) {
            result = await api
              .dictionaryLookup(form, { lang: isArabic(form) ? 'ar' : 'en', uiLang: lang === 'en' ? 'en' : 'ar', includeWikipedia: false })
              .catch(() => null);
            if (seq.current !== id) return;
            if (result?.entries.length) { shown = spelling; break search; }
          }
        }
        // The spelling that the dictionary knows is the one shown.
        setCard(current => (current && current.word === word ? { ...current, word: shown, result: result ?? { query: word, candidates: [], entries: [], durationMs: 0 } } : current));
      })();
      void api.dictionaryFeatures?.addHistory({ word: lookupForms(word)[0] ?? word }).catch(() => undefined);
    },
    [lang]
  );

  useEffect(() => {
    const attached = new WeakSet<Document>();
    const listen = (doc: Document, frame: HTMLIFrameElement | null) => {
      if (attached.has(doc)) return;
      attached.add(doc);
      doc.addEventListener(
        'click',
        event => {
          if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) return;
          const target = event.target as Element | null;
          if (target?.closest?.('input, textarea, select, [data-word-lookup-card]')) return;
          const box = frame?.getBoundingClientRect();
          const found = wordAtPoint(doc, event.clientX, event.clientY, box?.left ?? 0, box?.top ?? 0);
          if (!found) return;
          // Alt + click on a link would otherwise download it.
          event.preventDefault();
          event.stopPropagation();
          lookUp(found.words, found.x, found.y);
        },
        true
      );
    };
    listen(document, null);
    // Book pages (EPUB) live in frames of the same origin; frames come and go as pages turn.
    const scan = () => {
      document.querySelectorAll('iframe').forEach(frame => {
        try {
          if (frame.contentDocument) listen(frame.contentDocument, frame);
        } catch {
          /* another origin: not ours to read */
        }
      });
    };
    scan();
    const timer = setInterval(scan, 1500);
    return () => clearInterval(timer);
  }, [lookUp]);

  useEffect(() => {
    if (!card) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent && event.key !== 'Escape') return;
      if (event.type === 'pointerdown' && cardRef.current?.contains(event.target as Node)) return;
      setCard(null);
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', close, true);
      window.removeEventListener('resize', close);
    };
  }, [card]);

  const addToRevision = async () => {
    const entry = card?.result?.entries[0];
    if (!card || !entry) return;
    try {
      const defDir = definitionDirection(entry.definitionText || entry.definitionHtml, {
        dictId: entry.dictId,
        targetLang: dictTargetLangs[entry.dictId],
      });
      const rawMeaning = revisionMeaning(entry.definitionText || entry.definitionHtml);
      const meaning = defDir === 'ltr' ? formatLtrBidiText(rawMeaning) : rawMeaning;
      const r = await window.electronAPI.lexiconDecks.quickAdd({ word: entry.headword || card.word, meaning, source: entry.dictTitle, kind: 'dictionary', deckId: null, reversed: true, language: lang === 'en' ? 'en' : 'ar' });
      if (!r.ok) throw new Error(r.error);
      window.dispatchEvent(new CustomEvent('baglib:knowledge-card-saved'));
      setCard(current => (current ? { ...current, status: t(r.data.duplicate ? 'quickAddAlreadyInDeck' : 'quickAddSavedToDeck', { deck: r.data.deckName }), failed: false } : current));
    } catch {
      setCard(current => (current ? { ...current, status: t('lexiconDeckFailed'), failed: true } : current));
    }
  };

  if (!card || typeof document === 'undefined') return null;
  const width = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const height = typeof window !== 'undefined' ? window.innerHeight : 800;
  const left = Math.max(12, Math.min(card.x - CARD_WIDTH / 2, width - CARD_WIDTH - 12));
  const top = card.y + 300 > height ? Math.max(12, card.y - 300 - 30) : card.y;

  return createPortal(
    <div
      ref={cardRef}
      role="dialog"
      dir={dir}
      aria-label={card.word}
      data-word-lookup-card={card.word}
      style={{ left, top, width: CARD_WIDTH }}
      className="fixed z-[300] max-h-72 overflow-y-auto rounded-2xl border border-subtle bg-surface p-3 text-sm text-main shadow-2xl"
    >
      <div className="mb-2 flex items-center gap-2">
        <span dir="auto" className="flex-1 font-reading text-lg font-bold leading-loose">{card.word}</span>
        <button
          type="button"
          data-word-lookup-open-dictionary
          onClick={() => { const word = lookupForms(card.word)[0] ?? card.word; setCard(null); window.dispatchEvent(new CustomEvent(OPEN_DICTIONARY_EVENT, { detail: word })); }}
          title={t('wordLookupOpenDictionary')}
          aria-label={t('wordLookupOpenDictionary')}
          className="rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-main"
        >
          <BookA className="size-4" />
        </button>
        <button type="button" onClick={() => setCard(null)} aria-label={t('dictionaryClose')} className="rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-main">
          <X className="size-4" />
        </button>
      </div>
      {!card.result ? (
        <p role="status" className="flex items-center gap-2 text-xs text-muted"><Loader2 className="size-3.5 animate-spin" />{t('dictionarySearching')}</p>
      ) : card.result.entries.length === 0 ? (
        <p className="text-xs text-muted">{t('dictionaryNoMatches')}</p>
      ) : (
        <>
          <ul className="space-y-2">
            {card.result.entries.slice(0, 3).map((entry, index) => {
              const defDir = definitionDirection(entry.definitionText, {
                dictId: entry.dictId,
                targetLang: dictTargetLangs[entry.dictId],
              });
              const displayText = defDir === 'ltr' ? formatLtrBidiText(entry.definitionText) : entry.definitionText;
              return (
                <li key={index} data-word-lookup-result={entry.dictId} className="rounded-xl border border-subtle bg-canvas/60 p-2">
                  <p className="mb-1 text-[11px] font-semibold text-muted" dir="auto">{entry.headword} · {entry.dictTitle}</p>
                  <p dir={defDir} className="line-clamp-4 text-xs leading-relaxed text-start">{displayText}</p>
                </li>
              );
            })}
          </ul>
          <button type="button" data-word-lookup-add onClick={() => void addToRevision()} className="mt-2 inline-flex items-center gap-1 rounded-lg border border-subtle px-2 py-1 text-xs font-semibold hover:bg-canvas">
            <Layers className="size-3" />
            <span>{t('quickAddToRevision')}</span>
          </button>
        </>
      )}
      {card.status && <p role={card.failed ? 'alert' : 'status'} className={`mt-2 text-xs ${card.failed ? 'text-danger' : 'text-emerald-600 dark:text-emerald-400'}`}>{card.status}</p>}
    </div>,
    document.body
  );
}
