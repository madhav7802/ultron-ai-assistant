import type { ScreenAction, ScreenObservation, ScreenRemark } from '../types/ultron';
import { containsSensitiveData, hasPromptInjection } from './memoryService';
import { isIncognitoContext, isTrackingBlocked, stripUrlQuery } from './privacyService';

const MONITOR_KEY = 'ultron_live_monitor_enabled';
const PROACTIVE_RESEARCH_KEY = 'ultron_proactive_research_enabled';
const MONITOR_ALL_SITES_KEY = 'ultron_monitor_all_non_private';
const AUTHORIZED_DOMAINS_KEY = 'ultron_authorized_domains';

const PRIVATE_CONTAINER_SELECTOR = '[type="password"], [autocomplete*="cc-"], [autocomplete="current-password"], [autocomplete="new-password"], [role="textbox"], [contenteditable="true"], textarea, input';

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

export async function getLiveMonitorEnabled(): Promise<boolean> {
  if (await isTrackingBlocked()) return false;
  return getStore<boolean>(MONITOR_KEY, true);
}

export async function setLiveMonitorEnabled(enabled: boolean): Promise<boolean> {
  await setStore(MONITOR_KEY, enabled);
  if (!enabled) {
    await setStore(PROACTIVE_RESEARCH_KEY, false);
  }
  return enabled;
}

export async function getProactiveResearchEnabled(): Promise<boolean> {
  return getStore<boolean>(PROACTIVE_RESEARCH_KEY, false);
}

export async function setProactiveResearchEnabled(enabled: boolean): Promise<boolean> {
  await setStore(PROACTIVE_RESEARCH_KEY, enabled);
  if (enabled) {
    await setStore(MONITOR_KEY, true);
  }
  return enabled;
}

export async function getMonitorAllSites(): Promise<boolean> {
  return getStore<boolean>(MONITOR_ALL_SITES_KEY, true);
}

export async function setMonitorAllSites(allowAll: boolean): Promise<boolean> {
  await setStore(MONITOR_ALL_SITES_KEY, allowAll);
  return allowAll;
}

export async function getAuthorizedDomains(): Promise<string[]> {
  return getStore<string[]>(AUTHORIZED_DOMAINS_KEY, []);
}

function normalizeDomain(urlOrHost: string): string {
  try {
    const host = urlOrHost.includes('://') ? new URL(urlOrHost).hostname : urlOrHost;
    return host.replace(/^www\./, '').toLowerCase().trim();
  } catch {
    return '';
  }
}

export async function authorizeDomain(urlOrHost: string): Promise<string[]> {
  const domain = normalizeDomain(urlOrHost);
  if (!domain || containsSensitiveData('', `https://${domain}`)) return getAuthorizedDomains();
  const list = await getAuthorizedDomains();
  if (!list.includes(domain)) {
    const next = [domain, ...list].slice(0, 40);
    await setStore(AUTHORIZED_DOMAINS_KEY, next);
    return next;
  }
  return list;
}

export async function revokeDomain(domain: string): Promise<string[]> {
  const target = normalizeDomain(domain);
  const list = await getAuthorizedDomains();
  const next = list.filter((d) => d !== target);
  await setStore(AUTHORIZED_DOMAINS_KEY, next);
  return next;
}

export async function isUrlAuthorizedForMonitoring(url: string): Promise<boolean> {
  if (await isTrackingBlocked()) return false;
  if (!url || !url.startsWith('http')) return false;
  if (containsSensitiveData('', url)) return false;
  const domain = normalizeDomain(url);
  if (!domain) return false;
  const allowAll = await getMonitorAllSites();
  if (allowAll) return true;
  const allowed = await getAuthorizedDomains();
  return allowed.some((d) => domain === d || domain.endsWith(`.${d}`));
}

// Gather only safe visible viewport context (never passwords, payment fields, or auth pages)
export function captureVisibleScreenContext(
  doc: Document,
  trigger: ScreenObservation['trigger'],
  errorCount = 0,
): ScreenObservation | null {
  if (typeof window === 'undefined' || isIncognitoContext()) return null;
  const rawUrl = window.location.href;
  if (!rawUrl || !rawUrl.startsWith('http')) return null;
  if (containsSensitiveData('', rawUrl)) return null;
  const url = stripUrlQuery(rawUrl);
  if (!url) return null;

  const title = (doc.title || '').trim().slice(0, 120);
  let domain = '';
  try { domain = new URL(url).hostname.replace(/^www\./, ''); } catch {}

  const sel = window.getSelection();
  const selEl = sel?.anchorNode instanceof Element ? sel.anchorNode : sel?.anchorNode?.parentElement;
  const rawSelected = selEl?.closest(PRIVATE_CONTAINER_SELECTOR) ? '' : (sel?.toString() || '').trim().slice(0, 400);
  const selectedText = rawSelected;
  if (containsSensitiveData(selectedText) || hasPromptInjection(selectedText)) return null;

  // Read headings and paragraphs currently visible near the viewport
  const vh = window.innerHeight || 800;
  const headings: string[] = [];
  const snippets: string[] = [];

  doc.querySelectorAll('h1, h2, h3, h4, [role="heading"], #video-title').forEach((el) => {
    if (headings.length >= 4) return;
    if (el.closest(PRIVATE_CONTAINER_SELECTOR) || el.closest('ultron-ai-assistant, #ultron-shadow-root')) return;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && r.bottom >= -120 && r.top <= vh + 120) {
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (t.length >= 4 && !headings.includes(t.slice(0, 90)) && !containsSensitiveData(t) && !hasPromptInjection(t)) {
        headings.push(t.slice(0, 90));
      }
    }
  });

  doc.querySelectorAll('p, article, li, pre, code, main section, [role="main"] p, [data-testid="tweetText"], [role="listitem"]').forEach((el) => {
    if (snippets.join(' ').length > 1000) return;
    if (el.closest(PRIVATE_CONTAINER_SELECTOR) || el.closest('ultron-ai-assistant, #ultron-shadow-root')) return;
    const r = el.getBoundingClientRect();
    if (r.height > 0 && r.bottom >= 0 && r.top <= vh) {
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (t.length >= 25 && !containsSensitiveData(t) && !hasPromptInjection(t)) {
        snippets.push(t.slice(0, 260));
      }
    }
  });

  // SPA fallback: capture visible text on div/span-heavy web apps (e.g. YouTube, Google Search, React dashboards)
  if (snippets.length === 0) {
    const mainRoot = (doc.querySelector('main, [role="main"], #main, #content, #app, #root') || doc.body) as HTMLElement | null;
    if (mainRoot && !mainRoot.closest(PRIVATE_CONTAINER_SELECTOR)) {
      const rawBody = (mainRoot.innerText || mainRoot.textContent || '').replace(/\s+/g, ' ').trim();
      if (rawBody.length >= 20 && !containsSensitiveData(rawBody) && !hasPromptInjection(rawBody)) {
        snippets.push(rawBody.slice(0, 750));
      }
    }
  }

  const codeLanguages: string[] = [];
  doc.querySelectorAll('pre code, pre').forEach((el) => {
    if (codeLanguages.length >= 3) return;
    const cls = el.className || '';
    const lang = cls.match(/language-(\w+)/)?.[1];
    if (lang && !codeLanguages.includes(lang)) codeLanguages.push(lang);
  });

  const visibleText = snippets.join(' ').slice(0, 1100);
  if (!visibleText && !selectedText && !title && errorCount === 0) return null;

  const signature = `${url}|${trigger}|${headings[0] || ''}|${selectedText.slice(0, 50)}|${visibleText.slice(0, 90)}|e:${errorCount}`;
  return {
    url,
    domain,
    title,
    visibleText,
    selectedText,
    headings,
    codeLanguages,
    errorCount,
    trigger,
    signature,
  };
}

function buildSuggestedActions(obs: ScreenObservation): ScreenAction[] {
  const topic = (obs.headings[0] || obs.title || obs.domain || 'this topic').slice(0, 75);
  if (obs.trigger === 'error' || obs.errorCount > 0) {
    return [
      { id: 'diag', label: 'Diagnose & Fix', kind: 'chat_prompt', payload: `Debug ${obs.domain} and explain how to fix the ${obs.errorCount || 1} runtime error(s).` },
      { id: 'search-fix', label: 'Search Fix', kind: 'web_search', payload: `${obs.codeLanguages[0] || ''} ${topic} error fix`.trim() },
      { id: 'task-err', label: 'Add Fix Task', kind: 'add_task', payload: `Fix console error on ${obs.domain}` },
    ];
  }
  if (obs.selectedText.length >= 16) {
    const cleanSel = obs.selectedText.slice(0, 280).replace(/\s+/g, ' ');
    return [
      { id: 'explain-sel', label: 'Explain This', kind: 'chat_prompt', payload: `Explain and break down this highlighted snippet from ${obs.domain}:\n> ${cleanSel}` },
      { id: 'verify-sel', label: 'Check Online', kind: 'web_search', payload: cleanSel.slice(0, 80) },
      { id: 'task-sel', label: 'Save Task', kind: 'add_task', payload: `Review: ${cleanSel.slice(0, 55)}` },
    ];
  }
  if (obs.codeLanguages.length > 0) {
    return [
      { id: 'audit-code', label: 'Audit Code', kind: 'chat_prompt', payload: `Extract and audit the ${obs.codeLanguages.join('/')} code on this page for bugs or optimizations.` },
      { id: 'explain-page', label: 'Explain Snippet', kind: 'chat_prompt', payload: `Explain how the ${obs.codeLanguages[0]} code on "${topic}" works.` },
      { id: 'task-code', label: 'Save Task', kind: 'add_task', payload: `Review ${obs.codeLanguages[0]} code on ${obs.domain}` },
    ];
  }
  return [
    { id: 'summarize', label: 'Summarize Page', kind: 'chat_prompt', payload: `Summarize "${topic}" from this page with key takeaways.` },
    { id: 'search-topic', label: 'Research Topic', kind: 'web_search', payload: topic },
    { id: 'task-read', label: 'Save Task', kind: 'add_task', payload: `Follow up: ${topic.slice(0, 55)}` },
  ];
}

function buildFallbackRemark(obs: ScreenObservation): ScreenRemark {
  let category: ScreenRemark['category'] = 'observation';
  let message = '';

  if (obs.trigger === 'error' || obs.errorCount > 0) {
    category = 'error';
    message = `Detected ${obs.errorCount || 1} runtime error(s) on ${obs.domain}. Want me to diagnose them or search for a fix?`;
  } else if (obs.selectedText.length >= 16) {
    category = 'selection';
    const preview = obs.selectedText.slice(0, 65).replace(/\s+/g, ' ');
    message = `Reading your selection: "${preview}...". Should I break this down, verify it online, or save a task?`;
  } else if (obs.codeLanguages.length > 0) {
    category = 'code';
    message = `Spotted ${obs.codeLanguages.join('/')} code on ${obs.domain}. Shall I audit it for issues or explain it?`;
  } else if (obs.headings.length > 0) {
    message = `Still with you on "${obs.headings[0].slice(0, 65)}". Want a fast summary, web research, or a task reminder?`;
  } else if (obs.trigger === 'checkin') {
    message = `Checking in on ${obs.domain}. Need a summary of this page or a quick lookup while you work?`;
  } else {
    message = `Monitoring ${obs.domain}${obs.title ? ` — "${obs.title.slice(0, 55)}"` : ''}. Ready to summarize or look anything up if you want.`;
  }

  return {
    id: crypto.randomUUID(),
    message,
    category,
    domain: obs.domain,
    sourceUrl: obs.url,
    actions: buildSuggestedActions(obs),
    createdAt: Date.now(),
  };
}

export async function generateScreenRemark(obs: ScreenObservation): Promise<ScreenRemark> {
  const baseActions = buildSuggestedActions(obs);
  // Query local Ollama through background worker with a tight 3.5s budget so pop-ups always appear promptly across every site
  if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
    try {
      const res = await Promise.race([
        chrome.runtime.sendMessage({ type: 'ULTRON_SCREEN_REMARK', screen: obs }) as Promise<any>,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500)),
      ]);
      const rawText = typeof res?.remark === 'string' ? res.remark : '';
      if (rawText && !hasPromptInjection(rawText)) {
        const category: ScreenRemark['category'] =
          obs.errorCount > 0 ? 'error'
            : obs.selectedText.length >= 16 ? 'selection'
            : obs.codeLanguages.length > 0 ? 'code'
            : 'observation';

        const aiAction: ScreenAction | null = res?.action?.label && res?.action?.payload && !hasPromptInjection(res.action.payload)
          ? {
              id: 'ai-suggested',
              label: String(res.action.label).slice(0, 26),
              kind: res.action.kind === 'web_search' || res.action.kind === 'add_task' ? res.action.kind : 'chat_prompt',
              payload: String(res.action.payload).slice(0, 400),
            }
          : null;

        const actions = aiAction
          ? [aiAction, ...baseActions.filter((a) => a.label.toLowerCase() !== aiAction.label.toLowerCase())].slice(0, 3)
          : baseActions;

        return {
          id: crypto.randomUUID(),
          message: rawText.trim().slice(0, 260),
          category,
          domain: obs.domain,
          sourceUrl: obs.url,
          actions,
          createdAt: Date.now(),
        };
      }
    } catch {}
  }

  return buildFallbackRemark(obs);
}
