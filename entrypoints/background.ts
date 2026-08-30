import { defineBackground } from '#imports';
import { searchWeb } from '../src/services/searchService';

export default defineBackground({
  main() {
    console.log('[ULTRON] Extension loaded — collecting intelligence.');

    // Listen for installation
    globalThis.browser?.runtime?.onInstalled?.addListener((details) => {
      if (details.reason === 'install') {
        console.log('[ULTRON] Fresh install — ready for deployment.');
        globalThis.browser?.storage?.local?.set({ ultronInstalled: Date.now() });
      }
    });

    // Handle messages from content scripts or popup
    globalThis.browser?.runtime?.onMessage?.addListener((message, _sender) => {
      if (message?.type === 'ULTRON_PING') {
        return Promise.resolve({ status: 'online', version: '1.0.0' });
      }
      if (message?.type === 'ULTRON_GET_STATE') {
        return globalThis.browser?.storage?.local?.get(['ultronInstalled', 'ultronPrefs']);
      }
      if (message?.type === 'ULTRON_GET_PAGE_DATA') {
        return globalThis.browser?.storage?.local?.get('ultron_pages').then((r: { ultron_pages?: unknown[] }) => ({
          pages: r.ultron_pages || [],
        }));
      }
      if (message?.type === 'ULTRON_GET_STATS') {
        return globalThis.browser?.storage?.local?.get('ultron_stats').then((r: { ultron_stats?: unknown }) => ({
          stats: r.ultron_stats || null,
        }));
      }
      // Proxy search requests (avoids CORS issues in popup)
      if (message?.type === 'ULTRON_SEARCH') {
        const query: string = message?.query || '';
        if (!query) return Promise.resolve({ results: [] });
        return searchWeb(query).then((results) => ({ results }));
      }
      return undefined;
    });
  },
});
