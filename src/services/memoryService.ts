import type { MemoryCategory, MemoryEntry, MemoryTrust, PageData } from '../types/ultron';
import { hasSpywareOrInjectionPayload, stripInvisibleChars } from './securityService';
import { isTrackingBlocked, stripUrlQuery, getEraseGeneration } from './privacyService';

const PREF_KEY = 'ultron_memory_preferences';
const KNOW_KEY = 'ultron_memory_knowledge';
const PENDING_KEY = 'ultron_memory_pending';

const TRUSTED_DOMAINS = [
  'developer.mozilla.org', 'react.dev', 'typescriptlang.org', 'nodejs.org',
  'github.com', 'stackoverflow.com', 'docs.python.org', 'arxiv.org',
  'en.wikipedia.org', 'w3.org', 'web.dev',
];

const SENSITIVE_URL_RE = /(\/(?:login|signin|sign-in|auth|oauth|banking|checkout|billing|password|reset-password)(?:[/?#]|$)|^(?:https?:\/\/)?(?:login|signin|auth|oauth|banking|checkout|billing)\.|bank\.|paypal|stripe|accounts\.google|mail\.google|outlook\.live|outlook\.office|mail\.yahoo|mail\.proton|proton\.me\/mail|web\.whatsapp|web\.telegram|messages\.google|discord\.com\/channels|app\.slack|teams\.microsoft|linkedin\.com\/messaging|instagram\.com\/direct|messenger\.com|\/(?:wallet|seed-phrase|recovery|2fa|mfa|totp)(?:[/?#]|$)|169\.254\.169\.254|metadata\.google\.internal|[?&](?:token|access_token|id_token|code|secret|key)=|^chrome:|^chrome-extension:|^about:|^file:|^javascript:|^data:|^vbscript:)/i;

const SENSITIVE_TEXT_PATTERNS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bsk-[a-zA-Z0-9_-]{20,}\b/,
  /\bAIza[0-9A-Za-z\-_]{30,}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}\b/,
  /\bBearer\s+[A-Za-z0-9\-._~+/]+=*\b/i,
  /\b(?:cookie|set-cookie|x-api-key|authorization)\s*[:=]\s*[^\s;\n]{8,}/i,
  /\b(?:\d[ -]*?){13,16}\b/,
  /\b(my\s+)?(password|passcode|pin|secret\s*key|private\s*key|cvv|cvc|ssn|social\s*security|routing\s*number|iban|seed\s*phrase|recovery\s*phrase)\s*(is|:|=)\s*\S+/i,
  /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/,
];

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'are', 'was', 'were',
  'been', 'have', 'has', 'had', 'not', 'but', 'you', 'your', 'all', 'can',
  'its', 'our', 'out', 'some', 'them', 'then', 'into', 'more', 'than', 'about',
  'also', 'very', 'just', 'like', 'what', 'when', 'where', 'which', 'their',
]);

async function getStore<T>(key: string, fallback: T): Promise<T> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const res = await chrome.storage.local.get(key);
      return (res[key] as T) ?? fallback;
    }
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}

async function setStore(key: string, val: unknown): Promise<void> {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.set({ [key]: val });
  } else {
    localStorage.setItem(key, JSON.stringify(val));
  }
}

export function extractKeywords(text: string): string[] {
  const words = text
    .toLowerCase()
    .split(/[\s,.;:!?()\[\]{}"'/\\|@#$%^&*+=<>~`-]+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w));
  return [...new Set(words)].slice(0, 20);
}

export function hasPromptInjection(text: string): boolean {
  return hasSpywareOrInjectionPayload(text);
}

export function containsSensitiveData(text: string, url = ''): boolean {
  const cleanUrl = stripInvisibleChars(url);
  if (cleanUrl && SENSITIVE_URL_RE.test(cleanUrl)) return true;
  if (!text) return false;
  const normalized = stripInvisibleChars(text);
  return SENSITIVE_TEXT_PATTERNS.some((re) => re.test(normalized));
}

function isTrustedDomain(url: string): boolean {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
    return TRUSTED_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
  } catch { return false; }
}

function storeKeyFor(category: MemoryCategory): string {
  return category === 'preference' ? PREF_KEY : KNOW_KEY;
}

// ── Read & Write ──

export async function getMemoriesByCategory(category: MemoryCategory): Promise<MemoryEntry[]> {
  return getStore<MemoryEntry[]>(storeKeyFor(category), []);
}

export async function getAllMemories(): Promise<{ preferences: MemoryEntry[]; knowledge: MemoryEntry[]; pending: MemoryEntry[] }> {
  const [preferences, knowledge, pending] = await Promise.all([
    getMemoriesByCategory('preference'),
    getMemoriesByCategory('knowledge'),
    getStore<MemoryEntry[]>(PENDING_KEY, []),
  ]);
  return { preferences, knowledge, pending };
}

export async function saveApprovedMemory(
  category: MemoryCategory,
  content: string,
  source: string,
  trust: MemoryTrust = 'user_verified',
  sourceTitle?: string,
): Promise<MemoryEntry | null> {
  const clean = content.trim();
  if (!clean || hasPromptInjection(clean) || containsSensitiveData(clean, source)) return null;

  const key = storeKeyFor(category);
  const list = await getStore<MemoryEntry[]>(key, []);
  const now = Date.now();
  const existingIdx = list.findIndex((m) => m.content.toLowerCase() === clean.toLowerCase());

  if (existingIdx >= 0) {
    list[existingIdx] = { ...list[existingIdx], updatedAt: now, trust, approved: true };
    await setStore(key, list);
    return list[existingIdx];
  }

  const entry: MemoryEntry = {
    id: crypto.randomUUID(),
    category,
    content: clean.slice(0, 600),
    keywords: extractKeywords(clean),
    source,
    sourceTitle,
    trust,
    createdAt: now,
    updatedAt: now,
    approved: true,
  };

  const maxItems = category === 'preference' ? 80 : 250;
  const updated = [entry, ...list].slice(0, maxItems);
  await setStore(key, updated);
  return entry;
}

// ── Opt-In Staging (Review Before Permanent Knowledge) ──

const PREF_SIGNAL_RE = /\b(i\s+(prefer|always\s+use|use|like|hate|dislike|work\s+with|work\s+on)|my\s+(favorite|preferred|stack|editor|os|language|name)\s+is)\b/i;
const FACT_SIGNAL_RE = /\b(remember\s+that|note\s+that|for\s+future\s+reference|my\s+project\s+uses)\b/i;

export async function proposeMemoryFromChat(userInput: string): Promise<MemoryEntry | null> {
  const clean = userInput.trim();
  if (clean.length < 10 || clean.length > 350) return null;
  if (hasPromptInjection(clean) || containsSensitiveData(clean)) return null;

  let category: MemoryCategory | null = null;
  if (PREF_SIGNAL_RE.test(clean)) category = 'preference';
  else if (FACT_SIGNAL_RE.test(clean)) category = 'knowledge';
  if (!category) return null;

  const [pending, existing] = await Promise.all([
    getStore<MemoryEntry[]>(PENDING_KEY, []),
    getMemoriesByCategory(category),
  ]);

  const normalized = clean.replace(/^(remember\s+that|note\s+that|for\s+future\s+reference)[:,\s]*/i, '').trim();
  if (!normalized) return null;

  const alreadyExists = [...pending, ...existing].some((m) => m.content.toLowerCase() === normalized.toLowerCase());
  if (alreadyExists) return null;

  const proposal: MemoryEntry = {
    id: crypto.randomUUID(),
    category,
    content: normalized,
    keywords: extractKeywords(normalized),
    source: 'chat',
    trust: 'chat_proposed',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    approved: false,
  };

  await setStore(PENDING_KEY, [proposal, ...pending].slice(0, 15));
  return proposal;
}

export async function approvePendingMemory(id?: string): Promise<MemoryEntry[]> {
  const pending = await getStore<MemoryEntry[]>(PENDING_KEY, []);
  if (!pending.length) return [];

  const targets = id ? pending.filter((p) => p.id === id) : pending;
  const remaining = id ? pending.filter((p) => p.id !== id) : [];

  const approved: MemoryEntry[] = [];
  for (const item of targets) {
    const saved = await saveApprovedMemory(item.category, item.content, item.source, 'user_verified', item.sourceTitle);
    if (saved) approved.push(saved);
  }
  await setStore(PENDING_KEY, remaining);
  return approved;
}

export async function rejectPendingMemory(id?: string): Promise<void> {
  if (!id) { await setStore(PENDING_KEY, []); return; }
  const pending = await getStore<MemoryEntry[]>(PENDING_KEY, []);
  await setStore(PENDING_KEY, pending.filter((p) => p.id !== id));
}

// ── Browsing Capture (Source-Checked & Timestamped) ──

export async function captureBrowsingMemory(page: PageData): Promise<MemoryEntry | null> {
  const gen = getEraseGeneration();
  if (await isTrackingBlocked()) return null;
  if (!page.url || !page.title) return null;
  if (containsSensitiveData(page.textContent, page.url) || hasPromptInjection(page.textContent)) return null;
  const cleanSource = stripUrlQuery(page.url);
  if (!cleanSource) return null;

  const excerpt = (page.description || page.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 320);
  if (!excerpt) return null;

  const content = `${page.title}: ${excerpt}`;
  const trust: MemoryTrust = isTrustedDomain(page.url) ? 'trusted_source' : 'web_browsing';
  const list = await getStore<MemoryEntry[]>(KNOW_KEY, []);
  if (getEraseGeneration() !== gen) return null;
  const now = Date.now();
  const idx = list.findIndex((m) => m.source === cleanSource);

  const entry: MemoryEntry = {
    id: idx >= 0 ? list[idx].id : crypto.randomUUID(),
    category: 'knowledge',
    content,
    keywords: extractKeywords(`${page.title} ${excerpt}`),
    source: cleanSource,
    sourceTitle: page.title,
    trust,
    createdAt: idx >= 0 ? list[idx].createdAt : now,
    updatedAt: now,
    approved: true,
  };

  if (idx >= 0) list[idx] = entry;
  else list.unshift(entry);

  await setStore(KNOW_KEY, list.slice(0, 250));
  return entry;
}

// ── Feedback: Remove & Correct ──

export async function removeMemory(id: string): Promise<boolean> {
  for (const key of [PREF_KEY, KNOW_KEY, PENDING_KEY]) {
    const list = await getStore<MemoryEntry[]>(key, []);
    const next = list.filter((m) => m.id !== id);
    if (next.length !== list.length) {
      await setStore(key, next);
      return true;
    }
  }
  return false;
}

export async function forgetMatchingMemory(query: string): Promise<number> {
  const qTokens = extractKeywords(query);
  if (!qTokens.length) return 0;
  let removed = 0;

  for (const key of [PREF_KEY, KNOW_KEY, PENDING_KEY]) {
    const list = await getStore<MemoryEntry[]>(key, []);
    const next = list.filter((m) => {
      const hay = `${m.content} ${m.source} ${m.sourceTitle || ''}`.toLowerCase();
      const matched = qTokens.every((t) => hay.includes(t));
      if (matched) removed++;
      return !matched;
    });
    if (next.length !== list.length) await setStore(key, next);
  }
  return removed;
}

export async function correctMemory(targetQuery: string, correctedContent: string): Promise<MemoryEntry | null> {
  if (hasPromptInjection(correctedContent) || containsSensitiveData(correctedContent)) return null;
  const qTokens = extractKeywords(targetQuery);
  if (!qTokens.length) return null;

  for (const key of [PREF_KEY, KNOW_KEY]) {
    const list = await getStore<MemoryEntry[]>(key, []);
    const idx = list.findIndex((m) => qTokens.every((t) => m.content.toLowerCase().includes(t)));
    if (idx >= 0) {
      list[idx] = {
        ...list[idx],
        content: correctedContent.trim().slice(0, 600),
        keywords: extractKeywords(correctedContent),
        trust: 'user_verified',
        updatedAt: Date.now(),
        approved: true,
      };
      await setStore(key, list);
      return list[idx];
    }
  }
  return null;
}

// ── RAG Retrieval (Recency + Source Trust Weighted) ──

const TRUST_WEIGHT: Record<MemoryTrust, number> = {
  user_verified: 1.45,
  trusted_source: 1.25,
  web_browsing: 1.0,
  chat_proposed: 0.7,
};

export interface RetrievedMemory {
  entry: MemoryEntry;
  score: number;
  isOutdated: boolean;
  provenanceLabel: string;
}

export async function retrieveRelevantMemory(query: string, limit = 5): Promise<RetrievedMemory[]> {
  const qTokens = extractKeywords(query);
  const { preferences, knowledge } = await getAllMemories();
  const now = Date.now();
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;

  const scored: RetrievedMemory[] = [];
  const all = [...preferences, ...knowledge];

  for (const entry of all) {
    if (hasPromptInjection(entry.content)) continue;

    // Preferences always get a baseline relevance boost when user asks personal/workflow questions
    const overlap = qTokens.reduce((acc, t) => {
      if (entry.keywords.includes(t)) return acc + 2;
      if (entry.content.toLowerCase().includes(t)) return acc + 1;
      return acc;
    }, 0);

    const isPersonalPref = entry.category === 'preference' && entry.approved;
    if (overlap === 0 && !isPersonalPref) continue;

    const ageDays = Math.max(0, (now - entry.updatedAt) / (1000 * 60 * 60 * 24));
    const recencyFactor = 1 / (1 + ageDays * 0.04); // Newer facts rank higher
    const trustFactor = TRUST_WEIGHT[entry.trust] ?? 1.0;
    const baseScore = overlap > 0 ? overlap : 0.4;
    const score = baseScore * recencyFactor * trustFactor;

    const dateStr = new Date(entry.updatedAt).toISOString().slice(0, 10);
    const sourceTag = entry.source === 'chat' ? 'USER MEMORY' : `BROWSING (${entry.sourceTitle || entry.source})`;
    const isOutdated = now - entry.updatedAt > thirtyDaysMs;
    const outdatedTag = isOutdated ? ' · OUTDATED >30d' : '';

    scored.push({
      entry,
      score,
      isOutdated,
      provenanceLabel: `[${entry.category.toUpperCase()} · ${sourceTag} · ${entry.trust} · ${dateStr}${outdatedTag}]`,
    });
  }

  return scored.sort((a, b) => b.score - a.score).slice(0, limit);
}

// ── Self-Improving Research Retention & Stale Pruning ──

export async function saveVerifiedResearchNotes(
  query: string,
  sources: { title: string; url: string; reliability: 'high' | 'standard'; publishedDate?: string; excerpt: string }[],
): Promise<number> {
  if (!sources.length) return 0;
  const list = await getStore<MemoryEntry[]>(KNOW_KEY, []);
  const now = Date.now();
  let savedCount = 0;

  for (const src of sources.slice(0, 3)) {
    if (!src.url || containsSensitiveData(src.excerpt, src.url) || hasPromptInjection(src.excerpt)) continue;
    const dateTag = src.publishedDate || new Date(now).toISOString().slice(0, 10);
    const summary = `[Research: ${query.slice(0, 60)} | Date: ${dateTag}] ${src.title}: ${src.excerpt.slice(0, 220)}`;
    const trust: MemoryTrust = src.reliability === 'high' ? 'trusted_source' : 'web_browsing';

    const idx = list.findIndex((m) => m.source === src.url);
    const entry: MemoryEntry = {
      id: idx >= 0 ? list[idx].id : crypto.randomUUID(),
      category: 'knowledge',
      content: summary,
      keywords: extractKeywords(`${query} ${src.title} ${src.excerpt}`),
      source: src.url,
      sourceTitle: src.title,
      trust,
      createdAt: idx >= 0 ? list[idx].createdAt : now,
      updatedAt: now,
      approved: true,
    };

    if (idx >= 0) list[idx] = entry;
    else list.unshift(entry);
    savedCount++;
  }

  await setStore(KNOW_KEY, list.slice(0, 250));
  return savedCount;
}

export async function pruneStaleAndConflictingMemory(): Promise<number> {
  const list = await getStore<MemoryEntry[]>(KNOW_KEY, []);
  if (!list.length) return 0;
  const cutoff = Date.now() - 45 * 24 * 60 * 60 * 1000;
  const seenSources = new Set<string>();
  const kept: MemoryEntry[] = [];
  let removed = 0;

  // Keep newest entry per source URL and drop stale non-user entries >45 days
  const sorted = [...list].sort((a, b) => b.updatedAt - a.updatedAt);
  for (const item of sorted) {
    const srcKey = item.source.toLowerCase();
    if (seenSources.has(srcKey) || (item.trust !== 'user_verified' && item.updatedAt < cutoff)) {
      removed++;
      continue;
    }
    seenSources.add(srcKey);
    kept.push(item);
  }

  if (removed > 0) await setStore(KNOW_KEY, kept);
  return removed;
}

export async function clearAllMemories(): Promise<void> {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.remove([PREF_KEY, KNOW_KEY, PENDING_KEY]);
  } else {
    [PREF_KEY, KNOW_KEY, PENDING_KEY].forEach((k) => localStorage.removeItem(k));
  }
}
