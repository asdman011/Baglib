/**
 * Online Quran lookups from quran.ai (KEY-489, option C of KEY-493). Off until the user turns them on. Only a verse
 * reference, an edition id or the typed search words leave the computer; results stay in memory and are never stored.
 */
export const QURAN_ONLINE_SETTING = 'quran.online.v1';
export const QURAN_ONLINE_KINDS = ['tafsir', 'translation'] as const;
export type QuranOnlineKind = typeof QURAN_ONLINE_KINDS[number];
export interface QuranOnlineEdition { id: string; name: string; author: string; language: string }
export interface QuranOnlinePassage { range: string; text: string; url: string | null }
export interface QuranOnlineText { edition: string; items: QuranOnlinePassage[] }
export interface QuranOnlineHit { surah: number; ayah: number; text: string; translation?: { text: string; edition: string; language: string } }
export type QuranOnlineError = 'online-off' | 'invalid-request' | 'offline' | 'busy' | 'not-found' | 'failed';
export type QuranOnlineResult<Value> = { ok: true; data: Value } | { ok: false; error: QuranOnlineError };
export interface QuranOnlineAPI {
  state: () => Promise<QuranOnlineResult<boolean>>;
  setEnabled: (enabled: boolean) => Promise<QuranOnlineResult<boolean>>;
  editions: (kind: QuranOnlineKind) => Promise<QuranOnlineResult<QuranOnlineEdition[]>>;
  text: (query: { kind: QuranOnlineKind; edition: string; surah: number; from: number; to?: number }) => Promise<QuranOnlineResult<QuranOnlineText>>;
  search: (query: { text: string; language: 'ar' | 'en' }) => Promise<QuranOnlineResult<QuranOnlineHit[]>>;
}

/** Edition ids look like `ar-muyassar` or `en-sahih-international`. */
export const isQuranOnlineEdition = (value: unknown): value is string => typeof value === 'string' && /^[a-z]{2,3}-[a-z0-9-]{1,80}$/u.test(value);
