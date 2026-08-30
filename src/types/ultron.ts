/* ------------------------------------------------------------------ */
/*  ULTRON — Shared Types for Data Collection, Search & Knowledge     */
/* ------------------------------------------------------------------ */

/** Raw data extracted from a single web page */
export interface PageData {
  url: string;
  title: string;
  description: string;
  textContent: string;
  headings: { level: number; text: string }[];
  links: { href: string; text: string }[];
  meta: Record<string, string>;
  structuredData: Record<string, unknown>[];
  collectedAt: number;
  favicon?: string;
  ogImage?: string;
}

/** A search result from the web */
export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  source: 'duckduckgo' | 'wikipedia' | 'cached';
}

/** A knowledge entry synthesised from collected data */
export interface KnowledgeEntry {
  id: string;
  topic: string;
  summary: string;
  sources: { url: string; title: string }[];
  confidence: number; // 0-1
  lastUpdated: number;
}

/** Data collection stats */
export interface CollectionStats {
  totalPages: number;
  totalLinks: number;
  totalHeadings: number;
  totalStructured: number;
  lastCollectedAt: number | null;
  domains: Record<string, number>; // domain -> page count
  recentPages: { url: string; title: string; collectedAt: number }[];
}

/** Chat message with optional data context */
export interface UltronMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  dataSources?: { url: string; title: string }[];
  searchResults?: SearchResult[];
}

/** Console error captured from a page */
export interface ConsoleError {
  type: 'error' | 'warn' | 'unhandledRejection';
  message: string;
  source?: string;
  line?: number;
  col?: number;
  stack?: string;
  timestamp: number;
}

/** A code block extracted from a page */
export interface CodeBlock {
  language: string;
  code: string;
  lineCount: number;
  source: 'pre' | 'code' | 'github' | 'stackoverflow' | 'inline';
  elementLabel?: string;
}

/** Debug report for a page */
export interface DebugReport {
  url: string;
  errors: ConsoleError[];
  failedRequests: { url: string; status?: number; type: string; timestamp: number }[];
  collectedAt: number;
}

/** Tasks */
export interface UltronTask {
  id: string;
  text: string;
  done: boolean;
  createdAt: number;
  tags?: string[];
}
