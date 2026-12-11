import { getFeedRepository } from './feed-db';
import { normalizeRssHubInstance, rssHubInstances } from './rsshub';

/** The user's own RSSHub servers (Feed meta `rsshub.instances`), checked and normalized (KEY-615). */
export function getCustomRssHubInstances(): string[] {
  try {
    const raw = getFeedRepository().getMeta<unknown>('rsshub.instances', []);
    return Array.isArray(raw) ? raw.map((v) => normalizeRssHubInstance(String(v))).filter((v): v is string => Boolean(v)) : [];
  } catch {
    return [];
  }
}

export function setCustomRssHubInstances(values: unknown): string[] {
  const list = Array.isArray(values) ? values : typeof values === 'string' ? values.split(/[\s,]+/u) : [];
  const clean = [...new Set(list.map((v) => normalizeRssHubInstance(String(v))).filter((v): v is string => Boolean(v)))].slice(0, 5);
  getFeedRepository().setMeta('rsshub.instances', clean);
  return clean;
}

export function rssHubSettingsState(): { custom: string[]; all: string[] } {
  const custom = getCustomRssHubInstances();
  return { custom, all: rssHubInstances(custom) };
}
