import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Plus, Trash2, CheckCircle2, Circle, Cpu } from 'lucide-react';
import type { UltronTask } from '../types/ultron';
import { getStoredTasks, persistTasks, addTask as createTask } from '../services/taskService';

const PRIORITY_CFG = {
  high: { color: 'oklch(0.65_0.26_25)', label: 'HIGH', bg: 'oklch(0.65_0.26_25/0.15)' },
  medium: { color: 'oklch(0.65_0.20_80)', label: 'MED', bg: 'oklch(0.65_0.20_80/0.15)' },
  low: { color: 'oklch(0.55_0.15_150)', label: 'LOW', bg: 'oklch(0.55_0.15_150/0.15)' },
};

export default function UltronTasks() {
  const [tasks, setTasks] = useState<UltronTask[]>([]);
  const [newTask, setNewTask] = useState('');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [filter, setFilter] = useState<'all' | 'active' | 'completed'>('all');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    getStoredTasks().then((t) => { setTasks(t); setLoaded(true); });
  }, []);

  const update = (t: UltronTask[]) => { setTasks(t); persistTasks(t); };

  const addTask = async () => {
    const title = newTask.trim();
    if (!title) return;
    const task = await createTask(title, priority);
    setTasks((prev) => [task, ...prev]);
    setNewTask('');
  };

  const filtered = tasks.filter((t) => filter === 'all' || (filter === 'active' ? !t.completed : t.completed));
  const activeCount = tasks.filter((t) => !t.completed).length;

  if (!loaded) return <div className="flex items-center justify-center h-full"><Cpu className="w-6 h-6 text-[oklch(0.65_0.26_25)] animate-spin" /></div>;

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto chat-scroll px-3 py-3 space-y-3">
        <div className="grid grid-cols-3 gap-2">
          {[
            { label: 'TOTAL', val: tasks.length, c: 'oklch(0.65_0.26_25)' },
            { label: 'ACTIVE', val: activeCount, c: 'oklch(0.55_0.15_150)' },
            { label: 'DONE', val: tasks.length - activeCount, c: 'oklch(0.50_0.15_25)' },
          ].map((s) => (
            <div key={s.label} className="glass-panel-light p-2.5 text-center">
              <div className="text-lg font-heading font-bold" style={{ color: s.c }}>{s.val}</div>
              <div className="text-[8px] tracking-[0.15em] text-[oklch(0.35_0.02_260)] mt-0.5">{s.label}</div>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between">
          <div className="flex gap-1">
            {(['all', 'active', 'completed'] as const).map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`px-2 py-1 text-[9px] rounded-md font-medium tracking-[0.1em] cursor-pointer ${
                  filter === f
                    ? 'bg-[oklch(0.60_0.24_25/0.12)] text-[oklch(0.65_0.26_25)] border border-[oklch(0.60_0.24_25/0.2)]'
                    : 'text-[oklch(0.35_0.02_260)] hover:text-[oklch(0.50_0.15_25)]'
                }`}
              >
                {f.toUpperCase()}
              </button>
            ))}
          </div>
          {tasks.length > activeCount && (
            <button onClick={() => update(tasks.filter((t) => !t.completed))} className="text-[8px] text-[oklch(0.40_0.02_260)] hover:text-[oklch(0.65_0.26_25)] cursor-pointer">
              Clear completed
            </button>
          )}
        </div>

        <AnimatePresence mode="popLayout">
          {filtered.length === 0 ? (
            <div className="text-center py-8">
              <Cpu className="w-8 h-8 mx-auto text-[oklch(0.60_0.24_25/0.15)] mb-2" />
              <p className="text-[11px] text-[oklch(0.35_0.02_260)]">
                {filter === 'completed' ? 'No tasks completed.' : 'No active objectives.'}
              </p>
            </div>
          ) : (
            <div className="space-y-1.5">
              {filtered.map((t) => (
                <motion.div
                  key={t.id}
                  layout
                  initial={{ opacity: 0, x: -12 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 12, height: 0 }}
                  className={`glass-panel-light px-3 py-2 flex items-center gap-2.5 group ${t.completed ? 'opacity-40' : ''}`}
                >
                  <button
                    onClick={() => update(tasks.map((item) => (item.id === t.id ? { ...item, completed: !item.completed } : item)))}
                    className="flex-shrink-0 cursor-pointer"
                  >
                    {t.completed ? <CheckCircle2 className="w-4 h-4 text-[oklch(0.55_0.15_150)]" /> : <Circle className="w-4 h-4 text-[oklch(0.60_0.24_25/0.3)]" />}
                  </button>
                  <div className="flex-1 min-w-0">
                    <p className={`text-[11px] ${t.completed ? 'line-through text-[oklch(0.35_0.02_260)]' : 'text-[oklch(0.85_0.01_20)]'}`}>{t.title}</p>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-[7px] font-medium px-1 py-0.5 rounded" style={{ backgroundColor: PRIORITY_CFG[t.priority].bg, color: PRIORITY_CFG[t.priority].color }}>
                        {PRIORITY_CFG[t.priority].label}
                      </span>
                      <span className="text-[7px] text-[oklch(0.30_0.02_260)]">{new Date(t.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                    </div>
                  </div>
                  <button onClick={() => update(tasks.filter((item) => item.id !== t.id))} className="opacity-0 group-hover:opacity-100 p-1 hover:bg-[oklch(0.60_0.24_25/0.12)] rounded cursor-pointer">
                    <Trash2 className="w-3 h-3 text-[oklch(0.60_0.24_25/0.4)]" />
                  </button>
                </motion.div>
              ))}
            </div>
          )}
        </AnimatePresence>
      </div>

      <div className="border-t border-[oklch(0.60_0.24_25/0.06)] p-3 space-y-2">
        <div className="flex items-center gap-1.5">
          <span className="text-[8px] text-[oklch(0.35_0.02_260)] tracking-wider">PRIORITY:</span>
          {(['low', 'medium', 'high'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPriority(p)}
              className={`px-1.5 py-0.5 rounded text-[8px] font-medium cursor-pointer ${priority === p ? 'border border-[oklch(0.60_0.24_25/0.5)]' : 'opacity-50 hover:opacity-80'}`}
              style={{ backgroundColor: PRIORITY_CFG[p].bg, color: PRIORITY_CFG[p].color }}
            >
              {PRIORITY_CFG[p].label}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={newTask}
            onChange={(e) => setNewTask(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTask(); } }}
            placeholder="New objective..."
            className="flex-1 glass-panel-light px-3 py-2 text-xs text-[oklch(0.90_0.01_20)] placeholder:text-[oklch(0.30_0.02_260)] focus:outline-none focus:border-[oklch(0.60_0.24_25/0.4)]"
          />
          <button
            onClick={addTask}
            disabled={!newTask.trim()}
            className="flex items-center justify-center w-9 h-9 rounded-lg bg-[oklch(0.60_0.24_25)] hover:bg-[oklch(0.65_0.26_25)] disabled:opacity-20 cursor-pointer text-white"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
