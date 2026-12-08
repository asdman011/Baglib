/**
 * Baglib — background runner for live deck sync (KEY-393).
 *
 * Annotation saves and deletes ask for a sync of the decks that follow that book. Requests are
 * debounced and run one at a time, in batches that yield to the event loop, so the app stays
 * responsive. On start, every subscription is synced once (catching changes made while the app
 * was closed, or a sync interrupted by quitting).
 */

import { BrowserWindow } from 'electron';
import { getDatabase } from '../database/connection';
import type { SyncResult } from './deck-sync';
import { createDeckSyncService } from './deck-sync-readers';
import { notificationLanguage, notificationService } from '../ipc/notifications';
import { translations } from '../../renderer/translations';

const DEBOUNCE_MS = 800;
const STARTUP_DELAY_MS = 15_000;

class DeckSyncScheduler {
  private pendingWorks = new Set<string>();
  private pendingSubs = new Set<string>();
  private pendingLists = new Set<string>();
  private timer: NodeJS.Timeout | null = null;
  private startupTimer: NodeJS.Timeout | null = null;
  private running = false;
  private chain: Promise<void> = Promise.resolve();

  isRunning(): boolean {
    return this.running;
  }

  /** A book's highlights or comments changed. */
  requestForWork(workId: string | null | undefined): void {
    if (!workId || !this.running) return;
    this.pendingWorks.add(workId);
    this.schedule();
  }

  /** KEY-399: a personal list's items were added, removed or reordered. */
  requestForList(listId: string | null | undefined): void {
    if (!listId || !this.running) return;
    this.pendingLists.add(listId);
    this.schedule();
  }

  requestSubscription(id: string): void {
    if (!this.running) return;
    this.pendingSubs.add(id);
    this.schedule();
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.startupTimer = setTimeout(() => {
      this.startupTimer = null;
      if (!this.running) return;
      try {
        for (const sub of createDeckSyncService(getDatabase()).list()) this.pendingSubs.add(sub.id);
        this.schedule(0);
      } catch (error) {
        console.warn('[baglib:deck-sync] startup sync skipped', error);
      }
    }, STARTUP_DELAY_MS);
    this.startupTimer.unref?.();
  }

  stop(): void {
    this.running = false;
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.pendingSubs.clear();
    this.pendingWorks.clear();
    this.pendingLists.clear();
  }

  /** Runs one subscription now (the "Sync now" button), queued behind any running sync. */
  runNow(id: string): Promise<SyncResult> {
    let resolveResult!: (r: SyncResult) => void;
    let rejectResult!: (e: unknown) => void;
    const result = new Promise<SyncResult>((res, rej) => {
      resolveResult = res;
      rejectResult = rej;
    });
    this.chain = this.chain.then(async () => {
      try {
        const r = await createDeckSyncService(getDatabase()).sync(id);
        this.report(r);
        resolveResult(r);
      } catch (error) {
        rejectResult(error);
      }
    });
    return result;
  }

  private schedule(delay = DEBOUNCE_MS): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.chain = this.chain.then(() => this.flush());
    }, delay);
  }

  private async flush(): Promise<void> {
    const service = createDeckSyncService(getDatabase());
    const ids = new Set(this.pendingSubs);
    for (const workId of this.pendingWorks) for (const sub of service.forWork(workId)) ids.add(sub.id);
    for (const listId of this.pendingLists) for (const sub of service.forList(listId)) ids.add(sub.id);
    this.pendingSubs.clear();
    this.pendingWorks.clear();
    this.pendingLists.clear();
    for (const id of ids) {
      try {
        this.report(await service.sync(id));
      } catch (error) {
        console.warn('[baglib:deck-sync] sync failed', id, error);
      }
    }
  }

  private report(result: SyncResult): void {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send('deck-sync:changed', result);
    }
    if (result.added + result.linked === 0) return;
    const service = createDeckSyncService(getDatabase());
    const sub = service.get(result.subscriptionId);
    if (!sub || sub.newItems !== 'toast') return;
    const deck = getDatabase().prepare(`SELECT name FROM deck WHERE id = ?`).get(result.deckId) as { name: string } | undefined;
    const text = translations[notificationLanguage()];
    notificationService.publish({
      key: `deck-sync:${result.subscriptionId}:${Date.now()}`,
      kind: 'study',
      title: text.deckSyncNewTitle.replace('{deck}', deck?.name ?? ''),
      body: text.deckSyncNewBody.replace('{count}', String(result.added + result.linked)).replace('{source}', sub.label),
      target: 'dashboard',
    });
  }
}

export const deckSyncScheduler = new DeckSyncScheduler();
