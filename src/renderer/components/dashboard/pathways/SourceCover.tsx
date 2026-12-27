'use client';
// KEY-853: the cover of a source. Its picture when it has one, else a plain cover with its name on it.

import React, { useState } from 'react';
import { BookMarked, GraduationCap, Link2, Play, Sparkles, StickyNote } from 'lucide-react';
import { formatCoverUrl } from '../../../utils/file-path-helper';
import type { SourceView } from './pathway-sources';

const CLOTH = ['#1f4631', '#5a2b16', '#4a3a1c', '#6b2438', '#24406b', '#43305f', '#1f4a4e', '#5b4320'];
const cloth = (name: string) => CLOTH[[...name].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)!) >>> 0, 7) % CLOTH.length];
const ICONS = { lecture: Play, link: Link2, note: StickyNote, verse: BookMarked, deck: Sparkles, course: GraduationCap } as const;

/** Grey until it is pointed at or reached with the keyboard; a touch screen has neither, so there it keeps its colours. */
export const QUIET = 'opacity-60 grayscale transition-[filter,opacity] duration-200 group-hover:opacity-100 group-hover:grayscale-0 group-focus-visible:opacity-100 group-focus-visible:grayscale-0 motion-reduce:transition-none [@media(hover:none)]:opacity-100 [@media(hover:none)]:grayscale-0';

export function SourceCover({ view, width, quiet, present }: { view: Pick<SourceView, 'kind' | 'title' | 'by' | 'cover'>; width: number; quiet?: boolean; present?: boolean }) {
  const [broken, setBroken] = useState<string>();
  const height = Math.round(width * 1.425), url = view.cover ? formatCoverUrl(view.cover, { thumb: true }) : undefined, picture = url && url !== broken;
  const size = { width, height, borderRadius: width < 60 ? 3 : 4 };
  const Icon = view.kind === 'book' || view.kind === 'article' ? null : ICONS[view.kind];
  return <span aria-hidden="true" data-source-cover={view.kind} className={`relative flex shrink-0 overflow-hidden ${quiet ? QUIET : ''} ${present ? 'outline-3 outline-offset-4 outline-primary dark:outline-primary-text' : ''}`} style={size}>
    {picture ? <>
      <img src={url} alt="" loading="lazy" decoding="async" referrerPolicy="strict-origin-when-cross-origin" onError={() => setBroken(url)} className="size-full object-cover" />
      {view.kind === 'lecture' && <span className="absolute inset-0 grid place-items-center bg-black/25 text-white"><Play style={{ width: width * .3, height: width * .3 }} /></span>}
    </>
      : view.kind === 'article' ? <span className="flex size-full flex-col border border-border-hover bg-[#fbf8f0]" style={{ padding: width * .14, gap: width * .1 }}>
          {[100, 94, 100, 88, 97, width > 80 ? 60 : 0].filter(Boolean).map((line, index) => <span key={index} className="block shrink-0 rounded-full bg-[#a59c8f]" style={{ height: Math.max(2, width * .045), width: `${line}%` }} />)}
        </span>
      : Icon ? <span className="grid size-full place-items-center bg-[#20303a] text-white"><Icon style={{ width: width * .36, height: width * .36 }} /></span>
      : <span className="flex size-full" style={{ background: cloth(view.title), padding: Math.max(3, width * .066) }}>
          <span dir="auto" className="flex size-full flex-col items-center justify-between overflow-hidden rounded-[2px] border border-[rgba(236,214,160,.75)] text-center font-serif text-[#f6e9c8]" style={{ padding: `${width * .1}px ${width * .05}px` }}>
            <b className="line-clamp-3 w-full break-words" style={{ fontSize: Math.max(8, width * .16), lineHeight: 1.35 }}>{view.title}</b>
            {width > 60 && view.by && <span className="line-clamp-2 w-full break-words" style={{ fontSize: Math.max(8, width * .108), lineHeight: 1.3 }}>{view.by}</span>}
          </span>
        </span>}
  </span>;
}

/** A name in its own letters: Arabic ones need a larger, bookish face to be read as easily. */
export function SourceName({ children, large }: { children: string; large?: boolean }) {
  const arabic = /[\u0600-\u06ff]/u.test(children);
  return <bdi className={`line-clamp-2 break-words font-bold ${arabic ? `font-serif leading-[1.45] ${large ? 'text-[19px]' : 'text-lg'}` : `leading-snug ${large ? 'text-base' : 'text-[15px]'}`}`}>{children}</bdi>;
}
