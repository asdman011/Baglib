import {
  isScholarlyInterestTag,
  resolveSourceSubjectMode,
  type FeedSourceSubjectMode,
  type FeedSubjectOrigin,
  type ScholarlyInterestTag,
} from '../../../shared/feed';
import { normalizeArabicText } from '../../../shared/utils/text-normalizer';

export type AutoSubjectOrigin = Exclude<FeedSubjectOrigin, 'model' | 'user'>;

export interface ClassifiedSubject {
  subject: ScholarlyInterestTag;
  origin: AutoSubjectOrigin;
  evidence: string;
}

export interface SubjectClassifierInput {
  title: string;
  summary?: string | null;
  url: string;
  feedCategories?: readonly string[];
  sourceTags?: readonly ScholarlyInterestTag[];
  sourceMode?: FeedSourceSubjectMode | null;
  sourceTitle?: string;
}

const CONFIDENCE_THRESHOLD = 3;
const MAX_SUBJECTS = 2;

const ORIGIN_PRIORITY: Record<AutoSubjectOrigin, number> = {
  source: 4,
  feed_tag: 3,
  url: 2,
  keyword: 1,
};

/**
 * Normalize text for whole-word subject matching without collapsing ة into ه
 * (preserving orthographic precision for Arabic terms).
 */
export function normalizeSubjectText(text: string): string {
  if (!text) return '';
  return normalizeArabicText(text, {
    normalizeAlefs: true,
    normalizeTaaMarbuta: false,
    normalizeAlefMaksura: true,
    normalizeWawHamza: true,
    normalizeYaaHamza: true,
    stripDiacritics: true,
    stripTatweel: true,
    lowercase: true,
  })
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsArabic(str: string): boolean {
  return /[\u0600-\u06FF]/.test(str);
}

interface CompiledTerm {
  raw: string;
  regex: RegExp;
}

function compileWholeWordTerm(raw: string): CompiledTerm {
  const norm = normalizeSubjectText(raw);
  const escaped = escapeRegExp(norm).replace(/ /g, '\\s+');
  if (containsArabic(norm)) {
    // Allow optional Arabic definite article / single-letter clitic prefix (و/ف/ب/ل + ال)
    // on whole-word Arabic boundaries so "الاقتصاد" matches "اقتصاد" without substring false positives.
    const prefix = norm.startsWith('ال') ? '(?:[وفبل])?' : '(?:(?:[وفبل])?ال)?';
    return {
      raw,
      regex: new RegExp(`(?<![\\u0621-\\u064A\\u066E-\\u06D3\\p{N}])${prefix}${escaped}(?![\\u0621-\\u064A\\u066E-\\u06D3\\p{N}])`, 'u'),
    };
  }
  return {
    raw,
    regex: new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'iu'),
  };
}

const RAW_KEYWORDS: Record<ScholarlyInterestTag, readonly string[]> = {
  quran: [
    'قرآن', 'تفسير', 'تلاوة', 'تجويد', 'قراءات', 'تدبر', 'مصحف', 'سورة', 'آية', 'آيات', 'إعجاز قرآني', 'علوم القرآن',
    'quran', "qur'an", 'quranic', 'tafsir', 'tajweed', 'surah', 'ayah',
  ],
  hadith: [
    'حديث', 'أحاديث', 'السنة النبوية', 'صحيح البخاري', 'صحيح مسلم', 'إسناد', 'تخريج', 'مصطلح الحديث', 'علل الحديث', 'الجرح والتعديل', 'محدث',
    'hadith', 'sunnah', 'isnad', 'sahih bukhari', 'sahih muslim', 'muhaddith', 'prophetic tradition',
  ],
  fiqh: [
    'فقه', 'فتوى', 'فتاوى', 'حلال', 'حرام', 'زكاة', 'صلاة', 'صيام', 'أصول الفقه', 'مقاصد الشريعة', 'شريعة', 'مذهب', 'مذاهب', 'نوازل', 'فقهي', 'فقهية',
    'fiqh', 'fatwa', 'fatwas', 'sharia', 'shariah', 'islamic jurisprudence', 'islamic law', 'zakat', 'halal', 'usul al-fiqh',
  ],
  aqeedah: [
    'عقيدة', 'توحيد', 'إيمان', 'أسماء وصفات', 'بدعة', 'قضاء وقدر', 'إلحاد', 'شبهات', 'عقائدي',
    'aqeedah', 'aqidah', 'tawhid', 'tawheed', 'islamic creed', 'islamic theology',
  ],
  arabic: [
    'نحو', 'صرف', 'بلاغة', 'لغة عربية', 'اللغة العربية', 'أدب عربي', 'شعر عربي', 'قصيدة', 'معجم', 'معاجم', 'فصاحة', 'إعراب', 'عروض',
    'arabic language', 'arabic grammar', 'arabic literature', 'arabic poetry', 'balaghah', 'nahw', 'lexicography',
  ],
  raqaiq: [
    'رقائق', 'تزكية', 'إخلاص', 'توبة', 'خشوع', 'أذكار', 'دعاء', 'زهد', 'ورع', 'محاسبة النفس', 'موعظة', 'تذكير',
    'raqaiq', 'tazkiyah', 'dhikr', 'remembrance of allah', 'spiritual reminder', 'repentance',
  ],
  math: [
    'رياضيات', 'جبر', 'تفاضل', 'تكامل', 'إحصاء', 'احتمالات', 'نظرية الأعداد', 'معادلة', 'معادلات', 'برهان رياضي', 'مبرهنة', 'طوبولوجيا',
    'mathematics', 'math', 'algebra', 'geometry', 'calculus', 'topology', 'number theory', 'prime number', 'prime numbers', 'theorem', 'mathematical', 'combinatorics',
  ],
  physics: [
    'فيزياء', 'ميكانيكا الكم', 'كمي', 'نسبية', 'ثقب أسود', 'ثقوب سوداء', 'مجرة', 'مجرات', 'فلك', 'فضاء', 'كوكب', 'كواكب', 'تلسكوب', 'جيمس ويب', 'جسيمات', 'طاقة نووية', 'اندماج نووي', 'جاذبية', 'كهرومغناطيسية',
    'physics', 'physicist', 'physicists', 'quantum', 'relativity', 'black hole', 'black holes', 'galaxy', 'galaxies', 'astronomy', 'astrophysics', 'cosmology', 'telescope', 'particle physics', 'nuclear fusion', 'dark matter', 'dark energy', 'gravitational', 'photon', 'superconductor', 'exoplanet', 'spacecraft', 'nasa',
  ],
  biology: [
    'أحياء', 'بيولوجيا', 'جينات', 'وراثة', 'حمض نووي', 'خلية', 'خلايا', 'بكتيريا', 'فيروس', 'لقاح', 'لقاحات', 'طب', 'علاج', 'أمراض', 'سرطان', 'مناعة', 'أعصاب', 'دماغ', 'بيئة', 'مناخ', 'تغير المناخ', 'تنوع حيوي', 'كائنات حية',
    'biology', 'biologist', 'genetics', 'genome', 'dna', 'rna', 'crispr', 'bacteria', 'virus', 'vaccine', 'vaccines', 'medicine', 'medical', 'clinical trial', 'cancer', 'immunology', 'neuroscience', 'brain', 'biodiversity', 'ecosystem', 'wildlife', 'species', 'climate change', 'evolution', 'fossil', 'health',
  ],
  economics: [
    'اقتصاد', 'اقتصادي', 'اقتصادية', 'تضخم', 'بنك مركزي', 'أسعار الفائدة', 'بورصة', 'أسهم', 'نفط', 'رسوم جمركية', 'ركود', 'نمو اقتصادي', 'ناتج محلي', 'عملة', 'دولار', 'استثمار', 'ديون', 'ميزانية', 'أسواق مالية', 'تجارة',
    'economics', 'economic', 'economy', 'inflation', 'central bank', 'interest rate', 'interest rates', 'federal reserve', 'gdp', 'recession', 'stock market', 'stocks', 'tariff', 'tariffs', 'trade war', 'fiscal', 'monetary policy', 'oil prices', 'imf', 'world bank', 'unemployment', 'markets', 'business', 'finance', 'financial',
  ],
  history: [
    'تاريخ', 'تاريخي', 'تاريخية', 'حضارة', 'آثار', 'حفريات', 'مخطوط', 'مخطوطات', 'الدولة العثمانية', 'العصر العباسي', 'العصر الأموي', 'الأندلس', 'إمبراطورية', 'مؤرخ', 'مؤرخون', 'تراث',
    'history', 'historical', 'historian', 'historians', 'archaeology', 'archaeological', 'ancient', 'medieval', 'empire', 'ottoman', 'abbasid', 'umayyad', 'andalus', 'manuscript', 'manuscripts', 'dynasty', 'heritage',
  ],
  cs_ai: [
    'ذكاء اصطناعي', 'الذكاء الاصطناعي', 'تعلم الآلة', 'خوارزمية', 'خوارزميات', 'برمجة', 'برمجيات', 'حاسوب', 'حوسبة', 'أمن سيبراني', 'شبكة عصبية', 'نماذج لغوية', 'رقائق إلكترونية', 'معالج', 'تكنولوجيا', 'تقنية',
    'artificial intelligence', 'ai', 'machine learning', 'deep learning', 'large language model', 'llm', 'neural network', 'algorithm', 'algorithms', 'cybersecurity', 'software', 'programming', 'open source', 'computer science', 'semiconductor', 'microchip', 'gpu', 'robotics', 'robot', 'quantum computing', 'data center', 'technology', 'openai', 'anthropic',
  ],
  world_affairs: [
    'سياسة', 'دبلوماسية', 'انتخابات', 'برلمان', 'حكومة', 'رئيس', 'وزير', 'قمة', 'معاهدة', 'عقوبات', 'الأمم المتحدة', 'مجلس الأمن', 'صراع', 'حرب', 'هدنة', 'وقف إطلاق النار', 'مفاوضات', 'لاجئون', 'الشرق الأوسط',
    'geopolitics', 'diplomacy', 'diplomatic', 'election', 'elections', 'parliament', 'president', 'prime minister', 'summit', 'treaty', 'sanctions', 'united nations', 'security council', 'ceasefire', 'negotiations', 'refugees', 'foreign policy', 'conflict', 'military', 'nato', 'middle east', 'politics', 'world affairs',
  ],
};

const COMPILED_KEYWORDS = Object.fromEntries(
  (Object.keys(RAW_KEYWORDS) as ScholarlyInterestTag[]).map((tag) => [
    tag,
    RAW_KEYWORDS[tag].map(compileWholeWordTerm),
  ]),
) as unknown as Record<ScholarlyInterestTag, readonly CompiledTerm[]>;

interface SectionRule {
  subject: ScholarlyInterestTag | 'science_ambiguous';
  terms: readonly CompiledTerm[];
}

const FEED_TAG_RULES: readonly SectionRule[] = [
  { subject: 'quran', terms: ['quran', 'tafsir', 'قرآن', 'تفسير', 'علوم القرآن'].map(compileWholeWordTerm) },
  { subject: 'hadith', terms: ['hadith', 'sunnah', 'حديث', 'السنة'].map(compileWholeWordTerm) },
  { subject: 'fiqh', terms: ['fiqh', 'fatwa', 'sharia', 'فقه', 'فتوى', 'فتاوى', 'شريعة'].map(compileWholeWordTerm) },
  { subject: 'aqeedah', terms: ['aqeedah', 'aqidah', 'creed', 'theology', 'عقيدة', 'توحيد'].map(compileWholeWordTerm) },
  { subject: 'arabic', terms: ['arabic', 'literature', 'poetry', 'لغة عربية', 'أدب', 'شعر', 'نحو'].map(compileWholeWordTerm) },
  { subject: 'raqaiq', terms: ['raqaiq', 'tazkiyah', 'رقائق', 'تزكية'].map(compileWholeWordTerm) },
  { subject: 'math', terms: ['math', 'mathematics', 'رياضيات'].map(compileWholeWordTerm) },
  { subject: 'physics', terms: ['physics', 'space', 'astronomy', 'cosmos', 'quantum', 'فيزياء', 'فضاء', 'فلك'].map(compileWholeWordTerm) },
  { subject: 'biology', terms: ['biology', 'health', 'medicine', 'environment', 'climate', 'nature', 'life', 'wildlife', 'أحياء', 'صحة', 'طب', 'بيئة', 'مناخ'].map(compileWholeWordTerm) },
  { subject: 'economics', terms: ['economics', 'economy', 'business', 'finance', 'markets', 'money', 'اقتصاد', 'أعمال', 'مال', 'أسواق'].map(compileWholeWordTerm) },
  { subject: 'history', terms: ['history', 'heritage', 'archaeology', 'تاريخ', 'تراث', 'آثار'].map(compileWholeWordTerm) },
  { subject: 'cs_ai', terms: ['technology', 'tech', 'computing', 'computer science', 'ai', 'artificial intelligence', 'cybersecurity', 'software', 'تكنولوجيا', 'تقنية', 'ذكاء اصطناعي', 'حاسوب'].map(compileWholeWordTerm) },
  { subject: 'world_affairs', terms: ['world', 'world affairs', 'politics', 'middle east', 'international', 'geopolitics', 'us & canada', 'europe', 'africa', 'asia', 'latin america', 'سياسة', 'دولي', 'عالم', 'الشرق الأوسط', 'أخبار دولية'].map(compileWholeWordTerm) },
  { subject: 'science_ambiguous', terms: ['science', 'science & environment', 'science and environment', 'علوم', 'علم'].map(compileWholeWordTerm) },
];

interface UrlSectionRule {
  subject: ScholarlyInterestTag | 'science_ambiguous';
  pattern: RegExp;
}

const URL_SECTION_RULES: readonly UrlSectionRule[] = [
  // BBC specific compound sections
  { subject: 'science_ambiguous', pattern: /(?:^|\/)(?:science-environment|science_and_environment)(?:[-/]|$)/iu },
  { subject: 'cs_ai', pattern: /(?:^|\/)(?:science-and-tech|technology|tech|computing|computer-science|artificial-intelligence|ai|cyber|software)(?:[-/]|$)/iu },
  { subject: 'economics', pattern: /(?:^|\/)(?:economy|economics|business|ebusiness|finance|markets|اقتصاد)(?:[-/]|$)/iu },
  { subject: 'physics', pattern: /(?:^|\/)(?:physics|astronomy|space|quantum|cosmos|فيزياء|فضاء|فلك)(?:[-/]|$)/iu },
  { subject: 'math', pattern: /(?:^|\/)(?:math|mathematics|رياضيات)(?:[-/]|$)/iu },
  { subject: 'biology', pattern: /(?:^|\/)(?:biology|health|medicine|environment|climate|nature|genetics|wildlife|أحياء|صحة|طب|بيئة)(?:[-/]|$)/iu },
  { subject: 'history', pattern: /(?:^|\/)(?:history|heritage|turath|archaeology|تاريخ|تراث|آثار)(?:[-/]|$)/iu },
  { subject: 'world_affairs', pattern: /(?:^|\/)(?:world|world-middle-east|world-europe|world-africa|world-asia|world-us-canada|world-latin-america|middle-east|middleeast|uk-politics|politics|geopolitics|diplomacy|international|سياسة|دولي)(?:[-/]|$)/iu },
  { subject: 'quran', pattern: /(?:^|\/)(?:quran|tafsir|قرآن|تفسير)(?:[-/]|$)/iu },
  { subject: 'hadith', pattern: /(?:^|\/)(?:hadith|sunnah|حديث)(?:[-/]|$)/iu },
  { subject: 'fiqh', pattern: /(?:^|\/)(?:fiqh|fatwa|sharia|فقه|فتوى|فتاوى)(?:[-/]|$)/iu },
  { subject: 'aqeedah', pattern: /(?:^|\/)(?:aqeedah|aqidah|عقيدة)(?:[-/]|$)/iu },
  { subject: 'arabic', pattern: /(?:^|\/)(?:arabic-language|arabic-literature|لغة|أدب)(?:[-/]|$)/iu },
  { subject: 'raqaiq', pattern: /(?:^|\/)(?:raqaiq|tazkiyah|رقائق|تزكية)(?:[-/]|$)/iu },
  { subject: 'science_ambiguous', pattern: /(?:^|\/)(?:science|علوم)(?:[-/]|$)/iu },
];

function disambiguateScience(normTitle: string, normSummary: string, rawHint: string): ScholarlyInterestTag {
  const combined = `${normTitle} ${normSummary}`;
  let physicsHits = 0;
  let biologyHits = 0;
  for (const term of COMPILED_KEYWORDS.physics) {
    if (term.regex.test(combined)) physicsHits++;
  }
  for (const term of COMPILED_KEYWORDS.biology) {
    if (term.regex.test(combined)) biologyHits++;
  }
  if (physicsHits > biologyHits) return 'physics';
  if (biologyHits > physicsHits) return 'biology';
  // BBC science-environment defaults to biology when no physics signal is present
  if (/environment|climate|nature|بيئة|مناخ/iu.test(rawHint)) return 'biology';
  return 'physics';
}

function extractUrlPath(rawUrl: string): string {
  if (!rawUrl) return '';
  try {
    const parsed = new URL(rawUrl);
    try {
      return decodeURIComponent(parsed.pathname);
    } catch {
      return parsed.pathname;
    }
  } catch {
    return rawUrl;
  }
}

interface CandidateScore {
  subject: ScholarlyInterestTag;
  score: number;
  origin: AutoSubjectOrigin;
  evidence: string;
}

function addScore(
  map: Map<ScholarlyInterestTag, CandidateScore>,
  subject: ScholarlyInterestTag,
  points: number,
  origin: AutoSubjectOrigin,
  evidence: string,
): void {
  const existing = map.get(subject);
  if (!existing) {
    map.set(subject, { subject, score: points, origin, evidence });
    return;
  }
  existing.score += points;
  if (ORIGIN_PRIORITY[origin] > ORIGIN_PRIORITY[existing.origin]) {
    existing.origin = origin;
    existing.evidence = evidence;
  }
}

/**
 * Pure bilingual subject classifier for Feed articles (KEY-662 Phase 1).
 * Returns up to 2 subjects with origin and evidence, or [] when unconfident (Unsorted).
 */
export function classifyFeedItemSubjects(input: SubjectClassifierInput): ClassifiedSubject[] {
  const validSourceTags = (input.sourceTags ?? []).filter(isScholarlyInterestTag);
  const effectiveMode = resolveSourceSubjectMode(input.sourceMode, validSourceTags);

  if (effectiveMode === 'single' && validSourceTags.length > 0) {
    const uniqueTags = Array.from(new Set(validSourceTags)).slice(0, MAX_SUBJECTS);
    return uniqueTags.map((subject) => ({
      subject,
      origin: 'source',
      evidence: input.sourceTitle?.trim() || subject,
    }));
  }

  const normTitle = normalizeSubjectText(input.title || '');
  const normSummary = normalizeSubjectText(input.summary || '');
  const scores = new Map<ScholarlyInterestTag, CandidateScore>();

  // 1. Feed <category> / <dc:subject> / Atom <category term>
  if (Array.isArray(input.feedCategories) && input.feedCategories.length > 0) {
    for (const rawCat of input.feedCategories) {
      const trimmed = rawCat.trim();
      if (!trimmed) continue;
      const normCat = normalizeSubjectText(trimmed);
      if (!normCat) continue;
      for (const rule of FEED_TAG_RULES) {
        const matchedTerm = rule.terms.find((t) => t.regex.test(normCat));
        if (!matchedTerm) continue;
        const resolved: ScholarlyInterestTag =
          rule.subject === 'science_ambiguous'
            ? disambiguateScience(normTitle, normSummary, trimmed)
            : rule.subject;
        addScore(scores, resolved, 5, 'feed_tag', trimmed);
        break;
      }
    }
  }

  // 2. URL path section
  const urlPath = extractUrlPath(input.url);
  if (urlPath) {
    const normPath = normalizeSubjectText(urlPath.replace(/\//g, ' / '));
    for (const rule of URL_SECTION_RULES) {
      const m = urlPath.match(rule.pattern) || normPath.match(rule.pattern);
      if (!m) continue;
      const matchedSegment = m[0].replace(/^\/|\/$/g, '').replace(/-$/, '');
      const resolved: ScholarlyInterestTag =
        rule.subject === 'science_ambiguous'
          ? disambiguateScience(normTitle, normSummary, matchedSegment)
          : rule.subject;
      addScore(scores, resolved, 4, 'url', `/${matchedSegment}`);
      break;
    }
  }

  // 3. Bilingual whole-word keywords on title (higher confidence) and summary
  for (const subject of Object.keys(COMPILED_KEYWORDS) as ScholarlyInterestTag[]) {
    const terms = COMPILED_KEYWORDS[subject];
    let titleHit: string | null = null;
    let titleHitCount = 0;
    let summaryHit: string | null = null;
    let summaryHitCount = 0;

    for (const term of terms) {
      if (normTitle && term.regex.test(normTitle)) {
        if (!titleHit) titleHit = term.raw;
        titleHitCount++;
        if (titleHitCount >= 2) break;
      } else if (normSummary && term.regex.test(normSummary)) {
        if (!summaryHit) summaryHit = term.raw;
        summaryHitCount++;
      }
    }

    if (titleHitCount > 0 && titleHit) {
      const pts = 3 + Math.min(2, titleHitCount - 1);
      addScore(scores, subject, pts, 'keyword', titleHit);
    } else if (summaryHitCount > 0 && summaryHit) {
      // Single passing mention in summary scores 2 (< threshold 3) so unconfident items stay Unsorted;
      // 2+ distinct keywords in summary reach 4 (>= threshold 3).
      const pts = Math.min(4, summaryHitCount * 2);
      addScore(scores, subject, pts, 'keyword', summaryHit);
    }
  }

  return Array.from(scores.values())
    .filter((entry) => entry.score >= CONFIDENCE_THRESHOLD)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return ORIGIN_PRIORITY[b.origin] - ORIGIN_PRIORITY[a.origin];
    })
    .slice(0, MAX_SUBJECTS)
    .map(({ subject, origin, evidence }) => ({ subject, origin, evidence }));
}
