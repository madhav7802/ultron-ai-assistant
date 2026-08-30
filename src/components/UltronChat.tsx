import { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Send, Bot, User, Cpu, Search, Database, Brain, TrendingUp, Zap, Bug, Code, Paperclip, Image, X, FileText } from 'lucide-react';
import type { UltronMessage, SearchResult } from '../types/ultron';
import { generateResponse } from '../services/knowledgeBase';
import { getActiveTabData } from '../services/dataCollector';

interface UltronChatProps {
  compact?: boolean;
}

/* ─── Dispatch core state ─────────────────────────────────────────── */

function setCoreState(state: 'idle' | 'thinking' | 'responding' | 'alert') {
  window.dispatchEvent(new CustomEvent('ultron-core-state', { detail: state }));
}

/* ─── Welcome message ─────────────────────────────────────────────── */

const WELCOME_MSG: UltronMessage = {
  id: 'welcome',
  role: 'assistant',
  content: `**ULTRON ONLINE**\n\nI am your autonomous AI assistant. Every page you visit becomes part of my knowledge base.\n\n**Commands:**\n• "Search for [topic]" — web search\n• "Analyze this page" — extract insights\n• "Debug this page" — find errors & bugs\n• "Extract code" — pull code from any page\n• "What data have you collected?" — knowledge stats`,
  timestamp: Date.now(),
};

/* ─── Typewriter ──────────────────────────────────────────────────── */

function getTypingSpeed(text: string): number {
  return Math.max(600, text.length * 8 + 300);
}

function TypewriterContent({ text }: { text: string }) {
  const [displayed, setDisplayed] = useState('');

  useEffect(() => {
    setDisplayed('');
    let index = 0;
    const interval = setInterval(() => {
      if (index < text.length) {
        setDisplayed((prev) => prev + text[index]);
        index++;
      } else {
        clearInterval(interval);
        setCoreState('idle');
      }
    }, 12);
    return () => clearInterval(interval);
  }, [text]);

  return (
    <span>
      {displayed}
      {displayed.length < text.length && <span className="typing-cursor" />}
    </span>
  );
}

/* ─── Sources badge ───────────────────────────────────────────────── */

function SourcesBadge({ sources, searchResults }: { sources?: { url: string; title: string }[]; searchResults?: SearchResult[] }) {
  if (!sources?.length && !searchResults?.length) return null;

  const hasSearch = (searchResults?.length || 0) > 0;

  return (
    <div className="flex items-center gap-2 mt-2.5 pt-2.5 border-t border-[oklch(0.60_0.24_25/0.08)]">
      {hasSearch && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium bg-[oklch(0.55_0.15_150/0.15)] text-[oklch(0.55_0.15_150)]">
          <Search className="w-3 h-3" />
          WEB
        </span>
      )}
      {(sources?.length || 0) > 0 && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium bg-[oklch(0.65_0.26_25/0.12)] text-[oklch(0.65_0.26_25)]">
          <Database className="w-3 h-3" />
          {sources!.length}
        </span>
      )}
      <span className="text-[9px] text-[oklch(0.35_0.02_260)] ml-auto tracking-wide">
        {hasSearch ? 'WEB SEARCH' : 'LOCAL DATA'}
      </span>
    </div>
  );
}

/* ─── Attachment type ──────────────────────────────────────────────── */

interface Attachment {
  id: string;
  file: File;
  previewUrl: string;
  type: 'image' | 'file';
}

/* ─── Main Component ──────────────────────────────────────────────── */

export default function UltronChat({ compact }: UltronChatProps) {
  const [messages, setMessages] = useState<UltronMessage[]>([WELCOME_MSG]);
  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isTyping]);

  /* ── File handling ────────────────────────────────────────── */

  const processFiles = useCallback((files: FileList | null) => {
    if (!files) return;
    const newAttachments: Attachment[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const isImage = file.type.startsWith('image/');
      const previewUrl = URL.createObjectURL(file);
      newAttachments.push({
        id: crypto.randomUUID(),
        file,
        previewUrl,
        type: isImage ? 'image' : 'file',
      });
    }
    setAttachments((prev) => [...prev, ...newAttachments]);
  }, []);

  const handleFileSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    processFiles(e.target.files);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, [processFiles]);

  const removeAttachment = useCallback((id: string) => {
    setAttachments((prev) => {
      const item = prev.find((a) => a.id === id);
      if (item) URL.revokeObjectURL(item.previewUrl);
      return prev.filter((a) => a.id !== id);
    });
  }, []);

  const openFilePicker = useCallback((accept: string) => {
    if (fileInputRef.current) {
      fileInputRef.current.accept = accept;
      fileInputRef.current.click();
    }
  }, []);

  const handleSend = async () => {
    const text = input.trim();
    if ((!text && attachments.length === 0) || isTyping) return;

    const userMsg: UltronMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: text,
      timestamp: Date.now(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    /* clean up attachments */
    attachments.forEach((a) => URL.revokeObjectURL(a.previewUrl));
    setAttachments([]);
    setIsTyping(true);
    setCoreState('thinking');

    try {
      const pageData = await getActiveTabData();

      const result = await generateResponse(text, pageData);

      const aiMsg: UltronMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: result.response,
        timestamp: Date.now(),
        dataSources: result.sources,
        searchResults: result.searchResults,
      };

      const delay = getTypingSpeed(result.response);
      setCoreState('responding');

      setTimeout(() => {
        setMessages((prev) => [...prev, aiMsg]);
        setIsTyping(false);
      }, delay);
    } catch {
      setCoreState('alert');
      const errorMsg: UltronMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: 'Neural anomaly detected. Retry your command.',
        timestamp: Date.now(),
      };
      setTimeout(() => {
        setMessages((prev) => [...prev, errorMsg]);
        setIsTyping(false);
        setCoreState('idle');
      }, 800);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const quickActions = [
    { icon: Database, label: 'My Data', prompt: 'What data have you collected?' },
    { icon: Search, label: 'Search', prompt: 'Search for the latest AI breakthroughs' },
    { icon: Brain, label: 'Analyze', prompt: 'Analyze this page' },
    { icon: Bug, label: 'Debug', prompt: 'Debug this page — check for errors' },
    { icon: Code, label: 'Code', prompt: 'Extract code from this page' },
    { icon: TrendingUp, label: 'Predict', prompt: 'Predict the most likely outcome' },
  ];

  return (
    <div className="flex flex-col h-full">
      {/* Chat Messages */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto chat-scroll px-4 py-4 space-y-4"
        role="log"
        aria-label="Chat messages"
        aria-live="polite"
      >
        <AnimatePresence mode="popLayout">
          {messages.map((msg) => (
            <motion.div
              key={msg.id}
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div className={`flex gap-2.5 max-w-[90%] ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}>
                {/* Avatar */}
                <div
                  className={`
                    flex-shrink-0 w-7 h-7 rounded-full flex items-center justify-center
                    ${msg.role === 'user'
                      ? 'bg-[oklch(0.60_0.24_25/0.2)] border border-[oklch(0.60_0.24_25/0.3)]'
                      : 'bg-[oklch(0.15_0.04_280)] border border-[oklch(0.60_0.24_25/0.2)] pulse-ring'
                    }
                  `}
                >
                  {msg.role === 'user' ? (
                    <User className="w-3.5 h-3.5 text-[oklch(0.65_0.26_25)]" />
                  ) : (
                    <Bot className="w-3.5 h-3.5 text-[oklch(0.65_0.26_25)]" />
                  )}
                </div>

                {/* Message bubble */}
                <div
                  className={`
                    px-4 py-3 text-sm leading-relaxed
                    ${msg.role === 'user'
                      ? 'message-user'
                      : 'message-ultron'
                    }
                  `}
                >
                  <div className={msg.role === 'user' ? 'text-[oklch(0.90_0.01_20)]' : 'text-[oklch(0.85_0.01_20)]'}>
                    {msg.role === 'assistant' && msg.id === messages[messages.length - 1]?.id && msg.id !== 'welcome' ? (
                      <TypewriterContent text={msg.content} />
                    ) : (
                      msg.content
                    )}
                  </div>

                  {(msg.dataSources || msg.searchResults) && msg.role === 'assistant' && (
                    <SourcesBadge sources={msg.dataSources} searchResults={msg.searchResults} />
                  )}

                  <div className="mt-1.5 text-[9px] text-[oklch(0.60_0.24_25/0.3)] tracking-wide">
                    {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </div>
                </div>
              </div>
            </motion.div>
          ))}

          {/* Typing indicator */}
          {isTyping && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex justify-start"
            >
              <div className="flex gap-2.5 max-w-[90%]">
                <div className="flex-shrink-0 w-7 h-7 rounded-full bg-[oklch(0.15_0.04_280)] border border-[oklch(0.60_0.24_25/0.2)] flex items-center justify-center pulse-ring">
                  <Cpu className="w-3.5 h-3.5 text-[oklch(0.65_0.26_25)]" />
                </div>
                <div className="message-ultron px-4 py-3">
                  <div className="flex gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-[oklch(0.60_0.24_25/0.5)] animate-bounce" style={{ animationDelay: '0ms' }} />
                    <span className="w-2 h-2 rounded-full bg-[oklch(0.60_0.24_25/0.5)] animate-bounce" style={{ animationDelay: '120ms' }} />
                    <span className="w-2 h-2 rounded-full bg-[oklch(0.60_0.24_25/0.5)] animate-bounce" style={{ animationDelay: '240ms' }} />
                  </div>
                  <div className="text-[10px] text-[oklch(0.35_0.02_260)] mt-1.5 tracking-wider">
                    PROCESSING...
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Quick actions — only on fresh state */}
        {messages.length <= 1 && !isTyping && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.6, duration: 0.3 }}
            className="grid grid-cols-3 gap-2 mt-3"
          >
            {quickActions.map((action) => {
              const Icon = action.icon;
              return (
                <button
                  key={action.label}
                  onClick={() => {
                    setInput(action.prompt);
                    inputRef.current?.focus();
                  }}
                  className="flex items-center gap-2 px-3 py-2.5 rounded-lg text-xs font-medium
                    glass-panel-light
                    text-[oklch(0.65_0.26_25)] hover:bg-[oklch(0.60_0.24_25/0.12)]
                    transition-all duration-200 cursor-pointer active:scale-[0.97]"
                >
                  <Icon className="w-3.5 h-3.5" />
                  {action.label}
                </button>
              );
            })}
          </motion.div>
        )}
      </div>

      {/* Input */}
      <div className="border-t border-[oklch(0.60_0.24_25/0.06)] p-4">
        {/* Hidden file input */}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          onChange={handleFileSelect}
          className="hidden"
          aria-hidden="true"
        />

        {/* Attachment previews */}
        <AnimatePresence>
          {attachments.length > 0 && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="flex gap-2 mb-3 flex-wrap overflow-hidden"
            >
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="relative group flex-shrink-0"
                >
                  {att.type === 'image' ? (
                    <div className="w-12 h-12 rounded-lg overflow-hidden border border-[oklch(0.60_0.24_25/0.2)]">
                      <img
                        src={att.previewUrl}
                        alt={att.file.name}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ) : (
                    <div className="w-12 h-12 rounded-lg flex items-center justify-center bg-[oklch(0.12_0.02_280)] border border-[oklch(0.60_0.24_25/0.2)]">
                      <FileText className="w-5 h-5 text-[oklch(0.50_0.10_25)]" />
                    </div>
                  )}
                  {/* Remove button */}
                  <button
                    onClick={() => removeAttachment(att.id)}
                    className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full
                      bg-[oklch(0.12_0.03_280)] border border-[oklch(0.60_0.24_25/0.3)]
                      flex items-center justify-center
                      opacity-0 group-hover:opacity-100
                      transition-all duration-150 cursor-pointer hover:bg-[oklch(0.60_0.24_25/0.2)]"
                    aria-label={`Remove ${att.file.name}`}
                  >
                    <X className="w-3 h-3 text-[oklch(0.65_0.26_25)]" />
                  </button>
                  <span className="block text-[8px] text-[oklch(0.35_0.02_260)] mt-1 truncate w-12 text-center">
                    {att.file.name.length > 8 ? att.file.name.slice(0, 6) + '..' : att.file.name}
                  </span>
                </div>
              ))}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Search bar + action buttons */}
        <div className="flex gap-2.5">
          {/* Attachment button — documents */}
          <button
            onClick={() => openFilePicker('.pdf,.doc,.docx,.txt,.csv,.json,.md,.xml,.html,.css,.js,.ts,.py,.rb,.java,.c,.cpp,.h,.rs,.go,.swift,.kt')}
            disabled={isTyping}
            className="flex items-center justify-center w-9 h-10 rounded-lg
              glass-panel-light
              text-[oklch(0.50_0.10_25)] hover:text-[oklch(0.65_0.26_25)] hover:border-[oklch(0.60_0.24_25/0.3)]
              disabled:opacity-30 disabled:cursor-not-allowed
              transition-all duration-150 cursor-pointer active:scale-95"
            aria-label="Attach file"
            title="Attach file"
          >
            <Paperclip className="w-4 h-4" />
          </button>

          {/* Attachment button — images */}
          <button
            onClick={() => openFilePicker('image/*')}
            disabled={isTyping}
            className="flex items-center justify-center w-9 h-10 rounded-lg
              glass-panel-light
              text-[oklch(0.50_0.10_25)] hover:text-[oklch(0.65_0.26_25)] hover:border-[oklch(0.60_0.24_25/0.3)]
              disabled:opacity-30 disabled:cursor-not-allowed
              transition-all duration-150 cursor-pointer active:scale-95"
            aria-label="Attach image"
            title="Attach image"
          >
            <Image className="w-4 h-4" />
          </button>

          {/* Text input */}
          <div className="flex-1 relative">
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={attachments.length > 0 ? 'Add a message or just send the files...' : 'Search or command...'}
              disabled={isTyping}
              className="w-full glass-panel-light pl-4 pr-3 py-2.5 text-sm text-[oklch(0.90_0.01_20)]
                placeholder:text-[oklch(0.30_0.02_260)] disabled:opacity-40
                focus:outline-none focus:border-[oklch(0.60_0.24_25/0.5)] focus:shadow-[0_0_15px_oklch(0.60_0.24_25/0.08)]
                transition-all duration-200"
              aria-label="Search or command input"
            />
          </div>

          {/* Send button */}
          <button
            onClick={handleSend}
            disabled={(!input.trim() && attachments.length === 0) || isTyping}
            className="flex items-center justify-center w-10 h-10 rounded-lg
              bg-[oklch(0.60_0.24_25)] hover:bg-[oklch(0.65_0.26_25)]
              disabled:opacity-20 disabled:cursor-not-allowed
              transition-all duration-150 cursor-pointer active:scale-95
              shadow-[0_0_20px_oklch(0.60_0.24_25/0.25)]"
            aria-label="Send"
          >
            <Zap className="w-4.5 h-4.5 text-white" />
          </button>
        </div>
      </div>
    </div>
  );
}
