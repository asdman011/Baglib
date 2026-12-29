'use client';
import React, { useEffect, useState } from 'react';
import { useTabView, useThemeLanguage, useWorkspaceOverlayActions } from '../context/WorkspaceContext';
import { Modal } from '../ui/Modal';

import { matchesShortcut } from './shortcuts';
import { ShortcutList } from './ShortcutList';
import { focusScreenSearch, moveArea, pressScreenNew } from './screen-areas';
import { windowOpen } from './use-screen-shortcuts';
import { openSettingsWindow } from '../../utils/settings-navigation';
import { NoteSidePanel } from '../notes/NoteSidePanel';
import { openStudyNote } from '../../utils/study-navigation';
import { studyLinkText } from '../../../shared/study-notes';
import type { StudyNote } from '../../../shared/study-notes';
import { moveHadithReflections } from '../../libs/hadith-reflections';
export function ActionOverlays() {
    const { t } = useThemeLanguage();
    const { viewMode } = useTabView();
    const { setCommandPaletteOpen } = useWorkspaceOverlayActions();
    const [help, setHelp] = useState(false);
    const [status, setStatus] = useState<'studyActionFailed' | 'ctxActionDone' | null>(null);
    const [link, setLink] = useState<{
        target: string;
        label: string;
    } | null>(null);
    const [notes, setNotes] = useState<StudyNote[]>([]);
    useEffect(() => { void moveHadithReflections(); }, []);
    useEffect(() => {
        const key = (event: KeyboardEvent) => { if (matchesShortcut(event, 'help', viewMode)) {
            event.preventDefault();
            setHelp(true);
        }
        else if (matchesShortcut(event, 'settings', viewMode)) {
            event.preventDefault();
            openSettingsWindow();
        }
        else if (!windowOpen()) {
            // KEY-952: the same few keys on every screen: find, new, and from one part of the window to the next.
            const search = matchesShortcut(event, 'screen-find', viewMode) || matchesShortcut(event, 'screen-find-slash', viewMode);
            if (search && (focusScreenSearch() || (setCommandPaletteOpen(true), true))
                || matchesShortcut(event, 'screen-new', viewMode) && pressScreenNew()
                || event.key === 'F6' && !event.ctrlKey && !event.altKey && moveArea(event.shiftKey ? -1 : 1))
                event.preventDefault();
        } };
        const show = () => setHelp(true);
        const failed = () => setStatus('studyActionFailed');
        const done = () => setStatus('ctxActionDone');
        const choose = (event: Event) => {
            setLink((event as CustomEvent).detail);
            void window.electronAPI.studyNotes.list().then(setNotes).catch(failed);
        };
        window.addEventListener('keydown', key);
        window.addEventListener('baglib:shortcut-help', show);
        window.addEventListener('baglib:action-failed', failed);
        window.addEventListener('baglib:context-action-done', done);
        window.addEventListener('baglib:link-passage', choose);
        return () => { window.removeEventListener('keydown', key); window.removeEventListener('baglib:shortcut-help', show); window.removeEventListener('baglib:action-failed', failed); window.removeEventListener('baglib:context-action-done', done); window.removeEventListener('baglib:link-passage', choose); };
    }, [viewMode, setCommandPaletteOpen]);
    useEffect(() => { if (!status)
        return; const timer = setTimeout(() => setStatus(null), 4000); return () => clearTimeout(timer); }, [status]);
    const attach = async (note: StudyNote) => {
        if (!link)
            return;
        try {
            await window.electronAPI.studyNotes.save({ ...note, expectedRevision: note.revision, content: `${note.content}\n\n${studyLinkText(link.target, link.label)}` });
            window.dispatchEvent(new CustomEvent('baglib:notes-changed'));
            openStudyNote({ id: note.id });
            setLink(null);
        }
        catch {
            setStatus('studyActionFailed');
        }
    };
    return <>
    <NoteSidePanel />
    <Modal open={help} onClose={() => setHelp(false)} title={t('keyboardShortcutsTitle')}>
      <p className="mb-3 text-sm leading-relaxed">{t('ctxShortcutTip')}</p>
      <ShortcutList t={t} here={viewMode} />
    </Modal>
    <Modal open={!!link} onClose={() => setLink(null)} title={t('ctxChooseNote')}>
      <div className="space-y-2">{notes.map(note => <button key={note.id} type="button" className="block w-full rounded-lg border border-border p-3 text-start" onClick={() => void attach(note)}>{note.title || note.content.slice(0, 80)}</button>)}{!notes.length && <button type="button" onClick={() => { if (link)
        openStudyNote({ content: studyLinkText(link.target, link.label) }); setLink(null); }}>{t('studyNewNote')}</button>}</div>
    </Modal>
    {status && <p role="status" className="fixed bottom-4 inset-x-4 z-[210] mx-auto w-fit rounded-xl border border-border bg-surface p-3 text-sm text-text shadow-lg">{t(status)}</p>}
  </>;
}
