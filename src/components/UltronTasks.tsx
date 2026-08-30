import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Plus, Trash2, CheckCircle2, Circle, Cpu, Zap } from 'lucide-react';

interface Task {
  id: string;
  title: string;
  completed: boolean;
  priority: 'low' | 'medium' | 'high';
  createdAt: number;
}

interface UltronTasksProps {
  compact?: boolean;
}

const priorityConfig = {
  high: { color: 'var(--color-neon)', label: 'HIGH' },
  medium: { color: 'oklch(0.65_0.20_80)', label: 'MED' },
  low: { color: 'oklch(0.55_0.15_150)', label: 'LOW' },
};

export default function UltronTasks({ compact }: UltronTasksProps) {
  const [tasks, setTasks] = useState<Task[]>([
    { id: '1', title: 'Initialize neural core', completed: true, priority: 'high', createdAt: Date.now() - 3600000 },
    { id: '2', title: 'Scan optimization targets', completed: true, priority: 'high', createdAt: Date.now() - 1800000 },
    { id: '3', title: 'Analyze behavior patterns', completed: false, priority: 'medium', createdAt: Date.now() - 600000 },
    { id: '4', title: 'Prepare predictive models', completed: false, priority: 'low', createdAt: Date.now() - 300000 },
  ]);
  const [newTask, setNewTask] = useState('');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [filter, setFilter] = useState<'all' | 'active' | 'completed'>('all');

  const addTask = () => {
    const title = newTask.trim();
    if (!title) return;
    const task: Task = { id: crypto.randomUUID(), title, completed: false, priority, createdAt: Date.now() };
    setTasks((prev) => [task, ...prev]);
    setNewTask('');
  };

  const toggleTask = (id: string) => {
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t)));
  };

  const deleteTask = (id: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== id));
  };

  const filteredTasks = tasks.filter((t) => {
    if (filter === 'active') return !t.completed;
    if (filter === 'completed') return t.completed;
    return true;
  });

  const activeCount = tasks.filter((t) => !t.completed).length;
  const completedCount = tasks.filter((t) => t.completed).length;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') { e.preventDefault(); addTask(); }
  };

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto chat-scroll px-3 py-3 space-y-3">
        {/* Stats */}
        <div className="grid grid-cols-3 gap-2">
          {[
            { label: 'TOTAL', value: tasks.length, color: 'oklch(0.65_0.26_25)' },
            { label: 'ACTIVE', value: activeCount, color: 'oklch(0.55_0.15_150)' },
            { label: 'DONE', value: completedCount, color: 'oklch(0.50_0.15_25)' },
          ].map((stat) => (
            <motion.div
              key={stat.label}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              className="glass-panel-light p-2.5 text-center"
            >
              <div className="text-lg font-heading font-bold" style={{ color: stat.color }}>
                {stat.value}
              </div>
              <div className="text-[8px] tracking-[0.15em] text-[oklch(0.35_0.02_260)] mt-0.5">
                {stat.label}
              </div>
            </motion.div>
          ))}
        </div>

        {/* Filter */}
        <div className="flex gap-1">
          {(['all', 'active', 'completed'] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-2 py-1 text-[9px] rounded-md font-medium tracking-[0.1em] transition-all duration-200 cursor-pointer
                ${filter === f
                  ? 'bg-[oklch(0.60_0.24_25/0.12)] text-[oklch(0.65_0.26_25)] border border-[oklch(0.60_0.24_25/0.2)]'
                  : 'text-[oklch(0.35_0.02_260)] hover:text-[oklch(0.50_0.15_25)] border border-transparent'
                }`}
            >
              {f.toUpperCase()}
            </button>
          ))}
        </div>

        {/* Task List */}
        <AnimatePresence mode="popLayout">
          {filteredTasks.length === 0 ? (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-center py-8">
              <Cpu className="w-8 h-8 mx-auto text-[oklch(0.60_0.24_25/0.15)] mb-2" />
              <p className="text-[11px] text-[oklch(0.35_0.02_260)]">
                {filter === 'completed' ? 'No tasks completed. Efficiency is lacking.' : 'No active objectives. Awaiting command.'}
              </p>
            </motion.div>
          ) : (
            <div className="space-y-1.5">
              {filteredTasks.map((task) => (
                <motion.div
                  key={task.id}
                  layout
                  initial={{ opacity: 0, x: -12 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 12, height: 0, marginBottom: 0 }}
                  transition={{ duration: 0.18 }}
                  className={`glass-panel-light px-3 py-2 flex items-center gap-2.5 group ${task.completed ? 'opacity-40' : ''}`}
                >
                  <button
                    onClick={() => toggleTask(task.id)}
                    className="flex-shrink-0 cursor-pointer transition-all duration-150 hover:scale-110 active:scale-90"
                    aria-label={task.completed ? 'Mark incomplete' : 'Mark complete'}
                  >
                    {task.completed ? (
                      <CheckCircle2 className="w-4 h-4 text-[oklch(0.55_0.15_150)]" />
                    ) : (
                      <Circle className="w-4 h-4 text-[oklch(0.60_0.24_25/0.3)]" />
                    )}
                  </button>

                  <div className="flex-1 min-w-0">
                    <p className={`text-[11px] ${task.completed ? 'line-through text-[oklch(0.35_0.02_260)]' : 'text-[oklch(0.85_0.01_20)]'}`}>
                      {task.title}
                    </p>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span
                        className="text-[7px] font-medium tracking-[0.1em] px-1 py-0.5 rounded"
                        style={{ backgroundColor: `${priorityConfig[task.priority].color}18`, color: priorityConfig[task.priority].color }}
                      >
                        {priorityConfig[task.priority].label}
                      </span>
                      <span className="text-[7px] text-[oklch(0.30_0.02_260)]">
                        {new Date(task.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  </div>

                  <button
                    onClick={() => deleteTask(task.id)}
                    className="flex-shrink-0 opacity-0 group-hover:opacity-100 transition-all duration-150
                      p-1 rounded hover:bg-[oklch(0.60_0.24_25/0.12)] cursor-pointer active:scale-90"
                    aria-label="Delete task"
                  >
                    <Trash2 className="w-3 h-3 text-[oklch(0.60_0.24_25/0.4)]" />
                  </button>
                </motion.div>
              ))}
            </div>
          )}
        </AnimatePresence>
      </div>

      {/* Add Task */}
      <div className="border-t border-[oklch(0.60_0.24_25/0.06)] p-3">
        <div className="flex gap-2">
          <input
            type="text"
            value={newTask}
            onChange={(e) => setNewTask(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="New objective..."
            className="flex-1 glass-panel-light px-3 py-2 text-xs text-[oklch(0.90_0.01_20)]
              placeholder:text-[oklch(0.30_0.02_260)]
              focus:outline-none focus:border-[oklch(0.60_0.24_25/0.4)] transition-all duration-200"
            aria-label="New task"
          />
          <button
            onClick={addTask}
            disabled={!newTask.trim()}
            className="flex items-center justify-center w-9 h-9 rounded-lg
              bg-[oklch(0.60_0.24_25)] hover:bg-[oklch(0.65_0.26_25)]
              disabled:opacity-20 disabled:cursor-not-allowed
              transition-all duration-150 cursor-pointer active:scale-95
              shadow-[0_0_12px_oklch(0.60_0.24_25/0.2)]"
            aria-label="Add task"
          >
            <Plus className="w-4 h-4 text-white" />
          </button>
        </div>
      </div>
    </div>
  );
}
