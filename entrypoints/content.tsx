import { defineContentScript, createShadowRootUi } from '#imports';
import ReactDOM from 'react-dom/client';
import App from '../src/App';
import '../src/index.css';
import { extractPageData, savePageData, saveConsoleError, saveFailedRequest, extractCodeBlocks } from '../src/services/dataCollector';
import { extractSafeCoachSnapshot, getCoachSettings } from '../src/services/coachService';
import { captureVisibleScreenContext, generateScreenRemark, getLiveMonitorEnabled, isUrlAuthorizedForMonitoring } from '../src/services/screenMonitorService';
import { performProactiveResearchCheck } from '../src/services/proactiveResearchService';
import { containsSensitiveData } from '../src/services/memoryService';
import { emitUltronEvent, setPendingScreenRemark } from '../src/services/internalBus';
import { isIncognitoContext, isTrackingBlocked, PRIVACY_MODE_KEY, stripUrlQuery } from '../src/services/privacyService';
import type { ScreenObservation } from '../src/types/ultron';

export default defineContentScript({
  matches: ['<all_urls>'],
  cssInjectionMode: 'ui',

  async main(ctx) {
    if (window.location.origin.includes('ultron') || window.location.protocol.startsWith('chrome')) return;
    const incognitoBlocked = isIncognitoContext();
    const currentUrl = window.location.href;
    let intercepting = false;
    let pageErrorCount = 0;
    const recentErrorMessages: string[] = [];

    const logErr = (type: 'error' | 'warn' | 'unhandledRejection', message: string, stack?: string, line?: number, col?: number) => {
      if (incognitoBlocked || intercepting || !message || message.includes('[ULTRON]')) return;
      intercepting = true;
      isTrackingBlocked().then((blocked) => {
        if (blocked) { intercepting = false; return; }
        if (type === 'error' || type === 'unhandledRejection') {
          pageErrorCount++;
          if (!containsSensitiveData(message)) {
            recentErrorMessages.push(message.slice(0, 180));
            if (recentErrorMessages.length > 4) recentErrorMessages.shift();
          }
        }
        isUrlAuthorizedForMonitoring(currentUrl).then((ok) => {
          if (!ok) { intercepting = false; return; }
          saveConsoleError({ type, message: message.slice(0, 500), source: stripUrlQuery(currentUrl) || currentUrl.split('?')[0], line, col, stack, timestamp: Date.now() })
            .finally(() => { intercepting = false; });
        }).catch(() => { intercepting = false; });
        if (type === 'error' || type === 'unhandledRejection') {
          scheduleScreenRemark('error');
        }
      }).catch(() => { intercepting = false; });
    };

    if (!incognitoBlocked) {
      window.addEventListener('error', (e) => logErr('error', e.message || 'Unknown runtime error', e.error?.stack, e.lineno, e.colno));
      window.addEventListener('unhandledrejection', (e) => logErr('unhandledRejection', e.reason instanceof Error ? e.reason.message : String(e.reason), e.reason instanceof Error ? e.reason.stack : undefined));
    }

    const origError = console.error.bind(console), origWarn = console.warn.bind(console);
    if (!incognitoBlocked && !(window as any).__ultron_console_patched) {
      (window as any).__ultron_console_patched = true;
      const fmt = (args: unknown[]) => args.map(a => typeof a === 'string' ? a : a instanceof Error ? a.message : '').join(' ');
      console.error = (...args: unknown[]) => { logErr('error', fmt(args)); origError(...args); };
      console.warn = (...args: unknown[]) => { logErr('warn', fmt(args)); origWarn(...args); };
    }

    const failedUrlSet = new Set<string>();
    if (!incognitoBlocked && 'PerformanceObserver' in window) {
      try {
        const obs = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            const res = entry as PerformanceResourceTiming;
            const status = (res as any).responseStatus as number | undefined;
            if ((status === 0 || (status && status >= 400)) && !containsSensitiveData('', res.name)) {
              const safeUrl = res.name.split('?')[0];
              const key = `${safeUrl}|${status || 0}`;
              if (failedUrlSet.has(key)) continue;
              failedUrlSet.add(key);
              if (failedUrlSet.size > 50) { obs.disconnect(); return; }
              Promise.all([getLiveMonitorEnabled(), isUrlAuthorizedForMonitoring(window.location.href)])
                .then(([live, auth]) => {
                  if (live && auth) void saveFailedRequest({ url: safeUrl, status, type: res.initiatorType });
                })
                .catch(() => {});
            }
          }
        });
        obs.observe({ type: 'resource', buffered: true });
        setTimeout(() => obs.disconnect(), 30_000);
      } catch {}
    }

    let lastCollectedUrl = '';
    const collect = async () => {
      if (incognitoBlocked || (await isTrackingBlocked())) return;
      try {
        if (!(await getLiveMonitorEnabled()) || !(await isUrlAuthorizedForMonitoring(window.location.href))) return;
        const pageData = extractPageData(document);
        if (!pageData.url || pageData.url.startsWith('about:') || containsSensitiveData('', pageData.url)) return;
        const safeUrl = stripUrlQuery(pageData.url);
        if (!safeUrl) return;
        const safePage = { ...pageData, url: safeUrl };
        lastCollectedUrl = pageData.url;
        savePageData(safePage);
        if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
          chrome.runtime.sendMessage({ type: 'ULTRON_SAVE_PAGE', page: safePage }).catch(() => {});
        }
        const codeBlocks = extractCodeBlocks(document);
        console.log(`[ULTRON] Monitored authorized site: ${safePage.title || safeUrl}${codeBlocks.length ? ` (${codeBlocks.length} code blocks)` : ''}`);
      } catch (err) {
        origWarn('[ULTRON] Monitor error:', err);
      }
    };

    if (!incognitoBlocked) {
      if (document.readyState === 'loading') {
        window.addEventListener('DOMContentLoaded', () => setTimeout(() => void collect(), 600), { once: true });
        window.addEventListener('load', () => setTimeout(() => void collect(), 1200), { once: true });
      } else {
        setTimeout(() => void collect(), 300);
        setTimeout(() => void collect(), 1500);
      }

      // Monitor Single Page Application navigation
      const checkNavigation = () => {
        if (window.location.href !== lastCollectedUrl) {
          lastCollectedUrl = window.location.href;
          setTimeout(() => void collect(), 800);
          scheduleScreenRemark('load', 1100);
        }
      };
      window.addEventListener('popstate', checkNavigation);
      window.addEventListener('hashchange', checkNavigation);
      const navInterval = setInterval(checkNavigation, 2500);
      ctx.onInvalidated?.(() => clearInterval(navInterval));
    }

    // ── Live Screen Monitoring, Proactive Research & Corner Remarks ──
    let lastSignature = '';
    let lastRemarkAt = 0;
    let pendingRemarkTimer: ReturnType<typeof setTimeout> | null = null;

    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      chrome.storage.onChanged.addListener((changes) => {
        if (changes.ultron_live_monitor_enabled?.newValue === false || changes[PRIVACY_MODE_KEY]?.newValue === true) {
          if (pendingRemarkTimer) { clearTimeout(pendingRemarkTimer); pendingRemarkTimer = null; }
          emitUltronEvent('ultron-monitoring-paused');
        }
      });
    }

    function isUserTyping(): boolean {
      const el = document.activeElement as HTMLElement | null;
      if (!el) return false;
      const tag = el.tagName?.toLowerCase();
      return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
    }

    function scheduleScreenRemark(trigger: ScreenObservation['trigger'], delayMs = 800) {
      if (incognitoBlocked) return;
      if (pendingRemarkTimer) clearTimeout(pendingRemarkTimer);
      pendingRemarkTimer = setTimeout(async () => {
        pendingRemarkTimer = null;
        if (document.visibilityState !== 'visible') return;
        if (await isTrackingBlocked()) return;
        if (trigger === 'checkin' && isUserTyping()) return;
        if (!(await getLiveMonitorEnabled())) return;
        if (!(await isUrlAuthorizedForMonitoring(window.location.href))) return;

        const now = Date.now();
        const cooldown =
          trigger === 'selection' || trigger === 'error'
            ? 4000
            : trigger === 'scroll'
              ? 9000
              : trigger === 'checkin'
                ? 18000
                : 12000;
        if (now - lastRemarkAt < cooldown) return;

        const obs = captureVisibleScreenContext(document, trigger, pageErrorCount);
        if (!obs) return;
        if (trigger !== 'checkin' && obs.signature === lastSignature) return;

        lastSignature = obs.signature;
        lastRemarkAt = now;
        const [remark, research] = await Promise.all([
          generateScreenRemark(obs),
          performProactiveResearchCheck(obs, recentErrorMessages),
        ]);
        if (!(await getLiveMonitorEnabled()) || !(await isUrlAuthorizedForMonitoring(window.location.href))) return;
        if (research) {
          emitUltronEvent('ultron-proactive-research', research);
        }
        if (remark) {
          setPendingScreenRemark(remark);
          emitUltronEvent('ultron-screen-remark', remark);
        }
      }, delayMs);
    }

    // Mount Shadow DOM overlay on <html> so SPA frameworks replacing <body> cannot drop popups
    const ui = await createShadowRootUi(ctx, {
      name: 'ultron-ai-assistant',
      position: 'overlay',
      anchor: 'html',
      zIndex: 2147483647,
      onMount: (container) => {
        const app = document.createElement('div');
        app.id = 'ultron-shadow-root';
        container.append(app);
        const root = ReactDOM.createRoot(app);
        root.render(<App isOverlay={true} />);
        return root;
      },
      onRemove: (root) => { root?.unmount(); },
    });

    ui.mount();

    if (!incognitoBlocked) {
      scheduleScreenRemark('load', 1200);

      // Re-trigger initial remark when switching to a tab originally loaded in the background
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && !lastSignature) {
          scheduleScreenRemark('load', 700);
        }
      });

      const checkinInterval = setInterval(() => {
        if (document.visibilityState === 'visible') {
          scheduleScreenRemark('checkin', 250);
        }
      }, 18000);
      ctx.onInvalidated?.(() => clearInterval(checkinInterval));

      let lastScrollY = window.scrollY;
      window.addEventListener('scroll', () => {
        if (Math.abs(window.scrollY - lastScrollY) > 300) {
          lastScrollY = window.scrollY;
          scheduleScreenRemark('scroll', 900);
        }
      }, { passive: true });
    }

    // Respond to explicit Coach snapshot requests from popup (current tab or selection only)
    if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
      chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
        if (sender?.id && chrome.runtime?.id && sender.id !== chrome.runtime.id) return undefined;
        if (msg?.type === 'ULTRON_COACH_SNAPSHOT') {
          if (incognitoBlocked) {
            sendResponse({ snapshot: null });
            return false;
          }
          Promise.all([
            isUrlAuthorizedForMonitoring(window.location.href),
            getCoachSettings(),
          ]).then(([authorized, cs]) => {
            if (!authorized && !cs.enabled) {
              sendResponse({ snapshot: null });
              return;
            }
            const snapshot = extractSafeCoachSnapshot(document, msg.scope || 'current_tab');
            sendResponse({ snapshot });
          }).catch(() => sendResponse({ snapshot: null }));
          return true;
        }
        return undefined;
      });
    }

    // Opt-in real-time selection check (Coach + Live Screen Remark + Proactive Research)
    if (!incognitoBlocked) {
      document.addEventListener('mouseup', async () => {
        if (await isTrackingBlocked()) return;
        const sel = window.getSelection()?.toString().trim() || '';
        if (sel.length < 15) return;

        const settings = await getCoachSettings();
        if (settings.enabled && (await isUrlAuthorizedForMonitoring(window.location.href))) {
          const snapshot = extractSafeCoachSnapshot(document, settings.scope);
          emitUltronEvent('ultron-coach-check', snapshot);
        }
        scheduleScreenRemark('selection', 400);
      });
    }
  },
});
