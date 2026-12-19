import { containsSensitiveData } from './memoryService';
import { isLoopbackHttpUrl } from './securityService';

const MUTE_KEY = 'ultron_speech_muted';
const SPEECH_CFG_KEY = 'ultron_speech_config';

export const ULTRON_FISH_VOICE_ID = 'f9ae7bf959944445ae8847e667533877';
const ENV_FISH_API_KEY = String((import.meta as { env?: Record<string, string | undefined> }).env?.VITE_FISH_API_KEY || '').trim();

export type VoiceMode = 'fish' | 'browser' | 'server';
export type FishModelTier = 's3-pro-free' | 's3-pro' | 's2.1-pro-free';

export interface SpeechConfig {
  voiceMode: VoiceMode;
  voiceName: string;
  pitch: number;         // 0.45 - 1.2 (Ultron default: 0.64)
  rate: number;          // 0.65 - 1.2 (Ultron default: 0.85)
  metallicFx: boolean;
  fishApiKey: string;
  fishVoiceId: string;
  fishModel: FishModelTier;
  voiceServerEnabled: boolean;
  voiceServerUrl: string;
}

const DEFAULT_SPEECH_CONFIG: SpeechConfig = {
  voiceMode: 'fish',
  voiceName: '',
  pitch: 0.64,
  rate: 0.85,
  metallicFx: true,
  fishApiKey: ENV_FISH_API_KEY,
  fishVoiceId: ULTRON_FISH_VOICE_ID,
  fishModel: 's3-pro-free',
  voiceServerEnabled: false,
  voiceServerUrl: 'http://127.0.0.1:8765/tts',
};

let _muted = false;
let _activeToken = 0;
let _pauseTimer: ReturnType<typeof setTimeout> | null = null;
let _audioCtx: AudioContext | null = null;
let _primedAudioCtx: AudioContext | null = null;
let _bedGain: GainNode | null = null;
let _bedOscs: OscillatorNode[] = [];
let _bufferSource: AudioBufferSourceNode | null = null;
let _activeAudioEl: HTMLAudioElement | null = null;
let _activeAudioUrl: string | null = null;
let _lastVoiceStatus = ENV_FISH_API_KEY
  ? 'Ultron 2.0 (Fish Audio s3-pro-free) active'
  : 'Ultron 2.0 (f9ae7bf9...) ready — add Fish Audio API key or use browser voice';
const _fishAudioCache = new Map<string, ArrayBuffer>();

try {
  _muted = localStorage.getItem(MUTE_KEY) === 'true';
} catch {}

export const getLastVoiceStatus = () => _lastVoiceStatus;

function unlockAudioContext(): AudioContext | null {
  try {
    if (_primedAudioCtx && _primedAudioCtx.state !== 'closed') {
      if (_primedAudioCtx.state === 'suspended') {
        _primedAudioCtx.resume().catch(() => {});
      }
      return _primedAudioCtx;
    }
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return null;
    const ctx = new Ctx();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    _primedAudioCtx = ctx;
    return ctx;
  } catch {
    return null;
  }
}

export function primeSpeechAudio(): void {
  try {
    const ctx = unlockAudioContext();
    if (ctx && ctx.state !== 'closed') {
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      // Play a silent 1-sample buffer inside user gesture so deferred TTS playback stays unlocked
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
      if (window.speechSynthesis.paused) window.speechSynthesis.resume();
    }
  } catch {}
}

export function getSpeechConfig(): SpeechConfig {
  try {
    const raw = localStorage.getItem(SPEECH_CFG_KEY);
    if (!raw) return DEFAULT_SPEECH_CONFIG;
    const parsed = JSON.parse(raw) as Partial<SpeechConfig>;
    const merged: SpeechConfig = {
      ...DEFAULT_SPEECH_CONFIG,
      ...parsed,
      fishApiKey: (parsed.fishApiKey || ENV_FISH_API_KEY).trim(),
      fishVoiceId: (parsed.fishVoiceId || ULTRON_FISH_VOICE_ID).trim(),
      voiceMode: parsed.voiceMode ?? (parsed.voiceServerEnabled ? 'server' : 'fish'),
      voiceServerUrl: isLoopbackHttpUrl(parsed.voiceServerUrl || '') ? parsed.voiceServerUrl! : DEFAULT_SPEECH_CONFIG.voiceServerUrl,
    };
    return merged;
  } catch { return DEFAULT_SPEECH_CONFIG; }
}

export function saveSpeechConfig(patch: Partial<SpeechConfig>): SpeechConfig {
  const next = { ...getSpeechConfig(), ...patch };
  if (patch.voiceMode !== undefined) {
    next.voiceServerEnabled = patch.voiceMode === 'server';
  }
  if (!next.fishVoiceId?.trim()) {
    next.fishVoiceId = ULTRON_FISH_VOICE_ID;
  }
  try { localStorage.setItem(SPEECH_CFG_KEY, JSON.stringify(next)); } catch {}
  return next;
}

export function isSpeechMuted(): boolean {
  return _muted;
}

export function setSpeechMuted(muted: boolean): boolean {
  _muted = muted;
  try { localStorage.setItem(MUTE_KEY, String(muted)); } catch {}
  if (muted) stopSpeech();
  return _muted;
}

// ── Web Audio DSP & Subtle Metallic Resonance Bed ──

function startMetallicBed() {
  try {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    stopMetallicBed();
    const ctx = new Ctx();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 280;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.022, ctx.currentTime + 0.14);

    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.value = 58;

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 116.8;

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc1.start();
    osc2.start();
    _audioCtx = ctx;
    _bedGain = gain;
    _bedOscs = [osc1, osc2];
  } catch {}
}

function stopMetallicBed() {
  try {
    if (_bufferSource) {
      try { _bufferSource.stop(); _bufferSource.disconnect(); } catch {}
      _bufferSource = null;
    }
    if (_bedGain && _audioCtx) {
      const now = _audioCtx.currentTime;
      _bedGain.gain.cancelScheduledValues(now);
      _bedGain.gain.linearRampToValueAtTime(0.0001, now + 0.08);
    }
    const oscs = _bedOscs;
    const ctx = _audioCtx;
    _bedOscs = [];
    _bedGain = null;
    _audioCtx = null;
    setTimeout(() => {
      oscs.forEach((o) => { try { o.stop(); o.disconnect(); } catch {} });
      ctx?.close().catch(() => {});
    }, 95);
  } catch {}
}

let _activeAudioStop: (() => void) | null = null;

async function playViaHtmlAudio(
  audioBytes: ArrayBuffer,
  token: number,
  onEnd?: () => void,
): Promise<boolean> {
  if (token !== _activeToken || _muted) return false;
  try {
    const blobUrl = URL.createObjectURL(new Blob([audioBytes], { type: 'audio/mpeg' }));
    const audio = new Audio(blobUrl);
    _activeAudioEl = audio;
    _activeAudioUrl = blobUrl;

    let ended = false;
    const finish = () => {
      if (ended) return;
      ended = true;
      if (_activeAudioStop === finish) _activeAudioStop = null;
      if (_activeAudioEl === audio) _activeAudioEl = null;
      if (_activeAudioUrl === blobUrl) {
        URL.revokeObjectURL(blobUrl);
        _activeAudioUrl = null;
      }
      onEnd?.();
    };
    _activeAudioStop = finish;

    audio.onended = finish;
    audio.onerror = finish;

    await audio.play();
    return true;
  } catch {
    return false;
  }
}

async function playProcessedServerAudio(
  audioBytes: ArrayBuffer,
  metallicFx: boolean,
  token: number,
  preUnlockedCtx: AudioContext | null,
  onEnd?: () => void,
): Promise<boolean> {
  try {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    const ctx = preUnlockedCtx && preUnlockedCtx.state !== 'closed' ? preUnlockedCtx : (Ctx ? new Ctx() : null);
    if (!ctx) return playViaHtmlAudio(audioBytes, token, onEnd);

    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }
    if (ctx.state !== 'running') {
      if (ctx !== _primedAudioCtx) ctx.close().catch(() => {});
      return playViaHtmlAudio(audioBytes, token, onEnd);
    }

    const decoded = await ctx.decodeAudioData(audioBytes.slice(0));
    if (token !== _activeToken || _muted) {
      if (ctx !== _primedAudioCtx) ctx.close().catch(() => {});
      return false;
    }

    const src = ctx.createBufferSource();
    src.buffer = decoded;

    // Warm chest resonance
    const lowShelf = ctx.createBiquadFilter();
    lowShelf.type = 'lowshelf';
    lowShelf.frequency.value = 150;
    lowShelf.gain.value = 4.5;

    src.connect(lowShelf);
    lowShelf.connect(ctx.destination);

    if (metallicFx) {
      // Short metallic comb delay shimmer (iconic Ultron dual-harmonic sheen)
      const combDelay = ctx.createDelay(0.1);
      combDelay.delayTime.value = 0.013;
      const combFeedback = ctx.createGain();
      combFeedback.gain.value = 0.28;
      const combBand = ctx.createBiquadFilter();
      combBand.type = 'bandpass';
      combBand.frequency.value = 1150;
      combBand.Q.value = 1.2;
      const wetGain = ctx.createGain();
      wetGain.gain.value = 0.22;

      lowShelf.connect(combDelay);
      combDelay.connect(combBand);
      combBand.connect(combFeedback);
      combFeedback.connect(combDelay);
      combBand.connect(wetGain);
      wetGain.connect(ctx.destination);
    }

    _bufferSource = src;
    src.onended = () => {
      if (_bufferSource === src) _bufferSource = null;
      if (ctx !== _primedAudioCtx) ctx.close().catch(() => {});
      onEnd?.();
    };
    src.start();
    return true;
  } catch {
    if (preUnlockedCtx && preUnlockedCtx !== _primedAudioCtx) preUnlockedCtx.close().catch(() => {});
    return playViaHtmlAudio(audioBytes, token, onEnd);
  }
}

export function stopSpeech(): void {
  _activeToken++;
  if (_pauseTimer) {
    clearTimeout(_pauseTimer);
    _pauseTimer = null;
  }
  if (_activeAudioEl) {
    try { _activeAudioEl.pause(); _activeAudioEl.src = ''; } catch {}
    _activeAudioEl = null;
  }
  _activeAudioStop?.();
  _activeAudioStop = null;
  if (_activeAudioUrl) {
    try { URL.revokeObjectURL(_activeAudioUrl); } catch {}
    _activeAudioUrl = null;
  }
  stopMetallicBed();
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
      window.speechSynthesis.cancel();
    }
  }
}

// ── Deep Male Voice Selection ──

const PREFERRED_VOICE_PATTERNS = [
  /google uk english male/i,
  /microsoft mark/i,
  /microsoft george/i,
  /microsoft ryan/i,
  /microsoft guy/i,
  /microsoft christopher/i,
  /microsoft david/i,
  /\bdaniel\b/i,
  /\balex\b/i,
  /\bmale\b/i,
];

const AVOID_FEMALE_RE = /\b(female|zira|hazel|susan|aria|jenny|samantha|victoria|karen|moira|tessa|fiona|google us english)\b/i;

export function getAvailableVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  return window.speechSynthesis.getVoices();
}

export function selectUltronVoice(preferredName?: string): SpeechSynthesisVoice | null {
  const voices = getAvailableVoices();
  if (!voices.length) return null;

  if (preferredName) {
    const exact = voices.find((v) => v.name === preferredName);
    if (exact) return exact;
  }

  const english = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
  const pool = english.length ? english : voices;

  for (const re of PREFERRED_VOICE_PATTERNS) {
    const match = pool.find((v) => re.test(v.name));
    if (match) return match;
  }

  return pool.find((v) => !AVOID_FEMALE_RE.test(v.name)) || pool[0];
}

// ── Markdown Scrubbing & Dramatic Beat Cadence ──

function toSpokenText(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, ' Code snippet omitted. ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_`>#~|]/g, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1200);
}

interface SpokenBeat {
  text: string;
  pitch: number;
  rate: number;
  pauseAfterMs: number;
}

function splitIntoUltronBeats(text: string, cfg: SpeechConfig): SpokenBeat[] {
  const rawParts = text
    .split(/(?<=[.!?])\s+|(?:\.{3}|—|--)\s*/g)
    .map((s) => s.trim())
    .filter(Boolean);

  return rawParts.map((part) => {
    const words = part.split(/\s+/).length;
    const isPunchy = words <= 4;
    return {
      text: part,
      pitch: isPunchy ? Math.max(0.42, cfg.pitch - 0.08) : cfg.pitch,
      rate: isPunchy ? Math.max(0.72, cfg.rate - 0.07) : cfg.rate,
      pauseAfterMs: isPunchy ? 260 : 180,
    };
  });
}

function speakWithBrowserSynthesis(
  clean: string,
  cfg: SpeechConfig,
  token: number,
  callbacks?: { onStart?: () => void; onEnd?: () => void; onStatus?: (status: string) => void },
): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    _lastVoiceStatus = 'Browser SpeechSynthesis unavailable';
    callbacks?.onStatus?.(_lastVoiceStatus);
    return false;
  }
  const voice = selectUltronVoice(cfg.voiceName);
  const beats = splitIntoUltronBeats(clean, cfg);
  if (!beats.length) return false;

  if (cfg.metallicFx) startMetallicBed();
  callbacks?.onStart?.();
  callbacks?.onStatus?.(_lastVoiceStatus);

  const speakBeat = (idx: number) => {
    if (token !== _activeToken || _muted || idx >= beats.length) {
      if (token === _activeToken) {
        stopMetallicBed();
        callbacks?.onEnd?.();
      }
      return;
    }

    const beat = beats[idx];
    const utt = new SpeechSynthesisUtterance(beat.text);
    if (voice) utt.voice = voice;
    utt.pitch = beat.pitch;
    utt.rate = beat.rate;
    utt.volume = 1.0;

    utt.onend = () => {
      if (token !== _activeToken) return;
      if (idx + 1 >= beats.length) {
        stopMetallicBed();
        callbacks?.onEnd?.();
      } else {
        _pauseTimer = setTimeout(() => speakBeat(idx + 1), beat.pauseAfterMs);
      }
    };

    utt.onerror = () => {
      if (token === _activeToken) {
        stopMetallicBed();
        callbacks?.onEnd?.();
      }
    };

    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
    }
    window.speechSynthesis.speak(utt);
  };

  // Defer by 45ms so Chrome does not drop the utterance immediately after a prior speechSynthesis.cancel()
  _pauseTimer = setTimeout(() => speakBeat(0), 45);
  return true;
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

function chunkSentencesForTts(text: string, maxChars = 240): string[] {
  const sentences = text
    .split(/(?<=[.!?])\s+/g)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length === 0) return [text.slice(0, maxChars)];

  const chunks: string[] = [];
  let cur = '';
  for (const s of sentences) {
    if (s.length > maxChars) {
      if (cur) { chunks.push(cur); cur = ''; }
      for (let i = 0; i < s.length; i += maxChars) {
        chunks.push(s.slice(i, i + maxChars).trim());
      }
      continue;
    }
    if (!cur) cur = s;
    else if (cur.length + 1 + s.length <= maxChars) cur += ` ${s}`;
    else { chunks.push(cur); cur = s; }
  }
  if (cur) chunks.push(cur);
  return chunks.slice(0, 6);
}

function formatFishError(status: number, rawBody: string): string {
  try {
    const parsed = JSON.parse(rawBody) as { message?: string };
    if (parsed?.message) return `Fish HTTP ${status}: ${parsed.message.slice(0, 90)}`;
  } catch {}
  return `Fish Audio HTTP ${status}`;
}

async function fetchFishSingleAttempt(
  cleanText: string,
  voiceId: string,
  model: FishModelTier,
  apiKey: string,
): Promise<{ ok: true; bytes: ArrayBuffer } | { ok: false; status?: number; message: string }> {
  const isExtPage = typeof window !== 'undefined' && window.location.protocol === 'chrome-extension:';

  if (!isExtPage && typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
    const proxied = await chrome.runtime.sendMessage({
      type: 'ULTRON_FISH_TTS',
      text: cleanText,
      voiceId,
      model,
      apiKey,
    }).catch(() => null);
    if (proxied?.ok && proxied.base64) {
      return { ok: true, bytes: base64ToArrayBuffer(proxied.base64) };
    }
    if (proxied) {
      return { ok: false, status: proxied.status, message: formatFishError(proxied.status || 0, proxied.error || '') };
    }
  }

  try {
    const res = await fetch('https://api.fish.audio/v1/tts', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        model,
      },
      body: JSON.stringify({
        text: cleanText,
        reference_id: voiceId,
        format: 'mp3',
      }),
      signal: AbortSignal.timeout(25000),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      return { ok: false, status: res.status, message: formatFishError(res.status, errBody) };
    }
    return { ok: true, bytes: await res.arrayBuffer() };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : 'Fish Audio request failed' };
  }
}

async function fetchFishAudioTts(cleanText: string, cfg: SpeechConfig): Promise<ArrayBuffer> {
  const voiceId = (cfg.fishVoiceId || ULTRON_FISH_VOICE_ID).trim();
  const primaryModel = (cfg.fishModel || 's3-pro-free') as FishModelTier;
  const cacheKey = `${voiceId}|${primaryModel}|${cleanText}`;
  const cached = _fishAudioCache.get(cacheKey);
  if (cached) {
    _lastVoiceStatus = `Fish Audio Ultron 2.0 (cached · ${voiceId.slice(0, 8)}...)`;
    return cached;
  }

  const tiersToTry: FishModelTier[] = [primaryModel];
  if (primaryModel === 's3-pro') tiersToTry.push('s3-pro-free', 's2.1-pro-free');
  else if (primaryModel === 's3-pro-free') tiersToTry.push('s2.1-pro-free');

  let lastErr = 'Fish Audio error';
  for (const tier of tiersToTry) {
    const res = await fetchFishSingleAttempt(cleanText, voiceId, tier, cfg.fishApiKey.trim());
    if (res.ok) {
      if (_fishAudioCache.size >= 24) {
        const oldest = _fishAudioCache.keys().next().value;
        if (oldest) _fishAudioCache.delete(oldest);
      }
      _fishAudioCache.set(cacheKey, res.bytes);
      _lastVoiceStatus = tier === primaryModel
        ? `Fish Audio Ultron 2.0 active (${tier})`
        : `Fish Audio Ultron 2.0 (${tier} fallback active)`;
      return res.bytes;
    }
    lastErr = res.message;
    // Retry on free tiers only for payment/credit/rate-limit/model errors; fail fast on 401 bad key
    if (res.status === 401 || res.status === 403) break;
  }

  _lastVoiceStatus = `${lastErr} — using browser fallback`;
  throw new Error(lastErr);
}

async function playFishChunks(
  chunks: string[],
  cfg: SpeechConfig,
  token: number,
  initialCtx: AudioContext | null,
  callbacks?: { onStart?: () => void; onEnd?: () => void; onStatus?: (status: string) => void },
): Promise<boolean> {
  let nextPromise: Promise<ArrayBuffer> | null = fetchFishAudioTts(chunks[0], cfg);
  let unlockedCtx = initialCtx;

  for (let i = 0; i < chunks.length; i++) {
    if (token !== _activeToken || _muted) {
      if (unlockedCtx && unlockedCtx !== _primedAudioCtx) unlockedCtx.close().catch(() => {});
      return false;
    }

    if (!nextPromise) break;
    const buf = await nextPromise;
    if (token !== _activeToken || _muted) {
      if (unlockedCtx && unlockedCtx !== _primedAudioCtx) unlockedCtx.close().catch(() => {});
      return false;
    }

    callbacks?.onStatus?.(_lastVoiceStatus);
    // Prefetch next sentence chunk in parallel while this chunk plays
    nextPromise = i + 1 < chunks.length ? fetchFishAudioTts(chunks[i + 1], cfg) : null;

    await new Promise<void>((resolve, reject) => {
      const ctxForChunk = i === 0 ? unlockedCtx : unlockAudioContext();
      unlockedCtx = null;
      playProcessedServerAudio(buf, cfg.metallicFx, token, ctxForChunk, () => resolve())
        .then((started) => {
          if (!started) reject(new Error('Audio playback rejected'));
        })
        .catch(reject);
    });
  }
  return true;
}

export function speakText(
  rawText: string,
  callbacks?: { onStart?: () => void; onEnd?: () => void; onStatus?: (status: string) => void },
): { spoken: boolean; reason?: 'muted' | 'unsupported' | 'sensitive' | 'empty' } {
  if (_muted) {
    _lastVoiceStatus = 'Speech is muted — click MUTED in the bottom bar to unmute';
    callbacks?.onStatus?.(_lastVoiceStatus);
    return { spoken: false, reason: 'muted' };
  }
  if (containsSensitiveData(rawText)) {
    stopSpeech();
    _lastVoiceStatus = 'Sensitive text omitted from speech';
    callbacks?.onStatus?.(_lastVoiceStatus);
    return { spoken: false, reason: 'sensitive' };
  }

  const clean = toSpokenText(rawText);
  if (!clean) return { spoken: false, reason: 'empty' };

  stopSpeech();
  const token = ++_activeToken;
  const cfg = getSpeechConfig();
  // Create & resume AudioContext synchronously inside user click gesture so Chrome allows playback after async fetch
  const unlockedCtx = unlockAudioContext();

  // 1. Fish Audio Ultron 2.0 voice model (f9ae7bf959944445ae8847e667533877) with sentence chunking + Web Audio/HTMLAudio playback
  if (cfg.voiceMode === 'fish' && cfg.fishApiKey.trim()) {
    callbacks?.onStart?.();
    const chunks = chunkSentencesForTts(clean, 240);
    playFishChunks(chunks, cfg, token, unlockedCtx, callbacks)
      .then((finished) => {
        if (token === _activeToken) {
          if (finished) callbacks?.onEnd?.();
          else if (!_muted) {
            const ok = speakWithBrowserSynthesis(clean, cfg, token, callbacks);
            if (!ok) callbacks?.onEnd?.();
          }
        }
      })
      .catch(() => {
        unlockedCtx?.close().catch(() => {});
        callbacks?.onStatus?.(_lastVoiceStatus);
        if (token === _activeToken && !_muted) {
          const ok = speakWithBrowserSynthesis(clean, cfg, token, callbacks);
          if (!ok) callbacks?.onEnd?.();
        }
      });
    return { spoken: true };
  }

  if (cfg.voiceMode === 'fish' && !cfg.fishApiKey.trim()) {
    _lastVoiceStatus = 'Ultron 2.0 ID set — paste Fish Audio API key in Settings (using browser fallback)';
  }

  // 2. Custom local neural voice cloning server (loopback only to prevent TTS exfiltration)
  if ((cfg.voiceMode === 'server' || cfg.voiceServerEnabled) && cfg.voiceServerUrl && isLoopbackHttpUrl(cfg.voiceServerUrl)) {
    callbacks?.onStart?.();
    fetch(cfg.voiceServerUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: clean,
        speaker: 'ultron',
        reference_id: (cfg.fishVoiceId || ULTRON_FISH_VOICE_ID).trim(),
        pitch: cfg.pitch,
        rate: cfg.rate,
      }),
      signal: AbortSignal.timeout(20000),
    })
      .then((res) => {
        if (!res.ok) throw new Error('Voice server error');
        return res.arrayBuffer();
      })
      .then((buf) => playProcessedServerAudio(buf, cfg.metallicFx, token, unlockedCtx, callbacks?.onEnd))
      .then((played) => {
        if (!played && token === _activeToken && !_muted) {
          const ok = speakWithBrowserSynthesis(clean, cfg, token, callbacks);
          if (!ok) callbacks?.onEnd?.();
        }
      })
      .catch(() => {
        unlockedCtx?.close().catch(() => {});
        _lastVoiceStatus = 'Local voice server unreachable — using browser fallback';
        callbacks?.onStatus?.(_lastVoiceStatus);
        if (token === _activeToken && !_muted) {
          const ok = speakWithBrowserSynthesis(clean, cfg, token, callbacks);
          if (!ok) callbacks?.onEnd?.();
        }
      });
    return { spoken: true };
  }

  // 3. Native browser synthesis with Ultron pitch, beat cadence, and metallic bed
  unlockedCtx?.close().catch(() => {});
  if (cfg.voiceMode === 'browser') {
    _lastVoiceStatus = 'Browser deep voice + metallic resonance active';
  }
  const ok = speakWithBrowserSynthesis(clean, cfg, token, callbacks);
  return ok ? { spoken: true } : { spoken: false, reason: 'unsupported' };
}

// ── Speech-to-Text Microphone Input (Web Speech API) ──

export interface VoiceInputSession {
  stop: () => void;
  abort: () => void;
}

export interface VoiceInputCallbacks {
  onStart?: () => void;
  onInterim?: (transcript: string) => void;
  onError?: (errorCode: string, message: string) => void;
  onEnd?: (finalTranscript: string) => void;
  getAutoSubmitDelay?: (transcript: string, hasFinalChunk: boolean) => number | null;
  lang?: string;
}

function getSpeechRecognitionCtor(): (new () => any) | null {
  if (typeof window === 'undefined') return null;
  return (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition || null;
}

export function isVoiceInputSupported(): boolean {
  return Boolean(getSpeechRecognitionCtor());
}

const MIC_ERROR_MESSAGES: Record<string, string> = {
  'not-allowed': 'Microphone access denied — allow mic permission and try again.',
  'service-not-allowed': 'Microphone speech service blocked on this page.',
  'audio-capture': 'No microphone detected — check your audio input device.',
  'no-speech': 'No speech detected — speak into your microphone and try again.',
  'network': 'Speech recognition needs network connectivity in Chrome.',
};

export function startVoiceInput(callbacks: VoiceInputCallbacks): VoiceInputSession | null {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    callbacks.onError?.('unsupported', 'Speech-to-text is not supported in this browser.');
    return null;
  }

  // Stop ULTRON's active TTS playback so it does not feed into the microphone
  stopSpeech();

  const recognition = new Ctor();
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;
  recognition.lang = callbacks.lang || navigator.language || 'en-US';

  let finalText = '';
  let latestText = '';
  let aborted = false;
  let ended = false;
  let errorCode = '';
  let silenceTimer: ReturnType<typeof setTimeout> | null = null;

  const clearSilenceTimer = () => {
    if (silenceTimer) {
      clearTimeout(silenceTimer);
      silenceTimer = null;
    }
  };

  recognition.onstart = () => {
    callbacks.onStart?.();
  };

  recognition.onresult = (event: any) => {
    let interim = '';
    let settled = '';
    for (let i = 0; i < event.results.length; i++) {
      const piece = String(event.results[i]?.[0]?.transcript || '');
      if (event.results[i]?.isFinal) {
        settled += piece;
      } else {
        interim += piece;
      }
    }
    finalText = settled.trim();
    latestText = `${finalText} ${interim.trim()}`.trim();
    callbacks.onInterim?.(latestText);

    clearSilenceTimer();
    if (latestText && !ended && !aborted) {
      const delay = callbacks.getAutoSubmitDelay?.(latestText, Boolean(finalText)) ?? (finalText ? 450 : 1200);
      if (delay !== null && delay >= 0) {
        silenceTimer = setTimeout(() => {
          silenceTimer = null;
          if (!ended && !aborted) {
            try { recognition.stop(); } catch {}
          }
        }, delay);
      }
    }
  };

  recognition.onerror = (event: any) => {
    clearSilenceTimer();
    errorCode = String(event?.error || 'unknown');
    if (errorCode === 'aborted' || aborted) return;
    const message = MIC_ERROR_MESSAGES[errorCode] || `Microphone error (${errorCode}).`;
    callbacks.onError?.(errorCode, message);
  };

  recognition.onend = () => {
    clearSilenceTimer();
    if (ended) return;
    ended = true;
    const output = aborted || (errorCode && errorCode !== 'no-speech') ? '' : latestText;
    callbacks.onEnd?.(output);
  };

  try {
    recognition.start();
  } catch (err: any) {
    callbacks.onError?.('start-failed', err?.message || 'Unable to start microphone.');
    return null;
  }

  return {
    stop: () => {
      clearSilenceTimer();
      try { recognition.stop(); } catch {}
    },
    abort: () => {
      clearSilenceTimer();
      aborted = true;
      try { recognition.abort(); } catch {}
    },
  };
}
