import { useState, useEffect } from 'react';
import { ShieldAlert, Pause, Play, SearchCheck, Flag, X, HelpCircle, Lock, Volume2, Square } from 'lucide-react';
import type { CoachScope, CoachSettings, CoachSnapshot, CoachSuggestion } from '../types/ultron';
import {
  getCoachSettings,
  saveCoachSettings,
  requestCurrentTabCoachSnapshot,
  analyzeForCoaching,
  reportBadSuggestion,
} from '../services/coachService';
import { speakText, stopSpeech } from '../services/speechService';

interface UltronCoachPanelProps {
  onClose?: () => void;
  onStatusChange?: (enabled: boolean) => void;
}

export default function UltronCoachPanel({ onClose, onStatusChange }: UltronCoachPanelProps) {
  const [settings, setSettings] = useState<CoachSettings>({ enabled: false, scope: 'current_tab' });
  const [suggestions, setSuggestions] = useState<CoachSuggestion[]>([]);
  const [scanning, setScanning] = useState(false);
  const [statusNote, setStatusNote] = useState('');
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  const handleTalk = (s: CoachSuggestion) => {
    if (speakingId === s.id) {
      stopSpeech();
      setSpeakingId(null);
      return;
    }
    const summary = `${s.headline}. ${s.evidence} ${s.whyItMatters} ${s.nextStep}`;
    const res = speakText(summary, {
      onStart: () => setSpeakingId(s.id),
      onEnd: () => setSpeakingId((cur) => (cur === s.id ? null : cur)),
    });
    if (!res.spoken) {
      setStatusNote(res.reason === 'muted' ? 'Speech is muted. Unmute in the bottom bar to hear suggestions.' : 'Sensitive text was omitted from speech.');
    }
  };

  useEffect(() => {
    getCoachSettings().then((s) => {
      setSettings(s);
      onStatusChange?.(s.enabled);
    });
  }, []);

  const runCoachCheck = async (scopeOverride?: CoachScope, useAi = true) => {
    setScanning(true);
    setStatusNote('');
    try {
      const scope = scopeOverride ?? settings.scope;
      const snap: CoachSnapshot | null = await requestCurrentTabCoachSnapshot(scope);
      if (!snap || (!snap.selectedText && !snap.visibleText && !snap.links.length)) {
        setStatusNote(scope === 'selection'
          ? 'No text selected on the current tab. Highlight text on the page and click Check.'
          : 'Unable to read this page (protected browser page or sensitive auth/payment URL skipped).');
        setSuggestions([]);
      } else {
        const found = await analyzeForCoaching(snap, useAi);
        setSuggestions(found);
        if (found.length === 0) setStatusNote('No significant risks, overlooked warnings, or contradictions noticed here.');
      }
    } catch {
      setStatusNote('Check could not complete on this tab.');
    } finally {
      setScanning(false);
    }
  };

  const toggleEnabled = async () => {
    const next = await saveCoachSettings({ enabled: !settings.enabled });
    setSettings(next);
    onStatusChange?.(next.enabled);
    if (next.enabled) {
      await runCoachCheck(next.scope, true);
    } else {
      setSuggestions([]);
      setStatusNote('Browser coach paused.');
    }
  };

  const changeScope = async (scope: CoachScope) => {
    const next = await saveCoachSettings({ scope });
    setSettings(next);
    if (next.enabled) await runCoachCheck(scope, true);
  };

  const handleDismiss = (id: string) => {
    setSuggestions((prev) => prev.filter((s) => s.id !== id));
  };

  const handleReport = async (item: CoachSuggestion) => {
    await reportBadSuggestion(item);
    setSuggestions((prev) => prev.filter((s) => s.id !== item.id));
    setStatusNote('Feedback saved — this pattern will be suppressed.');
  };

  return (
    <div className="px-3.5 py-2.5 bg-[#0a0a18] border-t border-[oklch(0.60_0.24_25/0.25)] text-[9.5px] space-y-2 select-none max-h-[285px] overflow-y-auto chat-scroll">
      <div className="flex items-center justify-between text-white">
        <span className="font-heading text-[9px] font-bold tracking-wider text-[oklch(0.75_0.20_60)] flex items-center gap-1.5">
          <ShieldAlert className="w-3.5 h-3.5 text-[oklch(0.75_0.20_60)]" />
          REAL-TIME BROWSER COACH
        </span>
        <div className="flex items-center gap-1.5">
          <button
            onClick={toggleEnabled}
            className={`flex items-center gap-1 px-2 py-0.5 rounded text-[8px] font-semibold cursor-pointer transition-colors ${
              settings.enabled
                ? 'bg-[oklch(0.55_0.15_150/0.25)] text-[oklch(0.70_0.18_150)] border border-[oklch(0.55_0.15_150/0.5)]'
                : 'bg-[#161730] text-[oklch(0.70_0.02_260)] border border-[oklch(0.60_0.24_25/0.2)]'
            }`}
          >
            {settings.enabled ? <><Pause className="w-2.5 h-2.5" /> Pause</> : <><Play className="w-2.5 h-2.5" /> Enable</>}
          </button>
          {onClose && (
            <button onClick={onClose} className="text-[10px] text-[oklch(0.55_0.02_260)] hover:text-white cursor-pointer">
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Transparent Permission & Scope Controls */}
      <div className="bg-[#101124] p-2 rounded-lg border border-[oklch(0.60_0.24_25/0.15)] space-y-1.5">
        <div className="flex items-start gap-1.5 text-[8px] text-[oklch(0.65_0.02_260)] leading-snug">
          <Lock className="w-3 h-3 text-[oklch(0.65_0.20_160)] flex-shrink-0 mt-0.5" />
          <span>
            Reads <strong>only the current tab or text you select</strong> while enabled. Passwords, payment fields, and unrelated tabs are never read. Never submits forms or changes settings without your confirmation.
          </span>
        </div>

        <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-[oklch(0.60_0.24_25/0.1)]">
          <div className="flex items-center gap-1">
            <button
              onClick={() => changeScope('selection')}
              className={`px-2 py-0.5 rounded text-[8px] cursor-pointer ${
                settings.scope === 'selection'
                  ? 'bg-[oklch(0.60_0.24_25/0.3)] text-white border border-[oklch(0.60_0.24_25/0.5)]'
                  : 'bg-[#0a0a18] text-[oklch(0.55_0.02_260)] hover:text-white'
              }`}
            >
              Selected Text
            </button>
            <button
              onClick={() => changeScope('current_tab')}
              className={`px-2 py-0.5 rounded text-[8px] cursor-pointer ${
                settings.scope === 'current_tab'
                  ? 'bg-[oklch(0.60_0.24_25/0.3)] text-white border border-[oklch(0.60_0.24_25/0.5)]'
                  : 'bg-[#0a0a18] text-[oklch(0.55_0.02_260)] hover:text-white'
              }`}
            >
              Current Tab
            </button>
          </div>

          <button
            onClick={() => runCoachCheck(settings.scope, true)}
            disabled={!settings.enabled || scanning}
            className="flex items-center gap-1 px-2 py-0.5 rounded bg-[oklch(0.60_0.24_25)] hover:bg-[oklch(0.65_0.26_25)] text-white text-[8px] font-medium disabled:opacity-40 cursor-pointer"
          >
            <SearchCheck className="w-2.5 h-2.5" />
            {scanning ? 'Checking...' : 'Check Now'}
          </button>
        </div>
      </div>

      {/* Interventions */}
      {suggestions.map((s) => (
        <div key={s.id} className="bg-[#141122] p-2.5 rounded-lg border border-[oklch(0.75_0.20_60/0.45)] space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[9px] font-semibold text-white">
              {s.uncertain ? <HelpCircle className="w-3 h-3 text-[oklch(0.75_0.20_60)] flex-shrink-0" /> : <ShieldAlert className="w-3 h-3 text-[oklch(0.65_0.26_25)] flex-shrink-0" />}
              <span>{s.headline}</span>
            </div>
            <button onClick={() => handleDismiss(s.id)} className="text-[oklch(0.50_0.02_260)] hover:text-white cursor-pointer" title="Dismiss">
              <X className="w-3 h-3" />
            </button>
          </div>
          <p className="text-[8.5px] text-[oklch(0.78_0.01_20)]"><strong>Evidence:</strong> {s.evidence}</p>
          <p className="text-[8.5px] text-[oklch(0.70_0.02_260)]"><strong>Why it matters:</strong> {s.whyItMatters}</p>
          <p className="text-[8.5px] text-[oklch(0.75_0.18_160)]"><strong>Next step:</strong> {s.nextStep}</p>
          {s.requiresConfirmation && (
            <p className="text-[8px] text-[oklch(0.75_0.20_60)] italic">
              I will not click "{s.requiresConfirmation}" or submit anything without your confirmation.
            </p>
          )}
          <div className="flex items-center justify-between pt-1 border-t border-[oklch(0.60_0.24_25/0.12)] text-[8px]">
            <div className="flex items-center gap-2">
              <button
                onClick={() => handleTalk(s)}
                className="flex items-center gap-1 text-[oklch(0.75_0.18_160)] hover:text-white cursor-pointer font-semibold"
              >
                {speakingId === s.id ? <><Square className="w-2 h-2 fill-current" /> Stop</> : <><Volume2 className="w-2.5 h-2.5" /> Talk</>}
              </button>
              <button onClick={() => handleDismiss(s.id)} className="text-[oklch(0.65_0.02_260)] hover:text-white cursor-pointer">Dismiss</button>
              <button onClick={toggleEnabled} className="text-[oklch(0.65_0.02_260)] hover:text-white cursor-pointer">Pause Coach</button>
            </div>
            <button onClick={() => handleReport(s)} className="flex items-center gap-1 text-[oklch(0.65_0.26_25)] hover:underline cursor-pointer">
              <Flag className="w-2.5 h-2.5" /> Report bad suggestion
            </button>
          </div>
        </div>
      ))}

      {statusNote && (
        <p className="text-[8px] text-[oklch(0.60_0.02_260)] italic">{statusNote}</p>
      )}
    </div>
  );
}
