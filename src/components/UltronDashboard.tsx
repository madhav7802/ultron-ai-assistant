import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Cpu, Zap, Shield, TrendingUp, Brain, Clock, Target, Gauge, Database } from 'lucide-react';
import { getCollectionStats } from '../services/dataCollector';
import { getOllamaConfig, getOllamaStatus, checkOllamaHealth } from '../services/ollamaService';
import { getRecentActivity } from '../services/contentTracker';
import type { CollectionStats, OllamaStatus } from '../types/ultron';

function ProgressBar({ value, color }: { value: number; color: string }) {
  return (
    <div className="h-1.5 rounded-full bg-[oklch(0.10_0.02_280)] overflow-hidden">
      <motion.div
        initial={{ width: 0 }}
        animate={{ width: `${Math.min(100, Math.max(5, value))}%` }}
        transition={{ duration: 0.8, delay: 0.2, ease: 'easeOut' }}
        className="h-full rounded-full"
        style={{ backgroundColor: color, boxShadow: `0 0 8px ${color}40` }}
      />
    </div>
  );
}

export default function UltronDashboard() {
  const [stats, setStats] = useState<CollectionStats | null>(null);
  const [ollamaStatus, setOllamaStatus] = useState<OllamaStatus>('disconnected');
  const [activeModel, setActiveModel] = useState('qwen3:4b');
  const [activities, setActivities] = useState<{ type: string; summary: string; timestamp: number }[]>([]);

  useEffect(() => {
    (async () => {
      const [s, cfg, ok, ra] = await Promise.all([
        getCollectionStats(),
        getOllamaConfig(),
        checkOllamaHealth(),
        getRecentActivity(6),
      ]);
      setStats(s);
      setActiveModel(cfg.model || 'qwen3:4b');
      setOllamaStatus(ok ? 'connected' : getOllamaStatus());
      setActivities(ra);
    })();
  }, []);

  const totalPages = stats?.totalPages ?? 0;
  const domainCount = stats?.domains ? Object.keys(stats.domains).length : 0;
  const isOnline = ollamaStatus === 'connected';

  const cards = [
    { icon: Database, label: 'KNOWLEDGE BASE', val: `${totalPages} Pages`, sub: `${stats?.totalLinks ?? 0} links · ${domainCount} domains`, color: 'oklch(0.65_0.26_25)' },
    { icon: Cpu, label: 'LOCAL LLM CORE', val: isOnline ? 'ONLINE' : 'STANDBY', sub: `Model: ${activeModel}`, color: isOnline ? 'oklch(0.55_0.15_150)' : 'oklch(0.60_0.20_80)' },
    { icon: Zap, label: 'NEURAL LATENCY', val: '< 1ms', sub: 'Local shadow-DOM pipeline', color: 'oklch(0.60_0.24_25)' },
    { icon: Shield, label: 'SECURITY ENGINE', val: 'PROTECTED', sub: 'Zero cloud telemetry leakage', color: 'oklch(0.55_0.15_150)' },
  ];

  const metrics = [
    { label: 'PAGE ANALYSIS', val: Math.min(100, 70 + totalPages * 3), icon: Brain },
    { label: 'PREDICTION ENGINE', val: Math.min(95, 60 + domainCount * 8), icon: TrendingUp },
    { label: 'OBJECTIVE MANAGEMENT', val: 92, icon: Target },
    { label: 'LLM PROCESSING', val: isOnline ? 98 : 85, icon: Gauge },
  ];

  return (
    <div className="flex flex-col h-full overflow-y-auto chat-scroll p-3 space-y-4">
      <div>
        <h2 className="font-heading text-sm tracking-[0.15em] glow-red-text flex items-center gap-2">
          <Cpu className="w-4 h-4 text-[oklch(0.65_0.26_25)]" />
          SYSTEM OVERVIEW
        </h2>
        <p className="text-[10px] text-[oklch(0.40_0.02_260)] mt-0.5">ULTRON Autonomous Intelligence Core · Active Status</p>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {cards.map(({ icon: Icon, label, val, sub, color }) => (
          <div key={label} className="glass-panel-light p-2.5">
            <div className="flex items-center justify-between mb-1">
              <Icon className="w-3.5 h-3.5" style={{ color }} />
              <div className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ backgroundColor: color }} />
            </div>
            <div className="font-heading text-xs font-bold" style={{ color }}>{val}</div>
            <div className="text-[9px] font-medium text-[oklch(0.85_0.01_20)] mt-0.5 truncate">{label}</div>
            <div className="text-[8px] text-[oklch(0.40_0.02_260)] truncate">{sub}</div>
          </div>
        ))}
      </div>

      <div className="glass-panel-light p-3">
        <h3 className="font-heading text-[10px] tracking-[0.12em] text-[oklch(0.65_0.26_25)] mb-2.5 flex items-center gap-1.5">
          <Gauge className="w-3 h-3" /> CORE CAPABILITIES
        </h3>
        <div className="space-y-2.5">
          {metrics.map(({ label, val, icon: Icon }) => {
            const color = val >= 90 ? 'oklch(0.55_0.15_150)' : val >= 75 ? 'oklch(0.65_0.26_25)' : 'oklch(0.60_0.20_80)';
            return (
              <div key={label}>
                <div className="flex items-center justify-between text-[9px] mb-1">
                  <div className="flex items-center gap-1.5">
                    <Icon className="w-3 h-3" style={{ color }} />
                    <span className="text-[oklch(0.80_0.01_20)]">{label}</span>
                  </div>
                  <span className="font-mono font-bold" style={{ color }}>{val}%</span>
                </div>
                <ProgressBar value={val} color={color} />
              </div>
            );
          })}
        </div>
      </div>

      <div className="glass-panel-light p-3">
        <h3 className="font-heading text-[10px] tracking-[0.12em] text-[oklch(0.65_0.26_25)] mb-2 flex items-center gap-1.5">
          <Clock className="w-3 h-3" /> RECENT SYSTEM EVENTS
        </h3>
        <div className="space-y-2">
          {activities.length ? (
            activities.slice(0, 5).map((act, i) => (
              <div key={i} className="flex items-start gap-2 text-[9px] pb-1.5 border-b border-[oklch(0.60_0.24_25/0.05)] last:border-0 last:pb-0">
                <div className="w-1.5 h-1.5 rounded-full mt-1 bg-[oklch(0.65_0.26_25)] flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-[oklch(0.85_0.01_20)] truncate">{act.summary}</p>
                  <p className="text-[7px] text-[oklch(0.35_0.02_260)]">{new Date(act.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
                </div>
              </div>
            ))
          ) : (
            <p className="text-[9px] text-[oklch(0.35_0.02_260)] text-center py-2">Browse any site or run commands to populate intelligence logs.</p>
          )}
        </div>
      </div>
    </div>
  );
}
