import { useState, useCallback, useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Zap, Mic, Shield } from 'lucide-react';
import UltronHeader, { type Tab } from '../../src/components/UltronHeader';
import UltronChat from '../../src/components/UltronChat';
import UltronTasks from '../../src/components/UltronTasks';
import UltronData from '../../src/components/UltronData';
import UltronDashboard from '../../src/components/UltronDashboard';
import UltronCore3D, { type CoreState } from '../../src/components/UltronCore3D';
import { getFastChatEnabled, setFastChatEnabled } from '../../src/services/ollamaService';
import { emitUltronEvent, onUltronEvent } from '../../src/services/internalBus';
import { getPrivacyModeEnabled, setPrivacyModeEnabled, isIncognitoContext } from '../../src/services/privacyService';
import { getSpeechConfig, saveSpeechConfig, primeSpeechAudio } from '../../src/services/speechService';

const TAB_MAP: Record<Tab, React.ComponentType> = {
  chat: UltronChat,
  tasks: UltronTasks,
  data: UltronData,
  system: UltronDashboard,
};

function HudStatusLine({ coreState, onMicClick }: { coreState: CoreState; onMicClick: () => void }) {
  const [time, setTime] = useState('');
  const [fastMode, setFastMode] = useState<boolean>(() => getFastChatEnabled());
  const [privacyMode, setPrivacyMode] = useState(false);
  const [wakeEnabled, setWakeEnabled] = useState<boolean>(() => getSpeechConfig().wakeWordEnabled);
  const [nickname, setNickname] = useState<string>(() => getSpeechConfig().nickname);
  const incognitoActive = isIncognitoContext();

  useEffect(() => {
    const fn = () => setTime(new Date().toLocaleTimeString('en-US', { hour12: false }));
    fn();
    const id = setInterval(fn, 1000);
    void getPrivacyModeEnabled().then(setPrivacyMode);
    const offFastSync = onUltronEvent<boolean>('ultron-fast-changed', (val) => {
      if (typeof val === 'boolean') setFastMode(val);
    });
    const offPrivacySync = onUltronEvent<boolean>('ultron-privacy-changed', (val) => {
      if (typeof val === 'boolean') setPrivacyMode(val);
    });
    const offWakeSync = onUltronEvent<boolean>('ultron-wake-changed', (val) => {
      if (typeof val === 'boolean') setWakeEnabled(val);
    });
    const offNickSync = onUltronEvent<string>('ultron-nickname-changed', (val) => {
      if (typeof val === 'string' && val.trim()) setNickname(val.trim());
    });
    return () => {
      clearInterval(id);
      offFastSync();
      offPrivacySync();
      offWakeSync();
      offNickSync();
    };
  }, []);

  const stateCfg = {
    idle: { color: 'text-[oklch(0.55_0.15_150)]', bg: 'bg-[oklch(0.55_0.15_150)]', label: 'STANDBY' },
    thinking: { color: 'text-[oklch(0.70_0.20_60)]', bg: 'bg-[oklch(0.70_0.20_60)]', label: 'THINKING' },
    responding: { color: 'text-[oklch(0.65_0.26_25)]', bg: 'bg-[oklch(0.65_0.26_25)]', label: 'ACTIVE' },
    alert: { color: 'text-[oklch(0.65_0.30_20)]', bg: 'bg-[oklch(0.65_0.30_20)]', label: 'ALERT' },
  }[coreState] || { color: 'text-[oklch(0.55_0.15_150)]', bg: 'bg-[oklch(0.55_0.15_150)]', label: 'STANDBY' };

  return (
    <footer className="relative z-30 flex items-center justify-between px-3.5 py-1.5 bg-[#05050c]/90 border-t border-[oklch(0.60_0.24_25/0.2)] text-[9px] font-mono select-none">
      <span className="text-[oklch(0.45_0.02_260)]">{time}</span>
      <div className="flex items-center gap-2.5">
        <button
          onClick={() => {
            const next = setFastChatEnabled(!fastMode);
            setFastMode(next);
            emitUltronEvent('ultron-fast-changed', next);
          }}
          className={`flex items-center gap-0.5 cursor-pointer ${fastMode ? 'text-[oklch(0.78_0.20_145)] font-bold' : 'text-[oklch(0.50_0.02_260)] hover:text-white'}`}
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
          className={`flex items-center gap-0.5 cursor-pointer ${privacyMode || incognitoActive ? 'text-[oklch(0.75_0.18_160)] font-bold' : 'text-[oklch(0.50_0.02_260)] hover:text-white'}`}
          title={incognitoActive ? 'Incognito protection active' : 'Toggle Strict Privacy Mode'}
        >
          <Shield className="w-2.5 h-2.5" /> PRIV:{privacyMode || incognitoActive ? 'ON' : 'STD'}
        </button>
        <button
          onClick={() => {
            primeSpeechAudio();
            const next = saveSpeechConfig({ wakeWordEnabled: !wakeEnabled });
            setWakeEnabled(next.wakeWordEnabled);
            emitUltronEvent('ultron-wake-changed', next.wakeWordEnabled);
          }}
          className={`flex items-center gap-0.5 cursor-pointer ${wakeEnabled ? 'text-[oklch(0.75_0.18_160)] font-bold' : 'text-[oklch(0.50_0.02_260)] hover:text-white'}`}
          title={`Toggle hands-free wake word ("Hey ${nickname}")`}
        >
          HEY:{wakeEnabled ? nickname.toUpperCase().slice(0, 6) : 'OFF'}
        </button>
        <button
          onClick={onMicClick}
          className="flex items-center gap-0.5 text-[oklch(0.65_0.26_25)] hover:text-white cursor-pointer"
          title="Voice command / Speak to ULTRON"
        >
          <Mic className="w-2.5 h-2.5" /> MIC
        </button>
        <div className={`flex items-center gap-1.5 ${stateCfg.color}`}>
          <span className={`w-1.5 h-1.5 rounded-full ${stateCfg.bg} animate-pulse`} />
          <span className="font-semibold tracking-wider">{stateCfg.label}</span>
        </div>
      </div>
      <span className="text-[oklch(0.45_0.02_260)] tracking-wider">ULTRON.OS</span>
    </footer>
  );
}

export default function PopupApp({ isSidePanel = false }: { isSidePanel?: boolean }) {
  const [activeTab, setActiveTab] = useState<Tab>('chat');
  const [minimized, setMinimized] = useState(false);
  const [coreState, setCoreState] = useState<CoreState>('idle');
  const [coreBurst, setCoreBurst] = useState(0);
  const [mouse, setMouse] = useState({ x: 0, y: 0 });
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isSidePanel) return;
    const h = minimized ? '54px' : '600px';
    document.documentElement.style.height = h;
    document.body.style.height = h;
    const root = document.getElementById('root');
    if (root) root.style.height = h;
  }, [minimized, isSidePanel]);

  const openSidePanel = useCallback(async () => {
    try {
      const sp = (chrome as any).sidePanel;
      if (sp?.open && chrome.windows?.getCurrent) {
        const win = await chrome.windows.getCurrent();
        if (win?.id) {
          await sp.open({ windowId: win.id });
          window.close();
        }
      }
    } catch {}
  }, []);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (!containerRef.current) return;
    const r = containerRef.current.getBoundingClientRect();
    setMouse({ x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -((e.clientY - r.top) / r.height) * 2 + 1 });
  }, []);

  useEffect(() => {
    const offState = onUltronEvent<CoreState>('ultron-core-state', (st) => {
      if (st) setCoreState(st);
    });
    const offMin = onUltronEvent('ultron-minimize', () => setMinimized((m) => !m));
    return () => {
      offState();
      offMin();
    };
  }, []);

  const ActiveComponent = TAB_MAP[activeTab];

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMouseMove}
      className={`flex flex-col ${
        minimized
          ? isSidePanel ? 'w-full h-[54px] min-w-[340px]' : 'w-[440px] h-[54px]'
          : isSidePanel ? 'w-full h-screen min-w-[340px]' : 'w-[440px] h-[600px]'
      } overflow-hidden relative bg-[#06060e] text-[oklch(0.92_0.01_20)] font-sans transition-all duration-150`}
    >
      {/* 3D Core Ambient Background */}
      <div className="absolute inset-0 z-0 pointer-events-none opacity-25">
        <UltronCore3D state={coreState} mouse={mouse} burstTrigger={coreBurst} />
      </div>

      {/* Cyber Grid & Vignette Overlay */}
      <div className="absolute inset-0 z-[1] pointer-events-none bg-[radial-gradient(ellipse_80%_60%_at_50%_30%,oklch(0.60_0.24_25/0.05)_0%,#06060e_85%)]" />

      {/* Header */}
      <UltronHeader
        activeTab={activeTab}
        onTabChange={(tab) => { setActiveTab(tab); setMinimized(false); }}
        minimized={minimized}
        onMinimize={() => setMinimized((m) => !m)}
        onOpenSidePanel={!isSidePanel && typeof chrome !== 'undefined' && Boolean((chrome as any).sidePanel) ? openSidePanel : undefined}
        onLogoClick={() => {
          setMinimized(false);
          setCoreBurst((p) => p + 1);
          setCoreState('responding');
          setTimeout(() => setCoreState('idle'), 1200);
        }}
      />

      {/* Main Content Area */}
      {!minimized && (
        <>
          <main className="flex-1 min-h-0 flex flex-col relative z-10 overflow-hidden">
            <AnimatePresence mode="wait">
              <motion.div
                key={activeTab}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18 }}
                className="flex-1 min-h-0 flex flex-col overflow-hidden"
              >
                <ActiveComponent />
              </motion.div>
            </AnimatePresence>
          </main>

          {/* Status Footer */}
          <HudStatusLine
            coreState={coreState}
            onMicClick={() => {
              setActiveTab('chat');
              setMinimized(false);
              setTimeout(() => emitUltronEvent('ultron-toggle-mic'), 80);
            }}
          />
        </>
      )}
    </div>
  );
}
