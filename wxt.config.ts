import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  vite: () => ({
    plugins: [tailwindcss()],
  }),
  manifest: {
    name: 'ULTRON — AI Assistant',
    version: '2.1.0',
    description: 'Intelligent AI assistant that works on any website — chat, tasks, predictions, and more.',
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
