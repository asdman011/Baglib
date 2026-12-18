/* eslint-disable @typescript-eslint/no-require-imports */
// KEY-740: libraries that are slow to load (cheerio ~90 ms, linkedom ~70 ms warm; seconds right after a reboot) and are
// only needed by the Feed, the clipper, metadata, dictionaries or exports. They load on first use instead of when
// BagLib starts. The wrappers keep the call sites unchanged: `parseHTML(...)`, `new DOMParser()`.

type Cheerio = typeof import('cheerio');
type Linkedom = typeof import('linkedom');
type FeedExtractor = typeof import('@extractus/feed-extractor');
type Mdict = typeof import('js-mdict');
type ReadabilityModule = typeof import('@mozilla/readability');

function once<T>(load: () => T): () => T {
  let value: T | undefined;
  return () => (value ??= load());
}

export const loadCheerio = once((): Cheerio => require('cheerio'));
export const loadLinkedom = once((): Linkedom => require('linkedom'));
export const loadFeedExtractor = once((): FeedExtractor => require('@extractus/feed-extractor'));
export const loadMdict = once((): Mdict => require('js-mdict'));
export const loadReadability = once((): ReadabilityModule => require('@mozilla/readability'));

export const parseHTML: Linkedom['parseHTML'] = ((...args: Parameters<Linkedom['parseHTML']>) =>
  loadLinkedom().parseHTML(...args)) as Linkedom['parseHTML'];

/** `new DOMParser()` builds linkedom's parser on first use. */
export const DOMParser = function DOMParser() {
  return new (loadLinkedom().DOMParser)();
} as unknown as Linkedom['DOMParser'];

export const extractFromXml: FeedExtractor['extractFromXml'] = ((...args: Parameters<FeedExtractor['extractFromXml']>) =>
  loadFeedExtractor().extractFromXml(...args)) as FeedExtractor['extractFromXml'];
export const extractFromJson: FeedExtractor['extractFromJson'] = ((...args: Parameters<FeedExtractor['extractFromJson']>) =>
  loadFeedExtractor().extractFromJson(...args)) as FeedExtractor['extractFromJson'];
