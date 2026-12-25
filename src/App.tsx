import { useState, useCallback, useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import UltronHeader, { type Tab } from './components/UltronHeader';
import UltronChat from './components/UltronChat';
import UltronTasks from './components/UltronTasks';
import UltronData from './components/UltronData';
import UltronDashboard from './components/UltronDashboard';
import UltronCore3D, { type CoreState } from './components/UltronCore3D';
import { Zap, Shield, ShieldAlert, X, Flag, Eye, Volume2, Square, MessageSquare, Pause, Globe, ExternalLink, CheckCircle2, Sparkles, Mic, MicOff } from 'lucide-react';
import type { CoachSnapshot, CoachSuggestion, ProactiveResearchItem, ScreenAction, ScreenRemark, BrowserAgentAction, BrowserAgentStepLog, BrowserAgentTaskResult } from './types/ultron';
import { analyzeForCoaching, saveCoachSettings, reportBadSuggestion } from './services/coachService';
import { setLiveMonitorEnabled } from './services/screenMonitorService';
import { executeAuthorizedProactiveSearch } from './services/proactiveResearchService';
import { addTask } from './services/taskService';
import { speakText, stopSpeech, isVoiceInputSupported, startVoiceInput, startWakeWordListener, matchWakeWord, getSpeechConfig, saveSpeechConfig, syncSpeechConfigFromStorage, primeSpeechAudio, setSpeechMuted, isSpeechMuted, type VoiceInputSession } from './services/speechService';
import { isBrowserAutomationRequest, detectEarlyNavCommand, executeEarlyAction, runBrowserAgent, stopBrowserAgent } from './services/browserAgentService';
import { getFastChatEnabled, setFastChatEnabled } from './services/ollamaService';
import { emitUltronEvent, onUltronEvent, setPendingOverlayPrompt, consumePendingScreenRemark } from './services/internalBus';
import { sanitizeHttpUrl } from './services/securityService';
import { getPrivacyModeEnabled, setPrivacyModeEnabled, isIncognitoContext } from './services/privacyService';

const tabVariants = {
  initial: { opacity: 0, y: 15, scale: 0.98 },
  animate: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.22, ease: 'easeOut' as const } },
  exit: { opacity: 0, y: -10, scale: 0.98, transition: { duration: 0.15 } },
};

const TAB_COMPONENTS: Record<Tab, React.ComponentType> = {
  chat: UltronChat,
  tasks: UltronTasks,
  data: UltronData,
  system: UltronDashboard,
};

function TabContent({ activeTab }: { activeTab: Tab }) {
  const Component = TAB_COMPONENTS[activeTab];
  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={activeTab}
        variants={tabVariants}
        initial="initial"
        animate="animate"
        exit="exit"
        className="flex-1 min-h-0 flex flex-col overflow-hidden"
      >
        <Component />
      </motion.div>
    </AnimatePresence>
  );
}

export default function App({ isOverlay = false }: { isOverlay?: boolean }) {
  const [activeTab, setActiveTab] = useState<Tab>('chat');
  const [minimized, setMinimized] = useState(isOverlay);
  const [coreState, setCoreState] = useState<CoreState>('idle');
  const [coreBurst, setCoreBurst] = useState(0);
  const [mouse, setMouse] = useState({ x: 0, y: 0 });
  const [coachToast, setCoachToast] = useState<CoachSuggestion | null>(null);
  const [screenRemark, setScreenRemark] = useState<ScreenRemark | null>(null);
  const [proactiveResearch, setProactiveResearch] = useState<ProactiveResearchItem | null>(null);
  const [researchHover, setResearchHover] = useState(false);
  const [researchBusy, setResearchBusy] = useState(false);
  const [remarkSpeaking, setRemarkSpeaking] = useState(false);
  const [remarkHover, setRemarkHover] = useState(false);
  const [remarkActionBusy, setRemarkActionBusy] = useState(false);
  const [remarkFeedback, setRemarkFeedback] = useState<string | null>(null);
  const [overlayListening, setOverlayListening] = useState(false);
  const [overlayTranscript, setOverlayTranscript] = useState('');
  const [overlayMicError, setOverlayMicError] = useState<string | null>(null);
  const [overlayAgentBusy, setOverlayAgentBusy] = useState(false);
  const [overlayAgentSteps, setOverlayAgentSteps] = useState<BrowserAgentStepLog[]>([]);
  const [overlayAgentResult, setOverlayAgentResult] = useState<BrowserAgentTaskResult | null>(null);
  const [fastMode, setFastMode] = useState<boolean>(() => getFastChatEnabled());
  const [privacyMode, setPrivacyMode] = useState(false);
  const [wakeMode, setWakeMode] = useState<boolean>(() => getSpeechConfig().wakeWordEnabled);
  const [wakeNickname, setWakeNickname] = useState<string>(() => getSpeechConfig().nickname);
  const incognitoActive = isIncognitoContext();
  const overlayMicRef = useRef<VoiceInputSession | null>(null);
  const overlayWakeRef = useRef<VoiceInputSession | null>(null);
  const handleTabChange = useCallback((tab: Tab) => setActiveTab(tab), []);

  useEffect(() => {
    void syncSpeechConfigFromStorage().then((cfg) => {
      setWakeMode(cfg.wakeWordEnabled);
      setWakeNickname(cfg.nickname);
    });
    const offWake = onUltronEvent<boolean>('ultron-wake-changed', (val) => {
      if (typeof val === 'boolean') setWakeMode(val);
    });
    const offNick = onUltronEvent<string>('ultron-nickname-changed', (val) => {
      if (typeof val === 'string' && val.trim()) setWakeNickname(val.trim());
    });
    return () => {
      offWake();
      offNick();
    };
  }, []);

  useEffect(() => {
    return onUltronEvent<boolean>('ultron-fast-changed', (val) => {
      if (typeof val === 'boolean') setFastMode(val);
    });
  }, []);

  useEffect(() => {
    void getPrivacyModeEnabled().then(setPrivacyMode);
    return onUltronEvent<boolean>('ultron-privacy-changed', (val) => {
      if (typeof val === 'boolean') setPrivacyMode(val);
    });
  }, []);

  useEffect(() => {
    return onUltronEvent<CoreState>('ultron-core-state', (st) => {
      if (st) setCoreState(st);
    });
  }, []);

  useEffect(() => {
    if (!screenRemark || remarkHover) return;
    const timer = setTimeout(() => setScreenRemark(null), 20000);
    return () => clearTimeout(timer);
  }, [screenRemark, remarkHover]);

  const triggerChatPromptFromOverlay = useCallback((prompt: string, speakReply = false) => {
    const clean = prompt.trim();
    if (!clean) return;
    setPendingOverlayPrompt(clean, speakReply);
    stopSpeech();
    setRemarkSpeaking(false);
    setScreenRemark(null);
    setActiveTab('chat');
    setMinimized(false);
    emitUltronEvent('ultron-run-prompt', { prompt: clean, speakReply });
  }, []);

  const runCornerAgentTask = useCallback(async (
    goal: string,
    speakSummary = true,
    confirmed?: { actionKey: string; action: BrowserAgentAction },
  ) => {
    setOverlayAgentBusy(true);
    setOverlayAgentSteps([]);
    setOverlayAgentResult(null);
    setCoreState('thinking');
    try {
      const steps: BrowserAgentStepLog[] = [];
      const res = await runBrowserAgent(goal, {
        approvedActionKey: confirmed?.actionKey,
        confirmedAction: confirmed?.action,
        onStep: (step) => {
          steps.push(step);
          setOverlayAgentSteps([...steps]);
          setCoreState('responding');
        },
      });
      setOverlayAgentResult(res);
      setCoreState('idle');
      if (speakSummary && res.summary) {
        speakText(res.summary);
      }
    } finally {
      setOverlayAgentBusy(false);
    }
  }, []);

  const handleToggleOverlayMic = useCallback(() => {
    if (overlayListening) {
      primeSpeechAudio();
      overlayMicRef.current?.stop();
      return;
    }
    if (!isVoiceInputSupported()) {
      setOverlayMicError('Speech recognition is not supported in this browser.');
      return;
    }
    primeSpeechAudio();
    if (isSpeechMuted()) setSpeechMuted(false);
    setOverlayMicError(null);
    setOverlayTranscript('');
    let earlyTimer: ReturnType<typeof setTimeout> | null = null;
    const earlyFired = new Set<string>();
    let earlyOneShotDone = false;

    overlayMicRef.current = startVoiceInput({
      onStart: () => {
        setOverlayListening(true);
        setCoreState('thinking');
      },
      onInterim: (spoken) => {
        setOverlayTranscript(spoken);
        const early = detectEarlyNavCommand(spoken);
        if (early && !earlyFired.has(early.key)) {
          if (earlyTimer) clearTimeout(earlyTimer);
          earlyTimer = setTimeout(() => {
            if (!earlyFired.has(early.key)) {
              earlyFired.add(early.key);
              void executeEarlyAction(early.action).then((ok) => {
                if (ok && (early.action.type === 'scroll' || early.action.type === 'go_back' || early.action.type === 'switch_tab' || early.action.type === 'media' || early.action.type === 'reload')) {
                  earlyOneShotDone = true;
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
      onError: (_code, msg) => {
        if (earlyTimer) clearTimeout(earlyTimer);
        setOverlayListening(false);
        overlayMicRef.current = null;
        setCoreState('idle');
        setOverlayMicError(msg);
      },
      onEnd: (finalSpoken) => {
        if (earlyTimer) clearTimeout(earlyTimer);
        setOverlayListening(false);
        overlayMicRef.current = null;
        setCoreState('idle');
        setOverlayTranscript('');
        if (finalSpoken.trim()) {
          const wakeParsed = matchWakeWord(finalSpoken.trim());
          const cleanSpoken = wakeParsed.matched ? wakeParsed.strippedCommand : finalSpoken.trim();
          if (!cleanSpoken) return;
          if (
            earlyOneShotDone &&
            /^\s*(?:(?:scroll|page)\s+(?:down|up)|go\s+back|(?:refresh|reload)(?:\s+(?:this\s+)?(?:page|tab))?|(?:pause|resume|play|mute|unmute)(?:\s+(?:the\s+)?(?:video|audio|music|tab))?|switch\s+(?:to\s+)?(?:the\s+)?[a-z0-9 .-]{2,25}\s+tab)\s*$/i.test(cleanSpoken)
          ) {
            speakText('Done.');
            return;
          }
          if (isBrowserAutomationRequest(cleanSpoken)) {
            void runCornerAgentTask(cleanSpoken, true);
            return;
          }
          triggerChatPromptFromOverlay(cleanSpoken, true);
        }
      },
    });
  }, [overlayListening, runCornerAgentTask, triggerChatPromptFromOverlay]);

  useEffect(() => {
    if (!isOverlay || !minimized || !wakeMode || overlayListening || overlayAgentBusy) {
      overlayWakeRef.current?.abort();
      overlayWakeRef.current = null;
      return;
    }
    overlayWakeRef.current = startWakeWordListener({
      getNickname: () => wakeNickname,
      onError: () => {
        overlayWakeRef.current = null;
        const next = saveSpeechConfig({ wakeWordEnabled: false });
        setWakeMode(next.wakeWordEnabled);
        emitUltronEvent('ultron-wake-changed', false);
      },
      onWake: (command) => {
        primeSpeechAudio();
        if (isSpeechMuted()) setSpeechMuted(false);
        if (command) {
          if (isBrowserAutomationRequest(command)) {
            void runCornerAgentTask(command, true);
          } else {
            triggerChatPromptFromOverlay(command, true);
          }
        } else {
          overlayWakeRef.current?.abort();
          overlayWakeRef.current = null;
          handleToggleOverlayMic();
        }
      },
    });
    return () => {
      overlayWakeRef.current?.abort();
      overlayWakeRef.current = null;
    };
  }, [isOverlay, minimized, wakeMode, wakeNickname, overlayListening, overlayAgentBusy, runCornerAgentTask, triggerChatPromptFromOverlay, handleToggleOverlayMic]);

  useEffect(() => {
    return () => {
      overlayMicRef.current?.abort();
      overlayMicRef.current = null;
      overlayWakeRef.current?.abort();
      overlayWakeRef.current = null;
    };
  }, []);

  const handleExecuteRemarkAction = async (action: ScreenAction) => {
    if (remarkActionBusy) return;
    if (action.kind === 'add_task') {
      setRemarkActionBusy(true);
      try {
        await addTask(action.payload, 'high');
        setRemarkFeedback(`Saved task: "${action.payload}"`);
      } finally {
        setRemarkActionBusy(false);
      }
      return;
    }

    if (action.kind === 'web_search') {
      setRemarkActionBusy(true);
      try {
        const result = await executeAuthorizedProactiveSearch(
          action.payload,
          screenRemark?.message || 'Corner pop-up suggestion',
          window.location.href,
          screenRemark?.domain || window.location.hostname
        );
        if (result) {
          setProactiveResearch(result);
          setScreenRemark(null);
        } else {
          setRemarkFeedback('Web search disabled or no quick match returned — try Chat.');
        }
      } finally {
        setRemarkActionBusy(false);
      }
      return;
    }

    // Default: hand off prompt to ULTRON Chat and execute immediately
    triggerChatPromptFromOverlay(action.payload);
  };

  useEffect(() => {
    if (!proactiveResearch || researchHover || proactiveResearch.status === 'ask_first') return;
    const timer = setTimeout(() => setProactiveResearch(null), 18000);
    return () => clearTimeout(timer);
  }, [proactiveResearch, researchHover]);

  useEffect(() => {
    if (!isOverlay) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === 'u') {
        e.preventDefault();
        setMinimized((m) => !m);
      }
    };
    const onCoachCheck = async (e: Event) => {
      const snap = (e as CustomEvent<CoachSnapshot>).detail;
      if (!snap) return;
      const found = await analyzeForCoaching(snap, false);
      if (found.length > 0) setCoachToast(found[0]);
    };
    const onScreenRemark = (e: Event) => {
      const remark = (e as CustomEvent<ScreenRemark>).detail;
      if (remark?.message) {
        setRemarkFeedback(null);
        setScreenRemark(remark);
      }
    };
    const onProactiveResearch = (e: Event) => {
      const item = (e as CustomEvent<ProactiveResearchItem>).detail;
      if (item?.finding) setProactiveResearch(item);
    };
    const onPaused = () => {
      stopSpeech();
      setRemarkSpeaking(false);
      setScreenRemark(null);
      setProactiveResearch(null);
    };
    const onMin = () => setMinimized(true);
    window.addEventListener('keydown', onKey);
    const offCoach = onUltronEvent<CoachSnapshot>('ultron-coach-check', (snap) => {
      void onCoachCheck({ detail: snap } as unknown as Event);
    });
    const offRemark = onUltronEvent<ScreenRemark>('ultron-screen-remark', (remark) => {
      void onScreenRemark({ detail: remark } as unknown as Event);
    });
    const offResearch = onUltronEvent<ProactiveResearchItem>('ultron-proactive-research', (item) => {
      void onProactiveResearch({ detail: item } as unknown as Event);
    });
    const offPaused = onUltronEvent('ultron-monitoring-paused', onPaused);
    const offMin = onUltronEvent('ultron-minimize', onMin);
    const queuedRemark = consumePendingScreenRemark<ScreenRemark>();
    if (queuedRemark?.message) {
      setRemarkFeedback(null);
      setScreenRemark(queuedRemark);
    }
    return () => {
      window.removeEventListener('keydown', onKey);
      offCoach();
      offRemark();
      offResearch();
      offPaused();
      offMin();
    };
  }, [isOverlay]);

  if (isOverlay && minimized) {
    return (
      <div className="fixed bottom-5 right-5 z-[2147483647] select-none font-sans flex flex-col items-end gap-2">
        <AnimatePresence>
          {proactiveResearch && (
            <motion.div
              key={proactiveResearch.id}
              initial={{ opacity: 0, y: 12, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.95 }}
              transition={{ duration: 0.2 }}
              onMouseEnter={() => setResearchHover(true)}
              onMouseLeave={() => setResearchHover(false)}
              className="w-84 rounded-xl bg-[#0a0c1b]/95 backdrop-blur-md border border-[oklch(0.68_0.18_210/0.45)] p-3 text-[11px] text-white shadow-[0_8px_32px_rgba(0,0,0,0.75)] space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[9.5px] font-mono font-bold tracking-wider text-[oklch(0.75_0.18_205)]">
                  <Globe className="w-3 h-3" />
                  <span>
                    {proactiveResearch.status === 'ask_first'
                      ? 'CONFIRM RESEARCH'
                      : proactiveResearch.status === 'unavailable'
                        ? 'SEARCH UNAVAILABLE'
                        : 'RESEARCH FINDING'}
                  </span>
                </div>
                <button
                  onClick={() => setProactiveResearch(null)}
                  className="text-[oklch(0.55_0.02_260)] hover:text-white cursor-pointer"
                  title="Dismiss"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="text-[9px] font-mono text-[oklch(0.70_0.02_260)] bg-[#101326] px-2 py-1 rounded border border-[oklch(0.68_0.18_210/0.2)]">
                Searched: &quot;{proactiveResearch.query}&quot;
              </div>
              <p className="text-[11px] leading-relaxed text-[oklch(0.92_0.01_20)]">{proactiveResearch.finding}</p>
              {proactiveResearch.sourceUrl && sanitizeHttpUrl(proactiveResearch.sourceUrl) && (
                <a
                  href={sanitizeHttpUrl(proactiveResearch.sourceUrl)!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 text-[9.5px] font-mono text-[oklch(0.75_0.18_160)] hover:underline truncate"
                >
                  <ExternalLink className="w-2.5 h-2.5 flex-shrink-0" />
                  <span className="truncate">
                    {proactiveResearch.sourceTitle || proactiveResearch.sourceUrl}
                  </span>
                </a>
              )}
              {proactiveResearch.unverifiedNote && (
                <p className="text-[9px] text-amber-300/90 leading-snug">{proactiveResearch.unverifiedNote}</p>
              )}
              <div className="flex items-center justify-between pt-1.5 border-t border-[oklch(0.68_0.18_210/0.15)] text-[9.5px]">
                {proactiveResearch.status === 'ask_first' ? (
                  <div className="flex items-center gap-2.5">
                    <button
                      disabled={researchBusy}
                      onClick={async () => {
                        setResearchBusy(true);
                        const item = await executeAuthorizedProactiveSearch(
                          proactiveResearch.query,
                          proactiveResearch.triggerReason,
                          window.location.href,
                          proactiveResearch.domain,
                        );
                        setResearchBusy(false);
                        setProactiveResearch(item);
                      }}
                      className="text-[oklch(0.75_0.18_160)] hover:text-white cursor-pointer font-semibold disabled:opacity-50"
                    >
                      {researchBusy ? 'Searching...' : 'Approve Search'}
                    </button>
                    <button
                      onClick={() => setProactiveResearch(null)}
                      className="text-[oklch(0.65_0.02_260)] hover:text-white cursor-pointer"
                    >
                      Skip
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2.5">
                    <button
                      onClick={() => speakText(proactiveResearch.finding)}
                      className="flex items-center gap-1 text-[oklch(0.75_0.18_160)] hover:text-white cursor-pointer font-semibold"
                    >
                      <Volume2 className="w-3 h-3" /> Speak
                    </button>
                    <button
                      onClick={() => { setActiveTab('chat'); setMinimized(false); setProactiveResearch(null); }}
                      className="flex items-center gap-1 text-[oklch(0.70_0.15_250)] hover:text-white cursor-pointer"
                    >
                      <MessageSquare className="w-2.5 h-2.5" /> Discuss
                    </button>
                    <button
                      onClick={handleToggleOverlayMic}
                      className={`flex items-center gap-1 cursor-pointer font-semibold ${
                        overlayListening
                          ? 'text-[oklch(0.65_0.26_25)] animate-pulse'
                          : 'text-[oklch(0.75_0.20_25)] hover:text-white'
                      }`}
                      title={overlayListening ? 'Stop listening and send' : 'Speak a follow-up to ULTRON'}
                    >
                      {overlayListening ? <><MicOff className="w-2.5 h-2.5" /> Send</> : <><Mic className="w-2.5 h-2.5" /> Mic</>}
                    </button>
                  </div>
                )}
                <button
                  onClick={async () => {
                    await setLiveMonitorEnabled(false);
                    stopSpeech();
                    setRemarkSpeaking(false);
                    setScreenRemark(null);
                    setProactiveResearch(null);
                  }}
                  className="flex items-center gap-1 text-[oklch(0.60_0.02_260)] hover:text-[oklch(0.65_0.26_25)] cursor-pointer"
                  title="Pause all monitoring and research"
                >
                  <Pause className="w-2.5 h-2.5" /> Pause
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <AnimatePresence>
          {screenRemark && (
            <motion.div
              key={screenRemark.id}
              initial={{ opacity: 0, y: 12, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.95 }}
              transition={{ duration: 0.2 }}
              onMouseEnter={() => setRemarkHover(true)}
              onMouseLeave={() => setRemarkHover(false)}
              className="w-80 rounded-xl bg-[#0a0b18]/95 backdrop-blur-md border border-[oklch(0.60_0.24_25/0.45)] p-3 text-[11px] text-white shadow-[0_8px_32px_rgba(0,0,0,0.75)] space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[9.5px] font-mono font-bold tracking-wider text-[oklch(0.65_0.26_25)]">
                  <Eye className="w-3 h-3 animate-pulse" />
                  <span>ULTRON · {screenRemark.category.toUpperCase()}</span>
                  {screenRemark.domain && <span className="text-[oklch(0.55_0.02_260)] font-normal truncate max-w-[110px]">({screenRemark.domain})</span>}
                </div>
                <button
                  onClick={() => { stopSpeech(); setRemarkSpeaking(false); setScreenRemark(null); }}
                  className="text-[oklch(0.55_0.02_260)] hover:text-white cursor-pointer"
                  title="Dismiss"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="text-[11px] leading-relaxed text-[oklch(0.92_0.01_20)]">{screenRemark.message}</p>
              {screenRemark.actions && screenRemark.actions.length > 0 && (
                <div className="space-y-1 pt-0.5">
                  <div className="text-[9px] font-mono uppercase tracking-wider text-[oklch(0.62_0.02_260)]">
                    Want ULTRON to handle this?
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {screenRemark.actions.map((act, idx) => (
                      <button
                        key={act.id}
                        disabled={remarkActionBusy}
                        onClick={() => handleExecuteRemarkAction(act)}
                        className={`flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-semibold cursor-pointer transition-colors disabled:opacity-50 ${
                          idx === 0
                            ? 'bg-[oklch(0.60_0.24_25/0.25)] border border-[oklch(0.65_0.26_25/0.6)] text-white hover:bg-[oklch(0.60_0.24_25/0.42)]'
                            : 'bg-[#14152a] border border-[oklch(0.60_0.24_25/0.25)] text-[oklch(0.85_0.02_250)] hover:border-[oklch(0.65_0.26_25/0.55)] hover:text-white'
                        }`}
                        title={act.payload}
                      >
                        <Sparkles className="w-2.5 h-2.5 text-[oklch(0.75_0.22_25)]" />
                        <span>{remarkActionBusy ? 'Working...' : act.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {remarkFeedback && (
                <div className="flex items-center gap-1 text-[10px] text-[oklch(0.78_0.18_160)] bg-[oklch(0.75_0.18_160/0.1)] border border-[oklch(0.75_0.18_160/0.3)] rounded px-2 py-1">
                  <CheckCircle2 className="w-3 h-3 flex-shrink-0" />
                  <span className="truncate">{remarkFeedback}</span>
                </div>
              )}
              <div className="flex items-center justify-between pt-1.5 border-t border-[oklch(0.60_0.24_25/0.15)] text-[9.5px]">
                <div className="flex items-center gap-2.5">
                  <button
                    onClick={() => {
                      if (remarkSpeaking) {
                        stopSpeech();
                        setRemarkSpeaking(false);
                      } else {
                        speakText(screenRemark.message, {
                          onStart: () => setRemarkSpeaking(true),
                          onEnd: () => setRemarkSpeaking(false),
                        });
                      }
                    }}
                    className="flex items-center gap-1 text-[oklch(0.75_0.18_160)] hover:text-white cursor-pointer font-semibold"
                  >
                    {remarkSpeaking ? <><Square className="w-2.5 h-2.5 fill-current" /> Stop</> : <><Volume2 className="w-3 h-3" /> Speak</>}
                  </button>
                  <button
                    onClick={() => { setActiveTab('chat'); setMinimized(false); setScreenRemark(null); }}
                    className="flex items-center gap-1 text-[oklch(0.70_0.15_250)] hover:text-white cursor-pointer"
                  >
                    <MessageSquare className="w-2.5 h-2.5" /> Chat
                  </button>
                  <button
                    onClick={handleToggleOverlayMic}
                    className={`flex items-center gap-1 cursor-pointer font-semibold ${
                      overlayListening
                        ? 'text-[oklch(0.65_0.26_25)] animate-pulse'
                        : 'text-[oklch(0.75_0.20_25)] hover:text-white'
                    }`}
                    title={overlayListening ? 'Stop listening and send' : 'Speak a reply to ULTRON'}
                  >
                    {overlayListening ? <><MicOff className="w-2.5 h-2.5" /> Send</> : <><Mic className="w-2.5 h-2.5" /> Mic</>}
                  </button>
                </div>
                <button
                  onClick={async () => { await setLiveMonitorEnabled(false); stopSpeech(); setRemarkSpeaking(false); setScreenRemark(null); }}
                  className="flex items-center gap-1 text-[oklch(0.60_0.02_260)] hover:text-[oklch(0.65_0.26_25)] cursor-pointer"
                  title="Pause live screen remarks"
                >
                  <Pause className="w-2.5 h-2.5" /> Pause
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        {coachToast && (
          <div className="w-80 rounded-xl bg-[#0d0d1c] border border-[oklch(0.75_0.20_60/0.5)] p-3 text-[11px] text-white shadow-[0_8px_30px_rgba(0,0,0,0.65)] space-y-1.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-[oklch(0.80_0.18_60)]">
                <ShieldAlert className="w-3.5 h-3.5 flex-shrink-0" />
                <span>{coachToast.headline}</span>
              </div>
              <button onClick={() => setCoachToast(null)} className="text-[oklch(0.55_0.02_260)] hover:text-white cursor-pointer" title="Dismiss">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-[10px] text-[oklch(0.80_0.01_20)]">{coachToast.evidence}</p>
            <p className="text-[10px] text-[oklch(0.75_0.18_160)]">{coachToast.nextStep}</p>
            <div className="flex items-center justify-between pt-1 border-t border-[oklch(0.60_0.24_25/0.15)] text-[9.5px]">
              <div className="flex gap-2.5">
                <button onClick={() => setCoachToast(null)} className="text-[oklch(0.65_0.02_260)] hover:text-white cursor-pointer">Dismiss</button>
                <button
                  onClick={async () => { await saveCoachSettings({ enabled: false }); setCoachToast(null); }}
                  className="text-[oklch(0.65_0.02_260)] hover:text-white cursor-pointer"
                >
                  Pause
                </button>
              </div>
              <button
                onClick={async () => { await reportBadSuggestion(coachToast); setCoachToast(null); }}
                className="flex items-center gap-1 text-[oklch(0.65_0.26_25)] hover:underline cursor-pointer"
              >
                <Flag className="w-2.5 h-2.5" /> Bad suggestion
              </button>
            </div>
          </div>
        )}
        {(overlayAgentBusy || overlayAgentResult) && (
          <div className="w-80 rounded-xl bg-[#0a0c1b]/95 backdrop-blur-md border border-[oklch(0.65_0.26_25/0.5)] p-3 text-[10.5px] text-white shadow-[0_8px_32px_rgba(0,0,0,0.75)] space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[9.5px] font-mono font-bold tracking-wider text-[oklch(0.75_0.22_25)]">
                <Zap className={`w-3 h-3 ${overlayAgentBusy ? 'animate-pulse' : ''}`} />
                <span>{overlayAgentBusy ? 'ULTRON AGENT WORKING...' : 'ULTRON AGENT'}</span>
              </div>
              <div className="flex items-center gap-1.5">
                {overlayAgentBusy ? (
                  <button
                    onClick={() => stopBrowserAgent()}
                    className="px-2 py-0.5 rounded bg-[oklch(0.60_0.24_25)] text-[9px] font-mono font-bold cursor-pointer"
                  >
                    Stop
                  </button>
                ) : (
                  <button
                    onClick={() => { setOverlayAgentResult(null); setOverlayAgentSteps([]); }}
                    className="text-[oklch(0.55_0.02_260)] hover:text-white cursor-pointer"
                    title="Dismiss"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
            {(overlayAgentResult?.steps || overlayAgentSteps).slice(-4).map((s) => (
              <div key={s.step} className="text-[9.5px] font-mono text-[oklch(0.80_0.02_250)] truncate">
                {s.ok ? '✓' : '✗'} Step {s.step} ({s.action}): {s.result}
              </div>
            ))}
            {overlayAgentResult && (
              <>
                <p className="text-[10.5px] leading-snug text-[oklch(0.94_0.01_20)]">{overlayAgentResult.summary}</p>
                {overlayAgentResult.pausedForConfirmation && (
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      onClick={() => {
                        const conf = overlayAgentResult.pausedForConfirmation!;
                        const actionKey = `${conf.action.type}:${'refId' in conf.action ? conf.action.refId : ''}:${conf.targetLabel}`;
                        void runCornerAgentTask(conf.goal, true, { actionKey, action: conf.action });
                      }}
                      className="px-2 py-0.5 rounded bg-[oklch(0.60_0.24_25)] hover:bg-[oklch(0.65_0.26_25)] text-white text-[9.5px] font-mono font-bold cursor-pointer"
                    >
                      Confirm &amp; Continue
                    </button>
                    <button
                      onClick={() => setOverlayAgentResult(null)}
                      className="px-2 py-0.5 rounded bg-[#141529] text-[oklch(0.70_0.02_260)] hover:text-white text-[9.5px] font-mono cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )}
                <div className="flex items-center justify-between pt-1 border-t border-[oklch(0.60_0.24_25/0.15)] text-[9px] font-mono">
                  <button
                    onClick={() => speakText(overlayAgentResult.summary)}
                    className="flex items-center gap-1 text-[oklch(0.75_0.18_160)] hover:text-white cursor-pointer"
                  >
                    <Volume2 className="w-2.5 h-2.5" /> Speak
                  </button>
                  <button
                    onClick={() => { setActiveTab('chat'); setMinimized(false); setOverlayAgentResult(null); }}
                    className="text-[oklch(0.70_0.15_250)] hover:text-white cursor-pointer"
                  >
                    Open Chat
                  </button>
                </div>
              </>
            )}
          </div>
        )}
        {overlayMicError && (
          <div className="w-72 rounded-lg bg-[#14101f] border border-amber-500/40 px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10px] font-mono text-amber-300 shadow-lg">
            <span className="truncate">{overlayMicError}</span>
            <button onClick={() => setOverlayMicError(null)} className="text-amber-200 hover:text-white cursor-pointer flex-shrink-0">
              <X className="w-3 h-3" />
            </button>
          </div>
        )}
        {overlayListening && (
          <div className="w-72 rounded-xl bg-[#140812]/95 border border-[oklch(0.65_0.26_25/0.6)] px-3 py-2 text-[10.5px] text-white shadow-[0_8px_24px_rgba(0,0,0,0.7)] space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-mono text-[9.5px] text-[oklch(0.85_0.08_25)]">
                <span className="w-2 h-2 rounded-full bg-[oklch(0.65_0.26_25)] animate-ping" />
                <span>LISTENING...</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => overlayMicRef.current?.stop()}
                  className="px-1.5 py-0.5 rounded bg-[oklch(0.60_0.24_25)] hover:bg-[oklch(0.65_0.26_25)] text-[9px] font-mono font-bold cursor-pointer"
                >
                  Send
                </button>
                <button
                  onClick={() => {
                    overlayMicRef.current?.abort();
                    overlayMicRef.current = null;
                    setOverlayListening(false);
                    setOverlayTranscript('');
                    setCoreState('idle');
                  }}
                  className="text-[9px] font-mono text-[oklch(0.65_0.02_260)] hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
            <p className="text-[10.5px] text-[oklch(0.90_0.01_20)] truncate">
              {overlayTranscript || 'Speak now to ask ULTRON...'}
            </p>
          </div>
        )}
        <div className="flex items-center gap-2">
          <motion.button
            onClick={handleToggleOverlayMic}
            whileHover={{ scale: 1.08 }}
            whileTap={{ scale: 0.94 }}
            className={`w-10 h-10 rounded-full flex items-center justify-center border shadow-[0_0_16px_oklch(0.60_0.24_25/0.35)] cursor-pointer transition-all ${
              overlayListening
                ? 'bg-[oklch(0.60_0.24_25)] border-white/60 text-white animate-pulse'
                : 'bg-[oklch(0.08_0.02_260)] border-[oklch(0.60_0.24_25/0.4)] text-[oklch(0.65_0.26_25)] hover:text-white'
            }`}
            title={overlayListening ? 'Stop listening & send to ULTRON' : 'Speak to ULTRON'}
          >
            {overlayListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </motion.button>
          <motion.button
            onClick={() => setMinimized(false)}
            whileHover={{ scale: 1.08 }}
            whileTap={{ scale: 0.94 }}
            className="relative flex items-center gap-2.5 px-3.5 py-2.5 rounded-full bg-[oklch(0.08_0.02_260)] border border-[oklch(0.60_0.24_25/0.4)] text-white shadow-[0_0_20px_oklch(0.60_0.24_25/0.35)] cursor-pointer group"
            title="Open ULTRON Assistant (Alt + U)"
          >
            <div className="relative w-4 h-4 flex items-center justify-center">
              <span className="absolute w-full h-full rounded-full bg-[oklch(0.65_0.26_25)] animate-ping opacity-75" />
              <span className="relative w-2.5 h-2.5 rounded-full bg-[oklch(0.65_0.26_25)] shadow-[0_0_8px_oklch(0.65_0.26_25)]" />
            </div>
            <span className="font-heading text-xs font-bold tracking-[0.2em] text-[oklch(0.95_0.01_20)]">
              U<span className="text-[oklch(0.65_0.26_25)]">L</span>TRON
            </span>
            <Zap className="w-3.5 h-3.5 text-[oklch(0.65_0.26_25)] group-hover:rotate-12 transition-transform" />
          </motion.button>
        </div>
      </div>
    );
  }

  if (isOverlay) {
    return (
      <div className="fixed bottom-5 right-5 z-[2147483647] font-sans">
        <motion.div
          initial={{ opacity: 0, scale: 0.92, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.92, y: 20 }}
          transition={{ duration: 0.22, ease: 'easeOut' }}
          className="w-[440px] h-[600px] max-w-[95vw] max-h-[85vh] rounded-2xl bg-[#06060d] border border-[oklch(0.60_0.24_25/0.3)] shadow-[0_0_35px_oklch(0.60_0.24_25/0.25)] flex flex-col overflow-hidden relative"
        >
          <div className="relative z-20">
            <UltronHeader activeTab={activeTab} onTabChange={handleTabChange} onMinimize={() => setMinimized(true)} />
          </div>
          <main className="flex-1 flex flex-col relative z-10 overflow-hidden min-h-0">
            <TabContent activeTab={activeTab} />
          </main>
        </motion.div>
      </div>
    );
  }

  return (
    <div
      onMouseMove={(e) => {
        const w = window.innerWidth || 1;
        const h = window.innerHeight || 1;
        setMouse({ x: (e.clientX / w) * 2 - 1, y: -(e.clientY / h) * 2 + 1 });
      }}
      className="h-screen flex flex-col bg-[#06060d] text-[oklch(0.95_0.01_20)] font-sans overflow-hidden relative"
    >
      <div className="ultron-bg" aria-hidden="true" />
      <div className="ultron-grid" aria-hidden="true" />
      <div className="scanline" aria-hidden="true" />
      <div className="absolute inset-0 z-0 pointer-events-none opacity-25">
        <UltronCore3D state={coreState} mouse={mouse} burstTrigger={coreBurst} />
      </div>
      <UltronHeader
        activeTab={activeTab}
        onTabChange={handleTabChange}
        onLogoClick={() => {
          setCoreBurst((p) => p + 1);
          setCoreState('responding');
          setTimeout(() => setCoreState('idle'), 1200);
        }}
      />
      <main className="flex-1 flex flex-col min-h-0 relative z-10 overflow-hidden">
        <div className="flex-1 max-w-5xl w-full mx-auto flex flex-col p-3 min-h-0 overflow-hidden">
          <TabContent activeTab={activeTab} />
        </div>
      </main>
      <footer className="relative z-20 flex items-center justify-between px-4 py-1.5 bg-[#05050c]/90 border-t border-[oklch(0.60_0.24_25/0.2)] text-[9px] font-mono select-none">
        <span className="text-[oklch(0.45_0.02_260)]">WEB PORTAL</span>
        <div className="flex items-center gap-3">
          <button
            onClick={() => {
              const next = setFastChatEnabled(!fastMode);
              setFastMode(next);
              emitUltronEvent('ultron-fast-changed', next);
            }}
            className={`flex items-center gap-1 cursor-pointer ${fastMode ? 'text-[oklch(0.78_0.20_145)] font-bold' : 'text-[oklch(0.50_0.02_260)] hover:text-white'}`}
            title="Toggle fast browsing and concise chat mode"
          >
            <Zap className="w-2.5 h-2.5" /> FAST:{fastMode ? 'ON' : 'OFF'}
          </button>
          <button
            onClick={async () => {
              const next = await setPrivacyModeEnabled(!privacyMode);
              setPrivacyMode(next);
              emitUltronEvent('ultron-privacy-changed', next);
              if (next) emitUltronEvent('ultron-monitoring-paused');
            }}
            className={`flex items-center gap-1 cursor-pointer ${privacyMode || incognitoActive ? 'text-[oklch(0.75_0.18_160)] font-bold' : 'text-[oklch(0.50_0.02_260)] hover:text-white'}`}
            title={incognitoActive ? 'Incognito protection active' : 'Toggle Strict Privacy Mode'}
          >
            <Shield className="w-2.5 h-2.5" /> PRIV:{privacyMode || incognitoActive ? 'ON' : 'STD'}
          </button>
          <button
            onClick={() => {
              primeSpeechAudio();
              const next = saveSpeechConfig({ wakeWordEnabled: !wakeMode });
              setWakeMode(next.wakeWordEnabled);
              emitUltronEvent('ultron-wake-changed', next.wakeWordEnabled);
            }}
            className={`flex items-center gap-1 cursor-pointer ${wakeMode ? 'text-[oklch(0.75_0.18_160)] font-bold' : 'text-[oklch(0.50_0.02_260)] hover:text-white'}`}
            title={`Toggle hands-free "Hey ${wakeNickname}" wake-word listener`}
          >
            HEY:{wakeMode ? wakeNickname.toUpperCase().slice(0, 8) : 'OFF'}
          </button>
          <button
            onClick={() => {
              setActiveTab('chat');
              emitUltronEvent('ultron-toggle-mic');
            }}
            className="flex items-center gap-1 text-[oklch(0.65_0.26_25)] hover:text-white cursor-pointer"
            title="Voice command / Speak to ULTRON"
          >
            <Mic className="w-2.5 h-2.5" /> MIC
          </button>
          <span className="text-[oklch(0.75_0.18_160)] font-semibold tracking-wider">{coreState.toUpperCase()}</span>
        </div>
        <span className="text-[oklch(0.45_0.02_260)] tracking-wider">ULTRON.OS</span>
      </footer>
    </div>
  );
}
