'use client';
// KEY-862: the pathways, beside the menu they are opened from.

import React, { useRef, useState } from 'react';
import { Check, ChevronRight, Plus, Route } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Menu, type MenuItemProps } from '../ui/Menu';
import { putInPathway, usePathwayChoices, type PathwayMaterial } from '../../utils/add-to-pathway';

const mark = 'size-4';

/** The item for a menu of the app, its pathways in the menu beside it. Null while nothing is open. */
export function useAddToPathway(material: PathwayMaterial | null): MenuItemProps | null {
  const { t } = useThemeLanguage();
  const { pathways, holding } = usePathwayChoices(material?.reference ?? null);
  if (!material) return null;
  return {
    id: 'add-to-pathway', label: t('addToPathway'), icon: <Route className={mark} />, marks: { 'data-add-to-pathway': true },
    children: [
      ...pathways.map(row => ({
        id: `pathway-${row.id}`, label: <bdi>{row.name}</bdi>, icon: <Route className={mark} />, marks: { 'data-pathway-choice': row.id, 'data-pathway-holds': holding.has(row.id) },
        ...(holding.has(row.id) ? { note: <Check className="size-4 text-primary-text" aria-label={t('addToPathwayHere')} /> } : {}), onClick: () => putInPathway({ material, pathway: { id: row.id, name: row.name } }),
      })),
      { id: 'new-pathway', label: t('pwNewPathway'), icon: <Plus className={mark} />, separator: true, marks: { 'data-pathway-choice': 'new' }, onClick: () => putInPathway({ material, pathway: null }) },
    ],
  };
}

/** The same for a menu that draws its own rows. */
export function AddToPathwayRow({ material, onDone, icon = false, className }: { material: PathwayMaterial; onDone: () => void; icon?: boolean; className: string }) {
  const { t, dir } = useThemeLanguage();
  const item = useAddToPathway(material), button = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null), [side, setSide] = useState<'rtl' | 'ltr'>('ltr');
  const open = () => {
    const at = button.current!.getBoundingClientRect(), left = dir === 'rtl' ? at.left - 264 >= 8 : at.right + 264 > window.innerWidth - 8;
    setSide(left ? 'rtl' : 'ltr'); setAnchor({ x: left ? at.left - 4 : at.right + 4, y: at.top });
  };
  return <span className="contents" onClick={event => event.stopPropagation()}>
    <button ref={button} type="button" role="menuitem" aria-haspopup="menu" aria-expanded={anchor !== null} data-add-to-pathway onClick={() => anchor ? setAnchor(null) : open()}
      onKeyDown={event => { if (event.key === (dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight')) { event.preventDefault(); open(); } }} className={`${className} aria-expanded:bg-text/8`}>
      <span className="flex min-w-0 flex-1 items-center gap-2">{icon && <Route className="size-3.5 shrink-0 text-text-muted" aria-hidden="true" />}<span>{t('addToPathway')}</span></span>
      <ChevronRight className="size-3.5 shrink-0 text-text-muted rtl:rotate-180" aria-hidden="true" /></button>
    {anchor && <Menu portal anchor={anchor} anchorDirection={side} returnFocus={button.current} onClose={() => setAnchor(null)}
      items={(item?.children ?? []).map(row => ({ ...row, onClick: () => { row.onClick?.(); onDone(); } }))} />}
  </span>;
}
