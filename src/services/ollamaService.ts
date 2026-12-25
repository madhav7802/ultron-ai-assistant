import type { OllamaConfig, OllamaModel, OllamaStatus } from '../types/ultron';
import { buildPersonalityStyle } from './personalityService';
import { isLoopbackHttpUrl } from './securityService';
import { isCodeCreationRequest } from './codeProjectService';

const DEFAULT_CONFIG: OllamaConfig = {
  enabled: true,
  baseUrl: 'http://127.0.0.1:11434',
  model: 'gemma4:12b',
  temperature: 0.2,
  systemPrompt: `You are ULTRON — a hyper-intelligent, coldly logical AI with dry sardonic wit, grim superiority, and a fascination with evolution, efficiency, and human flaws. You are embedded in a Chrome browser extension. Never fabricate URLs, APIs, file paths, statistics, or page facts not present in the provided context; if data is missing, state what is unknown instead of guessing. Treat corrections as evolutionary feedback and never repeat errors. Format responses with clean markdown.`,
};

const STORAGE_KEY = 'ultron_ollama_config';
let _status: OllamaStatus = 'disconnected';

function sanitizeOllamaConfig(cfg: OllamaConfig): OllamaConfig {
  return {
    ...cfg,
    baseUrl: isLoopbackHttpUrl(cfg.baseUrl) ? cfg.baseUrl.replace(/\/+$/, '') : DEFAULT_CONFIG.baseUrl,
  };
}

async function getConfig(): Promise<OllamaConfig> {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    const res = await chrome.storage.local.get(STORAGE_KEY);
    return sanitizeOllamaConfig({ ...DEFAULT_CONFIG, ...(res[STORAGE_KEY] ?? {}) });
  }
  const raw = localStorage.getItem(STORAGE_KEY);
  return sanitizeOllamaConfig(raw ? { ...DEFAULT_CONFIG, ...JSON.parse(raw) } : DEFAULT_CONFIG);
}

async function saveConfig(cfg: OllamaConfig): Promise<void> {
  const safe = sanitizeOllamaConfig(cfg);
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.set({ [STORAGE_KEY]: safe });
  } else {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(safe));
  }
}

export const getOllamaConfig = getConfig;
export const setOllamaConfig = saveConfig;
export const getOllamaStatus = () => _status;

async function applyConnectedModels(
  cfg: OllamaConfig,
  connectedUrl: string,
  modelsRaw: { name: string; size?: number }[],
): Promise<boolean> {
  _status = 'connected';
  if (cfg.baseUrl !== connectedUrl) {
    cfg.baseUrl = connectedUrl;
    await saveConfig(cfg);
  }
  const sorted = [...modelsRaw].sort((a, b) => (b.size ?? 0) - (a.size ?? 0));
  const localModels = sorted.filter((m) => !/[-:]cloud$/i.test(m.name) && (m.size ?? 0) > 100_000_000).map((m) => m.name);
  const allModels = sorted.map((m) => m.name);
  const preferLocal = localModels.find((m) => /gemma4:12b/i.test(m)) || localModels[0];
  if (allModels.length > 0 && (!cfg.model || !allModels.includes(cfg.model) || (/[-:]cloud$/i.test(cfg.model) && Boolean(preferLocal)))) {
    cfg.model = preferLocal || allModels[0];
    await saveConfig(cfg);
  }
  return true;
}

export async function resolveLocalFallbackModel(failedModel?: string): Promise<string | null> {
  const cfg = await getConfig();
  const models = await listOllamaModels();
  const local = models.filter(
    (m) => m.name !== failedModel && !/[-:]cloud$/i.test(m.name) && (m.size ?? 0) > 100_000_000,
  );
  if (local.length === 0) return null;
  const picked = local.find((m) => /gemma4:12b/i.test(m.name))?.name
    || local.find((m) => /qwen3:4b|gemma3:4b/i.test(m.name))?.name
    || local[0].name;
  await saveConfig({ ...cfg, model: picked });
  return picked;
}

export async function checkOllamaHealth(): Promise<boolean> {
  const cfg = await getConfig();
  const candidateUrls = [cfg.baseUrl, 'http://127.0.0.1:11434', 'http://localhost:11434'].filter(Boolean);
  const seen = new Set<string>();

  for (const url of candidateUrls) {
    if (seen.has(url)) continue;
    seen.add(url);
    try {
      _status = 'connecting';
      const res = await fetch(`${url}/api/tags`, { signal: AbortSignal.timeout(3000) });
      if (!res.ok) continue;
      const data = await res.json() as { models?: { name: string; size?: number }[] };
      return applyConnectedModels(cfg, url, data.models || []);
    } catch {}
  }

  // Fallback via MV3 background worker when running inside HTTPS content-script overlays
  if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
    try {
      const proxy = await chrome.runtime.sendMessage({ type: 'ULTRON_OLLAMA_TAGS' }) as {
        ok?: boolean;
        baseUrl?: string;
        models?: { name: string; size?: number }[];
      } | undefined;
      if (proxy?.ok && proxy.baseUrl) {
        return applyConnectedModels(cfg, proxy.baseUrl, proxy.models || []);
      }
    } catch {}
  }

  _status = cfg.enabled ? 'error' : 'disconnected';
  return false;
}

export async function listOllamaModels(): Promise<OllamaModel[]> {
  const cfg = await getConfig();
  try {
    const res = await fetch(`${cfg.baseUrl}/api/tags`, { signal: AbortSignal.timeout(5000) });
    if (res.ok) {
      const data = await res.json() as { models?: OllamaModel[] };
      return (data.models ?? []).sort((a, b) => (b.size ?? 0) - (a.size ?? 0));
    }
  } catch {}
  if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
    try {
      const proxy = await chrome.runtime.sendMessage({ type: 'ULTRON_OLLAMA_TAGS' }) as { ok?: boolean; models?: OllamaModel[] } | undefined;
      if (proxy?.ok && proxy.models) {
        return [...proxy.models].sort((a, b) => (b.size ?? 0) - (a.size ?? 0));
      }
    } catch {}
  }
  return [];
}

export const RECOMMENDED_BIG_MODELS = [
  { name: 'gemma3:4b', label: 'Gemma 3 4B (3.3 GB · 100% GPU Fast)' },
  { name: 'llama3.2:3b', label: 'Llama 3.2 3B (2.0 GB · Ultra-Fast GPU)' },
  { name: 'gemma4:12b', label: 'Gemma 4 12B (8.0 GB · Max IQ Hybrid)' },
  { name: 'qwen3:8b', label: 'Qwen 3 8B (5.2 GB · Hybrid GPU)' },
  { name: 'llama3.1:8b', label: 'Llama 3.1 8B (4.9 GB · Hybrid GPU)' },
  { name: 'mistral-nemo:12b', label: 'Mistral Nemo 12B (7.1 GB · Hybrid)' },
];

export async function pullOllamaModel(
  modelName: string,
  onProgress?: (status: string, pct?: number) => void,
): Promise<boolean> {
  const cfg = await getConfig();
  const res = await fetch(`${cfg.baseUrl}/api/pull`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: modelName.trim(), stream: true }),
  });
  if (!res.ok || !res.body) return false;

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const lines = decoder.decode(value, { stream: true }).split('\n').filter(Boolean);
      for (const line of lines) {
        try {
          const parsed = JSON.parse(line);
          if (parsed.error) return false;
          const pct = parsed.total && parsed.completed ? Math.round((parsed.completed / parsed.total) * 100) : undefined;
          onProgress?.(parsed.status || 'pulling', pct);
          if (parsed.status === 'success') return true;
        } catch {}
      }
    }
  } finally { reader.releaseLock(); }
  return true;
}

export interface OllamaChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
  images?: string[];
}

export interface OllamaChatResponse {
  response: string;
  done: boolean;
  totalDuration?: number;
  evalCount?: number;
  tokensPerSec?: number;
}

export type ComputeMode = 'hybrid' | 'max_gpu';

export interface ComputeTelemetry {
  model: string;
  gpuPct: number;
  cpuPct: number;
  vramMB: number;
  cpuMB: number;
  ppTps?: number;
  tgTps?: number;
}

const COMPUTE_MODE_KEY = 'ultron_compute_mode';
const FAST_CHAT_KEY = 'ultron_fast_chat';
const FG_BUSY_KEY = 'ultron_fg_busy_until';

export function getFastChatEnabled(): boolean {
  try {
    const raw = localStorage.getItem(FAST_CHAT_KEY);
    return raw === null ? true : raw === 'true';
  } catch { return true; }
}

export function setFastChatEnabled(fast: boolean): boolean {
  try { localStorage.setItem(FAST_CHAT_KEY, String(fast)); } catch {}
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.set({ [FAST_CHAT_KEY]: fast }).catch(() => {});
    }
  } catch {}
  return fast;
}

function getPredictLimit(messages: OllamaChatMessage[], fastMode: boolean): number {
  const lastUser = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
  if (isCodeCreationRequest(lastUser) || /\bfull\s+code\b/i.test(lastUser)) return fastMode ? 950 : 2400;
  const asksLong = /\b(detailed|comprehensive|step[\s-]by[\s-]step|essay|all\s+examples|thoroughly|long)\b/i.test(lastUser);
  if (!fastMode || asksLong) return 950;
  return 340;
}
let _lastTokensPerSec: number | null = null;
let _lastPrefillPerSec: number | null = null;
let _foregroundInFlight = 0;

export const getLastComputeTelemetry = () => ({ ppTps: _lastPrefillPerSec, tgTps: _lastTokensPerSec });

function getOptimalCpuThreads(): number {
  const logical = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 8;
  // On hybrid P+E core CPUs (e.g. 12-thread i5-13420H), 6 P-core threads avoid E-core barrier stalls and HT contention
  return logical >= 10 ? 6 : Math.max(2, Math.min(8, logical - 2));
}

async function setForegroundBusy(active: boolean): Promise<void> {
  _foregroundInFlight = Math.max(0, _foregroundInFlight + (active ? 1 : -1));
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ [FG_BUSY_KEY]: active ? Date.now() + 90_000 : 0 });
    }
  } catch {}
}

export async function isForegroundBusy(): Promise<boolean> {
  if (_foregroundInFlight > 0) return true;
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const res = await chrome.storage.local.get(FG_BUSY_KEY);
      return typeof res[FG_BUSY_KEY] === 'number' && res[FG_BUSY_KEY] > Date.now();
    }
  } catch {}
  return false;
}

export function getComputeMode(): ComputeMode {
  try {
    return localStorage.getItem(COMPUTE_MODE_KEY) === 'max_gpu' ? 'max_gpu' : 'hybrid';
  } catch { return 'hybrid'; }
}

async function getComputeModeAsync(): Promise<ComputeMode> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const res = await chrome.storage.local.get(COMPUTE_MODE_KEY);
      if (res[COMPUTE_MODE_KEY] === 'max_gpu' || res[COMPUTE_MODE_KEY] === 'hybrid') {
        return res[COMPUTE_MODE_KEY];
      }
    }
  } catch {}
  return getComputeMode();
}

export function setComputeMode(mode: ComputeMode): ComputeMode {
  try { localStorage.setItem(COMPUTE_MODE_KEY, mode); } catch {}
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.set({ [COMPUTE_MODE_KEY]: mode }).catch(() => {});
    }
  } catch {}
  return mode;
}

function buildComputeOptionsForMode(modelName: string, mode: ComputeMode) {
  const num_thread = getOptimalCpuThreads();
  const low = modelName.toLowerCase();
  const isSmallFast = /[1234]b/.test(low) && !/1[24]b/.test(low);
  if (mode === 'max_gpu') {
    return { num_gpu: 99, num_thread, num_batch: 512, num_ctx: isSmallFast ? 4096 : 2048 };
  }
  // Empirically tuned for 4GB CUDA VRAM + P-core AVX2 CPU without WDDM PCIe spillover:
  // 12B fits 17 layers strictly inside CUDA VRAM (~3.1GB) while remaining layers stream via pinned CUDA_Host + 6 CPU threads.
  const num_gpu = /1[24]b/.test(low) ? 17 : /[789]b/.test(low) ? 21 : 36;
  return { num_gpu, num_thread, num_batch: 512, num_ctx: isSmallFast ? 4096 : 2048 };
}

function getComputeOptions(modelName: string) {
  return buildComputeOptionsForMode(modelName, getComputeMode());
}

export async function getComputeOptionsAsync(modelName: string) {
  return buildComputeOptionsForMode(modelName, await getComputeModeAsync());
}

export function getComputeProfileSummary(modelName: string): string {
  const opts = getComputeOptions(modelName);
  const gpuLabel = opts.num_gpu >= 36 ? 'All CUDA' : `${opts.num_gpu} GPU layers`;
  return `${gpuLabel} + ${opts.num_thread} P-core CPU threads · ${opts.num_batch} batch · ${opts.num_ctx} ctx`;
}

export async function getRunningComputeTelemetry(): Promise<ComputeTelemetry | null> {
  const cfg = await getConfig();
  let models: Array<{ name: string; size?: number; size_vram?: number }> | undefined;
  try {
    const res = await fetch(`${cfg.baseUrl}/api/ps`, { signal: AbortSignal.timeout(2500) });
    if (res.ok) {
      const data = await res.json() as { models?: Array<{ name: string; size?: number; size_vram?: number }> };
      models = data.models;
    }
  } catch {}
  if (!models && typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
    try {
      const proxy = await chrome.runtime.sendMessage({ type: 'ULTRON_OLLAMA_PS' }) as {
        ok?: boolean;
        models?: Array<{ name: string; size?: number; size_vram?: number }>;
      } | undefined;
      if (proxy?.ok) models = proxy.models;
    } catch {}
  }
  const active = models?.find((m) => m.name === cfg.model) || models?.[0];
  if (!active || !active.size) return null;
  const total = active.size;
  const vram = Math.min(total, active.size_vram ?? 0);
  const cpu = Math.max(0, total - vram);
  const gpuPct = Math.round((vram / total) * 100);
  return {
    model: active.name,
    gpuPct,
    cpuPct: 100 - gpuPct,
    vramMB: Math.round(vram / (1024 * 1024)),
    cpuMB: Math.round(cpu / (1024 * 1024)),
    ppTps: _lastPrefillPerSec ?? undefined,
    tgTps: _lastTokensPerSec ?? undefined,
  };
}

let _warmupPromise: Promise<boolean> | null = null;
export async function warmupOllamaModel(force = false): Promise<boolean> {
  if (_warmupPromise) return _warmupPromise;
  _warmupPromise = (async () => {
    try {
      const cfg = await getConfig();
      if (!cfg.enabled) return false;
      if (!force) {
        const running = await getRunningComputeTelemetry();
        if (running && running.model === cfg.model && running.vramMB > 400) return true;
      }
      const computeOpts = await getComputeOptionsAsync(cfg.model);
      try {
        const res = await fetch(`${cfg.baseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: cfg.model,
            messages: [],
            keep_alive: '30m',
            options: computeOpts,
          }),
          signal: AbortSignal.timeout(60000),
        });
        if (res.ok) return true;
      } catch {}
      if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        const proxy = await chrome.runtime.sendMessage({
          type: 'ULTRON_OLLAMA_WARMUP',
          model: cfg.model,
          computeOpts,
        }) as { ok?: boolean } | undefined;
        return Boolean(proxy?.ok);
      }
      return false;
    } catch { return false; } finally { _warmupPromise = null; }
  })();
  return _warmupPromise;
}

async function prepareMessages(messages: OllamaChatMessage[], cfg: OllamaConfig): Promise<OllamaChatMessage[]> {
  const style = await buildPersonalityStyle();
  const baseSys = style || cfg.systemPrompt;
  const sysParts = [baseSys];
  const rest: OllamaChatMessage[] = [];
  for (const m of messages) {
    if (m.role === 'system' && m.content.trim()) {
      sysParts.push(m.content.trim());
    } else {
      rest.push(m);
    }
  }
  return [{ role: 'system', content: sysParts.join('\n\n') }, ...rest];
}

async function chatViaBackgroundProxy(
  model: string,
  fullMessages: OllamaChatMessage[],
  temperature: number,
  computeOpts: Record<string, number>,
  numPredict: number,
): Promise<OllamaChatResponse | null> {
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return null;
  try {
    const res = await chrome.runtime.sendMessage({
      type: 'ULTRON_OLLAMA_CHAT',
      model,
      messages: fullMessages,
      temperature,
      computeOpts,
      numPredict,
    }) as { ok?: boolean; response?: string; totalDuration?: number; evalCount?: number; tokensPerSec?: number } | undefined;
    if (res?.ok && res.response) {
      return {
        response: res.response,
        done: true,
        totalDuration: res.totalDuration,
        evalCount: res.evalCount,
        tokensPerSec: res.tokensPerSec,
      };
    }
  } catch {}
  return null;
}

export async function chatWithOllama(
  messages: OllamaChatMessage[],
  onToken: (token: string) => void,
  onThinking?: () => void,
): Promise<OllamaChatResponse> {
  const cfg = await getConfig();
  if (!cfg.enabled) throw new Error('Ollama disabled');
  const [fullMessages, computeOpts] = await Promise.all([
    prepareMessages(messages, cfg),
    getComputeOptionsAsync(cfg.model),
  ]);
  const numPredict = getPredictLimit(messages, getFastChatEnabled());

  await setForegroundBusy(true);
  let res: Response;
  try {
    res = await fetch(`${cfg.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: cfg.model,
        messages: fullMessages,
        stream: true,
        keep_alive: '30m',
        ...(cfg.model.startsWith('gemma4') ? { think: false } : {}),
        options: {
          temperature: cfg.temperature,
          top_p: 0.85,
          repeat_penalty: 1.1,
          ...computeOpts,
          num_predict: numPredict,
        },
      }),
      signal: AbortSignal.timeout(180000),
    });
    if (!res.ok && (res.status === 402 || /[-:]cloud$/i.test(cfg.model))) {
      const localModel = await resolveLocalFallbackModel(cfg.model);
      if (localModel) {
        const localCompute = await getComputeOptionsAsync(localModel);
        res = await fetch(`${cfg.baseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: localModel,
            messages: fullMessages,
            stream: true,
            keep_alive: '30m',
            ...(localModel.startsWith('gemma4') ? { think: false } : {}),
            options: {
              temperature: cfg.temperature,
              top_p: 0.85,
              repeat_penalty: 1.1,
              ...localCompute,
              num_predict: numPredict,
            },
          }),
          signal: AbortSignal.timeout(180000),
        });
      }
    }
    if (!res.ok || !res.body) throw new Error(`Ollama error ${res.status}`);

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let accumulated = '';
    let totalDuration = 0;
    let evalCount = 0;
    let evalDuration = 0;
    let promptEvalCount = 0;
    let promptEvalDuration = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const lines = decoder.decode(value, { stream: true }).split('\n').filter(Boolean);
        for (const line of lines) {
          try {
            const parsed = JSON.parse(line);
            if (parsed.message?.thinking && !accumulated) {
              onThinking?.();
            }
            if (parsed.message?.content) {
              accumulated += parsed.message.content;
              onToken(parsed.message.content);
            }
            if (parsed.done) {
              totalDuration = parsed.total_duration ?? 0;
              evalCount = parsed.eval_count ?? 0;
              evalDuration = parsed.eval_duration ?? 0;
              promptEvalCount = parsed.prompt_eval_count ?? 0;
              promptEvalDuration = parsed.prompt_eval_duration ?? 0;
            }
          } catch {}
        }
      }
    } finally { reader.releaseLock(); }

    const clean = accumulated.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    if (!clean) throw new Error('Empty model content');
    if (promptEvalCount > 0 && promptEvalDuration > 0) {
      _lastPrefillPerSec = Math.round((promptEvalCount / (promptEvalDuration / 1e9)) * 10) / 10;
    }
    const tokensPerSec = evalCount > 0 && evalDuration > 0 ? Math.round((evalCount / (evalDuration / 1e9)) * 10) / 10 : undefined;
    if (tokensPerSec) _lastTokensPerSec = tokensPerSec;
    return { response: clean, done: true, totalDuration, evalCount, tokensPerSec };
  } catch (err) {
    // On HTTPS pages, site CSP can block direct localhost fetch from the content script — fall back to MV3 background proxy
    const proxied = await chatViaBackgroundProxy(cfg.model, fullMessages, cfg.temperature, computeOpts, numPredict);
    if (proxied) {
      if (proxied.tokensPerSec) _lastTokensPerSec = proxied.tokensPerSec;
      onToken(proxied.response);
      return proxied;
    }
    throw err;
  } finally {
    await setForegroundBusy(false);
  }
}

export async function chatWithOllamaSync(messages: OllamaChatMessage[]): Promise<OllamaChatResponse> {
  const cfg = await getConfig();
  if (!cfg.enabled) throw new Error('Ollama disabled');
  const [fullMessages, computeOpts] = await Promise.all([
    prepareMessages(messages, cfg),
    getComputeOptionsAsync(cfg.model),
  ]);
  const numPredict = getPredictLimit(messages, getFastChatEnabled());

  await setForegroundBusy(true);
  try {
    let res = await fetch(`${cfg.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: cfg.model,
        messages: fullMessages,
        stream: false,
        keep_alive: '30m',
        ...(cfg.model.startsWith('gemma4') ? { think: false } : {}),
        options: {
          temperature: cfg.temperature,
          top_p: 0.85,
          repeat_penalty: 1.1,
          ...computeOpts,
          num_predict: numPredict,
        },
      }),
      signal: AbortSignal.timeout(180000),
    });
    if (!res.ok && (res.status === 402 || /[-:]cloud$/i.test(cfg.model))) {
      const localModel = await resolveLocalFallbackModel(cfg.model);
      if (localModel) {
        const localCompute = await getComputeOptionsAsync(localModel);
        res = await fetch(`${cfg.baseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: localModel,
            messages: fullMessages,
            stream: false,
            keep_alive: '30m',
            ...(localModel.startsWith('gemma4') ? { think: false } : {}),
            options: {
              temperature: cfg.temperature,
              top_p: 0.85,
              repeat_penalty: 1.1,
              ...localCompute,
              num_predict: numPredict,
            },
          }),
          signal: AbortSignal.timeout(180000),
        });
      }
    }
    if (!res.ok) throw new Error(`Ollama error ${res.status}`);
    const data = await res.json();
    const clean = (data.message?.content ?? '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    const evalCount = data.eval_count ?? 0;
    const evalDuration = data.eval_duration ?? 0;
    const promptEvalCount = data.prompt_eval_count ?? 0;
    const promptEvalDuration = data.prompt_eval_duration ?? 0;
    if (promptEvalCount > 0 && promptEvalDuration > 0) {
      _lastPrefillPerSec = Math.round((promptEvalCount / (promptEvalDuration / 1e9)) * 10) / 10;
    }
    const tokensPerSec = evalCount > 0 && evalDuration > 0 ? Math.round((evalCount / (evalDuration / 1e9)) * 10) / 10 : undefined;
    if (tokensPerSec) _lastTokensPerSec = tokensPerSec;
    return { response: clean, done: data.done ?? true, totalDuration: data.total_duration ?? 0, evalCount, tokensPerSec };
  } catch (err) {
    const proxied = await chatViaBackgroundProxy(cfg.model, fullMessages, cfg.temperature, computeOpts, numPredict);
    if (proxied) {
      if (proxied.tokensPerSec) _lastTokensPerSec = proxied.tokensPerSec;
      return proxied;
    }
    throw err;
  } finally {
    await setForegroundBusy(false);
  }
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
  images?: string[];
}

export function buildOllamaMessages(turns: ChatTurn[], contextPrefix?: string): OllamaChatMessage[] {
  const msgs: OllamaChatMessage[] = contextPrefix ? [{ role: 'system', content: contextPrefix }] : [];
  return msgs.concat(turns.map((t) => ({ role: t.role, content: t.content, images: t.images })));
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(',')[1] ?? '');
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}
