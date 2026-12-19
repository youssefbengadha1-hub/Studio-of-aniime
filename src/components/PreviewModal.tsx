import { useEffect } from 'react';
import { Download, X } from 'lucide-react';
import { triggerAssetDownload } from '../lib/api';

export interface PreviewItem {
  title: string;
  subtitle?: string;
  prompt?: string;
  url: string;
  type: 'image' | 'video';
}

interface PreviewModalProps {
  item: PreviewItem | null;
  onClose: () => void;
}

export function PreviewModal({ item, onClose }: PreviewModalProps) {
  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [item, onClose]);

  if (!item) return null;

  const safeFilename = `${item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'asset'}.${
    item.type === 'video' ? 'mp4' : 'jpg'
  }`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={item.title}
    >
      <div
        className="w-full max-w-5xl overflow-hidden rounded-xl border border-white/[0.1] bg-[#10121C]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 border-b border-white/[0.08] px-5 py-3.5">
          <div className="min-w-0">
            <h3 className="truncate font-display text-base font-semibold text-white">
              {item.title}
            </h3>
            {item.subtitle && (
              <p className="truncate text-xs text-[#8E96B2]">{item.subtitle}</p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => triggerAssetDownload(item.url, safeFilename)}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-white/[0.12] bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-[#E8EAF3] transition-colors hover:bg-white/[0.09]"
            >
              <Download className="h-3.5 w-3.5" />
              Download
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] text-[#9CA3BD] transition-colors hover:bg-white/[0.08] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex max-h-[72vh] items-center justify-center bg-[#07080D]">
          {item.type === 'video' ? (
            <video
              src={item.url}
              controls
              autoPlay
              playsInline
              className="max-h-[72vh] w-full object-contain"
            />
          ) : (
            <img
              src={item.url}
              alt={item.title}
              referrerPolicy="no-referrer"
              className="max-h-[72vh] w-full object-contain"
            />
          )}
        </div>

        {item.prompt && (
          <div className="border-t border-white/[0.08] px-5 py-3 text-xs leading-relaxed text-[#9CA3BD]">
            <span className="font-medium text-[#C7CDE6]">Prompt: </span>
            {item.prompt}
          </div>
        )}
      </div>
    </div>
  );
}
