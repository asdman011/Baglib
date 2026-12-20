/**
 * KEY-758: whether a Quran ayah, hadith or poem inserted into a note goes into the sentence (true) or into a
 * highlighted card of its own (false, the default). Read without waiting at the moment of insertion, so it is kept
 * here, loaded once and followed through the settings' change signal.
 */
export const QUOTE_INLINE_KEY = 'notes.quoteInline.v1';

let inline = false;
let started = false;

export function quoteInline(): boolean {
  if (!started && typeof window !== 'undefined' && window.electronAPI?.settings) {
    started = true;
    const settings = window.electronAPI.settings;
    void Promise.resolve(settings.get(QUOTE_INLINE_KEY, false)).then(value => { inline = value === true; }, () => {});
    settings.onChanged?.(({ key, value }) => { if (key === QUOTE_INLINE_KEY) inline = value === true; });
  }
  return inline;
}
