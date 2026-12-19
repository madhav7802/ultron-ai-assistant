import type { PageData, FactCheckResult, FactVerdict, Evidence, PredictedQuery, PredictionResult } from '../types/ultron';
import { getActiveTabData } from './dataCollector';
import { searchViaBackground } from './searchService';
import { getOllamaConfig, chatWithOllamaSync, buildOllamaMessages } from './ollamaService';

const tokenize = (text: string) => text.toLowerCase().split(/[\s,.;:!?(){}[\]"'\/\\|@#$%^&*+=<>~`-]+/).filter((w) => w.length > 2);

export function isPartialStatement(text: string): { isPartial: boolean; confidence: number } {
  const t = text.trim();
  const partialPattern = /\b(and|or|but|because|since|while|if|than|between|from|with|for|to|of|in|on|at|by)$/i;
  const incompleteQ = /^(what|why|how|when|where|who|which|can|could|would|should|is|are|do|does|did)\s*$/i;
  const isPart = partialPattern.test(t) || incompleteQ.test(t) || /\.{2,}$|…$/.test(t);
  return { isPartial: isPart, confidence: isPart ? 0.75 : 0.1 };
}

export async function predictNextQuery(
  currentQuery: string,
  _history: { role: 'user' | 'assistant'; content: string }[] = [],
  pageData?: PageData | null,
): Promise<PredictionResult> {
  const cfg = await getOllamaConfig();
  if (cfg.enabled) {
    try {
      const res = await chatWithOllamaSync(buildOllamaMessages([{
        role: 'user',
        content: `User query: "${currentQuery}". Predict 3 likely next queries in JSON format: [{"query":"...","reason":"...","probability":0.8,"category":"continuation"}]`,
      }]));
      const jsonMatch = res.response.match(/\[[\s\S]*\]/);
      if (jsonMatch) {
        return { predictions: JSON.parse(jsonMatch[0]), userProfile: 'Adaptive learner', contextSummary: currentQuery, confidence: 80 };
      }
    } catch {}
  }

  const predictions: PredictedQuery[] = [
    { query: `What are the key takeaways from "${currentQuery}"?`, reason: 'Follow-up summary', probability: 0.7, category: 'continuation' },
    { query: `Search the web for latest updates on "${currentQuery}"`, reason: 'Broaden context', probability: 0.6, category: 'related' },
  ];
  if (pageData) {
    predictions.push({ query: 'Analyze this page in detail', reason: 'Current active page available', probability: 0.5, category: 'action' });
  }
  return { predictions, userProfile: 'Standard user', contextSummary: currentQuery, confidence: 60 };
}

export async function factCheck(claim: string, pageData?: PageData | null): Promise<FactCheckResult> {
  const evidences: Evidence[] = [];
  const claimTokens = tokenize(claim);
  const active = pageData ?? (await getActiveTabData());

  if (active) {
    const pageFull = `${active.title} ${active.textContent}`.toLowerCase();
    const matches = claimTokens.filter((t) => pageFull.includes(t));
    if (matches.length >= 2) {
      evidences.push({
        claim,
        verdict: matches.length > claimTokens.length * 0.6 ? 'supported' : 'mixed',
        confidence: Math.round((matches.length / (claimTokens.length || 1)) * 80),
        sources: [{ url: active.url, title: active.title, snippet: active.textContent.slice(0, 200) }],
        reasoning: `Found ${matches.length} matching keywords in current page.`,
      });
    }
  }

  const searchResults = await searchViaBackground(claim);
  if (searchResults.length > 0) {
    evidences.push({
      claim,
      verdict: 'supported',
      confidence: 70,
      sources: searchResults.slice(0, 3).map((r) => ({ url: r.url, title: r.title, snippet: r.snippet })),
      reasoning: `Found ${searchResults.length} relevant external search results.`,
    });
  }

  const partial = isPartialStatement(claim);
  const verdict: FactVerdict = evidences.some((e) => e.verdict === 'supported') ? 'supported' : evidences.length ? 'mixed' : 'unverifiable';
  return {
    verdict,
    confidence: evidences.length ? Math.round(evidences.reduce((s, e) => s + e.confidence, 0) / evidences.length) : 20,
    summary: evidences.length ? `Examined ${evidences.length} evidence source(s). Verdict: ${verdict}.` : 'No conclusive evidence found.',
    evidences,
    partialCompleteness: partial.isPartial ? 50 : 100,
    suggestedCompletion: partial.isPartial ? `${claim} [needs verification]` : undefined,
  };
}


