import { useState, useEffect } from 'react';
import { Database, Globe, Link, FileText, Trash2, RefreshCw, Search, ExternalLink, Layers, Hash, Cpu, Download, X } from 'lucide-react';
import type { CollectionStats, PageData, PageSearchResult } from '../types/ultron';
import { getAllPages, getCollectionStats, clearAllData, searchPagesDetailed } from '../services/dataCollector';
import { searchViaBackground } from '../services/searchService';
import { onUltronEvent } from '../services/internalBus';

export default function UltronData() {
  const [stats, setStats] = useState<CollectionStats | null>(null);
  const [pages, setPages] = useState<PageData[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PageSearchResult[] | null>(null);
  const [selectedPage, setSelectedPage] = useState<PageData | null>(null);
  const [loading, setLoading] = useState(true);
  const [webQuery, setWebQuery] = useState('');
  const [webResults, setWebResults] = useState<{ title: string; url: string; snippet: string }[] | null>(null);
  const [webSearching, setWebSearching] = useState(false);

  useEffect(() => {
    loadData();
    return onUltronEvent('ultron-data-erased', () => void loadData());
  }, []);

  async function loadData() {
    setLoading(true);
    const [s, p] = await Promise.all([getCollectionStats(), getAllPages()]);
    setStats(s); setPages(p); setLoading(false);
  }

  const handleSearch = async (queryOverride?: string) => {
    const q = (queryOverride ?? searchQuery).trim();
    if (!q) { setSearchResults(null); return; }
    const res = await searchPagesDetailed(q);
    setSearchResults(res);
  };

  const handleDomainFilter = (domain: string) => {
    setSearchQuery(domain);
    handleSearch(domain);
  };

  const handleExport = () => {
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), stats, pages }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `ultron-knowledge-${new Date().toISOString().slice(0, 10)}.json`; a.click();
    URL.revokeObjectURL(url);
  };

  const handleWebSearch = async () => {
    if (!webQuery.trim()) return;
    setWebSearching(true);
    setWebResults(await searchViaBackground(webQuery));
    setWebSearching(false);
  };

  if (loading) return <div className="flex items-center justify-center h-full py-20"><Cpu className="w-8 h-8 text-[oklch(0.65_0.26_25)] animate-spin" /></div>;

  const cards = [
    { icon: FileText, label: 'PAGES', val: stats?.totalPages ?? 0, c: 'oklch(0.65_0.26_25)' },
    { icon: Link, label: 'LINKS', val: stats?.totalLinks ?? 0, c: 'oklch(0.55_0.15_150)' },
    { icon: Layers, label: 'HEADINGS', val: stats?.totalHeadings ?? 0, c: 'oklch(0.55_0.18_250)' },
    { icon: Hash, label: 'STRUCT', val: stats?.totalStructured ?? 0, c: 'oklch(0.60_0.24_25)' },
  ];

  return (
    <div className="flex flex-col h-full overflow-y-auto chat-scroll p-3 space-y-3">
      <h2 className="font-heading text-sm tracking-[0.15em] text-[oklch(0.85_0.01_20)] flex items-center gap-2">
        <Database className="w-4 h-4 text-[oklch(0.65_0.26_25)]" /> KNOWLEDGE BASE
      </h2>

      <div className="grid grid-cols-4 gap-1.5">
        {cards.map(({ icon: Icon, label, val, c }) => (
          <div key={label} className="glass-panel-light p-2 text-center">
            <Icon className="w-3 h-3 mx-auto mb-1" style={{ color: c }} />
            <div className="font-heading text-sm font-bold" style={{ color: c }}>{val}</div>
            <div className="text-[8px] tracking-[0.1em] text-[oklch(0.35_0.02_260)]">{label}</div>
          </div>
        ))}
      </div>

      {stats?.domains && Object.keys(stats.domains).length > 0 && (
        <div className="glass-panel-light p-3">
          <h3 className="font-heading text-[10px] tracking-[0.12em] text-[oklch(0.65_0.26_25)] mb-2 flex items-center gap-1.5"><Globe className="w-3 h-3" /> TOP DOMAINS</h3>
          <div className="space-y-1.5">
            {Object.entries(stats.domains).slice(0, 5).map(([dom, count], i) => (
              <button key={dom} onClick={() => handleDomainFilter(dom)} className="flex items-center gap-2 w-full text-left p-1 rounded hover:bg-[oklch(0.60_0.24_25/0.08)] cursor-pointer">
                <span className="text-[9px] text-[oklch(0.35_0.02_260)] w-4">{i + 1}</span>
                <span className="text-[10px] text-[oklch(0.85_0.01_20)] flex-1 truncate">{dom}</span>
                <span className="text-[9px] font-mono text-[oklch(0.65_0.26_25)]">{count}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="glass-panel-light p-3">
        <div className="flex items-center justify-between mb-2">
          <h3 className="font-heading text-[10px] tracking-[0.12em] text-[oklch(0.65_0.26_25)] flex items-center gap-1.5"><Search className="w-3 h-3" /> SEARCH COLLECTED</h3>
          {searchResults && (
            <button onClick={() => { setSearchQuery(''); setSearchResults(null); }} className="text-[8px] text-[oklch(0.40_0.02_260)] hover:text-white underline cursor-pointer">
              Clear ({searchResults.length})
            </button>
          )}
        </div>
        <div className="flex gap-1.5">
          <div className="relative flex-1">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleSearch(); }}
              placeholder="Query URL, title, content..."
              className="w-full glass-panel-light px-2.5 py-1.5 text-[10px] text-[oklch(0.90_0.01_20)] placeholder:text-[oklch(0.30_0.02_260)] focus:outline-none"
            />
            {searchQuery && <button onClick={() => { setSearchQuery(''); setSearchResults(null); }} className="absolute right-2 top-1.5 text-[oklch(0.40_0.02_260)] cursor-pointer"><X className="w-3 h-3" /></button>}
          </div>
          <button onClick={() => handleSearch()} className="px-2.5 py-1.5 rounded-md bg-[oklch(0.60_0.24_25)] hover:bg-[oklch(0.65_0.26_25)] text-white text-[10px] cursor-pointer">Go</button>
        </div>

        <div className="mt-2 space-y-1 max-h-52 overflow-y-auto">
          {(searchResults ? searchResults.map((r) => r.page) : pages).slice(0, 10).map((page) => (
            <div key={page.url} className="p-2 rounded-md bg-[oklch(0.60_0.24_25/0.03)] border border-[oklch(0.60_0.24_25/0.05)]">
              <div onClick={() => setSelectedPage(selectedPage?.url === page.url ? null : page)} className="cursor-pointer">
                <div className="flex items-start gap-1.5">
                  <FileText className="w-3 h-3 text-[oklch(0.65_0.26_25)] mt-0.5 flex-shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] font-medium text-[oklch(0.85_0.01_20)] truncate">{page.title || 'Untitled'}</p>
                    <p className="text-[8px] text-[oklch(0.35_0.02_260)] truncate">{page.url}</p>
                  </div>
                </div>
              </div>
              {selectedPage?.url === page.url && (
                <div className="mt-2 pt-2 border-t border-[oklch(0.60_0.24_25/0.06)] text-[8px] text-[oklch(0.35_0.02_260)] space-y-1">
                  <div>{(page.headings || []).length} headings · {(page.links || []).length} links</div>
                  {page.description && <p className="text-[oklch(0.70_0.01_20)]">{page.description}</p>}
                  <a href={page.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[oklch(0.55_0.15_150)] hover:underline">
                    <ExternalLink className="w-2.5 h-2.5" /> Visit page
                  </a>
                </div>
              )}
            </div>
          ))}
          {searchResults && searchResults.length === 0 && (
            <p className="text-[9px] text-center text-[oklch(0.35_0.02_260)] py-2">No collected pages match "{searchQuery}".</p>
          )}
        </div>
      </div>

      <div className="glass-panel-light p-3">
        <h3 className="font-heading text-[10px] tracking-[0.12em] text-[oklch(0.55_0.15_150)] mb-2 flex items-center gap-1.5"><Globe className="w-3 h-3" /> WEB SEARCH</h3>
        <div className="flex gap-1.5">
          <input
            type="text"
            value={webQuery}
            onChange={(e) => setWebQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleWebSearch(); }}
            placeholder="Search the web..."
            className="flex-1 glass-panel-light px-2.5 py-1.5 text-[10px] text-[oklch(0.90_0.01_20)] placeholder:text-[oklch(0.30_0.02_260)] focus:outline-none"
          />
          <button onClick={handleWebSearch} disabled={webSearching} className="px-2.5 py-1.5 rounded-md bg-[oklch(0.55_0.15_150)] text-white text-[10px] cursor-pointer">
            {webSearching ? '...' : 'Go'}
          </button>
        </div>
        {webResults && (
          <div className="mt-2 space-y-1">
            {webResults.slice(0, 5).map((r, i) => (
              <a key={i} href={r.url} target="_blank" rel="noopener noreferrer" className="block p-2 rounded-md bg-[oklch(0.55_0.15_150/0.03)] border border-[oklch(0.55_0.15_150/0.04)]">
                <p className="text-[10px] font-medium text-[oklch(0.55_0.15_150)]">{r.title}</p>
                <p className="text-[8px] text-[oklch(0.35_0.02_260)] truncate">{r.url}</p>
                <p className="text-[9px] text-[oklch(0.70_0.01_20)] mt-0.5 line-clamp-2">{r.snippet}</p>
              </a>
            ))}
          </div>
        )}
      </div>

      <div className="flex justify-between items-center gap-1.5 pt-1">
        <div className="flex gap-1.5">
          <button onClick={loadData} className="flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[9px] bg-[oklch(0.60_0.24_25/0.06)] text-[oklch(0.65_0.26_25)] cursor-pointer">
            <RefreshCw className="w-3 h-3" /> Refresh
          </button>
          <button onClick={handleExport} disabled={!pages.length} className="flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[9px] bg-[oklch(0.55_0.15_150/0.08)] text-[oklch(0.55_0.15_150)] cursor-pointer">
            <Download className="w-3 h-3" /> Export
          </button>
        </div>
        <button onClick={async () => { await clearAllData(); loadData(); }} className="flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[9px] text-[oklch(0.60_0.24_25)] cursor-pointer">
          <Trash2 className="w-3 h-3" /> Clear
        </button>
      </div>
    </div>
  );
}
