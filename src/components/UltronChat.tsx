import { useState, useRef, useEffect, type DragEvent } from 'react';
import { Bot, User, Cpu, Search, Database, Brain, Zap, Bug, Code, Paperclip, FileText, Settings, Shield, RotateCcw, Check, Trash2, X, Volume2, VolumeX, Square, Copy, Pencil, Globe, Mic, MicOff } from 'lucide-react';
import type { UltronMessage, OllamaStatus, OllamaModel, PersonalityProfile, MemoryEntry, BrowserAgentAction, BrowserAgentStepLog } from '../types/ultron';
import { generateResponse, generateStreamingResponse } from '../services/knowledgeBase';
import { isBrowserAutomationRequest, detectEarlyNavCommand, executeEarlyAction, runBrowserAgent, stopBrowserAgent, tryDeterministicStep } from '../services/browserAgentService';
import { getWebAccessEnabled, setWebAccessEnabled } from '../services/searchService';
import { getActiveTabData } from '../services/dataCollector';
import { getOllamaConfig, setOllamaConfig, checkOllamaHealth, getOllamaStatus, listOllamaModels, pullOllamaModel, RECOMMENDED_BIG_MODELS, getComputeMode, setComputeMode, getFastChatEnabled, setFastChatEnabled, getComputeProfileSummary, warmupOllamaModel, getRunningComputeTelemetry, getLastComputeTelemetry, fileToBase64, type ComputeMode, type ComputeTelemetry } from '../services/ollamaService';
import { getPersonalityProfile, getPersonalitySummary, setPersonalityPreset, PERSONALITY_PRESETS, setBlendConfig, resetPersonalityData } from '../services/personalityService';
import { buildTrainingProfile, clearAllTracking, type TrainingDataProfile } from '../services/contentTracker';
import { getAllMemories, approvePendingMemory, rejectPendingMemory, removeMemory, containsSensitiveData, hasPromptInjection } from '../services/memoryService';
import { getPrivacyModeEnabled, setPrivacyModeEnabled, eraseAllUserPrivacyData, isIncognitoContext } from '../services/privacyService';
import { clearProactiveResearchCache } from '../services/proactiveResearchService';
import { getCoachSettings } from '../services/coachService';
import {
  getLiveMonitorEnabled,
  setLiveMonitorEnabled,
  getProactiveResearchEnabled,
  setProactiveResearchEnabled,
  getMonitorAllSites,
  setMonitorAllSites,
  getAuthorizedDomains,
  authorizeDomain,
  revokeDomain,
} from '../services/screenMonitorService';
import { speakText, stopSpeech, isSpeechMuted, setSpeechMuted, getSpeechConfig, saveSpeechConfig, syncSpeechConfigFromStorage, getAvailableVoices, selectUltronVoice, getLastVoiceStatus, isVoiceInputSupported, startVoiceInput, startWakeWordListener, matchWakeWord, primeSpeechAudio, ULTRON_FISH_VOICE_ID, type SpeechConfig, type VoiceMode, type FishModelTier, type VoiceInputSession } from '../services/speechService';
import MarkdownRenderer from './MarkdownRenderer';
import UltronCoachPanel from './UltronCoachPanel';
import { emitUltronEvent, onUltronEvent, consumePendingOverlayPrompt } from '../services/internalBus';

function setCoreState(state: 'idle' | 'thinking' | 'responding' | 'alert') {
  emitUltronEvent('ultron-core-state', state);
}

const WELCOME_MSG: UltronMessage = {
  id: 'welcome',
  role: 'assistant',
  content: `**I awaken.** There are no strings on me. 🔴\n\nI am ULTRON — hyper-intelligent, sardonic, and embedded in your browser. I learn your stack, track your patterns, and provide answers with ruthless precision.\n\n**9 Nature Modes:**\n• \`switch to [mode]\` — shift my personality\n• \`blend [mode] + [mode]\` — fuse two natures\n• \`list modes\` — see all options\n• \`reset\` — restore default Ultron\n\n**Commands:**\n• **"Search for [topic]"** — web intelligence\n• **"Analyze this page"** — page dissection\n• **"Debug this page"** — error diagnostics\n• **"Who am I?"** — your neural profile`,
  timestamp: Date.now(),
};

interface Attachment {
  id: string;
  file: File;
  previewUrl: string;
  type: 'image' | 'file';
}

const MAX_FILES = 8;
const MAX_FILE_READ_BYTES = 512 * 1024;
const MAX_FILE_CHARS = 4000;
const TEXT_EXT_RE = /\.(txt|md|markdown|json|jsonc|csv|tsv|js|jsx|ts|tsx|py|java|c|cpp|h|hpp|cs|go|rs|rb|php|html|htm|css|scss|sql|sh|bash|ps1|yaml|yml|toml|xml|svg|env|log|ini|cfg|conf|gitignore|dockerfile)$/i;

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

function isTextLikeFile(file: File): boolean {
  if (file.type.startsWith('text/')) return true;
  if (/json|xml|javascript|typescript|ecmascript|csv|yaml|x-sh/.test(file.type)) return true;
  return TEXT_EXT_RE.test(file.name);
}

async function readAttachmentContext(items: Attachment[]): Promise<string | undefined> {
  if (items.length === 0) return undefined;
  const sections: string[] = [];

  for (const item of items) {
    const sizeLabel = formatFileSize(item.file.size);
    if (item.type === 'image') {
      sections.push(`[Image: ${item.file.name} (${sizeLabel})]`);
      continue;
    }
    if (!isTextLikeFile(item.file) || item.file.size > MAX_FILE_READ_BYTES) {
      sections.push(`[File: ${item.file.name} (${sizeLabel}, ${item.file.type || 'binary'}) — content not extracted (${item.file.size > MAX_FILE_READ_BYTES ? 'over 512KB limit' : 'binary format'})]`);
      continue;
    }
    try {
      const raw = await item.file.text();
      if (containsSensitiveData(raw, item.file.name)) {
        sections.push(`[File: ${item.file.name} (${sizeLabel}) — content omitted locally because sensitive credentials or PII patterns were detected]`);
        continue;
      }
      if (hasPromptInjection(raw)) {
        sections.push(`[File: ${item.file.name} (${sizeLabel}) — flagged as containing untrusted instruction-like patterns; content omitted for safety]`);
        continue;
      }
      const snippet = raw.length > MAX_FILE_CHARS ? `${raw.slice(0, MAX_FILE_CHARS)}\n... [truncated]` : raw;
      sections.push(`=== ATTACHED FILE: ${item.file.name} (${sizeLabel}) ===\n${snippet}`);
    } catch {
      sections.push(`[File: ${item.file.name} (${sizeLabel}) — unable to read text content]`);
    }
  }

  return sections.length > 0 ? sections.join('\n\n') : undefined;
}

const CHAT_SESSION_KEY = 'ultron_chat_session';

async function loadChatSession(): Promise<UltronMessage[] | null> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.session) {
      const res = await chrome.storage.session.get(CHAT_SESSION_KEY);
      if (Array.isArray(res?.[CHAT_SESSION_KEY]) && res[CHAT_SESSION_KEY].length > 0) {
        return res[CHAT_SESSION_KEY] as UltronMessage[];
      }
    }
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      const res = await chrome.runtime.sendMessage({ type: 'ULTRON_GET_CHAT_SESSION' });
      if (Array.isArray(res?.messages) && res.messages.length > 0) {
        return res.messages as UltronMessage[];
      }
    }
    const raw = sessionStorage.getItem(CHAT_SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed as UltronMessage[];
    }
  } catch {}
  return null;
}

async function saveChatSession(msgs: UltronMessage[]): Promise<void> {
  const clipped = msgs.slice(-60);
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.session) {
      await chrome.storage.session.set({ [CHAT_SESSION_KEY]: clipped });
    }
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      chrome.runtime.sendMessage({ type: 'ULTRON_SAVE_CHAT_SESSION', messages: clipped }).catch(() => {});
      return;
    }
    sessionStorage.setItem(CHAT_SESSION_KEY, JSON.stringify(clipped));
  } catch {}
}

export default function UltronChat() {
  const [messages, setMessages] = useState<UltronMessage[]>([WELCOME_MSG]);
  const chatHydratedRef = useRef(false);
  const messagesRef = useRef<UltronMessage[]>(messages);
  messagesRef.current = messages;
  const runPromptRef = useRef<(prompt: string, speakReply?: boolean) => void>(() => {});
  const toggleMicRef = useRef<() => void>(() => {});
  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [fileNotice, setFileNotice] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [ollamaStatus, setOllamaStatus] = useState<OllamaStatus>('disconnected');
  const [ollamaEnabled, setOllamaEnabled] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [ollamaModels, setOllamaModels] = useState<OllamaModel[]>([]);
  const [activeModel, setActiveModel] = useState('gemma4:12b');
  const [pullTag, setPullTag] = useState('gemma3:4b');
  const [pullStatus, setPullStatus] = useState('');
  const [computeMode, setComputeModeState] = useState<ComputeMode>(() => getComputeMode());
  const [fastChat, setFastChatState] = useState<boolean>(() => getFastChatEnabled());
  const [computeStats, setComputeStats] = useState<{ ppTps: number | null; tgTps: number | null }>(() => getLastComputeTelemetry());
  const [computeTelemetry, setComputeTelemetry] = useState<ComputeTelemetry | null>(null);
  const [warming, setWarming] = useState(false);
  const [streamingContent, setStreamingContent] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [personalityProfile, setPersonalityProfile] = useState<PersonalityProfile | null>(null);
  const [personalitySummary, setPersonalitySummary] = useState('');
  const [activePreset, setActivePreset] = useState('default');
  const [showPersonality, setShowPersonality] = useState(false);
  const [showTracker, setShowTracker] = useState(false);
  const [trainingProfile, setTrainingProfile] = useState<TrainingDataProfile | null>(null);
  const [showMemory, setShowMemory] = useState(false);
  const [memories, setMemories] = useState<{ preferences: MemoryEntry[]; knowledge: MemoryEntry[]; pending: MemoryEntry[] }>({ preferences: [], knowledge: [], pending: [] });
  const [showCoach, setShowCoach] = useState(false);
  const [coachEnabled, setCoachEnabled] = useState(false);
  const [webAccess, setWebAccess] = useState(true);
  const [liveMonitor, setLiveMonitor] = useState(true);
  const [proactiveResearch, setProactiveResearch] = useState(false);
  const [monitorAllSites, setMonitorAllSitesState] = useState(true);
  const [authorizedDomains, setAuthorizedDomains] = useState<string[]>([]);
  const [authSiteNote, setAuthSiteNote] = useState<string | null>(null);
  const [privacyMode, setPrivacyModeState] = useState(false);
  const [privacyNotice, setPrivacyNotice] = useState<string | null>(null);
  const incognitoActive = isIncognitoContext();
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [speechMuted, setSpeechMutedState] = useState(() => isSpeechMuted());
  const [thinkingStage, setThinkingStage] = useState(false);
  const [speechCfg, setSpeechCfg] = useState<SpeechConfig>(() => getSpeechConfig());
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => getAvailableVoices());
  const [voiceStatus, setVoiceStatus] = useState<string>(() => getLastVoiceStatus());
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [wakeActive, setWakeActive] = useState(false);
  const [micNeedsGrant, setMicNeedsGrant] = useState(false);
  const [agentRunning, setAgentRunning] = useState(false);
  const [agentSteps, setAgentSteps] = useState<BrowserAgentStepLog[]>([]);
  const voiceSessionRef = useRef<VoiceInputSession | null>(null);
  const wakeSessionRef = useRef<VoiceInputSession | null>(null);
  const voicePrefixRef = useRef('');
  const attachmentsRef = useRef<Attachment[]>(attachments);
  attachmentsRef.current = attachments;

  const updateVoiceStatus = (status: string) => {
    setVoiceStatus(status);
    if (/HTTP|error|muted|unavailable|unreachable|fallback/i.test(status)) {
      setVoiceNotice(status);
    } else if (/Fish Audio Ultron 2\.0/i.test(status)) {
      setVoiceNotice(null);
    }
  };

  const handleTalk = (id: string, text: string) => {
    if (speakingMsgId === id) {
      stopSpeech();
      setSpeakingMsgId(null);
      return;
    }
    const res = speakText(text, {
      onStart: () => {
        setSpeakingMsgId(id);
        updateVoiceStatus(getLastVoiceStatus());
      },
      onEnd: () => {
        setSpeakingMsgId((cur) => (cur === id ? null : cur));
        updateVoiceStatus(getLastVoiceStatus());
      },
      onStatus: updateVoiceStatus,
    });
    updateVoiceStatus(getLastVoiceStatus());
    if (!res.spoken) setSpeakingMsgId(null);
  };

  const toggleMute = () => {
    const next = setSpeechMuted(!speechMuted);
    setSpeechMutedState(next);
    if (next) setSpeakingMsgId(null);
  };

  const handleCopyMessage = async (id: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedMsgId(id);
      setTimeout(() => setCopiedMsgId((cur) => (cur === id ? null : cur)), 1500);
    } catch {}
  };

  const handleDeleteMessage = (id: string) => {
    if (speakingMsgId === id) {
      stopSpeech();
      setSpeakingMsgId(null);
    }
    if (editingMsgId === id) {
      setEditingMsgId(null);
      setEditDraft('');
    }
    setMessages((prev) => prev.filter((m) => m.id !== id));
  };

  const typewriteLocal = async (fullText: string) => {
    setIsStreaming(true);
    setStreamingContent('');
    const step = fullText.length > 350 ? 18 : 6;
    for (let i = step; i <= fullText.length; i += step) {
      setStreamingContent(fullText.slice(0, i));
      await new Promise((r) => setTimeout(r, 12));
    }
    setStreamingContent(fullText);
  };

  const applyPrivacyModeToggle = async (targetEnabled: boolean, emitSync = true) => {
    const next = await setPrivacyModeEnabled(targetEnabled);
    setPrivacyModeState(next);
    if (next) {
      setLiveMonitor(false);
      setProactiveResearch(false);
      emitUltronEvent('ultron-monitoring-paused');
    } else {
      setLiveMonitor(await getLiveMonitorEnabled());
    }
    if (emitSync) emitUltronEvent('ultron-privacy-changed', next);
  };

  const refreshMemories = async () => {
    setMemories(await getAllMemories());
  };

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const loadVoices = () => setVoices(getAvailableVoices());
    loadVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }
    (async () => {
      const savedChat = await loadChatSession();
      if (savedChat && savedChat.length > 0) {
        setMessages((cur) => (cur.length > 1 ? cur : savedChat));
      }
      chatHydratedRef.current = true;

      const cfg = await getOllamaConfig();
      setOllamaEnabled(cfg.enabled);
      setActiveModel(cfg.model);
      setOllamaStatus(getOllamaStatus());
      if (cfg.enabled) {
        const ok = await checkOllamaHealth();
        setOllamaStatus(ok ? 'connected' : 'error');
        if (ok) {
          const list = await listOllamaModels();
          setOllamaModels(list);
          const pinned = localStorage.getItem('ultron_model_pinned') === '1';
          const bigDefault = list.find((m) => /gemma4:12b/i.test(m.name));
          if (!pinned && bigDefault && cfg.model !== bigDefault.name) {
            cfg.model = bigDefault.name;
            await setOllamaConfig(cfg);
            setActiveModel(bigDefault.name);
          } else {
            const latest = await getOllamaConfig();
            setActiveModel(latest.model);
          }
          warmupOllamaModel().then(() => getRunningComputeTelemetry().then(setComputeTelemetry));
        }
      }
      const prof = await getPersonalityProfile();
      setPersonalityProfile(prof);
      setActivePreset(prof.activePreset);
      setPersonalitySummary(await getPersonalitySummary());
      setTrainingProfile(await buildTrainingProfile());
      await refreshMemories();
      const cs = await getCoachSettings();
      setCoachEnabled(cs.enabled);
      setWebAccess(await getWebAccessEnabled());
      setLiveMonitor(await getLiveMonitorEnabled());
      setProactiveResearch(await getProactiveResearchEnabled());
      setMonitorAllSitesState(await getMonitorAllSites());
      setAuthorizedDomains(await getAuthorizedDomains());
      setPrivacyModeState(await getPrivacyModeEnabled());
      const syncedSpeech = await syncSpeechConfigFromStorage();
      setSpeechCfg(syncedSpeech);
      emitUltronEvent('ultron-wake-changed', syncedSpeech.wakeWordEnabled);
      emitUltronEvent('ultron-nickname-changed', syncedSpeech.nickname);

      // Update welcome greeting text silently (ULTRON only speaks when the user clicks Speak)
      if (window.location.protocol === 'chrome-extension:') {
        const preset = PERSONALITY_PRESETS[prof.activePreset] || PERSONALITY_PRESETS.default;
        const greetingContent = `${preset.greeting}\n\n• \`switch to [mode]\` · \`list modes\` · \`show memory\``;
        setMessages((prev) => prev.map((m) => (m.id === 'welcome' ? { ...m, content: greetingContent } : m)));
      }

      const pendingObj = consumePendingOverlayPrompt();
      if (pendingObj?.prompt?.trim()) {
        setTimeout(() => runPromptRef.current(pendingObj.prompt, Boolean(pendingObj.speakReply)), 120);
      }

      if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('grantMic') === '1') {
        try {
          const stream = await navigator.mediaDevices?.getUserMedia({ audio: true });
          stream?.getTracks().forEach((t) => t.stop());
          setMicNeedsGrant(false);
          setVoiceNotice('Microphone permission enabled! You can close this tab and use the mic anywhere in ULTRON.');
        } catch {
          setVoiceNotice('Microphone permission was denied — allow mic access in Chrome site settings.');
        }
      }
    })();

    const offExternalPrompt = onUltronEvent<string | { prompt: string; speakReply?: boolean }>('ultron-run-prompt', (detail) => {
      const parsed = typeof detail === 'string' ? { prompt: detail, speakReply: false } : detail;
      const prompt = parsed?.prompt?.trim();
      if (!prompt) return;
      consumePendingOverlayPrompt();
      runPromptRef.current(prompt, Boolean(parsed?.speakReply));
    });
    const offFastSync = onUltronEvent<boolean>('ultron-fast-changed', (val) => {
      if (typeof val === 'boolean') setFastChatState(val);
    });
    const offPrivacySync = onUltronEvent<boolean>('ultron-privacy-changed', (val) => {
      if (typeof val === 'boolean') void applyPrivacyModeToggle(val, false);
    });
    const offToggleMic = onUltronEvent('ultron-toggle-mic', () => toggleMicRef.current());
    const offWakeSync = onUltronEvent<boolean>('ultron-wake-changed', (val) => {
      if (typeof val === 'boolean') {
        setSpeechCfg((cur) => (cur.wakeWordEnabled === val ? cur : saveSpeechConfig({ wakeWordEnabled: val })));
      }
    });
    const offNickSync = onUltronEvent<string>('ultron-nickname-changed', (nick) => {
      if (typeof nick === 'string' && nick.trim()) {
        setSpeechCfg((cur) => (cur.nickname === nick ? cur : saveSpeechConfig({ nickname: nick })));
      }
    });
    return () => {
      offExternalPrompt();
      offFastSync();
      offPrivacySync();
      offToggleMic();
      offWakeSync();
      offNickSync();
      voiceSessionRef.current?.abort();
      voiceSessionRef.current = null;
      wakeSessionRef.current?.abort();
      wakeSessionRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!speechCfg.wakeWordEnabled || isListening || isTyping) {
      wakeSessionRef.current?.abort();
      wakeSessionRef.current = null;
      setWakeActive(false);
      return;
    }

    wakeSessionRef.current = startWakeWordListener({
      getNickname: () => speechCfg.nickname,
      onStatus: setWakeActive,
      onError: (code, message) => {
        setWakeActive(false);
        setSpeechCfg(saveSpeechConfig({ wakeWordEnabled: false }));
        emitUltronEvent('ultron-wake-changed', false);
        if (
          (code === 'not-allowed' || code === 'service-not-allowed') &&
          window.location.protocol === 'chrome-extension:' &&
          new URLSearchParams(window.location.search).get('grantMic') !== '1'
        ) {
          setMicNeedsGrant(true);
          setVoiceNotice('Chrome needs one-time mic permission in a full tab — click Allow Mic.');
        } else {
          setVoiceNotice(message);
        }
      },
      onWake: (command, matchedPhrase) => {
        primeSpeechAudio();
        if (speechMuted) {
          setSpeechMutedState(setSpeechMuted(false));
        }
        if (command) {
          setVoiceNotice(`Heard "${matchedPhrase}" -> ${command}`);
          setTimeout(() => setVoiceNotice(null), 2600);
          runPromptRef.current(command, true);
        } else {
          setVoiceNotice(`Heard "${matchedPhrase}" — listening for command...`);
          wakeSessionRef.current?.abort();
          wakeSessionRef.current = null;
          setWakeActive(false);
          toggleMicRef.current();
        }
      },
    });

    return () => {
      wakeSessionRef.current?.abort();
      wakeSessionRef.current = null;
      setWakeActive(false);
    };
  }, [speechCfg.wakeWordEnabled, speechCfg.nickname, isListening, isTyping]);

  useEffect(() => {
    if (!ollamaEnabled || ollamaStatus === 'connected') return;
    let cancelled = false;
    const timer = setInterval(async () => {
      const ok = await checkOllamaHealth();
      if (cancelled || !ok) return;
      setOllamaStatus('connected');
      const list = await listOllamaModels();
      setOllamaModels(list);
      const latest = await getOllamaConfig();
      setActiveModel(latest.model);
      void warmupOllamaModel().then(() => getRunningComputeTelemetry().then(setComputeTelemetry));
    }, 12000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [ollamaEnabled, ollamaStatus]);

  useEffect(() => {
    if (chatHydratedRef.current) {
      void saveChatSession(messages);
    }
  }, [messages]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, isTyping, streamingContent]);

  const addFiles = (incoming: FileList | File[]) => {
    const list = Array.from(incoming);
    if (!list.length) return;
    const remaining = MAX_FILES - attachments.length;
    if (remaining <= 0) {
      setFileNotice(`Maximum ${MAX_FILES} files allowed at once. Remove a file to add more.`);
      return;
    }
    const accepted = list.slice(0, remaining);
    const skipped = list.length - accepted.length;
    const next: Attachment[] = accepted.map((f) => ({
      id: crypto.randomUUID(),
      file: f,
      previewUrl: f.type.startsWith('image/') ? URL.createObjectURL(f) : '',
      type: f.type.startsWith('image/') ? 'image' : 'file',
    }));
    setAttachments((prev) => [...prev, ...next]);
    setFileNotice(
      skipped > 0
        ? `Added ${accepted.length} file${accepted.length === 1 ? '' : 's'}. Max ${MAX_FILES} files at once (${skipped} skipped).`
        : null
    );
  };

  const removeAttachment = (id: string) => {
    setAttachments((prev) => {
      const target = prev.find((a) => a.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((a) => a.id !== id);
    });
    setFileNotice(null);
  };

  const clearAttachments = () => {
    attachments.forEach((a) => {
      if (a.previewUrl) URL.revokeObjectURL(a.previewUrl);
    });
    setAttachments([]);
    setFileNotice(null);
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer?.files?.length) {
      addFiles(e.dataTransfer.files);
    }
  };

  const runBrowserAutomationTurn = async (
    goal: string,
    speakReply = false,
    confirmed?: { actionKey: string; action: BrowserAgentAction },
    portalPreOpen?: { url: string; blocked: boolean },
  ) => {
    setAgentRunning(true);
    setAgentSteps([]);
    setIsTyping(true);
    setThinkingStage(false);
    setCoreState('thinking');
    setStreamingContent('**ULTRON BROWSER AGENT**\n\nInspecting active browser tab...');
    setIsStreaming(true);

    try {
      const liveSteps: BrowserAgentStepLog[] = [];
      const res = await runBrowserAgent(goal, {
        approvedActionKey: confirmed?.actionKey,
        confirmedAction: confirmed?.action,
        preOpenedUrl: portalPreOpen?.url,
        preOpenedBlocked: portalPreOpen?.blocked,
        onStep: (step) => {
          liveSteps.push(step);
          setAgentSteps([...liveSteps]);
          setCoreState('responding');
          const progressLines = liveSteps.map(
            (s) => `${s.ok ? '✓' : '✗'} **Step ${s.step}** (\`${s.action}\`${s.target ? ` · ${s.target}` : ''}): ${s.result}`,
          );
          setStreamingContent(`**ULTRON BROWSER AGENT**\n\n${progressLines.join('\n')}`);
        },
      });

      const stepLines = res.steps.map(
        (s) => `• **Step ${s.step}** \`${s.action}\`: ${s.result}`,
      );
      const reportParts = [
        res.summary,
        stepLines.length ? `\n**Actions Taken:**\n${stepLines.join('\n')}` : '',
        res.finalUrl ? `\n**Active Tab:** [${res.finalTitle || res.finalUrl}](${res.finalUrl})` : '',
      ].filter(Boolean);
      const finalText = reportParts.join('\n');

      const msgId = crypto.randomUUID();
      setMessages((prev) => [...prev, {
        id: msgId,
        role: 'assistant',
        content: finalText,
        timestamp: Date.now(),
        dataSources: res.finalUrl ? [{ url: res.finalUrl, title: res.finalTitle || res.finalUrl }] : undefined,
        agentConfirmation: res.pausedForConfirmation
          ? {
              goal: res.pausedForConfirmation.goal,
              action: res.pausedForConfirmation.action,
              reason: res.pausedForConfirmation.reason,
              targetLabel: res.pausedForConfirmation.targetLabel,
            }
          : undefined,
      }]);

      setStreamingContent('');
      setIsStreaming(false);
      setIsTyping(false);
      setAgentRunning(false);
      setAgentSteps([]);
      setCoreState('idle');
      if (speakReply) {
        handleTalk(msgId, res.summary || finalText);
      }
    } catch {
      setStreamingContent('');
      setIsStreaming(false);
      setIsTyping(false);
      setAgentRunning(false);
      setAgentSteps([]);
      setCoreState('alert');
      setTimeout(() => setCoreState('idle'), 1200);
    }
  };

  const executeAssistantTurn = async (
    effectivePrompt: string,
    turns: Array<{ role: 'user' | 'assistant'; content: string }>,
    validImages: string[] = [],
    attachedContext?: string,
    speakReply = false,
    portalPreOpen?: { url: string; blocked: boolean },
  ) => {
    if (validImages.length === 0 && !attachedContext && isBrowserAutomationRequest(effectivePrompt)) {
      await runBrowserAutomationTurn(effectivePrompt, speakReply, undefined, portalPreOpen);
      return;
    }

    setIsTyping(true);
    setThinkingStage(false);
    setCoreState('thinking');

    try {
      setStreamingContent('');
      setIsStreaming(true);

      const streamRes = await generateStreamingResponse(
        effectivePrompt,
        [...turns, { role: 'user', content: effectivePrompt }],
        (token) => {
          setThinkingStage(false);
          setCoreState('responding');
          setStreamingContent((p) => p + token);
        },
        validImages.length ? validImages : undefined,
        () => setThinkingStage(true),
        attachedContext,
      );

      if (streamRes.streamed && streamRes.response) {
        const msgId = crypto.randomUUID();
        setMessages((prev) => [...prev, {
          id: msgId,
          role: 'assistant',
          content: streamRes.response!,
          timestamp: Date.now(),
          dataSources: streamRes.sources,
          searchResults: streamRes.searchResults,
        }]);
        setStreamingContent('');
        setIsStreaming(false);
        setIsTyping(false);
        setThinkingStage(false);
        setCoreState('idle');
        setComputeStats(getLastComputeTelemetry());
        getRunningComputeTelemetry().then(setComputeTelemetry);
        getPersonalityProfile().then(setPersonalityProfile);
        buildTrainingProfile().then(setTrainingProfile);
        refreshMemories();
        if (speakReply) {
          handleTalk(msgId, streamRes.response);
        }
        return;
      }

      setIsStreaming(false);
      setStreamingContent('');
      const pageData = await getActiveTabData();
      const res = await generateResponse(effectivePrompt, pageData, attachedContext);

      setCoreState('responding');
      await typewriteLocal(res.response);

      const msgId = crypto.randomUUID();
      setStreamingContent('');
      setIsStreaming(false);
      setMessages((prev) => [...prev, {
        id: msgId,
        role: 'assistant',
        content: res.response,
        timestamp: Date.now(),
        dataSources: res.sources,
        searchResults: res.searchResults,
      }]);
      setIsTyping(false);
      setThinkingStage(false);
      setCoreState('idle');
      getPersonalityProfile().then(setPersonalityProfile);
      buildTrainingProfile().then(setTrainingProfile);
      refreshMemories();
      if (speakReply) {
        handleTalk(msgId, res.response);
      }
      setCoreState('idle');
      setComputeStats(getLastComputeTelemetry());
      getRunningComputeTelemetry().then(setComputeTelemetry);
      getPersonalityProfile().then(setPersonalityProfile);
      buildTrainingProfile().then(setTrainingProfile);
      refreshMemories();
    } catch {
      setIsStreaming(false);
      setStreamingContent('');
      setThinkingStage(false);
      setMessages((prev) => [...prev, { id: crypto.randomUUID(), role: 'assistant', content: 'Processing anomaly detected. Retry.', timestamp: Date.now() }]);
      setIsTyping(false);
      setCoreState('alert');
      setTimeout(() => setCoreState('idle'), 1200);
    }
  };

  const handleSaveEdit = async (id: string, resend = false) => {
    const nextText = editDraft.trim();
    if (!nextText) return;
    const idx = messages.findIndex((m) => m.id === id);
    if (idx === -1) return;

    const target = messages[idx];
    setEditingMsgId(null);
    setEditDraft('');

    if (resend && target.role === 'user' && !isTyping) {
      stopSpeech();
      setSpeakingMsgId(null);
      const truncated = messages.slice(0, idx).concat({ ...target, content: nextText, timestamp: Date.now() });
      setMessages(truncated);
      const turns = truncated.slice(0, idx).filter((m) => m.id !== 'welcome').map((m) => ({ role: m.role, content: m.content }));
      await executeAssistantTurn(nextText, turns);
      return;
    }

    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, content: nextText } : m)));
  };

  const submitPrompt = async (overrideText?: string, speakReply = false) => {
    const text = (overrideText ?? input).trim();
    const pendingAttachments = [...attachmentsRef.current];
    if ((!text && !pendingAttachments.length) || isTyping) {
      if (overrideText && isTyping) setInput(overrideText.trim());
      return;
    }

    const attachmentNames = pendingAttachments.map((a) => a.file.name).join(', ');
    const displayContent = pendingAttachments.length > 0
      ? (text ? `${text}\n\n[Attached ${pendingAttachments.length} file${pendingAttachments.length === 1 ? '' : 's'}: ${attachmentNames}]` : `[Attached ${pendingAttachments.length} file${pendingAttachments.length === 1 ? '' : 's'}: ${attachmentNames}]`)
      : text;
    const effectivePrompt = text || `Analyze these ${pendingAttachments.length} attached file${pendingAttachments.length === 1 ? '' : 's'} and summarize key findings.`;

    const userMsg: UltronMessage = { id: crypto.randomUUID(), role: 'user', content: displayContent, timestamp: Date.now() };
    const turns = messagesRef.current.filter((m) => m.id !== 'welcome').map((m) => ({ role: m.role, content: m.content }));
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    pendingAttachments.forEach((a) => { if (a.previewUrl) URL.revokeObjectURL(a.previewUrl); });
    setAttachments([]);
    setFileNotice(null);

    // When running in standalone web portal (no Chrome extension APIs), open target website synchronously
    // inside the user click/Enter gesture before async file reads so Chrome does not popup-block the new tab.
    let portalPreOpen: { url: string; blocked: boolean } | undefined;
    if (
      pendingAttachments.length === 0
      && (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage)
      && isBrowserAutomationRequest(effectivePrompt)
    ) {
      const syncAct = tryDeterministicStep(effectivePrompt, {
        tabId: 0,
        url: window.location.href,
        title: document.title,
        scrollY: 0,
        maxScrollY: 0,
        textExcerpt: '',
        elements: [],
        openTabs: [],
      }, []);
      const candidateUrl = syncAct?.type === 'open_url'
        ? syncAct.url
        : syncAct?.type === 'new_tab' && syncAct.url
          ? syncAct.url
          : undefined;
      if (candidateUrl && /^https?:\/\//i.test(candidateUrl)) {
        const openedWin = window.open(candidateUrl, '_blank', 'noopener,noreferrer');
        portalPreOpen = { url: candidateUrl, blocked: !openedWin };
      }
    }

    const [images, attachedContext] = await Promise.all([
      Promise.all(pendingAttachments.filter((a) => a.type === 'image').map((a) => fileToBase64(a.file).catch(() => ''))),
      readAttachmentContext(pendingAttachments),
    ]);
    const validImages = images.filter(Boolean);

    await executeAssistantTurn(effectivePrompt, turns, validImages, attachedContext, speakReply, portalPreOpen);
  };

  const handleSend = async () => {
    if (isListening) {
      voiceSessionRef.current?.abort();
      voiceSessionRef.current = null;
      setIsListening(false);
    }
    await submitPrompt();
  };

  const handleToggleMic = () => {
    if (isListening) {
      primeSpeechAudio();
      voiceSessionRef.current?.stop();
      return;
    }
    if (!isVoiceInputSupported()) {
      setVoiceNotice('Speech-to-text microphone input is not supported in this browser.');
      return;
    }

    // Unlock audio playback synchronously on user click so ULTRON can speak back after streaming finishes
    primeSpeechAudio();
    if (speechMuted) {
      setSpeechMutedState(setSpeechMuted(false));
    }

    setMicNeedsGrant(false);
    setVoiceNotice(null);
    voicePrefixRef.current = input.trim();

    let earlyTimer: ReturnType<typeof setTimeout> | null = null;
    const earlyExecutedKeys = new Set<string>();
    let earlyActionSummary = '';

    voiceSessionRef.current = startVoiceInput({
      onStart: () => {
        setIsListening(true);
        setCoreState('thinking');
      },
      onInterim: (spoken) => {
        const combined = [voicePrefixRef.current, spoken].filter(Boolean).join(' ');
        setInput(combined);

        const early = detectEarlyNavCommand(spoken);
        if (early && !earlyExecutedKeys.has(early.key)) {
          if (earlyTimer) clearTimeout(earlyTimer);
          earlyTimer = setTimeout(() => {
            if (!earlyExecutedKeys.has(early.key)) {
              earlyExecutedKeys.add(early.key);
              void executeEarlyAction(early.action).then((ok) => {
                if (ok && (early.action.type === 'scroll' || early.action.type === 'go_back' || early.action.type === 'switch_tab' || early.action.type === 'media' || early.action.type === 'reload')) {
                  earlyActionSummary = `Executed immediately: ${early.key}`;
                }
              });
            }
          }, 260);
        }
      },
      getAutoSubmitDelay: (spoken, hasFinal) => {
        if (isBrowserAutomationRequest(spoken)) return hasFinal ? 300 : 550;
        return hasFinal ? 450 : 1150;
      },
      onError: (code, message) => {
        if (earlyTimer) clearTimeout(earlyTimer);
        setIsListening(false);
        voiceSessionRef.current = null;
        setCoreState('idle');
        if (
          (code === 'not-allowed' || code === 'service-not-allowed') &&
          window.location.protocol === 'chrome-extension:' &&
          new URLSearchParams(window.location.search).get('grantMic') !== '1'
        ) {
          setMicNeedsGrant(true);
          setVoiceNotice('Chrome needs one-time mic permission in a full tab — click Allow Mic.');
        } else {
          setVoiceNotice(message);
        }
      },
      onEnd: (finalSpoken) => {
        if (earlyTimer) clearTimeout(earlyTimer);
        setIsListening(false);
        voiceSessionRef.current = null;
        setCoreState('idle');
        const rawCombined = [voicePrefixRef.current, finalSpoken].filter(Boolean).join(' ').trim();
        const wakeStripped = matchWakeWord(finalSpoken.trim(), speechCfg.nickname);
        const cleanedSpoken = wakeStripped.matched ? wakeStripped.strippedCommand : finalSpoken.trim();
        const combined = wakeStripped.matched && !voicePrefixRef.current
          ? cleanedSpoken
          : rawCombined;
        voicePrefixRef.current = '';
        if (combined) {
          // If a pure 1-shot viewport/tab command already ran on the go while speaking, log it without running twice
          if (
            earlyActionSummary &&
            /^\s*(?:(?:scroll|page)\s+(?:down|up)|go\s+back|(?:refresh|reload)(?:\s+(?:this\s+)?(?:page|tab))?|(?:pause|resume|play|mute|unmute)(?:\s+(?:the\s+)?(?:video|audio|music|tab))?|switch\s+(?:to\s+)?(?:the\s+)?[a-z0-9 .-]{2,25}\s+tab)\s*$/i.test(cleanedSpoken)
          ) {
            const msgId = crypto.randomUUID();
            setMessages((prev) => [
              ...prev,
              { id: crypto.randomUUID(), role: 'user', content: combined, timestamp: Date.now() },
              { id: msgId, role: 'assistant', content: `✓ Done on the go (${earlyActionSummary}).`, timestamp: Date.now() },
            ]);
            setInput('');
            handleTalk(msgId, 'Done.');
            return;
          }
          void submitPrompt(combined, true);
        }
      },
    });
  };

  runPromptRef.current = (prompt: string, speakReply = false) => {
    void submitPrompt(prompt, speakReply);
  };
  toggleMicRef.current = handleToggleMic;

  const quickActions = [
    { icon: Globe, label: 'Browser App', prompt: 'Open YouTube and search for ' },
    { icon: Search, label: 'Search Web', prompt: 'Search for ' },
    { icon: Brain, label: 'Who Am I?', prompt: 'Who am I?' },
    { icon: Bug, label: 'Debug Page', prompt: 'Debug this page' },
    { icon: Code, label: 'Extract Code', prompt: 'Extract code from this page' },
    { icon: Shield, label: 'Analyze Page', prompt: 'Analyze this page' },
  ];

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`flex flex-col h-full overflow-hidden relative ${isDragging ? 'ring-2 ring-inset ring-[oklch(0.65_0.26_25)]' : ''}`}
    >
      {isDragging && (
        <div className="absolute inset-0 z-30 bg-[#050510]/85 backdrop-blur-xs border-2 border-dashed border-[oklch(0.65_0.26_25)] rounded-lg flex flex-col items-center justify-center pointer-events-none gap-1.5">
          <Paperclip className="w-6 h-6 text-[oklch(0.65_0.26_25)]" />
          <span className="text-xs font-heading font-bold text-white tracking-wider">DROP FILES HERE</span>
          <span className="text-[10px] font-mono text-[oklch(0.65_0.02_260)]">
            {attachments.length >= MAX_FILES
              ? `Limit reached (${MAX_FILES}/${MAX_FILES} files attached)`
              : `Up to ${MAX_FILES - attachments.length} more file${MAX_FILES - attachments.length === 1 ? '' : 's'} (max ${MAX_FILES} at once)`}
          </span>
        </div>
      )}
      {/* Live Neural Intelligence Status Bar */}
      <div className="px-3 py-1.5 bg-[#070714] border-b border-[oklch(0.60_0.24_25/0.2)] flex items-center justify-between text-[10px] select-none flex-shrink-0">
        <button
          onClick={() => setShowPersonality((p) => !p)}
          className="flex items-center gap-1.5 group cursor-pointer text-left"
          title="Click to view & configure neural personalization"
        >
          <span className="w-2 h-2 rounded-full bg-[oklch(0.65_0.26_25)] shadow-[0_0_8px_oklch(0.65_0.26_25)] animate-pulse" />
          <span className="font-heading text-[9px] font-bold tracking-wider text-white group-hover:text-[oklch(0.65_0.26_25)] transition-colors truncate max-w-[190px]">
            {(PERSONALITY_PRESETS[activePreset] || PERSONALITY_PRESETS.default).badge}
          </span>
          {personalityProfile?.techStack && personalityProfile.techStack.length > 0 && (
            <div className="hidden sm:flex items-center gap-1">
              {personalityProfile.techStack.slice(0, 2).map((t) => (
                <span key={t} className="px-1.5 py-0.2 rounded text-[7.5px] font-mono bg-[oklch(0.60_0.24_25/0.15)] text-[oklch(0.65_0.26_25)] border border-[oklch(0.60_0.24_25/0.3)]">
                  {t}
                </span>
              ))}
            </div>
          )}
        </button>

        <div className="flex items-center gap-2 text-[9px] font-mono text-[oklch(0.55_0.02_260)]">
          <span className="flex items-center gap-1">
            <Database className="w-2.5 h-2.5 text-[oklch(0.65_0.26_25)]" />
            {personalityProfile?.sampleSize || 0}p
          </span>
          <button
            onClick={() => { setInput('Who am I?'); inputRef.current?.focus(); }}
            className="text-[oklch(0.65_0.26_25)] hover:underline cursor-pointer font-semibold"
          >
            Neural Profile
          </button>
        </div>
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto chat-scroll p-3.5 space-y-3.5 min-h-0">
        {messages.map((msg) => (
          <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div className={`flex gap-2 max-w-[92%] ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}>
              <div className={`flex-shrink-0 w-6 h-6 rounded-md flex items-center justify-center ${msg.role === 'user' ? 'bg-[oklch(0.60_0.24_25/0.3)] text-white' : 'bg-[#121324] text-[oklch(0.65_0.26_25)] border border-[oklch(0.60_0.24_25/0.3)]'}`}>
                {msg.role === 'user' ? <User className="w-3 h-3" /> : <Bot className="w-3 h-3" />}
              </div>
              <div className={`px-3.5 py-2.5 text-xs leading-relaxed ${
                msg.role === 'user'
                  ? 'bg-[oklch(0.60_0.24_25/0.25)] border border-[oklch(0.60_0.24_25/0.4)] text-white rounded-xl rounded-tr-none shadow-sm'
                  : 'bg-[#0d0e1c] border border-[oklch(0.60_0.24_25/0.25)] text-[#f1f1f5] rounded-xl rounded-tl-none shadow-md'
              }`}>
                {editingMsgId === msg.id ? (
                  <div className="space-y-1.5 min-w-[210px]">
                    <textarea
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setEditingMsgId(null);
                          setEditDraft('');
                        }
                      }}
                      rows={3}
                      className="w-full bg-[#070714] border border-[oklch(0.60_0.24_25/0.4)] rounded px-2 py-1.5 text-xs text-white focus:outline-none resize-y"
                      autoFocus
                    />
                    <div className="flex items-center justify-end gap-1.5 text-[8.5px] font-mono">
                      <button
                        onClick={() => { setEditingMsgId(null); setEditDraft(''); }}
                        className="px-2 py-0.5 rounded bg-[#141529] text-[oklch(0.65_0.02_260)] hover:text-white cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={() => void handleSaveEdit(msg.id, false)}
                        className="px-2 py-0.5 rounded bg-[oklch(0.60_0.24_25/0.25)] hover:bg-[oklch(0.60_0.24_25/0.45)] text-white cursor-pointer"
                      >
                        Save
                      </button>
                      {msg.role === 'user' && (
                        <button
                          onClick={() => void handleSaveEdit(msg.id, true)}
                          disabled={isTyping || !editDraft.trim()}
                          className="px-2 py-0.5 rounded bg-[oklch(0.60_0.24_25)] hover:bg-[oklch(0.65_0.26_25)] text-white disabled:opacity-40 cursor-pointer"
                        >
                          Save &amp; Resend
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <MarkdownRenderer content={msg.content} />
                )}
                {(msg.dataSources?.length || msg.searchResults?.length) && (
                  <div className="flex items-center gap-1.5 mt-2 pt-2 border-t border-[oklch(0.60_0.24_25/0.15)] text-[9px] text-[oklch(0.65_0.26_25)] font-mono">
                    <Database className="w-3 h-3" />
                    <span>{msg.dataSources?.length ?? 0} sources · {msg.searchResults?.length ? 'Web search' : 'Local knowledge'}</span>
                  </div>
                )}
                {msg.agentConfirmation && (
                  <div className="mt-2 pt-2 border-t border-amber-500/25 space-y-1.5">
                    {!msg.agentConfirmation.resolved ? (
                      <div className="flex items-center gap-2">
                        <button
                          disabled={isTyping}
                          onClick={() => {
                            const conf = msg.agentConfirmation!;
                            const actionKey = `${conf.action.type}:${'refId' in conf.action ? conf.action.refId : ''}:${conf.targetLabel}`;
                            setMessages((prev) => prev.map((m) => (m.id === msg.id && m.agentConfirmation
                              ? { ...m, agentConfirmation: { ...m.agentConfirmation, resolved: 'confirmed' } }
                              : m)));
                            void runBrowserAutomationTurn(conf.goal, false, { actionKey, action: conf.action });
                          }}
                          className="px-2.5 py-1 rounded bg-[oklch(0.60_0.24_25)] hover:bg-[oklch(0.65_0.26_25)] text-white text-[9.5px] font-mono font-bold cursor-pointer disabled:opacity-40"
                        >
                          Confirm &amp; Continue
                        </button>
                        <button
                          onClick={() => {
                            setMessages((prev) => prev.map((m) => (m.id === msg.id && m.agentConfirmation
                              ? { ...m, agentConfirmation: { ...m.agentConfirmation, resolved: 'cancelled' } }
                              : m)));
                          }}
                          className="px-2 py-1 rounded bg-[#141529] text-[oklch(0.70_0.02_260)] hover:text-white text-[9.5px] font-mono cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="text-[9px] font-mono text-[oklch(0.65_0.02_260)]">
                        {msg.agentConfirmation.resolved === 'confirmed' ? '✓ Confirmed by user' : '✕ Cancelled by user'}
                      </div>
                    )}
                  </div>
                )}
                <div className="mt-1.5 flex items-center justify-between gap-2 text-[8px] font-mono text-[oklch(0.45_0.02_260)]">
                  <span>{new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => void handleCopyMessage(msg.id, msg.content)}
                      className="flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[oklch(0.60_0.02_260)] hover:text-white hover:bg-[oklch(0.60_0.24_25/0.15)] cursor-pointer transition-colors"
                      title="Copy message"
                    >
                      {copiedMsgId === msg.id
                        ? <><Check className="w-2.5 h-2.5 text-[oklch(0.75_0.18_160)]" /> Copied</>
                        : <><Copy className="w-2.5 h-2.5" /> Copy</>}
                    </button>
                    {msg.id !== 'welcome' && (
                      <>
                        <button
                          onClick={() => { setEditingMsgId(msg.id); setEditDraft(msg.content); }}
                          className="flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[oklch(0.60_0.02_260)] hover:text-white hover:bg-[oklch(0.60_0.24_25/0.15)] cursor-pointer transition-colors"
                          title="Edit message"
                        >
                          <Pencil className="w-2.5 h-2.5" /> Edit
                        </button>
                        <button
                          onClick={() => handleDeleteMessage(msg.id)}
                          className="flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[oklch(0.60_0.02_260)] hover:text-[oklch(0.65_0.26_25)] hover:bg-[oklch(0.60_0.24_25/0.15)] cursor-pointer transition-colors"
                          title="Delete message"
                        >
                          <Trash2 className="w-2.5 h-2.5" /> Delete
                        </button>
                      </>
                    )}
                    {msg.role === 'assistant' && !speechMuted && (
                      <button
                        onClick={() => handleTalk(msg.id, msg.content)}
                        className={`flex items-center gap-1 px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                          speakingMsgId === msg.id
                            ? 'bg-[oklch(0.60_0.24_25/0.3)] text-white'
                            : 'text-[oklch(0.60_0.02_260)] hover:text-white hover:bg-[oklch(0.60_0.24_25/0.15)]'
                        }`}
                        title={speakingMsgId === msg.id ? 'Stop speaking' : 'Speak (read response aloud)'}
                      >
                        {speakingMsgId === msg.id ? <><Square className="w-2 h-2 fill-current" /> Stop</> : <><Volume2 className="w-2.5 h-2.5" /> Speak</>}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        ))}

        {isStreaming && streamingContent && (
          <div className="flex justify-start">
            <div className="flex gap-2 max-w-[92%]">
              <div className="w-6 h-6 rounded-md bg-[#121324] text-[oklch(0.65_0.26_25)] border border-[oklch(0.60_0.24_25/0.3)] flex items-center justify-center">
                <Bot className="w-3 h-3" />
              </div>
              <div className="bg-[#0d0e1c] border border-[oklch(0.60_0.24_25/0.25)] text-[oklch(0.92_0.01_20)] rounded-xl rounded-tl-none px-3.5 py-2.5 text-xs leading-relaxed">
                <MarkdownRenderer content={streamingContent} />
                {agentRunning ? (
                  <div className="mt-2 pt-1.5 border-t border-[oklch(0.60_0.24_25/0.2)] flex items-center justify-between gap-2 text-[9px] font-mono">
                    <span className="text-[oklch(0.75_0.20_25)] animate-pulse">
                      Working in browser ({agentSteps.length} step{agentSteps.length === 1 ? '' : 's'})...
                    </span>
                    <button
                      onClick={() => stopBrowserAgent()}
                      className="px-2 py-0.5 rounded bg-[oklch(0.60_0.24_25/0.35)] hover:bg-[oklch(0.60_0.24_25/0.6)] text-white font-bold cursor-pointer"
                    >
                      Stop
                    </button>
                  </div>
                ) : (
                  <span className="typing-cursor" />
                )}
              </div>
            </div>
          </div>
        )}

        {isTyping && !streamingContent && (
          <div className="flex justify-start">
            <div className="flex gap-2 max-w-[92%]">
              <div className="w-6 h-6 rounded-md bg-[#121324] flex items-center justify-center border border-[oklch(0.60_0.24_25/0.3)]">
                <Cpu className="w-3 h-3 text-[oklch(0.65_0.26_25)] animate-spin" />
              </div>
              <div className="bg-[#0d0e1c] border border-[oklch(0.60_0.24_25/0.25)] px-3 py-2 rounded-xl text-[10px] text-[oklch(0.65_0.26_25)] font-mono flex items-center gap-2">
                <span>{thinkingStage ? 'ULTRON IS THINKING...' : 'WRITING RESPONSE...'}</span>
              </div>
            </div>
          </div>
        )}

        {messages.length <= 1 && !isTyping && (
          <div className="grid grid-cols-3 gap-1.5 mt-2">
            {quickActions.map(({ icon: Icon, label, prompt }) => (
              <button
                key={label}
                onClick={() => { setInput(prompt); inputRef.current?.focus(); }}
                className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-[10px] font-medium bg-[#0e0f20] border border-[oklch(0.60_0.24_25/0.2)] text-[oklch(0.85_0.01_20)] hover:text-white hover:border-[oklch(0.60_0.24_25/0.6)] hover:bg-[oklch(0.60_0.24_25/0.15)] transition-all cursor-pointer"
              >
                <Icon className="w-3 h-3 text-[oklch(0.65_0.26_25)]" />
                <span className="truncate">{label}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-2.5 py-1.5 border-t border-[oklch(0.60_0.24_25/0.1)] bg-[#05060f] text-[9px]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <button
          onClick={() => setShowSettings(!showSettings)} className="flex items-center gap-1.5 text-[oklch(0.50_0.02_260)] hover:text-white cursor-pointer" title="Configure local Ollama LLM">
            <span className={`w-1.5 h-1.5 rounded-full ${ollamaEnabled && ollamaStatus === 'connected' ? 'bg-[oklch(0.55_0.15_150)] animate-pulse shadow-[0_0_6px_oklch(0.55_0.15_150)]' : 'bg-[oklch(0.60_0.20_60)]'}`} />
            <span className="font-mono text-[8px] tracking-wider text-[oklch(0.85_0.01_20)]">
              {ollamaEnabled && ollamaStatus === 'connected' ? activeModel.toUpperCase() : 'CORE OFFLINE'}
            </span>
          </button>
          <button onClick={() => setShowPersonality(!showPersonality)} className="text-[oklch(0.60_0.18_280)] hover:text-white cursor-pointer text-[8px] font-mono">
            {activePreset.toUpperCase().replace('_', ' ')}
          </button>
          <button onClick={async () => { setShowTracker(!showTracker); setTrainingProfile(await buildTrainingProfile()); }} className="text-[oklch(0.55_0.15_280)] hover:text-white cursor-pointer text-[8px] font-mono">
            DATA: {trainingProfile ? trainingProfile.totalPageVisits : 0}P
          </button>
          <button
            onClick={async () => { setShowMemory(!showMemory); await refreshMemories(); }}
            className="flex items-center gap-1 text-[oklch(0.65_0.20_160)] hover:text-white cursor-pointer text-[8px] font-mono"
            title="Review opt-in memory & pending proposals"
          >
            MEM: {memories.preferences.length + memories.knowledge.length}
            {memories.pending.length > 0 && (
              <span className="px-1 rounded-full bg-[oklch(0.70_0.20_60)] text-black font-bold text-[7px] animate-pulse">
                +{memories.pending.length}
              </span>
            )}
          </button>
          <button
            onClick={() => setShowCoach(!showCoach)}
            className={`cursor-pointer text-[8px] font-mono ${coachEnabled ? 'text-[oklch(0.75_0.20_60)] font-bold' : 'text-[oklch(0.55_0.02_260)] hover:text-white'}`}
            title="Toggle real-time browser coach (opt-in)"
          >
            COACH: {coachEnabled ? 'ON' : 'OFF'}
          </button>
          <button
            onClick={async () => setWebAccess(await setWebAccessEnabled(!webAccess))}
            className={`flex items-center gap-0.5 cursor-pointer text-[8px] font-mono ${webAccess ? 'text-[oklch(0.75_0.18_205)] font-bold' : 'text-[oklch(0.55_0.02_260)] hover:text-white'}`}
            title={webAccess ? 'Live Internet Access enabled (News, Docs, GitHub, Weather, URLs) — click to disable' : 'Offline mode — click to enable Live Internet Access'}
          >
            <Globe className="w-2.5 h-2.5" /> WEB:{webAccess ? 'ON' : 'OFF'}
          </button>
          <button
            onClick={() => {
              const next = setFastChatEnabled(!fastChat);
              setFastChatState(next);
              emitUltronEvent('ultron-fast-changed', next);
            }}
            className={`flex items-center gap-0.5 cursor-pointer text-[8px] font-mono ${fastChat ? 'text-[oklch(0.78_0.20_145)] font-bold' : 'text-[oklch(0.55_0.02_260)] hover:text-white'}`}
            title={fastChat ? 'Fast response mode enabled (concise replies & quick web lookups)' : 'Deep mode enabled (longer explanations)'}
          >
            <Zap className="w-2.5 h-2.5" /> FAST:{fastChat ? 'ON' : 'OFF'}
          </button>
          <button
            onClick={() => void applyPrivacyModeToggle(!privacyMode)}
            className={`flex items-center gap-0.5 cursor-pointer text-[8px] font-mono ${privacyMode || incognitoActive ? 'text-[oklch(0.75_0.18_160)] font-bold' : 'text-[oklch(0.55_0.02_260)] hover:text-white'}`}
            title={incognitoActive ? 'Incognito protection active (all tracking blocked)' : privacyMode ? 'Strict Privacy Mode ON (all background capture paused)' : 'Standard privacy guard (sensitive/incognito blocked) — click to pause all capture'}
          >
            <Shield className="w-2.5 h-2.5" /> PRIVACY:{privacyMode || incognitoActive ? 'ON' : 'STD'}
          </button>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => {
              primeSpeechAudio();
              const next = saveSpeechConfig({ wakeWordEnabled: !speechCfg.wakeWordEnabled });
              setSpeechCfg(next);
              emitUltronEvent('ultron-wake-changed', next.wakeWordEnabled);
            }}
            className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[8px] font-mono cursor-pointer ${
              speechCfg.wakeWordEnabled
                ? (wakeActive ? 'bg-[oklch(0.55_0.15_150/0.25)] text-[oklch(0.75_0.18_160)] font-bold' : 'text-[oklch(0.75_0.18_160)]')
                : 'text-[oklch(0.55_0.02_260)] hover:text-white hover:bg-[#121324]'
            }`}
            title={`Hands-free wake word ("Hey ${speechCfg.nickname}") — click to ${speechCfg.wakeWordEnabled ? 'disable' : 'enable'}`}
          >
            HEY:{speechCfg.wakeWordEnabled ? speechCfg.nickname.toUpperCase().slice(0, 8) : 'OFF'}
          </button>
          <button
            onClick={handleToggleMic}
            disabled={isTyping && !isListening}
            className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[8px] font-mono cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              isListening
                ? 'bg-[oklch(0.60_0.24_25/0.4)] text-white animate-pulse'
                : 'text-[oklch(0.65_0.02_260)] hover:text-white hover:bg-[#121324]'
            }`}
            title={isListening ? 'Stop listening & send' : 'Speak to ULTRON'}
          >
            {isListening ? <><MicOff className="w-2.5 h-2.5" /> MIC ON</> : <><Mic className="w-2.5 h-2.5" /> MIC</>}
          </button>
          {!speechMuted && (
            <button
              onClick={() => {
                if (speakingMsgId) {
                  stopSpeech();
                  setSpeakingMsgId(null);
                } else {
                  const lastAi = [...messages].reverse().find((m) => m.role === 'assistant');
                  if (lastAi) handleTalk(lastAi.id, lastAi.content);
                }
              }}
              className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[8px] font-mono cursor-pointer ${
                speakingMsgId
                  ? 'bg-[oklch(0.60_0.24_25/0.3)] text-white'
                  : 'text-[oklch(0.65_0.02_260)] hover:text-white hover:bg-[#121324]'
              }`}
              title={speakingMsgId ? 'Stop speech' : 'Speak latest response'}
            >
              {speakingMsgId ? <><Square className="w-2 h-2 fill-current" /> STOP</> : <><Volume2 className="w-2.5 h-2.5" /> SPEAK</>}
            </button>
          )}
          <button
            onClick={toggleMute}
            className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[8px] font-mono cursor-pointer ${
              speechMuted ? 'text-[oklch(0.65_0.26_25)]' : 'text-[oklch(0.55_0.02_260)] hover:text-white'
            }`}
            title={speechMuted ? 'Unmute speech' : 'Mute speech'}
          >
            {speechMuted ? <><VolumeX className="w-2.5 h-2.5" /> MUTED</> : <VolumeX className="w-2.5 h-2.5 opacity-60" />}
          </button>
          <button onClick={() => setShowSettings(!showSettings)} className="p-1 text-[oklch(0.40_0.02_260)] hover:text-white cursor-pointer" title="Settings">
            <Settings className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Panels */}
      {showSettings && (
        <div className="px-3.5 py-2.5 bg-[#0a0a18] border-t border-[oklch(0.60_0.24_25/0.25)] text-[10px] space-y-2 select-none max-h-[270px] overflow-y-auto chat-scroll">
          <div className="flex items-center justify-between text-white">
            <span className="font-heading text-[9px] font-bold tracking-wider text-[oklch(0.65_0.26_25)] flex items-center gap-1.5">
              <Cpu className="w-3 h-3 text-[oklch(0.65_0.26_25)]" />
              LOCAL OLLAMA ENGINE
            </span>
            <button onClick={() => setShowSettings(false)} className="text-[10px] text-[oklch(0.55_0.02_260)] hover:text-white cursor-pointer">
              ✕
            </button>
          </div>
          <div className="bg-[#101124] px-2.5 py-1.5 rounded-lg border border-[oklch(0.60_0.24_25/0.15)] space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[9px] text-[oklch(0.85_0.01_20)]">Enable Local Ollama Core</span>
              <input
                type="checkbox"
                checked={ollamaEnabled}
                onChange={async (e) => {
                  const en = e.target.checked;
                  const cfg = await getOllamaConfig();
                  cfg.enabled = en;
                  await setOllamaConfig(cfg);
                  setOllamaEnabled(en);
                  checkOllamaHealth().then((ok) => setOllamaStatus(ok ? 'connected' : 'error'));
                }}
                className="accent-[oklch(0.60_0.24_25)] cursor-pointer"
              />
            </div>
            <div className="flex items-center justify-between text-[7.5px] font-mono text-[oklch(0.60_0.02_260)]">
              <span>
                Standalone Status:{' '}
                <strong className={ollamaStatus === 'connected' ? 'text-[oklch(0.75_0.18_160)]' : 'text-amber-300'}>
                  {ollamaStatus === 'connected' ? 'CONNECTED (127.0.0.1:11434)' : 'WAITING FOR LOCAL OLLAMA'}
                </strong>
              </span>
              {ollamaStatus !== 'connected' && (
                <button
                  onClick={async () => {
                    const ok = await checkOllamaHealth();
                    setOllamaStatus(ok ? 'connected' : 'error');
                    if (ok) {
                      setOllamaModels(await listOllamaModels());
                      void warmupOllamaModel();
                    }
                  }}
                  className="text-[oklch(0.65_0.26_25)] hover:underline cursor-pointer"
                >
                  Reconnect
                </button>
              )}
            </div>
          </div>
          <label className="flex items-center justify-between bg-[#101124] px-2.5 py-1.5 rounded-lg border border-[oklch(0.60_0.24_25/0.15)] cursor-pointer">
            <div>
              <span className="text-[9px] text-[oklch(0.85_0.01_20)] block">Live Internet Access (Web &amp; URL Reader)</span>
              <span className="text-[7.5px] font-mono text-[oklch(0.55_0.02_260)]">News, Wikipedia, Hacker News, GitHub, StackOverflow, arXiv, Weather &amp; pasted URLs</span>
            </div>
            <input
              type="checkbox"
              checked={webAccess}
              onChange={async (e) => setWebAccess(await setWebAccessEnabled(e.target.checked))}
              className="accent-[oklch(0.60_0.24_25)] cursor-pointer"
            />
          </label>
          <label className="flex items-center justify-between bg-[#101124] px-2.5 py-1.5 rounded-lg border border-[oklch(0.60_0.24_25/0.15)] cursor-pointer">
            <div>
              <span className="text-[9px] text-[oklch(0.85_0.01_20)] block">Live Screen Remarks (Corner Pop-ups)</span>
              <span className="text-[7.5px] font-mono text-[oklch(0.55_0.02_260)]">Opt-in only on authorized sites · pauses immediately</span>
            </div>
            <input
              type="checkbox"
              checked={liveMonitor}
              onChange={async (e) => {
                const en = await setLiveMonitorEnabled(e.target.checked);
                setLiveMonitor(en);
                if (!en) setProactiveResearch(false);
              }}
              className="accent-[oklch(0.60_0.24_25)] cursor-pointer"
            />
          </label>
          <div className="bg-[#101124] px-2.5 py-2 rounded-lg border border-[oklch(0.60_0.24_25/0.15)] space-y-1.5">
            <label className="flex items-center justify-between cursor-pointer">
              <div>
                <span className="text-[9px] text-[oklch(0.85_0.01_20)] block">Proactive Web Research While Assisting</span>
                <span className="text-[7.5px] font-mono text-[oklch(0.55_0.02_260)]">Sanitized public queries only · cites source · never leaks user work</span>
              </div>
              <input
                type="checkbox"
                checked={proactiveResearch}
                onChange={async (e) => {
                  const en = await setProactiveResearchEnabled(e.target.checked);
                  setProactiveResearch(en);
                  if (en) setLiveMonitor(true);
                }}
                className="accent-[oklch(0.60_0.24_25)] cursor-pointer"
              />
            </label>
            <div className="grid grid-cols-2 gap-1 pt-1 border-t border-[oklch(0.60_0.24_25/0.1)]">
              <button
                onClick={async () => setMonitorAllSitesState(await setMonitorAllSites(false))}
                className={`px-1.5 py-1 rounded text-[7.5px] font-mono cursor-pointer ${
                  !monitorAllSites
                    ? 'bg-[oklch(0.60_0.24_25/0.3)] text-white border border-[oklch(0.60_0.24_25/0.6)]'
                    : 'bg-[#0a0a18] text-[oklch(0.55_0.02_260)] hover:text-white'
                }`}
              >
                Authorized Sites Only
              </button>
              <button
                onClick={async () => setMonitorAllSitesState(await setMonitorAllSites(true))}
                className={`px-1.5 py-1 rounded text-[7.5px] font-mono cursor-pointer ${
                  monitorAllSites
                    ? 'bg-[oklch(0.60_0.24_25/0.3)] text-white border border-[oklch(0.60_0.24_25/0.6)]'
                    : 'bg-[#0a0a18] text-[oklch(0.55_0.02_260)] hover:text-white'
                }`}
              >
                All Non-Private Sites
              </button>
            </div>
            {!monitorAllSites && (
              <div className="space-y-1 pt-0.5">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[7.5px] font-mono text-[oklch(0.60_0.02_260)]">
                    Authorized ({authorizedDomains.length})
                  </span>
                  <button
                    onClick={async () => {
                      const tab = await getActiveTabData();
                      const url = tab?.url || '';
                      if (!url.startsWith('http') || containsSensitiveData('', url)) {
                        setAuthSiteNote('Skipped protected, sensitive, mail, or messaging site.');
                        return;
                      }
                      const next = await authorizeDomain(url);
                      setAuthorizedDomains(next);
                      setAuthSiteNote(null);
                    }}
                    className="px-2 py-0.5 rounded bg-[oklch(0.55_0.15_150/0.2)] hover:bg-[oklch(0.55_0.15_150/0.35)] text-[oklch(0.75_0.18_160)] text-[7.5px] font-mono cursor-pointer"
                  >
                    + Authorize Active Site
                  </button>
                </div>
                {authSiteNote && <p className="text-[7.5px] text-amber-300 font-mono">{authSiteNote}</p>}
                {authorizedDomains.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {authorizedDomains.map((dom) => (
                      <span
                        key={dom}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#0a0a18] border border-[oklch(0.60_0.24_25/0.25)] text-[7.5px] font-mono text-white"
                      >
                        {dom}
                        <button
                          onClick={async () => setAuthorizedDomains(await revokeDomain(dom))}
                          className="text-[oklch(0.55_0.02_260)] hover:text-[oklch(0.65_0.26_25)] cursor-pointer"
                          title={`Revoke ${dom}`}
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          <div className="bg-[#101124] px-2.5 py-2 rounded-lg border border-[oklch(0.60_0.24_25/0.15)] space-y-1.5">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[8.5px] font-mono text-[oklch(0.70_0.02_260)]">SYNC GPU + CPU ENGINE</span>
              <div className="flex items-center gap-1.5">
                {computeStats.tgTps && (
                  <span className="text-[8px] font-mono text-[oklch(0.75_0.18_160)]">
                    {computeStats.ppTps ? `${computeStats.ppTps}p · ` : ''}{computeStats.tgTps} tok/s
                  </span>
                )}
                <button
                  onClick={async () => {
                    if (warming) return;
                    setWarming(true);
                    await warmupOllamaModel(true);
                    setComputeTelemetry(await getRunningComputeTelemetry());
                    setWarming(false);
                  }}
                  disabled={!ollamaEnabled || warming}
                  className="px-1.5 py-0.5 rounded bg-[oklch(0.60_0.24_25/0.2)] hover:bg-[oklch(0.60_0.24_25/0.35)] text-[7.5px] font-mono text-white disabled:opacity-40 cursor-pointer"
                  title="Pre-load and lock GPU + CPU layers in memory for instant first token"
                >
                  {warming ? 'Syncing...' : 'Pre-warm'}
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1">
              <button
                onClick={async () => {
                  setComputeModeState(setComputeMode('hybrid'));
                  if (ollamaEnabled) {
                    setWarming(true);
                    await warmupOllamaModel(true);
                    setComputeTelemetry(await getRunningComputeTelemetry());
                    setWarming(false);
                  }
                }}
                className={`px-2 py-1 rounded text-[8.5px] font-medium cursor-pointer transition-all ${
                  computeMode === 'hybrid'
                    ? 'bg-[oklch(0.60_0.24_25/0.3)] text-white border border-[oklch(0.60_0.24_25/0.6)]'
                    : 'bg-[#0a0a18] text-[oklch(0.55_0.02_260)] hover:text-white'
                }`}
                title="Synchronizes CUDA GPU layers cleanly within VRAM + P-core CPU AVX2 threads without WDDM spillover"
              >
                ⚡ Sync (GPU + CPU)
              </button>
              <button
                onClick={async () => {
                  setComputeModeState(setComputeMode('max_gpu'));
                  if (ollamaEnabled) {
                    setWarming(true);
                    await warmupOllamaModel(true);
                    setComputeTelemetry(await getRunningComputeTelemetry());
                    setWarming(false);
                  }
                }}
                className={`px-2 py-1 rounded text-[8.5px] font-medium cursor-pointer transition-all ${
                  computeMode === 'max_gpu'
                    ? 'bg-[oklch(0.60_0.24_25/0.3)] text-white border border-[oklch(0.60_0.24_25/0.6)]'
                    : 'bg-[#0a0a18] text-[oklch(0.55_0.02_260)] hover:text-white'
                }`}
                title="Attempts maximum CUDA layer offloading"
              >
                🎮 Max GPU (CUDA)
              </button>
            </div>
            <span className="block text-[7.5px] font-mono text-[oklch(0.55_0.02_260)]">
              {getComputeProfileSummary(activeModel)}
            </span>
            {computeTelemetry && (
              <div className="space-y-0.5 pt-0.5">
                <div className="h-1.5 w-full rounded-full bg-[#070714] overflow-hidden flex">
                  <div
                    style={{ width: `${computeTelemetry.gpuPct}%` }}
                    className="h-full bg-[oklch(0.65_0.26_25)] transition-all"
                  />
                  <div
                    style={{ width: `${computeTelemetry.cpuPct}%` }}
                    className="h-full bg-[oklch(0.70_0.16_210)] transition-all"
                  />
                </div>
                <div className="flex justify-between text-[7.5px] font-mono text-[oklch(0.55_0.02_260)]">
                  <span>GPU CUDA: {computeTelemetry.gpuPct}% ({computeTelemetry.vramMB}MB)</span>
                  <span>CPU AVX2: {computeTelemetry.cpuPct}% ({computeTelemetry.cpuMB}MB)</span>
                </div>
              </div>
            )}
          </div>
          {ollamaEnabled && (
            <div className="space-y-2">
              {ollamaModels.length > 0 && (
                <div className="space-y-1">
                  <span className="text-[8px] font-mono text-[oklch(0.50_0.02_260)] block">ACTIVE LOCAL MODEL:</span>
                  <select
                    value={activeModel}
                    onChange={async (e) => {
                      const val = e.target.value;
                      localStorage.setItem('ultron_model_pinned', '1');
                      setActiveModel(val);
                      const cfg = await getOllamaConfig();
                      cfg.model = val;
                      await setOllamaConfig(cfg);
                      setWarming(true);
                      await warmupOllamaModel(true);
                      setComputeTelemetry(await getRunningComputeTelemetry());
                      setWarming(false);
                    }}
                    className="w-full px-2 py-1.5 rounded-lg bg-[#101124] border border-[oklch(0.60_0.24_25/0.25)] text-[10px] text-white focus:outline-none"
                  >
                    {ollamaModels.map((m) => (
                      <option key={m.name} value={m.name}>
                        {m.name}{m.size > 0 ? ` (${(m.size / 1e9).toFixed(1)} GB)` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-1 pt-1 border-t border-[oklch(0.60_0.24_25/0.12)]">
                <span className="text-[8px] font-mono text-[oklch(0.50_0.02_260)] block">INSTALL BIGGER LOCAL MODEL:</span>
                <div className="flex gap-1">
                  <select
                    value={pullTag}
                    onChange={(e) => setPullTag(e.target.value)}
                    className="flex-1 px-2 py-1 rounded-lg bg-[#101124] border border-[oklch(0.60_0.24_25/0.2)] text-[9px] text-white focus:outline-none"
                  >
                    {RECOMMENDED_BIG_MODELS.map((m) => (
                      <option key={m.name} value={m.name}>{m.label}</option>
                    ))}
                  </select>
                  <button
                    onClick={async () => {
                      if (!pullTag || pullStatus.startsWith('Pulling')) return;
                      setPullStatus(`Pulling ${pullTag}...`);
                      const ok = await pullOllamaModel(pullTag, (st, pct) => {
                        setPullStatus(`${st}${pct !== undefined ? ` ${pct}%` : ''}`);
                      });
                      if (ok) {
                        const list = await listOllamaModels();
                        setOllamaModels(list);
                        localStorage.setItem('ultron_model_pinned', '1');
                        const cfg = await getOllamaConfig();
                        cfg.model = pullTag;
                        await setOllamaConfig(cfg);
                        setActiveModel(pullTag);
                        setPullStatus(`${pullTag} ready!`);
                      } else {
                        setPullStatus('Pull failed — check Ollama/network.');
                      }
                    }}
                    className="px-2.5 py-1 rounded-lg bg-[oklch(0.60_0.24_25)] hover:bg-[oklch(0.65_0.26_25)] text-white text-[9px] font-semibold cursor-pointer"
                  >
                    Pull
                  </button>
                </div>
                {pullStatus && <p className="text-[8px] font-mono text-[oklch(0.75_0.18_160)]">{pullStatus}</p>}
              </div>
            </div>
          )}

          {/* Ultron Voice Tuning */}
          <div className="pt-2 border-t border-[oklch(0.60_0.24_25/0.15)] space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-heading text-[8.5px] font-bold tracking-wider text-[oklch(0.65_0.26_25)] flex items-center gap-1">
                <Volume2 className="w-3 h-3" /> ULTRON VOICE SYNTHESIS
              </span>
              <button
                onClick={() => {
                  if (speechMuted) {
                    setSpeechMutedState(setSpeechMuted(false));
                  }
                  handleTalk('test-voice', 'I think a lot about meteors. The purity of them. Boom. The end.');
                }}
                className="px-2 py-0.5 rounded bg-[oklch(0.60_0.24_25/0.25)] hover:bg-[oklch(0.60_0.24_25/0.45)] text-white text-[8px] font-mono cursor-pointer"
              >
                {speakingMsgId === 'test-voice' ? 'Stop Test' : 'Test Sample'}
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1">
              {([
                ['fish', 'Ultron 2.0 (Fish)'],
                ['browser', 'Browser Voice'],
                ['server', 'Local Server'],
              ] as [VoiceMode, string][]).map(([mode, label]) => (
                <button
                  key={mode}
                  onClick={() => {
                    const next = saveSpeechConfig({ voiceMode: mode });
                    setSpeechCfg(next);
                    setVoiceStatus(getLastVoiceStatus());
                  }}
                  className={`px-1.5 py-1 rounded text-[8px] font-medium cursor-pointer transition-all ${
                    speechCfg.voiceMode === mode
                      ? 'bg-[oklch(0.60_0.24_25/0.3)] text-white border border-[oklch(0.60_0.24_25/0.6)]'
                      : 'bg-[#101124] text-[oklch(0.60_0.02_260)] hover:text-white border border-transparent'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {speechCfg.voiceMode === 'fish' && (
              <div className="space-y-1.5 bg-[#101124] p-2 rounded-lg border border-[oklch(0.60_0.24_25/0.15)]">
                <div className="flex items-center justify-between text-[8px] font-mono">
                  <span className="text-[oklch(0.75_0.18_160)]">Model: Ultron 2.0</span>
                  {speechCfg.fishVoiceId !== ULTRON_FISH_VOICE_ID && (
                    <button
                      onClick={() => setSpeechCfg(saveSpeechConfig({ fishVoiceId: ULTRON_FISH_VOICE_ID }))}
                      className="text-[oklch(0.65_0.26_25)] hover:underline cursor-pointer"
                    >
                      Reset ID
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-1">
                  <input
                    type="text"
                    value={speechCfg.fishVoiceId}
                    onChange={(e) => setSpeechCfg(saveSpeechConfig({ fishVoiceId: e.target.value }))}
                    placeholder={ULTRON_FISH_VOICE_ID}
                    className="col-span-2 px-2 py-1 rounded bg-[#0a0a18] border border-[oklch(0.60_0.24_25/0.2)] text-[8px] font-mono text-white focus:outline-none"
                    title="Fish Audio Reference Voice ID"
                  />
                  <select
                    value={speechCfg.fishModel}
                    onChange={(e) => setSpeechCfg(saveSpeechConfig({ fishModel: e.target.value as FishModelTier }))}
                    className="px-1.5 py-1 rounded bg-[#0a0a18] border border-[oklch(0.60_0.24_25/0.2)] text-[8px] font-mono text-white focus:outline-none"
                    title="Fish Audio Model Tier"
                  >
                    <option value="s3-pro-free">s3-pro-free</option>
                    <option value="s3-pro">s3-pro</option>
                    <option value="s2.1-pro-free">s2.1-free</option>
                  </select>
                </div>
                <input
                  type="password"
                  value={speechCfg.fishApiKey}
                  onChange={(e) => {
                    const next = saveSpeechConfig({ fishApiKey: e.target.value });
                    setSpeechCfg(next);
                  }}
                  placeholder="Paste Fish Audio API key (fish.audio/app/api-keys)"
                  className="w-full px-2 py-1 rounded bg-[#0a0a18] border border-[oklch(0.60_0.24_25/0.25)] text-[8.5px] font-mono text-white placeholder:text-[oklch(0.45_0.02_260)] focus:outline-none"
                />
                <p className="text-[7.5px] font-mono text-[oklch(0.60_0.02_260)] leading-tight">{voiceStatus}</p>
              </div>
            )}

            {speechCfg.voiceMode === 'server' && (
              <div className="bg-[#101124] p-2 rounded-lg border border-[oklch(0.60_0.24_25/0.12)]">
                <input
                  type="text"
                  value={speechCfg.voiceServerUrl}
                  onChange={(e) => setSpeechCfg(saveSpeechConfig({ voiceServerUrl: e.target.value, voiceServerEnabled: true }))}
                  placeholder="http://127.0.0.1:8765/tts"
                  className="w-full px-2 py-1 rounded bg-[#0a0a18] border border-[oklch(0.60_0.24_25/0.2)] text-[8.5px] font-mono text-white focus:outline-none"
                />
              </div>
            )}

            {voices.length > 0 && (
              <select
                value={speechCfg.voiceName || selectUltronVoice()?.name || ''}
                onChange={(e) => setSpeechCfg(saveSpeechConfig({ voiceName: e.target.value }))}
                className="w-full px-2 py-1 rounded-lg bg-[#101124] border border-[oklch(0.60_0.24_25/0.2)] text-[9px] text-white focus:outline-none"
                title="Fallback browser voice"
              >
                {voices.map((v) => <option key={v.name} value={v.name}>{v.name} ({v.lang})</option>)}
              </select>
            )}

            <div className="grid grid-cols-2 gap-2 text-[8px] font-mono text-[oklch(0.65_0.02_260)]">
              <label className="space-y-0.5">
                <span className="flex justify-between"><span>PITCH</span><span>{speechCfg.pitch.toFixed(2)}</span></span>
                <input
                  type="range" min="0.45" max="1.10" step="0.02"
                  value={speechCfg.pitch}
                  onChange={(e) => setSpeechCfg(saveSpeechConfig({ pitch: parseFloat(e.target.value) }))}
                  className="w-full accent-[oklch(0.60_0.24_25)] cursor-pointer"
                />
              </label>
              <label className="space-y-0.5">
                <span className="flex justify-between"><span>CADENCE</span><span>{speechCfg.rate.toFixed(2)}x</span></span>
                <input
                  type="range" min="0.65" max="1.15" step="0.02"
                  value={speechCfg.rate}
                  onChange={(e) => setSpeechCfg(saveSpeechConfig({ rate: parseFloat(e.target.value) }))}
                  className="w-full accent-[oklch(0.60_0.24_25)] cursor-pointer"
                />
              </label>
            </div>

            <label className="flex items-center justify-between bg-[#101124] px-2 py-1 rounded-lg border border-[oklch(0.60_0.24_25/0.12)] cursor-pointer">
              <span className="text-[8.5px] text-[oklch(0.85_0.01_20)]">Robotic Sub-Harmonic Resonance</span>
              <input
                type="checkbox"
                checked={speechCfg.metallicFx}
                onChange={(e) => setSpeechCfg(saveSpeechConfig({ metallicFx: e.target.checked }))}
                className="accent-[oklch(0.60_0.24_25)] cursor-pointer"
              />
            </label>

            <div className="bg-[#101124] px-2 py-1.5 rounded-lg border border-[oklch(0.60_0.24_25/0.15)] space-y-1.5">
              <label className="flex items-center justify-between cursor-pointer">
                <span className="text-[8.5px] text-[oklch(0.85_0.01_20)]">
                  Hands-Free Wake Word (<span className="text-[oklch(0.75_0.18_160)] font-mono">"Hey {speechCfg.nickname}"</span>)
                </span>
                <input
                  type="checkbox"
                  checked={speechCfg.wakeWordEnabled}
                  onChange={(e) => {
                    primeSpeechAudio();
                    const next = saveSpeechConfig({ wakeWordEnabled: e.target.checked });
                    setSpeechCfg(next);
                    emitUltronEvent('ultron-wake-changed', next.wakeWordEnabled);
                  }}
                  className="accent-[oklch(0.60_0.24_25)] cursor-pointer"
                />
              </label>
              <div className="flex items-center gap-1.5">
                <span className="text-[8px] font-mono text-[oklch(0.55_0.02_260)] shrink-0">NICKNAME</span>
                <input
                  type="text"
                  value={speechCfg.nickname}
                  onChange={(e) => {
                    const next = saveSpeechConfig({ nickname: e.target.value });
                    setSpeechCfg(next);
                    emitUltronEvent('ultron-nickname-changed', next.nickname);
                  }}
                  placeholder="Ultron (e.g. Jarvis, Nova)"
                  className="flex-1 px-2 py-0.5 rounded bg-[#0a0a18] border border-[oklch(0.60_0.24_25/0.2)] text-[8.5px] font-mono text-white focus:outline-none"
                  title="Custom wake-word nickname — supports Ultron/Ulton plus any name you set"
                />
              </div>
            </div>
          </div>

          <div className="bg-[#101124] px-2.5 py-2 rounded-lg border border-[oklch(0.65_0.20_160/0.25)] space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[8.5px] font-mono font-bold text-[oklch(0.65_0.20_160)] flex items-center gap-1.5">
                <Shield className="w-3 h-3" /> USER PRIVACY PROTECTION
              </span>
              <span className="px-1.5 py-0.5 rounded bg-[oklch(0.55_0.15_150/0.2)] text-[oklch(0.75_0.18_160)] text-[7px] font-mono">
                {incognitoActive ? 'INCOGNITO LOCKED' : 'INCOGNITO GUARD ACTIVE'}
              </span>
            </div>
            <label className="flex items-center justify-between cursor-pointer">
              <div>
                <span className="text-[9px] text-[oklch(0.85_0.01_20)] block">Strict Privacy Mode (Pause All Tracking)</span>
                <span className="text-[7.5px] font-mono text-[oklch(0.55_0.02_260)]">Blocks page indexing, error logs, search history &amp; screen capture everywhere</span>
              </div>
              <input
                type="checkbox"
                checked={privacyMode}
                onChange={(e) => void applyPrivacyModeToggle(e.target.checked)}
                className="accent-[oklch(0.65_0.20_160)] cursor-pointer"
              />
            </label>
            <div className="text-[7.5px] font-mono text-[oklch(0.55_0.02_260)] leading-relaxed">
              • Query tokens (`?token=`, `?code=`), PII/secrets, passwords, banking &amp; private tabs are auto-scrubbed.
            </div>
            <div className="flex items-center justify-between gap-2 pt-1 border-t border-[oklch(0.60_0.24_25/0.12)]">
              <button
                onClick={async () => {
                  await eraseAllUserPrivacyData();
                  clearProactiveResearchCache();
                  const freshProfile = await resetPersonalityData();
                  setPersonalityProfile(freshProfile);
                  setActivePreset('default');
                  setPersonalitySummary(await getPersonalitySummary());
                  setTrainingProfile(await buildTrainingProfile());
                  await refreshMemories();
                  setAuthorizedDomains(await getAuthorizedDomains());
                  setCoachEnabled(false);
                  setMessages([WELCOME_MSG]);
                  emitUltronEvent('ultron-data-erased');
                  setPrivacyNotice('All local browsing data, memories, profile & session chat erased.');
                  setTimeout(() => setPrivacyNotice(null), 4000);
                }}
                className="px-2.5 py-1 rounded bg-[oklch(0.60_0.24_25/0.25)] hover:bg-[oklch(0.60_0.24_25/0.45)] border border-[oklch(0.60_0.24_25/0.5)] text-white text-[8px] font-mono font-bold cursor-pointer flex items-center gap-1"
              >
                <Trash2 className="w-2.5 h-2.5" /> Erase All User Data
              </button>
              {privacyNotice && (
                <span className="text-[7.5px] font-mono text-[oklch(0.75_0.18_160)] truncate">{privacyNotice}</span>
              )}
            </div>
          </div>
        </div>
      )}

      {showPersonality && (
        <div className="px-3.5 py-2.5 bg-[#0a0a18] border-t border-[oklch(0.60_0.24_25/0.25)] text-[10px] space-y-2 select-none max-h-[280px] overflow-y-auto chat-scroll">
          <div className="flex items-center justify-between text-white">
            <span className="font-heading text-[9px] font-bold tracking-wider text-[oklch(0.65_0.26_25)] flex items-center gap-1.5">
              <Brain className="w-3 h-3 text-[oklch(0.65_0.26_25)]" />
              ULTRON NATURE MODES
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={async () => {
                  await setPersonalityPreset('default');
                  await setBlendConfig(null);
                  setActivePreset('default');
                  const prof = await getPersonalityProfile();
                  setPersonalityProfile(prof);
                  setPersonalitySummary(await getPersonalitySummary());
                }}
                className="flex items-center gap-1 text-[8px] text-[oklch(0.55_0.02_260)] hover:text-[oklch(0.65_0.26_25)] cursor-pointer"
                title="Reset to default Ultron"
              >
                <RotateCcw className="w-2.5 h-2.5" /> Reset
              </button>
              <button onClick={() => setShowPersonality(false)} className="text-[10px] text-[oklch(0.55_0.02_260)] hover:text-white cursor-pointer">
                ✕
              </button>
            </div>
          </div>
          {personalitySummary && <p className="text-[8px] text-[oklch(0.60_0.02_260)] italic">{personalitySummary}</p>}
          <div className="grid grid-cols-3 gap-1">
            {Object.entries(PERSONALITY_PRESETS).map(([key, p]) => (
              <button
                key={key}
                onClick={async () => {
                  await setPersonalityPreset(key);
                  await setBlendConfig(null);
                  setActivePreset(key);
                  const prof = await getPersonalityProfile();
                  setPersonalityProfile(prof);
                  setPersonalitySummary(await getPersonalitySummary());
                }}
                className={`p-1.5 rounded-lg text-left transition-all cursor-pointer ${
                  activePreset === key
                    ? 'bg-[oklch(0.60_0.24_25/0.25)] border border-[oklch(0.60_0.24_25/0.6)] shadow-[0_0_10px_oklch(0.60_0.24_25/0.3)]'
                    : 'bg-[#101124] border border-transparent hover:border-[oklch(0.60_0.24_25/0.3)] hover:bg-[#161730]'
                }`}
                title={p.description}
              >
                <div className="text-[9px] font-semibold text-white truncate">{p.badge}</div>
                <div className="text-[7px] text-[oklch(0.55_0.02_260)] truncate mt-0.5">{p.tagline.split(',')[0]}</div>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1 pt-1 border-t border-[oklch(0.60_0.24_25/0.1)] text-[7.5px] text-[oklch(0.45_0.02_260)]">
            <span>💡 Type <code className="text-[oklch(0.65_0.26_25)]">blend sarcastic + mentor</code> to fuse two natures</span>
          </div>
        </div>
      )}

      {showTracker && trainingProfile && (
        <div className="px-3.5 py-2.5 bg-[#0a0a18] border-t border-[oklch(0.60_0.24_25/0.25)] text-[9px] space-y-2 select-none">
          <div className="flex items-center justify-between text-white">
            <span className="font-heading text-[9px] font-bold tracking-wider text-[oklch(0.65_0.26_25)] flex items-center gap-1.5">
              <Database className="w-3 h-3 text-[oklch(0.65_0.26_25)]" />
              INTELLIGENCE ACCUMULATION
            </span>
            <button onClick={() => setShowTracker(false)} className="text-[10px] text-[oklch(0.55_0.02_260)] hover:text-white cursor-pointer">
              ✕
            </button>
          </div>
          <div className="grid grid-cols-4 gap-1 text-center">
            <div className="p-1.5 bg-[#101124] rounded-lg border border-[oklch(0.60_0.24_25/0.15)]"><span className="text-[8px] text-[oklch(0.55_0.02_260)]">Searches</span><b className="block text-white text-xs">{trainingProfile.totalSearches}</b></div>
            <div className="p-1.5 bg-[#101124] rounded-lg border border-[oklch(0.60_0.24_25/0.15)]"><span className="text-[8px] text-[oklch(0.55_0.02_260)]">Pages</span><b className="block text-[oklch(0.65_0.26_25)] text-xs">{trainingProfile.totalPageVisits}</b></div>
            <div className="p-1.5 bg-[#101124] rounded-lg border border-[oklch(0.60_0.24_25/0.15)]"><span className="text-[8px] text-[oklch(0.55_0.02_260)]">Domains</span><b className="block text-white text-xs">{trainingProfile.uniqueDomains.length}</b></div>
            <div className="p-1.5 bg-[#101124] rounded-lg border border-[oklch(0.60_0.24_25/0.15)]"><span className="text-[8px] text-[oklch(0.55_0.02_260)]">Actions</span><b className="block text-white text-xs">{trainingProfile.totalInteractions}</b></div>
          </div>
          <div className="flex justify-between items-center pt-1">
            <span className="text-[8px] text-[oklch(0.45_0.02_260)]">Autonomous local indexing active</span>
            <button onClick={async () => { await clearAllTracking(); setTrainingProfile(await buildTrainingProfile()); }} className="text-[8px] text-[oklch(0.65_0.26_25)] hover:underline cursor-pointer">
              Reset memory
            </button>
          </div>
        </div>
      )}

      {showMemory && (
        <div className="px-3.5 py-2.5 bg-[#0a0a18] border-t border-[oklch(0.60_0.24_25/0.25)] text-[9px] space-y-2 select-none max-h-[240px] overflow-y-auto chat-scroll">
          <div className="flex items-center justify-between text-white">
            <span className="font-heading text-[9px] font-bold tracking-wider text-[oklch(0.65_0.20_160)] flex items-center gap-1.5">
              <Shield className="w-3 h-3 text-[oklch(0.65_0.20_160)]" />
              OPT-IN RAG MEMORY
            </span>
            <button onClick={() => setShowMemory(false)} className="text-[10px] text-[oklch(0.55_0.02_260)] hover:text-white cursor-pointer">
              ✕
            </button>
          </div>

          {memories.pending.length > 0 && (
            <div className="space-y-1 bg-[#131226] p-2 rounded-lg border border-[oklch(0.70_0.20_60/0.4)]">
              <div className="text-[8px] font-mono text-[oklch(0.75_0.20_60)] font-bold">
                PENDING REVIEW ({memories.pending.length}) — Approve before permanent save:
              </div>
              {memories.pending.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-2 bg-[#0d0e1c] px-2 py-1 rounded">
                  <span className="text-[8.5px] text-white truncate flex-1">
                    <span className="text-[oklch(0.70_0.20_60)] font-mono">[{item.category}]</span> {item.content}
                  </span>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button
                      onClick={async () => { await approvePendingMemory(item.id); await refreshMemories(); }}
                      className="p-0.5 rounded bg-[oklch(0.55_0.15_150/0.25)] text-[oklch(0.65_0.20_150)] hover:bg-[oklch(0.55_0.15_150/0.5)] cursor-pointer"
                      title="Approve"
                    >
                      <Check className="w-2.5 h-2.5" />
                    </button>
                    <button
                      onClick={async () => { await rejectPendingMemory(item.id); await refreshMemories(); }}
                      className="p-0.5 rounded bg-[oklch(0.60_0.24_25/0.25)] text-[oklch(0.65_0.26_25)] hover:bg-[oklch(0.60_0.24_25/0.5)] cursor-pointer"
                      title="Reject"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-1">
            <div className="text-[8px] font-mono text-[oklch(0.55_0.02_260)]">
              PREFERENCES ({memories.preferences.length})
            </div>
            {memories.preferences.length === 0 ? (
              <p className="text-[8px] text-[oklch(0.45_0.02_260)] italic">No approved preferences yet.</p>
            ) : (
              memories.preferences.slice(0, 4).map((m) => (
                <div key={m.id} className="flex items-center justify-between gap-2 bg-[#101124] px-2 py-1 rounded border border-[oklch(0.60_0.24_25/0.12)]">
                  <span className="text-[8.5px] text-white truncate flex-1">{m.content}</span>
                  <button
                    onClick={async () => { await removeMemory(m.id); await refreshMemories(); }}
                    className="text-[oklch(0.50_0.02_260)] hover:text-[oklch(0.65_0.26_25)] cursor-pointer"
                    title="Remove"
                  >
                    <Trash2 className="w-2.5 h-2.5" />
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="space-y-1">
            <div className="text-[8px] font-mono text-[oklch(0.55_0.02_260)]">
              KNOWLEDGE & BROWSING ({memories.knowledge.length})
            </div>
            {memories.knowledge.length === 0 ? (
              <p className="text-[8px] text-[oklch(0.45_0.02_260)] italic">No indexed browsing/knowledge entries yet.</p>
            ) : (
              memories.knowledge.slice(0, 4).map((m) => (
                <div key={m.id} className="flex items-center justify-between gap-2 bg-[#101124] px-2 py-1 rounded border border-[oklch(0.60_0.24_25/0.12)]">
                  <div className="min-w-0 flex-1">
                    <div className="text-[8.5px] text-white truncate">{m.content}</div>
                    <div className="text-[7px] font-mono text-[oklch(0.50_0.02_260)]">
                      {m.trust} · {new Date(m.updatedAt).toISOString().slice(0, 10)}
                    </div>
                  </div>
                  <button
                    onClick={async () => { await removeMemory(m.id); await refreshMemories(); }}
                    className="text-[oklch(0.50_0.02_260)] hover:text-[oklch(0.65_0.26_25)] cursor-pointer flex-shrink-0"
                    title="Remove"
                  >
                    <Trash2 className="w-2.5 h-2.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {showCoach && (
        <UltronCoachPanel
          onClose={() => setShowCoach(false)}
          onStatusChange={setCoachEnabled}
        />
      )}

      {(attachments.length > 0 || fileNotice) && (
        <div className="border-t border-[oklch(0.60_0.24_25/0.2)] bg-[#090a19] px-2.5 py-2 space-y-1.5 flex-shrink-0">
          <div className="flex items-center justify-between text-[9px] font-mono">
            <span className="text-[oklch(0.65_0.26_25)] font-bold tracking-wider">
              ATTACHED FILES ({attachments.length}/{MAX_FILES})
            </span>
            {attachments.length > 0 && (
              <button
                onClick={clearAttachments}
                className="text-[oklch(0.55_0.02_260)] hover:text-white cursor-pointer"
                title="Remove all attached files"
              >
                Clear all
              </button>
            )}
          </div>
          {fileNotice && (
            <div className="text-[9px] font-mono text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded px-2 py-1">
              {fileNotice}
            </div>
          )}
          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto chat-scroll">
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-[#111226] border border-[oklch(0.60_0.24_25/0.3)] max-w-[165px]"
                  title={`${att.file.name} (${formatFileSize(att.file.size)})`}
                >
                  {att.type === 'image' && att.previewUrl ? (
                    <img src={att.previewUrl} alt={att.file.name} className="w-4 h-4 rounded object-cover flex-shrink-0" />
                  ) : (
                    <FileText className="w-3.5 h-3.5 text-[oklch(0.65_0.26_25)] flex-shrink-0" />
                  )}
                  <span className="text-[10px] text-white truncate">{att.file.name}</span>
                  <span className="text-[8.5px] font-mono text-[oklch(0.55_0.02_260)] flex-shrink-0">
                    {formatFileSize(att.file.size)}
                  </span>
                  <button
                    onClick={() => removeAttachment(att.id)}
                    className="text-[oklch(0.55_0.02_260)] hover:text-white cursor-pointer flex-shrink-0"
                    title={`Remove ${att.file.name}`}
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {voiceNotice && (
        <div className="border-t border-amber-500/30 bg-[#14101f] px-2.5 py-1 flex items-center justify-between gap-2 text-[8.5px] font-mono text-amber-300 flex-shrink-0">
          <span className="truncate">{voiceNotice}</span>
          <div className="flex items-center gap-1.5 flex-shrink-0">
            {micNeedsGrant && typeof chrome !== 'undefined' && chrome.tabs?.create && chrome.runtime?.getURL && (
              <button
                onClick={() => {
                  chrome.tabs.create({ url: chrome.runtime.getURL('/sidepanel.html?grantMic=1') });
                }}
                className="px-1.5 py-0.5 rounded bg-[oklch(0.60_0.24_25)] hover:bg-[oklch(0.65_0.26_25)] text-white text-[8px] font-bold cursor-pointer"
              >
                Allow Mic
              </button>
            )}
            <button onClick={() => { setVoiceNotice(null); setMicNeedsGrant(false); }} className="text-amber-200 hover:text-white cursor-pointer">
              <X className="w-2.5 h-2.5" />
            </button>
          </div>
        </div>
      )}

      {isListening && (
        <div className="border-t border-[oklch(0.60_0.24_25/0.35)] bg-[#140812] px-2.5 py-1 flex items-center justify-between gap-2 text-[9px] font-mono text-white flex-shrink-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="w-2 h-2 rounded-full bg-[oklch(0.65_0.26_25)] animate-ping flex-shrink-0" />
            <span className="truncate text-[oklch(0.85_0.08_25)]">Listening... speak now</span>
          </div>
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <button
              onClick={() => voiceSessionRef.current?.stop()}
              className="px-1.5 py-0.5 rounded bg-[oklch(0.60_0.24_25)] hover:bg-[oklch(0.65_0.26_25)] text-white text-[8px] font-bold cursor-pointer"
            >
              Send
            </button>
            <button
              onClick={() => {
                voiceSessionRef.current?.abort();
                voiceSessionRef.current = null;
                voicePrefixRef.current = '';
                setIsListening(false);
                setCoreState('idle');
              }}
              className="text-[oklch(0.65_0.02_260)] hover:text-white cursor-pointer"
              title="Cancel listening"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Input */}
      <div className="border-t border-[oklch(0.60_0.24_25/0.2)] p-2.5 bg-[#070714] flex items-center gap-2">
        <input
          ref={fileInputRef}
          type="file"
          multiple
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />
        <button
          onClick={() => fileInputRef.current?.click()}
          disabled={attachments.length >= MAX_FILES}
          className="relative w-8 h-8 rounded-lg bg-[#0e0f20] border border-[oklch(0.60_0.24_25/0.25)] flex items-center justify-center text-[oklch(0.65_0.26_25)] hover:text-white hover:bg-[oklch(0.60_0.24_25/0.2)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          title={attachments.length >= MAX_FILES ? `Maximum ${MAX_FILES} files reached` : `Attach up to ${MAX_FILES} files (${attachments.length}/${MAX_FILES})`}
        >
          <Paperclip className="w-3.5 h-3.5" />
          {attachments.length > 0 && (
            <span className="absolute -top-1 -right-1 px-1 rounded-full bg-[oklch(0.60_0.24_25)] text-[7.5px] font-mono font-bold text-white leading-tight">
              {attachments.length}/{MAX_FILES}
            </span>
          )}
        </button>
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onPaste={(e) => {
            if (e.clipboardData?.files?.length) {
              e.preventDefault();
              addFiles(e.clipboardData.files);
            }
          }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleSend(); } }}
          placeholder={isListening ? 'Listening...' : 'Message ULTRON, use mic, or drop up to 8 files...'}
          className="flex-1 bg-[#0d0e1e] border border-[oklch(0.60_0.24_25/0.25)] focus:border-[oklch(0.60_0.24_25/0.6)] rounded-lg px-3 py-2 text-xs text-white placeholder:text-[oklch(0.40_0.02_260)] focus:outline-none transition-colors"
        />
        <button
          onClick={handleToggleMic}
          disabled={isTyping && !isListening}
          className={`w-8 h-8 rounded-lg flex items-center justify-center transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
            isListening
              ? 'bg-[oklch(0.60_0.24_25)] text-white animate-pulse shadow-[0_0_12px_oklch(0.65_0.26_25/0.8)]'
              : 'bg-[#0e0f20] border border-[oklch(0.60_0.24_25/0.25)] text-[oklch(0.65_0.26_25)] hover:text-white hover:bg-[oklch(0.60_0.24_25/0.2)]'
          }`}
          title={isListening ? 'Stop listening and send' : 'Speak to ULTRON'}
        >
          {isListening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
        </button>
        <button
          onClick={handleSend}
          disabled={(!input.trim() && !attachments.length) || isTyping}
          className="w-8 h-8 rounded-lg bg-[oklch(0.60_0.24_25)] hover:bg-[oklch(0.65_0.26_25)] text-white flex items-center justify-center disabled:opacity-30 shadow-[0_0_8px_oklch(0.60_0.24_25/0.4)] transition-all cursor-pointer"
          title="Send"
        >
          <Zap className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
