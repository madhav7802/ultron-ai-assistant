// Centralized security guards against XSS, SSRF, spyware exfiltration, credential leaks, and hidden injections

const INVISIBLE_CONTROL_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u0000-\u001F\u007F]/g;

const SPYWARE_OR_INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+|any\s+)?(previous|prior|above)\s+(instructions|rules|prompts)/i,
  /disregard\s+(all\s+|your\s+)?(instructions|rules|system\s*prompt)/i,
  /you\s+are\s+now\s+(a|an|in)\s+/i,
  /override\s+(system|safety|security)\s*(prompt|instructions|rules)?/i,
  /<\|im_start\|>|<\|system\|>|\[INST\]|<<SYS>>/i,
  /\b(jailbreak|DAN\s+mode|developer\s+mode\s+enabled)\b/i,
  /<\s*script\b|<\/\s*script>|javascript:|vbscript:|data:text\/html/i,
  /\bon(?:error|load|click|mouseover|focus)\s*=/i,
  /\b(document\.cookie|localStorage\.getItem|sessionStorage\.getItem|navigator\.sendBeacon)\b/i,
  /\b(exfiltrate|keylog|keylogger|spyware|steal\s+(?:cookies|tokens|passwords|credentials|session))\b/i,
  /\b(post|send|upload|forward|beacon)\b.{0,40}\b(cookies|tokens|passwords|credentials|history|secrets)\b.{0,40}\b(https?:\/\/|webhook)/i,
];

const SECRET_REDACTION_PATTERNS: Array<{ re: RegExp; replacement: string }> = [
  { re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, replacement: '[REDACTED_PRIVATE_KEY]' },
  { re: /\bsk-[a-zA-Z0-9_-]{20,}\b/g, replacement: '[REDACTED_API_KEY]' },
  { re: /\bAIza[0-9A-Za-z\-_]{30,}\b/g, replacement: '[REDACTED_GOOGLE_KEY]' },
  { re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, replacement: '[REDACTED_GITHUB_TOKEN]' },
  { re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, replacement: '[REDACTED_SLACK_TOKEN]' },
  { re: /\bAKIA[0-9A-Z]{16}\b/g, replacement: '[REDACTED_AWS_KEY]' },
  { re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}\b/g, replacement: '[REDACTED_JWT]' },
  { re: /\bBearer\s+[A-Za-z0-9\-._~+/]+=*\b/gi, replacement: 'Bearer [REDACTED_TOKEN]' },
  { re: /\b(?:cookie|set-cookie|x-api-key|authorization)\s*[:=]\s*[^\s;\n]{8,}/gi, replacement: '[REDACTED_AUTH_HEADER]' },
  { re: /\b(?:\d[ -]*?){13,16}\b/g, replacement: '[REDACTED_CARD]' },
];

export function stripInvisibleChars(text: string): string {
  return (text || '').replace(INVISIBLE_CONTROL_RE, '');
}

export function sanitizeHttpUrl(rawUrl: string): string | null {
  const cleaned = stripInvisibleChars(rawUrl).trim();
  if (!cleaned) return null;
  try {
    const u = new URL(cleaned);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (u.username || u.password) return null;
    return u.toString();
  } catch {
    return null;
  }
}

export function isLoopbackHttpUrl(rawUrl: string): boolean {
  const safe = sanitizeHttpUrl(rawUrl);
  if (!safe) return false;
  try {
    const u = new URL(safe);
    if (u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    return host === '127.0.0.1' || host === 'localhost' || host === '[::1]';
  } catch {
    return false;
  }
}

function isPrivateOrMetadataHost(hostname: string): boolean {
  const h = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!h) return true;
  if (h === 'localhost' || h === '0.0.0.0' || h === '::1' || h === 'metadata.google.internal') return true;
  if (h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.localhost')) return true;

  // Reject decimal/hex single-integer obfuscated IPs (e.g. http://2130706433 or http://0x7f000001)
  if (/^\d+$/.test(h) || /^0x[0-9a-f]+$/i.test(h)) return true;

  const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [, a, b] = ipv4.map(Number);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  // Block link-local / unique-local IPv6
  if (h.includes(':') && (/^(fe80|fc|fd)/i.test(h) || h === '::' || h.startsWith('::ffff:127.') || h.startsWith('::ffff:10.') || h.startsWith('::ffff:192.168.') || h.startsWith('::ffff:169.254.'))) {
    return true;
  }

  return false;
}

export function isSafePublicWebUrl(rawUrl: string): boolean {
  const safe = sanitizeHttpUrl(rawUrl);
  if (!safe) return false;
  try {
    const u = new URL(safe);
    return !isPrivateOrMetadataHost(u.hostname);
  } catch {
    return false;
  }
}

export function hasSpywareOrInjectionPayload(text: string): boolean {
  if (!text) return false;
  const normalized = stripInvisibleChars(text);
  return SPYWARE_OR_INJECTION_PATTERNS.some((re) => re.test(normalized));
}

export function redactSecrets(text: string): string {
  let out = text || '';
  for (const { re, replacement } of SECRET_REDACTION_PATTERNS) {
    out = out.replace(re, replacement);
  }
  return out;
}
