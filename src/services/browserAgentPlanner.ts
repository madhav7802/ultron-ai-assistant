import type {
  BrowserAgentAction,
  BrowserAgentStepLog,
  BrowserPageState,
} from '../types/ultron';
import { getComputeOptionsAsync, getOllamaConfig, resolveLocalFallbackModel } from './ollamaService';
import { hasPromptInjection } from './memoryService';
import { isCodeCreationRequest } from './codeProjectService';

export interface AppRouteSpec {
  re: RegExp;
  host: string;
  url: string;
  searchUrl?: (q: string) => string;
}

export const KNOWN_APP_ROUTES: AppRouteSpec[] = [
  {
    re: /\byoutube\b/i,
    host: 'youtube.com',
    url: 'https://www.youtube.com',
    searchUrl: (q) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
  },
  {
    re: /\bgithub\b/i,
    host: 'github.com',
    url: 'https://github.com',
    searchUrl: (q) => `https://github.com/search?q=${encodeURIComponent(q)}`,
  },
  {
    re: /\bwikipedia\b/i,
    host: 'wikipedia.org',
    url: 'https://en.wikipedia.org',
    searchUrl: (q) => `https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(q)}`,
  },
  {
    re: /\bgoogle\s+maps\b|\bmaps\b/i,
    host: 'google.com/maps',
    url: 'https://www.google.com/maps',
    searchUrl: (q) => `https://www.google.com/maps/search/${encodeURIComponent(q)}`,
  },
  { re: /\bgoogle\s+docs\b|\bdocs\.google\b/i, host: 'docs.google.com', url: 'https://docs.google.com' },
  { re: /\bgoogle\s+sheets\b|\bsheets\.google\b/i, host: 'docs.google.com/spreadsheets', url: 'https://docs.google.com/spreadsheets' },
  { re: /\bgoogle\s+slides\b|\bslides\.google\b/i, host: 'docs.google.com/presentation', url: 'https://docs.google.com/presentation' },
  { re: /\bgoogle\s+drive\b|\bdrive\.google\b/i, host: 'drive.google.com', url: 'https://drive.google.com' },
  { re: /\bgoogle\s+calendar\b|\bcalendar\b/i, host: 'calendar.google.com', url: 'https://calendar.google.com' },
  { re: /\bgoogle\s+meet\b/i, host: 'meet.google.com', url: 'https://meet.google.com' },
  { re: /\bgmail\b/i, host: 'mail.google.com', url: 'https://mail.google.com', searchUrl: (q) => `https://mail.google.com/mail/u/0/#search/${encodeURIComponent(q)}` },
  { re: /\boutlook\b/i, host: 'outlook.live.com', url: 'https://outlook.live.com/mail/' },
  {
    re: /\b(?:google\s+chrome|chrome|google)\b/i,
    host: 'google.com',
    url: 'https://www.google.com',
    searchUrl: (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`,
  },
  {
    re: /\b(?:microsoft\s+edge|edge|bing)\b/i,
    host: 'bing.com',
    url: 'https://www.bing.com',
    searchUrl: (q) => `https://www.bing.com/search?q=${encodeURIComponent(q)}`,
  },
  {
    re: /\bduckduckgo\b/i,
    host: 'duckduckgo.com',
    url: 'https://duckduckgo.com',
    searchUrl: (q) => `https://duckduckgo.com/?q=${encodeURIComponent(q)}`,
  },
  {
    re: /\byahoo\b/i,
    host: 'yahoo.com',
    url: 'https://www.yahoo.com',
    searchUrl: (q) => `https://search.yahoo.com/search?p=${encodeURIComponent(q)}`,
  },
  {
    re: /\bbrave(?:\s+search)?\b/i,
    host: 'search.brave.com',
    url: 'https://search.brave.com',
    searchUrl: (q) => `https://search.brave.com/search?q=${encodeURIComponent(q)}`,
  },
  { re: /\becosia\b/i, host: 'ecosia.org', url: 'https://www.ecosia.org', searchUrl: (q) => `https://www.ecosia.org/search?q=${encodeURIComponent(q)}` },
  { re: /\bstartpage\b/i, host: 'startpage.com', url: 'https://www.startpage.com', searchUrl: (q) => `https://www.startpage.com/do/search?q=${encodeURIComponent(q)}` },
  { re: /\byandex\b/i, host: 'yandex.com', url: 'https://yandex.com', searchUrl: (q) => `https://yandex.com/search/?text=${encodeURIComponent(q)}` },
  {
    re: /\breddit\b/i,
    host: 'reddit.com',
    url: 'https://www.reddit.com',
    searchUrl: (q) => `https://www.reddit.com/search/?q=${encodeURIComponent(q)}`,
  },
  {
    re: /\b(?:twitter|x\.com)\b/i,
    host: 'x.com',
    url: 'https://x.com',
    searchUrl: (q) => `https://x.com/search?q=${encodeURIComponent(q)}`,
  },
  {
    re: /\bstack\s*overflow\b/i,
    host: 'stackoverflow.com',
    url: 'https://stackoverflow.com',
    searchUrl: (q) => `https://stackoverflow.com/search?q=${encodeURIComponent(q)}`,
  },
  {
    re: /\bamazon\b/i,
    host: 'amazon.com',
    url: 'https://www.amazon.com',
    searchUrl: (q) => `https://www.amazon.com/s?k=${encodeURIComponent(q)}`,
  },
  {
    re: /\bflipkart\b/i,
    host: 'flipkart.com',
    url: 'https://www.flipkart.com',
    searchUrl: (q) => `https://www.flipkart.com/search?q=${encodeURIComponent(q)}`,
  },
  {
    re: /\bebay\b/i,
    host: 'ebay.com',
    url: 'https://www.ebay.com',
    searchUrl: (q) => `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(q)}`,
  },
  { re: /\bnetflix\b/i, host: 'netflix.com', url: 'https://www.netflix.com', searchUrl: (q) => `https://www.netflix.com/search?q=${encodeURIComponent(q)}` },
  { re: /\bspotify\b/i, host: 'open.spotify.com', url: 'https://open.spotify.com', searchUrl: (q) => `https://open.spotify.com/search/${encodeURIComponent(q)}` },
  { re: /\blinkedin\b/i, host: 'linkedin.com', url: 'https://www.linkedin.com', searchUrl: (q) => `https://www.linkedin.com/search/results/all/?keywords=${encodeURIComponent(q)}` },
  { re: /\bwhatsapp\b/i, host: 'web.whatsapp.com', url: 'https://web.whatsapp.com' },
  { re: /\btelegram\b/i, host: 'web.telegram.org', url: 'https://web.telegram.org' },
  { re: /\bfacebook\b/i, host: 'facebook.com', url: 'https://www.facebook.com', searchUrl: (q) => `https://www.facebook.com/search/top?q=${encodeURIComponent(q)}` },
  { re: /\binstagram\b/i, host: 'instagram.com', url: 'https://www.instagram.com' },
  { re: /\bslack\b/i, host: 'app.slack.com', url: 'https://app.slack.com' },
  { re: /\bdiscord\b/i, host: 'discord.com', url: 'https://discord.com/app' },
  { re: /\bfigma\b/i, host: 'figma.com', url: 'https://www.figma.com' },
  { re: /\bcanva\b/i, host: 'canva.com', url: 'https://www.canva.com' },
  { re: /\btrello\b/i, host: 'trello.com', url: 'https://trello.com' },
  { re: /\blinear\b/i, host: 'linear.app', url: 'https://linear.app' },
  { re: /\bvercel\b/i, host: 'vercel.com', url: 'https://vercel.com' },
  { re: /\bcloudflare\b/i, host: 'cloudflare.com', url: 'https://dash.cloudflare.com' },
  { re: /\bleetcode\b/i, host: 'leetcode.com', url: 'https://leetcode.com', searchUrl: (q) => `https://leetcode.com/problemset/?search=${encodeURIComponent(q)}` },
  { re: /\bcoursera\b/i, host: 'coursera.org', url: 'https://www.coursera.org', searchUrl: (q) => `https://www.coursera.org/search?query=${encodeURIComponent(q)}` },
  { re: /\budemy\b/i, host: 'udemy.com', url: 'https://www.udemy.com', searchUrl: (q) => `https://www.udemy.com/courses/search/?q=${encodeURIComponent(q)}` },
  { re: /\bquora\b/i, host: 'quora.com', url: 'https://www.quora.com', searchUrl: (q) => `https://www.quora.com/search?q=${encodeURIComponent(q)}` },
  { re: /\bmdn\b/i, host: 'developer.mozilla.org', url: 'https://developer.mozilla.org', searchUrl: (q) => `https://developer.mozilla.org/en-US/search?q=${encodeURIComponent(q)}` },
  { re: /\bnpmjs\b/i, host: 'npmjs.com', url: 'https://www.npmjs.com', searchUrl: (q) => `https://www.npmjs.com/search?q=${encodeURIComponent(q)}` },
  { re: /\bgitlab\b/i, host: 'gitlab.com', url: 'https://gitlab.com', searchUrl: (q) => `https://gitlab.com/search?search=${encodeURIComponent(q)}` },
  { re: /\bhacker\s*news\b/i, host: 'news.ycombinator.com', url: 'https://news.ycombinator.com' },
  { re: /\bchatgpt\b/i, host: 'chatgpt.com', url: 'https://chatgpt.com' },
  { re: /\bgemini\b/i, host: 'gemini.google.com', url: 'https://gemini.google.com' },
  { re: /\bclaude\b/i, host: 'claude.ai', url: 'https://claude.ai' },
  { re: /\bdeepseek\b/i, host: 'chat.deepseek.com', url: 'https://chat.deepseek.com' },
  { re: /\bgrok\b/i, host: 'grok.com', url: 'https://grok.com' },
  { re: /\bperplexity\b/i, host: 'perplexity.ai', url: 'https://www.perplexity.ai', searchUrl: (q) => `https://www.perplexity.ai/search?q=${encodeURIComponent(q)}` },
  { re: /\bnotion\b/i, host: 'notion.so', url: 'https://www.notion.so' },
  { re: /\bmedium\b/i, host: 'medium.com', url: 'https://medium.com', searchUrl: (q) => `https://medium.com/search?q=${encodeURIComponent(q)}` },
  { re: /\bsubstack\b/i, host: 'substack.com', url: 'https://substack.com', searchUrl: (q) => `https://substack.com/search/${encodeURIComponent(q)}` },
  { re: /\bpinterest\b/i, host: 'pinterest.com', url: 'https://www.pinterest.com', searchUrl: (q) => `https://www.pinterest.com/search/pins/?q=${encodeURIComponent(q)}` },
  { re: /\btradingview\b/i, host: 'tradingview.com', url: 'https://www.tradingview.com' },
  { re: /\bcodepen\b/i, host: 'codepen.io', url: 'https://codepen.io', searchUrl: (q) => `https://codepen.io/search/pens?q=${encodeURIComponent(q)}` },
  { re: /\bhugging\s*face\b/i, host: 'huggingface.co', url: 'https://huggingface.co', searchUrl: (q) => `https://huggingface.co/search/full-text?q=${encodeURIComponent(q)}` },
  { re: /\bnpm\b/i, host: 'npmjs.com', url: 'https://www.npmjs.com', searchUrl: (q) => `https://www.npmjs.com/search?q=${encodeURIComponent(q)}` },
  { re: /\bpypi\b/i, host: 'pypi.org', url: 'https://pypi.org', searchUrl: (q) => `https://pypi.org/search/?q=${encodeURIComponent(q)}` },
  { re: /\btwitch\b/i, host: 'twitch.tv', url: 'https://www.twitch.tv', searchUrl: (q) => `https://www.twitch.tv/search?term=${encodeURIComponent(q)}` },
  { re: /\bsoundcloud\b/i, host: 'soundcloud.com', url: 'https://soundcloud.com', searchUrl: (q) => `https://soundcloud.com/search?q=${encodeURIComponent(q)}` },
  { re: /\bimdb\b/i, host: 'imdb.com', url: 'https://www.imdb.com', searchUrl: (q) => `https://www.imdb.com/find/?q=${encodeURIComponent(q)}` },
];

const APP_NAMES_RE = KNOWN_APP_ROUTES.map((r) => `(?:${r.re.source})`).join('|');
const DOMAIN_OR_HOST_SRC = `(?:https?:\\/\\/\\S+|localhost(?::\\d+)?(?:\\/\\S*)?|(?:[a-z0-9-]+\\.)+[a-z]{2,12}(?::\\d+)?(?:\\/\\S*)?)`;
const SITE_PREFIX_RE = `(?:the\\s+)?(?:(?:website|site|app|page|url)\\s+)?`;
const APP_NAV_RE = new RegExp(`\\b(?:open(?:\\s+up)?|go\\s+to|take\\s+me\\s+to|head\\s+to|navigate\\s+to|visit|launch|load|pull\\s+up|bring\\s+up|browse|use|check|ask|play\\s+.+\\s+on|watch\\s+.+\\s+on|listen\\s+to\\s+.+\\s+on|show\\s+me\\s+.+\\s+on|work\\s+in|(?:search|look\\s+up|find)\\s+(?:for\\s+)?(?:.+?\\s+)?(?:on|in)|search(?:-|\\s+)engine|(?:compose|draft|write|create|post|ask)\\s+.+\\s+(?:in|on))\\s+${SITE_PREFIX_RE}(?:${APP_NAMES_RE}|${DOMAIN_OR_HOST_SRC}|browser|web)\\b|\\b(?:browse|search)(?:\\s+the)?\\s+(?:web|browser|internet)(?:\\s+for\\s+.+)?|\\buse\\s+(?:the\\s+)?browser(?:\\s+to\\s+.+)?|\\bbrowse\\s+${DOMAIN_OR_HOST_SRC}|\\b(?:search|look\\s+up)\\s+(?:the\\s+)?(?:${APP_NAMES_RE}|${DOMAIN_OR_HOST_SRC})\\s+for\\s+.+|\\bsearch\\s+(?:this\\s+(?:site|page|app)|here)(?:\\s+for)?\\s+.+`, 'i');
const UI_ACTION_RE = /\b(click(?:\s+on)?|tap(?:\s+on)?|(?:press|hit)\s+(?:the\s+)?(?:button|enter|return|escape|esc|tab|space)(?:\s+key)?|type\s+.+\s+(?:in|into)|fill\s*(?:out|in)|enter\s+.+\s+(?:in|into)|write\s+.+\s+(?:in|into)|scroll\s+(?:down|up|(?:to\s+(?:the\s+)?)?(?:top|bottom))|page\s+(?:down|up)|select\s+(?:the\s+)?option|(?:choose|select|pick)\s+.+\s+(?:from|in|under)\b|check\s+(?:the\s+)?box|uncheck|toggle\s+(?:the\s+)?|(?:accept|reject|decline|dismiss|allow)\s+(?:all\s+)?(?:cookies?|consent|banner|popup|modal)|skip\s+(?:the\s+)?(?:ad|ads|intro)|close\s+(?:the\s+)?(?:popup|modal|banner|dialog|ad)|open\s+(?:a\s+)?new\s+tab|close\s+(?:this\s+|the\s+)?tab|switch\s+(?:to\s+)?(?:the\s+)?(?:\S+\s+)?tab|use\s+(?:the\s+)?(?:browser|app|website|page)|work\s+on\s+(?:this\s+|the\s+)?(?:app|page|tab|form)|compose\s+(?:an?\s+)?(?:email|message|reply|post)|reply\s+to\s+(?:this|the)|submit\s+(?:this\s+|the\s+)?form|go\s+back|previous\s+page|go\s+forward|next\s+page|refresh\s+(?:the\s+)?page|reload\s+(?:the\s+)?(?:page|tab)|(?:pause|resume|mute|unmute)\s*(?:the\s+)?(?:video|audio|music|tab|player)?|(?:open|click|select)\s+(?:the\s+)?(?:first|1st|second|2nd|third|3rd|top|next)\s+(?:video|search\s+result|result|link|item|article|tab)|play\s+(?:the\s+)?(?:first|1st|top)?\s*video)\b/i;

export function isBrowserAutomationRequest(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed || trimmed.length < 4) return false;
  if (/^\s*(switch\s+to|set\s+mode|change\s+mode|blend)\s+/i.test(trimmed)) return false;
  const explicitlyBrowserScoped = /\b(on\s+(?:this\s+)?(?:page|tab|browser)|in\s+(?:the\s+)?browser|use\s+(?:the\s+)?browser|https?:\/\/|(?:[a-z0-9-]+\.)+[a-z]{2,12})\b/i.test(trimmed);
  if (isCodeCreationRequest(trimmed) && !explicitlyBrowserScoped) {
    return false;
  }
  return APP_NAV_RE.test(trimmed) || UI_ACTION_RE.test(trimmed) || Boolean(extractUnknownSiteTarget(trimmed));
}

/**
 * Extracts an immediate early navigation or viewport command while the user is still speaking
 * so the browser can start acting "on the go" without waiting for full sentence termination.
 */
export function detectEarlyNavCommand(partialText: string): { key: string; action: BrowserAgentAction } | null {
  const clean = partialText.trim();
  if (clean.length < 5) return null;

  if (/\b(?:scroll\s+(?:down|to\s+(?:the\s+)?bottom)|page\s+down)\b/i.test(clean)) return { key: 'scroll:down', action: { type: 'scroll', direction: /bottom/i.test(clean) ? 'bottom' : 'down' } };
  if (/\b(?:scroll\s+(?:up|to\s+(?:the\s+)?top)|page\s+up)\b/i.test(clean)) return { key: 'scroll:up', action: { type: 'scroll', direction: /top/i.test(clean) ? 'top' : 'up' } };
  if (/^\s*(?:go\s+back|previous\s+page)\b/i.test(clean)) return { key: 'go_back', action: { type: 'go_back' } };
  if (/^\s*(?:go\s+forward|next\s+page)\b/i.test(clean)) return { key: 'go_forward', action: { type: 'go_forward' } };
  if (/^\s*(?:refresh|reload)(?:\s+(?:this\s+)?(?:page|tab))?\s*$/i.test(clean)) return { key: 'reload', action: { type: 'reload' } };
  if (/^\s*pause(?:\s+(?:the\s+)?(?:video|audio|music))?\s*$/i.test(clean)) return { key: 'media:pause', action: { type: 'media', command: 'pause' } };
  if (/^\s*(?:resume|play)(?:\s+(?:the\s+)?(?:video|audio|music))?\s*$/i.test(clean)) return { key: 'media:play', action: { type: 'media', command: 'play' } };
  if (/^\s*mute(?:\s+(?:the\s+)?(?:video|audio|tab))?\s*$/i.test(clean)) return { key: 'media:mute', action: { type: 'media', command: 'mute' } };
  if (/^\s*unmute(?:\s+(?:the\s+)?(?:video|audio|tab))?\s*$/i.test(clean)) return { key: 'media:unmute', action: { type: 'media', command: 'unmute' } };

  const tabMatch = clean.match(/\bswitch\s+(?:to\s+)?(?:the\s+)?([a-z0-9 .-]{2,25})\s+tab\b/i);
  if (tabMatch) {
    const q = tabMatch[1].trim();
    return { key: `tab:${q.toLowerCase()}`, action: { type: 'switch_tab', query: q } };
  }
  if (/^\s*close\s+(?:this\s+|the\s+)?tab\s*$/i.test(clean)) return { key: 'close_tab', action: { type: 'close_tab' } };
  if (/^\s*(?:open\s+(?:a\s+)?)?new\s+tab\s*$/i.test(clean)) return { key: 'new_tab', action: { type: 'new_tab' } };

  for (const app of KNOWN_APP_ROUTES) {
    const openAppRe = new RegExp(`\\b(?:open(?:\\s+up)?|go\\s+to|take\\s+me\\s+to|head\\s+to|pull\\s+up|bring\\s+up|visit|launch)\\s+${SITE_PREFIX_RE}${app.re.source}`, 'i');
    if (openAppRe.test(clean)) {
      return { key: `url:${app.host}`, action: { type: 'open_url', url: app.url } };
    }
  }

  const domainMatch = clean.match(new RegExp(`\\b(?:open(?:\\s+up)?|go\\s+to|take\\s+me\\s+to|head\\s+to|visit|browse)\\s+${SITE_PREFIX_RE}(localhost(?::\\d+)?|(?:[a-z0-9-]+\\.)+[a-z]{2,12}(?::\\d+)?)\\b`, 'i'));
  if (domainMatch) {
    const host = domainMatch[1].toLowerCase();
    const scheme = host.startsWith('localhost') ? 'http' : 'https';
    return { key: `url:${host}`, action: { type: 'open_url', url: `${scheme}://${host}` } };
  }

  return null;
}

const NON_WEBSITE_TARGET_RE = /^(?:new\s+tab|a\s+new\s+tab|tab|this\s+(?:tab|page|site|app)|the\s+(?:tab|page)|link|first\s+\S+|second\s+\S+|third\s+\S+|top\s+\S+|next\s+\S+|result|video|settings|downloads|extensions|history|bookmarks|file|files|folder|directory|terminal|console|cmd|powershell|vscode|code|notepad|calculator|browser|web|internet|it|that|this|me|my|up)$/i;

export function extractUnknownSiteTarget(goal: string): { siteQuery: string; searchQuery?: string } | null {
  const trimmed = goal.trim();
  if (!trimmed || trimmed.length < 5) return null;
  if (UI_ACTION_RE.test(trimmed) || isCodeCreationRequest(trimmed)) return null;
  if (inferInitialNavigationUrl(trimmed, '') !== null) return null;

  let siteRaw = '';
  let searchRaw = '';

  const lookOn = trimmed.match(new RegExp(`^(?:please\\s+)?(?:search|look\\s+up|find)\\s+(?:for\\s+)?(.+?)\\s+(?:on|in)\\s+${SITE_PREFIX_RE}([a-z0-9][a-z0-9 .-]{1,36})$`, 'i'));
  const siteFor = trimmed.match(new RegExp(`^(?:please\\s+)?(?:search|look\\s+up)\\s+${SITE_PREFIX_RE}([a-z0-9][a-z0-9-]{1,32})\\s+for\\s+(.+)$`, 'i'));
  const openSite = trimmed.match(new RegExp(`^(?:please\\s+|can\\s+you\\s+|could\\s+you\\s+)?(?:open(?:\\s+up)?|go\\s+to|take\\s+me\\s+to|head\\s+to|navigate\\s+to|visit|launch|load|pull\\s+up|bring\\s+up|browse)\\s+${SITE_PREFIX_RE}([a-z0-9][a-z0-9 .-]{1,40}?)(?:\\s+(?:and|to)\\s+(?:search(?:\\s+for)?|look\\s+up|find)\\s+(.+))?$`, 'i'));

  if (lookOn) {
    searchRaw = lookOn[1];
    siteRaw = lookOn[2];
  } else if (siteFor) {
    siteRaw = siteFor[1];
    searchRaw = siteFor[2];
  } else if (openSite) {
    siteRaw = openSite[1];
    searchRaw = openSite[2] || '';
  }

  const cleanSite = siteRaw
    .replace(/\b(?:website|site|homepage|home\s+page|page|web\s*app|app|portal)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleanSite || cleanSite.length < 2 || NON_WEBSITE_TARGET_RE.test(cleanSite)) return null;
  if (cleanSite.split(/\s+/).length > 4) return null;

  const cleanSearch = searchRaw.replace(/^(?:for)\s+/i, '').trim();
  return {
    siteQuery: cleanSite,
    ...(cleanSearch.length >= 2 ? { searchQuery: cleanSearch } : {}),
  };
}

function extractAnySiteSearchQuery(goal: string): string | null {
  const unknown = extractUnknownSiteTarget(goal);
  if (unknown?.searchQuery) return unknown.searchQuery;

  const siteFor = goal.match(/^\s*(?:search|look\s+up)\s+(?:the\s+)?(?:(?:website|site|app|page)\s+)?[a-z0-9.-]{2,40}\s+for\s+["']?(.+?)["']?$/i);
  const siteForQ = siteFor?.[1]?.trim();
  if (siteForQ && siteForQ.length >= 2) return siteForQ;

  const m = goal.match(/\b(?:and\s+)?(?:search(?:\s+for)?|look\s+up|find)\s+["']?(.+?)["']?(?:\s+(?:on|in)\s+\S+|\s+and\s+(?:open|click)\b|$)/i);
  const q = (m?.[1] || '')
    .replace(/^(?:the\s+)?(?:for|on|in)\s+/i, '')
    .trim();
  if (!q || q.length < 2) return null;
  if (/^(?:this\s+(?:site|page|app)|browser|web|internet)$/i.test(q)) return null;
  return q;
}

function appTargetedInGoal(app: AppRouteSpec, goal: string): boolean {
  const targetRe = new RegExp(
    `(?:\\b(?:open(?:\\s+up)?|go\\s+to|take\\s+me\\s+to|head\\s+to|navigate\\s+to|visit|launch|load|pull\\s+up|bring\\s+up|use|browse|check|ask|work\\s+in|on|in)\\s+${SITE_PREFIX_RE}${app.re.source}|\\b(?:search|look\\s+up)\\s+(?:the\\s+)?${app.re.source}\\s+for\\b)`,
    'i',
  );
  return targetRe.test(goal);
}

function extractAppSearchQuery(goal: string): { app: AppRouteSpec; query: string; wantsPlay: boolean } | null {
  const wantsPlay = /\b(play|watch|listen)\b/i.test(goal);

  // Explicit "search [the] web/browser [for] X" or "open/use browser to/and search X" (only when no explicit site/domain was given)
  const hasExplicitDomain = /(?:https?:\/\/\S+|localhost(?::\d+)?|\b(?:[a-z0-9-]+\.)+[a-z]{2,12}\b)/i.test(goal);
  const webSearchMatch = goal.match(/\b(?:(?:open|use)\s+(?:the\s+)?(?:browser|web)\s+(?:and|to)\s+(?:search(?:\s+for)?|look\s+up|find)|(?:search|browse)(?:\s+the)?\s+(?:web|browser|internet)(?:\s+for)?)\s+["']?(.+?)["']?(?:\s+and\s+(?:open|click)\b|$)/i);
  if (webSearchMatch?.[1] && !hasExplicitDomain && !KNOWN_APP_ROUTES.some((a) => appTargetedInGoal(a, goal))) {
    const q = webSearchMatch[1].replace(/^(?:for|the|web|browser)\s+/i, '').trim();
    if (q.length >= 2 && !/\b(?:this\s+(?:page|site|app)|here)\b/i.test(goal)) {
      const googleRoute = KNOWN_APP_ROUTES.find((r) => r.host === 'google.com')!;
      return { app: googleRoute, query: q, wantsPlay: false };
    }
  }

  for (const app of KNOWN_APP_ROUTES) {
    if (!app.searchUrl || !appTargetedInGoal(app, goal)) continue;

    // Pattern 1: "play X on youtube" / "look up X on mdn" / "search X in brave"
    const p1 = goal.match(new RegExp(`\\b(?:search(?:\\s+for)?|find|look\\s+up|show\\s+me|play|watch|listen\\s+to)\\s+(.+?)\\s+(?:on|in)\\s+${SITE_PREFIX_RE}${app.re.source}`, 'i'));
    // Pattern 2: "search google for X" / "use bing to search [for] X" / "open google and search [for] X"
    const p2 = goal.match(new RegExp(`${app.re.source}(?:\\s+(?:and|to)\\s+(?:search(?:\\s+for)?|look\\s+up|find|show\\s+me|play|watch|listen\\s+to)|\\s+for)\\s+(.+?)(?:\\s+and\\s+(?:play|open|click)\\b|$)`, 'i'));
    // Pattern 3: generic "search [for] X"
    const p3 = goal.match(/\b(?:and\s+)?(?:search(?:\s+for)?|look\s+up|find|show\s+me|play|watch|listen\s+to)\s+(.+?)(?:\s+and\s+(?:play|open|click)\b|$)/i);

    const rawQ = (p1?.[1] || p2?.[1] || p3?.[1] || '')
      .replace(/^(?:the\s+)?(?:video|song|track|for|me)\s+/i, '')
      .replace(/^(?:on|in)\s+(?:the\s+)?\S+\s*/i, '')
      .trim();

    if (rawQ && rawQ.length >= 2 && !app.re.test(rawQ)) {
      return { app, query: rawQ, wantsPlay };
    }
  }
  return null;
}

export function inferInitialNavigationUrl(goal: string, currentUrl: string): string | null {
  const directSearch = extractAppSearchQuery(goal);
  if (directSearch?.app.searchUrl) {
    const target = directSearch.app.searchUrl(directSearch.query);
    if (!currentUrl.toLowerCase().includes(encodeURIComponent(directSearch.query).toLowerCase())) {
      return target;
    }
  }

  const explicitUrl = goal.match(/https?:\/\/[^\s"'<>]+/i)?.[0];
  if (explicitUrl) {
    try {
      const targetHost = new URL(explicitUrl).hostname.replace(/^www\./, '');
      if (!currentUrl.includes(targetHost)) return explicitUrl;
    } catch {}
    return null;
  }

  const bareDomain = goal.match(new RegExp(`\\b(?:open(?:\\s+up)?|go\\s+to|take\\s+me\\s+to|head\\s+to|navigate\\s+to|visit|browse|(?:search|look\\s+up|find)(?:\\s+.+?)?\\s+(?:on|in))\\s+${SITE_PREFIX_RE}(localhost(?::\\d+)?(?:\\/\\S*)?|(?:[a-z0-9-]+\\.)+[a-z]{2,12}(?::\\d+)?(?:\\/\\S*)?)`, 'i'))?.[1];
  if (bareDomain) {
    const cleanHost = bareDomain.split('/')[0].split(':')[0].replace(/^www\./, '');
    const scheme = cleanHost === 'localhost' || /^127\./.test(cleanHost) ? 'http' : 'https';
    if (!currentUrl.toLowerCase().includes(cleanHost.toLowerCase())) return `${scheme}://${bareDomain}`;
    return null;
  }

  for (const app of KNOWN_APP_ROUTES) {
    if (appTargetedInGoal(app, goal) && !currentUrl.toLowerCase().includes(app.host)) {
      return app.url;
    }
  }
  return null;
}

const RISKY_LABEL_RE = /\b(buy|purchase|checkout|place\s*order|pay\s*now|submit\s*payment|transfer|wire|delete\s*account|delete\s*repo|remove\s*forever|send\s*email|send\s*message|post\s*publicly|publish|sign\s*in|log\s*in|confirm\s*order)\b/i;

export function detectRiskyAction(
  action: BrowserAgentAction,
  state: BrowserPageState,
): { actionKey: string; reason: string; targetLabel: string } | null {
  if (action.type === 'type') {
    const el = state.elements.find((e) => e.refId === action.refId);
    if (el?.sensitive) {
      return {
        actionKey: `type:${action.refId}:password`,
        reason: 'Entering text into a protected password or credential field requires confirmation.',
        targetLabel: el.label,
      };
    }
    if (action.submit && RISKY_LABEL_RE.test(el?.label || '')) {
      return {
        actionKey: `submit:${action.refId}:${el?.label || ''}`,
        reason: `Submitting "${el?.label || action.refId}" may trigger a sensitive action.`,
        targetLabel: el?.label || action.refId,
      };
    }
  }

  if (action.type === 'click') {
    const el = state.elements.find((e) => e.refId === action.refId);
    const label = el?.label || action.refId;
    if (RISKY_LABEL_RE.test(label) || (el?.href && RISKY_LABEL_RE.test(el.href))) {
      return {
        actionKey: `click:${action.refId}:${label}`,
        reason: `Clicking "${label}" could perform a financial, account, deletion, or external send action.`,
        targetLabel: label,
      };
    }
  }

  return null;
}

export function tryDeterministicStep(
  goal: string,
  state: BrowserPageState,
  steps: BrowserAgentStepLog[],
): BrowserAgentAction | null {
  const lowGoal = goal.toLowerCase().trim();
  const alreadyNavigated = steps.some((s) => s.action === 'open_url');
  const alreadyClicked = steps.some((s) => s.action === 'click');

  if (steps.length === 0) {
    const fastUrl = inferInitialNavigationUrl(goal, state.url);
    if (fastUrl) return { type: 'open_url', url: fastUrl };
  }

  // After landing on YouTube search results, automatically click top video if user asked to "play" or "open first video"
  if (/youtube\.com\/results/i.test(state.url) && /\b(play|watch|open\s+(?:the\s+)?(?:first|top)\s+video)\b/i.test(lowGoal)) {
    if (!alreadyClicked) {
      const videoLink = state.elements.find(
        (e) => e.tag === 'a' && e.href && /youtube\.com\/watch\?v=/i.test(e.href) && e.label.length >= 4,
      );
      if (videoLink) return { type: 'click', refId: videoLink.refId };
    } else {
      return { type: 'done', summary: `Opened YouTube results for "${goal}" and selected the top video.` };
    }
  }

  // After landing on a search results page (or active page), honor ordinal result/link click ("open/click the first result/video")
  const ordinalMatch = goal.match(/\b(?:open|click|select)\s+(?:the\s+)?(first|1st|second|2nd|third|3rd|top)\s+(?:video|search\s+result|result|link|item|article)\b/i);
  if (ordinalMatch) {
    if (alreadyClicked) {
      return { type: 'done', summary: `Opened the ${ordinalMatch[1].toLowerCase()} result for "${goal}".` };
    }
    if (steps.length === 0 || alreadyNavigated) {
      const idx = /second|2nd/i.test(ordinalMatch[1]) ? 1 : /third|3rd/i.test(ordinalMatch[1]) ? 2 : 0;
      const currentHost = (() => {
        try { return new URL(state.url).hostname.replace(/^www\./, ''); } catch { return ''; }
      })();
      const resultLinks = state.elements.filter((e) => {
        if (e.tag !== 'a' || !e.href || !/^https?:\/\//i.test(e.href) || e.label.length < 4) return false;
        if (/\b(?:sign\s*in|log\s*in|privacy|terms|settings|help|about|images|videos|news|maps|shopping|more)\b/i.test(e.label) && e.label.length < 18) return false;
        try {
          const u = new URL(e.href);
          if (currentHost && u.hostname.replace(/^www\./, '') === currentHost && /^\/(?:search|preferences|advanced_search|setprefs)/i.test(u.pathname)) {
            return false;
          }
        } catch {
          return false;
        }
        return true;
      });
      if (resultLinks[idx]) return { type: 'click', refId: resultLinks[idx].refId };
    }
  }

  // If a direct app+search URL already loaded on step 1 and user didn't ask for a follow-up UI interaction, finish fast!
  const directSearch = extractAppSearchQuery(goal);
  const genericSearchQ = extractAnySiteSearchQuery(goal);
  const hasFollowUpIntent = /\b(play|watch|open\s+(?:the\s+)?(?:first|1st|top|second|2nd|third|3rd)|click|filter|sort|compose|write|ask|fill|select)\b/i.test(lowGoal);
  if (alreadyNavigated && directSearch && !directSearch.wantsPlay && !hasFollowUpIntent) {
    return { type: 'done', summary: `Opened ${directSearch.app.host} results for "${directSearch.query}".` };
  }

  // If a site without a hardcoded search URL was just opened alongside a search request, type into its search box automatically
  if (alreadyNavigated && steps.length === 1 && !directSearch && genericSearchQ) {
    const searchBox = state.elements.find(
      (e) =>
        (e.tag === 'input' || e.tag === 'textarea' || e.role === 'searchbox' || e.role === 'combobox') &&
        !e.sensitive &&
        (e.type === 'search' || e.role === 'searchbox' || /search|find|query|filter/i.test(e.label)),
    );
    if (searchBox) {
      return { type: 'type', refId: searchBox.refId, text: genericSearchQ, clear: true, submit: true };
    }
  }

  // Instant completion for plain "open <website>" / "go to <url>" requests after navigation settles
  if (steps.length === 1 && steps[0].action === 'open_url' && !hasFollowUpIntent && !genericSearchQ) {
    return { type: 'done', summary: `Opened ${state.title || steps[0].url}.` };
  }

  // Instant scroll / back / forward / reload / media / tabs / keystrokes
  if (steps.length === 0) {
    if (/^\s*close\s+(?:this\s+|the\s+)?tab\s*$/i.test(lowGoal)) return { type: 'close_tab' };
    if (/^\s*(?:open\s+(?:a\s+)?)?new\s+tab\s*$/i.test(lowGoal)) return { type: 'new_tab' };
    const keyPress = lowGoal.match(/^\s*(?:press|hit)\s+(?:the\s+)?(enter|return|escape|esc|tab|space)(?:\s+key)?\s*$/i);
    if (keyPress) {
      const k = keyPress[1].toLowerCase();
      const normalized = k === 'esc' || k === 'escape' ? 'Escape' : k === 'tab' ? 'Tab' : k === 'space' ? 'Space' : 'Enter';
      return { type: 'press_key', key: normalized };
    }
    if (/^\s*(?:scroll|page)\s+(?:to\s+(?:the\s+)?)?(down|bottom|up|top)\s*$/i.test(lowGoal)) {
      const dir = /bottom/i.test(lowGoal) ? 'bottom' : /up/i.test(lowGoal) ? 'up' : /top/i.test(lowGoal) ? 'top' : 'down';
      return { type: 'scroll', direction: dir };
    }
    if (/^\s*(?:go\s+back|previous\s+page)\b/i.test(lowGoal)) return { type: 'go_back' };
    if (/^\s*(?:go\s+forward|next\s+page)\b/i.test(lowGoal)) return { type: 'go_forward' };
    if (/^\s*(?:refresh|reload)(?:\s+(?:this\s+)?(?:page|tab))?\s*$/i.test(lowGoal)) return { type: 'reload' };
    if (/^\s*pause(?:\s+(?:the\s+)?(?:video|audio|music|player))?\s*$/i.test(lowGoal)) return { type: 'media', command: 'pause' };
    if (/^\s*(?:resume|play)(?:\s+(?:the\s+)?(?:video|audio|music|player))?\s*$/i.test(lowGoal)) return { type: 'media', command: 'play' };
    if (/^\s*mute(?:\s+(?:the\s+)?(?:video|audio|tab))?\s*$/i.test(lowGoal)) return { type: 'media', command: 'mute' };
    if (/^\s*unmute(?:\s+(?:the\s+)?(?:video|audio|tab))?\s*$/i.test(lowGoal)) return { type: 'media', command: 'unmute' };

    const tabMatch = goal.match(/^\s*switch\s+(?:to\s+)?(?:the\s+)?([a-z0-9 .-]{2,30}?)(?:\s+tab)?\s*$/i);
    if (tabMatch) return { type: 'switch_tab', query: tabMatch[1].trim() };

    const clickOnly = goal.match(/^\s*(?:click|tap|press)\s+(?:on\s+)?(?:the\s+)?["']?([^"']+)["']?\s*$/i);
    if (clickOnly) {
      const want = clickOnly[1].replace(/\s+(button|link|tab)$/i, '').trim().toLowerCase();
      const exact = state.elements.find((e) => e.label.toLowerCase() === want);
      if (exact) return { type: 'click', refId: exact.refId };
      const partial = state.elements.find((e) => e.label.toLowerCase().includes(want));
      if (partial) return { type: 'click', refId: partial.refId };
    }

    // Fast deterministic search on the currently open website/app (or fallback to Google search on restricted New Tab)
    const siteSearch = goal.match(/^\s*(?:search(?:\s+(?:this\s+(?:site|page|app)|here))?(?:\s+for)?|look\s+up)\s+["']?(.+?)["']?\s*$/i);
    if (siteSearch && siteSearch[1]) {
      const cleanQ = siteSearch[1].trim();
      const searchBox = state.elements.find(
        (e) =>
          (e.tag === 'input' || e.tag === 'textarea' || e.role === 'searchbox' || e.role === 'combobox') &&
          !e.sensitive &&
          (e.type === 'search' || e.role === 'searchbox' || /search|find|query|filter/i.test(e.label)),
      );
      if (searchBox) {
        return { type: 'type', refId: searchBox.refId, text: cleanQ, clear: true, submit: true };
      }
      if (state.elements.length === 0 && /^(?:chrome|edge|about|chrome-extension):|^https?:\/\/chrome\.newtab/i.test(state.url)) {
        return { type: 'open_url', url: `https://www.google.com/search?q=${encodeURIComponent(cleanQ)}` };
      }
    }

    // Fast deterministic "type X into Y" / "fill Y with X"
    const typeInto = goal.match(/^\s*(?:type|enter|put)\s+["']?(.+?)["']?\s+(?:in|into)\s+(?:the\s+)?["']?(.+?)["']?\s*$/i)
      || goal.match(/^\s*fill\s+(?:in|out)?\s*(?:the\s+)?["']?(.+?)["']?\s+with\s+["']?(.+?)["']?\s*$/i);
    if (typeInto) {
      const isFill = /^\s*fill/i.test(goal);
      const val = (isFill ? typeInto[2] : typeInto[1]).trim();
      const fieldWant = (isFill ? typeInto[1] : typeInto[2]).replace(/\s+(field|box|input)$/i, '').trim().toLowerCase();
      const targetInput = state.elements.find(
        (e) =>
          (e.tag === 'input' || e.tag === 'textarea' || e.role === 'textbox') &&
          !e.sensitive &&
          e.label.toLowerCase().includes(fieldWant),
      );
      if (targetInput && val) {
        return { type: 'type', refId: targetInput.refId, text: val, clear: true, submit: /\bsubmit\b/i.test(goal) };
      }
    }
  }

  if (steps.length === 1 && ['scroll', 'go_back', 'go_forward', 'switch_tab', 'reload', 'media', 'new_tab', 'close_tab', 'press_key', 'select_option'].includes(steps[0].action)) {
    return { type: 'done', summary: steps[0].result };
  }
  if (steps.length >= 1 && steps[steps.length - 1].action === 'type' && /\b(?:submit|search|look\s+up|find)\b/i.test(goal)) {
    return { type: 'done', summary: steps[steps.length - 1].result };
  }

  return null;
}

/**
 * Lightweight offline heuristic fallback: matches explicit UI actions against observed DOM refs
 * when Ollama is disabled/unavailable so common app interactions still succeed cleanly.
 */
function heuristicDomFallback(goal: string, state: BrowserPageState, steps: BrowserAgentStepLog[]): BrowserAgentAction | null {
  if (steps.length >= 2) return null;
  const lowGoal = goal.toLowerCase();
  const clickedIds = new Set(steps.map((s) => s.target?.split(':')[0]).filter(Boolean));

  // Toggle checkbox/switch ("check/enable/toggle dark mode")
  if (/\b(toggle|check|uncheck|enable|disable)\b/i.test(lowGoal)) {
    const targetWords = lowGoal.replace(/\b(toggle|check|uncheck|enable|disable|the|switch|checkbox|option|mode)\b/g, ' ').trim().split(/\s+/).filter((w) => w.length > 2);
    const hit = state.elements.find(
      (e) => !clickedIds.has(e.refId) && (e.type === 'checkbox' || e.type === 'radio' || e.role === 'switch' || e.role === 'checkbox')
        && targetWords.some((w) => e.label.toLowerCase().includes(w)),
    );
    if (hit) return { type: 'click', refId: hit.refId };
  }

  // Dropdown / <select> option selection ("select Pro Tier from plan tier" / "choose Dark")
  const selectMatch = goal.match(/\b(?:select|choose|pick)\s+["']?([^"']+?)["']?(?:\s+(?:from|in|under)\s+(?:the\s+)?["']?([^"']+?)["']?)?$/i);
  if (selectMatch?.[1]) {
    const valWant = selectMatch[1].trim();
    const fieldHint = (selectMatch[2] || '').trim().toLowerCase();
    const selectEl = state.elements.find(
      (e) =>
        !clickedIds.has(e.refId)
        && (e.tag === 'select' || e.role === 'combobox' || e.role === 'listbox')
        && (!fieldHint || e.label.toLowerCase().includes(fieldHint)),
    );
    if (selectEl) {
      return { type: 'select_option', refId: selectEl.refId, value: valWant };
    }
  }

  // Input/textbox value change ("change/update/set [the] <field> to <value>")
  const setFieldMatch = goal.match(/\b(?:change|update|set)\s+(?:the\s+)?["']?([^"']+?)["']?\s+to\s+["']?(.+?)["']?$/i);
  if (setFieldMatch?.[1] && setFieldMatch?.[2]) {
    const fieldHint = setFieldMatch[1].replace(/\s+(?:field|box|input|value)$/i, '').trim().toLowerCase();
    const valWant = setFieldMatch[2].trim();
    const targetInput = state.elements.find(
      (e) =>
        !clickedIds.has(e.refId)
        && !e.sensitive
        && (e.tag === 'input' || e.tag === 'textarea' || e.role === 'textbox')
        && e.label.toLowerCase().includes(fieldHint),
    );
    if (targetInput && valWant) {
      return { type: 'type', refId: targetInput.refId, text: valWant, clear: true, submit: /\bsubmit\b/i.test(lowGoal) };
    }
  }

  // Cookie banners, skip ad, close popup/modal, and generic buttons/links
  if (/\b(?:accept|allow)\s+(?:all\s+)?(?:cookies?|consent)\b/i.test(lowGoal)) {
    const btn = state.elements.find(
      (e) => !clickedIds.has(e.refId) && (e.tag === 'button' || e.role === 'button' || e.tag === 'a')
        && /\b(accept|allow|agree|got\s+it|ok)\b/i.test(e.label),
    );
    if (btn) return { type: 'click', refId: btn.refId };
  }
  if (/\b(?:reject|decline)\s+(?:all\s+)?(?:cookies?|consent)\b/i.test(lowGoal)) {
    const btn = state.elements.find(
      (e) => !clickedIds.has(e.refId) && (e.tag === 'button' || e.role === 'button' || e.tag === 'a')
        && /\b(reject|decline|necessary\s+only|essential)\b/i.test(e.label),
    );
    if (btn) return { type: 'click', refId: btn.refId };
  }
  if (/\bskip\s+(?:the\s+)?(?:ad|ads|intro)\b/i.test(lowGoal)) {
    const btn = state.elements.find(
      (e) => !clickedIds.has(e.refId) && (e.tag === 'button' || e.role === 'button' || e.tag === 'a')
        && /\bskip\b/i.test(e.label),
    );
    if (btn) return { type: 'click', refId: btn.refId };
  }
  if (/\b(?:close|dismiss)\s+(?:the\s+)?(?:popup|modal|banner|dialog|ad)\b/i.test(lowGoal)) {
    const btn = state.elements.find(
      (e) => !clickedIds.has(e.refId) && (e.tag === 'button' || e.role === 'button')
        && /\b(close|dismiss|no\s+thanks|cancel|×)\b/i.test(e.label),
    );
    if (btn) return { type: 'click', refId: btn.refId };
  }

  // Compose / New item buttons ("compose", "new email", "new note", "reply")
  for (const verb of ['compose', 'new message', 'new email', 'new doc', 'new document', 'new note', 'reply', 'comment', 'create']) {
    if (lowGoal.includes(verb)) {
      const btn = state.elements.find(
        (e) => !clickedIds.has(e.refId) && (e.tag === 'button' || e.role === 'button' || e.tag === 'a') && e.label.toLowerCase().includes(verb),
      );
      if (btn) return { type: 'click', refId: btn.refId };
    }
  }

  // Generic button/link label match for natural commands when Ollama is off
  const stopWords = new Set(['please', 'can', 'you', 'the', 'this', 'that', 'button', 'link', 'page', 'browser', 'tab', 'click', 'press', 'open', 'tap', 'use', 'with', 'and', 'for']);
  const goalTokens = lowGoal.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length >= 3 && !stopWords.has(w));
  if (goalTokens.length > 0 && /\b(click|tap|press|open|submit|continue|next|save|send)\b/i.test(lowGoal)) {
    const matchedBtn = state.elements.find((e) => {
      if (clickedIds.has(e.refId)) return false;
      if (!['button', 'a', 'input'].includes(e.tag) && e.role !== 'button' && e.role !== 'link') return false;
      const lbl = e.label.toLowerCase();
      return lbl.length > 0 && goalTokens.some((w) => lbl.includes(w));
    });
    if (matchedBtn) return { type: 'click', refId: matchedBtn.refId };
  }

  // Key press phrasing in offline fallback ("hit enter" / "press escape")
  const fallbackKey = lowGoal.match(/\b(?:press|hit)\s+(?:the\s+)?(enter|return|escape|esc|tab|space)(?:\s+key)?\b/i);
  if (fallbackKey) {
    const k = fallbackKey[1].toLowerCase();
    return { type: 'press_key', key: k === 'esc' || k === 'escape' ? 'Escape' : k === 'tab' ? 'Tab' : k === 'space' ? 'Space' : 'Enter' };
  }

  // AI/Chat web app prompt box ("ask ..." / "type ..." / "send ...")
  const askMatch = goal.match(/\b(?:ask(?:\s+\S+)?(?:\s+to)?|prompt|send\s+message)\s+["']?(.+?)["']?$/i);
  if (askMatch?.[1]) {
    const box = state.elements.find(
      (e) => !e.sensitive && (e.tag === 'textarea' || e.role === 'textbox' || e.tag === 'div') && /ask|message|prompt|chat|anything|write/i.test(e.label),
    );
    if (box) return { type: 'type', refId: box.refId, text: askMatch[1].trim(), clear: false, submit: true };
  }

  return null;
}

function parseAgentAction(raw: string): BrowserAgentAction | null {
  const cleaned = raw.replace(/```(?:json)?/gi, '').replace(/```/g, '').trim();
  const candidates = [cleaned];
  const braceMatch = cleaned.match(/\{[\s\S]*\}/);
  if (braceMatch) candidates.push(braceMatch[0]);

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as BrowserAgentAction;
      if (parsed && typeof parsed.type === 'string') return parsed;
    } catch {}
  }
  return null;
}

function formatCompactState(goal: string, state: BrowserPageState, steps: BrowserAgentStepLog[]): string {
  const tabsText = state.openTabs
    .slice(0, 8)
    .map((t) => `[tab ${t.id}${t.active ? '*' : ''}] ${t.title.slice(0, 40)}`)
    .join(' | ');

  const elemsText = state.elements.length
    ? state.elements
        .slice(0, 45)
        .map((e) => {
          const meta = [e.type, e.role, e.checked !== undefined ? `checked=${e.checked}` : '', e.inDialog ? 'dialog' : ''].filter(Boolean).join('/');
          const val = e.value ? `="${e.value}"` : '';
          return `[${e.refId}] <${e.tag}${meta ? ` ${meta}` : ''}> "${e.label.slice(0, 55)}"${val}`;
        })
        .join('\n')
    : '(no interactive DOM controls)';

  const historyText = steps.length
    ? steps.slice(-5).map((s) => `${s.step}. ${s.action}${s.target ? `(${s.target})` : ''}=>${s.result}`).join('\n')
    : '(none)';

  const safeExcerpt = hasPromptInjection(state.textExcerpt)
    ? '[withheld]'
    : state.textExcerpt.slice(0, 360);

  return `GOAL: ${goal}
TAB: "${state.title.slice(0, 60)}" (${state.url.slice(0, 90)}) | Open: ${tabsText || 'none'}
STEPS:
${historyText}
ELEMENTS:
${elemsText}
TEXT: ${safeExcerpt}

Return ONE JSON action (interact directly with ELEMENTS on TAB; call "done" once GOAL is completed):
{"type":"click","refId":"e1"} | {"type":"type","refId":"e1","text":"...","submit":true} | {"type":"select_option","refId":"e1","value":"..."} | {"type":"press_key","key":"Enter"} | {"type":"scroll","direction":"down"} | {"type":"switch_tab","query":"..."} | {"type":"new_tab","url":"https://..."} | {"type":"close_tab"} | {"type":"open_url","url":"https://..."} | {"type":"wait","ms":1000} | {"type":"go_back"} | {"type":"done","summary":"..."} | {"type":"ask_user","question":"..."}`;
}

export async function planNextBrowserStep(
  goal: string,
  state: BrowserPageState,
  steps: BrowserAgentStepLog[],
): Promise<{ action: BrowserAgentAction | null; error?: string }> {
  const fast = tryDeterministicStep(goal, state, steps);
  if (fast) return { action: fast };

  const cfg = await getOllamaConfig();
  if (!cfg.enabled) {
    const heuristic = heuristicDomFallback(goal, state, steps);
    if (heuristic) return { action: heuristic };
    return { action: null, error: 'Local Ollama engine is disabled — enable Ollama in Settings.' };
  }

  try {
    const requestPlan = async (modelName: string) => {
      const computeOpts = await getComputeOptionsAsync(modelName);
      return fetch(`${cfg.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: modelName,
          stream: false,
          format: 'json',
          keep_alive: '30m',
          ...(modelName.startsWith('gemma4') ? { think: false } : {}),
          options: { temperature: 0.1, top_p: 0.85, ...computeOpts, num_predict: 160 },
          messages: [
            {
              role: 'system',
              content: 'You are ULTRON Browser Operator working directly inside web apps like a real user. Inspect ELEMENTS (including dialog controls, checkboxes/switches, rich-text editors, buttons, tabs) and pick the best next JSON action (`click`, `type`, `select_option`, `press_key`, `scroll`, `switch_tab`, `new_tab`, `close_tab`, `open_url`, `wait`, `done`). Use `done` as soon as GOAL is achieved. Output ONLY valid JSON.',
            },
            { role: 'user', content: formatCompactState(goal, state, steps) },
          ],
        }),
        signal: AbortSignal.timeout(45000),
      });
    };

    let res = await requestPlan(cfg.model);
    if (!res.ok && (res.status === 402 || /[-:]cloud$/i.test(cfg.model))) {
      const localModel = await resolveLocalFallbackModel(cfg.model);
      if (localModel) {
        res = await requestPlan(localModel);
      }
    }
    if (!res.ok) {
      const heuristic = heuristicDomFallback(goal, state, steps);
      if (heuristic) return { action: heuristic };
      return { action: null, error: `Ollama HTTP ${res.status}` };
    }
    const data = await res.json();
    const raw = String(data?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    const parsed = parseAgentAction(raw);
    if (!parsed) {
      const heuristic = heuristicDomFallback(goal, state, steps);
      if (heuristic) return { action: heuristic };
      return { action: null, error: 'Unable to parse model action JSON.' };
    }
    return { action: parsed };
  } catch (err) {
    if (/[-:]cloud$/i.test(cfg.model)) {
      const localModel = await resolveLocalFallbackModel(cfg.model);
      if (localModel) {
        try {
          const computeOpts = await getComputeOptionsAsync(localModel);
          const retryRes = await fetch(`${cfg.baseUrl}/api/chat`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model: localModel,
              stream: false,
              format: 'json',
              keep_alive: '30m',
              options: { temperature: 0.1, top_p: 0.85, ...computeOpts, num_predict: 160 },
              messages: [
                {
                  role: 'system',
                  content: 'You are ULTRON Browser Operator working directly inside web apps like a real user. Inspect ELEMENTS and pick the best next JSON action. Output ONLY valid JSON.',
                },
                { role: 'user', content: formatCompactState(goal, state, steps) },
              ],
            }),
            signal: AbortSignal.timeout(45000),
          });
          if (retryRes.ok) {
            const retryData = await retryRes.json();
            const retryRaw = String(retryData?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
            const retryParsed = parseAgentAction(retryRaw);
            if (retryParsed) return { action: retryParsed };
          }
        } catch {}
      }
    }
    const heuristic = heuristicDomFallback(goal, state, steps);
    if (heuristic) return { action: heuristic };
    return { action: null, error: err instanceof Error ? err.message : 'Ollama planning error' };
  }
}
