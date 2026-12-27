import { parseQuranTarget } from '../../shared/study-notes';
import { SURAH_NAMES_AR, SURAH_NAMES_EN } from '../../shared/quran-wird';
import { quranReferenceLabel } from './quran-reference-label';

const plain = (text: string) => text.replace(/[\u2066-\u2069\u200e\u200f]/gu, '').replace(/[٠-٩]/gu, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit))).trim();

/**
 * KEY-842: the words a study link is shown with. A link to an ayah names the surah and the ayah in the reader's language.
 * Links kept earlier say "60:7 · KFGQPC Hafs script · …", or have the surah's name in the other language: these are put
 * right where they are shown, and what is stored stays as it is. Words the reader wrote are never changed.
 */
export function studyLinkWords(target: string, label: string, lang: string): string {
  const ayah = parseQuranTarget(target);
  if (!ayah) return label;
  const [head, ...rest] = label.split(' · '), said = plain(head);
  const place = quranReferenceLabel(ayah, lang);
  if (!said || said === target) return place;
  const numbered = new RegExp(`^${ayah.surah}\\s*:\\s*\\d+(?:\\s*[-–]\\s*\\d+)?$`, 'u').test(said);
  const named = [SURAH_NAMES_EN, SURAH_NAMES_AR].some(names => said.startsWith(`${names[ayah.surah - 1]} `) && /^\d+(?:\s*[-–]\s*\d+)?$/u.test(said.slice(names[ayah.surah - 1].length + 1).trim()));
  if (!numbered && !named) return label;
  // After the bare numbers came the name of the script or translation that the words were read from.
  return [place, ...(numbered && rest.length > 1 ? rest.slice(1) : rest)].join(' · ');
}
