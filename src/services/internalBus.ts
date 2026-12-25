// Isolated extension-internal event bus so host web pages cannot spoof window CustomEvents

const _bus = new EventTarget();
let _pendingOverlayPrompt: { prompt: string; speakReply: boolean } | null = null;
let _pendingScreenRemark: any = null;

export function emitUltronEvent<T = unknown>(name: string, detail?: T): void {
  _bus.dispatchEvent(new CustomEvent(name, { detail }));
}

export function onUltronEvent<T = unknown>(name: string, handler: (detail: T) => void): () => void {
  const wrapped = (e: Event) => handler((e as CustomEvent<T>).detail);
  _bus.addEventListener(name, wrapped);
  return () => _bus.removeEventListener(name, wrapped);
}

export function setPendingOverlayPrompt(prompt: string, speakReply = false): void {
  _pendingOverlayPrompt = { prompt, speakReply };
}

export function consumePendingOverlayPrompt(): { prompt: string; speakReply: boolean } | null {
  const cur = _pendingOverlayPrompt;
  _pendingOverlayPrompt = null;
  return cur;
}

export function setPendingScreenRemark<T>(remark: T): void {
  _pendingScreenRemark = remark;
}

export function consumePendingScreenRemark<T>(): T | null {
  const cur = _pendingScreenRemark as T | null;
  _pendingScreenRemark = null;
  return cur;
}
