import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'ULTRON — AI Assistant',
    description: 'Intelligent AI assistant that works on any website — chat, tasks, predictions, and more.',
    permissions: ['storage', 'activeTab'],
    host_permissions: [
      'https://api.duckduckgo.com/*',
      'https://html.duckduckgo.com/*',
      'https://en.wikipedia.org/*',
      'https://*.openai.com/*',
      'https://*.anthropic.com/*',
      'https://generativelanguage.googleapis.com/*',
    ],
    action: {
      default_title: 'Open ULTRON',
      default_icon: {
        '16': '/icons/icon-16.png',
        '48': '/icons/icon-48.png',
        '128': '/icons/icon-128.png',
      },
    },
    icons: {
      '16': '/icons/icon-16.png',
      '48': '/icons/icon-48.png',
      '128': '/icons/icon-128.png',
    },
  },
});
