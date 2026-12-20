/**
 * KEY-588 (A2): Main-process Add-on Host.
 *
 * Reads the persisted A1 add-on state (`addons.state.v1` via `AddonStateService`) at startup
 * and on every `addons:changed` transition, and owns:
 *   1. Managed background jobs per add-on (`start()` / `stop()`):
 *      - Jobs of a turned-off add-on never start at launch.
 *      - Turning an add-on off stops its jobs at once.
 *      - Turning an add-on on starts its jobs immediately without a restart.
 *   2. IPC guard (`withAddon(addonId, register)`):
 *      - Temporarily wraps `ipcMain.handle` and `ipcMain.on` (plus `removeListener`)
 *        during registration so every handler registered inside checks `isEnabled(addonId)`
 *        and throws `new Error('addon-disabled')` when the add-on is off.
 *      - Core channels registered outside `withAddon(...)` are never wrapped.
 */

import type { IpcMain, IpcMainEvent, IpcMainInvokeEvent } from 'electron';
import {
  ADDONS,
  ADDON_DISABLED_ERROR,
  addonSpec,
  isAddonId,
  type AddonId,
} from '../../shared/addons';

/**
 * Statistics channels that record the reader's history. They stay unguarded so a turned-off
 * statistics add-on only hides its read-only queries, never leaving gaps in reading history.
 */
export const STATISTICS_RECORDING_CHANNELS = [
  'statistics:start-session',
  'statistics:heartbeat',
  'statistics:turn-page',
  'statistics:end-session',
  'statistics:record-progress',
] as const;

export interface AddonStateReader {
  isEnabled(id: AddonId): boolean;
}

export type IpcMainLike = Pick<IpcMain, 'handle' | 'on' | 'removeListener'>;

export interface AddonBackgroundJob {
  /** Stable identifier for logging and diagnostics (e.g. `athan:scheduler`). */
  id: string;
  start: () => void | Promise<void>;
  stop: () => void | Promise<void>;
  /** Optional live probe reporting whether the underlying timer/process is currently active. */
  isRunning?: () => boolean;
}

export interface AddonJobSnapshot {
  addonId: AddonId;
  jobId: string;
  enabled: boolean;
  active: boolean;
  running: boolean;
  startedCount: number;
  stoppedCount: number;
}

interface ManagedJobRecord {
  addonId: AddonId;
  job: AddonBackgroundJob;
  active: boolean;
  startedCount: number;
  stoppedCount: number;
}

interface DeferredRegistrarRecord {
  addonId: AddonId;
  register: () => void;
  alwaysOn?: readonly string[];
  registered: boolean;
}

export interface AddonHostOptions {
  stateReader: AddonStateReader;
  ipc: IpcMainLike;
  log?: (message: string) => void;
}

type IpcOnListener = (event: IpcMainEvent, ...args: unknown[]) => void;

export class AddonHost {
  private readonly stateReader: AddonStateReader;
  private readonly ipc: IpcMainLike;
  private readonly log: (message: string) => void;
  private readonly jobs: ManagedJobRecord[] = [];
  private readonly deferredRegistrars: DeferredRegistrarRecord[] = [];
  private readonly registeredAddons = new Set<AddonId>();
  private readonly guardedChannels = new Map<string, AddonId>();
  private readonly alwaysOnChannels = new Map<string, AddonId>();
  private readonly mappedAddons = new Set<AddonId>();
  private readonly wrappedOnListeners = new WeakMap<IpcOnListener, Map<string, IpcOnListener[]>>();

  private enabledCache: Record<AddonId, boolean> | null = null;
  private started = false;
  private removeListenerPatched = false;

  constructor(options: AddonHostOptions) {
    this.stateReader = options.stateReader;
    this.ipc = options.ipc;
    this.log = options.log ?? (message => console.log(message));
  }

  private ensureRemoveListenerUnwrap(): void {
    if (this.removeListenerPatched) return;
    this.removeListenerPatched = true;
    const baseRemoveListener = this.ipc.removeListener.bind(this.ipc);
    this.ipc.removeListener = (channel: string, listener: IpcOnListener) => {
      const guarded = this.wrappedOnListeners.get(listener)?.get(channel)?.pop();
      return baseRemoveListener(channel, guarded ?? listener);
    };
  }

  private readEnabledLive(id: AddonId): boolean {
    try {
      return this.stateReader.isEnabled(id);
    } catch {
      return addonSpec(id)?.defaultEnabled ?? true;
    }
  }

  private refreshCache(): void {
    const next = {} as Record<AddonId, boolean>;
    for (const addon of ADDONS) {
      next[addon.id] = this.readEnabledLive(addon.id);
    }
    this.enabledCache = next;
  }

  isEnabled(id: AddonId): boolean {
    if (!isAddonId(id)) {
      return true;
    }
    if (this.enabledCache) {
      return this.enabledCache[id];
    }
    return this.readEnabledLive(id);
  }

  isStarted(): boolean {
    return this.started;
  }

  getGuardedChannels(): ReadonlyMap<string, AddonId> {
    return this.guardedChannels;
  }

  /** Channels registered by a guarded add-on but deliberately left unguarded (records both `handle` and `on`). */
  getAlwaysOnChannels(): ReadonlyMap<string, AddonId> {
    return this.alwaysOnChannels;
  }

  getMappedAddonIds(): readonly AddonId[] {
    return [...this.mappedAddons];
  }

  /** Add-ons whose IPC registration has actually been loaded/executed in this session. */
  getRegisteredAddonIds(): readonly AddonId[] {
    return [...this.registeredAddons];
  }

  /** Add-ons that were turned off at launch and remain deferred (never registered yet). */
  getDeferredAddonIds(): readonly AddonId[] {
    const out = new Set<AddonId>();
    for (const entry of this.deferredRegistrars) {
      if (!entry.registered) out.add(entry.addonId);
    }
    return [...out];
  }

  /**
   * Temporarily wraps `ipc.handle` and `ipc.on` while `register()` executes so every handler
   * registered by that call checks `this.isEnabled(addonId)` first and throws `addon-disabled`
   * (or drops the message for `ipc.on`) when the add-on is turned off.
   *
   * Channels named in `options.alwaysOn` are registered without the guard and recorded in
   * `alwaysOnChannels` instead of `guardedChannels`.
   *
   * When `options.deferWhenDisabled` is true, registration is deferred until `start()` / `sync()`
   * confirms the add-on is enabled, so turned-off add-ons never register IPC handlers or
   * initialize services at launch.
   */
  withAddon<T>(
    addonId: AddonId,
    register: () => T,
    options?: { alwaysOn?: readonly string[]; deferWhenDisabled?: boolean },
  ): T | undefined {
    if (!isAddonId(addonId)) {
      throw new Error(`Unknown or core add-on id "${String(addonId)}" cannot be guarded by AddonHost.`);
    }
    this.mappedAddons.add(addonId);

    if (options?.deferWhenDisabled) {
      const record: DeferredRegistrarRecord = {
        addonId,
        register: () => { register(); },
        alwaysOn: options.alwaysOn,
        registered: false,
      };
      this.deferredRegistrars.push(record);
      if (this.started && this.isEnabled(addonId)) {
        this.activateDeferredRegistrar(record);
      }
      return undefined;
    }

    return this.executeWithAddon(addonId, register, options?.alwaysOn);
  }

  private activateDeferredRegistrar(record: DeferredRegistrarRecord): void {
    if (record.registered) return;
    record.registered = true;
    this.executeWithAddon(record.addonId, record.register, record.alwaysOn);
  }

  private executeWithAddon<T>(addonId: AddonId, register: () => T, alwaysOnList?: readonly string[]): T {
    this.registeredAddons.add(addonId);
    this.ensureRemoveListenerUnwrap();

    const alwaysOn = alwaysOnList ? new Set(alwaysOnList) : null;
    const prevHandle = this.ipc.handle;
    const prevOn = this.ipc.on;

    this.ipc.handle = (channel: string, listener: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown) => {
      if (alwaysOn?.has(channel)) {
        this.alwaysOnChannels.set(channel, addonId);
        return prevHandle.call(this.ipc, channel, listener);
      }
      this.guardedChannels.set(channel, addonId);
      return prevHandle.call(this.ipc, channel, (event: IpcMainInvokeEvent, ...args: unknown[]) => {
        if (!this.isEnabled(addonId)) {
          throw new Error(ADDON_DISABLED_ERROR);
        }
        return listener(event, ...args);
      });
    };

    this.ipc.on = (channel: string, listener: IpcOnListener) => {
      if (alwaysOn?.has(channel)) {
        this.alwaysOnChannels.set(channel, addonId);
        return prevOn.call(this.ipc, channel, listener);
      }
      this.guardedChannels.set(channel, addonId);
      const guarded: IpcOnListener = (event, ...args) => {
        if (!this.isEnabled(addonId)) return;
        listener(event, ...args);
      };
      const byChannel = this.wrappedOnListeners.get(listener) ?? new Map<string, IpcOnListener[]>();
      byChannel.set(channel, [...(byChannel.get(channel) ?? []), guarded]);
      this.wrappedOnListeners.set(listener, byChannel);
      return prevOn.call(this.ipc, channel, guarded);
    };

    try {
      return register();
    } finally {
      this.ipc.handle = prevHandle;
      this.ipc.on = prevOn;
    }
  }

  /**
   * Registers a background job owned by `addonId`.
   * If the host is already started and the add-on is enabled, the job starts right away;
   * otherwise it waits until `start()` or until the add-on is enabled.
   */
  registerJob(addonId: AddonId, job: AddonBackgroundJob): void {
    if (!isAddonId(addonId)) {
      throw new Error(`Unknown or core add-on id "${String(addonId)}" cannot own a background job.`);
    }
    if (this.jobs.some(entry => entry.job.id === job.id)) {
      throw new Error(`Duplicate add-on background job id "${job.id}".`);
    }
    this.mappedAddons.add(addonId);
    const record: ManagedJobRecord = {
      addonId,
      job,
      active: false,
      startedCount: 0,
      stoppedCount: 0,
    };
    this.jobs.push(record);
    if (this.started && this.isEnabled(addonId)) {
      this.startRecord(record);
    }
  }

  /**
   * Reads persisted A1 state after database initialization, registers deferred IPC handlers
   * ONLY for enabled add-ons, and starts jobs for enabled add-ons only.
   * Disabled add-ons are never registered or started at launch.
   */
  start(): void {
    this.started = true;
    this.refreshCache();
    for (const entry of this.deferredRegistrars) {
      if (this.isEnabled(entry.addonId)) {
        this.activateDeferredRegistrar(entry);
      } else {
        this.log(`[baglib:addon-host] deferred addon "${entry.addonId}" (disabled at launch)`);
      }
    }
    for (const record of this.jobs) {
      if (this.isEnabled(record.addonId)) {
        if (!record.active) {
          this.startRecord(record);
        }
      } else {
        this.log(`[baglib:addon-host] skipped job "${record.job.id}" (addon=${record.addonId} is disabled)`);
      }
    }
  }

  /**
   * Re-reads A1 state (called on every `addons:changed`) and reconciles deferred registrars and jobs:
   * - Turning an add-on off stops its jobs immediately.
   * - Turning a deferred add-on on registers its IPC handlers and starts its jobs immediately without a restart.
   */
  sync(): void {
    this.refreshCache();
    if (!this.started) return;
    for (const entry of this.deferredRegistrars) {
      if (!entry.registered && this.isEnabled(entry.addonId)) {
        this.log(`[baglib:addon-host] activating deferred addon "${entry.addonId}"`);
        this.activateDeferredRegistrar(entry);
      }
    }
    for (const record of this.jobs) {
      const enabled = this.isEnabled(record.addonId);
      const actuallyRunning = record.job.isRunning ? record.job.isRunning() : record.active;
      if (enabled && !record.active) {
        this.startRecord(record);
      } else if (!enabled && (record.active || actuallyRunning)) {
        this.stopRecord(record);
      }
    }
  }

  /** Stops all active/running add-on background jobs during application shutdown. */
  async shutdown(): Promise<void> {
    this.started = false;
    const stopPromises: Promise<unknown>[] = [];
    for (const record of this.jobs) {
      const actuallyRunning = record.job.isRunning ? record.job.isRunning() : record.active;
      if (record.active || actuallyRunning) {
        stopPromises.push(this.stopRecordAsync(record));
      }
    }
    await Promise.allSettled(stopPromises);
  }

  getJobSnapshot(): AddonJobSnapshot[] {
    return this.jobs.map(record => ({
      addonId: record.addonId,
      jobId: record.job.id,
      enabled: this.isEnabled(record.addonId),
      active: record.active,
      running: record.job.isRunning ? record.job.isRunning() : record.active,
      startedCount: record.startedCount,
      stoppedCount: record.stoppedCount,
    }));
  }

  private startRecord(record: ManagedJobRecord): void {
    record.active = true;
    record.startedCount += 1;
    this.log(`[baglib:addon-host] started job "${record.job.id}" (addon=${record.addonId})`);
    try {
      const result = record.job.start();
      if (result && typeof (result as Promise<unknown>).catch === 'function') {
        void (result as Promise<unknown>).catch(error => {
          console.warn(`[baglib:addon-host] job "${record.job.id}" start failed:`, error);
        });
      }
    } catch (error) {
      console.warn(`[baglib:addon-host] job "${record.job.id}" start failed:`, error);
    }
  }

  private stopRecord(record: ManagedJobRecord): void {
    record.active = false;
    record.stoppedCount += 1;
    this.log(`[baglib:addon-host] stopped job "${record.job.id}" (addon=${record.addonId})`);
    try {
      const result = record.job.stop();
      if (result && typeof (result as Promise<unknown>).catch === 'function') {
        void (result as Promise<unknown>).catch(error => {
          console.warn(`[baglib:addon-host] job "${record.job.id}" stop failed:`, error);
        });
      }
    } catch (error) {
      console.warn(`[baglib:addon-host] job "${record.job.id}" stop failed:`, error);
    }
  }

  private async stopRecordAsync(record: ManagedJobRecord): Promise<void> {
    record.active = false;
    record.stoppedCount += 1;
    this.log(`[baglib:addon-host] stopped job "${record.job.id}" (addon=${record.addonId})`);
    try {
      await record.job.stop();
    } catch (error) {
      console.warn(`[baglib:addon-host] job "${record.job.id}" stop failed:`, error);
    }
  }
}
