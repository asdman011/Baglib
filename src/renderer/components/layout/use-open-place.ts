import { useWorkspace } from '../context/WorkspaceContext';
import { OPEN_DICTIONARY_EVENT } from '../../../shared/dictionary-features';
import { openSettingsWindow } from '../../utils/settings-navigation';
import { NAV_ITEMS } from './nav-model';

/** Opens a place of the menu by its id, from the menu or from a pin. */
export function useOpenPlace(): (id: string) => void {
  const { setViewMode, setIsSupportSheetOpen } = useWorkspace();
  return id => {
    if (id === 'dictionary') { window.dispatchEvent(new CustomEvent(OPEN_DICTIONARY_EVENT)); return; }
    const item = NAV_ITEMS[id];
    if (!item) return;
    if (id === 'settings') openSettingsWindow();
    else if (item.actionType === 'support') setIsSupportSheetOpen(true);
    else if (item.viewMode) {
      setViewMode(item.viewMode);
      if (item.actionType === 'boards') window.dispatchEvent(new CustomEvent('baglib:open-boards'));
      if (item.actionType === 'cards') window.dispatchEvent(new CustomEvent('baglib:open-cards'));
    }
  };
}
