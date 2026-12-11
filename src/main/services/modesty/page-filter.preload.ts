import { ipcRenderer } from 'electron';
import { startPageFilter } from './page-filter-core';

// The integrated browser and Coursera (top frames): the filter talks to BagLib through IPC (KEY-635).
void startPageFilter({
  preBlur: true,
  status: () => ipcRenderer.invoke('baglib-modesty-page:status'),
  check: request => ipcRenderer.invoke('baglib-modesty-page:check', request),
});
