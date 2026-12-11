import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractDoi, findDoiForItem, findDoiInPage, lookupOpenAccess, UNPAYWALL_EMAIL } from '../../src/main/services/feed/open-access';
import { mapOpenAlexWork } from '../../src/main/services/search/providers/unpaywall-search.provider';

// KEY-617: Unpaywall finds legal free copies of papers; the Discovery hub searches open-access papers.

test('DOIs are found in addresses, text and scholarly meta tags', () => {
  assert.equal(extractDoi('https://doi.org/10.1038/nature12373'), '10.1038/nature12373');
  assert.equal(extractDoi('see (doi:10.1103/RevModPhys.81.865).'), '10.1103/revmodphys.81.865');
  assert.equal(extractDoi('https://onlinelibrary.wiley.com/doi/full/10.1002/anie.201915678/full'), '10.1002/anie.201915678');
  assert.equal(extractDoi('https://www.bbc.com/news/world-123'), null);
  assert.equal(findDoiInPage('<meta name="citation_title" content="x"><meta content="10.5555/ABC.1" name="citation_doi">'), '10.5555/abc.1');
  assert.equal(findDoiInPage('<p>cite <a href="https://dx.doi.org/10.1000/xyz123">here</a></p>'), '10.1000/xyz123');
  assert.equal(findDoiInPage('<meta name="description" content="10.1 is a number">'), null);
});

test('an item\'s DOI comes from its own fields first, then its page', async () => {
  assert.equal(await findDoiForItem({ url: 'https://example.org/a', summary: 'Published as 10.1234/abcd.5' }), '10.1234/abcd.5');
  assert.equal(await findDoiForItem({ url: 'https://example.org/a' }, { pageHtml: '<meta name="dc.identifier" content="doi:10.4321/zz.9">' }), '10.4321/zz.9');
  assert.equal(await findDoiForItem({ url: 'https://example.org/a' }), null);
});

test('Unpaywall lookup: sends the app address (never the user\'s), returns the best free copy or nothing', async () => {
  const seen: string[] = [];
  const fetcher = async (url: string) => {
    seen.push(url);
    if (url.includes('10.1111%2Foa') || url.includes('10.1111/oa')) {
      return new Response(JSON.stringify({ is_oa: true, title: 'Open paper', best_oa_location: { url_for_pdf: 'https://repo.example.org/oa.pdf', url: 'https://repo.example.org/oa', version: 'acceptedVersion', license: 'cc-by', host_type: 'repository' } }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url.includes('closed')) return new Response(JSON.stringify({ is_oa: false, best_oa_location: null }), { status: 200, headers: { 'content-type': 'application/json' } });
    return new Response('{"error":true}', { status: 404 });
  };
  const copy = await lookupOpenAccess('10.1111/OA', { fetcher });
  assert.equal(copy?.pdfUrl, 'https://repo.example.org/oa.pdf');
  assert.equal(copy?.version, 'acceptedVersion');
  assert.ok(seen[0].startsWith('https://api.unpaywall.org/v2/10.1111/oa?email='));
  assert.ok(seen[0].endsWith(encodeURIComponent(UNPAYWALL_EMAIL)));
  assert.equal(await lookupOpenAccess('10.1111/closed', { fetcher }), null);
  assert.equal(await lookupOpenAccess('10.1111/unknown', { fetcher }), null);
  const calls = seen.length;
  await lookupOpenAccess('10.1111/oa', { fetcher });
  assert.equal(seen.length, calls, 'answers are remembered for a while');
});

test('an OpenAlex work becomes a Discovery result whose download is the free PDF', () => {
  const r = mapOpenAlexWork({
    id: 'https://openalex.org/W1', doi: 'https://doi.org/10.1103/revmodphys.81.865', display_name: 'Quantum entanglement', publication_year: 2009,
    authorships: [{ author: { display_name: 'Ryszard Horodecki' } }], primary_location: { source: { display_name: 'Rev. Mod. Phys.' } },
    best_oa_location: { pdf_url: 'https://arxiv.org/pdf/quant-ph/0702225', landing_page_url: 'https://arxiv.org/abs/quant-ph/0702225' },
  });
  assert.equal(r?.providerId, 'unpaywall');
  assert.equal(r?.downloadUrl, 'https://arxiv.org/pdf/quant-ph/0702225');
  assert.deepEqual(r?.availableFormats, ['PDF']);
  assert.equal(r?.sourceUrl, 'https://arxiv.org/abs/quant-ph/0702225');
  assert.equal(r?.publishYear, 2009);
  assert.equal(mapOpenAlexWork({ id: 'x' }), null);
});
