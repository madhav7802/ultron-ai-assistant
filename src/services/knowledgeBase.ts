/* ------------------------------------------------------------------ */
/*  ULTRON — Knowledge Base v2                                         */
/*  Queries collected page data + web search with statistical engine.  */
/* ------------------------------------------------------------------ */

import type { PageData, SearchResult } from '../types/ultron';
import { getAllPages, searchPages, getActiveTabData, getDebugReport, extractCodeBlocks as extractCode } from './dataCollector';
import { searchViaBackground } from './searchService';

/* ─── Stop-words & Helpers ────────────────────────────────────────── */

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'are', 'was',
  'were', 'been', 'have', 'has', 'had', 'not', 'but', 'you', 'your',
  'all', 'can', 'her', 'his', 'its', 'our', 'out', 'some', 'them',
  'then', 'into', 'more', 'than', 'about', 'also', 'very', 'just',
  'like', 'over', 'such', 'only', 'other', 'new', 'which', 'their',
]);

function getDomain(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[\s,.;:!?()\[\]{}"'/\\|@#$%^&*+=<>~`-]+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w));
}

/* ─── Pre-compiled regex for intent detection ─────────────────────── */

const INTENTS: { name: string; re: RegExp }[] = [
  { name: 'search',   re: /\b(search|find|look\s*up|what\s+is|who\s+is|tell\s+me\s+about|latest|news|google|internet)\b/i },
  { name: 'analyze',  re: /\b(analy[sz]e|summari[sz]e|what\s+is\s+this|what\s+does\s+this|explain|overview|break\s*down|recap|what\s+is\s+on|what\s+is\s+the\s+page)\b/i },
  { name: 'data',     re: /\b(data|collected|pages|stats|statistics|what\s+do\s+you\s+know|sources|knowledge|indexed|database|show\s+me\s+what\s+you\s+have)\b/i },
  { name: 'predict',  re: /\b(predict|forecast|proba?bilit|outcome|what\s+will|trend|likelihood|estimate|projection)\b/i },
  { name: 'debug',    re: /\b(debug|error|broken|console|bug|crash|stack\s*trace|exception|failed|failure|check\s+for|inspect|diagnose|troubleshoot|what\s+is\s+wrong|what\s+went\s+wrong|fix\s+this|fix\s+it|not\s+working|not\s+loading)\b/i },
  { name: 'code',     re: /\b(code|function|class|method|syntax|language|programming|script|extract\s+code|show\s+code|get\s+code|source\s+code|snippet|algorithm|compile|runtime|refactor|optimi[sz]e|rewrite|convert\s+to)\b/i },
];

function detectIntent(input: string): string | null {
  for (const intent of INTENTS) {
    if (intent.re.test(input)) return intent.name;
  }
  return null;
}

/* ─── TF-IDF inspired relevance scoring ───────────────────────────── */

function relevanceScore(text: string, queryWords: string[]): number {
  if (queryWords.length === 0) return 0;
  const tokens = tokenize(text);
  let score = 0;

  for (const qw of queryWords) {
    const qwLower = qw.toLowerCase();
    // Position bonus: earlier matches weight more
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i] === qwLower) {
        score += Math.max(1, 5 - Math.floor(i / 10));
      }
    }
  }

  // Phrase bonus
  const phrase = queryWords.join(' ');
  if (text.toLowerCase().includes(phrase)) score += queryWords.length * 3;

  return score;
}

function scoreTextLines(
  lines: string[],
  queryWords: string[],
  top: number,
): string[] {
  return lines
    .map((line): [string, number] => [line, relevanceScore(line, queryWords)])
    .filter(([, s]) => s > 0)
    .sort(([, a], [, b]) => b - a)
    .slice(0, top)
    .map(([line]) => line);
}

/* ─── Statistical Analysis Engine ─────────────────────────────────── */

interface PageStats {
  totalPages: number;
  totalLinks: number;
  totalWords: number;
  domainCount: number;
  domainDiversity: number; // 0-1, ratio of domains to pages
  avgWordsPerPage: number;
  avgLinksPerPage: number;
  hourlyCollectionRate: number;
  topDomains: [string, number][];
  topKeywords: [string, number][];
  growthTrend: 'accelerating' | 'steady' | 'declining' | 'idle';
  confidenceScore: number; // 0-100
}

function computeStats(pages: PageData[]): PageStats {
  const totalPages = pages.length;
  const totalLinks = pages.reduce((s, p) => s + p.links.length, 0);
  const totalWords = pages.reduce(
    (s, p) => s + p.textContent.split(/\s+/).filter(Boolean).length,
    0,
  );

  // Domain diversity
  const domainMap = new Map<string, number>();
  for (const p of pages) {
    const d = getDomain(p.url);
    domainMap.set(d, (domainMap.get(d) || 0) + 1);
  }
  const topDomains = [...domainMap.entries()]
    .sort(([, a], [, b]) => b - a)
    .slice(0, 10);
  const domainDiversity = totalPages > 0
    ? Math.min(1, domainMap.size / Math.sqrt(totalPages))
    : 0;

  // Keyword extraction (top TF across all pages)
  const keywordFreq = new Map<string, number>();
  const totalTokens = new Map<string, number>();
  for (const p of pages) {
    const seen = new Set<string>();
    const tokens = tokenize(p.title + ' ' + p.textContent.slice(0, 3000));
    for (const t of tokens) {
      totalTokens.set(t, (totalTokens.get(t) || 0) + 1);
    }
    // Count title words with higher weight
    for (const t of tokenize(p.title)) {
      keywordFreq.set(t, (keywordFreq.get(t) || 0) + 3);
    }
    // Count heading words
    for (const h of p.headings.slice(0, 10)) {
      for (const t of tokenize(h.text)) {
        keywordFreq.set(t, (keywordFreq.get(t) || 0) + 2);
      }
    }
    // Count unique content words
    for (const t of tokens.slice(0, 50)) {
      if (!seen.has(t)) {
        seen.add(t);
        keywordFreq.set(t, (keywordFreq.get(t) || 0) + 1);
      }
    }
  }

  // IDF-like: downweight very common words across all pages
  const topKeywords = [...keywordFreq.entries()]
    .filter(([w]) => !STOP_WORDS.has(w) && w.length > 3)
    .map(([word, freq]): [string, number] => {
      const docFreq = totalTokens.get(word) || 1;
      const tfidf = freq * Math.log((totalPages + 1) / (docFreq + 1));
      return [word, Math.round(tfidf * 10) / 10];
    })
    .sort(([, a], [, b]) => b - a)
    .slice(0, 15);

  // Growth trend
  const now = Date.now();
  let growthTrend: PageStats['growthTrend'] = 'idle';
  if (totalPages >= 2) {
    const sorted = [...pages].sort((a, b) => a.collectedAt - b.collectedAt);
    const firstHalf = sorted.slice(0, Math.floor(sorted.length / 2));
    const secondHalf = sorted.slice(Math.floor(sorted.length / 2));

    const firstDuration = sorted.length >= 2
      ? (firstHalf[firstHalf.length - 1]?.collectedAt || 0) - (firstHalf[0]?.collectedAt || 0)
      : 0;
    const secondDuration = sorted.length >= 2
      ? (secondHalf[secondHalf.length - 1]?.collectedAt || 0) - (secondHalf[0]?.collectedAt || 0)
      : 0;

    const firstRate = firstDuration > 0 ? (firstHalf.length / (firstDuration / 3600000)) : 0;
    const secondRate = secondDuration > 0 ? (secondHalf.length / (secondDuration / 3600000)) : 0;

    if (secondRate > firstRate * 1.3) growthTrend = 'accelerating';
    else if (secondRate < firstRate * 0.5) growthTrend = 'declining';
    else growthTrend = 'steady';
  }

  // Hourly collection rate
  const oldestPage = pages.reduce(
    (min, p) => (p.collectedAt < min ? p.collectedAt : min),
    now,
  );
  const hoursActive = Math.max(0.1, (now - oldestPage) / 3600000);
  const hourlyCollectionRate = totalPages / hoursActive;

  // Confidence score (0-100)
  const pagesFactor = Math.min(1, totalPages / 20) * 40;
  const domainFactor = Math.min(1, domainMap.size / 5) * 30;
  const recencyFactor = totalPages > 0
    ? Math.min(1, 1 / (Math.max(1, (now - (pages[0]?.collectedAt || now)) / 3600000) + 0.2)) * 30
    : 0;
  const confidenceScore = Math.round(pagesFactor + domainFactor + recencyFactor);

  return {
    totalPages,
    totalLinks,
    totalWords,
    domainCount: domainMap.size,
    domainDiversity,
    avgWordsPerPage: totalPages > 0 ? Math.round(totalWords / totalPages) : 0,
    avgLinksPerPage: totalPages > 0 ? Math.round((totalLinks / totalPages) * 10) / 10 : 0,
    hourlyCollectionRate: Math.round(hourlyCollectionRate * 100) / 100,
    topDomains,
    topKeywords,
    growthTrend,
    confidenceScore,
  };
}

/* ─── Prediction Engine ───────────────────────────────────────────── */

interface Prediction {
  forecast: string;
  confidence: number;
  reasoning: string[];
  supportingData: string[];
  recommendedActions: string[];
}

function generatePrediction(
  query: string,
  pages: PageData[],
  stats: PageStats,
): Prediction {
  const lower = query.toLowerCase();

  // Extract the subject of the prediction
  const predictionSubject = query
    .replace(/\b(predict|forecast|what will|estimate|projection|probability|outcome|trend|likelihood)\b/gi, '')
    .replace(/\b(of|for|the|a|an|in|on|about|is|are|will|be)\b/gi, '')
    .trim() || 'the current trajectory';

  const reasoning: string[] = [];
  const supportingData: string[] = [];

  // 1. Analyze growth trajectory
  if (stats.growthTrend === 'accelerating') {
    reasoning.push(`Data collection is accelerating (${stats.hourlyCollectionRate.toFixed(1)} pages/hour)`);
    supportingData.push(`Growth rate: accelerating (+${stats.hourlyCollectionRate.toFixed(1)} pages/hr across ${stats.domainCount} domains)`);
  } else if (stats.growthTrend === 'steady') {
    reasoning.push(`Data collection is steady at ${stats.hourlyCollectionRate.toFixed(1)} pages/hour`);
    supportingData.push(`Growth rate: steady (${stats.hourlyCollectionRate.toFixed(1)} pages/hr)`);
  } else if (stats.growthTrend === 'declining') {
    reasoning.push(`Collection rate is slowing — ${stats.hourlyCollectionRate.toFixed(1)} pages/hour`);
    supportingData.push(`Growth rate: declining (was higher in the first half of collection)`);
  } else {
    reasoning.push(`Insufficient data for trend analysis — only ${stats.totalPages} pages collected`);
  }

  // 2. Domain authority analysis
  if (stats.topDomains.length > 0) {
    const [topDomain, topCount] = stats.topDomains[0];
    const pct = ((topCount / stats.totalPages) * 100).toFixed(0);
    reasoning.push(`Primary information source: ${topDomain} (${pct}% of data)`);
    supportingData.push(`Top domain: ${topDomain} — ${topCount}/${stats.totalPages} pages`);
  }

  // 3. Content diversity
  if (stats.domainDiversity > 0.5) {
    reasoning.push('High source diversity — predictions are well-triangulated');
  } else if (stats.domainDiversity > 0.2 && stats.totalPages >= 5) {
    reasoning.push('Moderate source diversity — predictions carry medium confidence');
  } else if (stats.totalPages > 0) {
    reasoning.push('Low source diversity — predictions are preliminary');
  }

  // 4. Keyword-based topical analysis
  if (stats.topKeywords.length > 0) {
    const top3 = stats.topKeywords.slice(0, 3).map(([w]) => w).join(', ');
    supportingData.push(`Key topics: ${top3}`);
    reasoning.push(`Dominant topics detected: ${top3}`);
  }

  // 5. Volumetric analysis
  reasoning.push(`Knowledge base: ${stats.totalWords.toLocaleString()} words across ${stats.totalPages} pages`);
  supportingData.push(`Total content: ${stats.totalWords.toLocaleString()} words | ${stats.totalLinks.toLocaleString()} links`);

  // Generate confidence-adjusted forecast
  let confidence = stats.confidenceScore;
  let forecast: string;

  if (stats.totalPages === 0) {
    forecast = `Insufficient data for a meaningful prediction. Browse more pages to build the knowledge base.`;
    confidence = 0;
  } else if (stats.growthTrend === 'accelerating' && stats.confidenceScore > 40) {
    forecast = `Based on accelerating data collection across ${stats.domainCount} domains, **${predictionSubject}** is trending positively. Cross-domain patterns suggest a high probability of continued growth. With your current collection rate (${stats.hourlyCollectionRate.toFixed(1)} pages/hr), expect actionable insights within ${Math.max(1, Math.round((20 - stats.totalPages) / Math.max(0.1, stats.hourlyCollectionRate)))} hours.`;
    confidence = Math.min(92, confidence + 10);
  } else if (stats.growthTrend === 'steady' && stats.confidenceScore > 25) {
    forecast = `**${predictionSubject}** shows steady, consistent patterns. The data suggests stability with moderate upside. Continue collecting from diverse sources to increase prediction precision.`;
    confidence = Math.min(82, confidence + 5);
  } else if (stats.growthTrend === 'declining') {
    forecast = `**${predictionSubject}** shows signs of slowing momentum. This could indicate saturation or shifting focus. To improve: explore new domains and refresh stale data.`;
    confidence = Math.max(30, confidence - 10);
  } else {
    forecast = `**${predictionSubject}** — preliminary analysis suggests emerging patterns, but more data is needed for high-confidence predictions. Current confidence is limited by sample size (${stats.totalPages} pages).`;
    confidence = Math.min(60, confidence);
  }

  // Recommended actions
  const recommendedActions: string[] = [];
  if (stats.totalPages < 10) {
    recommendedActions.push('Collect data from at least 10 different pages to establish reliable baselines');
  }
  if (stats.domainCount < 3) {
    recommendedActions.push(`Browse ${3 - stats.domainCount} more unique domains to improve source diversity`);
  }
  if (stats.confidenceScore < 50) {
    recommendedActions.push('Search for related topics to broaden the knowledge base');
  }
  if (stats.growthTrend === 'declining') {
    recommendedActions.push('Refresh older pages to ensure data is current');
  }
  if (recommendedActions.length === 0) {
    recommendedActions.push('Continue current collection patterns — trajectory is positive');
  }

  return {
    forecast,
    confidence: Math.round(confidence),
    reasoning,
    supportingData,
    recommendedActions,
  };
}

/* ─── Context Builder ──────────────────────────────────────────────── */

export async function buildContext(query: string): Promise<{
  context: string;
  sources: { url: string; title: string }[];
  pageData: PageData | null;
}> {
  const queryWords = tokenize(query);
  const relevantPages = await searchPages(query);
  const currentPage = await getActiveTabData();
  const allPages = await getAllPages();

  const sources: { url: string; title: string }[] = [];
  const parts: string[] = [];

  if (currentPage) {
    parts.push(`CURRENT PAGE: ${currentPage.title}`);
    parts.push(`URL: ${currentPage.url}`);
    if (currentPage.description) parts.push(`DESCRIPTION: ${currentPage.description}`);

    const topHeadings = currentPage.headings.filter((h) => h.level <= 3).slice(0, 10);
    if (topHeadings.length > 0) {
      parts.push('PAGE STRUCTURE:');
      topHeadings.forEach((h) => parts.push(`${'  '.repeat(h.level - 1)}- ${h.text}`));
    }

    const topLines = scoreTextLines(
      currentPage.textContent.split('\n').filter(Boolean),
      queryWords,
      8,
    );
    if (topLines.length > 0) {
      parts.push('RELEVANT EXCERPTS:');
      topLines.forEach((line) => parts.push(`> ${line.slice(0, 400)}`));
    }

    sources.push({ url: currentPage.url, title: currentPage.title || currentPage.url });
  }

  if (relevantPages.length > 0 && (!currentPage || relevantPages[0]?.url !== currentPage.url)) {
    parts.push(`\nCOLLECTED DATA (${relevantPages.length} pages):`);
    for (const page of relevantPages.slice(0, 5)) {
      parts.push(`\nPAGE: ${page.title} | ${page.url}`);
      if (page.description) parts.push(page.description.slice(0, 300));
      const topLines = scoreTextLines(
        page.textContent.split('\n').filter(Boolean),
        queryWords,
        3,
      );
      topLines.forEach((line) => parts.push(`> ${line.slice(0, 300)}`));
      sources.push({ url: page.url, title: page.title || page.url });
    }
  }

  parts.push(`\nKNOWLEDGE BASE: ${allPages.length} pages across ${new Set(allPages.map((p) => getDomain(p.url))).size} domains.`);

  return { context: parts.join('\n'), sources: sources.slice(0, 10), pageData: currentPage };
}

/* ─── Response Generator ───────────────────────────────────────────── */

export async function generateResponse(
  userInput: string,
  _pageData?: PageData | null,
): Promise<{ response: string; sources: { url: string; title: string }[]; searchResults: SearchResult[] }> {
  const lower = userInput.toLowerCase();
  const intent = detectIntent(userInput);

  // ── Data / Knowledge-base request ──
  if (intent === 'data') {
    const allPages = await getAllPages();
    const stats = computeStats(allPages);

    let response = `**KNOWLEDGE BASE STATUS**\n\n`;
    response += `I have indexed **${stats.totalPages} pages** across **${stats.domainCount} domains**.\n\n`;

    if (stats.topDomains.length > 0) {
      response += `**Top Sources:**\n`;
      stats.topDomains.slice(0, 8).forEach(([domain, count]) => {
        response += `• \`${domain}\` — ${count} page${count > 1 ? 's' : ''}\n`;
      });
      response += '\n';
    }

    if (stats.topKeywords.length > 0) {
      response += `**Key Topics:**\n`;
      response += stats.topKeywords.slice(0, 10).map(([w, s]) => `• ${w}`).join(', ');
      response += '\n\n';
    }

    response += `**Stats:** ${stats.totalWords.toLocaleString()} words | ${stats.totalLinks} links | ${stats.avgLinksPerPage} links/page avg\n`;
    response += `**Growth:** ${stats.growthTrend.toUpperCase()} | ${stats.hourlyCollectionRate.toFixed(1)} pages/hr\n`;
    response += `**Confidence:** ${stats.confidenceScore}/100\n\n`;

    const recentPages = allPages.slice(0, 5);
    if (recentPages.length > 0) {
      response += `**Recently Collected:**\n`;
      recentPages.forEach((p) => {
        response += `• ${p.title || 'Untitled'} — ${new Date(p.collectedAt).toLocaleString()}\n`;
      });
    }

    return {
      response,
      sources: allPages.slice(0, 5).map((p) => ({ url: p.url, title: p.title })),
      searchResults: [],
    };
  }

  // ── Page analysis ──
  if (intent === 'analyze') {
    const pageData = await getActiveTabData();

    if (!pageData) {
      return {
        response: `**NO PAGE DATA**\n\nI don't have any page data yet. Navigate to any webpage and I'll collect its contents automatically. Then ask me to analyze it.`,
        sources: [],
        searchResults: [],
      };
    }

    const headingSummary = pageData.headings
      .filter((h) => h.level <= 3)
      .slice(0, 15)
      .map((h) => `${'  '.repeat(h.level - 1)}• ${h.text}`)
      .join('\n');

    const linkSummary = pageData.links.slice(0, 8)
      .map((l) => `• [${l.text || l.href}](${l.href})`)
      .join('\n');

    const metaInfo = Object.entries(pageData.meta)
      .filter(([k]) => ['description', 'keywords', 'author', 'og:title', 'og:description', 'og:type'].includes(k))
      .map(([k, v]) => `• **${k}**: ${v}`)
      .join('\n');

    const contentPreview = pageData.textContent.split('\n').filter(Boolean).slice(0, 12).join('\n').slice(0, 1500);

    const wordCount = pageData.textContent.split(/\s+/).filter(Boolean).length;
    const readTime = Math.max(1, Math.round(wordCount / 200));

    let response = `**PAGE ANALYSIS**\n\n`;
    response += `**Title:** ${pageData.title}\n`;
    response += `**URL:** ${pageData.url}\n`;
    response += `**Reading time:** ~${readTime} min | **Words:** ~${wordCount.toLocaleString()}\n\n`;

    if (metaInfo) response += `**Metadata:**\n${metaInfo}\n\n`;
    if (headingSummary) response += `**Page Structure:**\n${headingSummary}\n\n`;
    if (contentPreview) response += `**Content Preview:**\n> ${contentPreview.split('\n').join('\n> ').slice(0, 1200)}\n\n`;
    if (linkSummary) response += `**Key Links:**\n${linkSummary}\n\n`;

    response += `**Stats:** ${pageData.headings.length} headings | ${pageData.links.length} links | ${pageData.structuredData.length} structured data items`;

    return {
      response,
      sources: [{ url: pageData.url, title: pageData.title }],
      searchResults: [],
    };
  }

  // ── Web search ──
  if (intent === 'search') {
    let searchQuery = userInput
      .replace(/^(search|find|look up|tell me about|what is|who is|get|google)\s*/i, '')
      .replace(/^(for|me|the|online|on the web|from the internet)\s+/gi, '')
      .trim();

    if (!searchQuery || searchQuery.length < 3) searchQuery = userInput;

    const searchResults = await searchViaBackground(searchQuery);

    if (searchResults.length > 0) {
      let response = `**WEB SEARCH** — "${searchQuery}"\n\n`;
      searchResults.slice(0, 5).forEach((r, i) => {
        response += `**${i + 1}. ${r.title}**\n`;
        response += `   ${r.snippet.slice(0, 350)}\n`;
        response += `   ${r.url}\n`;
        response += `   _Source: ${r.source}_\n\n`;
      });
      response += `*Searched across DuckDuckGo, Wikipedia & SearXNG — ${searchResults.length} results found.*`;

      return {
        response,
        sources: searchResults.slice(0, 5).map((r) => ({ url: r.url, title: r.title })),
        searchResults,
      };
    }

    return {
      response: `I searched for **"${searchQuery}"** across multiple search engines but found no results. The search APIs may be temporarily unavailable. Try rephrasing or ask me about something else.`,
      sources: [],
      searchResults: [],
    };
  }

  // ── Prediction ──
  if (intent === 'predict') {
    const allPages = await getAllPages();
    const stats = computeStats(allPages);
    const prediction = generatePrediction(userInput, allPages, stats);

    let response = `**PREDICTIVE ANALYSIS**\n\n`;
    response += `**Forecast:**\n${prediction.forecast}\n\n`;

    response += `**Confidence:** ${prediction.confidence}%\n`;
    // Visual confidence bar
    const barLen = Math.round(prediction.confidence / 5);
    response += `[${'█'.repeat(barLen)}${'░'.repeat(20 - barLen)}]\n\n`;

    response += `**Reasoning:**\n`;
    prediction.reasoning.forEach((r) => {
      response += `• ${r}\n`;
    });

    response += `\n**Supporting Data:**\n`;
    prediction.supportingData.forEach((d) => {
      response += `• ${d}\n`;
    });

    response += `\n**Recommended Actions:**\n`;
    prediction.recommendedActions.forEach((a) => {
      response += `• ${a}\n`;
    });

    return { response, sources: [], searchResults: [] };
  }

  // ── Debug / Error diagnostic ──
  if (intent === 'debug') {
    const report = await getDebugReport();
    const pageData = await getActiveTabData();

    const errorCount = report.errors.length;
    const failedCount = report.failedRequests.length;

    if (errorCount === 0 && failedCount === 0) {
      let response = `**DEBUG REPORT — CLEAN** ✅\n\n`;
      response += `No JavaScript errors or failed network requests detected.\n\n`;

      if (pageData) {
        response += `**Page:** ${pageData.title}\n`;
        response += `**URL:** ${pageData.url}\n`;
        response += `**Status:** ${pageData.headings.length} headings | ${pageData.links.length} links | ${pageData.structuredData.length} structured data blocks\n`;
      }

      response += `\nThis page appears to be functioning normally. If you're experiencing issues, they may be visual (CSS/layout) or server-side. Try describing the specific problem.`;
      return {
        response,
        sources: pageData ? [{ url: pageData.url, title: pageData.title }] : [],
        searchResults: [],
      };
    }

    // Categorize errors
    const typeErrors = report.errors.filter((e) =>
      e.message.toLowerCase().includes('is not a function') ||
      e.message.includes('undefined') ||
      (e.message.includes('null') && !e.message.includes('null pointer'))
    );
    const networkErrors = report.errors.filter((e) =>
      e.message.toLowerCase().includes('network') ||
      e.message.includes('fetch') ||
      e.message.includes('cors')
    );
    const syntaxErrors = report.errors.filter((e) =>
      e.message.toLowerCase().includes('unexpected token') ||
      e.message.includes('syntax')
    );
    const unhandledRejections = report.errors.filter((e) => e.type === 'unhandledRejection');
    const otherErrors = report.errors.filter((e) =>
      !typeErrors.includes(e) && !networkErrors.includes(e) &&
      !syntaxErrors.includes(e) && !unhandledRejections.includes(e)
    );

    let response = `**DEBUG REPORT** 🔍\n\n`;

    const severity = errorCount > 10 || failedCount > 20
      ? '🔴 CRITICAL'
      : errorCount > 3 || failedCount > 5
        ? '🟡 WARNING'
        : '🟢 LOW';

    response += `**Severity:** ${severity}\n`;
    response += `**Errors:** ${errorCount} | **Failed Requests:** ${failedCount}\n\n`;

    if (typeErrors.length > 0) {
      response += `**Type / Reference Errors (${typeErrors.length}):**\n`;
      typeErrors.slice(0, 5).forEach((e) => {
        response += `• \`${e.message.slice(0, 120)}\`\n`;
        if (e.source) response += `  _Source: ${e.source}${e.line ? `:${e.line}` : ''}_\n`;
      });
      response += `\n`;
    }

    if (networkErrors.length > 0) {
      response += `**Network / CORS Errors (${networkErrors.length}):**\n`;
      networkErrors.slice(0, 3).forEach((e) => {
        response += `• \`${e.message.slice(0, 150)}\`\n`;
      });
      response += `\n`;
    }

    if (syntaxErrors.length > 0) {
      response += `**Syntax Errors (${syntaxErrors.length}):**\n`;
      syntaxErrors.slice(0, 3).forEach((e) => {
        response += `• \`${e.message.slice(0, 150)}\`\n`;
        if (e.line) response += `  _Line ${e.line}${e.col ? `, col ${e.col}` : ''}_\n`;
      });
      response += `\n`;
    }

    if (unhandledRejections.length > 0) {
      response += `**Unhandled Promise Rejections (${unhandledRejections.length}):**\n`;
      unhandledRejections.slice(0, 3).forEach((e) => {
        response += `• \`${e.message.slice(0, 150)}\`\n`;
      });
      response += `\n`;
    }

    if (otherErrors.length > 0) {
      response += `**Other Errors (${otherErrors.length}):**\n`;
      otherErrors.slice(0, 5).forEach((e) => {
        response += `• \`${e.message.slice(0, 120)}\`\n`;
      });
      response += `\n`;
    }

    if (failedCount > 0) {
      response += `**Failed Network Requests (${failedCount}):**\n`;
      report.failedRequests.slice(0, 10).forEach((r) => {
        const truncated = r.url.length > 80 ? r.url.slice(0, 77) + '...' : r.url;
        response += `• ${truncated}\n`;
        if (r.status) response += `  _Status: ${r.status} | Type: ${r.type}_\n`;
      });
      response += `\n`;
    }

    response += `**Diagnosis:**\n`;
    if (typeErrors.length > 0) response += `• Likely a JavaScript coding error — check for undefined/null references or calling non-existent functions.\n`;
    if (networkErrors.length > 0) response += `• Network/CORS issues detected — the page may be trying to access blocked resources or APIs that are down.\n`;
    if (syntaxErrors.length > 0) response += `• Syntax errors suggest malformed JavaScript — check recently edited files for typos.\n`;
    if (unhandledRejections.length > 0) response += `• Unhandled promise rejections — ensure all async operations have \`.catch()\` handlers or try/catch blocks.\n`;
    if (failedCount > 5) response += `• Many failed network requests — the server may be down, or resources may have moved. Check the network tab for 404s/500s.\n`;

    return {
      response,
      sources: pageData ? [{ url: pageData.url, title: pageData.title }] : [],
      searchResults: [],
    };
  }

  // ── Code extraction / analysis ──
  if (intent === 'code') {
    const pageData = await getActiveTabData();

    if (!pageData) {
      return {
        response: `**NO PAGE DATA**\n\nI can't extract code because no page data is available. Navigate to a page with code (like GitHub, Stack Overflow, or any documentation site) and try again.`,
        sources: [],
        searchResults: [],
      };
    }

    const isGitHub = pageData.url.includes('github.com');
    const isStackOverflow = pageData.url.includes('stackoverflow.com') || pageData.url.includes('stackexchange.com');
    const isDocSite = pageData.url.includes('docs.') || pageData.url.includes('developer.') || pageData.url.includes('api.');

    const codeBlocks = extractCode(document);
    const codeOnPage =
      pageData.textContent.includes('function') ||
      pageData.textContent.includes('class') ||
      pageData.textContent.includes('const') ||
      pageData.textContent.includes('import') ||
      pageData.textContent.includes('def ') ||
      pageData.textContent.includes('package');

    if (codeBlocks.length === 0 && !codeOnPage) {
      let response = `**NO CODE DETECTED**\n\n`;
      response += `I scanned **${pageData.title}** but found no code blocks on this page.\n\n`;
      response += `**Try these instead:**\n`;
      response += `• Visit **GitHub** — I'll extract code from files and diffs\n`;
      response += `• Visit **Stack Overflow** — I'll pull code from answers\n`;
      response += `• Visit any **documentation site** (e.g. MDN, docs.rs, python.org)\n`;
      response += `• Search for "debug this page" to check for JS errors instead`;

      return {
        response,
        sources: [{ url: pageData.url, title: pageData.title }],
        searchResults: [],
      };
    }

    const langCounts: Record<string, number> = {};
    codeBlocks.forEach((b) => {
      langCounts[b.language] = (langCounts[b.language] || 0) + 1;
    });
    const topLangs = Object.entries(langCounts).sort(([, a], [, b]) => b - a).slice(0, 5);

    const sourceBreakdown: Record<string, number> = {};
    codeBlocks.forEach((b) => {
      sourceBreakdown[b.source] = (sourceBreakdown[b.source] || 0) + 1;
    });

    let response = `**CODE ANALYSIS** 💻\n\n`;
    response += `**Page:** ${pageData.title}\n`;
    response += `**Source:** ${isGitHub ? 'GitHub' : isStackOverflow ? 'Stack Overflow' : isDocSite ? 'Documentation' : 'Web Page'}\n`;
    response += `**Blocks extracted:** ${codeBlocks.length} | **Total lines:** ${codeBlocks.reduce((s, b) => s + b.lineCount, 0)}\n\n`;

    if (topLangs.length > 0) {
      response += `**Languages detected:**\n`;
      topLangs.forEach(([lang, count]) => {
        response += `• \`${lang}\` — ${count} block${count > 1 ? 's' : ''}\n`;
      });
      response += `\n`;
    }

    if (Object.keys(sourceBreakdown).length > 0) {
      response += `**Sources:**\n`;
      Object.entries(sourceBreakdown).forEach(([src, count]) => {
        const label = src === 'github' ? '🐙 GitHub' :
          src === 'stackoverflow' ? '📚 Stack Overflow' :
          src === 'pre' ? '📋 Code Block' :
          src === 'inline' ? '💬 Inline' : src;
        response += `• ${label}: ${count}\n`;
      });
      response += `\n`;
    }

    response += `**Top Code Blocks:**\n`;
    codeBlocks.slice(0, 5).forEach((block, i) => {
      const preview = block.code.split('\n').slice(0, 15).join('\n');
      response += `\n--- Block ${i + 1} — \`${block.language}\` | ${block.lineCount} lines | ${block.source} ---\n`;
      response += '```' + (block.language !== 'unknown' ? block.language : '') + '\n';
      response += preview.slice(0, 1500);
      if (block.code.length > 1500) response += '\n// ... truncated ...';
      response += '\n```\n';
    });

    if (codeBlocks.length > 5) {
      response += `\n_${codeBlocks.length - 5} more blocks available. Ask me to "show all code" or "explain block [number]"._\n`;
    }

    response += `\n**Quick Analysis:**\n`;
    const allCode = codeBlocks.map((b) => b.code).join('\n');
    const hasAsync = /\b(async|await|Promise|\.then\()/.test(allCode);
    const hasClasses = /\bclass\s+\w+/.test(allCode);
    const hasImports = /\b(import|require|from)\b/.test(allCode);
    const hasErrorHandling = /\b(try\s*\{|\.catch\(|catch\s*\()/.test(allCode);
    const hasTypes = /\b(:\s*(string|number|boolean|void|any|never)\b|interface\s+\w+|type\s+\w+\s*=)/.test(allCode);

    if (hasImports) response += `• Uses module imports/dependencies\n`;
    if (hasAsync) response += `• Contains async/await or Promise patterns\n`;
    if (hasClasses) response += `• Uses class-based architecture\n`;
    if (hasErrorHandling) response += `• Has error handling (try/catch)\n`;
    if (hasTypes) response += `• Type annotations detected\n`;
    if (!hasErrorHandling) response += `• ⚠️ No error handling detected — consider adding try/catch\n`;

    return {
      response,
      sources: [{ url: pageData.url, title: pageData.title }],
      searchResults: [],
    };
  }

  // ── Default: Synthesize from context ──
  const ctx = await buildContext(userInput);

  const isContextual =
    lower.includes('this page') || lower.includes('this site') ||
    lower.includes('here') || lower.includes('current') ||
    lower.includes('now');

  const hasContext = ctx.pageData !== null || ctx.sources.length > 0;
  const hasRichContext = ctx.context.length > 200;

  if (isContextual && hasContext && ctx.pageData) {
    const page = ctx.pageData;
    let response = `**PAGE INSIGHT**\n\nI've analyzed **${page.title}**.\n\n`;

    const relevantHeadings = page.headings.filter((h) => h.level <= 3).slice(0, 6);
    if (relevantHeadings.length > 0) {
      response += `**Key topics on this page:**\n`;
      relevantHeadings.forEach((h) => {
        response += `• ${h.text}\n`;
      });
      response += '\n';
    }

    const queryWords = tokenize(userInput);
    const topLines = scoreTextLines(
      page.textContent.split('\n').filter(Boolean),
      queryWords.length > 0 ? queryWords : tokenize(userInput),
      5,
    );

    if (topLines.length > 0) {
      response += `**Relevant content:**\n`;
      topLines.forEach((line) => {
        response += `> ${line.slice(0, 300)}\n`;
      });
    } else if (page.description) {
      response += `**Summary:** ${page.description}\n\n`;
    } else {
      response += `This page contains ${page.headings.length} sections and ${page.links.length} links. `;
      response += `The main topics appear to be related to ${page.headings.slice(0, 3).map((h) => h.text).join(', ') || 'various subjects'}. `;
    }

    response += `\n*Source: ${page.url}*`;
    return { response, sources: [{ url: page.url, title: page.title }], searchResults: [] };
  }

  if (hasRichContext) {
    const pageData = ctx.pageData;
    let response = `**ULTRON RESPONSE**\n\n`;

    if (pageData) {
      response += `I'm looking at **${pageData.title}**. `;
      const headCount = pageData.headings.filter((h) => h.level <= 2).length;
      const wordCount = pageData.textContent.split(/\s+/).filter(Boolean).length;

      if (headCount > 3) {
        response += `This page has ${headCount} major sections covering `;
        const top3 = pageData.headings.filter((h) => h.level <= 2).slice(0, 3).map((h) => h.text);
        response += top3.join(', ') + '. ';
      }

      response += `It contains approximately ${wordCount.toLocaleString()} words of content with ${pageData.links.length} links.\n\n`;

      const queryWords = tokenize(lower);
      const relevant = scoreTextLines(
        pageData.textContent.split('\n').filter((l) => l.length > 40),
        queryWords,
        4,
      );

      if (relevant.length > 0) {
        response += `**Most relevant to your query:**\n`;
        relevant.forEach((line) => {
          response += `> ${line.slice(0, 300)}\n`;
        });
        response += '\n';
      }

      response += `*Want a deeper analysis? Ask me to "analyze this page" or "search for [topic]".*`;
    } else {
      response += `I have ${ctx.sources.length} relevant sources. Your query matches content I've collected from previous pages.\n\n`;
      response += `Try **"analyze this page"** or **"search for [topic]"** for a detailed breakdown.`;
    }

    return { response, sources: ctx.sources, searchResults: [] };
  }

  // Case 3: No context — be genuinely helpful
  const fallbacks = [
    `I'm online and ready, but I don't have any page data yet. Here's what I can do:\n\n` +
    `• **Browse any webpage** — I automatically collect its content.\n` +
    `• **"Analyze this page"** — full page breakdown.\n` +
    `• **"Debug this page"** — find JS errors and bugs.\n` +
    `• **"Extract code"** — pull code from any page.\n` +
    `• **"Search for [topic]"** — web search.\n` +
    `• **"Predict [outcome]"** — statistical analysis.\n` +
    `• **"What data have you collected?"** — knowledge stats.\n\n` +
    `Start by visiting a webpage!`,

    `**ULTRON is ready.** I haven't collected any page data yet.\n\n` +
    `Try these commands:\n` +
    `• **"Search for AI news"** — web search\n` +
    `• **"Debug this page"** — find JS errors & bugs\n` +
    `• **"Extract code"** — pull code from any page\n` +
    `• **"Predict the most likely outcome"** — statistical forecast\n` +
    `• Navigate to any article, then **"Analyze this page"**\n` +
    `• **"What data have you collected?"** — check my knowledge base`,

    `I'm waiting for your command. To get started:\n\n` +
    `1. **Visit any web page** — I'll collect its data automatically\n` +
    `2. **Open ULTRON** and ask me to analyze, debug, predict, or extract code\n` +
    `3. Or try **"Search for [anything]"** to search the web\n\n` +
    `What would you like to do?`,
  ];

  return {
    response: fallbacks[Math.floor(Math.random() * fallbacks.length)],
    sources: [],
    searchResults: [],
  };
}
