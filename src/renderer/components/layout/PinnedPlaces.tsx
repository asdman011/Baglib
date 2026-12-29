'use client';

import React, { useEffect, useRef } from 'react';
import { ArrowLeft, ArrowRight, BookA, PinOff } from 'lucide-react';
import { useTabView, useThemeLanguage, useWorkspaceShellFlags } from '../context/WorkspaceContext';
import { useAddons } from '../features/useAddons';
import { ContextMenu } from '../ui/ContextMenu';
import { movePin, togglePin } from '../../../shared/nav-pins';
import { NAV_ITEMS, navItemAvailable } from './nav-model';
import { useNavPins } from './nav-pins-store';
import { useOpenPlace } from './use-open-place';
import { shortcutForEvent } from '../actions/shortcuts';
import { windowOpen } from '../actions/use-screen-shortcuts';

/**
 * KEY-801: the places the person uses most, one press away, where the path "Home › Home" used to be. The one that is open is
 * marked. In a narrower window only the icons stay. Places are pinned from the menu, and moved or let go with a right-click.
 */
export function PinnedPlaces() {
  const { t } = useThemeLanguage();
  const { viewMode } = useTabView();
  const { researchEditorAvailable } = useWorkspaceShellFlags();
  const { enabledMap } = useAddons();
  const [pins, setPins] = useNavPins();
  const open = useOpenPlace();
  const shown = pins.filter(id => !NAV_ITEMS[id] || navItemAvailable(id, researchEditorAvailable, enabledMap));
  // KEY-952: Alt+1 to Alt+9 open the pinned places in their order.
  const latest = useRef({ shown, open });
  useEffect(() => { latest.current = { shown, open }; });
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      const number = /^place-(\d)$/u.exec(shortcutForEvent(event, 'global')?.id ?? '')?.[1];
      const id = number && latest.current.shown[Number(number) - 1];
      if (!id || windowOpen()) return;
      event.preventDefault();
      latest.current.open(id);
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, []);
  if (!shown.length) return null;
  return <nav aria-label={t('pinnedPlaces')} data-pinned-places className="flex min-w-0 items-center gap-0.5">
    {shown.map((id, index) => {
      const item = NAV_ITEMS[id], Icon = item?.icon ?? BookA, label = item ? t(item.labelKey) : t('dictionaryOpen');
      const here = Boolean(item?.actionType === 'view' && item.viewMode === viewMode);
      return <ContextMenu key={id} as="button" type="button" data-pinned-place={id} aria-label={label} title={index < 9 ? `${label} (Alt+${index + 1})` : label} aria-keyshortcuts={index < 9 ? `Alt+${index + 1}` : undefined} aria-current={here ? 'page' : undefined} onClick={() => open(id)}
        items={[
          { id: 'earlier', label: t('pinEarlier'), icon: <ArrowLeft className="size-4 rtl:rotate-180" />, disabled: index === 0, onClick: () => setPins(movePin(shown, id, -1)) },
          { id: 'later', label: t('pinLater'), icon: <ArrowRight className="size-4 rtl:rotate-180" />, disabled: index === shown.length - 1, onClick: () => setPins(movePin(shown, id, 1)) },
          { id: 'unpin', label: t('pinRemove'), icon: <PinOff className="size-4" />, onClick: () => setPins(togglePin(pins, id)) },
        ]}
        className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs leading-relaxed transition-colors focus-visible:outline-2 focus-visible:outline-focus ${here ? 'bg-primary/12 font-bold text-primary-text' : 'font-medium text-muted hover:bg-canvas hover:text-main'}`}>
        <Icon className="size-4 shrink-0" aria-hidden="true" /><span className="hidden xl:inline">{label}</span>
      </ContextMenu>;
    })}
  </nav>;
}
