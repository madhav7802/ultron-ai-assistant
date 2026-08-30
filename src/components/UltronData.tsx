import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  Database, Globe, Link, FileText, Trash2, RefreshCw, Search,
  ExternalLink, Layers, Hash, Activity, Cpu, Clock,
} from 'lucide-react';
import type { CollectionStats, PageData } from '../types/ultron';
import { getAllPages, getCollectionStats, clearAllData, searchPages } from '../services/dataCollector';
import { searchWeb } from '../services/searchService';

interface UltronDataProps {
  compact?: boolean;
}

export default function UltronData({ compact }: UltronDataProps) {
  const [stats, setStats] = useState<CollectionStats | null>(null);
  const [pages, setPages] = useState<PageData[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PageData[] | null>(null);
  const [selectedPage, setSelectedPage] = useState<PageData | null>(null);
  const [loading, setLoading] = useState(true);
  const [webSearchQuery, setWebSearchQuery] = useState('');
  const [webResults, setWebResults] = useState<{ title: string; url: string; snippet: string }[] | null>(null);
  const [webSearching, setWebSearching] = useState(false);

  useEffect(() => { loadData(); }, []);

  async function loadData() {
    setLoading(true);
    const [s, p] = await Promise.all([getCollectionStats(), getAllPages()]);
    setStats(s);
    setPages(p);
    setLoading(false);
  }

  const handleClear = async () => { await clearAllData(); loadData(); };

  const handleSearch = async () => {
    if (!searchQuery.trim()) { setSearchResults(null); return; }
    const results = await searchPages(searchQuery);
    setSearchResults(results);
  };

  const handleWebSearch = async () => {
    if (!webSearchQuery.trim()) return;
    setWebSearching(true);
    setWebResults(null);
    const results = await searchWeb(webSearchQuery);
    setWebResults(results);
    setWebSearching(false);
  };

  const statCards = [
    { icon: FileText, label: 'PAGES', value: stats?.totalPages ?? 0, color: 'oklch(0.65_0.26_25)' },
    { icon: Link, label: 'LINKS', value: stats?.totalLinks ?? 0, color: 'oklch(0.55_0.15_150)' },
    { icon: Layers, label: 'HEADINGS', value: stats?.totalHeadings ?? 0, color: 'oklch(0.55_0.18_250)' },
    { icon: Hash, label: 'STRUCT', value: stats?.totalStructured ?? 0, color: 'oklch(0.60_0.24_25)' },
  ];

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full py-20">
        <div className="flex flex-col items-center gap-3">
          <Cpu className="w-8 h-8 text-[oklch(0.65_0.26_25)] animate-spin" />
          <p className="text-xs text-[oklch(0.35_0.02_260)] tracking-wider">LOADING DATA...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full overflow-y-auto chat-scroll">
      <div className="p-3 space-y-3">
        {/* Header */}
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
          <h2 className="font-heading text-sm tracking-[0.15em] text-[oklch(0.85_0.01_20)] flex items-center gap-2">
            <Database className="w-4 h-4 text-[oklch(0.65_0.26_25)]" />
            KNOWLEDGE BASE
          </h2>
        </motion.div>

        {/* Stats Grid */}
        <div className="grid grid-cols-4 gap-1.5">
          {statCards.map((stat, i) => {
            const Icon = stat.icon;
            return (
              <motion.div
                key={stat.label}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.06 }}
                className="glass-panel-light p-2 text-center"
              >
                <Icon className="w-3 h-3 mx-auto mb-1" style={{ color: stat.color }} />
                <div className="font-heading text-sm font-bold" style={{ color: stat.color }}>
                  {typeof stat.value === 'number' ? stat.value.toLocaleString() : stat.value}
                </div>
                <div className="text-[8px] tracking-[0.1em] text-[oklch(0.35_0.02_260)]">{stat.label}</div>
              </motion.div>
            );
          })}
        </div>

        {/* Top Domains */}
        {stats?.domains && Object.keys(stats.domains).length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="glass-panel-light p-3"
          >
            <h3 className="font-heading text-[10px] tracking-[0.12em] text-[oklch(0.65_0.26_25)] mb-2 flex items-center gap-1.5">
              <Globe className="w-3 h-3" />
              TOP DOMAINS
            </h3>
            <div className="space-y-1.5">
              {Object.entries(stats.domains).slice(0, 5).map(([domain, count], i) => {
                const maxCount = Math.max(...Object.values(stats.domains));
                const pct = (count / maxCount) * 100;
                return (
                  <div key={domain} className="flex items-center gap-2">
                    <span className="text-[9px] text-[oklch(0.35_0.02_260)] w-4">{i + 1}</span>
                    <span className="text-[10px] text-[oklch(0.85_0.01_20)] flex-1 truncate">{domain}</span>
                    <span className="text-[9px] font-mono text-[oklch(0.65_0.26_25)]">{count}</span>
                    <div className="w-16 h-1 rounded-full bg-[oklch(0.08_0.01_260)] overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${pct}%`, backgroundColor: 'oklch(0.65_0.26_25)', boxShadow: '0 0 4px oklch(0.65_0.26_25/0.3)' }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </motion.div>
        )}

        {/* Search Local */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
          className="glass-panel-light p-3"
        >
          <h3 className="font-heading text-[10px] tracking-[0.12em] text-[oklch(0.65_0.26_25)] mb-2 flex items-center gap-1.5">
            <Search className="w-3 h-3" />
            SEARCH COLLECTED
          </h3>
          <div className="flex gap-1.5">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
              placeholder="Query knowledge base..."
              className="flex-1 glass-panel-light px-2.5 py-1.5 text-[10px] text-[oklch(0.90_0.01_20)] placeholder:text-[oklch(0.30_0.02_260)] focus:outline-none focus:border-[oklch(0.60_0.24_25/0.4)]"
            />
            <button
              onClick={handleSearch}
              className="px-2.5 py-1.5 rounded-md bg-[oklch(0.60_0.24_25)] hover:bg-[oklch(0.65_0.26_25)] text-white text-[10px] font-medium transition-all duration-150 cursor-pointer active:scale-95"
            >
              Go
            </button>
          </div>

          {(searchResults ?? pages).length > 0 && (
            <div className="mt-2 space-y-1 max-h-44 overflow-y-auto">
              {(searchResults ?? pages).slice(0, 8).map((page) => (
                <button
                  key={page.url}
                  onClick={() => setSelectedPage(selectedPage?.url === page.url ? null : page)}
                  className="w-full text-left p-2 rounded-md bg-[oklch(0.60_0.24_25/0.03)] hover:bg-[oklch(0.60_0.24_25/0.06)] border border-[oklch(0.60_0.24_25/0.04)] transition-all duration-150 cursor-pointer"
                >
                  <div className="flex items-start gap-1.5">
                    <FileText className="w-3 h-3 text-[oklch(0.65_0.26_25)] mt-0.5 flex-shrink-0" />
                    <div className="min-w-0">
                      <p className="text-[10px] font-medium text-[oklch(0.85_0.01_20)] truncate">
                        {page.title || 'Untitled'}
                      </p>
                      <p className="text-[8px] text-[oklch(0.35_0.02_260)] truncate">{page.url}</p>
                    </div>
                  </div>

                  {selectedPage?.url === page.url && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      className="mt-2 pt-2 border-t border-[oklch(0.60_0.24_25/0.06)]"
                    >
                      <div className="grid grid-cols-3 gap-1 text-[8px] text-[oklch(0.35_0.02_260)] mb-1.5">
                        <span>{page.headings.length} h</span>
                        <span>{page.links.length} links</span>
                        <span>{page.structuredData.length} sd</span>
                      </div>
                      {page.headings.filter(h => h.level <= 3).slice(0, 3).map((h, i) => (
                        <p key={i} className="text-[8px] text-[oklch(0.50_0.10_25)]" style={{ marginLeft: `${(h.level - 1) * 6}px` }}>
                          {h.text}
                        </p>
                      ))}
                      <div className="mt-1.5 flex gap-2">
                        <a href={page.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-[8px] text-[oklch(0.55_0.15_150)] hover:underline">
                          <ExternalLink className="w-2 h-2" />Visit
                        </a>
                        <span className="text-[7px] text-[oklch(0.30_0.02_260)] ml-auto">
                          {new Date(page.collectedAt).toLocaleString()}
                        </span>
                      </div>
                    </motion.div>
                  )}
                </button>
              ))}
            </div>
          )}

          {(searchResults ?? pages).length === 0 && (
            <p className="mt-2 text-[9px] text-center text-[oklch(0.30_0.02_260)]">
              No data collected. Start browsing — ULTRON is watching.
            </p>
          )}
        </motion.div>

        {/* Web Search */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4 }}
          className="glass-panel-light p-3"
        >
          <h3 className="font-heading text-[10px] tracking-[0.12em] text-[oklch(0.55_0.15_150)] mb-2 flex items-center gap-1.5">
            <Globe className="w-3 h-3" />
            WEB SEARCH
          </h3>
          <div className="flex gap-1.5">
            <input
              type="text"
              value={webSearchQuery}
              onChange={(e) => setWebSearchQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleWebSearch()}
              placeholder="Search the web..."
              className="flex-1 glass-panel-light px-2.5 py-1.5 text-[10px] text-[oklch(0.90_0.01_20)] placeholder:text-[oklch(0.30_0.02_260)] focus:outline-none focus:border-[oklch(0.55_0.15_150/0.4)]"
            />
            <button
              onClick={handleWebSearch}
              disabled={webSearching}
              className="px-2.5 py-1.5 rounded-md bg-[oklch(0.55_0.15_150)] hover:bg-[oklch(0.60_0.20_150)] text-white text-[10px] font-medium transition-all duration-150 cursor-pointer active:scale-95 disabled:opacity-40"
            >
              {webSearching ? '...' : 'Go'}
            </button>
          </div>

          {webResults && webResults.length > 0 && (
            <div className="mt-2 space-y-1">
              {webResults.slice(0, 5).map((r, i) => (
                <a key={i} href={r.url} target="_blank" rel="noopener noreferrer"
                  className="block p-2 rounded-md bg-[oklch(0.55_0.15_150/0.03)] hover:bg-[oklch(0.55_0.15_150/0.06)] border border-[oklch(0.55_0.15_150/0.04)] transition-all duration-150"
                >
                  <p className="text-[10px] font-medium text-[oklch(0.55_0.15_150)]">{r.title}</p>
                  <p className="text-[8px] text-[oklch(0.35_0.02_260)] truncate">{r.url}</p>
                  <p className="text-[9px] text-[oklch(0.70_0.01_20)] mt-0.5 line-clamp-2">{r.snippet}</p>
                </a>
              ))}
            </div>
          )}

          {webResults && webResults.length === 0 && !webSearching && (
            <p className="mt-2 text-[9px] text-center text-[oklch(0.30_0.02_260)]">No results found.</p>
          )}
        </motion.div>

        {/* Actions */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.5 }}
          className="flex justify-between items-center"
        >
          <button
            onClick={loadData}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[9px] font-medium
              bg-[oklch(0.60_0.24_25/0.06)] hover:bg-[oklch(0.60_0.24_25/0.12)]
              text-[oklch(0.65_0.26_25)] transition-all duration-150 cursor-pointer active:scale-95"
          >
            <RefreshCw className="w-3 h-3" />Refresh
          </button>
          <button
            onClick={handleClear}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[9px] font-medium
              bg-[oklch(0.60_0.24_25/0.04)] hover:bg-[oklch(0.60_0.24_25/0.10)]
              text-[oklch(0.60_0.24_25/0.5)] hover:text-[oklch(0.60_0.24_25)]
              transition-all duration-150 cursor-pointer active:scale-95"
          >
            <Trash2 className="w-3 h-3" />Clear All
          </button>
        </motion.div>

        {/* Last collected */}
        {stats?.lastCollectedAt && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.6 }}
            className="text-center pb-1"
          >
            <p className="text-[8px] text-[oklch(0.30_0.02_260)] tracking-[0.1em] flex items-center justify-center gap-1">
              <Clock className="w-2 h-2" />
              LAST: {new Date(stats.lastCollectedAt).toLocaleString()}
            </p>
          </motion.div>
        )}
      </div>
    </div>
  );
}
