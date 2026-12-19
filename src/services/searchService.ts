import type { SearchResult } from '../types/ultron';
import { containsSensitiveData, hasPromptInjection } from './memoryService';
import { isSafePublicWebUrl, sanitizeHttpUrl } from './securityService';

const WEB_ACCESS_KEY = 'ultron_web_access_enabled';

const RELIABLE_DOMAINS = [
  'wikipedia.org', 'reuters.com', 'apnews.com', 'bbc.com', 'nature.com', 'arxiv.org',
  'developer.mozilla.org', 'react.dev', 'typescriptlang.org', 'nodejs.org', 'docs.python.org',
  'github.com', 'stackoverflow.com', 'w3.org', 'web.dev', 'who.int', 'nasa.gov', 'nist.gov',
  'open-meteo.com', 'news.ycombinator.com', 'pypi.org', 'npmjs.com', 'huggingface.co',
];

function getReliability(url: string): 'high' | 'standard' {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
    if (/\.(gov|edu)$/.test(host) || RELIABLE_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))) {
      return 'high';
    }
  } catch {}
  return 'standard';
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractDateFromText(text: string): string | undefined {
  const m = text.match(/\b(20[12]\d[-/](?:0?[1-9]|1[0-2])[-/](?:0?[1-9]|[12]\d|3[01])|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+20[12]\d)\b/i);
  return m?.[1];
}

export async function getWebAccessEnabled(): Promise<boolean> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const res = await chrome.storage.local.get(WEB_ACCESS_KEY);
      return typeof res[WEB_ACCESS_KEY] === 'boolean' ? res[WEB_ACCESS_KEY] : true;
    }
    const raw = localStorage.getItem(WEB_ACCESS_KEY);
    return raw === null ? true : raw === 'true';
  } catch { return true; }
}

export async function setWebAccessEnabled(enabled: boolean): Promise<boolean> {
  try {
    localStorage.setItem(WEB_ACCESS_KEY, String(enabled));
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ [WEB_ACCESS_KEY]: enabled });
    }
  } catch {}
  return enabled;
}

const SEARCH_TIMEOUT = 2600;
const SCRAPE_TIMEOUT = 2500;
const FAST_SEARCH_RACE_MS = 1750;
const CACHE_TTL = 5 * 60 * 1000;
const resultCache = new Map<string, { results: SearchResult[]; ts: number }>();

async function getOptionalScrapingBeeKey(): Promise<string> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const res = await chrome.storage.local.get('ultron_scrapingbee_key');
      return typeof res.ultron_scrapingbee_key === 'string' ? res.ultron_scrapingbee_key.trim() : '';
    }
    return (localStorage.getItem('ultron_scrapingbee_key') || '').trim();
  } catch { return ''; }
}

function cacheGet(key: string): SearchResult[] | null {
  const entry = resultCache.get(key);
  if (entry && Date.now() - entry.ts < CACHE_TTL) return entry.results;
  resultCache.delete(key);
  return null;
}

function cacheSet(key: string, results: SearchResult[]): void {
  if (resultCache.size > 100) resultCache.delete(resultCache.keys().next().value!);
  resultCache.set(key, { results, ts: Date.now() });
}

async function fetchWithRetry(url: string, opts: RequestInit = {}, retries = 0): Promise<Response> {
  for (let i = 0; i <= retries; i++) {
    try {
      return await fetch(url, { ...opts, signal: opts.signal ?? AbortSignal.timeout(SEARCH_TIMEOUT) });
    } catch (err) {
      if (i === retries) throw err;
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  return fetch(url, opts);
}

function normalizeQuery(query: string): string {
  return query
    .replace(/^(search|find|look up|tell me about|what is|who is|get|google|for me|the|online|on the web|from the internet)\s+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

async function searchScrapingBee(query: string): Promise<SearchResult[]> {
  try {
    const apiKey = await getOptionalScrapingBeeKey();
    if (!apiKey) return [];
    const res = await fetchWithRetry(`https://app.scrapingbee.com/api/v1/search?api_key=${encodeURIComponent(apiKey)}&engine=google&query=${encodeURIComponent(query)}`);
    if (!res.ok) return [];
    const data = await res.json();
    const items: Array<{ title?: string; url?: string; link?: string; snippet?: string; description?: string; date?: string }> = data?.organic_results || [];
    return items.map((r) => {
      const url = r.url || r.link || '';
      const snippet = (r.snippet || r.description || '').slice(0, 500);
      return {
        title: r.title || 'Result',
        url,
        snippet,
        source: 'scrapingbee' as const,
        publishedDate: r.date || extractDateFromText(snippet),
        reliability: getReliability(url),
      };
    }).filter((r) => r.url);
  } catch { return []; }
}

async function searchDuckDuckGo(query: string): Promise<SearchResult[]> {
  try {
    const res = await fetchWithRetry(`https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`);
    const data = await res.json();
    const results: SearchResult[] = [];
    if (data.AbstractText) {
      results.push({ title: data.Heading || 'Overview', url: data.AbstractURL || '', snippet: data.AbstractText.slice(0, 500), source: 'duckduckgo' });
    }
    if (Array.isArray(data.RelatedTopics)) {
      data.RelatedTopics.slice(0, 6).forEach((t: { Text?: string; FirstURL?: string }) => {
        if (t.Text && t.FirstURL) {
          results.push({ title: t.Text.split(' - ')[0] || 'Related', url: t.FirstURL, snippet: t.Text.slice(0, 400), source: 'duckduckgo' });
        }
      });
    }
    return results;
  } catch { return []; }
}

async function searchWikipedia(query: string): Promise<SearchResult[]> {
  try {
    const res = await fetchWithRetry(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&srlimit=4&origin=*`);
    const data = await res.json();
    const pages: { title: string; snippet: string; timestamp?: string }[] = data?.query?.search || [];
    return pages.slice(0, 3).map((p) => ({
      title: p.title,
      url: `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, '_'))}`,
      snippet: p.snippet.replace(/<[^>]*>/g, '').slice(0, 500),
      source: 'wikipedia',
      publishedDate: p.timestamp?.slice(0, 10),
    }));
  } catch { return []; }
}

async function searchGoogleNewsRss(query: string): Promise<SearchResult[]> {
  try {
    const res = await fetchWithRetry(`https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`);
    if (!res.ok) return [];
    const xml = await res.text();
    const items = xml.match(/<item>[\s\S]*?<\/item>/g) || [];
    const results: SearchResult[] = [];
    for (const item of items.slice(0, 5)) {
      const title = decodeXmlEntities(item.match(/<title>([\s\S]*?)<\/title>/)?.[1] || '');
      const url = decodeXmlEntities(item.match(/<link>([\s\S]*?)<\/link>/)?.[1] || '');
      const pubRaw = decodeXmlEntities(item.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] || '');
      const srcName = decodeXmlEntities(item.match(/<source[^>]*>([\s\S]*?)<\/source>/)?.[1] || '');
      const desc = decodeXmlEntities(item.match(/<description>([\s\S]*?)<\/description>/)?.[1] || '');
      if (!title || !url) continue;
      let pubIso: string | undefined;
      if (pubRaw) {
        const d = new Date(pubRaw);
        if (!Number.isNaN(d.getTime())) pubIso = d.toISOString().slice(0, 10);
      }
      results.push({
        title,
        url,
        snippet: `${srcName ? `[${srcName}] ` : ''}${desc || title}`.slice(0, 450),
        source: 'news',
        publishedDate: pubIso,
      });
    }
    return results;
  } catch { return []; }
}

async function searchHackerNews(query: string): Promise<SearchResult[]> {
  try {
    const res = await fetchWithRetry(`https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(query)}&tags=story&hitsPerPage=5`);
    if (!res.ok) return [];
    const data = await res.json() as { hits?: Array<{ title?: string; url?: string; objectID?: string; created_at?: string; points?: number; num_comments?: number; story_text?: string }> };
    return (data.hits || [])
      .filter((h) => h.title)
      .map((h) => ({
        title: h.title!,
        url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
        snippet: `${h.points ?? 0} pts · ${h.num_comments ?? 0} comments${h.story_text ? ` — ${decodeXmlEntities(h.story_text).slice(0, 320)}` : ''}`,
        source: 'hackernews' as const,
        publishedDate: h.created_at?.slice(0, 10),
      }));
  } catch { return []; }
}

async function searchGitHub(query: string): Promise<SearchResult[]> {
  try {
    const res = await fetchWithRetry(`https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&sort=stars&per_page=4`, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!res.ok) return [];
    const data = await res.json() as { items?: Array<{ full_name: string; html_url: string; description?: string; stargazers_count?: number; pushed_at?: string; language?: string }> };
    return (data.items || []).map((r) => ({
      title: `GitHub: ${r.full_name}`,
      url: r.html_url,
      snippet: `${r.description || 'Repository'} (${r.language || 'code'} · ${r.stargazers_count ?? 0} stars)`.slice(0, 450),
      source: 'github' as const,
      publishedDate: r.pushed_at?.slice(0, 10),
    }));
  } catch { return []; }
}

async function searchStackOverflow(query: string): Promise<SearchResult[]> {
  try {
    const res = await fetchWithRetry(`https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&q=${encodeURIComponent(query)}&site=stackoverflow&pagesize=4`);
    if (!res.ok) return [];
    const data = await res.json() as { items?: Array<{ title?: string; link?: string; score?: number; is_answered?: boolean; answer_count?: number; creation_date?: number; tags?: string[] }> };
    return (data.items || [])
      .filter((it) => it.title && it.link)
      .map((it) => ({
        title: decodeXmlEntities(it.title!),
        url: it.link!,
        snippet: `StackOverflow (${it.score ?? 0} score · ${it.answer_count ?? 0} answers${it.is_answered ? ' · accepted/answered' : ''}) Tags: ${(it.tags || []).slice(0, 4).join(', ')}`,
        source: 'stackoverflow' as const,
        publishedDate: it.creation_date ? new Date(it.creation_date * 1000).toISOString().slice(0, 10) : undefined,
      }));
  } catch { return []; }
}

async function searchArxiv(query: string): Promise<SearchResult[]> {
  try {
    const res = await fetchWithRetry(`https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(query)}&max_results=3`);
    if (!res.ok) return [];
    const xml = await res.text();
    const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) || [];
    const results: SearchResult[] = [];
    for (const e of entries) {
      const title = decodeXmlEntities(e.match(/<title>([\s\S]*?)<\/title>/)?.[1] || '');
      const url = decodeXmlEntities(e.match(/<id>([\s\S]*?)<\/id>/)?.[1] || '');
      const published = decodeXmlEntities(e.match(/<published>([\s\S]*?)<\/published>/)?.[1] || '').slice(0, 10);
      const summary = decodeXmlEntities(e.match(/<summary>([\s\S]*?)<\/summary>/)?.[1] || '').slice(0, 420);
      if (title && url) results.push({ title: `arXiv: ${title}`, url, snippet: summary, source: 'arxiv', publishedDate: published || undefined });
    }
    return results;
  } catch { return []; }
}

async function searchOpenMeteoWeather(query: string): Promise<SearchResult[]> {
  try {
    const placeMatch = query.match(/(?:weather|forecast|temperature|temp|climate)\s+(?:in|at|for|of)\s+([A-Za-z0-9 ,.-]{2,40})/i)
      || query.match(/([A-Za-z0-9 ,.-]{2,35})\s+(?:weather|forecast|temperature)\b/i);
    const place = (placeMatch?.[1] || '').trim().replace(/[?.!]+$/, '');
    if (!place) return [];

    const geoRes = await fetchWithRetry(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(place)}&count=1`);
    if (!geoRes.ok) return [];
    const geo = await geoRes.json() as { results?: Array<{ name: string; country?: string; latitude: number; longitude: number }> };
    const loc = geo.results?.[0];
    if (!loc) return [];

    const wxRes = await fetchWithRetry(`https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,wind_speed_10m,precipitation&daily=temperature_2m_max,temperature_2m_min&forecast_days=2&timezone=auto`);
    if (!wxRes.ok) return [];
    const wx = await wxRes.json() as {
      current?: { time?: string; temperature_2m?: number; apparent_temperature?: number; relative_humidity_2m?: number; wind_speed_10m?: number; precipitation?: number };
      daily?: { temperature_2m_max?: number[]; temperature_2m_min?: number[] };
    };
    const c = wx.current;
    if (!c || c.temperature_2m === undefined) return [];
    const hi = wx.daily?.temperature_2m_max?.[0];
    const lo = wx.daily?.temperature_2m_min?.[0];
    return [{
      title: `Live Weather: ${loc.name}${loc.country ? `, ${loc.country}` : ''}`,
      url: `https://open-meteo.com/`,
      snippet: `Current: ${c.temperature_2m}°C (feels like ${c.apparent_temperature ?? c.temperature_2m}°C), humidity ${c.relative_humidity_2m ?? '?'}%, wind ${c.wind_speed_10m ?? '?'} km/h, precip ${c.precipitation ?? 0} mm.${hi !== undefined && lo !== undefined ? ` Today range: ${lo}°C to ${hi}°C.` : ''}`,
      source: 'weather',
      publishedDate: (c.time || new Date().toISOString()).slice(0, 10),
    }];
  } catch { return []; }
}

function deduplicate(results: SearchResult[]): SearchResult[] {
  const seen = new Set<string>();
  return results.filter((r) => {
    try {
      const u = new URL(r.url);
      const norm = `${u.origin}${u.pathname}`.replace(/\/$/, '');
      if (seen.has(norm)) return false;
      seen.add(norm);
      return true;
    } catch {
      if (seen.has(r.url)) return false;
      seen.add(r.url);
      return true;
    }
  });
}

const CODE_QUERY_RE = /\b(error|exception|bug|react|next\.?js|typescript|javascript|python|node|npm|github|repo|package|api|library|sdk|css|html|sql|docker|cuda|ollama|chrome|manifest|vite|fix|typeerror|hydration)\b/i;
const RESEARCH_QUERY_RE = /\b(paper|study|arxiv|research|benchmark|model|llm|transformer|theorem|algorithm)\b/i;
const WEATHER_QUERY_RE = /\b(weather|forecast|temperature|temp|rain|humidity)\b/i;

async function collectFastSearchTasks(tasks: Promise<SearchResult[]>[], graceMs = FAST_SEARCH_RACE_MS): Promise<SearchResult[]> {
  return new Promise((resolve) => {
    const collected: SearchResult[] = [];
    let pending = tasks.length;
    if (pending === 0) { resolve([]); return; }
    let done = false;
    let graceTimer: ReturnType<typeof setTimeout> | null = null;

    const finish = () => {
      if (done) return;
      done = true;
      if (graceTimer) clearTimeout(graceTimer);
      resolve(collected);
    };

    // Never stall long once at least some results have arrived, or after hard cap
    const hardCap = setTimeout(finish, graceMs + 900);

    for (const p of tasks) {
      p.then((items) => {
        if (items?.length) collected.push(...items);
      }).catch(() => {}).finally(() => {
        pending--;
        if (pending <= 0) {
          clearTimeout(hardCap);
          finish();
        } else if (collected.length >= 3 && !graceTimer) {
          graceTimer = setTimeout(() => {
            clearTimeout(hardCap);
            finish();
          }, 550);
        }
      });
    }
  });
}

export async function searchWeb(rawQuery: string): Promise<SearchResult[]> {
  if (!(await getWebAccessEnabled())) return [];
  const query = normalizeQuery(rawQuery);
  if (!query || query.length < 2 || containsSensitiveData(query)) return [];
  const cached = cacheGet(query);
  if (cached) return cached;

  const tasks: Promise<SearchResult[]>[] = [
    searchWikipedia(query),
    searchDuckDuckGo(query),
    searchHackerNews(query),
    searchGoogleNewsRss(query),
  ];
  // Only hit ScrapingBee if key exists (avoids wasted async overhead)
  const sbKey = await getOptionalScrapingBeeKey();
  if (sbKey) tasks.unshift(searchScrapingBee(query));

  if (WEATHER_QUERY_RE.test(query)) tasks.unshift(searchOpenMeteoWeather(query));
  if (CODE_QUERY_RE.test(query)) {
    tasks.push(searchStackOverflow(query), searchGitHub(query));
  }
  if (RESEARCH_QUERY_RE.test(query)) {
    tasks.push(searchArxiv(query));
  }

  const all = await collectFastSearchTasks(tasks, FAST_SEARCH_RACE_MS);

  const final = deduplicate(all)
    .map((r) => ({
      ...r,
      reliability: r.reliability ?? getReliability(r.url),
      publishedDate: r.publishedDate ?? extractDateFromText(r.snippet),
    }))
    .sort((a, b) => {
      const relScore = (b.reliability === 'high' ? 2 : 0) - (a.reliability === 'high' ? 2 : 0);
      const dateScore = (b.publishedDate ? 1 : 0) - (a.publishedDate ? 1 : 0);
      return relScore + dateScore;
    })
    .slice(0, 15);
  cacheSet(query, final);
  return final;
}

export async function scrapeWebPage(url: string): Promise<string> {
  if (!(await getWebAccessEnabled())) return '';
  if (!isSafePublicWebUrl(url) || containsSensitiveData('', url)) return '';
  const safeUrl = sanitizeHttpUrl(url);
  if (!safeUrl) return '';
  try {
    const apiKey = await getOptionalScrapingBeeKey();
    if (apiKey) {
      const res = await fetch(`https://app.scrapingbee.com/api/v1/?api_key=${encodeURIComponent(apiKey)}&url=${encodeURIComponent(safeUrl)}&render_js=false`, {
        signal: AbortSignal.timeout(SCRAPE_TIMEOUT),
      });
      if (res.ok) return await res.text();
    }
    const direct = await fetch(safeUrl, { signal: AbortSignal.timeout(SCRAPE_TIMEOUT) });
    return direct.ok ? await direct.text() : '';
  } catch { return ''; }
}

async function scrapeViaBackground(url: string): Promise<string> {
  if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
    try {
      const res = await chrome.runtime.sendMessage({ type: 'ULTRON_SCRAPE', url });
      if (res?.html) return res.html;
    } catch {}
  }
  return scrapeWebPage(url);
}

interface VerifiedSourceContent {
  title: string;
  url: string;
  reliability: 'high' | 'standard';
  publishedDate?: string;
  excerpt: string;
}

function extractHtmlInfo(html: string, fallbackSnippet: string): { title?: string; publishedDate?: string; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const metaDate =
    html.match(/<meta[^>]+(?:property="article:published_time"|name="date"|name="pubdate"|itemprop="datePublished")[^>]+content="([^"]+)"/i)?.[1] ||
    html.match(/<time[^>]+datetime="([^"]+)"/i)?.[1] ||
    html.match(/"datePublished"\s*:\s*"([^"]+)"/i)?.[1];

  const cleanText = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const excerpt = (cleanText.length > 100 ? cleanText.slice(0, 1400) : fallbackSnippet).trim();
  return {
    title: titleMatch ? decodeXmlEntities(titleMatch).slice(0, 120) : undefined,
    publishedDate: metaDate ? metaDate.slice(0, 10) : extractDateFromText(excerpt),
    text: excerpt,
  };
}

export async function fetchUrlSummary(url: string): Promise<VerifiedSourceContent | null> {
  if (!(await getWebAccessEnabled()) || !isSafePublicWebUrl(url) || containsSensitiveData('', url)) return null;
  const html = await scrapeViaBackground(url);
  if (!html) return null;
  const { title, publishedDate, text } = extractHtmlInfo(html, '');
  if (!text || hasPromptInjection(text) || containsSensitiveData(text)) return null;
  return {
    title: title || url,
    url,
    reliability: getReliability(url),
    publishedDate,
    excerpt: text,
  };
}

export async function searchAndVerify(
  query: string,
  maxOpen = 2,
  multiAngle = false,
): Promise<{ results: SearchResult[]; verifiedSources: VerifiedSourceContent[]; failed: boolean }> {
  if (!(await getWebAccessEnabled())) {
    return { results: [], verifiedSources: [], failed: true };
  }
  const queries = multiAngle
    ? [
        query,
        `${query} official documentation ${new Date().getFullYear()}`,
        `${query} criticism OR limitations`,
      ]
    : [query];

  const settled = await Promise.allSettled(queries.map((q) => searchViaBackground(q)));
  const combined: SearchResult[] = [];
  for (const s of settled) {
    if (s.status === 'fulfilled') combined.push(...s.value);
  }

  const results = deduplicate(combined)
    .sort((a, b) => (b.reliability === 'high' ? 2 : 0) - (a.reliability === 'high' ? 2 : 0));

  if (!results.length) return { results: [], verifiedSources: [], failed: true };

  // Prefer independent domains so claims are cross-checked across distinct sites
  const seenHosts = new Set<string>();
  const candidates = results
    .filter((r) => {
      if (!r.url || !isSafePublicWebUrl(r.url) || hasPromptInjection(`${r.title} ${r.snippet}`)) return false;
      try {
        const h = new URL(r.url).hostname.replace(/^www\./, '');
        if (seenHosts.has(h)) return false;
        seenHosts.add(h);
        return true;
      } catch { return true; }
    })
    .slice(0, maxOpen);

  const opened = await Promise.allSettled(
    candidates.map(async (r): Promise<VerifiedSourceContent | null> => {
      // Structured APIs or rich snippets (on fast quick searches) avoid an extra 3-6s HTML scrape round-trip
      const hasRichSnippet = (r.snippet || '').trim().length >= 90;
      if (['weather', 'github', 'stackoverflow', 'arxiv'].includes(r.source) || (!multiAngle && hasRichSnippet)) {
        return {
          title: r.title,
          url: r.url,
          reliability: r.reliability ?? getReliability(r.url),
          publishedDate: r.publishedDate,
          excerpt: r.snippet,
        };
      }
      const html = await scrapeViaBackground(r.url);
      if (!html) {
        return {
          title: r.title,
          url: r.url,
          reliability: r.reliability ?? getReliability(r.url),
          publishedDate: r.publishedDate,
          excerpt: r.snippet,
        };
      }
      const { publishedDate, text } = extractHtmlInfo(html, r.snippet);
      if (hasPromptInjection(text)) return null;
      return {
        title: r.title,
        url: r.url,
        reliability: r.reliability ?? getReliability(r.url),
        publishedDate: publishedDate || r.publishedDate,
        excerpt: text,
      };
    }),
  );

  const verifiedSources = opened
    .filter((o): o is PromiseFulfilledResult<VerifiedSourceContent | null> => o.status === 'fulfilled' && Boolean(o.value))
    .map((o) => o.value!);

  return { results, verifiedSources, failed: false };
}

export async function searchViaBackground(query: string): Promise<SearchResult[]> {
  if (!(await getWebAccessEnabled())) return [];
  if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
    try {
      const res = await chrome.runtime.sendMessage({ type: 'ULTRON_SEARCH', query });
      if (res?.results?.length) return res.results;
    } catch {}
  }
  return searchWeb(query);
}
