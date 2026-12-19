import { AlertCircle, CheckCircle2, Clock, Loader2 } from 'lucide-react';
import type { VideoRenderStatus } from '../types';

interface RenderStatusBadgeProps {
  status: VideoRenderStatus;
  provider?: string | null;
  fallbackUsed?: boolean;
}

export function normalizeLegacyRenderStatus(
  raw?: string | null,
): VideoRenderStatus | null {
  if (!raw) return null;
  const s = raw.toLowerCase();
  if (s === 'waiting' || s === 'queued') return 'waiting';
  if (s === 'rendering' || s === 'processing' || s === 'in_progress' || s === 'running' || s === 'dreaming')
    return 'rendering';
  if (s === 'completed' || s === 'complete' || s === 'succeeded') return 'completed';
  if (s === 'failed' || s === 'error' || s === 'canceled' || s === 'cancelled') return 'failed';
  return null;
}

export function providerDisplayName(provider?: string | null): string {
  switch (provider) {
    case 'magichour':
      return 'Magic Hour';
    case 'fal':
      return 'fal.ai';
    case 'runway':
      return 'Runway';
    case 'luma':
      return 'Luma';
    case 'replicate':
      return 'Replicate';
    case 'upload':
      return 'Uploaded File';
    case 'external':
    case 'manual':
      return 'External URL';
    case 'studio':
      return 'Drawing Studio';
    default:
      return provider || 'Video Engine';
  }
}

export function RenderStatusBadge({
  status,
  provider,
  fallbackUsed = false,
}: RenderStatusBadgeProps) {
  const styles: Record<VideoRenderStatus, { label: string; className: string; icon: typeof Clock }> = {
    waiting: {
      label: 'Waiting',
      className: 'border-amber-500/35 bg-amber-500/15 text-amber-200',
      icon: Clock,
    },
    rendering: {
      label: 'Rendering',
      className: 'border-[#3B82F6]/40 bg-[#3B82F6]/15 text-[#BFDBFE]',
      icon: Loader2,
    },
    completed: {
      label: 'Completed',
      className: 'border-emerald-500/35 bg-emerald-500/15 text-emerald-200',
      icon: CheckCircle2,
    },
    failed: {
      label: 'Failed',
      className: 'border-red-500/35 bg-red-500/15 text-red-200',
      icon: AlertCircle,
    },
  };

  const cfg = styles[status];
  const Icon = cfg.icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-0.5 text-[11px] font-medium ${cfg.className}`}
    >
      <Icon className={`h-3 w-3 shrink-0 ${status === 'rendering' ? 'animate-spin' : ''}`} />
      <span>{cfg.label}</span>
      {provider && (
        <span className="opacity-80">
          · {providerDisplayName(provider)}
          {fallbackUsed ? ' (fallback)' : ''}
        </span>
      )}
    </span>
  );
}
