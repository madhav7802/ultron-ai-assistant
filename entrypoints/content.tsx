import { defineContentScript, createShadowRootUi } from '#imports';
import ReactDOM from 'react-dom/client';
import App from '../src/App';
import { extractPageData, savePageData, saveConsoleError, saveFailedRequest, extractCodeBlocks } from '../src/services/dataCollector';
import type { ConsoleError } from '../src/types/ultron';

export default defineContentScript({
  matches: ['<all_urls>'],
  cssInjectionMode: 'ui',

  async main(ctx) {
    // Don't inject into ULTRON's own pages
    if (window.location.origin.includes('ultron')) return;

    const currentUrl = window.location.href;

    // ── Error interception (guarded against infinite loops) ─────

    // Guard flag — prevent saveConsoleError → console → saveConsoleError loop
    let intercepting = false;

    // Catch uncaught JS errors
    window.addEventListener('error', (e: ErrorEvent) => {
      if (intercepting) return;
      const err: ConsoleError = {
        type: 'error',
        message: e.message || 'Unknown runtime error',
        source: e.filename || currentUrl,
        line: e.lineno,
        col: e.colno,
        stack: e.error?.stack,
        timestamp: Date.now(),
      };
      intercepting = true;
      saveConsoleError(err).finally(() => { intercepting = false; });
    });

    // Catch unhandled promise rejections
    window.addEventListener('unhandledrejection', (e: PromiseRejectionEvent) => {
      if (intercepting) return;
      const msg = e.reason instanceof Error ? e.reason.message : String(e.reason);
      const err: ConsoleError = {
        type: 'unhandledRejection',
        message: msg,
        source: currentUrl,
        stack: e.reason instanceof Error ? e.reason.stack : undefined,
        timestamp: Date.now(),
      };
      intercepting = true;
      saveConsoleError(err).finally(() => { intercepting = false; });
    });

    // Monkey-patch console.error / console.warn (guarded)
    const origError = console.error.bind(console);
    const origWarn = console.warn.bind(console);

    // Dedupe window — prevent duplicate patches on SPA navigation
    if (!(window as any).__ultron_console_patched) {
      (window as any).__ultron_console_patched = true;

      console.error = (...args: unknown[]) => {
        // Skip ULTRON's own logs to prevent loops
        const msg = args.map((a) =>
          typeof a === 'string' ? a : a instanceof Error ? a.message : ''
        ).join(' ');
        if (!intercepting && !msg.includes('[ULTRON]')) {
          intercepting = true;
          saveConsoleError({
            type: 'error',
            message: msg.slice(0, 500),
            source: currentUrl,
            timestamp: Date.now(),
          }).finally(() => { intercepting = false; });
        }
        origError(...args);
      };

      console.warn = (...args: unknown[]) => {
        const msg = args.map((a) =>
          typeof a === 'string' ? a : a instanceof Error ? a.message : ''
        ).join(' ');
        if (!intercepting && !msg.includes('[ULTRON]')) {
          intercepting = true;
          saveConsoleError({
            type: 'warn',
            message: msg.slice(0, 500),
            source: currentUrl,
            timestamp: Date.now(),
          }).finally(() => { intercepting = false; });
        }
        origWarn(...args);
      };
    }

    // ── Observe failed network requests (deduplicated) ──────────

    const failedUrlSet = new Set<string>();

    if ('PerformanceObserver' in window) {
      try {
        const observer = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            const res = entry as PerformanceResourceTiming;
            const status = (res as any).responseStatus as number | undefined;

            if (status === 0 || (status && status >= 400)) {
              // Deduplicate by URL+status within this page load
              const key = `${res.name}|${status || 0}`;
              if (failedUrlSet.has(key)) continue;
              failedUrlSet.add(key);

              // Limit total captured per page
              if (failedUrlSet.size > 50) {
                observer.disconnect();
                return;
              }

              saveFailedRequest({
                url: res.name,
                status,
                type: res.initiatorType,
              });
            }
          }
        });
        observer.observe({ type: 'resource', buffered: true });
        // Clean up after 30s — initial page load is what matters
        setTimeout(() => observer.disconnect(), 30_000);
      } catch { /* some pages restrict PerformanceObserver */ }
    }

    // ── Collect page data ──────────────────────────────────────

    const collect = () => {
      try {
        const pageData = extractPageData(document);
        savePageData(pageData);

        // Log code blocks found (don't store — extracted on demand)
        const codeBlocks = extractCodeBlocks(document);
        if (codeBlocks.length > 0) {
          const langs = [...new Set(codeBlocks.map((c) => c.language))].join(', ');
          console.log(`[ULTRON] Data collected: ${pageData.title} | ${codeBlocks.length} code blocks (${langs})`);
        } else {
          console.log('[ULTRON] Data collected:', pageData.title);
        }
      } catch (err) {
        // Use original console.warn to avoid triggering interception
        origWarn('[ULTRON] Data collection error:', err);
      }
    };

    if (document.readyState === 'complete') {
      setTimeout(collect, 1500);
    } else {
      window.addEventListener('load', () => setTimeout(collect, 1500), { once: true });
    }

    // ── Inject UI ──────────────────────────────────────────────

    const ui = await createShadowRootUi(ctx, {
      name: 'ultron-ai-assistant',
      position: 'overlay',
      anchor: 'body',
      zIndex: 2147483647,
      onMount: (container) => {
        const app = document.createElement('div');
        app.id = 'ultron-shadow-root';
        container.append(app);
        const root = ReactDOM.createRoot(app);
        root.render(<App />);
        return root;
      },
      onRemove: (root) => {
        root?.unmount();
      },
    });

    ui.mount();
  },
});
