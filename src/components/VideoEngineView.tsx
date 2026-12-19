import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  Maximize2,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  AlertTriangle,
} from 'lucide-react';
import type {
  Capabilities,
  VideoEngineSettings,
  VideoProviderId,
  VideoProviderStatus,
  VideoRenderJob,
} from '../types';
import { api, triggerAssetDownload } from '../lib/api';
import { RenderStatusBadge, providerDisplayName } from './RenderStatusBadge';
import type { PreviewItem } from './PreviewModal';

interface VideoEngineViewProps {
  projectId: string | null;
  jobs: VideoRenderJob[];
  onJobsChanged: (jobs: VideoRenderJob[]) => void;
  onCapabilitiesUpdated?: (caps: Capabilities) => void;
  onPreview: (item: PreviewItem) => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function VideoEngineView({
  projectId,
  jobs,
  onJobsChanged,
  onCapabilitiesUpdated,
  onPreview,
  onNotify,
}: VideoEngineViewProps) {
  const [settings, setSettings] = useState<VideoEngineSettings | null>(null);
  const [providers, setProviders] = useState<VideoProviderStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<VideoProviderId | null>(null);
  const [checkingCredits, setCheckingCredits] = useState(false);
  const [refreshingJobs, setRefreshingJobs] = useState(false);

  async function loadAll() {
    setLoading(true);
    try {
      const [engineRes, jobsRes] = await Promise.all([
        api.getVideoEngineSettings(),
        api.listVideoJobs(projectId ?? undefined),
      ]);
      setSettings(engineRes.settings);
      setProviders(engineRes.providers);
      onCapabilitiesUpdated?.(engineRes.capabilities);
      onJobsChanged(jobsRes);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load Video Engine settings.', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  async function handleSaveSettings() {
    if (!settings) return;
    setSaving(true);
    try {
      const res = await api.saveVideoEngineSettings({
        autoFallback: settings.autoFallback,
        defaultAspectRatio: settings.defaultAspectRatio,
        defaultDurationSeconds: settings.defaultDurationSeconds,
        defaultResolution: settings.defaultResolution,
        providers: settings.providers,
      });
      setSettings(res.settings);
      setProviders(res.providers);
      onCapabilitiesUpdated?.(res.capabilities);
      onNotify('Video Engine fallback order and defaults saved.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save Video Engine settings.', 'error');
    } finally {
      setSaving(false);
    }
  }

  function moveProvider(index: number, delta: -1 | 1) {
    if (!settings) return;
    const ordered = [...settings.providers].sort((a, b) => a.priority - b.priority);
    const target = index + delta;
    if (target < 0 || target >= ordered.length) return;
    const temp = ordered[index];
    ordered[index] = ordered[target];
    ordered[target] = temp;
    const renumbered = ordered.map((p, idx) => ({ ...p, priority: idx + 1 }));
    setSettings({ ...settings, providers: renumbered });
  }

  function updateProviderEntry(
    id: VideoProviderId,
    patch: Partial<{ enabled: boolean; model: string }>,
  ) {
    if (!settings) return;
    setSettings({
      ...settings,
      providers: settings.providers.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    });
  }

  async function handleTestProvider(providerId: VideoProviderId) {
    setTestingId(providerId);
    try {
      const res = await api.testVideoProvider(providerId);
      setProviders((prev) =>
        prev.map((p) =>
          p.id === providerId
            ? {
                ...p,
                configured: res.configured,
                lastHealthStatus: res.status,
                lastHealthMessage: res.message,
                lastCheckedAt: res.checkedAt,
                creditsRemaining: res.creditsRemaining ?? p.creditsRemaining,
                creditsLabel: res.creditsLabel ?? p.creditsLabel,
                accountTier: res.accountTier ?? p.accountTier,
              }
            : p,
        ),
      );
      onNotify(
        res.message,
        res.status === 'ready' ? 'success' : 'error',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Connection test failed.', 'error');
    } finally {
      setTestingId(null);
    }
  }

  async function handleCheckCredits() {
    setCheckingCredits(true);
    try {
      const res = await api.getVideoCredits();
      setProviders(res.providers);
      onCapabilitiesUpdated?.(res.capabilities);
      onNotify('Checked live account credits across configured video providers.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to check provider credits.', 'error');
    } finally {
      setCheckingCredits(false);
    }
  }

  async function handleRefreshJobs() {
    setRefreshingJobs(true);
    try {
      const next = await api.listVideoJobs(projectId ?? undefined);
      onJobsChanged(next);
      onNotify('Render history refreshed.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not refresh render history.', 'error');
    } finally {
      setRefreshingJobs(false);
    }
  }

  if (loading || !settings) {
    return (
      <div className="space-y-4">
        <div className="h-28 animate-pulse rounded-xl bg-[#11131C]" />
        <div className="h-72 animate-pulse rounded-xl bg-[#11131C]" />
      </div>
    );
  }

  const orderedSettings = [...settings.providers].sort((a, b) => a.priority - b.priority);
  const configuredCount = providers.filter((p) => p.configured).length;
  const fallbackCount = providers.filter((p) => p.id !== 'magichour' && p.configured && p.enabled).length;
  const completedCount = jobs.filter((j) => j.status === 'completed').length;
  const primaryProvider = orderedSettings[0];

  function healthBadge(p: VideoProviderStatus) {
    if (!p.configured) {
      return (
        <span className="inline-flex items-center gap-1 rounded-md border border-white/[0.12] bg-white/[0.04] px-2 py-0.5 text-[11px] font-medium text-[#9CA3BD]">
          Not Configured
        </span>
      );
    }
    if (p.lastHealthStatus === 'ready') {
      return (
        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-200">
          <CheckCircle2 className="h-3 w-3" />
          Ready
        </span>
      );
    }
    if (p.lastHealthStatus === 'insufficient_credits') {
      return (
        <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-200">
          <AlertTriangle className="h-3 w-3" />
          Insufficient Credits
        </span>
      );
    }
    if (p.lastHealthStatus === 'unauthorized' || p.lastHealthStatus === 'error') {
      return (
        <span className="inline-flex items-center gap-1 rounded-md border border-red-500/35 bg-red-500/15 px-2 py-0.5 text-[11px] font-medium text-red-200">
          <AlertTriangle className="h-3 w-3" />
          {p.lastHealthStatus === 'unauthorized' ? 'Auth Error' : 'Error'}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-[#3B82F6]/35 bg-[#3B82F6]/15 px-2 py-0.5 text-[11px] font-medium text-[#BFDBFE]">
        Configured
      </span>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">Video Engine Settings</h2>
          <p className="mt-0.5 text-sm text-[#8E96B2]">
            Manage Magic Hour and automatic fallback AI video providers, default render settings, and job history.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCheckCredits()}
            disabled={checkingCredits}
            className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-white/[0.12] px-3.5 py-2 text-xs font-medium text-[#E8EAF3] transition-colors hover:bg-white/[0.06] disabled:opacity-60"
          >
            {checkingCredits ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            Check Credits
          </button>
          <button
            type="button"
            onClick={() => void handleSaveSettings()}
            disabled={saving}
            className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#6D28D9] disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Save Settings
          </button>
        </div>
      </div>

      {/* Overview Metrics */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-white/[0.08] bg-[#11131C] p-4">
          <p className="text-xs text-[#8E96B2]">Primary Provider</p>
          <p className="mt-1 font-display text-base font-semibold text-white">
            {primaryProvider ? providerDisplayName(primaryProvider.id) : 'None'}
          </p>
        </div>
        <div className="rounded-xl border border-white/[0.08] bg-[#11131C] p-4">
          <p className="text-xs text-[#8E96B2]">Configured Providers</p>
          <p className="mt-1 font-mono text-base font-semibold text-white tabular-nums">
            {configuredCount} / {providers.length}
          </p>
        </div>
        <div className="rounded-xl border border-white/[0.08] bg-[#11131C] p-4">
          <p className="text-xs text-[#8E96B2]">Fallback Chain</p>
          <p className="mt-1 font-display text-base font-semibold text-white">
            {settings.autoFallback
              ? fallbackCount > 0
                ? `Active (${fallbackCount} backup${fallbackCount === 1 ? '' : 's'})`
                : 'Enabled (add backup key)'
              : 'Disabled'}
          </p>
        </div>
        <div className="rounded-xl border border-white/[0.08] bg-[#11131C] p-4">
          <p className="text-xs text-[#8E96B2]">Completed Videos</p>
          <p className="mt-1 font-mono text-base font-semibold text-white tabular-nums">
            {completedCount}
          </p>
        </div>
      </div>

      {/* Security & Fallback Setup Notice */}
      <section className="flex flex-col gap-3 rounded-xl border border-[#3B82F6]/30 bg-[#101627] p-5 sm:flex-row sm:items-start">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#60A5FA]" />
        <div className="space-y-1 text-xs leading-relaxed text-[#CBD5E1]">
          <p className="font-display text-sm font-semibold text-white">
            Server-side secret configuration
          </p>
          <p>
            API keys stay exclusively on the server and are never entered or exposed in the browser. To connect an alternative fallback video provider, add any of these environment variables in{' '}
            <strong className="text-white">Settings &gt; Secrets</strong> (or your deployment environment) and restart the server:
          </p>
          <p className="font-mono text-[11px] text-[#93C5FD]">
            FAL_KEY · RUNWAYML_API_SECRET · LUMA_API_KEY · REPLICATE_API_TOKEN
          </p>
          {fallbackCount === 0 && (
            <p className="pt-1 text-amber-200">
              No backup video provider is currently configured. When Magic Hour has insufficient credits, renders will honestly report failure until you add one of the backup keys above — or you can upload MP4/WebM/MOV files and attach external video URLs right away.
            </p>
          )}
        </div>
      </section>

      {/* Defaults & Auto-Fallback Toggle */}
      <section className="space-y-4 rounded-xl border border-white/[0.08] bg-[#11131C] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="font-display text-sm font-semibold text-white">Automatic Fallback &amp; Defaults</h3>
            <p className="mt-0.5 text-xs text-[#8E96B2]">
              When Magic Hour returns insufficient credits (402), rate limits, or an outage, automatically try the next enabled &amp; configured provider.
            </p>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2.5 text-xs font-medium text-white">
            <input
              type="checkbox"
              checked={settings.autoFallback}
              onChange={(e) => setSettings({ ...settings, autoFallback: e.target.checked })}
              className="h-4 w-4 rounded border-white/20 bg-[#0B0D15] accent-[#7C3AED]"
            />
            Auto-Fallback Enabled
          </label>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#A8B0C8]">Default Aspect Ratio</span>
            <select
              value={settings.defaultAspectRatio}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  defaultAspectRatio: e.target.value as VideoEngineSettings['defaultAspectRatio'],
                })
              }
              className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
            >
              <option value="16:9">16:9 Widescreen</option>
              <option value="9:16">9:16 Vertical</option>
              <option value="1:1">1:1 Square</option>
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#A8B0C8]">Default Duration</span>
            <select
              value={settings.defaultDurationSeconds}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  defaultDurationSeconds: Number(e.target.value) === 10 ? 10 : 5,
                })
              }
              className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
            >
              <option value={5}>5 seconds</option>
              <option value={10}>10 seconds</option>
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#A8B0C8]">Default Resolution</span>
            <select
              value={settings.defaultResolution}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  defaultResolution: e.target.value === '720p' ? '720p' : '480p',
                })
              }
              className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
            >
              <option value="480p">480p (Fast / Lower Cost)</option>
              <option value="720p">720p HD</option>
            </select>
          </label>
        </div>
      </section>

      {/* Provider Priority List */}
      <section className="space-y-3 rounded-xl border border-white/[0.08] bg-[#11131C] p-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-display text-sm font-semibold text-white">
              Provider Priority Order
            </h3>
            <p className="mt-0.5 text-xs text-[#8E96B2]">
              The engine attempts enabled providers from #1 downward. Reorder or toggle providers anytime, then click Save Settings.
            </p>
          </div>
          <Sparkles className="h-4 w-4 text-[#A78BFA]" />
        </div>

        <div className="divide-y divide-white/[0.07]">
          {orderedSettings.map((entry, idx) => {
            const statusInfo = providers.find((p) => p.id === entry.id);
            if (!statusInfo) return null;
            return (
              <div
                key={entry.id}
                className="flex flex-col gap-4 py-4 first:pt-2 last:pb-1 lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[#9B8CFF] tabular-nums">
                      #{idx + 1}
                    </span>
                    <span className="font-display text-sm font-semibold text-white">
                      {statusInfo.name}
                    </span>
                    {healthBadge(statusInfo)}
                    <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-[#CBD5E1]">
                      {statusInfo.envVar}
                    </span>
                    {statusInfo.creditsLabel && (
                      <span className="rounded border border-[#7C3AED]/35 bg-[#7C3AED]/15 px-1.5 py-0.5 font-mono text-[10px] text-[#DDD6FE]">
                        {statusInfo.creditsLabel}
                      </span>
                    )}
                    {statusInfo.accountTier && (
                      <span className="rounded border border-white/[0.1] bg-white/[0.04] px-1.5 py-0.5 text-[10px] text-[#CBD5E1]">
                        {statusInfo.accountTier}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#8E96B2]">{statusInfo.description}</p>
                  {statusInfo.lastHealthMessage && (
                    <p className="text-[11px] text-[#9CA3BD]">{statusInfo.lastHealthMessage}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <label className="flex items-center gap-2 text-[11px] text-[#A8B0C8]">
                      <span>Model:</span>
                      <input
                        type="text"
                        value={entry.model}
                        onChange={(e) => updateProviderEntry(entry.id, { model: e.target.value })}
                        placeholder={statusInfo.defaultModel}
                        className="w-64 max-w-full rounded-md border border-white/[0.1] bg-[#0B0D15] px-2.5 py-1 font-mono text-[11px] text-white focus:border-[#7C3AED] focus:outline-none"
                      />
                    </label>
                    <a
                      href={statusInfo.docsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-[#93C5FD] hover:underline"
                    >
                      Get API Key
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveProvider(idx, -1)}
                      aria-label={`Move ${statusInfo.name} up`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-white/[0.1] text-[#C7CDE6] hover:bg-white/[0.06] disabled:opacity-30"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === orderedSettings.length - 1}
                      onClick={() => moveProvider(idx, 1)}
                      aria-label={`Move ${statusInfo.name} down`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-white/[0.1] text-[#C7CDE6] hover:bg-white/[0.06] disabled:opacity-30"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-1.5 text-xs text-white">
                    <input
                      type="checkbox"
                      checked={entry.enabled}
                      onChange={(e) =>
                        updateProviderEntry(entry.id, { enabled: e.target.checked })
                      }
                      className="h-3.5 w-3.5 accent-[#7C3AED]"
                    />
                    Enabled
                  </label>

                  <button
                    type="button"
                    onClick={() => void handleTestProvider(entry.id)}
                    disabled={testingId !== null}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#3B82F6]/40 bg-[#3B82F6]/15 px-3 py-1.5 text-xs font-medium text-[#BFDBFE] hover:bg-[#3B82F6]/25 disabled:opacity-60"
                  >
                    {testingId === entry.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    Test Connection
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Render Job History */}
      <section className="space-y-4 rounded-xl border border-white/[0.08] bg-[#11131C] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-white">
              Video Render History ({jobs.length})
            </h3>
            <p className="mt-0.5 text-xs text-[#8E96B2]">
              Live tracking for every AI render, uploaded clip, and external video attachment.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleRefreshJobs()}
            disabled={refreshingJobs}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] px-3 py-1.5 text-xs font-medium text-[#C7CDE6] hover:bg-white/[0.06] disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshingJobs ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {jobs.length === 0 ? (
          <p className="rounded-lg border border-dashed border-white/[0.1] py-10 text-center text-xs text-[#8E96B2]">
            No video render jobs recorded yet. Render or upload a video from Story Bible, Characters, Episodes, or Scene Editor.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="border-b border-white/[0.07] text-[#8E96B2]">
                <tr>
                  <th className="py-2.5 pr-4 font-medium">Target</th>
                  <th className="py-2.5 pr-4 font-medium">Status</th>
                  <th className="py-2.5 pr-4 font-medium">Provider</th>
                  <th className="py-2.5 pr-4 font-medium">Details</th>
                  <th className="py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {jobs.map((job) => (
                  <tr key={job.id} className="align-top">
                    <td className="py-3 pr-4">
                      <p className="font-medium text-white">{job.targetTitle}</p>
                      <p className="mt-0.5 capitalize text-[11px] text-[#7D86A6]">
                        {job.targetType} · {new Date(job.createdAt).toLocaleString()}
                      </p>
                    </td>
                    <td className="py-3 pr-4">
                      <RenderStatusBadge status={job.status} />
                    </td>
                    <td className="py-3 pr-4 text-[#CBD5E1]">
                      {job.provider ? providerDisplayName(job.provider) : '—'}
                      {job.fallbackUsed && (
                        <span className="ml-1.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-200">
                          Fallback
                        </span>
                      )}
                    </td>
                    <td className="max-w-xs py-3 pr-4 text-[11px] leading-relaxed text-[#9CA3BD]">
                      {job.errorMessage ? (
                        <span className="text-red-300">{job.errorMessage}</span>
                      ) : (
                        <span className="line-clamp-2">{job.prompt}</span>
                      )}
                    </td>
                    <td className="py-3 text-right">
                      {job.videoUrl ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onPreview({
                                title: job.targetTitle,
                                subtitle: `${providerDisplayName(job.provider)} · ${job.targetType}`,
                                prompt: job.prompt,
                                url: job.videoUrl!,
                                type: 'video',
                              })
                            }
                            aria-label={`Preview ${job.targetTitle}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.1] text-[#C7CDE6] hover:bg-white/[0.08] hover:text-white"
                          >
                            <Maximize2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              triggerAssetDownload(
                                job.videoUrl!,
                                `${job.targetTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'video'}.mp4`,
                              )
                            }
                            aria-label={`Download ${job.targetTitle}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.1] text-[#C7CDE6] hover:bg-white/[0.08] hover:text-white"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-[#6F7896]">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
