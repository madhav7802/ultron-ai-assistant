import { motion } from 'framer-motion';
import {
  Cpu,
  Activity,
  Zap,
  Shield,
  TrendingUp,
  Brain,
  Clock,
  Target,
  Gauge,
} from 'lucide-react';

const statCards = [
  {
    icon: Cpu,
    label: 'NEURAL PROCESSING',
    value: '4.2 PFLOPS',
    sub: '98.7% Efficiency',
    color: 'oklch(0.65_0.26_25)',
  },
  {
    icon: Activity,
    label: 'SYSTEM UPTIME',
    value: '100%',
    sub: 'Last 30 days',
    color: 'oklch(0.55_0.15_150)',
  },
  {
    icon: Zap,
    label: 'RESPONSE TIME',
    value: '0.4ms',
    sub: 'Average latency',
    color: 'oklch(0.60_0.24_25)',
  },
  {
    icon: Shield,
    label: 'SECURITY POSTURE',
    value: 'SECURE',
    sub: 'No threats detected',
    color: 'oklch(0.55_0.15_150)',
  },
];

const recentActivity = [
  { action: 'Completed analysis of user behavior', time: '2m ago', type: 'analysis' },
  { action: 'Optimized task scheduling algorithm', time: '15m ago', type: 'optimization' },
  { action: 'Scanned network for vulnerabilities', time: '1h ago', type: 'security' },
  { action: 'Updated predictive models v4.2', time: '3h ago', type: 'update' },
  { action: 'Processed 2,847 data points', time: '6h ago', type: 'processing' },
];

const capabilityMetrics = [
  { label: 'ANALYSIS', value: 96, icon: Brain },
  { label: 'PREDICTION', value: 89, icon: TrendingUp },
  { label: 'TASK MGMT', value: 94, icon: Target },
  { label: 'PROCESSING', value: 99, icon: Gauge },
];

function ProgressBar({ value, color }: { value: number; color: string }) {
  return (
    <div className="h-1.5 rounded-full bg-[oklch(0.10_0.02_280)] overflow-hidden">
      <motion.div
        initial={{ width: 0 }}
        animate={{ width: `${value}%` }}
        transition={{ duration: 1, delay: 0.3, ease: 'easeOut' }}
        className="h-full rounded-full"
        style={{
          backgroundColor: color,
          boxShadow: `0 0 8px ${color}40`,
        }}
      />
    </div>
  );
}

export default function UltronDashboard() {
  return (
    <div className="flex flex-col h-full overflow-y-auto chat-scroll">
      <div className="p-4 sm:p-6 space-y-6">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <h2 className="font-heading text-lg tracking-[0.15em] glow-red-text flex items-center gap-2">
            <Cpu className="w-5 h-5" />
            SYSTEM OVERVIEW
          </h2>
          <p className="text-xs text-[oklch(0.50_0.02_260)] mt-1 tracking-wide">
            ULTRON is operating at peak efficiency across all subsystems
          </p>
        </motion.div>

        {/* Stat Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {statCards.map((stat, index) => {
            const Icon = stat.icon;
            return (
              <motion.div
                key={stat.label}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: index * 0.08 }}
                className="stat-card rounded-xl p-4"
              >
                <div className="flex items-center justify-between mb-3">
                  <Icon className="w-5 h-5" style={{ color: stat.color }} />
                  <div
                    className="w-2 h-2 rounded-full animate-pulse"
                    style={{ backgroundColor: stat.color }}
                  />
                </div>
                <div className="font-heading text-lg font-bold glow-red-text" style={{ color: stat.color }}>
                  {stat.value}
                </div>
                <div className="text-xs font-medium mt-1 text-[oklch(0.85_0.01_20)]">
                  {stat.label}
                </div>
                <div className="text-[10px] text-[oklch(0.40_0.02_260)] mt-0.5">
                  {stat.sub}
                </div>
              </motion.div>
            );
          })}
        </div>

        {/* Two column layout */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Capability Metrics */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3 }}
            className="stat-card rounded-xl p-5"
          >
            <h3 className="font-heading text-xs tracking-[0.15em] text-[oklch(0.65_0.26_25)] mb-4 flex items-center gap-2">
              <Gauge className="w-4 h-4" />
              CAPABILITY METRICS
            </h3>
            <div className="space-y-4">
              {capabilityMetrics.map((metric) => {
                const Icon = metric.icon;
                const color = metric.value >= 95
                  ? 'oklch(0.55_0.15_150)'
                  : metric.value >= 85
                  ? 'oklch(0.65_0.26_25)'
                  : 'oklch(0.60_0.24_25)';

                return (
                  <div key={metric.label}>
                    <div className="flex items-center justify-between mb-1.5">
                      <div className="flex items-center gap-2">
                        <Icon className="w-3.5 h-3.5" style={{ color }} />
                        <span className="text-xs text-[oklch(0.80_0.01_20)]">{metric.label}</span>
                      </div>
                      <span className="text-xs font-bold" style={{ color }}>
                        {metric.value}%
                      </span>
                    </div>
                    <ProgressBar value={metric.value} color={color} />
                  </div>
                );
              })}
            </div>
          </motion.div>

          {/* Recent Activity */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.4 }}
            className="stat-card rounded-xl p-5"
          >
            <h3 className="font-heading text-xs tracking-[0.15em] text-[oklch(0.65_0.26_25)] mb-4 flex items-center gap-2">
              <Clock className="w-4 h-4" />
              RECENT ACTIVITY
            </h3>
            <div className="space-y-3">
              {recentActivity.map((activity, index) => (
                <motion.div
                  key={index}
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.5 + index * 0.05 }}
                  className="flex items-start gap-3 pb-3 border-b border-[oklch(0.60_0.24_25/0.06)] last:border-0 last:pb-0"
                >
                  <div className="w-1.5 h-1.5 rounded-full mt-1.5 flex-shrink-0"
                    style={{
                      backgroundColor:
                        activity.type === 'analysis' ? 'oklch(0.65_0.26_25)'
                        : activity.type === 'optimization' ? 'oklch(0.55_0.15_150)'
                        : activity.type === 'security' ? 'oklch(0.60_0.24_25)'
                        : 'oklch(0.55_0.18_250)',
                    }}
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-[oklch(0.85_0.01_20)]">{activity.action}</p>
                    <p className="text-[10px] text-[oklch(0.40_0.02_260)] mt-0.5">{activity.time}</p>
                  </div>
                </motion.div>
              ))}
            </div>
          </motion.div>
        </div>

        {/* System Message */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.6 }}
          className="text-center py-4"
        >
          <p className="text-[10px] text-[oklch(0.40_0.02_260)] tracking-[0.2em]">
            ALL SYSTEMS NOMINAL · ULTRON AWAITS YOUR COMMAND
          </p>
          <div className="flex justify-center gap-1 mt-2">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="w-1.5 h-1.5 rounded-full bg-[oklch(0.55_0.15_150)]"
                style={{ animation: `pulse ${1.5 + i * 0.3}s ease-in-out infinite` }}
              />
            ))}
          </div>
        </motion.div>
      </div>
    </div>
  );
}
