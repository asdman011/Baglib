'use client';
// KEY-703: the poet of every poem the notes link to, so poetry notes are filed Poetry › poet › poem.
// Looks each poem up once per session; a poem the poetry pack does not have stays filed under its own folder.

import { useEffect, useMemo, useState } from 'react';
import { noteTargets } from '../../shared/note-targets';
import { poemOfTarget, type TreeNote } from '../../shared/notes-tree';

type Poet = { id: string; name: string };
const cache = new Map<string, Poet>();

export function usePoemPoets(notes: readonly TreeNote[]): ReadonlyMap<string, Poet> {
  const poemIds = useMemo(() => {
    const ids = new Set<string>();
    for (const note of notes) for (const target of noteTargets(note)) {
      const poem = poemOfTarget(target);
      if (poem) ids.add(poem);
    }
    return [...ids].sort();
  }, [notes]);
  const key = poemIds.join(',');
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const missing = poemIds.filter(id => !cache.has(id));
    const api = typeof window !== 'undefined' ? window.electronAPI?.poetry : undefined;
    if (!missing.length || !api?.detail) return;
    let alive = true;
    void Promise.all(missing.map(async id => {
      try {
        const result = await api.detail(Number(id));
        // Only a found poem is remembered, so poems show under their poet once the pack is installed.
        if (result.ok && result.data) cache.set(id, { id: String(result.data.poet_id), name: result.data.poet_name });
      } catch {
        // Unknown for now; the poem keeps its own folder.
      }
    })).then(() => { if (alive) setVersion(value => value + 1); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return useMemo(() => {
    const map = new Map<string, Poet>();
    for (const id of poemIds) {
      const poet = cache.get(id);
      if (poet) map.set(id, poet);
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, version]);
}
