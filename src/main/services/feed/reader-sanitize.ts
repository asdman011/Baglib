import type { CheerioAPI } from 'cheerio';
import { loadCheerio } from '../../lazy-libs';
import { extractYouTubeVideoId, isValidHttpUrl } from '../../../shared/feed';

/*
 * Clean Reader's HTML cleaning, kept free of Electron so it can also run in the reader worker
 * (feed-reader-worker.ts), off the main process.
 */

function resolveMaybeRelativeUrl(raw: string | undefined, baseUrl?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || isScriptUrl(trimmed)) return null;
  if (/^data:image\//i.test(trimmed)) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (!baseUrl || !isValidHttpUrl(baseUrl)) return null;
  try {
    return new URL(trimmed, baseUrl).href;
  } catch {
    return null;
  }
}

function pickBestFromSrcset(srcset: string | undefined, baseUrl?: string): string | null {
  if (!srcset) return null;
  const candidates = srcset
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  let bestUrl: string | null = null;
  let bestScore = -1;
  for (const cand of candidates) {
    const parts = cand.split(/\s+/);
    const rawUrl = parts[0];
    const descriptor = parts[1] || '';
    const resolved = resolveMaybeRelativeUrl(rawUrl, baseUrl);
    if (!resolved) continue;
    let score = 0;
    if (descriptor.endsWith('w')) score = parseInt(descriptor, 10) || 0;
    else if (descriptor.endsWith('x')) score = Math.round((parseFloat(descriptor) || 1) * 1000);
    if (score >= bestScore) {
      bestScore = score;
      bestUrl = resolved;
    }
  }
  return bestUrl;
}

/** Video hosts whose players may stay in an article. Matched on the host name only, never anywhere in the URL. */
const SAFE_VIDEO_HOSTS = [
  'youtube.com', 'youtube-nocookie.com', 'youtu.be', 'vimeo.com', 'dailymotion.com', 'dai.ly', 'loom.com', 'ted.com',
  'streamable.com', 'wistia.com', 'wistia.net', 'brightcove.net', 'jwplayer.com', 'jwplatform.com', 'substack.com',
  'rumble.com', 'odysee.com', 'bitchute.com',
];

export function isSafeVideoEmbed(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    return SAFE_VIDEO_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
  } catch {
    return false;
  }
}

/**
 * Browsers drop tabs, newlines and other control characters inside URLs, so `java\tscript:` still runs.
 * Compare with those removed. Only plain raster images may use `data:`.
 */
function isScriptUrl(value: string): boolean {
  const compact = value.replace(/[\u0000- \u007f-\u009f]/g, '').toLowerCase();
  if (/^(javascript|vbscript|livescript):/.test(compact)) return true;
  return compact.startsWith('data:') && !/^data:image\/(png|jpe?g|gif|webp|avif|bmp)[;,]/.test(compact);
}

/** Attributes whose value the browser treats as an address. */
const URL_ATTRIBUTES = new Set(['href', 'src', 'xlink:href', 'action', 'formaction', 'poster', 'background', 'data', 'cite', 'longdesc', 'ping']);
/** Attributes a player frame keeps; everything else (srcdoc, allow, name…) is dropped. */
const IFRAME_ATTRIBUTES = new Set(['src', 'title', 'width', 'height', 'allowfullscreen', 'loading', 'referrerpolicy']);

/** MathML elements an equation may keep (presentation markup only; no links, no embedded HTML). */
const MATHML_ELEMENTS = new Set([
  'math', 'mrow', 'mi', 'mn', 'mo', 'ms', 'mtext', 'mspace', 'msup', 'msub', 'msubsup', 'mfrac', 'msqrt', 'mroot',
  'mover', 'munder', 'munderover', 'mtable', 'mtr', 'mtd', 'mlabeledtr', 'mstyle', 'mpadded', 'mphantom', 'menclose',
  'mfenced', 'mmultiscripts', 'mprescripts', 'none', 'merror', 'semantics',
]);
/** Attributes that only change how an equation is laid out. */
const MATHML_ATTRIBUTES = new Set([
  'display', 'displaystyle', 'mathvariant', 'mathsize', 'scriptlevel', 'stretchy', 'fence', 'separator', 'lspace',
  'rspace', 'accent', 'accentunder', 'linethickness', 'columnalign', 'rowalign', 'columnspacing', 'rowspacing', 'form',
  'largeop', 'movablelimits', 'symmetric', 'notation', 'open', 'close', 'separators', 'width', 'height', 'depth',
  'columnspan', 'rowspan', 'dir', 'xmlns', 'alttext',
]);

/**
 * Science articles (Quanta and the like) write equations as MathML or as TeX inside script tags. Both used to be
 * thrown away with the rest of the unsafe markup, leaving holes in sentences. MathML is kept with only layout
 * markup; TeX sources are shown as their text, so the formula is still there to read.
 */
function keepEquations($: CheerioAPI): void {
  $('script[type^="math/tex"]').each((_, el) => {
    const node = $(el);
    const tex = node.text().trim();
    const display = /mode=display/i.test(node.attr('type') || '');
    if (!tex) { node.remove(); return; }
    const out = $(display ? '<div></div>' : '<span></span>').addClass('feed-tex').attr('dir', 'ltr').text(tex);
    node.replaceWith(out);
  });
  $('math').each((_, mathEl) => {
    const math = $(mathEl);
    // A semantics wrapper holds the formula first and other encodings (TeX, embedded HTML) after it.
    math.find('annotation, annotation-xml').remove();
    math.find('*').addBack().each((__, el) => {
      const element = el as unknown as { tagName?: string; attribs?: Record<string, string> };
      const tag = (element.tagName || '').toLowerCase();
      const node = $(el);
      if (!MATHML_ELEMENTS.has(tag)) {
        node.replaceWith(node.text());
        return;
      }
      for (const attr of Object.keys(element.attribs ?? {})) {
        if (!MATHML_ATTRIBUTES.has(attr.toLowerCase())) node.removeAttr(attr);
      }
    });
    math.attr('dir', 'ltr');
  });
}

/**
 * Strip dangerous markup/scripts while keeping clean scholarly article structure,
 * resolving relative image/link/video URLs against `baseUrl`, and promoting lazy-loaded media.
 */
export function sanitizeReaderHtml(rawHtml: string, baseUrl?: string): string {
  if (!rawHtml) return '';
  const $ = loadCheerio().load(rawHtml, null, false);
  keepEquations($);
  $(
    'script, style, object, embed, applet, form, input, button, textarea, select, noscript, meta, link, base, frame, frameset, template, svg, portal',
  ).remove();

  // Keep safe video iframes (YouTube, Vimeo, newsletters, etc.) and remove ad/tracker iframes
  $('iframe').each((_, el) => {
    const frame = $(el);
    const rawSrc = frame.attr('src') || frame.attr('data-src') || frame.attr('data-lazy-src');
    const resolved = resolveMaybeRelativeUrl(rawSrc, baseUrl);
    if (!resolved || !isSafeVideoEmbed(resolved)) {
      frame.remove();
      return;
    }
    // srcdoc would replace the player with markup that runs as BagLib itself, so keep only known attributes.
    for (const attr of Object.keys((el as unknown as { attribs?: Record<string, string> }).attribs ?? {})) {
      if (!IFRAME_ATTRIBUTES.has(attr.toLowerCase())) frame.removeAttr(attr);
    }
    frame.attr('src', resolved);
    frame.attr('sandbox', 'allow-scripts allow-same-origin allow-presentation allow-popups');
    frame.attr('allowfullscreen', 'true');
    frame.attr('loading', 'lazy');
    frame.attr('referrerpolicy', 'no-referrer-when-downgrade');
    frame.removeAttr('data-src');
    frame.removeAttr('data-lazy-src');
    frame.removeAttr('style');
  });

  // Preserve <video> and <source> elements with resolved URLs
  $('video').each((_, el) => {
    const video = $(el);
    const poster = resolveMaybeRelativeUrl(video.attr('poster'), baseUrl);
    if (poster) video.attr('poster', poster);
    else video.removeAttr('poster');

    const directSrc = resolveMaybeRelativeUrl(video.attr('src') || video.attr('data-src'), baseUrl);
    if (directSrc) video.attr('src', directSrc);
    else video.removeAttr('src');

    let hasValidSource = Boolean(directSrc);
    video.find('source').each((__, srcEl) => {
      const source = $(srcEl);
      const resolvedSrc = resolveMaybeRelativeUrl(source.attr('src') || source.attr('data-src'), baseUrl);
      if (resolvedSrc) {
        source.attr('src', resolvedSrc);
        hasValidSource = true;
      } else {
        source.remove();
      }
    });

    if (!hasValidSource) {
      video.remove();
      return;
    }
    video.attr('controls', 'true');
    video.attr('playsinline', 'true');
    if (!video.attr('preload')) video.attr('preload', 'metadata');
    video.removeAttr('data-src');
    video.removeAttr('style');
  });

  // Promote <picture><source srcset> into enclosed <img> before attribute cleanup
  $('picture').each((_, picEl) => {
    const pic = $(picEl);
    const img = pic.find('img').first();
    if (!img.length) return;
    if (!img.attr('src') || /^data:image\/svg|placeholder|blank/i.test(img.attr('src') || '')) {
      const sourceSrc =
        pickBestFromSrcset(pic.find('source[srcset]').first().attr('srcset'), baseUrl) ||
        pickBestFromSrcset(pic.find('source[data-srcset]').first().attr('data-srcset'), baseUrl);
      if (sourceSrc) img.attr('src', sourceSrc);
    }
  });

  // Promote lazy-loaded image attributes and normalize relative src URLs
  $('img').each((_, el) => {
    const img = $(el);
    const currentSrc = img.attr('src') || '';
    const isPlaceholder = !currentSrc || /^(data:image\/(svg|gif);|about:blank)/i.test(currentSrc);
    const lazyCandidate =
      img.attr('data-src') ||
      img.attr('data-lazy-src') ||
      img.attr('data-original') ||
      img.attr('data-actualsrc') ||
      img.attr('data-url') ||
      pickBestFromSrcset(img.attr('data-srcset'), baseUrl) ||
      pickBestFromSrcset(img.attr('srcset'), baseUrl);

    const chosen =
      (isPlaceholder && lazyCandidate ? resolveMaybeRelativeUrl(lazyCandidate, baseUrl) : null) ||
      resolveMaybeRelativeUrl(currentSrc, baseUrl) ||
      (lazyCandidate ? resolveMaybeRelativeUrl(lazyCandidate, baseUrl) : null);

    if (chosen) {
      img.attr('src', chosen);
    } else {
      img.remove();
      return;
    }

    img.removeAttr('srcset');
    img.removeAttr('data-srcset');
    img.removeAttr('data-src');
    img.removeAttr('data-lazy-src');
    img.removeAttr('data-original');
    img.removeAttr('sizes');
    img.removeAttr('style');
    img.attr('loading', 'lazy');
    img.attr('referrerpolicy', 'no-referrer');
  });

  // Resolve relative links cleanly
  $('a[href]').each((_, el) => {
    const link = $(el);
    const resolved = resolveMaybeRelativeUrl(link.attr('href'), baseUrl);
    if (resolved) link.attr('href', resolved);
    else link.removeAttr('href');
  });

  $('*').each((_, el) => {
    const element = el as unknown as { attribs?: Record<string, string> };
    const attribs = element.attribs;
    if (!attribs) return;
    for (const attr of Object.keys(attribs)) {
      const lower = attr.toLowerCase();
      // Inline styles go too: a fixed, full-window box could cover BagLib's own controls.
      if (lower.startsWith('on') || lower === 'style' || lower === 'srcdoc') {
        $(el).removeAttr(attr);
        continue;
      }
      if (URL_ATTRIBUTES.has(lower) && isScriptUrl(attribs[attr])) {
        $(el).removeAttr(attr);
      }
    }
  });
  return $.html();
}

/** Heuristic detector for 1-paragraph RSS snippets (e.g., Quanta Magazine) needing full extraction. */
export function isLikelyTruncatedContent(
  contentHtml: string | null | undefined,
  contentMarkdown: string | null | undefined,
): boolean {
  if (!contentHtml || !contentHtml.trim()) return true;
  if (!contentMarkdown || !contentMarkdown.trim()) return true;

  const plain = loadCheerio()
    .load(contentHtml, null, false)
    .text()
    .replace(/\s+/g, ' ')
    .trim();

  if (plain.length < 900) return true;
  if (/(?:Source|Continue reading|Read more|اقرأ المزيد|\[\.\.\.\]|\[\u2026\]|\.\.\.|\u2026)\s*$/i.test(plain)) {
    return true;
  }
  return false;
}

/** Extracts the best cover image URL from full page HTML, Defuddle image, sanitized body, or YouTube URL. */
export function extractCoverImageUrl(
  rawHtml: string,
  baseUrl?: string,
  defuddleImage?: string | null,
): string | null {
  if (baseUrl) {
    const ytId = extractYouTubeVideoId(baseUrl);
    if (ytId) {
      return `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;
    }
  }

  if (rawHtml) {
    const $ = loadCheerio().load(rawHtml);
    const metaCandidates = [
      $('meta[property="og:image:secure_url"]').attr('content'),
      $('meta[property="og:image"]').attr('content'),
      $('meta[name="twitter:image:src"]').attr('content'),
      $('meta[name="twitter:image"]').attr('content'),
      $('link[rel="image_src"]').attr('href'),
    ];
    for (const raw of metaCandidates) {
      const resolved = resolveMaybeRelativeUrl(raw, baseUrl);
      if (resolved) return resolved;
    }
  }

  if (defuddleImage) {
    const resolved = resolveMaybeRelativeUrl(defuddleImage, baseUrl);
    if (resolved) return resolved;
  }

  if (rawHtml) {
    const $ = loadCheerio().load(rawHtml, null, false);
    const firstImg = $('img[src]').first().attr('src');
    const resolved = resolveMaybeRelativeUrl(firstImg, baseUrl);
    if (resolved) return resolved;
  }

  return null;
}
