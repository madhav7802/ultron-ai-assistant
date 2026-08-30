import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { MessageSquare, CheckSquare, Database, Cpu, Zap } from 'lucide-react';

type Tab = 'chat' | 'tasks' | 'data';

interface UltronHeaderProps {
  activeTab: Tab;
  onTabChange: (tab: Tab) => void;
  compact?: boolean;
  onLogoClick?: () => void;
}

const tabs: { id: Tab; label: string; icon: typeof MessageSquare }[] = [
  { id: 'chat', label: 'CHAT', icon: MessageSquare },
  { id: 'tasks', label: 'TASKS', icon: CheckSquare },
  { id: 'data', label: 'DATA', icon: Database },
];

function LogoGlowRing() {
  return (
    <div className="absolute inset-0 flex items-center justify-center">
      {/* Outer pulsing ring */}
      <motion.div
        className="absolute w-10 h-10 rounded-full border border-[oklch(0.60_0.24_25/0.25)]"
        animate={{
          scale: [1, 1.15, 1],
          opacity: [0.4, 0, 0.4],
        }}
        transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
      />
      {/* Middle spinning hex ring */}
      <motion.div
        className="absolute w-8 h-8"
        animate={{ rotate: 360 }}
        transition={{ duration: 8, repeat: Infinity, ease: 'linear' }}
      >
        <svg viewBox="0 0 32 32" className="w-full h-full">
          <polygon
            points="16,2 28,9 28,23 16,30 4,23 4,9"
            fill="none"
            stroke="oklch(0.60 0.24 25 / 0.5)"
            strokeWidth="0.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </motion.div>
      {/* Inner dot constellation */}
      <motion.div
        className="absolute w-5 h-5"
        animate={{ rotate: -360 }}
        transition={{ duration: 6, repeat: Infinity, ease: 'linear' }}
      >
        {[0, 60, 120, 180, 240, 300].map((angle) => (
          <div
            key={angle}
            className="absolute w-1 h-1 rounded-full bg-[oklch(0.65_0.26_25)]"
            style={{
              top: '50%',
              left: '50%',
              marginTop: -2,
              marginLeft: -2,
              transform: `rotate(${angle}deg) translateY(-8px)`,
              boxShadow: '0 0 4px oklch(0.65 0.26 25 / 0.6)',
            }}
          />
        ))}
      </motion.div>
    </div>
  );
}

export default function UltronHeader({ activeTab, onTabChange, onLogoClick }: UltronHeaderProps) {
  const [logoHovered, setLogoHovered] = useState(false);
  const [logoPulse, setLogoPulse] = useState(false);

  const handleLogoInteraction = useCallback(() => {
    setLogoPulse(true);
    setTimeout(() => setLogoPulse(false), 600);
    onLogoClick?.();
  }, [onLogoClick]);

  return (
    <header className="fixed top-0 left-0 right-0 z-50">
      <div className="backdrop-blur-md bg-[oklch(0.06_0.01_260/0.7)] border-b border-[oklch(0.60_0.24_25/0.08)]">
        <div className="px-4">
          <div className="flex items-center justify-between h-16">
            {/* Logo — larger, interactive */}
            <motion.button
              className="relative flex items-center gap-3 group cursor-pointer select-none"
              onClick={handleLogoInteraction}
              onMouseEnter={() => setLogoHovered(true)}
              onMouseLeave={() => setLogoHovered(false)}
              whileTap={{ scale: 0.96 }}
              aria-label="ULTRON logo — click to pulse core"
            >
              {/* Core icon */}
              <div className="relative w-10 h-10 flex items-center justify-center">
                <LogoGlowRing />

                {/* Central core */}
                <motion.div
                  className="relative w-5 h-5 rounded-full bg-[oklch(0.65_0.26_25)] flex items-center justify-center z-10"
                  animate={{
                    scale: logoPulse ? [1, 1.5, 1] : logoHovered ? 1.1 : 1,
                    boxShadow: logoPulse
                      ? ['0 0 8px oklch(0.60 0.24 25 / 0.5)', '0 0 25px oklch(0.60 0.24 25 / 0.8)', '0 0 8px oklch(0.60 0.24 25 / 0.5)']
                      : logoHovered
                        ? '0 0 15px oklch(0.60 0.24 25 / 0.5)'
                        : '0 0 8px oklch(0.60 0.24 25 / 0.4)',
                  }}
                  transition={{ duration: logoPulse ? 0.6 : 0.25, ease: 'easeOut' }}
                >
                  <Cpu className="w-3 h-3 text-white" />
                </motion.div>
              </div>

              {/* ULTRON text */}
              <div>
                <motion.h1
                  className="font-heading text-sm tracking-[0.25em] text-[oklch(0.85_0.01_20)]"
                  animate={{
                    textShadow: logoHovered
                      ? '0 0 12px oklch(0.60 0.24 25 / 0.5), 0 0 24px oklch(0.60 0.24 25 / 0.3)'
                      : '0 0 0px oklch(0.60 0.24 25 / 0)',
                  }}
                  transition={{ duration: 0.3 }}
                >
                  U<span className="text-[oklch(0.60_0.24_25)] glow-red-text">L</span>TRON
                </motion.h1>

                {/* Subtitle */}
                <motion.p
                  className="text-[8px] tracking-[0.2em] text-[oklch(0.35_0.02_260)] mt-0.5"
                  animate={{ opacity: logoHovered ? 0.6 : 0.35 }}
                  transition={{ duration: 0.25 }}
                >
                  AI ASSISTANT v2.0
                </motion.p>
              </div>

              {/* Hover spark indicator */}
              <AnimatePresence>
                {logoHovered && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0 }}
                    className="absolute -right-1 top-1"
                  >
                    <Zap className="w-3 h-3 text-[oklch(0.65_0.26_25)]" />
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.button>

            {/* Navigation — larger, more prominent */}
            <nav className="flex items-center gap-1" role="tablist" aria-label="Navigation">
              {tabs.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => onTabChange(tab.id)}
                    className={`
                      relative flex items-center gap-2 px-3 py-2 rounded-lg text-[11px] font-medium
                      tracking-[0.12em] transition-all duration-200 cursor-pointer
                      ${isActive
                        ? 'text-[oklch(0.65_0.26_25)] bg-[oklch(0.60_0.24_25/0.1)] shadow-[0_0_15px_oklch(0.60_0.24_25/0.1)]'
                        : 'text-[oklch(0.35_0.02_260)] hover:text-[oklch(0.55_0.18_25)] hover:bg-[oklch(0.60_0.24_25/0.05)]'
                      }
                    `}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{tab.label}</span>
                    {isActive && (
                      <motion.div
                        layoutId="activeTab"
                        className="absolute inset-0 rounded-lg border border-[oklch(0.60_0.24_25/0.25)]"
                        transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                      />
                    )}
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      </div>
    </header>
  );
}
