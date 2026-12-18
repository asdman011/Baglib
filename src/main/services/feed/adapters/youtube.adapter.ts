import { loadCheerio } from '../../../lazy-libs';
import { extractYouTubePlaylistId } from '../../../../shared/feed';
import { conditionalFetchText, type FeedFetcher } from '../http-fetch';
import { fetchRssAdapter, type AdapterFetchResult } from './rss.adapter';

export interface YouTubeNormalized {
  title?: string;
  url: string;
  feedUrl: string;
  playlistId?: string;
  channelId?: string;
}

export function buildYouTubeFeedUrl(params: { playlistId?: string; channelId?: string; excludeShorts?: boolean }): string {
  if (params.playlistId) {
    return `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(params.playlistId)}`;
  }
  if (params.channelId) {
    if (params.excludeShorts && params.channelId.startsWith('UC') && params.channelId.length > 2) {
      const uulf = `UULF${params.channelId.slice(2)}`;
      return `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(uulf)}`;
    }
    return `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(params.channelId)}`;
  }
  throw new Error('invalid-youtube-target');
}

export function extractYouTubeChannelIdFromHtml(html: string): { channelId: string; title?: string } | null {
  const $ = loadCheerio().load(html);
  const metaChannel =
    $('meta[itemprop="channelId"]').attr('content') ||
    $('meta[itemprop="identifier"]').attr('content');
  const linkCanonical = $('link[rel="canonical"]').attr('href') || '';
  const canonicalMatch = linkCanonical.match(/\/channel\/(UC[a-zA-Z0-9_-]{20,})/);
  const jsonMatch =
    html.match(/"channelId"\s*:\s*"(UC[a-zA-Z0-9_-]{20,})"/) ||
    html.match(/"externalId"\s*:\s*"(UC[a-zA-Z0-9_-]{20,})"/);

  const channelId = (metaChannel || canonicalMatch?.[1] || jsonMatch?.[1] || '').trim();
  if (!channelId || !/^UC[a-zA-Z0-9_-]{16,}$/.test(channelId)) return null;

  const title =
    $('meta[property="og:title"]').attr('content')?.trim() ||
    $('title').text().replace(/\s*-\s*YouTube$/i, '').trim() ||
    undefined;
  return { channelId, title };
}

export async function normalizeYouTubeUrl(
  rawUrl: string,
  options: { excludeShorts?: boolean; fetcher?: FeedFetcher } = {},
): Promise<YouTubeNormalized | null> {
  let u: URL;
  try {
    u = new URL(rawUrl);
  } catch {
    return null;
  }
  if (!/(^|\.)youtube\.com$|(^|\.)youtu\.be$/i.test(u.hostname)) return null;

  if (u.pathname === '/feeds/videos.xml') {
    const pid = u.searchParams.get('playlist_id') || undefined;
    const cid = u.searchParams.get('channel_id') || undefined;
    if (!pid && !cid) return null;
    return {
      url: pid ? `https://www.youtube.com/playlist?list=${pid}` : `https://www.youtube.com/channel/${cid}`,
      feedUrl: buildYouTubeFeedUrl({ playlistId: pid, channelId: cid, excludeShorts: options.excludeShorts }),
      playlistId: pid,
      channelId: cid,
    };
  }

  const playlistId = extractYouTubePlaylistId(rawUrl);
  if (playlistId) {
    return {
      url: `https://www.youtube.com/playlist?list=${playlistId}`,
      feedUrl: buildYouTubeFeedUrl({ playlistId }),
      playlistId,
    };
  }

  const channelMatch = u.pathname.match(/^\/channel\/(UC[a-zA-Z0-9_-]{16,})/i);
  if (channelMatch) {
    const channelId = channelMatch[1];
    return {
      url: `https://www.youtube.com/channel/${channelId}`,
      feedUrl: buildYouTubeFeedUrl({ channelId, excludeShorts: options.excludeShorts }),
      channelId,
    };
  }

  // Handle /@handle, /c/Name, or /user/Name by resolving channel_id from the channel HTML metadata
  if (/^\/(@[^/]+|c\/[^/]+|user\/[^/]+)/i.test(u.pathname)) {
    const res = await conditionalFetchText(rawUrl, {
      accept: 'text/html,application/xhtml+xml',
      fetcher: options.fetcher,
    });
    if (res.status === 200) {
      const info = extractYouTubeChannelIdFromHtml(res.text);
      if (info) {
        return {
          title: info.title,
          url: `https://www.youtube.com/channel/${info.channelId}`,
          feedUrl: buildYouTubeFeedUrl({ channelId: info.channelId, excludeShorts: options.excludeShorts }),
          channelId: info.channelId,
        };
      }
    }
  }

  return null;
}

export async function fetchYouTubeAdapter(
  feedUrl: string,
  options: { etag?: string | null; lastModified?: string | null; fetcher?: FeedFetcher; bypassExtensions?: boolean } = {},
): Promise<AdapterFetchResult> {
  let targetFeedUrl = feedUrl;
  if (!feedUrl.includes('/feeds/videos.xml')) {
    const normalized = await normalizeYouTubeUrl(feedUrl, { fetcher: options.fetcher });
    if (normalized) {
      targetFeedUrl = normalized.feedUrl;
    }
  }
  const result = await fetchRssAdapter(targetFeedUrl, options);
  result.items = result.items.map(item => ({
    ...item,
    mediaType: 'video',
    mediaUrl: item.mediaUrl || item.url,
  }));
  return result;
}
