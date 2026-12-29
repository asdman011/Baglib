'use client';

import React from 'react';
import { MoreHorizontal, Settings } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { BAR_ICON } from '../ui/ScreenBar';
import { openSettingsWindow, SCREEN_SETTINGS_SECTION, type SettingsScreenId } from '../../utils/settings-navigation';

export interface ScreenSettingsMenuItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  /** KEY-732: set for an on/off item; the menu draws it as a switch. */
  checked?: boolean;
  onSelect: () => void;
}

/**
 * KEY-679: Calm header ⋯ menu for screens that do not already have a header ⋯ menu.
 * Styled to match Today's `data-dashboard-more-menu`.
 */
export const ScreenSettingsMenu: React.FC<{
  screen: SettingsScreenId;
  className?: string;
  items?: ScreenSettingsMenuItem[];
  /** KEY-862: a row of its own, over the others; it is told how to close the menu. */
  first?: (close: () => void) => React.ReactNode;
  /** The quiet button of a bar that has only signs, without a frame. */
  plain?: boolean;
}> = ({ screen, className = '', items, first, plain = false }) => {
  const box = React.useRef<HTMLDetailsElement>(null);
  const { t } = useThemeLanguage();
  const section = SCREEN_SETTINGS_SECTION[screen];
  const [open, setOpen] = React.useState(false);

  return (
    <details
      ref={box}
      data-screen-more-menu={screen}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className={`relative shrink-0 ${className}`}
    >
      <summary
        aria-label={t('todayMoreActions')}
        title={t('todayMoreActions')}
        className={`list-none [&::-webkit-details-marker]:hidden ${plain ? BAR_ICON : 'px-2 py-1.5 rounded-xl border border-border bg-surface hover:bg-surface-raised text-text-muted hover:text-text cursor-pointer flex items-center'}`}
      >
        <MoreHorizontal aria-hidden="true" className={plain ? 'size-[18px]' : 'w-4 h-4'} />
      </summary>
      {open && (
        <div
          role="menu"
          className="absolute end-0 z-30 mt-2 w-56 rounded-2xl border border-border bg-surface p-1.5 shadow-lg flex flex-col gap-1"
          onClick={(event) => {
            event.currentTarget.closest('details')?.removeAttribute('open');
            setOpen(false);
          }}
        >
          {first?.(() => { box.current?.removeAttribute('open'); setOpen(false); })}
          {items?.map((item) => (
            <button
              key={item.id}
              type="button"
              role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
              aria-checked={item.checked}
              data-screen-menu-item={item.id}
              onClick={item.onSelect}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-start text-text hover:bg-surface-raised transition-colors cursor-pointer"
            >
              {item.icon && (
                <span aria-hidden="true" className="text-text-muted shrink-0 flex items-center">
                  {item.icon}
                </span>
              )}
              <span className="flex-1">{item.label}</span>
              {item.checked !== undefined && (
                <span aria-hidden="true" data-screen-menu-switch={item.checked ? 'on' : 'off'} className={`relative inline-flex h-4 w-7 shrink-0 rounded-full transition-colors ${item.checked ? 'bg-pale-sky-500' : 'bg-border'}`}>
                  <span className={`absolute top-0.5 size-3 rounded-full bg-white shadow transition-[inset-inline-start] ${item.checked ? 'start-[0.875rem]' : 'start-0.5'}`} />
                </span>
              )}
            </button>
          ))}
          <button
            type="button"
            role="menuitem"
            data-screen-settings-entry={section}
            onClick={() => openSettingsWindow({ section })}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-start text-text hover:bg-surface-raised transition-colors cursor-pointer"
          >
            <Settings aria-hidden="true" className="w-3.5 h-3.5 text-text-muted shrink-0" />
            <span>{t('settingsForThisScreen')}</span>
          </button>
        </div>
      )}
    </details>
  );
};
