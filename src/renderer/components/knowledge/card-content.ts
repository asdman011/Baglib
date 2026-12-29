import { useEffect, useMemo, useState } from 'react';
import { DEFAULT_CONTEXT_CLOZE_TEMPLATE, contextClozeCardFields, renderTemplate } from '../../../shared/revision/template-engine';
import type { CardNote, CardNoteTemplate, CardNoteType } from '../../../shared/types/card-notes';
import type { KnowledgeCard } from '../../../shared/types/knowledge-cards';
import { isTemplateHtml } from './SafeCardRenderer';

/** What a card shows in front and behind, made from its note where it has one: the same in a review and in the list. */
export function useCardContent(card: Pick<KnowledgeCard, 'id' | 'front' | 'back' | 'noteId' | 'ord'> | null | undefined, typedAnswer = '', version = 0) {
  const [loaded, setLoaded] = useState<{ note: CardNote | null; noteType: CardNoteType | null }>({ note: null, noteType: null });
  const noteId = card?.noteId;
  useEffect(() => {
    let alive = true;
    const api = window.electronAPI?.cardNotes;
    const read = noteId && api
      ? Promise.all([api.getNote(noteId), api.listTypes()]).then(([note, types]) => ({ note: note ?? null, noteType: types.find((type: CardNoteType) => type.id === note?.noteTypeId) ?? null }))
      : Promise.resolve({ note: null, noteType: null });
    void read.catch(() => ({ note: null, noteType: null })).then(value => { if (alive) setLoaded(value); });
    return () => { alive = false; };
  }, [card?.id, noteId, version]);
  const { note, noteType } = loaded;
  const content = useMemo(() => {
    if (!card) return { front: '', back: '', css: '' };
    const currentNote = note && note.id === card.noteId ? note : null;
    const currentNoteType =
      currentNote && noteType && noteType.id === currentNote.noteTypeId ? noteType : null;

    if (currentNote && currentNoteType) {
      try {
        const cardOrd = card.ord ?? 0;
        let template: Pick<CardNoteTemplate, 'ord' | 'name' | 'front' | 'back'> | undefined =
          currentNoteType.templates[cardOrd];
        let clozeNum = cardOrd + 1;

        if (currentNoteType.kind === 'cloze') {
          template = currentNoteType.templates[0] || {
            ord: 0,
            name: 'Cloze',
            front: '{{cloze:Text}}',
            back: '{{cloze:Text}}<br>{{Back Extra}}',
          };
        } else if (currentNoteType.kind === 'context_cloze') {
          template = currentNoteType.templates[0] || DEFAULT_CONTEXT_CLOZE_TEMPLATE;
        }

        if (template) {
          let fields = { ...currentNote.fields };
          if (currentNoteType.kind === 'context_cloze') {
            const cardFields = contextClozeCardFields(fields, cardOrd);
            if (cardFields) {
              fields = cardFields;
              clozeNum = 1;
            }
          }
          const frontHtml = renderTemplate(template.front, { fields, cardOrd, clozeNum }, 'front');
          const backHtml = renderTemplate(
            template.back,
            { fields, cardOrd, clozeNum, frontRendered: frontHtml, typedAnswer },
            'back',
          );
          return { front: frontHtml, back: backHtml, css: currentNoteType.css };
        }
      } catch {
        // Fallback to card front/back
      }
    }

    return {
      front: card.front,
      back: card.back || card.front,
      css: '',
    };
  }, [card, note, noteType, typedAnswer]);
  return { note, noteType, content, useTemplate: Boolean(content.css || isTemplateHtml(content.front) || isTemplateHtml(content.back)) };
}
