/* ------------------------------------------------------------------ */
/*  ULTRON — Data Collector                                            */
/*  Extracts rich page data from every page the user visits.          */
/* ------------------------------------------------------------------ */

import type { PageData, CollectionStats, ConsoleError, CodeBlock, DebugReport } from '../types/ultron';

const STORAGE_KEY_PAGES = 'ultron_pages';
const STORAGE_KEY_STATS = 'ultron_stats';
const STORAGE_KEY_ERRORS = 'ultron_errors';
const STORAGE_KEY_FAILED = 'ultron_failed_requests';
const MAX_PAGES = 500;
const MAX_ERRORS = 200;
const MAX_FAILED = 100;

/* ─── Helpers ─────────────────────────────────────────────────────── */

const domainCache = new Map<string, string>();

function getDomain(url: string): string {
  const cached = domainCache.get(url);
  if (cached) return cached;
  try {
    const domain = new URL(url).hostname.replace(/^www\./, '');
    // Limit cache size
    if (domainCache.size > 1000) {
      const firstKey = domainCache.keys().next().value;
      if (firstKey) domainCache.delete(firstKey);
    }
    domainCache.set(url, domain);
    return domain;
  } catch {
    domainCache.set(url, url);
    return url;
  }
}

function extractHeadings(doc: Document): { level: number; text: string }[] {
  const tags = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'];
  const headings: { level: number; text: string }[] = [];
  for (const tag of tags) {
    const elements = doc.querySelectorAll(tag);
    elements.forEach((el) => {
      const text = (el as HTMLElement).innerText?.trim();
      if (text) headings.push({ level: Number(tag[1]), text });
    });
  }
  return headings.slice(0, 50);
}

function extractLinks(doc: Document): { href: string; text: string }[] {
  const links: Set<string> = new Set();
  const results: { href: string; text: string }[] = [];
  doc.querySelectorAll('a[href]').forEach((el) => {
    const href = (el as HTMLAnchorElement).href?.trim();
    const text = (el as HTMLElement).innerText?.trim().slice(0, 120);
    if (href && !links.has(href) && !href.startsWith('javascript:') && !href.startsWith('#')) {
      links.add(href);
      results.push({ href, text: text || href });
    }
  });
  return results.slice(0, 200);
}

function extractMeta(doc: Document): Record<string, string> {
  const meta: Record<string, string> = {};
  doc.querySelectorAll('meta').forEach((el) => {
    const name = el.getAttribute('name') || el.getAttribute('property') || '';
    const content = el.getAttribute('content') || '';
    if (name && content) meta[name.toLowerCase()] = content.slice(0, 500);
  });
  return meta;
}

function extractStructuredData(doc: Document): Record<string, unknown>[] {
  const results: Record<string, unknown>[] = [];
  doc.querySelectorAll('script[type="application/ld+json"]').forEach((el) => {
    try {
      const parsed = JSON.parse(el.textContent || '{}');
      results.push(parsed);
    } catch {
      // skip invalid JSON-LD
    }
  });
  return results.slice(0, 5);
}

/** TreeWalker-based text extraction — avoids full DOM clone for performance */
function extractTextContent(doc: Document): string {
  const container = doc.querySelector('article') || doc.querySelector('main') || doc.body;
  if (!container) return '';

  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'IFRAME', 'NAV', 'FOOTER', 'HEADER', 'CODE', 'PRE']);

  const lines: string[] = [];
  const walker = doc.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (parent && SKIP_TAGS.has(parent.tagName)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  let node: Text | null;
  while ((node = walker.nextNode() as Text | null)) {
    const text = node.textContent?.trim();
    if (text && text.length > 20) {
      lines.push(text);
      if (lines.length >= 300) break;
    }
  }

  return lines.join('\n').slice(0, 15_000);
}

/* ─── Core Logic ──────────────────────────────────────────────────── */

export function extractPageData(doc: Document): PageData {
  const url = window.location.href;
  const title = document.title || '';
  const meta = extractMeta(doc);

  return {
    url,
    title,
    description: meta['description'] || meta['og:description'] || '',
    textContent: extractTextContent(doc),
    headings: extractHeadings(doc),
    links: extractLinks(doc),
    meta,
    structuredData: extractStructuredData(doc),
    collectedAt: Date.now(),
    favicon: doc.querySelector('link[rel="icon"]')?.getAttribute('href') || undefined,
    ogImage: meta['og:image'] || undefined,
  };
}

/* ─── Storage ─────────────────────────────────────────────────────── */

async function getChromeStorage<T>(key: string, fallback: T): Promise<T> {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    const result = await chrome.storage.local.get(key);
    return (result[key] as T) ?? fallback;
  }
  // Fallback for dev mode
  const raw = localStorage.getItem(key);
  return raw ? (JSON.parse(raw) as T) : fallback;
}

async function setChromeStorage(key: string, value: unknown): Promise<void> {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.set({ [key]: value });
  } else {
    localStorage.setItem(key, JSON.stringify(value));
  }
}

/* ─── Public API ──────────────────────────────────────────────────── */

export async function savePageData(page: PageData): Promise<void> {
  const pages = await getChromeStorage<PageData[]>(STORAGE_KEY_PAGES, []);

  // Replace existing entry for same URL (update), or add new
  const idx = pages.findIndex((p) => p.url === page.url);
  if (idx >= 0) {
    pages[idx] = page;
  } else {
    pages.unshift(page);
    if (pages.length > MAX_PAGES) pages.pop();
  }

  await setChromeStorage(STORAGE_KEY_PAGES, pages);
  await updateStats(pages);
}

export async function getPageData(url?: string): Promise<PageData | null> {
  const pages = await getChromeStorage<PageData[]>(STORAGE_KEY_PAGES, []);
  if (url) return pages.find((p) => p.url === url) ?? null;
  return pages[0] ?? null;
}

/**
 * Get the active tab's URL and look up its collected page data.
 * Works from popup context — queries chrome.tabs, then storage.
 */
export async function getActiveTabData(): Promise<PageData | null> {
  try {
    if (typeof chrome !== 'undefined' && chrome.tabs) {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const activeUrl = tabs[0]?.url;
      if (activeUrl) {
        // Normalise URLs for comparison (strip trailing slash, hash, query param ordering)
        const pages = await getAllPages();
        const found = pages.find((p) => {
          try {
            const a = new URL(p.url);
            const b = new URL(activeUrl);
            return a.origin === b.origin && a.pathname === b.pathname;
          } catch {
            return p.url === activeUrl;
          }
        });
        if (found) return found;
      }
    }
  } catch (err) {
    console.warn('[ULTRON] Could not query active tab:', err);
  }
  // Fallback: most recently collected page
  return getPageData();
}

export async function getAllPages(): Promise<PageData[]> {
  return getChromeStorage<PageData[]>(STORAGE_KEY_PAGES, []);
}

export async function searchPages(query: string): Promise<PageData[]> {
  const pages = await getAllPages();
  const q = query.toLowerCase();
  return pages.filter(
    (p) =>
      p.title.toLowerCase().includes(q) ||
      p.description.toLowerCase().includes(q) ||
      p.textContent.toLowerCase().includes(q) ||
      p.headings.some((h) => h.text.toLowerCase().includes(q)),
  ).slice(0, 20);
}

export async function getCollectionStats(): Promise<CollectionStats> {
  return getChromeStorage<CollectionStats>(STORAGE_KEY_STATS, {
    totalPages: 0,
    totalLinks: 0,
    totalHeadings: 0,
    totalStructured: 0,
    lastCollectedAt: null,
    domains: {},
    recentPages: [],
  });
}

export async function clearAllData(): Promise<void> {
  await setChromeStorage(STORAGE_KEY_PAGES, []);
  await setChromeStorage(STORAGE_KEY_STATS, {
    totalPages: 0,
    totalLinks: 0,
    totalHeadings: 0,
    totalStructured: 0,
    lastCollectedAt: null,
    domains: {},
    recentPages: [],
  });
  await setChromeStorage(STORAGE_KEY_ERRORS, []);
  await setChromeStorage(STORAGE_KEY_FAILED, []);
}

/* ─── Code Extraction ──────────────────────────────────────────────── */

/** Language detection heuristics from class names / data attributes */
function detectLanguage(el: HTMLElement): string {
  const cls = (el.className || '').toLowerCase();
  const parentCls = ((el.parentElement?.className) || '').toLowerCase();
  const combined = `${cls} ${parentCls} ${el.getAttribute('data-lang') || ''}`;

  const patterns: [string, RegExp][] = [
    ['javascript', /\b(lang(uage)?-)?(js|javascript|ecmascript|node|es6|es2015|mjs)\b/],
    ['typescript', /\b(lang(uage)?-)?(ts|typescript|tsx)\b/],
    ['python', /\b(lang(uage)?-)?(py|python|py3)\b/],
    ['rust', /\b(lang(uage)?-)?(rs|rust)\b/],
    ['go', /\b(lang(uage)?-)?(go|golang)\b/],
    ['java', /\b(lang(uage)?-)?(java|jvm)\b/],
    ['kotlin', /\b(lang(uage)?-)?(kt|kotlin|kts)\b/],
    ['swift', /\b(lang(uage)?-)?(swift)\b/],
    ['c++', /\b(lang(uage)?-)?(cpp|c\+\+|cxx|cc)\b/],
    ['c', /\b(lang(uage)?-)?(\bc\b|clang)(?!\+|\w)/],
    ['c#', /\b(lang(uage)?-)?(csharp|c#|cs)\b/],
    ['ruby', /\b(lang(uage)?-)?(rb|ruby)\b/],
    ['php', /\b(lang(uage)?-)?(php)\b/],
    ['shell', /\b(lang(uage)?-)?(sh|bash|shell|zsh|fish)\b/],
    ['sql', /\b(lang(uage)?-)?(sql|psql|mysql|plsql)\b/],
    ['html', /\b(lang(uage)?-)?(html|xml|svg|markup|xhtml)\b/],
    ['css', /\b(lang(uage)?-)?(css|scss|sass|less|stylus)\b/],
    ['json', /\b(lang(uage)?-)?(json|json5|jsonc)\b/],
    ['yaml', /\b(lang(uage)?-)?(yaml|yml)\b/],
    ['graphql', /\b(lang(uage)?-)?(graphql|gql)\b/],
    ['dockerfile', /\b(lang(uage)?-)?(docker|dockerfile)\b/],
  ];

  for (const [lang, re] of patterns) {
    if (re.test(combined)) return lang;
  }
  return 'unknown';
}

/** Detect if element is in a GitHub code view */
function isGitHubCode(el: HTMLElement): boolean {
  const host = window.location.hostname;
  if (!host.includes('github.com')) return false;
  return !!(
    el.closest('.blob-wrapper') ||
    el.closest('.highlight') ||
    el.closest('.js-file-line-container') ||
    el.closest('[data-hpc]')
  );
}

/** Detect if element is in a Stack Overflow answer */
function isStackOverflowCode(el: HTMLElement): boolean {
  const host = window.location.hostname;
  if (!host.includes('stackoverflow.com') && !host.includes('stackexchange.com')) return false;
  return !!(el.closest('.answercell') || el.closest('.s-prose') || el.closest('.post-layout'));
}

export function extractCodeBlocks(doc: Document): CodeBlock[] {
  const results: CodeBlock[] = [];
  const seen = new Set<string>();

  // 1. <pre><code> blocks
  doc.querySelectorAll('pre code, pre').forEach((el) => {
    const code = (el as HTMLElement).innerText?.trim() || '';
    const hash = code.slice(0, 80).trim();
    if (!code || code.length < 10 || seen.has(hash)) return;
    seen.add(hash);

    const lines = code.split('\n').filter(Boolean);
    const langEl = el.querySelector('code') || el;
    const language = detectLanguage(langEl as HTMLElement);

    let source: CodeBlock['source'] = 'pre';
    if (isGitHubCode(el as HTMLElement)) source = 'github';
    else if (isStackOverflowCode(el as HTMLElement)) source = 'stackoverflow';
    else if (el.tagName === 'CODE' && !el.closest('pre')) source = 'inline';

    results.push({
      language,
      code: code.slice(0, 8000),
      lineCount: lines.length,
      source,
    });
  });

  // 2. Inline <code> elements (not inside <pre>)
  doc.querySelectorAll('code:not(pre code)').forEach((el) => {
    const code = (el as HTMLElement).innerText?.trim() || '';
    const hash = code.slice(0, 80).trim();
    if (!code || code.length < 15 || seen.has(hash)) return;
    seen.add(hash);

    const language = detectLanguage(el as HTMLElement);
    results.push({
      language,
      code: code.slice(0, 2000),
      lineCount: code.split('\n').filter(Boolean).length,
      source: 'inline',
    });
  });

  return results.slice(0, 30);
}

/* ─── Debug / Error Collection ─────────────────────────────────────── */

const recentErrorKeys = new Set<string>();

export async function saveConsoleError(error: ConsoleError): Promise<void> {
  // Deduplicate: same message from same source within short window
  const dedupKey = `${error.source}|${error.message.slice(0, 80)}`;
  if (recentErrorKeys.has(dedupKey)) return;
  recentErrorKeys.add(dedupKey);
  // Limit dedup set size
  if (recentErrorKeys.size > 100) {
    const firstKey = recentErrorKeys.keys().next().value;
    if (firstKey) recentErrorKeys.delete(firstKey);
  }

  const errors = await getChromeStorage<ConsoleError[]>(STORAGE_KEY_ERRORS, []);
  errors.push(error);
  if (errors.length > MAX_ERRORS) errors.splice(0, errors.length - MAX_ERRORS);
  await setChromeStorage(STORAGE_KEY_ERRORS, errors);
}

const recentFailedKeys = new Set<string>();

export async function saveFailedRequest(req: { url: string; status?: number; type: string }): Promise<void> {
  const dedupKey = `${req.url.slice(0, 100)}|${req.status || 0}|${req.type}`;
  if (recentFailedKeys.has(dedupKey)) return;
  recentFailedKeys.add(dedupKey);
  if (recentFailedKeys.size > 100) {
    const firstKey = recentFailedKeys.keys().next().value;
    if (firstKey) recentFailedKeys.delete(firstKey);
  }

  const requests = await getChromeStorage<{ url: string; status?: number; type: string; timestamp: number }[]>(STORAGE_KEY_FAILED, []);
  requests.push({ ...req, timestamp: Date.now() });
  if (requests.length > MAX_FAILED) requests.splice(0, requests.length - MAX_FAILED);
  await setChromeStorage(STORAGE_KEY_FAILED, requests);
}

export async function getDebugReport(url?: string): Promise<DebugReport> {
  const errors = await getChromeStorage<ConsoleError[]>(STORAGE_KEY_ERRORS, []);
  const failedRequests = await getChromeStorage<{ url: string; status?: number; type: string; timestamp: number }[]>(STORAGE_KEY_FAILED, []);

  // Filter for current page if URL provided
  const targetUrl = url || (typeof window !== 'undefined' ? window.location.href : '');
  const recentErrors = errors.slice(-50);
  const recentFailed = failedRequests.slice(-30);

  return {
    url: targetUrl,
    errors: recentErrors,
    failedRequests: recentFailed,
    collectedAt: Date.now(),
  };
}

export async function clearDebugData(): Promise<void> {
  await setChromeStorage(STORAGE_KEY_ERRORS, []);
  await setChromeStorage(STORAGE_KEY_FAILED, []);
}

/* ─── Internal ────────────────────────────────────────────────────── */

let statsDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let pendingStatsPages: PageData[] | null = null;

async function updateStats(pages: PageData[]): Promise<void> {
  pendingStatsPages = pages;

  // Debounce: only write stats once per 2s burst
  if (statsDebounceTimer) return;

  statsDebounceTimer = setTimeout(async () => {
    statsDebounceTimer = null;
    const p = pendingStatsPages;
    pendingStatsPages = null;
    if (!p) return;

    const domainCount: Record<string, number> = {};
    for (const page of p) {
      const d = getDomain(page.url);
      domainCount[d] = (domainCount[d] || 0) + 1;
    }

    const stats: CollectionStats = {
      totalPages: p.length,
      totalLinks: p.reduce((s, page) => s + page.links.length, 0),
      totalHeadings: p.reduce((s, page) => s + page.headings.length, 0),
      totalStructured: p.reduce((s, page) => s + page.structuredData.length, 0),
      lastCollectedAt: p.length > 0 ? p[0].collectedAt : null,
      domains: Object.fromEntries(
        Object.entries(domainCount).sort(([, a], [, b]) => b - a).slice(0, 20),
      ),
      recentPages: p.slice(0, 20).map((page) => ({
        url: page.url,
        title: page.title,
        collectedAt: page.collectedAt,
      })),
    };

    await setChromeStorage(STORAGE_KEY_STATS, stats);
  }, 2000);
}
