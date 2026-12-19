import { sanitizeHttpUrl } from './securityService';

export const PRIVACY_MODE_KEY = 'ultron_strict_privacy_mode';
let _eraseGeneration = 0;

export function getEraseGeneration(): number {
  return _eraseGeneration;
}

const ALL_USER_STORAGE_KEYS = [
  // Collected pages, errors & failed network logs
  'ultron_pages',
  'ultron_stats',
  'ultron_errors',
  'ultron_failed_requests',
  // Behavioral tracker history
  'ultron_tracker_searches',
  'ultron_tracker_pages',
  'ultron_tracker_queries',
  'ultron_tracker_interactions',
  // Approved & pending RAG memory
  'ultron_memory_preferences',
  'ultron_memory_knowledge',
  'ultron_memory_pending',
  // Learned user personality profile & evolution
  'ultron_personality_profile',
  'ultron_personality_history',
  'ultron_blend_mode',
  'ultron_evolution_lessons',
  // Coach, reported items & authorized domain allowlists & agent logs
  'ultron_coach_state',
  'ultron_coach_settings',
  'ultron_coach_reported',
  'ultron_authorized_domains',
  'ultron_agent_last_report',
];

export function isIncognitoContext(): boolean {
  try {
    return typeof chrome !== 'undefined' && Boolean((chrome.extension as { inIncognitoContext?: boolean } | undefined)?.inIncognitoContext);
  } catch {
    return false;
  }
}

export async function getPrivacyModeEnabled(): Promise<boolean> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const res = await chrome.storage.local.get(PRIVACY_MODE_KEY);
      return Boolean(res?.[PRIVACY_MODE_KEY]);
    }
    return localStorage.getItem(PRIVACY_MODE_KEY) === 'true';
  } catch {
    return false;
  }
}

export async function setPrivacyModeEnabled(enabled: boolean): Promise<boolean> {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.set({ [PRIVACY_MODE_KEY]: enabled });
  } else {
    localStorage.setItem(PRIVACY_MODE_KEY, enabled ? 'true' : 'false');
  }
  return enabled;
}

export async function isTrackingBlocked(): Promise<boolean> {
  if (isIncognitoContext()) return true;
  return getPrivacyModeEnabled();
}

/**
 * Normalizes an HTTP(S) URL for telemetry/storage by removing query parameters and hash fragments
 * so session tokens, OAuth codes, email params, and tracking IDs are never persisted.
 */
export function stripUrlQuery(rawUrl: string): string {
  const safe = sanitizeHttpUrl(rawUrl);
  if (!safe) return '';
  try {
    const parsed = new URL(safe);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return '';
  }
}

export async function eraseAllUserPrivacyData(): Promise<{ clearedAt: number }> {
  _eraseGeneration++;
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.remove(ALL_USER_STORAGE_KEYS);
    }
  } catch {}
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.session) {
      await chrome.storage.session.remove(['ultron_chat_session']);
    }
  } catch {}
  try {
    ALL_USER_STORAGE_KEYS.forEach((key) => localStorage.removeItem(key));
    localStorage.removeItem('ultron_chat_session');
  } catch {}
  try {
    sessionStorage.removeItem('ultron_chat_session');
  } catch {}
  return { clearedAt: Date.now() };
}
