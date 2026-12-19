import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Film,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  RefreshCw,
  Settings2,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import type {
  AnimeCharacter,
  AnimeEpisode,
  AnimeProject,
  AnimeScene,
  MediaAsset,
  VideoProviderAttempt,
  VideoProviderStatus,
  VideoRenderJob,
  VideoRenderStatus,
} from '../types';
import {
  ApiError,
  api,
  isValidImageFile,
  readAndOptimizeImageFile,
  triggerAssetDownload,
} from '../lib/api';
import { RenderStatusBadge, providerDisplayName } from './RenderStatusBadge';
import type { PreviewItem } from './PreviewModal';

type VideoMode = 'text-to-video' | 'image-to-video';
type VideoStyle = 'Anime' | 'Manga' | 'Cinematic' | 'Exact';

const STYLE_OPTIONS: Array<{ value: VideoStyle; label: string; hint: string }> = [
  { value: 'Anime', label: 'Anime', hint: 'Clean cel-shaded anime motion' },
  { value: 'Manga', label: 'Manga', hint: 'Dramatic ink contrast & speed lines' },
  { value: 'Cinematic', label: 'Cinematic', hint: 'Film lighting & smooth camera work' },
  { value: 'Exact', label: 'Exact', hint: 'Send your exact prompt untouched' },
];

interface VideoGeneratorViewProps {
  project: AnimeProject;
  episodes: AnimeEpisode[];
  scenes: AnimeScene[];
  characters: AnimeCharacter[];
  mediaAssets: MediaAsset[];
  renderJobs: VideoRenderJob[];
  initialPrompt?: string | null;
  initialMode?: VideoMode | null;
  initialImageUrl?: string | null;
  onConsumeInitial?: () => void;
  onMediaSaved: (asset: MediaAsset) => void;
  onRenderJobUpdated: (job: VideoRenderJob) => void;
  onOpenVideoEngine: () => void;
  onPreview: (item: PreviewItem) => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function VideoGeneratorView({
  project,
  episodes,
  scenes,
  characters,
  mediaAssets,
  renderJobs,
  initialPrompt,
  initialMode,
  initialImageUrl,
  onConsumeInitial,
  onMediaSaved,
  onRenderJobUpdated,
  onOpenVideoEngine,
  onPreview,
  onNotify,
}: VideoGeneratorViewProps) {
  const [mode, setMode] = useState<VideoMode>(initialMode || 'text-to-video');
  const [prompt, setPrompt] = useState(initialPrompt || '');
  const [style, setStyle] = useState<VideoStyle>('Anime');
  const [aspectRatio, setAspectRatio] = useState<'16:9' | '9:16' | '1:1'>('16:9');
  const [durationSeconds, setDurationSeconds] = useState<5 | 10>(5);
  const [resolution, setResolution] = useState<'480p' | '720p'>('480p');
  const [selectedSceneId, setSelectedSceneId] = useState<string>('');
  const [title, setTitle] = useState('');

  // Image-to-video reference state
  const [referenceImageUrl, setReferenceImageUrl] = useState<string | null>(initialImageUrl || null);
  const [referenceLabel, setReferenceLabel] = useState<string | null>(
    initialImageUrl ? 'Attached reference image' : null,
  );
  const [uploadingImage, setUploadingImage] = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  // Provider credits & health
  const [providers, setProviders] = useState<VideoProviderStatus[]>([]);
  const [loadingCredits, setLoadingCredits] = useState(true);
  const [creditsError, setCreditsError] = useState<string | null>(null);
  const [creditsCheckedAt, setCreditsCheckedAt] = useState<string | null>(null);

  // Generation state
  const [rendering, setRendering] = useState(false);
  const [renderStatus, setRenderStatus] = useState<VideoRenderStatus | null>(null);
  const [renderProvider, setRenderProvider] = useState<string | null>(null);
  const [renderFallbackUsed, setRenderFallbackUsed] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [completedClip, setCompletedClip] = useState<{
    url: string;
    title: string;
    provider: string;
    prompt: string;
  } | null>(null);
  const [errorNotice, setErrorNotice] = useState<{
    code?: string;
    message: string;
    attempts?: VideoProviderAttempt[];
  } | null>(null);

  useEffect(() => {
    if (initialPrompt || initialMode || initialImageUrl) {
      if (initialMode) setMode(initialMode);
      if (initialPrompt) setPrompt(initialPrompt);
      if (initialImageUrl) {
        setReferenceImageUrl(initialImageUrl);
        setReferenceLabel('Attached reference image');
      }
      onConsumeInitial?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPrompt, initialMode, initialImageUrl]);

  async function refreshCredits() {
    setLoadingCredits(true);
    setCreditsError(null);
    try {
      const res = await api.getVideoCredits();
      setProviders(res.providers);
      setCreditsCheckedAt(res.checkedAt);
    } catch (err) {
      setCreditsError(err instanceof Error ? err.message : 'Unable to check provider credits.');
    } finally {
      setLoadingCredits(false);
    }
  }

  useEffect(() => {
    void refreshCredits();
  }, []);

  const configuredProviders = useMemo(
    () => providers.filter((p) => p.configured),
    [providers],
  );
  const readyProviders = useMemo(
    () =>
      providers.filter(
        (p) => p.configured && p.enabled && p.lastHealthStatus !== 'insufficient_credits' && p.lastHealthStatus !== 'unauthorized',
      ),
    [providers],
  );
  const hasAnyInsufficient = providers.some(
    (p) => p.configured && p.lastHealthStatus === 'insufficient_credits',
  );

  const projectVideos = useMemo(
    () =>
      mediaAssets
        .filter((m) => m.projectId === project.id && m.mediaType === 'video')
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [mediaAssets, project.id],
  );

  const vaultImages = useMemo(
    () =>
      mediaAssets
        .filter((m) => m.projectId === project.id && m.mediaType === 'image')
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [mediaAssets, project.id],
  );

  const selectedScene = scenes.find((s) => s.id === selectedSceneId) ?? null;
  const selectedEpisode = selectedScene
    ? episodes.find((e) => e.id === selectedScene.episodeId) ?? null
    : null;

  async function handleImageFilePicked(file: File | null | undefined) {
    if (!file) return;
    const valid = isValidImageFile(file);
    if (!valid.ok) {
      onNotify(valid.error ?? 'Unsupported image file.', 'error');
      return;
    }
    setUploadingImage(true);
    try {
      const dataBase64 = await readAndOptimizeImageFile(file);
      const uploaded = await api.uploadImage({ dataBase64, folder: 'scenes' });
      setReferenceImageUrl(uploaded.url);
      setReferenceLabel(file.name);
      setMode('image-to-video');
      setShowPicker(false);
      onNotify('Reference image uploaded and ready for animation.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to upload reference image.', 'error');
    } finally {
      setUploadingImage(false);
      if (imageInputRef.current) imageInputRef.current.value = '';
    }
  }

  async function handleGenerateVideo() {
    const trimmedPrompt = prompt.trim();
    if (trimmedPrompt.length < 4) {
      onNotify(
        mode === 'image-to-video'
          ? 'Describe the exact movement and camera motion for your image.'
          : 'Describe the exact scene you want to turn into video.',
        'error',
      );
      return;
    }
    if (mode === 'image-to-video' && !referenceImageUrl) {
      onNotify('Upload or choose a reference image first for Image-to-Video.', 'error');
      return;
    }

    setRendering(true);
    setRenderStatus('waiting');
    setRenderProvider(null);
    setRenderFallbackUsed(false);
    setStatusText('Checking provider credits & starting render...');
    setErrorNotice(null);

    const clipTitle =
      title.trim() ||
      (selectedScene ? `${selectedScene.title} Video` : `${project.title} ${mode === 'image-to-video' ? 'Animation' : 'Clip'}`);

    try {
      const startRes = await api.startVideoJob({
        name: clipTitle,
        prompt: trimmedPrompt,
        mode,
        style,
        aspectRatio,
        durationSeconds,
        resolution,
        imageUrl: mode === 'image-to-video' ? referenceImageUrl : undefined,
        projectId: project.id,
        episodeId: selectedEpisode?.id ?? null,
        targetType: selectedScene ? 'scene' : 'project',
        targetId: selectedScene ? selectedScene.id : project.id,
      });

      setRenderProvider(startRes.provider);
      setRenderFallbackUsed(startRes.fallbackUsed);
      setRenderStatus(startRes.status);
      onRenderJobUpdated(startRes.job);

      const providerLabel = providerDisplayName(startRes.provider);
      setStatusText(
        startRes.fallbackUsed
          ? `Automatically switched to ${providerLabel} (${startRes.status})...`
          : `Queued with ${providerLabel} (${startRes.status})...`,
      );

      for (let i = 0; i < 65; i++) {
        await new Promise((r) => setTimeout(r, 3500));
        const polled = await api.pollVideoJob(startRes.jobId);
        onRenderJobUpdated(polled.job);
        setRenderStatus(polled.status);
        if (polled.provider) setRenderProvider(polled.provider);

        if (polled.status === 'completed' && polled.url) {
          const finalProvider = providerDisplayName(polled.provider ?? startRes.provider);
          setCompletedClip({
            url: polled.url,
            title: clipTitle,
            provider: finalProvider,
            prompt: trimmedPrompt,
          });
          if (polled.mediaAsset) {
            onMediaSaved(polled.mediaAsset);
          }
          setStatusText('');
          onNotify(`Video completed via ${finalProvider} and saved to Media Vault.`);
          void refreshCredits();
          return;
        }
        if (polled.status === 'failed') {
          throw new Error(polled.error || 'Video render failed.');
        }
        setStatusText(`${providerDisplayName(polled.provider ?? startRes.provider)}: ${polled.status}...`);
      }

      throw new Error('Render timed out while waiting for the video provider.');
    } catch (err) {
      setRenderStatus('failed');
      setStatusText('');
      const code = err instanceof ApiError ? err.code : undefined;
      const attempts = err instanceof ApiError ? err.attemptedProviders : undefined;
      const message = err instanceof Error ? err.message : 'Video generation failed.';
      if (err instanceof ApiError && err.job) {
        onRenderJobUpdated(err.job);
      }
      // Keep prompt and reference image untouched on failure!
      setErrorNotice({ code, message, attempts });
      onNotify(message, 'error');
      void refreshCredits();
    } finally {
      setRendering(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">AI Video Generator</h2>
          <p className="mt-0.5 text-sm text-[#8E96B2]">
            Generate Text-to-Video or animate your uploaded character images with automatic provider fallback.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenVideoEngine}
          className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-white/[0.12] px-3.5 py-2 text-xs font-medium text-[#E8EAF3] transition-colors hover:bg-white/[0.06]"
        >
          <Settings2 className="h-3.5 w-3.5" />
          Video Engine Settings
        </button>
      </div>

      {/* Live Pre-Render Provider & Credits Banner */}
      <section className="rounded-xl border border-white/[0.08] bg-[#11131C] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h3 className="font-display text-sm font-semibold text-white">
              Available Video Providers &amp; Credits
            </h3>
            <p className="text-xs text-[#8E96B2]">
              {loadingCredits
                ? 'Checking live account authentication and remaining credits...'
                : creditsError
                  ? creditsError
                  : creditsCheckedAt
                    ? `Last checked ${new Date(creditsCheckedAt).toLocaleTimeString()} · ${readyProviders.length} ready / ${configuredProviders.length} configured`
                    : 'Pre-render status check'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void refreshCredits()}
            disabled={loadingCredits}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] px-3 py-1.5 text-xs font-medium text-[#C7CDE6] hover:bg-white/[0.06] disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingCredits ? 'animate-spin' : ''}`} />
            Check Credits
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {providers.map((p) => {
            const isInsufficient = p.lastHealthStatus === 'insufficient_credits';
            const isReady = p.configured && p.enabled && p.lastHealthStatus === 'ready';
            const isErr = p.lastHealthStatus === 'unauthorized' || p.lastHealthStatus === 'error';
            return (
              <div
                key={p.id}
                className={`rounded-lg border px-3.5 py-2.5 text-xs ${
                  !p.configured
                    ? 'border-white/[0.06] bg-[#0B0D15]/60 text-[#7D86A6]'
                    : isInsufficient
                      ? 'border-amber-500/35 bg-[#1B160D] text-amber-100'
                      : isErr
                        ? 'border-red-500/30 bg-red-500/10 text-red-100'
                        : isReady
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-100'
                          : 'border-[#3B82F6]/30 bg-[#101627] text-[#CBD5E1]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-white">{p.name}</span>
                  {p.configured ? (
                    isInsufficient ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-300">
                        <AlertTriangle className="h-3 w-3" />
                        No Credits
                      </span>
                    ) : isReady ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" />
                        Ready
                      </span>
                    ) : isErr ? (
                      <span className="text-[10px] font-medium text-red-300">Auth / Error</span>
                    ) : (
                      <span className="text-[10px] text-[#93C5FD]">Configured</span>
                    )
                  ) : (
                    <span className="text-[10px] text-[#6F7896]">Not Configured</span>
                  )}
                </div>
                <p className="mt-1 text-[11px] opacity-85">
                  {p.creditsLabel
                    ? p.creditsLabel
                    : p.configured
                      ? p.lastHealthMessage || 'Ready for rendering check'
                      : `Add ${p.envVar} in Settings > Secrets`}
                  {p.accountTier ? ` · ${p.accountTier}` : ''}
                </p>
              </div>
            );
          })}
        </div>

        {!loadingCredits && hasAnyInsufficient && readyProviders.length === 0 && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-[#1B160D] px-3.5 py-2.5 text-xs text-amber-100">
            <span>
              Your connected provider has insufficient credits and no backup video provider key is configured yet. Add{' '}
              <span className="font-mono text-amber-200">FAL_KEY</span>,{' '}
              <span className="font-mono text-amber-200">RUNWAYML_API_SECRET</span>,{' '}
              <span className="font-mono text-amber-200">LUMA_API_KEY</span>, or{' '}
              <span className="font-mono text-amber-200">REPLICATE_API_TOKEN</span> in{' '}
              <strong className="text-white">Settings &gt; Secrets</strong> for automatic fallback.
            </span>
            <button
              type="button"
              onClick={onOpenVideoEngine}
              className="shrink-0 rounded-md border border-amber-400/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium text-amber-100 hover:bg-amber-500/25"
            >
              Open Settings
            </button>
          </div>
        )}
      </section>

      {/* Main Generator Panel */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section className="space-y-5 rounded-xl border border-white/[0.08] bg-[#11131C] p-5 xl:col-span-7">
          {/* Mode Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-lg border border-white/[0.08] bg-[#0B0D15] p-1">
              <button
                type="button"
                onClick={() => setMode('text-to-video')}
                className={`inline-flex items-center gap-2 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-medium transition-colors ${
                  mode === 'text-to-video'
                    ? 'bg-[#7C3AED] text-white'
                    : 'text-[#9CA3BD] hover:text-white'
                }`}
              >
                <Wand2 className="h-3.5 w-3.5" />
                Text to Video
              </button>
              <button
                type="button"
                onClick={() => setMode('image-to-video')}
                className={`inline-flex items-center gap-2 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-medium transition-colors ${
                  mode === 'image-to-video'
                    ? 'bg-[#7C3AED] text-white'
                    : 'text-[#9CA3BD] hover:text-white'
                }`}
              >
                <ImageIcon className="h-3.5 w-3.5" />
                Image to Video
              </button>
            </div>

            {renderStatus && (
              <RenderStatusBadge
                status={renderStatus}
                provider={renderProvider}
                fallbackUsed={renderFallbackUsed}
              />
            )}
          </div>

          {/* Image-to-Video Reference Picker */}
          {mode === 'image-to-video' && (
            <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#0B0D15] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-white">Character / Reference Image</p>
                  <p className="text-[11px] text-[#8E96B2]">
                    Upload from your phone or computer (JPG, PNG, WEBP) or pick a saved character or vault image.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                    className="hidden"
                    onChange={(e) => void handleImageFilePicked(e.target.files?.[0])}
                  />
                  <button
                    type="button"
                    onClick={() => imageInputRef.current?.click()}
                    disabled={uploadingImage}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#3B82F6] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#2563EB] disabled:opacity-60"
                  >
                    {uploadingImage ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    {referenceImageUrl ? 'Replace Image' : 'Upload Image'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPicker((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] px-3 py-1.5 text-xs font-medium text-[#E8EAF3] hover:bg-white/[0.06]"
                  >
                    <ImageIcon className="h-3.5 w-3.5" />
                    {showPicker ? 'Hide Library' : 'Pick Saved'}
                  </button>
                </div>
              </div>

              {referenceImageUrl ? (
                <div className="relative overflow-hidden rounded-lg border border-white/[0.1] bg-[#11131C]">
                  <img
                    src={referenceImageUrl}
                    alt={referenceLabel || 'Uploaded reference'}
                    className="max-h-64 w-full object-contain"
                  />
                  <div className="flex items-center justify-between gap-2 border-t border-white/[0.08] px-3 py-2 text-[11px] text-[#C7CDE6]">
                    <span className="truncate">{referenceLabel || 'Reference image ready'}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setReferenceImageUrl(null);
                        setReferenceLabel(null);
                      }}
                      className="inline-flex items-center gap-1 text-red-300 hover:text-red-200"
                    >
                      <Trash2 className="h-3 w-3" />
                      Remove
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  className="flex w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-white/[0.14] py-8 text-xs text-[#8E96B2] transition-colors hover:border-[#7C3AED]/60 hover:text-white"
                >
                  <Upload className="h-5 w-5 text-[#9B8CFF]" />
                  <span>Tap to select a character or scene image from your device</span>
                </button>
              )}

              {showPicker && (
                <div className="space-y-3 border-t border-white/[0.08] pt-3">
                  {characters.some((c) => c.imageUrl) && (
                    <div>
                      <p className="mb-1.5 text-[11px] font-medium text-[#9CA3BD]">Saved Characters</p>
                      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                        {characters
                          .filter((c) => c.imageUrl)
                          .map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => {
                                setReferenceImageUrl(c.imageUrl!);
                                setReferenceLabel(c.name);
                                setShowPicker(false);
                              }}
                              className="overflow-hidden rounded-lg border border-white/[0.1] bg-[#11131C] text-left hover:border-[#7C3AED]"
                            >
                              <img
                                src={c.imageUrl!}
                                alt={c.name}
                                className="aspect-square w-full object-cover"
                              />
                              <p className="truncate px-1.5 py-1 text-[10px] text-white">{c.name}</p>
                            </button>
                          ))}
                      </div>
                    </div>
                  )}
                  {vaultImages.length > 0 && (
                    <div>
                      <p className="mb-1.5 text-[11px] font-medium text-[#9CA3BD]">Media Vault Images</p>
                      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                        {vaultImages.slice(0, 10).map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              setReferenceImageUrl(m.url);
                              setReferenceLabel(m.title);
                              setShowPicker(false);
                            }}
                            className="overflow-hidden rounded-lg border border-white/[0.1] bg-[#11131C] text-left hover:border-[#7C3AED]"
                          >
                            <img src={m.url} alt={m.title} className="aspect-square w-full object-cover" />
                            <p className="truncate px-1.5 py-1 text-[10px] text-white">{m.title}</p>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {!characters.some((c) => c.imageUrl) && vaultImages.length === 0 && (
                    <p className="text-[11px] text-[#7D86A6]">No saved character or vault images yet.</p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Prompt */}
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#C7CDE6]">
              {mode === 'image-to-video'
                ? 'Exact Movement & Camera Animation Prompt'
                : 'Exact Scene Video Prompt'}
            </span>
            <textarea
              dir="auto"
              rows={5}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={
                mode === 'image-to-video'
                  ? 'Describe exact movement (e.g. "The character turns slowly toward the camera, hair swaying in the wind, gentle push-in zoom") — Arabic, Derja, French, or English'
                  : 'Describe your exact scene verbatim — Arabic, Tunisian Arabic, French, or English. Your instructions are preserved without rewriting.'
              }
              className="w-full rounded-xl border border-white/[0.1] bg-[#0B0D15] px-4 py-3 text-sm leading-relaxed text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
            />
          </label>

          {/* Style Selector */}
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-[#C7CDE6]">Visual Style</span>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {STYLE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setStyle(opt.value)}
                  className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                    style === opt.value
                      ? 'border-[#7C3AED] bg-[#7C3AED]/20 text-white'
                      : 'border-white/[0.08] bg-[#0B0D15] text-[#9CA3BD] hover:border-white/[0.2] hover:text-white'
                  }`}
                >
                  <p className="text-xs font-semibold">{opt.label}</p>
                  <p className="mt-0.5 text-[10px] opacity-80">{opt.hint}</p>
                </button>
              ))}
            </div>
          </div>

          {/* Video Options */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block space-y-1">
              <span className="text-[11px] text-[#9CA3BD]">Aspect Ratio</span>
              <select
                value={aspectRatio}
                onChange={(e) => setAspectRatio(e.target.value as '16:9' | '9:16' | '1:1')}
                className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-xs text-white focus:border-[#7C3AED] focus:outline-none"
              >
                <option value="16:9">16:9 Wide</option>
                <option value="9:16">9:16 Vertical</option>
                <option value="1:1">1:1 Square</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] text-[#9CA3BD]">Duration</span>
              <select
                value={durationSeconds}
                onChange={(e) => setDurationSeconds(Number(e.target.value) === 10 ? 10 : 5)}
                className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-xs text-white focus:border-[#7C3AED] focus:outline-none"
              >
                <option value={5}>5 seconds</option>
                <option value={10}>10 seconds</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] text-[#9CA3BD]">Resolution</span>
              <select
                value={resolution}
                onChange={(e) => setResolution(e.target.value === '720p' ? '720p' : '480p')}
                className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-xs text-white focus:border-[#7C3AED] focus:outline-none"
              >
                <option value="480p">480p</option>
                <option value="720p">720p HD</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] text-[#9CA3BD]">Link to Scene</span>
              <select
                value={selectedSceneId}
                onChange={(e) => setSelectedSceneId(e.target.value)}
                className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-xs text-white focus:border-[#7C3AED] focus:outline-none"
              >
                <option value="">Project Media Vault</option>
                {scenes.map((s) => (
                  <option key={s.id} value={s.id}>
                    SCN {s.sceneNumber}: {s.title}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Optional Title */}
          <label className="block space-y-1">
            <span className="text-[11px] text-[#9CA3BD]">Clip Title (optional)</span>
            <input
              dir="auto"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Opening Rooftop Shot"
              className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-xs text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
            />
          </label>

          {/* Submit */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => void handleGenerateVideo()}
              disabled={rendering || uploadingImage}
              className="inline-flex items-center gap-2 rounded-lg bg-[#7C3AED] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#6D28D9] disabled:opacity-60"
            >
              {rendering ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              {rendering ? 'Rendering Video...' : mode === 'image-to-video' ? 'Animate Image' : 'Generate Video'}
            </button>
            {statusText && <span className="text-xs text-[#BFDBFE]">{statusText}</span>}
          </div>

          {/* Honest Error Panel (Prompt & Image Preserved) */}
          {errorNotice && (
            <div
              role="alert"
              className="space-y-2.5 rounded-xl border border-amber-500/35 bg-[#1B160D] p-4 text-xs text-amber-100"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <div className="space-y-1">
                  <p className="font-semibold text-white">
                    {errorNotice.code === 'NO_FALLBACK_PROVIDER'
                      ? 'No video provider with available credits is ready'
                      : errorNotice.code === 'MAGIC_HOUR_INSUFFICIENT_CREDITS'
                        ? 'Insufficient credits on Magic Hour'
                        : 'Video render did not complete'}
                  </p>
                  <p className="leading-relaxed opacity-90">{errorNotice.message}</p>
                  <p className="text-[11px] opacity-80">
                    Your prompt and uploaded reference image were preserved so you can retry immediately after adding credits or a backup provider key.
                  </p>
                </div>
              </div>
              {errorNotice.attempts && errorNotice.attempts.length > 0 && (
                <ul className="space-y-0.5 pl-6 text-[11px] text-amber-200/85">
                  {errorNotice.attempts.map((a, idx) => (
                    <li key={`${a.provider}-${idx}`}>
                      {a.providerName}: {a.status} — {a.message}
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap gap-2 pl-6 pt-1">
                <button
                  type="button"
                  onClick={onOpenVideoEngine}
                  className="inline-flex items-center gap-1.5 rounded-md border border-amber-400/40 bg-amber-500/15 px-3 py-1.5 text-[11px] font-medium text-amber-100 hover:bg-amber-500/25"
                >
                  <Settings2 className="h-3 w-3" />
                  Configure Providers
                </button>
                <button
                  type="button"
                  onClick={() => void handleGenerateVideo()}
                  disabled={rendering}
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.15] bg-white/[0.06] px-3 py-1.5 text-[11px] font-medium text-white hover:bg-white/[0.12]"
                >
                  <RefreshCw className="h-3 w-3" />
                  Retry
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Live Preview & Recent Clips */}
        <aside className="space-y-5 xl:col-span-5">
          <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#11131C]">
            <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3">
              <span className="font-display text-xs font-semibold text-white">Output Monitor</span>
              {completedClip && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onPreview({
                        title: completedClip.title,
                        subtitle: completedClip.provider,
                        prompt: completedClip.prompt,
                        url: completedClip.url,
                        type: 'video',
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-md border border-white/[0.12] px-2 py-1 text-[11px] text-[#E8EAF3] hover:bg-white/[0.06]"
                  >
                    <Maximize2 className="h-3 w-3" />
                    Preview
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      triggerAssetDownload(
                        completedClip.url,
                        `${completedClip.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'video'}.mp4`,
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-md bg-[#3B82F6] px-2 py-1 text-[11px] font-medium text-white hover:bg-[#2563EB]"
                  >
                    <Download className="h-3 w-3" />
                    Download
                  </button>
                </div>
              )}
            </div>
            {completedClip ? (
              <video
                src={completedClip.url}
                controls
                playsInline
                className="aspect-video w-full bg-black"
              />
            ) : (
              <div className="flex aspect-video flex-col items-center justify-center gap-2 bg-[#0B0D15] px-6 text-center text-xs text-[#7D86A6]">
                <Film className="h-6 w-6 text-[#555E7D]" />
                <p>
                  {rendering
                    ? statusText || 'Rendering your video...'
                    : 'Completed videos appear here and save automatically to Media Vault.'}
                </p>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-[#11131C] p-4">
            <h3 className="font-display text-xs font-semibold text-white">
              Saved Video Clips ({projectVideos.length})
            </h3>
            {projectVideos.length === 0 ? (
              <p className="mt-3 text-xs text-[#7D86A6]">
                No video clips saved in this project yet.
              </p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {projectVideos.slice(0, 6).map((clip) => (
                  <div
                    key={clip.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.07] bg-[#0B0D15] px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-white">{clip.title}</p>
                      <p className="text-[10px] text-[#7D86A6]">
                        {providerDisplayName(clip.provider)} · {new Date(clip.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          onPreview({
                            title: clip.title,
                            subtitle: providerDisplayName(clip.provider),
                            prompt: clip.prompt,
                            url: clip.url,
                            type: 'video',
                          })
                        }
                        aria-label={`Preview ${clip.title}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.1] text-[#C7CDE6] hover:bg-white/[0.08]"
                      >
                        <Maximize2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          triggerAssetDownload(
                            clip.url,
                            `${clip.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'clip'}.mp4`,
                          )
                        }
                        aria-label={`Download ${clip.title}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.1] text-[#C7CDE6] hover:bg-white/[0.08]"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {renderJobs.length > 0 && (
            <div className="rounded-xl border border-white/[0.08] bg-[#11131C] p-4">
              <h3 className="font-display text-xs font-semibold text-white">Recent Render Attempts</h3>
              <div className="mt-2.5 space-y-2">
                {renderJobs.slice(0, 4).map((job) => (
                  <div
                    key={job.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#0B0D15] px-3 py-2 text-[11px]"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-white">{job.targetTitle}</p>
                      <p className="truncate text-[10px] text-[#7D86A6]">
                        {job.mode === 'image-to-video' ? 'Image-to-Video' : 'Text-to-Video'}
                        {job.videoStyle ? ` · ${job.videoStyle}` : ''}
                      </p>
                    </div>
                    <RenderStatusBadge status={job.status} provider={job.provider} fallbackUsed={job.fallbackUsed} />
                  </div>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
