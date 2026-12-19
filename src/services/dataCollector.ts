import type { PageData, CollectionStats, ConsoleError, CodeBlock, DebugReport, PageSearchResult } from '../types/ultron';
import { learnFromPageData } from './personalityService';
import { captureBrowsingMemory, containsSensitiveData, hasPromptInjection } from './memoryService';
import { redactSecrets } from './securityService';
import { isTrackingBlocked, stripUrlQuery, getEraseGeneration } from './privacyService';

const K_PAGES = 'ultron_pages';
const K_STATS = 'ultron_stats';
const K_ERRORS = 'ultron_errors';
const K_FAILED = 'ultron_failed_requests';

export function getDomain(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
}

function extractHeadings(doc: Document): { level: number; text: string }[] {
  return Array.from(doc.querySelectorAll('h1, h2, h3, h4, h5, h6'))
    .map((el) => ({ level: Number(el.tagName[1]), text: (el as HTMLElement).innerText?.trim() }))
    .filter((h) => h.text)
    .slice(0, 50);
}

function extractLinks(doc: Document): { href: string; text: string }[] {
  const seen = new Set<string>();
  const res: { href: string; text: string }[] = [];
  doc.querySelectorAll('a[href]').forEach((el) => {
    const href = (el as HTMLAnchorElement).href?.trim();
    if (href && !seen.has(href) && !href.startsWith('javascript:') && !href.startsWith('#')) {
      seen.add(href);
      res.push({ href, text: (el as HTMLElement).innerText?.trim().slice(0, 120) || href });
    }
  });
  return res.slice(0, 200);
}

function extractMeta(doc: Document): Record<string, string> {
  const meta: Record<string, string> = {};
  doc.querySelectorAll('meta').forEach((el) => {
    const k = (el.getAttribute('name') || el.getAttribute('property') || '').toLowerCase();
    const v = el.getAttribute('content') || '';
    if (!k || !v || /token|csrf|secret|auth|session|key|cookie|password|nonce/i.test(k)) return;
    if (!containsSensitiveData(v)) meta[k] = redactSecrets(v.slice(0, 500));
  });
  return meta;
}

function extractStructuredData(doc: Document): Record<string, unknown>[] {
  const res: Record<string, unknown>[] = [];
  doc.querySelectorAll('script[type="application/ld+json"]').forEach((el) => {
    try { res.push(JSON.parse(el.textContent || '{}')); } catch {}
  });
  return res.slice(0, 5);
}

function extractTextContent(doc: Document): string {
  const root = doc.querySelector('article, main') || doc.body;
  if (!root) return '';
  const skip = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'IFRAME', 'NAV', 'FOOTER', 'HEADER', 'CODE', 'PRE']);
  const lines: string[] = [];
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => {
      const p = n.parentElement;
      if (!p || skip.has(p.tagName)) return NodeFilter.FILTER_REJECT;
      if (p.closest('#ultron-ai-assistant, [data-wxt-shadow-root], [hidden], [aria-hidden="true"]')) {
        return NodeFilter.FILTER_REJECT;
      }
      if (typeof window !== 'undefined' && window.getComputedStyle) {
        const st = window.getComputedStyle(p);
        if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) {
          return NodeFilter.FILTER_REJECT;
        }
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const t = node.textContent?.trim();
    if (t && t.length > 20) {
      lines.push(t);
      if (lines.length >= 250) break;
    }
  }
  return lines.join('\n').slice(0, 15000);
}

export function extractPageData(doc: Document): PageData {
  const meta = extractMeta(doc);
  return {
    url: window.location.href,
    title: document.title || '',
    description: meta['description'] || meta['og:description'] || '',
    textContent: extractTextContent(doc),
    headings: extractHeadings(doc),
    links: extractLinks(doc),
    meta,
    structuredData: extractStructuredData(doc),
    collectedAt: Date.now(),
    favicon: doc.querySelector('link[rel="icon"]')?.getAttribute('href') || undefined,
    ogImage: meta['og:image'],
    codeBlocks: extractCodeBlocks(doc),
  };
}

async function getStorage<T>(key: string, fallback: T): Promise<T> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const res = await chrome.storage.local.get(key);
      return (res[key] as T) ?? fallback;
    }
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}

async function setStorage(key: string, value: unknown): Promise<void> {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.set({ [key]: value });
  } else {
    localStorage.setItem(key, JSON.stringify(value));
  }
}

export async function savePageData(page: PageData): Promise<void> {
  const gen = getEraseGeneration();
  if (await isTrackingBlocked()) return;
  if (containsSensitiveData(page.textContent, page.url) || hasPromptInjection(page.textContent)) return;
  const cleanUrl = stripUrlQuery(page.url);
  if (!cleanUrl) return;
  const sanitizedPage: PageData = { ...page, url: cleanUrl, textContent: redactSecrets(page.textContent) };
  const pages = await getStorage<PageData[]>(K_PAGES, []);
  if (getEraseGeneration() !== gen) return;
  const idx = pages.findIndex((p) => p.url === cleanUrl);
  if (idx >= 0) pages[idx] = sanitizedPage;
  else {
    pages.unshift(sanitizedPage);
    if (pages.length > 500) pages.pop();
  }
  await setStorage(K_PAGES, pages);
  updateStats(pages);
  await Promise.allSettled([learnFromPageData(sanitizedPage), captureBrowsingMemory(sanitizedPage)]);
}

export async function getPageData(url?: string): Promise<PageData | null> {
  const pages = await getStorage<PageData[]>(K_PAGES, []);
  return url ? pages.find((p) => p.url === url) ?? null : pages[0] ?? null;
}

export async function getActiveTabData(): Promise<PageData | null> {
  try {
    if (typeof chrome !== 'undefined' && chrome.tabs) {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.incognito) return null;
      if (tab?.url) {
        const pages = await getAllPages();
        const found = pages.find((p) => {
          try {
            const a = new URL(p.url), b = new URL(tab.url!);
            return a.origin === b.origin && a.pathname === b.pathname;
          } catch { return p.url === tab.url; }
        });
        if (found) return found;
      }
    }
  } catch {}
  return getPageData();
}

export const getAllPages = () => getStorage<PageData[]>(K_PAGES, []);

export function getMatchingSnippet(page: PageData, query: string): string {
  const q = (query || '').trim().toLowerCase();
  const desc = page.description || '';
  const text = page.textContent || '';
  if (!q) return desc || text.slice(0, 160);
  if (desc.toLowerCase().includes(q)) return desc;
  const h = (page.headings || []).find((item) => item.text?.toLowerCase().includes(q));
  if (h) return `[Section] ${h.text}`;
  const lines = text.split('\n').map((l) => l.trim()).filter((l) => l.length > 20);
  for (const line of lines) {
    const idx = line.toLowerCase().indexOf(q);
    if (idx !== -1) {
      const start = Math.max(0, idx - 40);
      return `${start > 0 ? '...' : ''}${line.slice(start, idx + q.length + 80)}...`;
    }
  }
  return desc || text.slice(0, 150);
}

export async function searchPagesDetailed(query: string): Promise<PageSearchResult[]> {
  const pages = await getAllPages();
  const rawQ = (query || '').trim().toLowerCase();
  if (!rawQ) return [];
  const tokens = rawQ.split(/[\s,.;:!?()[\]{}"'/\\|@#$%^&*+=<>~`-]+/).filter((w) => w.length > 1);

  const results: PageSearchResult[] = [];
  for (const p of pages) {
    const u = (p.url || '').toLowerCase();
    const t = (p.title || '').toLowerCase();
    const d = (p.description || '').toLowerCase();
    const h = (p.headings || []).map((x) => x.text).join(' ').toLowerCase();
    const c = (p.textContent || '').toLowerCase();
    let score = 0;
    const fields: string[] = [];

    if (u.includes(rawQ)) { score += 60; fields.push('url'); }
    if (t.includes(rawQ)) { score += 50; fields.push('title'); }
    if (h.includes(rawQ)) { score += 30; fields.push('heading'); }
    if (d.includes(rawQ)) { score += 25; fields.push('description'); }
    if (c.includes(rawQ)) { score += 15; fields.push('content'); }

    tokens.forEach((tok) => {
      if (u.includes(tok)) score += 10;
      if (t.includes(tok)) score += 8;
      if (h.includes(tok)) score += 5;
    });

    if (score > 0) {
      results.push({ page: p, score, matchedSnippet: getMatchingSnippet(p, rawQ), matchedFields: fields });
    }
  }
  return results.sort((a, b) => b.score - a.score).slice(0, 30);
}

export async function searchPages(query: string): Promise<PageData[]> {
  const d = await searchPagesDetailed(query);
  return d.map((r) => r.page);
}

export async function getCollectionStats(): Promise<CollectionStats> {
  return getStorage<CollectionStats>(K_STATS, {
    totalPages: 0, totalLinks: 0, totalHeadings: 0, totalStructured: 0, lastCollectedAt: null, domains: {}, recentPages: [],
  });
}

export async function clearAllData(): Promise<void> {
  await Promise.all([setStorage(K_PAGES, []), setStorage(K_STATS, null), setStorage(K_ERRORS, []), setStorage(K_FAILED, [])]);
}

function detectLanguage(el: HTMLElement): string {
  const str = `${el.className} ${el.parentElement?.className || ''} ${el.getAttribute('data-lang') || ''}`.toLowerCase();
  const pairs: [string, RegExp][] = [
    ['javascript', /\b(js|javascript|node|mjs)\b/],
    ['typescript', /\b(ts|typescript|tsx)\b/],
    ['python', /\b(py|python)\b/],
    ['rust', /\b(rs|rust)\b/],
    ['go', /\b(go|golang)\b/],
    ['html', /\b(html|xml)\b/],
    ['css', /\b(css|scss|sass)\b/],
    ['json', /\bjson\b/],
    ['sql', /\bsql\b/],
  ];
  for (const [lang, re] of pairs) {
    if (re.test(str)) return lang;
  }
  return 'unknown';
}

export function extractCodeBlocks(doc: Document): CodeBlock[] {
  const res: CodeBlock[] = [];
  const seen = new Set<string>();
  doc.querySelectorAll('pre code, pre').forEach((el) => {
    const code = (el as HTMLElement).innerText?.trim() || '';
    const key = code.slice(0, 80);
    if (!code || code.length < 10 || seen.has(key)) return;
    seen.add(key);
    res.push({
      language: detectLanguage((el.querySelector('code') || el) as HTMLElement),
      code: code.slice(0, 8000),
      lineCount: code.split('\n').filter(Boolean).length,
      source: 'pre',
    });
  });
  return res.slice(0, 30);
}

const errKeys = new Set<string>();
export async function saveConsoleError(err: ConsoleError): Promise<void> {
  if (await isTrackingBlocked()) return;
  if (containsSensitiveData(err.message, err.source || '')) return;
  const safeMsg = redactSecrets(err.message);
  const safeSrc = stripUrlQuery(err.source || '') || (err.source || '').split('?')[0];
  const key = `${safeSrc}|${safeMsg.slice(0, 60)}`;
  if (errKeys.has(key)) return;
  errKeys.add(key);
  const errors = await getStorage<ConsoleError[]>(K_ERRORS, []);
  errors.push({ ...err, message: safeMsg, source: safeSrc, stack: err.stack ? redactSecrets(err.stack) : undefined });
  await setStorage(K_ERRORS, errors.slice(-200));
}

const failKeys = new Set<string>();
export async function saveFailedRequest(req: { url: string; status?: number; type: string }): Promise<void> {
  if (await isTrackingBlocked()) return;
  if (containsSensitiveData('', req.url)) return;
  const safeUrl = (stripUrlQuery(req.url) || req.url.split('?')[0]).slice(0, 220);
  const key = `${safeUrl.slice(0, 80)}|${req.status}`;
  if (failKeys.has(key)) return;
  failKeys.add(key);
  const requests = await getStorage<any[]>(K_FAILED, []);
  requests.push({ ...req, url: safeUrl, timestamp: Date.now() });
  await setStorage(K_FAILED, requests.slice(-100));
}

export async function getDebugReport(url?: string): Promise<DebugReport> {
  const [errors, failedRequests] = await Promise.all([
    getStorage<ConsoleError[]>(K_ERRORS, []),
    getStorage<any[]>(K_FAILED, []),
  ]);
  return { url: url || '', errors: errors.slice(-50), failedRequests: failedRequests.slice(-30), collectedAt: Date.now() };
}

let timer: ReturnType<typeof setTimeout> | null = null;
function updateStats(pages: PageData[]) {
  if (timer) return;
  const gen = getEraseGeneration();
  timer = setTimeout(async () => {
    timer = null;
    if (getEraseGeneration() !== gen || (await isTrackingBlocked())) return;
    const doms: Record<string, number> = {};
    pages.forEach((p) => { const d = getDomain(p.url); doms[d] = (doms[d] || 0) + 1; });
    await setStorage(K_STATS, {
      totalPages: pages.length,
      totalLinks: pages.reduce((s, p) => s + (p.links?.length || 0), 0),
      totalHeadings: pages.reduce((s, p) => s + (p.headings?.length || 0), 0),
      totalStructured: pages.reduce((s, p) => s + (p.structuredData?.length || 0), 0),
      lastCollectedAt: pages[0]?.collectedAt ?? null,
      domains: Object.fromEntries(Object.entries(doms).sort(([, a], [, b]) => b - a).slice(0, 20)),
      recentPages: pages.slice(0, 20).map((p) => ({ url: p.url, title: p.title, collectedAt: p.collectedAt })),
    });
  }, 1500);
}
