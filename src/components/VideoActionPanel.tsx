import { useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Film,
  Link2,
  Loader2,
  Maximize2,
  Settings2,
  Upload,
} from 'lucide-react';
import type {
  MediaAsset,
  VideoProviderAttempt,
  VideoRenderJob,
  VideoRenderStatus,
} from '../types';
import {
  ApiError,
  api,
  isAllowedMediaUrlInput,
  isValidVideoFile,
  triggerAssetDownload,
} from '../lib/api';
import { MediaFrame } from './MediaFrame';
import { RenderStatusBadge, providerDisplayName } from './RenderStatusBadge';
import type { PreviewItem } from './PreviewModal';

interface VideoActionPanelProps {
  projectId: string;
  targetType: 'project' | 'character' | 'episode';
  targetId: string;
  targetTitle: string;
  prompt: string;
  posterUrl?: string | null;
  videoUrl?: string | null;
  imageRefUrl?: string | null;
  heading: string;
  description: string;
  uploadFolder: 'projects' | 'characters' | 'episodes';
  onVideoAttached: (videoUrl: string, job: VideoRenderJob, mediaAsset?: MediaAsset) => void;
  onJobUpdated?: (job: VideoRenderJob) => void;
  onOpenVideoEngine?: () => void;
  onPreview: (item: PreviewItem) => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
  compact?: boolean;
}

export function VideoActionPanel({
  projectId,
  targetType,
  targetId,
  targetTitle,
  prompt,
  posterUrl,
  videoUrl,
  imageRefUrl,
  heading,
  description,
  uploadFolder,
  onVideoAttached,
  onJobUpdated,
  onOpenVideoEngine,
  onPreview,
  onNotify,
  compact = false,
}: VideoActionPanelProps) {
  const [status, setStatus] = useState<VideoRenderStatus | null>(videoUrl ? 'completed' : null);
  const [activeProvider, setActiveProvider] = useState<string | null>(null);
  const [fallbackUsed, setFallbackUsed] = useState(false);
  const [notice, setNotice] = useState<{
    message: string;
    code?: string;
    attempts?: VideoProviderAttempt[];
  } | null>(null);
  const [manualUrl, setManualUrl] = useState('');
  const [showUrlForm, setShowUrlForm] = useState(false);
  const [busy, setBusy] = useState<'render' | 'upload' | 'url' | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function handleRenderVideo() {
    const cleanPrompt = prompt.trim();
    if (cleanPrompt.length < 4) {
      onNotify('Add a description or visual prompt first so the video engine knows what to animate.', 'error');
      return;
    }

    setBusy('render');
    setStatus('waiting');
    setFallbackUsed(false);
    setActiveProvider(null);
    setNotice(null);

    try {
      const started = await api.startVideoJob({
        name: targetTitle,
        prompt: cleanPrompt,
        projectId,
        targetType,
        targetId,
        imageUrl: imageRefUrl && imageRefUrl.startsWith('https://') ? imageRefUrl : undefined,
      });

      setActiveProvider(started.provider);
      setFallbackUsed(started.fallbackUsed);
      setStatus(started.status);
      onJobUpdated?.(started.job);

      if (started.fallbackUsed) {
        onNotify(
          `Primary provider unavailable — automatically switched to ${providerDisplayName(started.provider)}.`,
        );
      } else {
        onNotify(`Video queued with ${providerDisplayName(started.provider)}.`);
      }

      for (let i = 0; i < 60; i++) {
        await new Promise((r) => setTimeout(r, 3500));
        const polled = await api.pollVideoJob(started.jobId);
        onJobUpdated?.(polled.job);
        setStatus(polled.status);
        if (polled.provider) setActiveProvider(polled.provider);

        if (polled.status === 'completed' && polled.url) {
          onVideoAttached(polled.url, polled.job, polled.mediaAsset);
          setNotice(null);
          onNotify(
            `Video completed via ${providerDisplayName(polled.provider ?? started.provider)} and saved to Media Vault.`,
          );
          return;
        }
        if (polled.status === 'failed') {
          throw new Error(polled.error || 'Video render failed.');
        }
      }
      throw new Error('Video render timed out while waiting for provider.');
    } catch (err) {
      setStatus('failed');
      const code = err instanceof ApiError ? err.code : undefined;
      const attempts = err instanceof ApiError ? err.attemptedProviders : undefined;
      const message = err instanceof Error ? err.message : 'Video rendering failed.';
      if (err instanceof ApiError && err.job) {
        onJobUpdated?.(err.job);
      }
      setNotice({ message, code, attempts });
      onNotify(message, 'error');
    } finally {
      setBusy(null);
    }
  }

  async function handleUploadFile(file: File | null | undefined) {
    if (!file) return;
    const validation = isValidVideoFile(file);
    if (!validation.ok) {
      const msg = validation.error ?? 'Invalid video file.';
      setNotice({ message: msg });
      onNotify(msg, 'error');
      return;
    }

    setBusy('upload');
    setNotice(null);
    try {
      const uploaded = await api.uploadVideo(file, uploadFolder);
      const attached = await api.attachVideoSource({
        projectId,
        targetType,
        targetId,
        title: targetTitle,
        prompt: prompt.trim(),
        url: uploaded.url,
        source: 'upload',
        storage: uploaded.storage,
      });
      setStatus('completed');
      setActiveProvider('upload');
      setFallbackUsed(false);
      onVideoAttached(uploaded.url, attached.job, attached.mediaAsset);
      onNotify('Video uploaded and saved to Media Vault.');
    } catch (err) {
      setStatus('failed');
      const msg = err instanceof Error ? err.message : 'Video upload failed.';
      setNotice({ message: msg });
      onNotify(msg, 'error');
    } finally {
      setBusy(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleAttachExternalUrl(e: React.FormEvent) {
    e.preventDefault();
    const url = manualUrl.trim();
    if (!url || !isAllowedMediaUrlInput(url)) {
      onNotify('Enter a valid https://, http://, /src/assets/, or /api/uploads/ video URL.', 'error');
      return;
    }
    setBusy('url');
    setNotice(null);
    try {
      const attached = await api.attachVideoSource({
        projectId,
        targetType,
        targetId,
        title: targetTitle,
        prompt: prompt.trim(),
        url,
        source: 'external',
        storage: 'external',
      });
      setStatus('completed');
      setActiveProvider('external');
      setFallbackUsed(false);
      setManualUrl('');
      setShowUrlForm(false);
      onVideoAttached(url, attached.job, attached.mediaAsset);
      onNotify('External video URL attached and saved to Media Vault.');
    } catch (err) {
      setStatus('failed');
      const msg = err instanceof Error ? err.message : 'Could not attach video URL.';
      setNotice({ message: msg });
      onNotify(msg, 'error');
    } finally {
      setBusy(null);
    }
  }

  const effectiveStatus = status ?? (videoUrl ? 'completed' : null);

  return (
    <div className={`overflow-hidden rounded-xl border border-white/[0.08] bg-[#11131C] ${compact ? '' : ''}`}>
      {!compact && (
        <div className="relative">
          <MediaFrame
            src={posterUrl}
            videoSrc={videoUrl}
            showVideo={Boolean(videoUrl)}
            alt={targetTitle}
            aspectClass="aspect-video"
            label="No video attached yet"
          />
          {videoUrl && (
            <div className="absolute right-3 top-3 flex gap-1.5">
              <button
                type="button"
                onClick={() =>
                  onPreview({
                    title: targetTitle,
                    subtitle: heading,
                    prompt,
                    url: videoUrl,
                    type: 'video',
                  })
                }
                aria-label="Preview video"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-black/65 text-white backdrop-blur-sm hover:bg-black/85"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() =>
                  triggerAssetDownload(
                    videoUrl,
                    `${targetTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'clip'}.mp4`,
                  )
                }
                aria-label="Download video"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-black/65 text-white backdrop-blur-sm hover:bg-black/85"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      <div className={`space-y-3 ${compact ? 'p-3.5' : 'p-4'}`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-display text-sm font-semibold text-white">{heading}</h3>
            <p className="mt-0.5 text-xs text-[#8E96B2]">{description}</p>
          </div>
          {effectiveStatus && (
            <RenderStatusBadge
              status={effectiveStatus}
              provider={activeProvider}
              fallbackUsed={fallbackUsed}
            />
          )}
        </div>

        {compact && videoUrl && (
          <div className="overflow-hidden rounded-lg border border-white/[0.08]">
            <MediaFrame
              src={posterUrl}
              videoSrc={videoUrl}
              showVideo
              alt={targetTitle}
              aspectClass="aspect-video max-h-48 w-full"
            />
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleRenderVideo()}
            disabled={busy !== null}
            className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#3B82F6] px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-[#2563EB] disabled:opacity-60"
          >
            {busy === 'render' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Film className="h-3.5 w-3.5" />
            )}
            {busy === 'render'
              ? status === 'rendering'
                ? 'Rendering...'
                : 'Waiting...'
              : 'Render Video'}
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
            className="hidden"
            onChange={(e) => void handleUploadFile(e.target.files?.[0])}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy !== null}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.12] px-3 py-2 text-xs font-medium text-[#E8EAF3] hover:bg-white/[0.06] disabled:opacity-60"
          >
            {busy === 'upload' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="h-3.5 w-3.5" />
            )}
            Upload Video
          </button>

          <button
            type="button"
            onClick={() => setShowUrlForm((v) => !v)}
            disabled={busy !== null}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.12] px-3 py-2 text-xs font-medium text-[#C7CDE6] hover:bg-white/[0.06] disabled:opacity-60"
          >
            <Link2 className="h-3.5 w-3.5" />
            Video URL
          </button>

          {compact && videoUrl && (
            <>
              <button
                type="button"
                onClick={() =>
                  onPreview({
                    title: targetTitle,
                    subtitle: heading,
                    prompt,
                    url: videoUrl,
                    type: 'video',
                  })
                }
                aria-label="Expand video preview"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.1] text-[#C7CDE6] hover:bg-white/[0.08] hover:text-white"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() =>
                  triggerAssetDownload(
                    videoUrl,
                    `${targetTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'clip'}.mp4`,
                  )
                }
                aria-label="Download video"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.1] text-[#C7CDE6] hover:bg-white/[0.08] hover:text-white"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>

        {showUrlForm && (
          <form onSubmit={handleAttachExternalUrl} className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={manualUrl}
              onChange={(e) => setManualUrl(e.target.value)}
              placeholder="https://example.com/clip.mp4"
              className="min-w-0 flex-1 rounded-lg border border-white/[0.12] bg-[#0B0D15] px-3 py-1.5 font-mono text-xs text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy !== null}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#7C3AED] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#6D28D9] disabled:opacity-60"
            >
              {busy === 'url' && <Loader2 className="h-3 w-3 animate-spin" />}
              Attach URL
            </button>
          </form>
        )}

        {notice && (
          <div
            role="alert"
            className="space-y-2 rounded-lg border border-amber-500/30 bg-[#1B160D] p-3 text-xs text-amber-100"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="leading-relaxed">{notice.message}</p>
                {notice.attempts && notice.attempts.length > 0 && (
                  <ul className="space-y-0.5 text-[11px] text-amber-200/80">
                    {notice.attempts.map((a, idx) => (
                      <li key={`${a.provider}-${idx}`}>
                        {a.providerName}: {a.status} — {a.message}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
            {onOpenVideoEngine && (
              <button
                type="button"
                onClick={onOpenVideoEngine}
                className="inline-flex items-center gap-1.5 rounded-md border border-amber-400/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium text-amber-100 hover:bg-amber-500/25"
              >
                <Settings2 className="h-3 w-3" />
                Open Video Engine Settings
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
