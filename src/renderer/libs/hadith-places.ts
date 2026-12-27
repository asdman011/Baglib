/**
 * KEY-838: a comment on a hadith is kept under the hadith's number in the research database, `commentary:hadith:12:…`. Here
 * that number becomes the hadith's own address, `commentary:sunnah:…`, so that Notes can say which hadith it is on, file it
 * in the Sunnah's folder and open it. What is stored stays as it is.
 */
const COMMENT = /^commentary:hadith:(\d{1,12})(?=[#:])/u;
const known = new Map<string, string>();

/** The comments that name a hadith by its number, with that number read. True when something new is known. */
export async function readHadithPlaces(locations: readonly (string | undefined)[]): Promise<boolean> {
  const ids = [...new Set(locations.flatMap(location => COMMENT.exec(location ?? '')?.[1] ?? []))].filter(id => !known.has(id));
  if (!ids.length) return false;
  const found = await window.electronAPI?.sunnah?.places?.(ids.slice(0, 5000).map(Number)).catch(() => null);
  if (!found?.ok) return false;
  const places = Object.entries(found.data as Record<string, string>);
  for (const [id, target] of places) known.set(id, target);
  return places.length > 0;
}
/** The place of a comment as it is shown; anything else is given back as it is. */
export const shownPlace = (location: string): string => location.replace(COMMENT, (all, id: string) => known.has(id) ? `commentary:${known.get(id)}` : all);
