import { useState } from 'react';
import { Loader2, Sparkles, X } from 'lucide-react';
import { api } from '../lib/api';

export type SmartCommandAction =
  | 'generate_scene'
  | 'create_character'
  | 'generate_drawing'
  | 'create_episode'
  | 'generate_video'
  | 'edit_scene'
  | 'open_story'
  | 'open_media'
  | 'open_video_engine'
  | 'clarify';

interface SmartCommandBarProps {
  open: boolean;
  onClose: () => void;
  onDispatch: (result: {
    action: SmartCommandAction;
    exactPrompt: string;
    language: 'ar' | 'ar-TN' | 'fr' | 'en' | 'other';
  }) => void;
}

const QUICK_EXAMPLES = [
  'Generate Scene',
  'اعمل مشهد',
  'نحب نعمل فيديو',
  'Créer un personnage',
];

export function SmartCommandBar({ open, onClose, onDispatch }: SmartCommandBarProps) {
  const [command, setCommand] = useState('');
  const [loading, setLoading] = useState(false);
  const [clarification, setClarification] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function handleSubmit() {
    const trimmed = command.trim();
    if (!trimmed) {
      setError('Write what you want to do in Arabic, Tunisian Arabic, French, or English.');
      return;
    }
    setLoading(true);
    setError(null);
    setClarification(null);
    try {
      const res = await api.interpretCommand(trimmed);
      if (res.action === 'clarify') {
        setClarification(
          res.clarificationQuestion ||
            'Could you clarify which studio tool you want to open (Scene, Character, Drawing, Episode, or Video)?',
        );
        return;
      }
      onDispatch({
        action: res.action,
        exactPrompt: res.exactPrompt || trimmed,
        language: res.language,
      });
      setCommand('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to route your command right now.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/75 p-4 pt-20 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Studio Quick Command"
    >
      <div className="w-full max-w-xl rounded-2xl border border-white/[0.12] bg-[#11131C] p-5 shadow-2xl">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#A78BFA]" />
            <h2 className="font-display text-sm font-semibold text-white">Quick Command</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick command"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#9CA3BD] hover:bg-white/[0.08] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-1.5 text-xs text-[#8E96B2]">
          Type in English, العربية, تونسي (Derja), or Français. Opens the right workspace without changing saved data.
        </p>

        <div className="mt-4 space-y-3">
          <textarea
            dir="auto"
            autoFocus
            rows={3}
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void handleSubmit();
              }
            }}
            placeholder="Describe what you want to open or create..."
            className="w-full rounded-xl border border-white/[0.12] bg-[#0B0D15] px-4 py-3 text-sm text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
          />

          <div className="flex flex-wrap gap-2">
            {QUICK_EXAMPLES.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => {
                  setCommand(ex);
                  setClarification(null);
                  setError(null);
                }}
                className="rounded-lg border border-white/[0.1] bg-[#0B0D15] px-2.5 py-1 text-[11px] text-[#C7CDE6] hover:border-[#7C3AED]/60 hover:text-white"
              >
                {ex}
              </button>
            ))}
          </div>

          {clarification && (
            <div className="rounded-lg border border-[#3B82F6]/35 bg-[#101627] px-3.5 py-2.5 text-xs text-[#BFDBFE]">
              {clarification}
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-white/[0.12] px-3.5 py-2 text-xs font-medium text-[#C7CDE6] hover:bg-white/[0.06]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-medium text-white hover:bg-[#6D28D9] disabled:opacity-60"
            >
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              Open Workspace
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
