import fs from 'fs';
import path from 'path';
import { ipcMain, type Session } from 'electron';
import { isInternalBaglibUrl, type DnrRuleResourceEntry } from '../../../shared/browser-extensions';

export type DnrActionType = 'block' | 'redirect' | 'allow' | 'upgradeScheme' | 'modifyHeaders' | 'allowAllRequests';
export type DnrHeaderOp = 'set' | 'remove' | 'append';

export interface DnrHeaderSpec {
  header: string;
  operation: DnrHeaderOp;
  value?: string;
}

export interface DnrRule {
  id: number;
  priority?: number;
  action: {
    type: DnrActionType;
    redirect?: {
      url?: string;
      regexSubstitution?: string;
      transform?: { scheme?: string; host?: string; port?: string; path?: string; query?: string };
    };
    requestHeaders?: DnrHeaderSpec[];
    responseHeaders?: DnrHeaderSpec[];
  };
  condition: {
    urlFilter?: string;
    regexFilter?: string;
    isUrlFilterCaseSensitive?: boolean;
    resourceTypes?: string[];
    excludedResourceTypes?: string[];
    requestDomains?: string[];
    excludedRequestDomains?: string[];
    initiatorDomains?: string[];
    excludedInitiatorDomains?: string[];
  };
}

interface ExtensionDnrState {
  staticRulesets: Map<string, DnrRule[]>;
  enabledRulesetIds: Set<string>;
  dynamicRules: DnrRule[];
  sessionRules: DnrRule[];
}

export interface DnrBeforeRequestDecision {
  cancel?: boolean;
  redirectURL?: string;
}

function normalizeResourceType(electronType: string): string {
  switch (electronType) {
    case 'mainFrame':
      return 'main_frame';
    case 'subFrame':
      return 'sub_frame';
    case 'xhr':
      return 'xmlhttprequest';
    case 'cspReport':
      return 'csp_report';
    default:
      return electronType || 'other';
  }
}

function domainMatches(host: string, list: string[]): boolean {
  const lower = host.toLowerCase();
  return list.some((d) => {
    const candidate = d.toLowerCase();
    return lower === candidate || lower.endsWith(`.${candidate}`);
  });
}

function compileUrlFilter(filter: string, caseSensitive: boolean): RegExp | null {
  try {
    let pattern = filter;
    const anchorStart = pattern.startsWith('||');
    const exactStart = !anchorStart && pattern.startsWith('|');
    const exactEnd = pattern.endsWith('|');
    if (anchorStart) pattern = pattern.slice(2);
    else if (exactStart) pattern = pattern.slice(1);
    if (exactEnd) pattern = pattern.slice(0, -1);

    let regexStr = '';
    for (let i = 0; i < pattern.length; i++) {
      const ch = pattern[i];
      if (ch === '*') regexStr += '.*';
      else if (ch === '^') regexStr += '(?:[^a-zA-Z0-9_.%-]|$)';
      else regexStr += ch.replace(/[.+?${}()|[\]\\]/g, '\\$&');
    }

    if (anchorStart) {
      regexStr = `^https?:\\/\\/(?:[^\\/]+\\.)?${regexStr}`;
    } else if (exactStart) {
      regexStr = `^${regexStr}`;
    }
    if (exactEnd) {
      regexStr = `${regexStr}$`;
    }
    return new RegExp(regexStr, caseSensitive ? '' : 'i');
  } catch {
    return null;
  }
}

function matchesCondition(
  rule: DnrRule,
  rawUrl: string,
  resourceType: string,
  initiator?: string,
): boolean {
  const cond = rule.condition;
  if (!cond) return false;

  const normType = normalizeResourceType(resourceType);
  if (cond.resourceTypes && cond.resourceTypes.length > 0 && !cond.resourceTypes.includes(normType)) {
    return false;
  }
  if (cond.excludedResourceTypes && cond.excludedResourceTypes.includes(normType)) {
    return false;
  }

  let parsedUrl: URL | null = null;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    parsedUrl = null;
  }

  if (parsedUrl) {
    if (cond.requestDomains && cond.requestDomains.length > 0 && !domainMatches(parsedUrl.hostname, cond.requestDomains)) {
      return false;
    }
    if (cond.excludedRequestDomains && domainMatches(parsedUrl.hostname, cond.excludedRequestDomains)) {
      return false;
    }
  }

  if (initiator) {
    let initHost = '';
    try {
      initHost = new URL(initiator).hostname;
    } catch {
      initHost = '';
    }
    if (initHost) {
      if (cond.initiatorDomains && cond.initiatorDomains.length > 0 && !domainMatches(initHost, cond.initiatorDomains)) {
        return false;
      }
      if (cond.excludedInitiatorDomains && domainMatches(initHost, cond.excludedInitiatorDomains)) {
        return false;
      }
    }
  }

  if (cond.urlFilter) {
    const re = compileUrlFilter(cond.urlFilter, cond.isUrlFilterCaseSensitive === true);
    if (!re || !re.test(rawUrl)) return false;
  }

  if (cond.regexFilter) {
    try {
      const re = new RegExp(cond.regexFilter, cond.isUrlFilterCaseSensitive === true ? '' : 'i');
      if (!re.test(rawUrl)) return false;
    } catch {
      return false;
    }
  }

  return true;
}

function sanitizeDnrRules(raw: unknown): DnrRule[] {
  if (!Array.isArray(raw)) return [];
  const rules: DnrRule[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.id !== 'number' || !Number.isFinite(obj.id)) continue;
    if (!obj.action || typeof obj.action !== 'object' || !obj.condition || typeof obj.condition !== 'object') continue;
    rules.push(obj as unknown as DnrRule);
  }
  return rules;
}

function actionPrecedence(type: DnrActionType): number {
  switch (type) {
    case 'allow':
    case 'allowAllRequests':
      return 4;
    case 'block':
      return 3;
    case 'redirect':
    case 'upgradeScheme':
      return 2;
    case 'modifyHeaders':
      return 1;
    default:
      return 0;
  }
}

function applyHeaderOps(
  headers: Record<string, string | string[]>,
  specs: DnrHeaderSpec[],
): Record<string, string | string[]> {
  const next: Record<string, string | string[]> = { ...headers };
  for (const spec of specs) {
    if (!spec || typeof spec.header !== 'string') continue;
    const targetLower = spec.header.toLowerCase();
    const existingKey = Object.keys(next).find((k) => k.toLowerCase() === targetLower);
    if (spec.operation === 'remove') {
      if (existingKey) delete next[existingKey];
    } else if (spec.operation === 'set' && typeof spec.value === 'string') {
      if (existingKey && existingKey !== spec.header) delete next[existingKey];
      next[spec.header] = Array.isArray(headers[existingKey || '']) ? [spec.value] : spec.value;
    } else if (spec.operation === 'append' && typeof spec.value === 'string') {
      const key = existingKey || spec.header;
      const current = next[key];
      if (Array.isArray(current)) {
        next[key] = [...current, spec.value];
      } else if (typeof current === 'string' && current) {
        next[key] = `${current}, ${spec.value}`;
      } else {
        next[key] = spec.value;
      }
    }
  }
  return next;
}

/**
 * Layer 3 Compatibility Bridge for MV3 `chrome.declarativeNetRequest`.
 * Evaluates static, dynamic, and session rules while skipping BagLib internal/loopback traffic
 * and deferring cleanly when MV2 `chrome.webRequest` extensions control a session.
 */
export class DnrRuleEngine {
  private readonly extensions = new Map<string, ExtensionDnrState>();
  private readonly knownSessions = new Set<Session>();
  private readonly attachedSessions = new WeakSet<Session>();
  private readonly webRequestAttachedSessions = new WeakSet<Session>();
  private readonly sessionExtensionIds = new WeakMap<Session, Set<string>>();
  private readonly sessionMv2WebRequestActive = new WeakMap<Session, boolean>();
  private readonly registeredServiceWorkers = new WeakSet<object>();
  private dynamicStorePath: string | null = null;
  private ipcRegistered = false;

  public configureStorage(storagePath: string): void {
    this.dynamicStorePath = storagePath;
    this.loadPersistedDynamicRules();
  }

  private getDnrHandlerEntries(): Array<[string, (...args: unknown[]) => unknown]> {
    return [
      [
        'baglib-dnr:update-dynamic-rules',
        (_ev, extId: unknown, opts: unknown) => {
          this.updateDynamicRules(
            String(extId || ''),
            (opts as { removeRuleIds?: number[]; addRules?: unknown[] }) || {},
          );
        },
      ],
      [
        'baglib-dnr:get-dynamic-rules',
        (_ev, extId: unknown, filter?: unknown) =>
          this.getDynamicRules(String(extId || ''), filter as { ruleIds?: number[] } | undefined),
      ],
      [
        'baglib-dnr:update-session-rules',
        (_ev, extId: unknown, opts: unknown) => {
          this.updateSessionRules(
            String(extId || ''),
            (opts as { removeRuleIds?: number[]; addRules?: unknown[] }) || {},
          );
        },
      ],
      [
        'baglib-dnr:get-session-rules',
        (_ev, extId: unknown, filter?: unknown) =>
          this.getSessionRules(String(extId || ''), filter as { ruleIds?: number[] } | undefined),
      ],
      [
        'baglib-dnr:update-enabled-rulesets',
        (_ev, extId: unknown, opts: unknown) => {
          this.updateEnabledRulesets(
            String(extId || ''),
            (opts as { disableRulesetIds?: string[]; enableRulesetIds?: string[] }) || {},
          );
        },
      ],
      [
        'baglib-dnr:get-enabled-rulesets',
        (_ev, extId: unknown) => this.getEnabledRulesets(String(extId || '')),
      ],
    ];
  }

  public registerIpcHandlers(): void {
    if (this.ipcRegistered || !ipcMain || typeof ipcMain.handle !== 'function') return;
    this.ipcRegistered = true;
    for (const [channel, handler] of this.getDnrHandlerEntries()) {
      ipcMain.handle(channel, handler as Parameters<typeof ipcMain.handle>[1]);
    }
  }

  public registerExtension(
    runtimeId: string,
    extDir: string,
    ruleResources: DnrRuleResourceEntry[] = [],
    targetSession?: Session,
  ): void {
    const state = this.getOrCreateState(runtimeId);
    state.staticRulesets.clear();
    state.enabledRulesetIds.clear();

    for (const res of ruleResources) {
      const fullPath = path.resolve(extDir, res.path);
      if (!fullPath.startsWith(path.resolve(extDir)) || !fs.existsSync(fullPath)) continue;
      try {
        const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
        const rules = sanitizeDnrRules(parsed);
        state.staticRulesets.set(res.id, rules);
        if (res.enabled) {
          state.enabledRulesetIds.add(res.id);
        }
      } catch {
        // Ignore malformed optional ruleset files
      }
    }

    if (targetSession) {
      this.knownSessions.add(targetSession);
      let idSet = this.sessionExtensionIds.get(targetSession);
      if (!idSet) {
        idSet = new Set<string>();
        this.sessionExtensionIds.set(targetSession, idSet);
      }
      idSet.add(runtimeId);
    }

    this.syncAllAttachedSessions();
  }

  public unregisterExtension(runtimeId: string, targetSession?: Session): void {
    if (targetSession) {
      this.sessionExtensionIds.get(targetSession)?.delete(runtimeId);
      let stillUsedElsewhere = false;
      for (const ses of this.knownSessions) {
        if (this.sessionExtensionIds.get(ses)?.has(runtimeId)) {
          stillUsedElsewhere = true;
          break;
        }
      }
      if (!stillUsedElsewhere) {
        this.extensions.delete(runtimeId);
      }
    } else {
      this.extensions.delete(runtimeId);
    }
    this.syncAllAttachedSessions();
  }

  public setSessionHasMv2WebRequest(targetSession: Session, active: boolean): void {
    this.sessionMv2WebRequestActive.set(targetSession, active);
    this.knownSessions.add(targetSession);
    this.syncSessionWebRequest(targetSession);
  }

  public attachToSession(targetSession: Session): void {
    if (!targetSession) return;
    this.knownSessions.add(targetSession);
    if (!this.attachedSessions.has(targetSession)) {
      this.attachedSessions.add(targetSession);
      this.hookServiceWorkerIpc(targetSession);
    }
    this.syncSessionWebRequest(targetSession);
  }

  private hookServiceWorkerIpc(targetSession: Session): void {
    try {
      const swRegistry = (targetSession as unknown as {
        serviceWorkers?: {
          on?: (
            ev: string,
            cb: (details: { runningStatus?: string; versionId: number }) => void,
          ) => void;
          getWorkerFromVersionID?: (versionId: number) => {
            scope?: string;
            ipc?: { handle?: (ch: string, fn: (...args: unknown[]) => unknown) => void };
          } | null;
        };
      }).serviceWorkers;

      if (!swRegistry || typeof swRegistry.on !== 'function' || typeof swRegistry.getWorkerFromVersionID !== 'function') {
        return;
      }

      swRegistry.on('running-status-changed', ({ runningStatus, versionId }) => {
        if (runningStatus !== 'starting') return;
        const worker = swRegistry.getWorkerFromVersionID?.(versionId);
        if (!worker?.scope?.startsWith('chrome-extension://') || !worker.ipc || typeof worker.ipc.handle !== 'function') {
          return;
        }
        if (this.registeredServiceWorkers.has(worker)) return;
        this.registeredServiceWorkers.add(worker);
        for (const [channel, handler] of this.getDnrHandlerEntries()) {
          worker.ipc.handle(channel, handler);
        }
      });
    } catch {
      // Safe fallback in test mocks
    }
  }

  private hasRulesForSession(targetSession: Session): boolean {
    const allowedIds = this.sessionExtensionIds.get(targetSession);
    if (!allowedIds || allowedIds.size === 0) return false;
    for (const id of allowedIds) {
      const state = this.extensions.get(id);
      if (!state) continue;
      if (state.dynamicRules.length > 0 || state.sessionRules.length > 0) return true;
      for (const rulesetId of state.enabledRulesetIds) {
        if ((state.staticRulesets.get(rulesetId)?.length ?? 0) > 0) return true;
      }
    }
    return false;
  }

  private syncAllAttachedSessions(): void {
    for (const ses of this.knownSessions) {
      if (this.attachedSessions.has(ses)) {
        this.syncSessionWebRequest(ses);
      }
    }
  }

  private syncSessionWebRequest(targetSession: Session): void {
    const wr = (targetSession as unknown as { webRequest?: Session['webRequest'] }).webRequest;
    if (!wr || typeof wr.onBeforeRequest !== 'function') return;

    const shouldAttach =
      !this.sessionMv2WebRequestActive.get(targetSession) && this.hasRulesForSession(targetSession);

    if (shouldAttach && !this.webRequestAttachedSessions.has(targetSession)) {
      try {
        const getAllowed = () => this.sessionExtensionIds.get(targetSession);

        wr.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
          const allowed = getAllowed();
          if (this.sessionMv2WebRequestActive.get(targetSession) || !allowed || allowed.size === 0) {
            callback({ cancel: false });
            return;
          }
          const decision = this.evaluateBeforeRequest(details.url, details.resourceType, details.referrer, allowed);
          if (decision?.cancel) {
            callback({ cancel: true });
            return;
          }
          if (decision?.redirectURL) {
            callback({ redirectURL: decision.redirectURL });
            return;
          }
          callback({ cancel: false });
        });

        wr.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
          const allowed = getAllowed();
          if (this.sessionMv2WebRequestActive.get(targetSession) || !allowed || allowed.size === 0) {
            callback({ requestHeaders: details.requestHeaders });
            return;
          }
          const nextHeaders = this.evaluateBeforeSendHeaders(
            details.url,
            details.resourceType,
            details.requestHeaders,
            details.referrer,
            allowed,
          );
          callback({ requestHeaders: nextHeaders });
        });

        wr.onHeadersReceived({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
          const allowed = getAllowed();
          if (
            this.sessionMv2WebRequestActive.get(targetSession) ||
            !allowed ||
            allowed.size === 0 ||
            !details.responseHeaders
          ) {
            callback({ responseHeaders: details.responseHeaders });
            return;
          }
          const nextHeaders = this.evaluateHeadersReceived(
            details.url,
            details.resourceType,
            details.responseHeaders,
            details.referrer,
            allowed,
          );
          callback({ responseHeaders: nextHeaders });
        });

        this.webRequestAttachedSessions.add(targetSession);
      } catch {
        // Safe fallback in test mocks
      }
    } else if (!shouldAttach && this.webRequestAttachedSessions.has(targetSession)) {
      try {
        wr.onBeforeRequest(null);
        wr.onBeforeSendHeaders(null);
        wr.onHeadersReceived(null);
      } catch {
        // Ignore on destroyed session
      }
      this.webRequestAttachedSessions.delete(targetSession);
    }
  }

  public updateDynamicRules(
    runtimeId: string,
    opts: { removeRuleIds?: number[]; addRules?: unknown[] },
  ): void {
    if (!runtimeId) return;
    const state = this.getOrCreateState(runtimeId);
    const removeSet = new Set(Array.isArray(opts.removeRuleIds) ? opts.removeRuleIds : []);
    const added = sanitizeDnrRules(opts.addRules);
    const addedIds = new Set(added.map((r) => r.id));
    state.dynamicRules = [
      ...state.dynamicRules.filter((r) => !removeSet.has(r.id) && !addedIds.has(r.id)),
      ...added,
    ];
    this.savePersistedDynamicRules();
    this.syncAllAttachedSessions();
  }

  public getDynamicRules(runtimeId: string, filter?: { ruleIds?: number[] }): DnrRule[] {
    const state = this.extensions.get(runtimeId);
    if (!state) return [];
    if (filter?.ruleIds && Array.isArray(filter.ruleIds)) {
      const wanted = new Set(filter.ruleIds);
      return state.dynamicRules.filter((r) => wanted.has(r.id));
    }
    return [...state.dynamicRules];
  }

  public updateSessionRules(
    runtimeId: string,
    opts: { removeRuleIds?: number[]; addRules?: unknown[] },
  ): void {
    if (!runtimeId) return;
    const state = this.getOrCreateState(runtimeId);
    const removeSet = new Set(Array.isArray(opts.removeRuleIds) ? opts.removeRuleIds : []);
    const added = sanitizeDnrRules(opts.addRules);
    const addedIds = new Set(added.map((r) => r.id));
    state.sessionRules = [
      ...state.sessionRules.filter((r) => !removeSet.has(r.id) && !addedIds.has(r.id)),
      ...added,
    ];
    this.syncAllAttachedSessions();
  }

  public getSessionRules(runtimeId: string, filter?: { ruleIds?: number[] }): DnrRule[] {
    const state = this.extensions.get(runtimeId);
    if (!state) return [];
    if (filter?.ruleIds && Array.isArray(filter.ruleIds)) {
      const wanted = new Set(filter.ruleIds);
      return state.sessionRules.filter((r) => wanted.has(r.id));
    }
    return [...state.sessionRules];
  }

  public updateEnabledRulesets(
    runtimeId: string,
    opts: { disableRulesetIds?: string[]; enableRulesetIds?: string[] },
  ): void {
    if (!runtimeId) return;
    const state = this.getOrCreateState(runtimeId);
    for (const id of opts.disableRulesetIds ?? []) {
      state.enabledRulesetIds.delete(id);
    }
    for (const id of opts.enableRulesetIds ?? []) {
      if (state.staticRulesets.has(id)) {
        state.enabledRulesetIds.add(id);
      }
    }
    this.syncAllAttachedSessions();
  }

  public getEnabledRulesets(runtimeId: string): string[] {
    const state = this.extensions.get(runtimeId);
    if (!state) return [];
    return Array.from(state.enabledRulesetIds);
  }

  public evaluateBeforeRequest(
    rawUrl: string,
    resourceType: string,
    initiator?: string,
    allowedExtIds?: Set<string>,
  ): DnrBeforeRequestDecision | null {
    if (isInternalBaglibUrl(rawUrl)) return null;

    const matching = this.collectMatchingRules(rawUrl, resourceType, initiator, allowedExtIds).filter(
      (r) =>
        r.action.type === 'allow' ||
        r.action.type === 'allowAllRequests' ||
        r.action.type === 'block' ||
        r.action.type === 'redirect' ||
        r.action.type === 'upgradeScheme',
    );
    if (matching.length === 0) return null;

    matching.sort((a, b) => {
      const pDiff = (b.priority ?? 1) - (a.priority ?? 1);
      if (pDiff !== 0) return pDiff;
      return actionPrecedence(b.action.type) - actionPrecedence(a.action.type);
    });

    const winner = matching[0];
    if (winner.action.type === 'allow' || winner.action.type === 'allowAllRequests') {
      return null;
    }
    if (winner.action.type === 'block') {
      return { cancel: true };
    }
    if (winner.action.type === 'upgradeScheme') {
      try {
        const u = new URL(rawUrl);
        if (u.protocol === 'http:') {
          u.protocol = 'https:';
          return { redirectURL: u.href };
        }
      } catch {
        return null;
      }
    }
    if (winner.action.type === 'redirect' && winner.action.redirect) {
      if (winner.action.redirect.url) {
        return { redirectURL: winner.action.redirect.url };
      }
      if (winner.action.redirect.transform) {
        try {
          const u = new URL(rawUrl);
          const tr = winner.action.redirect.transform;
          if (tr.scheme) u.protocol = `${tr.scheme}:`;
          if (tr.host) u.hostname = tr.host;
          if (tr.port !== undefined) u.port = tr.port;
          if (tr.path !== undefined) u.pathname = tr.path;
          if (tr.query !== undefined) u.search = tr.query;
          return { redirectURL: u.href };
        } catch {
          return null;
        }
      }
    }
    return null;
  }

  public evaluateBeforeSendHeaders(
    rawUrl: string,
    resourceType: string,
    requestHeaders: Record<string, string>,
    initiator?: string,
    allowedExtIds?: Set<string>,
  ): Record<string, string> {
    if (isInternalBaglibUrl(rawUrl)) return requestHeaders;

    const matching = this.collectMatchingRules(rawUrl, resourceType, initiator, allowedExtIds).filter(
      (r) => r.action.type === 'modifyHeaders' && Array.isArray(r.action.requestHeaders),
    );
    if (matching.length === 0) return requestHeaders;

    let next: Record<string, string | string[]> = { ...requestHeaders };
    for (const rule of matching) {
      next = applyHeaderOps(next, rule.action.requestHeaders!);
    }
    return next as Record<string, string>;
  }

  public evaluateHeadersReceived(
    rawUrl: string,
    resourceType: string,
    responseHeaders: Record<string, string[]>,
    initiator?: string,
    allowedExtIds?: Set<string>,
  ): Record<string, string[]> {
    if (isInternalBaglibUrl(rawUrl)) return responseHeaders;

    const matching = this.collectMatchingRules(rawUrl, resourceType, initiator, allowedExtIds).filter(
      (r) => r.action.type === 'modifyHeaders' && Array.isArray(r.action.responseHeaders),
    );
    if (matching.length === 0) return responseHeaders;

    let next: Record<string, string | string[]> = { ...responseHeaders };
    for (const rule of matching) {
      next = applyHeaderOps(next, rule.action.responseHeaders!);
    }
    return next as Record<string, string[]>;
  }

  public hasAnyRules(): boolean {
    for (const state of this.extensions.values()) {
      if (state.dynamicRules.length > 0 || state.sessionRules.length > 0) return true;
      for (const id of state.enabledRulesetIds) {
        if ((state.staticRulesets.get(id)?.length ?? 0) > 0) return true;
      }
    }
    return false;
  }

  private collectMatchingRules(
    rawUrl: string,
    resourceType: string,
    initiator?: string,
    allowedExtIds?: Set<string>,
  ): DnrRule[] {
    const matched: DnrRule[] = [];
    for (const [extId, state] of this.extensions.entries()) {
      if (allowedExtIds && !allowedExtIds.has(extId)) continue;
      for (const id of state.enabledRulesetIds) {
        for (const rule of state.staticRulesets.get(id) ?? []) {
          if (matchesCondition(rule, rawUrl, resourceType, initiator)) matched.push(rule);
        }
      }
      for (const rule of state.dynamicRules) {
        if (matchesCondition(rule, rawUrl, resourceType, initiator)) matched.push(rule);
      }
      for (const rule of state.sessionRules) {
        if (matchesCondition(rule, rawUrl, resourceType, initiator)) matched.push(rule);
      }
    }
    return matched;
  }

  private getOrCreateState(runtimeId: string): ExtensionDnrState {
    let state = this.extensions.get(runtimeId);
    if (!state) {
      state = {
        staticRulesets: new Map(),
        enabledRulesetIds: new Set(),
        dynamicRules: [],
        sessionRules: [],
      };
      this.extensions.set(runtimeId, state);
    }
    return state;
  }

  private loadPersistedDynamicRules(): void {
    if (!this.dynamicStorePath || !fs.existsSync(this.dynamicStorePath)) return;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.dynamicStorePath, 'utf8')) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object') return;
      for (const [extId, rawRules] of Object.entries(parsed)) {
        const state = this.getOrCreateState(extId);
        state.dynamicRules = sanitizeDnrRules(rawRules);
      }
    } catch {
      // Ignore corrupt cache
    }
  }

  private savePersistedDynamicRules(): void {
    if (!this.dynamicStorePath) return;
    try {
      const out: Record<string, DnrRule[]> = {};
      for (const [extId, state] of this.extensions.entries()) {
        if (state.dynamicRules.length > 0) {
          out[extId] = state.dynamicRules;
        }
      }
      fs.mkdirSync(path.dirname(this.dynamicStorePath), { recursive: true });
      fs.writeFileSync(this.dynamicStorePath, JSON.stringify(out, null, 2), 'utf8');
    } catch {
      // Ignore write error
    }
  }
}

export const dnrRuleEngine = new DnrRuleEngine();
