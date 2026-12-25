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
  codeBlocks?: CodeBlock[];
}

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  source: 'duckduckgo' | 'wikipedia' | 'cached' | 'scrapingbee' | 'news' | 'hackernews' | 'github' | 'stackoverflow' | 'arxiv' | 'weather' | 'webpage';
  publishedDate?: string;
  reliability?: 'high' | 'standard';
}

export interface PageSearchResult {
  page: PageData;
  score: number;
  matchedSnippet: string;
  matchedFields: string[];
}

export interface CollectionStats {
  totalPages: number;
  totalLinks: number;
  totalHeadings: number;
  totalStructured: number;
  lastCollectedAt: number | null;
  domains: Record<string, number>;
  recentPages: { url: string; title: string; collectedAt: number }[];
}

export interface UltronMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  dataSources?: { url: string; title: string }[];
  searchResults?: SearchResult[];
  agentConfirmation?: {
    goal: string;
    action: BrowserAgentAction;
    reason: string;
    targetLabel: string;
    resolved?: 'confirmed' | 'cancelled';
  };
}

export interface ConsoleError {
  type: 'error' | 'warn' | 'unhandledRejection';
  message: string;
  source?: string;
  line?: number;
  col?: number;
  stack?: string;
  timestamp: number;
}

export interface CodeBlock {
  language: string;
  code: string;
  lineCount: number;
  source: 'pre' | 'code' | 'github' | 'stackoverflow' | 'inline';
  elementLabel?: string;
}

export interface DebugReport {
  url: string;
  errors: ConsoleError[];
  failedRequests: { url: string; status?: number; type: string; timestamp: number }[];
  collectedAt: number;
}

export interface UltronTask {
  id: string;
  title: string;
  completed: boolean;
  priority: 'low' | 'medium' | 'high';
  createdAt: number;
}

export interface OllamaModel {
  name: string;
  modified_at: string;
  size: number;
  parameter_size?: string;
  quantization_level?: string;
}

export type OllamaStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface OllamaConfig {
  enabled: boolean;
  baseUrl: string;
  model: string;
  temperature: number;
  systemPrompt: string;
}

export type FactVerdict = 'supported' | 'refuted' | 'unverifiable' | 'mixed' | 'partial';

export interface Evidence {
  claim: string;
  verdict: FactVerdict;
  confidence: number;
  sources: { url: string; title: string; snippet: string }[];
  reasoning: string;
}

export interface FactCheckResult {
  verdict: FactVerdict;
  confidence: number;
  summary: string;
  evidences: Evidence[];
  partialCompleteness?: number;
  suggestedCompletion?: string;
}

export interface PredictedQuery {
  query: string;
  reason: string;
  probability: number;
  category: 'continuation' | 'deep-dive' | 'related' | 'contradiction' | 'action';
}

export interface PredictionResult {
  predictions: PredictedQuery[];
  userProfile: string;
  contextSummary: string;
  confidence: number;
}

export interface UserBehaviorTraits {
  technicalLevel: number;
  verbosity: number;
  formality: number;
  emotional: number;
  curiosity: number;
  patience: number;
}

export interface PersonalityPreset {
  name: string;
  badge: string;
  tagline: string;
  description: string;
  tone: string;
  greeting: string;
  systemStyle: string;
  behaviorGuidelines: string[];
}

export interface PersonalityProfile {
  traits: UserBehaviorTraits;
  sampleSize: number;
  detectedInterests: string[];
  activePreset: string;
  lastUpdated: number;
  sessionCount: number;
  userPersona?: string;
  techStack?: string[];
  recentTopics?: string[];
  recentActivitySummary?: string;
}

export interface InteractionRecord {
  queryLength: number;
  containsCode: boolean;
  containsQuestion: boolean;
  complexityScore: number;
  sentimentScore: number;
  timestamp: number;
  domains: string[];
}

export type MemoryCategory = 'preference' | 'knowledge';
export type MemoryTrust = 'user_verified' | 'trusted_source' | 'web_browsing' | 'chat_proposed';

export interface MemoryEntry {
  id: string;
  category: MemoryCategory;
  content: string;
  keywords: string[];
  source: string;
  sourceTitle?: string;
  trust: MemoryTrust;
  createdAt: number;
  updatedAt: number;
  approved: boolean;
}

export type CoachScope = 'selection' | 'current_tab';

export interface CoachSettings {
  enabled: boolean;
  scope: CoachScope;
}

export interface CoachSnapshot {
  url: string;
  title: string;
  selectedText: string;
  visibleText: string;
  links: { text: string; href: string }[];
  warnings: string[];
  formSummary: { label: string; valuePreview: string }[];
  actionButtons: string[];
}

export interface CoachSuggestion {
  id: string;
  severity: 'risk' | 'warning' | 'contradiction';
  headline: string;
  evidence: string;
  whyItMatters: string;
  nextStep: string;
  uncertain: boolean;
  requiresConfirmation?: string;
  sourceUrl: string;
  createdAt: number;
}

export interface ScreenObservation {
  url: string;
  domain: string;
  title: string;
  visibleText: string;
  selectedText: string;
  headings: string[];
  codeLanguages: string[];
  errorCount: number;
  trigger: 'load' | 'scroll' | 'selection' | 'error' | 'checkin';
  signature: string;
}

export interface ScreenAction {
  id: string;
  label: string;
  kind: 'chat_prompt' | 'web_search' | 'add_task';
  payload: string;
}

export interface ScreenRemark {
  id: string;
  message: string;
  category: 'observation' | 'code' | 'error' | 'selection';
  domain: string;
  sourceUrl: string;
  actions?: ScreenAction[];
  createdAt: number;
}

export interface ProactiveResearchItem {
  id: string;
  status: 'finding' | 'ask_first' | 'unavailable';
  query: string;
  triggerReason: string;
  finding: string;
  sourceTitle?: string;
  sourceUrl?: string;
  reliability?: 'high' | 'standard';
  unverifiedNote?: string;
  domain: string;
  createdAt: number;
}

export interface BrowserElementRef {
  refId: string;
  tag: string;
  label: string;
  type?: string;
  role?: string;
  href?: string;
  value?: string;
  checked?: boolean;
  inDialog?: boolean;
  sensitive?: boolean;
}

export interface BrowserTabSummary {
  id: number;
  title: string;
  url: string;
  active: boolean;
}

export interface BrowserPageState {
  tabId: number;
  url: string;
  title: string;
  scrollY: number;
  maxScrollY: number;
  textExcerpt: string;
  elements: BrowserElementRef[];
  openTabs: BrowserTabSummary[];
}

export type BrowserAgentAction =
  | { type: 'open_url'; url: string; newTab?: boolean }
  | { type: 'new_tab'; url?: string }
  | { type: 'close_tab'; tabId?: number }
  | { type: 'switch_tab'; tabId?: number; query?: string }
  | { type: 'click'; refId: string }
  | { type: 'type'; refId: string; text: string; clear?: boolean; submit?: boolean }
  | { type: 'select_option'; refId: string; value: string }
  | { type: 'press_key'; key: 'Enter' | 'Escape' | 'Tab' | 'ArrowDown' | 'ArrowUp' | 'Backspace' | 'Space'; refId?: string }
  | { type: 'scroll'; direction: 'down' | 'up' | 'top' | 'bottom' }
  | { type: 'media'; command: 'play' | 'pause' | 'toggle' | 'mute' | 'unmute' }
  | { type: 'reload' }
  | { type: 'wait'; ms?: number }
  | { type: 'go_back' }
  | { type: 'go_forward' }
  | { type: 'done'; summary: string }
  | { type: 'ask_user'; question: string };

export interface BrowserAgentStepLog {
  step: number;
  action: BrowserAgentAction['type'];
  target?: string;
  result: string;
  url: string;
  ok: boolean;
  timestamp: number;
}

export interface BrowserAgentTaskResult {
  ok: boolean;
  stopped?: boolean;
  pausedForConfirmation?: {
    goal: string;
    action: BrowserAgentAction;
    reason: string;
    targetLabel: string;
  };
  summary: string;
  steps: BrowserAgentStepLog[];
  finalUrl?: string;
  finalTitle?: string;
}
