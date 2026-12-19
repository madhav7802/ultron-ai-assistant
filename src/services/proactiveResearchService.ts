import type { ProactiveResearchItem, ScreenObservation } from '../types/ultron';
import { containsSensitiveData, hasPromptInjection } from './memoryService';
import {
  getLiveMonitorEnabled,
  getProactiveResearchEnabled,
  isUrlAuthorizedForMonitoring,
} from './screenMonitorService';
import { isTrackingBlocked, stripUrlQuery } from './privacyService';

const VERIFIABLE_SIGNAL_RE = /\b(deprecated|deprecation|end[- ]of[- ]life|eol|cve-\d{4}-\d+|vulnerability|breaking change|migration|rfc\s*\d+|rate limit|manifest v[23]|cors|csp|hydration|memory leak|webgpu|webrtc|livekit|oauth|jwt|sql injection|xss|react\s*\d*|next\.?js|typescript|node\.?js|python|docker|kubernetes|cuda|ollama)\b/i;
const ERROR_SIGNATURE_RE = /(TypeError|ReferenceError|SyntaxError|RangeError|CORS|Access-Control-Allow-Origin|Hydration|401|403|404|429|500|502|503|ECONNREFUSED|ERR_[A-Z_]+)/i;
const AMBIGUOUS_PERSONAL_RE = /\b(my|our|internal|confidential|private|draft|invoice|salary|ticket|jira|localhost|127\.0\.0\.1|192\.168\.)\b|[A-Z]{2,}-\d+/;

interface ResearchIntent {
  action: 'skip' | 'ask_first' | 'search';
  query: string;
  triggerReason: string;
}

const _recentQueries = new Map<string, number>();

export function clearProactiveResearchCache(): void {
  _recentQueries.clear();
}

export function sanitizePublicQuery(raw: string): string {
  const cleaned = raw
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, ' ')
    .replace(/[A-Za-z]:\\[^\s]+|\/(?:Users|home|var|etc|tmp)\/[^\s]+/gi, ' ')
    .replace(/\b[a-f0-9]{16,}\b/gi, ' ')
    .replace(/\b\d{6,}\b/g, ' ')
    .replace(/['"`{}()[\]<>\\|;$]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const words = cleaned
    .split(' ')
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && w.length <= 32)
    .slice(0, 7);

  return words.join(' ');
}

function extractSafeResearchIntent(
  obs: ScreenObservation,
  recentErrorMessages: string[] = [],
): ResearchIntent {
  if (!obs.url || containsSensitiveData('', obs.url)) {
    return { action: 'skip', query: '', triggerReason: 'sensitive_url' };
  }
  if (containsSensitiveData(obs.selectedText) || containsSensitiveData(obs.visibleText)) {
    return { action: 'skip', query: '', triggerReason: 'sensitive_text' };
  }
  if (hasPromptInjection(obs.selectedText) || hasPromptInjection(obs.visibleText)) {
    return { action: 'skip', query: '', triggerReason: 'prompt_injection' };
  }

  // 1. Runtime/console error signal: synthesize a minimal public error query without file paths or URLs
  if ((obs.trigger === 'error' || obs.errorCount > 0) && recentErrorMessages.length > 0) {
    const latestErr = recentErrorMessages[recentErrorMessages.length - 1] || '';
    if (!containsSensitiveData(latestErr)) {
      const errMatch = latestErr.match(ERROR_SIGNATURE_RE)?.[0] || '';
      const langHint = obs.codeLanguages[0] || '';
      const query = sanitizePublicQuery(`${langHint} ${errMatch} ${latestErr.slice(0, 80)}`);
      if (query.split(' ').length >= 2) {
        return {
          action: 'search',
          query,
          triggerReason: `Runtime error detected (${errMatch || 'console'})`,
        };
      }
    }
  }

  // 2. Highlighted selection: check whether a reliable public lookup would genuinely help
  if (obs.trigger === 'selection' && obs.selectedText.length >= 20) {
    if (AMBIGUOUS_PERSONAL_RE.test(obs.selectedText)) {
      const safePreview = sanitizePublicQuery(obs.selectedText);
      return safePreview.split(' ').length >= 2
        ? {
            action: 'ask_first',
            query: safePreview,
            triggerReason: 'Selection may reference local/personal context — confirm external search',
          }
        : { action: 'skip', query: '', triggerReason: 'personal_context' };
    }

    const topicMatch = obs.selectedText.match(VERIFIABLE_SIGNAL_RE);
    const hasQuestionOrClaim = /\b(is|does|when|since|deprecated|version|limit|support|error|why)\b|\?/i.test(obs.selectedText);
    const query = sanitizePublicQuery(`${obs.codeLanguages[0] || ''} ${obs.selectedText.slice(0, 100)}`);

    if (query.split(' ').length < 3 || containsSensitiveData(query)) {
      return { action: 'skip', query: '', triggerReason: 'insufficient_safe_query' };
    }

    if (topicMatch) {
      return {
        action: 'search',
        query,
        triggerReason: `Technical topic highlighted (${topicMatch[0]})`,
      };
    }

    if (hasQuestionOrClaim) {
      return {
        action: 'ask_first',
        query,
        triggerReason: 'Relevant public info might help verify this highlighted text',
      };
    }
  }

  // 3. Initial load with explicit deprecation/advisory notice in visible heading
  if (obs.trigger === 'load' && obs.headings.length > 0) {
    const headingText = obs.headings.join(' ');
    const sig = headingText.match(/\b(deprecated|deprecation|end of life|security advisory|breaking changes|migration guide)\b/i);
    if (sig) {
      const query = sanitizePublicQuery(`${obs.codeLanguages[0] || ''} ${obs.headings[0]}`);
      if (query.split(' ').length >= 3 && !containsSensitiveData(query)) {
        return {
          action: 'ask_first',
          query,
          triggerReason: `Documentation notice (${sig[0]}) detected`,
        };
      }
    }
  }

  // Never browse just to fill silence
  return { action: 'skip', query: '', triggerReason: 'no_clear_research_need' };
}

export async function performProactiveResearchCheck(
  obs: ScreenObservation,
  recentErrorMessages: string[] = [],
): Promise<ProactiveResearchItem | null> {
  if (await isTrackingBlocked()) return null;
  if (!(await getLiveMonitorEnabled()) || !(await getProactiveResearchEnabled())) return null;
  if (!(await isUrlAuthorizedForMonitoring(obs.url))) return null;

  const intent = extractSafeResearchIntent(obs, recentErrorMessages);
  if (intent.action === 'skip' || !intent.query) return null;

  const dedupKey = `${obs.domain}|${intent.query.toLowerCase()}`;
  const lastAt = _recentQueries.get(dedupKey) || 0;
  if (Date.now() - lastAt < 10 * 60_000) return null;
  _recentQueries.set(dedupKey, Date.now());

  if (intent.action === 'ask_first') {
    return {
      id: crypto.randomUUID(),
      status: 'ask_first',
      query: intent.query,
      triggerReason: intent.triggerReason,
      finding: `Search public web sources for "${intent.query}"? Only this generic query is used—page contents and personal details are never sent.`,
      domain: obs.domain,
      createdAt: Date.now(),
    };
  }

  return executeAuthorizedProactiveSearch(intent.query, intent.triggerReason, obs.url, obs.domain);
}

export async function executeAuthorizedProactiveSearch(
  rawQuery: string,
  triggerReason: string,
  sourcePageUrl: string,
  domain: string,
): Promise<ProactiveResearchItem | null> {
  if (await isTrackingBlocked()) return null;
  if (!(await getLiveMonitorEnabled()) || !(await getProactiveResearchEnabled())) return null;
  if (!(await isUrlAuthorizedForMonitoring(sourcePageUrl))) return null;
  const safePageUrl = stripUrlQuery(sourcePageUrl);
  if (!safePageUrl) return null;

  const cleanQuery = sanitizePublicQuery(rawQuery);
  if (!cleanQuery || containsSensitiveData(cleanQuery)) return null;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      id: crypto.randomUUID(),
      status: 'unavailable',
      query: cleanQuery,
      triggerReason,
      finding: 'Online browsing is unavailable right now (offline), so this topic could not be verified.',
      unverifiedNote: 'No search results fetched.',
      domain,
      createdAt: Date.now(),
    };
  }

  if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
    try {
      const res = await chrome.runtime.sendMessage({
        type: 'ULTRON_PROACTIVE_RESEARCH',
        query: cleanQuery,
        triggerReason,
        sourcePageUrl: safePageUrl,
        domain,
      });
      if (res?.item) return res.item as ProactiveResearchItem;
    } catch {}
  }

  return null;
}
