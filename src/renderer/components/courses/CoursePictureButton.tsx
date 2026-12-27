'use client';
// KEY-724: an optional picture for a lecture course or an own pathway, shown on Today's courses card.
import { useEffect, useState } from 'react';
import { ImagePlus, X } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { BookCoverThumbnail } from '../library/BookCoverThumbnail';
import { COURSE_PICTURES_KEY, coursePictureId, readCoursePictures, withCoursePicture, type CoursePictureKind } from '../../../shared/course-pictures';

const button = 'inline-flex items-center gap-1 rounded-lg border border-subtle px-2 py-1 text-xs leading-relaxed hover:bg-canvas disabled:opacity-40';

export function CoursePictureButton({ kind, id, title }: { kind: CoursePictureKind; id: string; title: string }) {
  const { t } = useThemeLanguage();
  const rowId = coursePictureId(kind, id);
  const [picture, setPicture] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    void window.electronAPI?.settings?.get?.(COURSE_PICTURES_KEY, {})
      .then(value => { if (alive) setPicture(readCoursePictures(value)[rowId] ?? null); })
      .catch(() => {});
    return () => { alive = false; };
  }, [rowId]);

  const keep = async (path: string | null) => {
    const current = readCoursePictures(await window.electronAPI.settings.get(COURSE_PICTURES_KEY, {}));
    await window.electronAPI.settings.set(COURSE_PICTURES_KEY, withCoursePicture(current, rowId, path));
    setPicture(path);
  };
  const run = async (work: () => Promise<void>) => {
    setBusy(true); setFailed(false);
    try { await work(); } catch { setFailed(true); } finally { setBusy(false); }
  };
  const choose = () => run(async () => {
    const path = await window.electronAPI.coursePictures.choose();
    if (path) await keep(path);
  });

  return <div data-course-picture={rowId} className="flex flex-wrap items-center gap-2">
    {picture && <BookCoverThumbnail url={picture} title={title} thumb="small" className="size-9 shrink-0 rounded-lg border border-subtle" />}
    <button type="button" data-course-picture-choose className={button} disabled={busy} onClick={() => void choose()}>
      <ImagePlus aria-hidden="true" className="size-3.5" />{t(picture ? 'coursePictureChange' : 'coursePictureChoose')}
    </button>
    {picture && <button type="button" data-course-picture-remove className={button} disabled={busy} onClick={() => void run(() => keep(null))}>
      <X aria-hidden="true" className="size-3.5" />{t('coursePictureRemove')}
    </button>}
    {failed && <p role="alert" className="w-full text-xs leading-relaxed text-text-muted">{t('coursePictureFailed')}</p>}
  </div>;
}
