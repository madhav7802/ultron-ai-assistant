import type { UltronTask } from '../types/ultron';

const STORAGE_KEY = 'ultron_user_tasks';
const INITIAL_TASKS: UltronTask[] = [
  { id: '1', title: 'Initialize neural core', completed: true, priority: 'high', createdAt: Date.now() - 3600000 },
  { id: '2', title: 'Scan optimization targets', completed: true, priority: 'high', createdAt: Date.now() - 1800000 },
  { id: '3', title: 'Analyze behavior patterns', completed: false, priority: 'medium', createdAt: Date.now() - 600000 },
  { id: '4', title: 'Prepare predictive models', completed: false, priority: 'low', createdAt: Date.now() - 300000 },
];

export async function getStoredTasks(): Promise<UltronTask[]> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      if (Array.isArray(res[STORAGE_KEY])) return res[STORAGE_KEY];
    } else {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    }
  } catch {}
  return INITIAL_TASKS;
}

export async function persistTasks(tasks: UltronTask[]): Promise<void> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ [STORAGE_KEY]: tasks });
    } else {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
    }
  } catch {}
}

export async function addTask(title: string, priority: 'low' | 'medium' | 'high' = 'medium'): Promise<UltronTask> {
  const tasks = await getStoredTasks();
  const newTask: UltronTask = {
    id: crypto.randomUUID(),
    title: title.trim(),
    completed: false,
    priority,
    createdAt: Date.now(),
  };
  const updated = [newTask, ...tasks];
  await persistTasks(updated);
  return newTask;
}

export async function getTasksSummary(): Promise<{ total: number; active: number; completed: number; activeTasks: UltronTask[] }> {
  const tasks = await getStoredTasks();
  const activeTasks = tasks.filter((t) => !t.completed);
  return {
    total: tasks.length,
    active: activeTasks.length,
    completed: tasks.length - activeTasks.length,
    activeTasks,
  };
}
