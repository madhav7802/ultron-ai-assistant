import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  vite: () => ({
    plugins: [tailwindcss()],
  }),
  manifest: {
    name: 'ULTRON — AI Assistant',
    short_name: 'ULTRON',
    version: '2.1.0',
    description: 'Local-first AI assistant with page analysis, browser automation, polyglot coding, and privacy protection.',
    homepage_url: 'https://github.com/madhav7802/ultron-ai-assistant',
    content_security_policy: {
      extension_pages: "script-src 'self'; object-src 'self';",
    },
    permissions: ['storage', 'activeTab', 'tabs', 'sidePanel', 'scripting'],
    host_permissions: [
      'https://*/*',
      'http://*/*',
    ],
    action: {
      default_title: 'Open ULTRON',
      default_icon: {
        '16': '/icons/icon-16.png',
        '32': '/icons/icon-32.png',
        '48': '/icons/icon-48.png',
        '128': '/icons/icon-128.png',
      },
    },
    icons: {
      '16': '/icons/icon-16.png',
      '32': '/icons/icon-32.png',
      '48': '/icons/icon-48.png',
      '128': '/icons/icon-128.png',
    },
  },
});
