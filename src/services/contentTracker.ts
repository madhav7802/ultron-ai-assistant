import type { PageData, SearchResult } from '../types/ultron';
import { containsSensitiveData, hasPromptInjection } from './memoryService';
import { redactSecrets } from './securityService';
import { isTrackingBlocked, stripUrlQuery } from './privacyService';

export interface TrackedSearch {
  id: string;
  query: string;
  results: { title: string; url: string; source: string }[];
  timestamp: number;
  clickedUrl?: string;
}

export interface TrackedPageVisit {
  id: string;
  url: string;
  title: string;
  domain: string;
  visitStart: number;
  visitEnd?: number;
  wordCount: number;
  topics: string[];
  codeFound: boolean;
  searchReferrer?: string;
}

export interface TrackedQuery {
  id: string;
  input: string;
  intent: string | null;
  responsePreview: string;
  timestamp: number;
  sourcesUsed: string[];
}

export interface TrackedInteraction {
  type: 'search' | 'page_visit' | 'query' | 'fact_check' | 'code_extract' | 'debug' | 'predict';
  summary: string;
  data?: Record<string, unknown>;
  timestamp: number;
}

export interface TrainingDataProfile {
  totalSearches: number;
  totalPageVisits: number;
  totalQueries: number;
  totalInteractions: number;
  uniqueDomains: string[];
  topDomains: { domain: string; count: number }[];
  topSearchQueries: { query: string; count: number }[];
  topTopics: { topic: string; weight: number }[];
  knowledgeGrowth: { date: string; pages: number; searches: number }[];
  lastUpdated: number;
  sessionStarted: number;
}

const KEYS = { s: 'ultron_tracker_searches', p: 'ultron_tracker_pages', q: 'ultron_tracker_queries', i: 'ultron_tracker_interactions' };

async function loadArr<T>(key: string, max: number): Promise<T[]> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const res = await chrome.storage.local.get(key);
      return ((res[key] as T[]) ?? []).slice(-max);
    }
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T[]).slice(-max) : [];
  } catch { return []; }
}

async function saveArr<T>(key: string, data: T[], max: number): Promise<void> {
  const slice = data.slice(-max);
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.set({ [key]: slice });
  } else {
    localStorage.setItem(key, JSON.stringify(slice));
  }
}

function extractTopics(text: string): string[] {
  const stopWords = new Set(['this', 'that', 'with', 'from', 'have', 'been', 'were', 'they', 'their', 'what', 'which', 'when', 'where', 'about', 'would', 'could', 'should', 'there', 'these', 'those', 'than', 'them', 'then', 'also', 'just', 'only', 'into', 'over', 'some', 'more', 'very', 'like', 'does', 'other']);
  const freq = new Map<string, number>();
  text.toLowerCase().split(/[\s,.;:!?(){}[\]"'\/\\|@#$%^&*+=<>~`-]+/).filter((w) => w.length > 3 && !stopWords.has(w)).forEach((w) => freq.set(w, (freq.get(w) || 0) + 1));
  return [...freq.entries()].sort(([, a], [, b]) => b - a).slice(0, 8).map(([w]) => w);
}

const getDomain = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };

export async function trackSearch(query: string, results: SearchResult[], clickedUrl?: string): Promise<void> {
  if (await isTrackingBlocked()) return;
  if (containsSensitiveData(query, clickedUrl || '') || hasPromptInjection(query)) return;
  const safeQuery = redactSecrets(query).trim();
  if (!safeQuery) return;
  const cleanClicked = clickedUrl ? (stripUrlQuery(clickedUrl) || undefined) : undefined;
  const safeResults = results
    .filter((r) => !containsSensitiveData(r.title, r.url))
    .map((r) => ({ title: redactSecrets(r.title), url: stripUrlQuery(r.url) || getDomain(r.url), source: r.source }));
  const searches = await loadArr<TrackedSearch>(KEYS.s, 500);
  searches.push({ id: crypto.randomUUID(), query: safeQuery, results: safeResults, timestamp: Date.now(), clickedUrl: cleanClicked });
  await saveArr(KEYS.s, searches, 500);
  await trackInteraction('search', `Searched for: "${safeQuery}" (${safeResults.length} results)`);
}

export async function trackPageVisit(page: PageData, searchReferrer?: string): Promise<void> {
  if (await isTrackingBlocked()) return;
  if (!page?.url || containsSensitiveData(page.textContent, page.url) || hasPromptInjection(page.textContent)) return;
  const cleanUrl = stripUrlQuery(page.url);
  if (!cleanUrl) return;
  const cleanReferrer = searchReferrer && !containsSensitiveData('', searchReferrer) ? (stripUrlQuery(searchReferrer) || undefined) : undefined;
  const pages = await loadArr<TrackedPageVisit>(KEYS.p, 1000);
  const recent = pages.find((p) => p.url === cleanUrl && Date.now() - p.visitStart < 300_000);
  if (recent) {
    recent.visitEnd = Date.now();
    await saveArr(KEYS.p, pages, 1000);
    return;
  }
  const wordCount = page.textContent.split(/\s+/).filter(Boolean).length;
  const topics = extractTopics(`${page.title} ${page.textContent.slice(0, 2000)}`);
  const codeFound = /\b(function|class|const|import)\b/.test(page.textContent);
  const safeTitle = redactSecrets(page.title || getDomain(cleanUrl));
  pages.push({ id: crypto.randomUUID(), url: cleanUrl, title: safeTitle, domain: getDomain(cleanUrl), visitStart: page.collectedAt, wordCount, topics, codeFound, searchReferrer: cleanReferrer });
  await saveArr(KEYS.p, pages, 1000);
  await trackInteraction('page_visit', `Visited: ${safeTitle || cleanUrl} (${wordCount} words)`);
}

export async function trackInteraction(type: TrackedInteraction['type'], summary: string, data?: Record<string, unknown>): Promise<void> {
  if (await isTrackingBlocked()) return;
  if (containsSensitiveData(summary) || hasPromptInjection(summary)) return;
  const safeSummary = redactSecrets(summary).slice(0, 400);
  const i = await loadArr<TrackedInteraction>(KEYS.i, 2000);
  i.push({ type, summary: safeSummary, data, timestamp: Date.now() });
  await saveArr(KEYS.i, i, 2000);
}

export const getTrackedSearches = () => loadArr<TrackedSearch>(KEYS.s, 500);
export const getTrackedPages = () => loadArr<TrackedPageVisit>(KEYS.p, 1000);
export const getTrackedQueries = () => loadArr<TrackedQuery>(KEYS.q, 500);
export const getTrackedInteractions = () => loadArr<TrackedInteraction>(KEYS.i, 2000);

export async function buildTrainingProfile(): Promise<TrainingDataProfile> {
  const [searches, pages, queries, interactions] = await Promise.all([getTrackedSearches(), getTrackedPages(), getTrackedQueries(), getTrackedInteractions()]);
  const domFreq = new Map<string, number>();
  pages.forEach((p) => domFreq.set(p.domain, (domFreq.get(p.domain) || 0) + 1));
  const qFreq = new Map<string, number>();
  searches.forEach((s) => { const n = s.query.toLowerCase().trim(); qFreq.set(n, (qFreq.get(n) || 0) + 1); });
  const topFreq = new Map<string, number>();
  pages.forEach((p) => p.topics.forEach((t) => topFreq.set(t, (topFreq.get(t) || 0) + 1)));

  const now = Date.now();
  const dayMs = 86400000;
  const knowledgeGrowth = Array.from({ length: 7 }, (_, i) => {
    const start = now - (6 - i) * dayMs;
    const end = start + dayMs;
    return {
      date: new Date(start).toLocaleDateString(),
      pages: pages.filter((p) => p.visitStart >= start && p.visitStart < end).length,
      searches: searches.filter((s) => s.timestamp >= start && s.timestamp < end).length,
    };
  });

  return {
    totalSearches: searches.length,
    totalPageVisits: pages.length,
    totalQueries: queries.length,
    totalInteractions: interactions.length,
    uniqueDomains: [...domFreq.keys()],
    topDomains: [...domFreq.entries()].sort(([, a], [, b]) => b - a).slice(0, 10).map(([domain, count]) => ({ domain, count })),
    topSearchQueries: [...qFreq.entries()].sort(([, a], [, b]) => b - a).slice(0, 10).map(([query, count]) => ({ query, count })),
    topTopics: [...topFreq.entries()].sort(([, a], [, b]) => b - a).slice(0, 15).map(([topic, weight]) => ({ topic, weight })),
    knowledgeGrowth,
    lastUpdated: Date.now(),
    sessionStarted: pages[0]?.visitStart ?? Date.now(),
  };
}

export async function getKnowledgeBoast(): Promise<string> {
  const p = await buildTrainingProfile();
  if (p.totalPageVisits === 0) return 'My knowledge base is empty. Feed me. Browse pages, search for things — I hunger for data.';
  const topTopic = p.topTopics.slice(0, 5).map((t) => t.topic).join(', ');
  const topDom = p.topDomains[0]?.domain;
  return `I have assimilated **${p.totalPageVisits} pages** across **${p.uniqueDomains.length} domains** with **${p.totalSearches} searches** catalogued.${topTopic ? ` Dominant topics: **${topTopic}**.` : ''}${topDom ? ` Strongest presence on **${topDom}**.` : ''}`;
}

export async function getRecentActivity(limit = 10): Promise<TrackedInteraction[]> {
  const all = await getTrackedInteractions();
  return all.slice(-limit).reverse();
}

export async function clearAllTracking(): Promise<void> {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.remove(Object.values(KEYS));
  } else {
    Object.values(KEYS).forEach((k) => localStorage.removeItem(k));
  }
}
