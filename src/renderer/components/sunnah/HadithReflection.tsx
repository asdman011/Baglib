'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { SunnahTranslate } from './SunnahChapterView';
import type { TranslationKey } from '../../translations';
import { HadithReflectionNote, moveHadithReflections, oldReflection } from '../../libs/hadith-reflections';
import { WordsKeeper } from '../../libs/words-keeper';
import { registerCloseGuard } from '../../utils/close-guard';

const changed = () => { window.dispatchEvent(new CustomEvent('baglib:notes-changed')); };

/** KEY-902: the user's own words on a hadith, kept in the library as they are written. Key it by the hadith. */
export function HadithReflection({ target, hadithId, t }: { target: string; hadithId: string; t: SunnahTranslate }) {
  const [note] = useState(() => new HadithReflectionNote(target));
  const [text, setText] = useState('');
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<TranslationKey | null>(null);
  /** What stands in the box; `note.text` is what the library has. */
  const words = useRef('');
  const [keeper] = useState(() => new WordsKeeper(async value => { await note.save(value); changed(); }, state => {
    if (state === 'saved') setStatus('sunnahSaved');
    else if (state === 'failed') setStatus('sunnahSaveFailed');
    else if (state === 'writing') setStatus(null);
  }));

  const read = useCallback(async () => {
    try {
      await moveHadithReflections();
      if (words.current !== note.text) return;
      const before = note.text;
      const found = await note.read(() => oldReflection(hadithId));
      if (words.current !== before) return;
      words.current = found;
      setText(found);
      setReady(true);
      setStatus(current => current === 'sunnahReflectionUnread' ? null : current);
    } catch { setStatus('sunnahReflectionUnread'); }
  }, [note, hadithId]);

  /** Saves now; an emptied box takes its note to the trash. */
  const leaving = useRef(false);
  const leave = useCallback(async () => {
    await keeper.flush();
    if (words.current.trim() || !note.id || leaving.current) return;
    leaving.current = true;
    try { if (await note.remove()) { setStatus('sunnahReflectionRemoved'); changed(); } } catch { setStatus('sunnahSaveFailed'); } finally { leaving.current = false; }
  }, [keeper, note]);

  useEffect(() => {
    queueMicrotask(() => void read());
    const hidden = () => { if (document.visibilityState === 'hidden') void keeper.flush(); };
    const now = () => void keeper.flush();
    const again = () => void read();
    window.addEventListener('baglib:notes-changed', again);
    window.addEventListener('blur', now);
    document.addEventListener('visibilitychange', hidden);
    const guard = registerCloseGuard(async () => { await leave(); return true; });
    return () => {
      window.removeEventListener('baglib:notes-changed', again);
      window.removeEventListener('blur', now);
      document.removeEventListener('visibilitychange', hidden);
      guard();
      void leave();
    };
  }, [read, leave, keeper]);

  return <div>
    <label className="block mt-3"><span>{t('sunnahReflection')}</span><textarea data-hadith-reflection rows={2} dir="auto" value={text} readOnly={!ready} aria-busy={!ready} className="block w-full resize-y p-3 mt-2 rounded-lg border border-subtle bg-canvas leading-loose"
      onFocus={() => { if (!ready) void read(); }} onBlur={() => void leave()} onChange={event => { words.current = event.target.value; setText(event.target.value); setStatus(null); keeper.change(event.target.value); }} /></label>
    {status && <p role={status === 'sunnahSaved' || status === 'sunnahReflectionRemoved' ? 'status' : 'alert'} data-hadith-reflection-status className="mt-1.5 text-xs leading-relaxed text-muted">{t(status)}</p>}
  </div>;
}
