import { useState, useCallback } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import UltronHeader from './components/UltronHeader';
import UltronChat from './components/UltronChat';
import UltronTasks from './components/UltronTasks';
import UltronData from './components/UltronData';

type Tab = 'chat' | 'tasks' | 'data';

const tabVariants = {
  initial: { opacity: 0, y: 20, scale: 0.98 },
  animate: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.25, ease: 'easeOut' } },
  exit: { opacity: 0, y: -10, scale: 0.98, transition: { duration: 0.15 } },
};

export default function App() {
  const [activeTab, setActiveTab] = useState<Tab>('chat');

  const handleTabChange = useCallback((tab: Tab) => {
    setActiveTab(tab);
  }, []);

  return (
    <div className="min-h-screen flex flex-col">
      {/* Background layers */}
      <div className="ultron-bg" aria-hidden="true" />
      <div className="ultron-grid" aria-hidden="true" />
      <div className="scanline" aria-hidden="true" />

      {/* Header */}
      <UltronHeader activeTab={activeTab} onTabChange={handleTabChange} />

      {/* Main Content */}
      <main className="flex-1 pt-16 flex flex-col">
        <div className="flex-1 max-w-6xl w-full mx-auto flex flex-col">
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
        </div>
      </main>
    </div>
  );
}
