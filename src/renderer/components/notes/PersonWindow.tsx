'use client';
import { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { Modal } from '../ui/Modal';
import { noteFieldLabel } from '../knowledge/note-type-labels';
import type { PersonDetail } from '../../../shared/types/dictionary';
import { PERSON_OPEN } from '../../utils/study-navigation';

/** The person behind a link made with @ in a note (KEY-868): what BagLib knows, and their books in the library. */
export function PersonWindow() {
  const { books, openBookForReading, t } = useWorkspace();
  const [person, setPerson] = useState<PersonDetail | null>(null);
  useEffect(() => {
    const open = (event: Event) => setPerson((event as CustomEvent<PersonDetail>).detail);
    window.addEventListener(PERSON_OPEN, open);
    return () => window.removeEventListener(PERSON_OPEN, open);
  }, []);
  if (!person) return null;
  const close = () => setPerson(null);
  const works = books.filter(book => person.works.includes(book.id));
  const type = { id: person.role === 'narrator' ? 'stock-narrator' : 'stock-person' };
  return <Modal open onClose={close} size="lg" title={<bdi>{person.name}</bdi>} description={t(person.role === 'narrator' ? 'slashPersonNarrator' : 'slashPersonScholar')}>
    <div data-person-window className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto">
      {person.lines.map(line => <div key={`${line.label}${line.text}`}>
        {line.label && <p className="text-xs font-semibold text-muted">{noteFieldLabel(type, line.label, t)}</p>}
        <p dir="auto" className="whitespace-pre-line text-sm leading-relaxed text-main">{line.text}</p>
      </div>)}
      {!person.lines.length && !works.length && <p className="text-sm text-muted">{t('personNothingMore')}</p>}
      {works.length > 0 && <section>
        <h3 className="mb-1 text-xs font-semibold text-muted">{t('personBooksHere')}</h3>
        <ul className="flex flex-col">
          {works.map(book => <li key={book.id}>
            <button type="button" data-person-book={book.id} onClick={() => { close(); openBookForReading(book); }}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-start text-sm text-main hover:bg-canvas focus-visible:outline-2 focus-visible:outline-focus cursor-pointer">
              <BookOpen className="size-4 shrink-0 text-muted" aria-hidden="true" /><bdi className="min-w-0 truncate">{book.title}</bdi>
            </button>
          </li>)}
        </ul>
      </section>}
    </div>
  </Modal>;
}
