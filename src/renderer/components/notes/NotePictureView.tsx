'use client';

import React, { useEffect, useState } from 'react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { hidePicture, showPicture } from '../../libs/note-pictures';
import type { NotePicture } from '../../../shared/note-pictures';

/** A picture of a note, for reading; a missing one says so instead of leaving an empty place (KEY-506). */
export function NotePictureView({ picture }: { picture: NotePicture }) {
  const { t } = useThemeLanguage();
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    void showPicture(picture.id).then(value => { if (alive) setUrl(value); });
    return () => { alive = false; hidePicture(picture.id); };
  }, [picture.id]);
  if (url === null) return <span data-note-picture-missing className="inline-block my-1 rounded-lg border border-dashed border-subtle px-2 text-xs text-muted">{picture.caption ? `${picture.caption} · ` : ''}{t('notePictureMissing')}</span>;
  return <span data-note-picture={picture.id} className="block my-2">
    {url
      // eslint-disable-next-line @next/next/no-img-element
      ? <img src={url} alt={picture.caption} width={picture.width} height={picture.height} className="block h-auto max-w-full rounded-lg border border-subtle" />
      : <span className="block max-w-full rounded-lg bg-canvas" style={{ width: picture.width, aspectRatio: picture.width && picture.height ? `${picture.width} / ${picture.height}` : undefined }} />}
    {picture.caption && <span dir="auto" className="block text-xs text-muted">{picture.caption}</span>}
  </span>;
}
