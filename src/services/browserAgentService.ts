import type {
  BrowserAgentAction,
  BrowserAgentStepLog,
  BrowserAgentTaskResult,
} from '../types/ultron';
import {
  isBrowserAutomationRequest,
  detectEarlyNavCommand,
  detectRiskyAction,
  planNextBrowserStep,
  tryDeterministicStep,
} from './browserAgentPlanner';
import { containsSensitiveData } from './memoryService';
import { sanitizeHttpUrl } from './securityService';

export {
  isBrowserAutomationRequest,
  detectEarlyNavCommand,
  detectRiskyAction,
  planNextBrowserStep,
  tryDeterministicStep,
};

export function stopBrowserAgent(): void {
  if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
    chrome.runtime.sendMessage({ type: 'ULTRON_AGENT_STOP' }).catch(() => {});
  }
}

export async function executeEarlyAction(action: BrowserAgentAction): Promise<boolean> {
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return false;
  try {
    const res = await chrome.runtime.sendMessage({ type: 'ULTRON_AGENT_ACT', action }) as { ok?: boolean } | undefined;
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

export async function runBrowserAgent(
  goal: string,
  options?: {
    onStep?: (step: BrowserAgentStepLog) => void;
    approvedActionKey?: string;
    confirmedAction?: BrowserAgentAction;
    maxSteps?: number;
    preOpenedUrl?: string;
    preOpenedBlocked?: boolean;
  },
): Promise<BrowserAgentTaskResult> {
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
    if (options?.preOpenedUrl) {
      const targetUrl = sanitizeHttpUrl(options.preOpenedUrl);
      if (targetUrl) {
        if (options.preOpenedBlocked) {
          return {
            ok: false,
            summary: `Browser popup blocker stopped automatic opening of [${targetUrl}](${targetUrl}) — allow popups for this page or load the Chrome extension to open tabs directly.`,
            steps: [],
            finalUrl: targetUrl,
            finalTitle: targetUrl,
          };
        }
        return {
          ok: true,
          summary: `Opened [${targetUrl}](${targetUrl}) in a new browser tab.`,
          steps: [{
            step: 1,
            action: 'open_url',
            target: targetUrl,
            result: `Opened ${targetUrl}`,
            url: targetUrl,
            ok: true,
            timestamp: Date.now(),
          }],
          finalUrl: targetUrl,
          finalTitle: targetUrl,
        };
      }
    }

    const fallbackUrlAction = typeof window !== 'undefined'
      ? tryDeterministicStep(goal, {
          tabId: 0,
          url: window.location.href,
          title: typeof document !== 'undefined' ? document.title : '',
          scrollY: 0,
          maxScrollY: 0,
          textExcerpt: '',
          elements: [],
          openTabs: [],
        }, [])
      : null;

    if (fallbackUrlAction && (fallbackUrlAction.type === 'open_url' || (fallbackUrlAction.type === 'new_tab' && fallbackUrlAction.url))) {
      const targetUrl = sanitizeHttpUrl(fallbackUrlAction.url || '');
      if (targetUrl) {
        const openedWin = window.open(targetUrl, '_blank', 'noopener,noreferrer');
        if (!openedWin) {
          return {
            ok: false,
            summary: `Popup blocker prevented opening [${targetUrl}](${targetUrl}) automatically from the web portal — allow popups or use the ULTRON Chrome extension to open websites directly.`,
            steps: [],
            finalUrl: targetUrl,
            finalTitle: targetUrl,
          };
        }
        return {
          ok: true,
          summary: `Opened [${targetUrl}](${targetUrl}) in a new browser tab.`,
          steps: [{
            step: 1,
            action: 'open_url',
            target: targetUrl,
            result: `Opened ${targetUrl}`,
            url: targetUrl,
            ok: true,
            timestamp: Date.now(),
          }],
          finalUrl: targetUrl,
          finalTitle: targetUrl,
        };
      }
    }

    return {
      ok: false,
      summary: 'Browser app automation needs the ULTRON Chrome extension active so it can inspect and interact with browser tabs.',
      steps: [],
    };
  }

  if (containsSensitiveData(goal)) {
    return {
      ok: false,
      summary: 'Blocked automated execution because sensitive credentials/PII were detected in the instruction.',
      steps: [],
    };
  }

  let deliveredCount = 0;
  const listener = (msg: any) => {
    if (msg?.type === 'ULTRON_AGENT_PROGRESS' && Array.isArray(msg.steps)) {
      while (deliveredCount < msg.steps.length) {
        const s = msg.steps[deliveredCount] as BrowserAgentStepLog;
        deliveredCount++;
        options?.onStep?.(s);
      }
    }
  };

  chrome.runtime.onMessage?.addListener(listener);
  try {
    const res = await chrome.runtime.sendMessage({
      type: 'ULTRON_AGENT_RUN',
      goal,
      approvedActionKey: options?.approvedActionKey,
      confirmedAction: options?.confirmedAction,
      maxSteps: options?.maxSteps ?? 14,
    }) as BrowserAgentTaskResult | undefined;

    if (!res) {
      return {
        ok: false,
        summary: 'Background browser worker did not return a response — reload the extension and try again.',
        steps: [],
      };
    }
    return res;
  } catch (err) {
    return {
      ok: false,
      summary: err instanceof Error ? err.message : 'Unable to reach background browser agent.',
      steps: [],
    };
  } finally {
    chrome.runtime.onMessage?.removeListener(listener);
  }
}
