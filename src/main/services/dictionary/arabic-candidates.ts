/**
 * BagLib — Context-aware Arabic dictionary candidate builder (KEY-938)
 *
 * Prevents leading root letters (و ف ب ل ك) from being stripped as guessed prepositions
 * when the word itself is known (a headword in an installed dictionary or an unprefixed
 * AraMorph analysis), and ranks genuinely identified roots above guessed prefix-stripped stems.
 */

import type { DictionaryLookupCandidate } from '../../../shared/types/dictionary';
import {
  buildLookupCandidates,
  normalizeArabicLetters,
  stripArabicDiacritics,
} from '../../../shared/utils/lookup-candidates';
import { buckwalterToArabic, type AraMorphSolution } from './aramorph';

const HAS_ARABIC_RE = /[\u0600-\u06FF]/u;

// Definite-article & compound definite prefixes (longest first).
const DEFINITE_PREFIXES = [
  'وبال', 'فبال', 'كبال',
  'ولل', 'فلل',
  'وال', 'فال', 'كال', 'بال', 'لل', 'ال',
] as const;

// Two-letter non-definite proclitic combinations (only tried when the word itself is unknown).
const COMPOUND_PROCLITIC_PREFIXES = [
  'وب', 'فب', 'وك', 'فك', 'ول', 'فل', 'وس', 'فس',
] as const;

// Single-letter proclitics that are also very common first root letters.
const SINGLE_PROCLITIC_PREFIXES = ['و', 'ف', 'ب', 'ل', 'ك', 'س'] as const;

// Imperfect-tense verb prefixes (lowest priority fallback when no direct root matches).
const VERB_PREFIXES = ['ي', 'ت', 'ن', 'ا'] as const;

const ARABIC_SUFFIXES = [
  'هما', 'كما', 'تين', 'تان',
  'هم', 'هن', 'كم', 'كن', 'ها', 'نا', 'ين', 'ون', 'ان', 'ات', 'ية', 'يه',
  'وا', 'ه', 'ي', 'ك', 'ت', 'ة',
] as const;

export interface ArabicCandidateOptions {
  lang?: string | null;
  /** Returns true when the normalized Arabic token is an exact headword in any enabled dictionary. */
  isKnownHeadword?: (normalizedToken: string) => boolean;
  /** True when at least one enabled dictionary indexes derived/word headwords (not only roots). */
  hasWordDictionary?: boolean;
  /** Buckwalter AraMorph solutions when `ar_en` is available, or null when absent. */
  araMorphSolutions?: AraMorphSolution[] | null;
}

/**
 * Extracts 3-letter triliteral roots directly from an Arabic word using common morphological
 * patterns (Awzan) WITHOUT stripping leading single-letter proclitics (و ف ب ل ك).
 */
export function extractDirectPatternRoots(token: string): string[] {
  const s = normalizeArabicLetters(stripArabicDiacritics(token.trim()));
  const roots = new Set<string>();
  const len = s.length;

  if (len === 4) {
    // فاعل -> فعل (كاتب -> كتب, صابر -> صبر, والد -> ولد)
    if (s[1] === 'ا') roots.add(s[0] + s[2] + s[3]);
    // مفعل -> فعل (مكتب -> كتب, مسجد -> سجد)
    if (s[0] === 'م') roots.add(s.slice(1));
    // أفعل -> فعل (أكبر -> كبر, أحسن -> حسن)
    if (s[0] === 'ا') roots.add(s.slice(1));
    // فعول -> فعل (جلوس -> جلس, خروج -> خرج)
    if (s[2] === 'و') roots.add(s[0] + s[1] + s[3]);
    // فعيل -> فعل (كريم -> كرم, فقير -> فقر, كبير -> كبر)
    if (s[2] === 'ي') roots.add(s[0] + s[1] + s[3]);
    // فعال -> فعل (كتاب -> كتب, بلاد -> بلد, كلام -> كلم, لسان -> لسن, لباس -> لبس, جبال -> جبل)
    if (s[2] === 'ا') roots.add(s[0] + s[1] + s[3]);
  } else if (len === 5) {
    // افتعل -> فعل (اجتمع -> جمع, استمع -> سمع)
    if (s[0] === 'ا' && s[2] === 'ت' && s[3] !== 'ا') roots.add(s[1] + s[3] + s[4]);
    // مفعول -> فعل (مكتوب -> كتب, معلوم -> علم)
    if (s[0] === 'م' && s[3] === 'و') roots.add(s[1] + s[2] + s[4]);
    // تفعيل -> فعل (تعليم -> علم, تكريم -> كرم)
    if (s[0] === 'ت' && s[3] === 'ي') roots.add(s[1] + s[2] + s[4]);
    // تفاعل -> فعل (تناول -> نول, تدارس -> درس)
    if (s[0] === 'ت' && s[2] === 'ا') roots.add(s[1] + s[3] + s[4]);
    // مفاعلة -> فعل (مشاركة -> شرك, مقاتلة -> قتل)
    if (s[0] === 'م' && s[2] === 'ا' && s.endsWith('ه')) roots.add(s[1] + s[3] + s[4]);
    // انفعَل -> فعل (انكسر -> كسر)
    if (s.startsWith('ان') && s[3] !== 'ا') roots.add(s.slice(2));
  } else if (len === 6) {
    // استفعل -> فعل (استخرج -> خرج, استغفر -> غفر)
    if (s.startsWith('است')) roots.add(s.slice(3));
    // مستفعل -> فعل (مستخرج -> خرج)
    if (s.startsWith('مست')) roots.add(s.slice(3));
    // انفعال -> فعل (انكسار -> كسر, انطلاق -> طلق)
    if (s.startsWith('ان') && s[4] === 'ا') roots.add(s[2] + s[3] + s[5]);
    // افتعال -> فعل (اجتماع -> جمع, احتمال -> حمل)
    if (s[0] === 'ا' && s[2] === 'ت' && s[4] === 'ا') roots.add(s[1] + s[3] + s[5]);
  } else if (len === 7) {
    // استفعال -> فعل (استخراج -> خرج, استفهام -> فهم)
    if (s.startsWith('است') && s[5] === 'ا') roots.add(s[3] + s[4] + s[6]);
  }

  return Array.from(roots).filter((r) => r.length === 3);
}

function stripSuffixesOnly(token: string): string[] {
  const out = new Set<string>();
  const forms = [token];
  const norm = normalizeArabicLetters(token);
  if (norm !== token) forms.push(norm);
  for (const current of forms) {
    for (const suffix of ARABIC_SUFFIXES) {
      if (current.endsWith(suffix) && current.length - suffix.length >= 3) {
        out.add(current.slice(0, current.length - suffix.length));
      }
    }
  }
  return Array.from(out);
}

function hollowRoots(token: string): string[] {
  const s = normalizeArabicLetters(stripArabicDiacritics(token));
  if (s.length === 3 && s[1] === 'ا') {
    return [`${s[0]}و${s[2]}`, `${s[0]}ي${s[2]}`];
  }
  return [];
}

function geminateRoot(token: string): string | null {
  const s = normalizeArabicLetters(stripArabicDiacritics(token));
  if (s.length === 2 && /^[\u0621-\u064A]{2}$/u.test(s)) {
    return `${s}${s[1]}`;
  }
  return null;
}

/**
 * Generates prioritized dictionary lookup candidates for Arabic and non-Arabic queries.
 * Non-Arabic words delegate directly to `buildLookupCandidates`.
 */
export function buildDictionaryCandidates(
  word: string,
  options?: ArabicCandidateOptions
): DictionaryLookupCandidate[] {
  const trimmed = word.trim();
  if (!trimmed) return [];

  if (!HAS_ARABIC_RE.test(trimmed)) {
    return buildLookupCandidates(trimmed, options?.lang);
  }

  const candidates: DictionaryLookupCandidate[] = [];
  const seen = new Set<string>();

  const add = (token: string, type: DictionaryLookupCandidate['type'], weight: number) => {
    const t = token.trim();
    if (!t || seen.has(t)) return;
    seen.add(t);
    candidates.push({ token: t, type, weight });
  };

  // 1. Exact, Unicode-normalized, diacritic-stripped, and letter-normalized forms
  add(trimmed, 'exact', 100);
  add(trimmed.normalize('NFC'), 'normalized', 95);
  add(trimmed.normalize('NFD'), 'normalized', 94);

  const stripped = stripArabicDiacritics(trimmed);
  if (stripped !== trimmed) {
    add(stripped, 'stripped_diacritics', 82);
    add(stripped.normalize('NFC'), 'stripped_diacritics', 81);
    add(stripped.normalize('NFD'), 'stripped_diacritics', 80);
  }

  const normalized = normalizeArabicLetters(stripped);
  if (normalized !== stripped) {
    add(normalized, 'normalized', 75);
  }

  // 2. Check whether the unstripped word itself is known (installed dictionary or unprefixed AraMorph)
  const knownInDict = Boolean(options?.isKnownHeadword?.(normalized));
  const solutions = options?.araMorphSolutions ?? [];
  const unprefixedSols = solutions.filter((s) => s.prefixBuckwalter === '');
  const prefixedSols = solutions.filter((s) => s.prefixBuckwalter !== '');
  const knownInAraMorph = unprefixedSols.length > 0;
  const wordIsKnown = knownInDict || knownInAraMorph;

  // 3. Tier 1: Trusted AraMorph solutions (when ar_en is available)
  // If the word has valid unprefixed analyses, ignore prefixed analyses (e.g. ك + ريم for كريم).
  const trustedSols = unprefixedSols.length > 0 ? unprefixedSols : prefixedSols;
  for (const sol of trustedSols) {
    const lemma = stripArabicDiacritics(sol.lemmaArabic).trim();
    if (lemma && lemma.length >= 2) {
      add(lemma, 'lemma', 72);
    }
    const stem = stripArabicDiacritics(buckwalterToArabic(sol.stemBuckwalter)).trim();
    if (stem && stem.length >= 2) {
      add(stem, 'stem', 70);
    }
    const root = stripArabicDiacritics(sol.rootArabic).trim();
    if (root && root.length >= 2) {
      add(root, 'arabic_root', 68);
      const gem = geminateRoot(root);
      if (gem) add(gem, 'arabic_root', 67);
    }
    if (lemma) {
      const gem = geminateRoot(lemma);
      if (gem) add(gem, 'arabic_root', 67);
      for (const r of extractDirectPatternRoots(lemma)) {
        add(r, 'arabic_root', 66);
      }
    }
  }

  // 4. Tier 2: Direct morphological pattern roots & suffix-only stems (no leading proclitic stripped)
  // Special case when AraMorph is absent but a word-bearing dictionary is installed:
  // an unknown 4-letter word starting with conjunction و/ف followed by a known 3-letter hollow verb
  // (e.g. فقال -> قال, وكان -> كان) prefers the known verb & its hollow root over a guessed فعال root (فقل).
  const isConjunctionHollowVerb =
    !wordIsKnown &&
    Boolean(options?.hasWordDictionary) &&
    stripped.length === 4 &&
    (stripped[0] === 'و' || stripped[0] === 'ف') &&
    stripped[2] === 'ا' &&
    Boolean(options?.isKnownHeadword?.(normalizeArabicLetters(stripped.slice(1))));

  if (isConjunctionHollowVerb) {
    const verb = stripped.slice(1);
    add(verb, 'stem', 67);
    for (const hr of hollowRoots(verb)) {
      add(hr, 'arabic_root', 66);
    }
  }

  for (const root of extractDirectPatternRoots(stripped)) {
    add(root, 'arabic_root', 65);
  }

  const suffixStems = stripSuffixesOnly(stripped);
  for (const stem of suffixStems) {
    add(stem, 'stem', 64);
    for (const root of extractDirectPatternRoots(stem)) {
      add(root, 'arabic_root', 63);
    }
  }

  // 5. Tier 3: Definite-article & unambiguous multi-letter prefixes
  const baseForms = normalized !== stripped ? [stripped, normalized] : [stripped];
  let matchedDefinitePrefix = false;
  for (const form of baseForms) {
    for (const prefix of DEFINITE_PREFIXES) {
      if (form.startsWith(prefix) && form.length - prefix.length >= 2) {
        matchedDefinitePrefix = true;
        const rem = form.slice(prefix.length);
        add(rem, 'stem', 62);
        for (const root of extractDirectPatternRoots(rem)) {
          add(root, 'arabic_root', 59);
        }
        for (const sub of stripSuffixesOnly(rem)) {
          add(sub, 'stem', 61);
          for (const root of extractDirectPatternRoots(sub)) {
            add(root, 'arabic_root', 58);
          }
        }
        const gem = geminateRoot(rem);
        if (gem) add(gem, 'arabic_root', 57);
        for (const hr of hollowRoots(rem)) {
          add(hr, 'arabic_root', 36);
        }
        // Once the longest definite prefix matched, do not also strip a shorter definite prefix
        // (e.g. for بالحق, match بال -> حق, never strip only ب -> الحق -> لحق).
        break;
      }
    }
  }

  // Two-letter non-definite proclitic combinations (only when the word itself is unknown and not definite)
  if (!wordIsKnown && !matchedDefinitePrefix) {
    for (const form of baseForms) {
      for (const prefix of COMPOUND_PROCLITIC_PREFIXES) {
        if (form.startsWith(prefix) && form.length - prefix.length >= 3) {
          const rem = form.slice(prefix.length);
          add(rem, 'stem', 55);
          for (const sub of stripSuffixesOnly(rem)) {
            add(sub, 'stem', 54);
            for (const root of extractDirectPatternRoots(sub)) {
              add(root, 'arabic_root', 52);
            }
          }
          for (const root of extractDirectPatternRoots(rem)) {
            add(root, 'arabic_root', 52);
          }
        }
      }
    }
  }

  // 6. Tier 4: Imperfect verb prefixes (always below direct roots & AraMorph)
  if (!matchedDefinitePrefix) {
    for (const form of baseForms) {
      for (const prefix of VERB_PREFIXES) {
        if (form.startsWith(prefix) && form.length - prefix.length >= 3) {
          const rem = form.slice(prefix.length);
          add(rem, 'stem', 46);
          for (const sub of stripSuffixesOnly(rem)) {
            add(sub, 'stem', 45);
            for (const root of extractDirectPatternRoots(sub)) {
              add(root, 'arabic_root', 43);
            }
          }
          for (const root of extractDirectPatternRoots(rem)) {
            add(root, 'arabic_root', 43);
          }
        }
      }
    }
  }

  // 7. Tier 5: Single-letter proclitics (و ف ب ل ك س) — ONLY when the word itself is NOT known.
  // Ranked below direct roots (65) and AraMorph roots (68) so a real root always beats a guessed stem.
  if (!wordIsKnown && !matchedDefinitePrefix) {
    for (const form of baseForms) {
      for (const prefix of SINGLE_PROCLITIC_PREFIXES) {
        if (form.startsWith(prefix) && form.length - prefix.length >= 3) {
          const rem = form.slice(prefix.length);
          add(rem, 'stem', 45);
          for (const sub of stripSuffixesOnly(rem)) {
            add(sub, 'stem', 44);
            for (const root of extractDirectPatternRoots(sub)) {
              add(root, 'arabic_root', 40);
            }
          }
          for (const root of extractDirectPatternRoots(rem)) {
            add(root, 'arabic_root', 40);
          }
          for (const hr of hollowRoots(rem)) {
            add(hr, 'arabic_root', 35);
          }
        }
      }
    }
  }

  // Low-priority hollow root fallback for 3-letter words like قال -> قول, ناس -> نوس
  for (const hr of hollowRoots(stripped)) {
    add(hr, 'arabic_root', 35);
  }

  return candidates.sort((a, b) => b.weight - a.weight);
}
