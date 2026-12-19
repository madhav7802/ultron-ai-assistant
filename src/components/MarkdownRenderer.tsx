import { useState, useMemo } from 'react';
import { Copy, Check, Download, Play, Square, Package } from 'lucide-react';
import { sanitizeHttpUrl } from '../services/securityService';
import {
  buildWebAppPreviewHtml,
  downloadTextFile,
  downloadZipProject,
  extractCodeBlocksFromMarkdown,
  isWebRunnableLanguage,
  type CodeArtifact,
} from '../services/codeProjectService';

function CodeBlock({
  artifact,
  blockIndex,
  allArtifacts,
}: {
  artifact: CodeArtifact;
  blockIndex: number;
  allArtifacts: CodeArtifact[];
}) {
  const [copied, setCopied] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const runnable = isWebRunnableLanguage(artifact.language);

  const previewHtml = useMemo(
    () => (previewOpen && runnable ? buildWebAppPreviewHtml(allArtifacts, blockIndex) : null),
    [previewOpen, runnable, allArtifacts, blockIndex],
  );

  const copy = () => {
    navigator.clipboard.writeText(artifact.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="my-2 rounded-lg overflow-hidden border border-[oklch(0.60_0.24_25/0.2)] bg-[oklch(0.06_0.015_260)]">
      <div className="flex items-center justify-between gap-2 px-3 py-1 bg-[oklch(0.12_0.03_280)] border-b border-[oklch(0.60_0.24_25/0.1)] text-[10px] text-[oklch(0.70_0.08_260)] font-mono">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[oklch(0.65_0.26_25)] font-semibold uppercase">{artifact.language || 'code'}</span>
          <span className="truncate text-[oklch(0.60_0.02_260)]">{artifact.filename}</span>
        </div>
        <div className="flex items-center gap-2.5 flex-shrink-0">
          {runnable && (
            <button
              onClick={() => setPreviewOpen((p) => !p)}
              className="flex items-center gap-1 text-[oklch(0.75_0.18_160)] hover:text-white cursor-pointer"
              title={previewOpen ? 'Stop live sandbox preview' : 'Run live in sandboxed preview'}
            >
              {previewOpen ? <Square className="w-2.5 h-2.5 fill-current" /> : <Play className="w-2.5 h-2.5 fill-current" />}
              <span>{previewOpen ? 'Stop' : 'Run'}</span>
            </button>
          )}
          <button
            onClick={() => downloadTextFile(artifact.filename, artifact.code)}
            className="flex items-center gap-1 hover:text-white cursor-pointer"
            title={`Download ${artifact.filename}`}
          >
            <Download className="w-3 h-3" />
            <span>Save</span>
          </button>
          <button onClick={copy} className="flex items-center gap-1 hover:text-[oklch(0.65_0.26_25)] cursor-pointer">
            {copied ? <Check className="w-3 h-3 text-[oklch(0.55_0.15_150)]" /> : <Copy className="w-3 h-3" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </div>
      <pre className="p-3 text-xs overflow-x-auto text-[oklch(0.90_0.01_20)] font-mono leading-relaxed">
        <code>{artifact.code}</code>
      </pre>
      {previewOpen && previewHtml && (
        <div className="border-t border-[oklch(0.65_0.20_160/0.25)] bg-[#090a14]">
          <div className="px-2.5 py-1 text-[8.5px] font-mono text-[oklch(0.75_0.18_160)] bg-[#0e1020] border-b border-[oklch(0.65_0.20_160/0.15)]">
            SANDBOXED LIVE PREVIEW ({artifact.filename})
          </div>
          <iframe
            sandbox="allow-scripts"
            srcDoc={previewHtml}
            title={`Preview ${artifact.filename}`}
            className="w-full h-52 border-0 bg-[#090a14]"
          />
        </div>
      )}
    </div>
  );
}

function renderInline(text: string): (string | JSX.Element)[] {
  const regex = /(`[^`]+`|\*\*[^*]+\*\*|_[^_]+_|\[([^\]]+)\]\(([^)]+)\))/g;
  const parts: (string | JSX.Element)[] = [];
  let last = 0;
  let m: RegExpExecArray | null;

  while ((m = regex.exec(text)) !== null) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const [full, , linkText, linkUrl] = m;
    if (full.startsWith('`')) {
      parts.push(<code key={m.index} className="px-1.5 py-0.5 rounded text-[11px] font-mono bg-[oklch(0.60_0.24_25/0.12)] text-[oklch(0.65_0.26_25)] border border-[oklch(0.60_0.24_25/0.2)]">{full.slice(1, -1)}</code>);
    } else if (full.startsWith('**')) {
      parts.push(<strong key={m.index} className="font-semibold text-[oklch(0.95_0.01_20)]">{full.slice(2, -2)}</strong>);
    } else if (full.startsWith('_')) {
      parts.push(<em key={m.index} className="italic text-[oklch(0.75_0.05_280)]">{full.slice(1, -1)}</em>);
    } else if (linkText && linkUrl) {
      const safeUrl = sanitizeHttpUrl(linkUrl);
      if (safeUrl) {
        parts.push(<a key={m.index} href={safeUrl} target="_blank" rel="noopener noreferrer" className="text-[oklch(0.55_0.15_150)] hover:underline">{linkText}</a>);
      } else {
        parts.push(<span key={m.index} className="text-[oklch(0.65_0.02_260)]">{linkText}</span>);
      }
    }
    last = m.index + full.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export default function MarkdownRenderer({ content }: { content: string }) {
  const allArtifacts = useMemo(() => (content ? extractCodeBlocksFromMarkdown(content) : []), [content]);
  if (!content) return null;

  const blocks: JSX.Element[] = [];
  const re = /```([a-zA-Z0-9_+#.-]*)\r?\n([\s\S]*?)```/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let idx = 0;
  let artifactIdx = 0;

  const pushParagraphs = (raw: string) => {
    raw.split('\n').forEach((line, i) => {
      const t = line.trim();
      const k = `p-${idx++}-${i}`;
      if (!t) return blocks.push(<div key={k} className="h-1" />);
      if (t.startsWith('### ')) return blocks.push(<h4 key={k} className="font-heading text-xs tracking-wider text-[oklch(0.65_0.26_25)] mt-2 mb-1">{renderInline(t.slice(4))}</h4>);
      if (t.startsWith('## ')) return blocks.push(<h3 key={k} className="font-heading text-sm tracking-wider text-[oklch(0.70_0.26_25)] mt-2 mb-1">{renderInline(t.slice(3))}</h3>);
      if (t.startsWith('# ')) return blocks.push(<h2 key={k} className="font-heading text-sm font-bold tracking-widest text-[oklch(0.85_0.01_20)] mt-2 mb-1">{renderInline(t.slice(2))}</h2>);
      if (t.startsWith('> ')) return blocks.push(<blockquote key={k} className="pl-3 py-1 my-1 border-l-2 border-[oklch(0.60_0.24_25/0.4)] text-[oklch(0.75_0.02_260)] italic bg-[oklch(0.60_0.24_25/0.03)] rounded-r">{renderInline(t.slice(2))}</blockquote>);
      if (t.startsWith('• ') || t.startsWith('- ') || t.startsWith('* ')) return blocks.push(<div key={k} className="flex items-start gap-1.5 my-0.5"><span className="text-[oklch(0.65_0.26_25)]">•</span><span>{renderInline(t.slice(2))}</span></div>);
      blocks.push(<p key={k} className="my-0.5">{renderInline(line)}</p>);
    });
  };

  while ((m = re.exec(content)) !== null) {
    if (m.index > last) pushParagraphs(content.slice(last, m.index));
    const codeText = (m[2] || '').trimEnd();
    if (codeText) {
      const artifact = allArtifacts[artifactIdx] || {
        language: m[1]?.trim() || 'code',
        filename: `snippet_${artifactIdx + 1}.txt`,
        code: codeText,
      };
      blocks.push(
        <CodeBlock
          key={`cb-${idx++}`}
          artifact={artifact}
          blockIndex={artifactIdx}
          allArtifacts={allArtifacts}
        />,
      );
      artifactIdx++;
    }
    last = m.index + m[0].length;
  }
  if (last < content.length) pushParagraphs(content.slice(last));

  return (
    <div className="space-y-1.5 leading-relaxed">
      {blocks}
      {allArtifacts.length >= 2 && (
        <div className="pt-1 flex justify-end">
          <button
            onClick={() => downloadZipProject('ultron-project', allArtifacts.map((a) => ({ name: a.filename, content: a.code })))}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[oklch(0.65_0.20_160/0.15)] hover:bg-[oklch(0.65_0.20_160/0.3)] border border-[oklch(0.65_0.20_160/0.4)] text-[oklch(0.80_0.16_160)] text-[9.5px] font-mono cursor-pointer transition-colors"
            title="Download all files as a ZIP project archive"
          >
            <Package className="w-3 h-3" />
            <span>Download Project ZIP ({allArtifacts.length} files)</span>
          </button>
        </div>
      )}
    </div>
  );
}
