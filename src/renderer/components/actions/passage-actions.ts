'use client';
import type { CardSourceKind } from '../../../shared/types/knowledge-cards';
import type { CommentaryKind } from '../../../shared/personal-commentary';
export async function addPassageToSrs(input: {
    text: string;
    sourceKind: CardSourceKind;
    sourceRef: string;
    sourceLabel: string;
    language: string;
    workId?: string;
}) {
    const card = await window.electronAPI.knowledgeCards.save({ front: input.sourceLabel, back: input.text, sourceKind: input.sourceKind, sourceRef: input.sourceRef, sourceLabel: input.sourceLabel, language: input.language, workId: input.workId });
    // Save can return a previously existing card. Keep it intact if scheduling fails so retry is safe.
    await window.electronAPI.knowledgeCards.setMemorizing(card.id, true);
    window.dispatchEvent(new CustomEvent('baglib:knowledge-card-saved'));
    window.dispatchEvent(new CustomEvent('baglib:context-action-done'));
    return card;
}
/** KEY-337: a note on a passage opens beside the text (NoteSidePanel), never by switching to the Notes tab. */
export const NOTE_PANEL_EVENT = 'baglib:note-panel';
export interface NotePanelRequest { target: string; label: string; text?: string; embed?: boolean; /** Opened to read what is there: the notes stand first. */ reading?: boolean; /** A personal comment on this reference (`quran:2:255`, `hadith:12`) instead of a note. */ comment?: string; /** What kind of comment it begins as. */ kind?: CommentaryKind; /** The note on the passage that is opened. */ open?: string }
export function passageNote(target: string, label: string, text = '', embed = false, reading = false) {
    window.dispatchEvent(new CustomEvent<NotePanelRequest>(NOTE_PANEL_EVENT, { detail: { target, label, text, embed, ...(reading ? { reading } : {}) } }));
}
export async function linkPassageToNote(target: string, label: string) {
    window.dispatchEvent(new CustomEvent('baglib:link-passage', { detail: { target, label } }));
}
export async function sharePassage(text: string) {
    const result = await window.electronAPI.sunnah.share(text);
    if (!result.ok)
        throw new Error(result.error);
}
/** The user's own comment on an ayah or a hadith, in the note box; `target` and `label` name the passage as its notes do. */
export function openPassageComment(reference: string, target: string, label: string, reading = false, text = '', kind?: CommentaryKind) {
    window.dispatchEvent(new CustomEvent<NotePanelRequest>(NOTE_PANEL_EVENT, { detail: { target, label, comment: reference, ...(kind ? { kind } : {}), ...(text ? { text } : {}), ...(reading ? { reading } : {}) } }));
}
/** One of the notes that are already on the passage, to read it or go on writing in it. */
export function openPassageNote(target: string, label: string, id: string) {
    window.dispatchEvent(new CustomEvent<NotePanelRequest>(NOTE_PANEL_EVENT, { detail: { target, label, open: id } }));
}
