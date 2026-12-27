import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ScanSession } from '../../../../shared/book-scanner';
import { changeBook, changeRow, joinChanges, type BookChange, type PaperBooks, type RowPlace } from '../../../../shared/paper-books';
import { cutCover } from '../scan/page-maker';

const api = () => window.electronAPI.bookScanner;
interface Unsent { row?: RowPlace; books: Record<string, BookChange> }
const NOTHING: Unsent = { books: {} };
/** Covers being cut out now, so that none is cut twice. */
const cutting = new Set<string>();

/**
 * KEY-854: the list of paper books. What the reader types shows at once and is written a moment later, so a photo that
 * arrives in between never takes a letter back.
 */
export function usePaperBooks() {
  const [books, setBooks] = useState<PaperBooks | null>(null);
  const [fault, setFault] = useState<unknown>(null);
  const [unsent, setUnsent] = useState<Unsent>(NOTHING);
  const [phone, setPhone] = useState({ connected: false, stopped: false });
  const waiting = useRef<Unsent>(NOTHING), timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const id = books?.session.id, kept = books?.session;
  const take = useCallback((session: ScanSession) => setBooks(before => before && before.session.id === session.id ? { ...before, session } : before), []);
  const put = useCallback((next: Unsent) => { waiting.current = next; setUnsent(next); }, []);

  useEffect(() => {
    let alive = true;
    api().open().then(found => { if (alive) setBooks(found); }, error => { console.error('[books]', error); if (alive) setFault(error); });
    return () => { alive = false; void api()?.phoneStop?.(); };
  }, []);
  useEffect(() => {
    if (!id) return;
    const offs = [api().onChange(take), api().onPhone(state => { if (state.id === id) setPhone({ connected: state.connected, stopped: !!state.stopped }); })];
    return () => { for (const off of offs) off(); };
  }, [id, take]);

  /** Every cover that has just come is cut out of its photo. */
  useEffect(() => {
    if (!kept) return;
    for (const { id: item, fresh, crop, cut = 0 } of kept.items) {
      const key = `${kept.id} ${item} ${cut}`;
      if (!fresh || cutting.has(key)) continue;
      cutting.add(key);
      void (async () => {
        try {
          const cover = await cutCover(await api().picture(kept.id, item, 'raw'), crop).catch(error => { console.error('[books] cover', error); return null; });
          await api().trimmed(kept.id, item, cover, cut);
        } catch (error) { console.error('[books]', error); } finally { cutting.delete(key); }
      })();
    }
  }, [kept]);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    const sent = waiting.current;
    if (!id || !sent.row && !Object.keys(sent.books).length) return;
    let session: ScanSession | null = null;
    if (sent.row) session = await api().setRow(id, sent.row);
    for (const [item, change] of Object.entries(sent.books)) session = await api().change(id, item, change);
    const now = waiting.current;
    if (session) take(session);
    // What was changed again meanwhile is still to be sent.
    put({ row: now.row === sent.row ? undefined : now.row, books: Object.fromEntries(Object.entries(now.books).filter(([item, change]) => sent.books[item] !== change)) });
  }, [id, put, take]);
  const last = useRef(flush);
  useEffect(() => { last.current = flush; }, [flush]);
  useEffect(() => () => { void last.current(); }, []);
  const soon = useCallback((now?: boolean) => { clearTimeout(timer.current); timer.current = setTimeout(() => void last.current().catch(error => console.error('[books] change', error)), now ? 0 : 300); }, []);

  const change = useCallback((item: string, wish: BookChange) => { const before = waiting.current; put({ ...before, books: { ...before.books, [item]: joinChanges(before.books[item], wish) } }); soon(wish.lookUp || wish.coverChoice !== undefined); }, [put, soon]);
  const session = useMemo(() => {
    if (!kept) return null;
    const moved = unsent.row ? changeRow(kept, unsent.row) : kept;
    return Object.keys(unsent.books).length ? { ...moved, items: moved.items.map(item => unsent.books[item.id] ? changeBook(item, unsent.books[item.id]) : item) } : moved;
  }, [kept, unsent]);
  const setRow = useCallback((wish: RowPlace) => { const before = waiting.current, base = before.row ?? (kept ? { ...kept.stamp, first: kept.first } : {}); put({ ...before, row: { ...base, ...wish } }); soon(); }, [kept, put, soon]);
  return { books, session, fault, phone, setPhone, take, change, setRow, flush };
}
export type PaperBookList = ReturnType<typeof usePaperBooks>;
