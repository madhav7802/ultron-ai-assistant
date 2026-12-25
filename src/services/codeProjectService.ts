export interface CodeArtifact {
  language: string;
  filename: string;
  code: string;
}

const LANG_EXT_MAP: Record<string, string> = {
  python: 'py', py: 'py',
  javascript: 'js', js: 'js', mjs: 'mjs', cjs: 'cjs',
  typescript: 'ts', ts: 'ts',
  tsx: 'tsx', jsx: 'jsx',
  html: 'html', htm: 'html',
  css: 'css', scss: 'scss', sass: 'sass', less: 'less',
  rust: 'rs', rs: 'rs',
  go: 'go', golang: 'go',
  java: 'java',
  c: 'c', h: 'h',
  cpp: 'cpp', 'c++': 'cpp', cc: 'cc', cxx: 'cpp', hpp: 'hpp',
  csharp: 'cs', cs: 'cs', 'c#': 'cs',
  kotlin: 'kt', kt: 'kt', kts: 'kts',
  swift: 'swift',
  dart: 'dart', flutter: 'dart',
  ruby: 'rb', rb: 'rb',
  php: 'php',
  sql: 'sql', postgres: 'sql', postgresql: 'sql', mysql: 'sql', sqlite: 'sql',
  bash: 'sh', sh: 'sh', shell: 'sh', zsh: 'sh',
  powershell: 'ps1', ps1: 'ps1', pwsh: 'ps1',
  lua: 'lua',
  r: 'r',
  scala: 'scala',
  perl: 'pl', pl: 'pl',
  haskell: 'hs', hs: 'hs',
  elixir: 'ex', ex: 'ex', exs: 'exs',
  erlang: 'erl', erl: 'erl',
  clojure: 'clj', clj: 'clj',
  fsharp: 'fs', fs: 'fs',
  ocaml: 'ml', ml: 'ml',
  solidity: 'sol', sol: 'sol',
  zig: 'zig',
  nim: 'nim',
  julia: 'jl', jl: 'jl',
  matlab: 'm',
  groovy: 'groovy',
  assembly: 'asm', asm: 'asm',
  json: 'json', jsonc: 'jsonc',
  yaml: 'yaml', yml: 'yml',
  toml: 'toml',
  xml: 'xml',
  svg: 'svg',
  markdown: 'md', md: 'md',
  dockerfile: 'Dockerfile', docker: 'Dockerfile',
  makefile: 'Makefile',
  vue: 'vue',
  svelte: 'svelte',
  astro: 'astro',
  graphql: 'graphql', gql: 'gql',
  prisma: 'prisma',
  terraform: 'tf', hcl: 'tf',
};

const CODE_LANG_RE = /\b(python|py|javascript|js|typescript|ts|react|next\.?js|node\.?js|vue|svelte|angular|html|css|rust|golang|go\b|c\+\+|cpp|c#|csharp|java\b|kotlin|swift|dart|flutter|ruby|rails|php|laravel|sql|postgres|sqlite|bash|shell|powershell|lua|scala|perl|haskell|elixir|clojure|solidity|zig|nim|julia|matlab|assembly|dockerfile|terraform)\b/i;
const CODE_VERB_RE = /\b(create|build|write|make|generate|develop|implement|code|program|scaffold|design|architect|convert|port|refactor)\b/i;
const CODE_NOUN_RE = /\b(app|application|program|script|software|website|webapp|web\s+app|game|bot|api|backend|frontend|server|cli|tool|utility|calculator|dashboard|component|module|library|package|function|class|algorithm|database|schema|query|microservice|project|extension|scraper)\b/i;

export function isCodeCreationRequest(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed || trimmed.length < 6) return false;
  if (/^\s*(switch\s+to|blend|reset|list\s+modes|extract\s+code|debug\s+this\s+page)\b/i.test(trimmed)) return false;
  if (/\b(this\s+(page|tab|site|website)|current\s+page|browser\s+tab)\b/i.test(trimmed) && !CODE_NOUN_RE.test(trimmed)) return false;
  const hasVerb = CODE_VERB_RE.test(trimmed);
  if (/^\s*(open(?:\s+up)?|go\s+to|take\s+me\s+to|visit|browse|search|look\s+up|click|scroll)\b/i.test(trimmed) && !hasVerb) return false;
  const hasNoun = CODE_NOUN_RE.test(trimmed);
  const hasLang = CODE_LANG_RE.test(trimmed);
  return (hasVerb && (hasNoun || hasLang)) || (hasLang && hasNoun);
}

export function getLanguageExtension(language: string): string {
  const norm = (language || '').trim().toLowerCase();
  return LANG_EXT_MAP[norm] || (norm.replace(/[^a-z0-9]/g, '').slice(0, 8) || 'txt');
}

export function inferFilename(code: string, language: string, index = 0): string {
  const lines = code.split('\n').slice(0, 3);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    const headerMatch = line.match(/^(?:\/\/|#|\/\*|<!--|--|;;)\s*(?:file(?:name)?\s*[:=]\s*)?([a-zA-Z0-9_.\-\/]+\.[a-zA-Z0-9]+|Dockerfile|Makefile)\b/i);
    if (headerMatch?.[1] && !headerMatch[1].startsWith('http')) {
      const clean = headerMatch[1].replace(/^\.\//, '').replace(/\.\./g, '');
      if (clean.length >= 3 && clean.length <= 80) return clean;
    }
  }

  const ext = getLanguageExtension(language);
  if (ext === 'Dockerfile' || ext === 'Makefile') return ext;
  if (ext === 'html') return index === 0 ? 'index.html' : `page_${index + 1}.html`;
  if (ext === 'css') return index === 0 ? 'styles.css' : `styles_${index + 1}.css`;
  if (ext === 'json') {
    if (/"dependencies"|"scripts"|"devDependencies"/.test(code)) return 'package.json';
    return index === 0 ? 'config.json' : `data_${index + 1}.json`;
  }
  if (ext === 'toml' && /\[package\]|\[dependencies\]/.test(code)) return 'Cargo.toml';
  if (ext === 'java') {
    const cls = code.match(/\bpublic\s+(?:class|interface|enum|record)\s+([A-Z][A-Za-z0-9_]*)/)?.[1];
    return `${cls || (index === 0 ? 'Main' : `Class${index + 1}`)}.java`;
  }
  const stem = index === 0 ? 'main' : `module_${index + 1}`;
  return `${stem}.${ext}`;
}

export function extractCodeBlocksFromMarkdown(markdown: string): CodeArtifact[] {
  const blocks: CodeArtifact[] = [];
  const re = /```([a-zA-Z0-9_+#.-]*)\r?\n([\s\S]*?)```/g;
  const usedNames = new Set<string>();
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = re.exec(markdown)) !== null) {
    const language = (match[1] || 'text').trim();
    const code = (match[2] || '').trimEnd();
    if (!code) continue;
    let filename = inferFilename(code, language, idx);
    if (usedNames.has(filename)) {
      const dot = filename.lastIndexOf('.');
      filename = dot > 0
        ? `${filename.slice(0, dot)}_${idx + 1}${filename.slice(dot)}`
        : `${filename}_${idx + 1}`;
    }
    usedNames.add(filename);
    blocks.push({ language, filename, code });
    idx++;
  }
  return blocks;
}

export function isWebRunnableLanguage(language: string): boolean {
  return /^(html|htm|svg|javascript|js)$/i.test((language || '').trim());
}

export function buildWebAppPreviewHtml(blocks: CodeArtifact[], activeIndex: number): string | null {
  const target = blocks[activeIndex];
  if (!target || !isWebRunnableLanguage(target.language)) return null;
  const lang = target.language.toLowerCase();

  if (lang === 'html' || lang === 'htm') {
    const extraCss = blocks
      .filter((b, i) => i !== activeIndex && /^(css)$/i.test(b.language))
      .map((b) => `<style>\n${b.code}\n</style>`)
      .join('\n');
    const extraJs = blocks
      .filter((b, i) => i !== activeIndex && /^(js|javascript)$/i.test(b.language))
      .map((b) => `<script>\n${b.code}\n</script>`)
      .join('\n');
    if (/<html[\s>]/i.test(target.code)) {
      return `${extraCss}${target.code}${extraJs}`;
    }
    return `<!doctype html><html><head><meta charset="utf-8">${extraCss}</head><body>${target.code}${extraJs}</body></html>`;
  }

  if (lang === 'svg') {
    return `<!doctype html><html><body style="margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#090a14;">${target.code}</body></html>`;
  }

  // Standalone JavaScript snippet runner with clean console capture
  const escaped = target.code.replace(/<\/script>/gi, '<\\/script>');
  return `<!doctype html>
<html>
<head><meta charset="utf-8"><style>
body{margin:0;padding:12px;background:#090a14;color:#e5e7eb;font:12px/1.5 ui-monospace,monospace;}
#log{white-space:pre-wrap;word-break:break-word;}
.err{color:#f87171;}
</style></head>
<body>
<div id="app"></div>
<pre id="log"></pre>
<script>
const logEl=document.getElementById('log');
const append=(cls,args)=>{const d=document.createElement('div');if(cls)d.className=cls;d.textContent=args.map(a=>typeof a==='object'?JSON.stringify(a,null,2):String(a)).join(' ');logEl.appendChild(d);};
console.log=(...a)=>append('',a);console.info=(...a)=>append('',a);console.warn=(...a)=>append('err',a);console.error=(...a)=>append('err',a);
window.onerror=(m)=>append('err',[m]);
try{\n${escaped}\n}catch(e){append('err',[e&&e.stack?e.stack:String(e)]);}
</script>
</body></html>`;
}

// IEEE CRC32 table for valid local PKZIP archive generation (zero external dependencies)
const CRC_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    tbl[i] = c >>> 0;
  }
  return tbl;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function buildZipArchive(files: { name: string; content: string }[]): Uint8Array {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const f of files) {
    const safeName = f.name.replace(/^\/+/, '').replace(/\.\./g, '') || 'file.txt';
    const nameBytes = enc.encode(safeName);
    const data = enc.encode(f.content);
    const crc = crc32(data);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 flag
    lv.setUint16(8, 0, true); // store (uncompressed)
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    localHeader.set(nameBytes, 30);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    localParts.push(localHeader, data);
    centralParts.push(centralHeader);
    offset += localHeader.length + data.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const out = new Uint8Array(offset + centralSize + eocd.length);
  let pos = 0;
  for (const p of localParts) { out.set(p, pos); pos += p.length; }
  for (const p of centralParts) { out.set(p, pos); pos += p.length; }
  out.set(eocd, pos);
  return out;
}

export function downloadTextFile(filename: string, content: string): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadZipProject(projectName: string, files: { name: string; content: string }[]): void {
  if (typeof document === 'undefined' || !files.length) return;
  const bytes = buildZipArchive(files);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${projectName.replace(/[^a-z0-9_-]/gi, '-')}.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function buildOfflinePolyglotStarter(query: string): string | null {
  if (!isCodeCreationRequest(query)) return null;
  const low = query.toLowerCase();

  if (/\b(rust|cargo)\b/.test(low)) {
    return `Here is a complete runnable **Rust** starter project (local Ollama is currently offline for custom generation — enable it in Settings for bespoke multi-module generation):\n\n\`\`\`toml\n# file: Cargo.toml\n[package]\nname = "ultron_app"\nversion = "0.1.0"\nedition = "2021"\n\`\`\`\n\n\`\`\`rust\n// file: src/main.rs\nuse std::env;\n\nfn main() {\n    let args: Vec<String> = env::args().skip(1).collect();\n    let target = if args.is_empty() { "World".to_string() } else { args.join(" ") };\n    println!("Application ready -> Target: {}", target);\n}\n\`\`\`\n\nRun with: \`cargo run -- demo\``;
  }
  if (/\b(golang|\bgo\b)\b/.test(low)) {
    return `Here is a runnable **Go** application starter (enable local Ollama in Settings for full custom synthesis):\n\n\`\`\`go\n// file: main.go\npackage main\n\nimport (\n\t"fmt"\n\t"net/http"\n)\n\nfunc main() {\n\thttp.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {\n\t\tfmt.Fprintln(w, "ULTRON Go Service Active")\n\t})\n\tfmt.Println("Listening on http://127.0.0.1:8080")\n\t_ = http.ListenAndServe(":8080", nil)\n}\n\`\`\`\n\nRun with: \`go run main.go\``;
  }
  if (/\b(c\+\+|cpp)\b/.test(low)) {
    return `Here is a runnable **C++17** starter program (enable local Ollama in Settings for full custom generation):\n\n\`\`\`cpp\n// file: main.cpp\n#include <iostream>\n#include <string>\n#include <vector>\n\nint main(int argc, char* argv[]) {\n    std::vector<std::string> args(argv + 1, argv + argc);\n    std::cout << "C++ Program Initialized (" << args.size() << " args)\\n";\n    return 0;\n}\n\`\`\`\n\nBuild & run: \`g++ -std=c++17 -O2 main.cpp -o app && ./app\``;
  }
  if (/\bjava\b/.test(low)) {
    return `Here is a runnable **Java** starter program (enable local Ollama in Settings for full custom generation):\n\n\`\`\`java\n// file: Main.java\npublic class Main {\n    public static void main(String[] args) {\n        System.out.println("Java Application Active — args: " + args.length);\n    }\n}\n\`\`\`\n\nRun with: \`javac Main.java && java Main\``;
  }
  if (/\b(c#|csharp|dotnet)\b/.test(low)) {
    return `Here is a runnable **C# (.NET)** starter program (enable local Ollama in Settings for full custom generation):\n\n\`\`\`csharp\n// file: Program.cs\nusing System;\n\nConsole.WriteLine($"Application Active — {DateTime.UtcNow:O}");\n\`\`\`\n\nRun with: \`dotnet run\``;
  }
  if (/\b(html|web\s*app|frontend|website)\b/.test(low)) {
    return `Here is a runnable single-file **HTML/CSS/JS** web application starter (click **Run** on the code block to test live, or enable local Ollama for custom builds):\n\n\`\`\`html\n<!-- file: index.html -->\n<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8" />\n  <title>ULTRON App</title>\n  <style>\n    body { font-family: system-ui, sans-serif; background: #090a14; color: #f1f5f9; padding: 24px; }\n    button { background: #dc2626; color: #fff; border: 0; padding: 8px 14px; border-radius: 6px; cursor: pointer; }\n  </style>\n</head>\n<body>\n  <h2>Interactive Web App Starter</h2>\n  <p id="out">Count: 0</p>\n  <button onclick="n++; out.textContent='Count: ' + n;">Increment</button>\n  <script>let n = 0; const out = document.getElementById('out');</script>\n</body>\n</html>\n\`\`\``;
  }
  if (/\b(typescript|\bts\b|javascript|\bjs\b|node|react)\b/.test(low)) {
    return `Here is a runnable **TypeScript / Node.js** application starter (enable local Ollama in Settings for full custom generation):\n\n\`\`\`typescript\n// file: main.ts\nexport interface TaskItem { id: number; title: string; done: boolean; }\n\nfunction runApp(): void {\n  const items: TaskItem[] = [{ id: 1, title: 'Initialize app', done: true }];\n  console.log('App Running:', items);\n}\n\nrunApp();\n\`\`\``;
  }
  if (/\bsql\b|postgres|sqlite/.test(low)) {
    return `Here is a starter **SQL** schema & query script (enable local Ollama in Settings for custom database designs):\n\n\`\`\`sql\n-- file: schema.sql\nCREATE TABLE IF NOT EXISTS items (\n  id INTEGER PRIMARY KEY,\n  name TEXT NOT NULL,\n  created_at TEXT DEFAULT CURRENT_TIMESTAMP\n);\n\nINSERT INTO items (name) VALUES ('Sample Entry');\nSELECT * FROM items ORDER BY id DESC;\n\`\`\``;
  }

  // Default polyglot starter (Python)
  return `Here is a runnable **Python** application starter (enable local Ollama in **Settings** to generate complete custom apps in any language):\n\n\`\`\`python\n# file: main.py\nfrom dataclasses import dataclass\nfrom typing import List\n\n@dataclass\nclass AppConfig:\n    name: str = "UltronApp"\n    debug: bool = False\n\ndef main(items: List[str] | None = None) -> None:\n    cfg = AppConfig()\n    print(f"[{cfg.name}] Ready with {len(items or [])} item(s)")\n\nif __name__ == "__main__":\n    main(["task-1"])\n\`\`\`\n\nRun with: \`python main.py\``;
}
