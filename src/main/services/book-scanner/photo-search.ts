/** KEY-854: pictures on the web that look like the photo, from Google Cloud Vision with the reader's own key. */
interface Picture { url?: string }
interface VisionAnswer { responses?: { error?: { message?: string }; webDetection?: { fullMatchingImages?: Picture[]; partialMatchingImages?: Picture[]; pagesWithMatchingImages?: { fullMatchingImages?: Picture[]; partialMatchingImages?: Picture[] }[]; visuallySimilarImages?: Picture[] } }[] }

export async function picturesLike(photo: string, key: string, ask: typeof fetch = fetch): Promise<string[]> {
  const answer = await ask('https://vision.googleapis.com/v1/images:annotate', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key }, signal: AbortSignal.timeout(25_000),
    body: JSON.stringify({ requests: [{ image: { content: photo }, features: [{ type: 'WEB_DETECTION', maxResults: 12 }] }] }),
  });
  if (!answer.ok) throw new Error(`photo-search-${answer.status}`);
  const first = (await answer.json() as VisionAnswer).responses?.[0], web = first?.webDetection;
  if (first?.error) throw new Error('photo-search-refused');
  // The same picture first, then parts of it, then others that look like it.
  const pages = web?.pagesWithMatchingImages ?? [];
  const all = [...(web?.fullMatchingImages ?? []), ...pages.flatMap(page => page.fullMatchingImages ?? []), ...(web?.partialMatchingImages ?? []), ...pages.flatMap(page => page.partialMatchingImages ?? []), ...(web?.visuallySimilarImages ?? [])];
  return [...new Set(all.flatMap(picture => picture.url && /^https:\/\//iu.test(picture.url) ? [picture.url] : []))];
}
