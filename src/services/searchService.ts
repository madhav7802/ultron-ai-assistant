/* ------------------------------------------------------------------ */
/*  ULTRON — Web Search Service v2                                     */
/*  Multi-source, deduplicated, ranked, cached.                        */
/* ------------------------------------------------------------------ */

import type { SearchResult } from '../types/ultron';

// ─── Config ─────────────────────────────────────────────────────────

const SEARCH_TIMEOUT = 6000;
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes
const MAX_RETRIES = 2;

// ─── Cache ──────────────────────────────────────────────────────────

const resultCache = new Map<string, { results: SearchResult[]; ts: number }>();

function cacheGet(key: string): SearchResult[] | null {
  const entry = resultCache.get(key);
  if (entry && Date.now() - entry.ts < CACHE_TTL) return entry.results;
  resultCache.delete(key);
  return null;
}

function cacheSet(key: string, results: SearchResult[]): void {
  // Purge oldest entries if cache grows too large
  if (resultCache.size > 100) {
    const firstKey = resultCache.keys().next().value;
    if (firstKey) resultCache.delete(firstKey);
  }
  resultCache.set(key, { results, ts: Date.now() });
}

// ─── Retry helper ───────────────────────────────────────────────────

async function fetchWithRetry(
  url: string,
  opts: RequestInit & { retries?: number },
): Promise<Response> {
  const retries = opts.retries ?? MAX_RETRIES;
  let lastErr: unknown;

  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetch(url, {
        ...opts,
        signal: opts.signal ?? AbortSignal.timeout(SEARCH_TIMEOUT),
      });
      return res;
    } catch (err) {
      lastErr = err;
      if (i < retries) {
        // Exponential backoff: 300ms, 900ms, 2700ms
        await new Promise((r) => setTimeout(r, 300 * 3 ** i));
      }
    }
  }
  throw lastErr;
}

// ─── Query normalization ────────────────────────────────────────────

function normalizeQuery(query: string): string {
  return query
    .replace(/^(search|find|look up|tell me about|what is|who is|get|google|for me|the|online|on the web|from the internet)\s+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// ─── Text similarity (Jaccard-like for dedup) ───────────────────────

function textSimilarity(a: string, b: string): number {
  const wordsA = new Set(a.toLowerCase().split(/\s+/).filter((w) => w.length > 2));
  const wordsB = new Set(b.toLowerCase().split(/\s+/).filter((w) => w.length > 2));
  if (wordsA.size === 0 || wordsB.size === 0) return 0;
  const intersection = new Set([...wordsA].filter((w) => wordsB.has(w)));
  const union = new Set([...wordsA, ...wordsB]);
  return intersection.size / union.size;
}

// ─── TF-IDF inspired relevance score ────────────────────────────────

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'are', 'was',
  'were', 'been', 'have', 'has', 'had', 'not', 'but', 'you', 'your',
  'all', 'can', 'had', 'her', 'his', 'its', 'our', 'out', 'some',
  'them', 'then', 'into', 'more', 'than', 'about', 'also', 'very',
]);

function relevanceScore(result: SearchResult, queryWords: string[]): number {
  const text = `${result.title} ${result.snippet}`.toLowerCase();
  let score = 0;

  for (const word of queryWords) {
    if (word.length < 3 || STOP_WORDS.has(word)) continue;
    // Exact match in title = high weight
    if (result.title.toLowerCase().includes(word)) score += 3;
    // Count occurrences in snippet
    const re = new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    const matches = text.match(re);
    if (matches) score += Math.min(matches.length, 5);
    // Bonus for exact phrase match
    if (text.includes(queryWords.join(' '))) score += 5;
  }

  // Source quality bonus
  if (result.source === 'wikipedia') score += 2;

  return score;
}

// ─── DuckDuckGo Instant Answer API ──────────────────────────────────

async function searchDuckDuckGo(query: string): Promise<SearchResult[]> {
  try {
    const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
    const res = await fetchWithRetry(url, {});
    const data = await res.json();

    const results: SearchResult[] = [];

    if (data.AbstractText) {
      results.push({
        title: data.Heading || data.AbstractSource || 'Abstract',
        url: data.AbstractURL || '',
        snippet: data.AbstractText.slice(0, 500),
        source: 'duckduckgo',
      });
    }

    if (data.Infobox?.content) {
      for (const item of data.Infobox.content) {
        if (item.text && typeof item.text === 'string') {
          results.push({
            title: item.label || 'Info',
            url: item.url || '',
            snippet: item.text.slice(0, 400),
            source: 'duckduckgo',
          });
        }
      }
    }

    if (data.RelatedTopics) {
      for (const topic of data.RelatedTopics.slice(0, 8)) {
        if (topic.Text) {
          results.push({
            title: topic.Text.split(' - ')[0] || 'Related',
            url: topic.FirstURL || '',
            snippet: topic.Text.slice(0, 400),
            source: 'duckduckgo',
          });
        }
        if (topic.Topics) {
          for (const sub of topic.Topics.slice(0, 3)) {
            if (sub.Text) {
              results.push({
                title: sub.Text.split(' - ')[0] || 'Related',
                url: sub.FirstURL || '',
                snippet: sub.Text.slice(0, 300),
                source: 'duckduckgo',
              });
            }
          }
        }
      }
    }

    return results;
  } catch (err) {
    console.warn('[ULTRON] DuckDuckGo API search failed:', err);
    return [];
  }
}

// ─── Wikipedia API (parallel extracts) ──────────────────────────────

async function searchWikipedia(query: string): Promise<SearchResult[]> {
  try {
    const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&srlimit=5&origin=*`;
    const searchRes = await fetchWithRetry(searchUrl, {});
    const searchData = await searchRes.json();

    const pages: { title: string; snippet: string }[] =
      searchData?.query?.search || [];

    if (pages.length === 0) return [];

    // Fetch extracts in parallel
    const extractPromises = pages.slice(0, 3).map(async (page) => {
      try {
        const extractUrl = `https://en.wikipedia.org/w/api.php?action=query&prop=extracts&exintro=true&explaintext=true&titles=${encodeURIComponent(page.title)}&format=json&origin=*`;
        const extractRes = await fetchWithRetry(extractUrl, {});
        const extractData = await extractRes.json();
        const pagesData = extractData?.query?.pages || {};
        const extract =
          Object.values(pagesData as Record<string, { extract?: string }>)[0]
            ?.extract || page.snippet;
        return {
          title: page.title,
          url: `https://en.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}`,
          snippet: (extract || '').replace(/<[^>]*>/g, '').slice(0, 500),
          source: 'wikipedia' as const,
        };
      } catch {
        return {
          title: page.title,
          url: `https://en.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}`,
          snippet: page.snippet.replace(/<[^>]*>/g, '').slice(0, 500),
          source: 'wikipedia' as const,
        };
      }
    });

    return Promise.all(extractPromises);
  } catch (err) {
    console.warn('[ULTRON] Wikipedia search failed:', err);
    return [];
  }
}

// ─── DuckDuckGo HTML scraper (results page) ─────────────────────────

async function searchDuckDuckGoHtml(query: string): Promise<SearchResult[]> {
  try {
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    const res = await fetchWithRetry(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      },
    });
    const html = await res.text();

    const results: SearchResult[] = [];

    // Use DOMParser-like approach via regex (content script context)
    // Match result blocks with their links, titles, and snippets
    const linkRegex =
      /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
    const snippetRegex =
      /<a[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;

    // Parse using result blocks
    const blocks = html.split(/<div[^>]*class="[^"]*result__body[^"]*"[^>]*>/i);

    for (const block of blocks.slice(1, 8)) {
      // Extract link
      const linkMatch = block.match(
        /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/i,
      );
      if (!linkMatch) continue;

      const href = linkMatch[1].replace(/&amp;/g, '&');
      const title = linkMatch[2].replace(/<[^>]*>/g, '').trim();

      // Skip obviously bad URLs
      if (!href || href.startsWith('javascript:') || href === '#') continue;

      // Extract snippet
      const snippetMatch = block.match(
        /<a[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/i,
      );
      const snippet = (snippetMatch?.[1] || '')
        .replace(/<[^>]*>/g, '')
        .trim()
        .slice(0, 500);

      // Extract URL display
      const urlDisplayMatch = block.match(
        /<span[^>]*class="[^"]*result__url[^"]*"[^>]*>([\s\S]*?)<\/span>/i,
      );
      const displayUrl = (urlDisplayMatch?.[1] || '')
        .replace(/<[^>]*>/g, '')
        .trim();

      results.push({
        title: title || displayUrl || 'Result',
        url: href,
        snippet: snippet || displayUrl || '',
        source: 'duckduckgo',
      });
    }

    return results;
  } catch (err) {
    console.warn('[ULTRON] DuckDuckGo HTML search failed:', err);
    return [];
  }
}

// ─── SearXNG public instances (fallback) ────────────────────────────

const SEARXNG_INSTANCES = [
  'https://search.sapti.me',
  'https://searx.be',
  'https://search.bus-hit.me',
];

async function searchSearXNG(
  query: string,
  instance: string,
): Promise<SearchResult[]> {
  try {
    const url = `${instance}/search?q=${encodeURIComponent(query)}&format=json&language=en`;
    const res = await fetchWithRetry(url, {});
    if (!res.ok) return [];

    const data = await res.json();
    const results: SearchResult[] = [];

    for (const r of (data.results || []).slice(0, 10)) {
      results.push({
        title: r.title || 'Untitled',
        url: r.url || '',
        snippet: (r.content || r.snippet || '').slice(0, 500),
        source: 'duckduckgo',
      });
    }

    return results;
  } catch {
    return [];
  }
}

// ─── Deduplication ──────────────────────────────────────────────────

function deduplicateResults(results: SearchResult[]): SearchResult[] {
  const seen = new Set<string>();
  const deduped: SearchResult[] = [];

  for (const r of results) {
    // Normalize URL for dedup
    let normUrl = '';
    try {
      const u = new URL(r.url);
      normUrl = `${u.origin}${u.pathname}`.replace(/\/$/, '');
    } catch {
      normUrl = r.url;
    }

    if (seen.has(normUrl)) continue;

    // Check snippet similarity against already-accepted results
    const isDuplicate = deduped.some(
      (existing) => textSimilarity(r.snippet, existing.snippet) > 0.7,
    );
    if (isDuplicate) continue;

    seen.add(normUrl);
    deduped.push(r);
  }

  return deduped;
}

// ─── Combined search ────────────────────────────────────────────────

export async function searchWeb(
  rawQuery: string,
): Promise<SearchResult[]> {
  const query = normalizeQuery(rawQuery);
  if (!query || query.length < 2) return [];

  // Check cache
  const cached = cacheGet(query);
  if (cached) return cached;

  // Run all sources in parallel
  const [ddgApi, ddgHtml, wiki, searxng] = await Promise.allSettled([
    searchDuckDuckGo(query),
    searchDuckDuckGoHtml(query),
    searchWikipedia(query),
    // Try first SearXNG instance, fall back to others
    (async () => {
      for (const instance of SEARXNG_INSTANCES) {
        const results = await searchSearXNG(query, instance);
        if (results.length > 0) return results;
      }
      return [];
    })(),
  ]);

  // Collect all results
  const allResults: SearchResult[] = [];

  const collect = (settled: PromiseSettledResult<SearchResult[]>) => {
    if (settled.status === 'fulfilled') allResults.push(...settled.value);
  };

  collect(ddgApi);
  collect(ddgHtml);
  collect(wiki);
  collect(searxng);

  // Deduplicate
  let final = deduplicateResults(allResults);

  // Rank by relevance
  const queryWords = query
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w));

  if (queryWords.length > 0) {
    final.sort(
      (a, b) =>
        relevanceScore(b, queryWords) - relevanceScore(a, queryWords),
    );
  }

  // Cap at 15 results
  final = final.slice(0, 15);

  // Cache results
  cacheSet(query, final);

  return final;
}

// ─── Background script proxy ────────────────────────────────────────

export async function searchViaBackground(
  query: string,
): Promise<SearchResult[]> {
  if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'ULTRON_SEARCH',
        query,
      });
      if (response?.results?.length) return response.results;
    } catch (err) {
      console.warn('[ULTRON] Background search failed, using direct:', err);
    }
  }
  return searchWeb(query);
}

// Export individual sources for direct use
export { searchDuckDuckGoHtml as searchHtml };
