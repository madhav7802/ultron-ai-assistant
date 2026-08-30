import { useState, useCallback, useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import UltronHeader from '../../src/components/UltronHeader';
import UltronChat from '../../src/components/UltronChat';
import UltronTasks from '../../src/components/UltronTasks';
import UltronData from '../../src/components/UltronData';
import UltronCore3D, { type CoreState } from '../../src/components/UltronCore3D';
import { Cpu, Zap, Radio, Activity } from 'lucide-react';

type Tab = 'chat' | 'tasks' | 'data';

const tabVariants = {
  initial: { opacity: 0, y: 8, scale: 0.98 },
  animate: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.25, ease: 'easeOut' } },
  exit: { opacity: 0, y: -8, scale: 0.98, transition: { duration: 0.15 } },
};

/* ─── HUD Status Line ─────────────────────────────────────────────── */

function HudStatusLine({ coreState }: { coreState: CoreState }) {
  const [time, setTime] = useState('');

  useEffect(() => {
    const update = () => {
      const now = new Date();
      setTime(now.toLocaleTimeString('en-US', { hour12: false }));
    };
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, []);

  const statusLabels: Record<CoreState, string> = {
    idle: 'STANDBY',
    thinking: 'PROCESSING',
    responding: 'ACTIVE',
    alert: 'ALERT',
  };

  const statusColor: Record<CoreState, string> = {
    idle: 'text-[oklch(0.50_0.15_25)]',
    thinking: 'text-[oklch(0.60_0.22_40)]',
    responding: 'text-[oklch(0.65_0.26_25)]',
    alert: 'text-[oklch(0.65_0.28_15)]',
  };

  return (
    <div className="absolute bottom-3 left-0 right-0 z-30 flex items-center justify-between px-5 text-[10px] font-medium tracking-[0.15em]">
      <div className="flex items-center gap-4">
        <span className="text-[oklch(0.35_0.02_260)]">{time}</span>
        <span className="flex items-center gap-2">
          <span className={`w-2 h-2 rounded-full ${coreState === 'responding' ? 'bg-[oklch(0.65_0.26_25)] animate-pulse shadow-[0_0_6px_oklch(0.65_0.26_25/0.6)]' : coreState === 'thinking' ? 'bg-[oklch(0.60_0.22_40)] animate-pulse shadow-[0_0_6px_oklch(0.60_0.22_40/0.6)]' : 'bg-[oklch(0.40_0.05_25)]'}`} />
          <span className={statusColor[coreState]}>{statusLabels[coreState]}</span>
        </span>
      </div>
      <div className="flex items-center gap-4">
        <span className="text-[oklch(0.35_0.02_260)]">SYS.OK</span>
        <span className="text-[oklch(0.35_0.02_260)]">CORE:0.87</span>
      </div>
    </div>
  );
}

/* ─── HUD Corner Decorations ──────────────────────────────────────── */

function HudCorners() {
  return (
    <>
      {/* Top-left corner */}
      <div className="absolute top-0 left-0 w-10 h-10 z-20 pointer-events-none">
        <div className="absolute top-0 left-0 w-5 h-[1px] bg-[oklch(0.60_0.24_25/0.4)]" />
        <div className="absolute top-0 left-0 w-[1px] h-5 bg-[oklch(0.60_0.24_25/0.4)]" />
      </div>
      {/* Top-right corner */}
      <div className="absolute top-0 right-0 w-10 h-10 z-20 pointer-events-none">
        <div className="absolute top-0 right-0 w-5 h-[1px] bg-[oklch(0.60_0.24_25/0.4)]" />
        <div className="absolute top-0 right-0 w-[1px] h-5 bg-[oklch(0.60_0.24_25/0.4)]" />
      </div>
      {/* Bottom-left corner */}
      <div className="absolute bottom-10 left-0 w-10 h-10 z-20 pointer-events-none">
        <div className="absolute bottom-0 left-0 w-5 h-[1px] bg-[oklch(0.60_0.24_25/0.4)]" />
        <div className="absolute bottom-0 left-0 w-[1px] h-5 bg-[oklch(0.60_0.24_25/0.4)]" />
      </div>
      {/* Bottom-right corner */}
      <div className="absolute bottom-10 right-0 w-10 h-10 z-20 pointer-events-none">
        <div className="absolute bottom-0 right-0 w-5 h-[1px] bg-[oklch(0.60_0.24_25/0.4)]" />
        <div className="absolute bottom-0 right-0 w-[1px] h-5 bg-[oklch(0.60_0.24_25/0.4)]" />
      </div>
    </>
  );
}

/* ─── Main Popup ──────────────────────────────────────────────────── */

const POPUP_W = 480;
const POPUP_H = 620;

export default function PopupApp() {
  const [activeTab, setActiveTab] = useState<Tab>('chat');
  const [coreState, setCoreState] = useState<CoreState>('idle');
  const [coreBurst, setCoreBurst] = useState(0); // incremented on logo click
  const [mouse, setMouse] = useState({ x: 0, y: 0 });
  const containerRef = useRef<HTMLDivElement>(null);

  // Track mouse for 3D parallax
  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    setMouse({
      x: ((e.clientX - rect.left) / rect.width) * 2 - 1,
      y: -((e.clientY - rect.top) / rect.height) * 2 + 1,
    });
  }, []);

  const handleTabChange = useCallback((tab: Tab) => {
    setActiveTab(tab);
  }, []);

  // Logo click → trigger core pulse
  const handleLogoClick = useCallback(() => {
    setCoreBurst((prev) => prev + 1);
    setCoreState('responding');
    setTimeout(() => setCoreState('idle'), 1200);
  }, []);

  // Core area click → also trigger burst
  const handleCoreClick = useCallback(() => {
    setCoreBurst((prev) => prev + 1);
  }, []);

  // Expose core state setter to child components via a simple event
  useEffect(() => {
    const handler = (e: CustomEvent<CoreState>) => setCoreState(e.detail);
    window.addEventListener('ultron-core-state' as any, handler as any);
    return () => window.removeEventListener('ultron-core-state' as any, handler as any);
  }, []);

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMouseMove}
      className="flex flex-col overflow-hidden relative bg-[#06060d] select-none"
      style={{ width: POPUP_W, height: POPUP_H }}
    >
      {/* ── 3D Core Background — clickable ── */}
      <div
        className="absolute inset-0 z-0 cursor-pointer"
        onClick={handleCoreClick}
        aria-hidden="true"
      >
        <UltronCore3D state={coreState} mouse={mouse} burstTrigger={coreBurst} />
      </div>

      {/* ── Ambient background gradients ── */}
      <div className="absolute inset-0 z-[1] pointer-events-none">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_40%_35%_at_50%_45%,transparent_25%,#06060d_80%)]" />
        {/* Extra neon vignette */}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_60%_50%_at_50%_50%,oklch(0.60_0.24_25/0.04)_0%,transparent_60%)]" />
      </div>

      {/* ── HUD Corner brackets ── */}
      <HudCorners />

      {/* ── Header ── */}
      <div className="relative z-20">
        <UltronHeader
          activeTab={activeTab}
          onTabChange={handleTabChange}
          onLogoClick={handleLogoClick}
        />
      </div>

      {/* ── Content (glass panels) ── */}
      <main className="flex-1 pt-16 pb-10 flex flex-col relative z-10">
        <AnimatePresence mode="wait">
          {activeTab === 'chat' && (
            <motion.div
              key="chat"
              variants={tabVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              className="flex-1 flex flex-col"
            >
              <UltronChat />
            </motion.div>
          )}

          {activeTab === 'tasks' && (
            <motion.div
              key="tasks"
              variants={tabVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              className="flex-1 flex flex-col"
            >
              <UltronTasks />
            </motion.div>
          )}

          {activeTab === 'data' && (
            <motion.div
              key="data"
              variants={tabVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              className="flex-1 flex flex-col"
            >
              <UltronData />
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* ── HUD Status Line ── */}
      <HudStatusLine coreState={coreState} />

      {/* ── Scanning line effect ── */}
      <div
        className="absolute inset-0 z-[2] pointer-events-none overflow-hidden"
        aria-hidden="true"
      >
        <div
          className="absolute left-0 right-0 h-[1px] bg-[oklch(0.60_0.24_25/0.08)]"
          style={{
            animation: 'scanDown 4s linear infinite',
          }}
        />
      </div>
    </div>
  );
}
