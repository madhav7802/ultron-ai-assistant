import { useState } from 'react';
import { motion } from 'framer-motion';
import { MessageSquare, CheckSquare, Database, Activity, Cpu, Minus, Maximize2, PanelRight } from 'lucide-react';

export type Tab = 'chat' | 'tasks' | 'data' | 'system';

interface UltronHeaderProps {
  activeTab: Tab;
  onTabChange: (tab: Tab) => void;
  onLogoClick?: () => void;
  onMinimize?: () => void;
  minimized?: boolean;
  onOpenSidePanel?: () => void;
}

const TABS: { id: Tab; label: string; icon: typeof MessageSquare }[] = [
  { id: 'chat', label: 'CHAT', icon: MessageSquare },
  { id: 'tasks', label: 'TASKS', icon: CheckSquare },
  { id: 'data', label: 'DATA', icon: Database },
  { id: 'system', label: 'SYSTEM', icon: Activity },
];

export default function UltronHeader({ activeTab, onTabChange, onLogoClick, onMinimize, minimized = false, onOpenSidePanel }: UltronHeaderProps) {
  const [pulse, setPulse] = useState(false);

  const handleLogo = () => {
    setPulse(true);
    setTimeout(() => setPulse(false), 500);
    onLogoClick?.();
  };

  return (
    <header className="relative w-full z-40 bg-[#070712]/95 backdrop-blur-md border-b border-[oklch(0.60_0.24_25/0.25)] select-none">
      <div className="px-2.5 py-2 flex items-center justify-between gap-1.5 min-w-0">
        {/* Logo and Identity */}
        <button
          onClick={handleLogo}
          className="flex items-center gap-2 cursor-pointer text-left group transition-transform active:scale-95 flex-shrink-0"
          title="Click to pulse neural core"
        >
          <div className="relative w-7 h-7 flex items-center justify-center flex-shrink-0">
            <motion.div
              className="absolute inset-0 rounded-lg border border-[oklch(0.60_0.24_25/0.4)] bg-[oklch(0.60_0.24_25/0.1)] group-hover:border-[oklch(0.60_0.24_25/0.8)] transition-colors"
              animate={{ rotate: [0, 90, 180, 270, 360] }}
              transition={{ duration: 20, repeat: Infinity, ease: 'linear' }}
            />
            <motion.div
              className="w-4.5 h-4.5 rounded-md bg-[oklch(0.60_0.24_25)] flex items-center justify-center shadow-[0_0_12px_oklch(0.60_0.24_25/0.7)]"
              animate={{ scale: pulse ? [1, 1.3, 1] : 1 }}
            >
              <Cpu className="w-2.5 h-2.5 text-white" />
            </motion.div>
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              <span className="font-heading text-[11px] font-bold tracking-[0.16em] text-white">
                U<span className="text-[oklch(0.65_0.26_25)] glow-red-text">L</span>TRON
              </span>
              <span className="px-1 py-0.2 rounded text-[7px] font-mono tracking-wider bg-[oklch(0.60_0.24_25/0.2)] text-[oklch(0.65_0.26_25)] border border-[oklch(0.60_0.24_25/0.3)] hidden sm:inline">
                v2.1
              </span>
            </div>
            <p className="text-[7px] font-mono tracking-[0.12em] text-[oklch(0.55_0.02_260)] hidden sm:block">NEURAL ASSISTANT</p>
          </div>
        </button>

        {/* Tab Navigation */}
        <nav className="flex items-center gap-0.5 bg-[#0a0a1a] p-0.5 rounded-lg border border-[oklch(0.60_0.24_25/0.15)] min-w-0">
          {TABS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                onClick={() => onTabChange(id)}
                className={`relative flex items-center gap-1 px-1.5 py-1 rounded-md text-[8.5px] font-medium tracking-[0.06em] transition-all cursor-pointer ${
                  active
                    ? 'text-white bg-[oklch(0.60_0.24_25/0.35)] shadow-[0_0_10px_oklch(0.60_0.24_25/0.3)] border border-[oklch(0.60_0.24_25/0.5)]'
                    : 'text-[oklch(0.55_0.02_260)] hover:text-[oklch(0.85_0.01_20)] hover:bg-[oklch(0.60_0.24_25/0.08)]'
                }`}
              >
                <Icon className={`w-2.5 h-2.5 flex-shrink-0 ${active ? 'text-[oklch(0.65_0.26_25)]' : ''}`} />
                <span className="font-heading">{label}</span>
              </button>
            );
          })}
        </nav>

        {/* Dock to Side Panel / Minimize */}
        {onOpenSidePanel && (
          <button
            onClick={onOpenSidePanel}
            className="p-1.5 rounded-lg text-[oklch(0.55_0.02_260)] hover:text-white hover:bg-[oklch(0.60_0.24_25/0.15)] transition-colors cursor-pointer"
            title="Pin open in Side Panel"
          >
            <PanelRight className="w-3.5 h-3.5" />
          </button>
        )}
        {onMinimize && (
          <button
            onClick={onMinimize}
            className="p-1.5 rounded-lg text-[oklch(0.55_0.02_260)] hover:text-white hover:bg-[oklch(0.60_0.24_25/0.15)] transition-colors cursor-pointer"
            title={minimized ? 'Restore tab' : 'Minimize tab'}
          >
            {minimized ? <Maximize2 className="w-3.5 h-3.5 text-[oklch(0.65_0.26_25)]" /> : <Minus className="w-3.5 h-3.5" />}
          </button>
        )}
      </div>
    </header>
  );
}
