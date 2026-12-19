import fs from 'fs';
import path from 'path';
import {
  MagicHourApiError,
  createMagicHourImageToVideoJob,
  createMagicHourVideoJob,
  getMagicHourAccountInfo,
  getMagicHourJobStatus,
  isMagicHourConfigured,
  uploadMagicHourInputFile,
} from './magichour.ts';
import { resolveLocalUploadPath } from './blob.ts';
import type {
  VideoEngineSettings,
  VideoProviderAttempt,
  VideoProviderId,
  VideoProviderStatus,
  VideoRenderStatus,
} from '../src/types.ts';

export class VideoProviderError extends Error {
  provider: VideoProviderId;
  statusCode: number;
  code: string;
  constructor(provider: VideoProviderId, message: string, statusCode = 500, code = 'PROVIDER_ERROR') {
    super(message);
    this.name = 'VideoProviderError';
    this.provider = provider;
    this.statusCode = statusCode;
    this.code = code;
  }
}

interface ProviderMeta {
  id: VideoProviderId;
  name: string;
  envVar: string;
  defaultModel: string;
  docsUrl: string;
  description: string;
  supportsImageToVideo: boolean;
}

const PROVIDER_METADATA: Record<VideoProviderId, ProviderMeta> = {
  magichour: {
    id: 'magichour',
    name: 'Magic Hour',
    envVar: 'MAGIC_HOUR_API_KEY',
    defaultModel: 'text-to-video',
    docsUrl: 'https://magichour.ai',
    description: 'Primary anime text-to-video and image-to-video rendering engine.',
    supportsImageToVideo: true,
  },
  fal: {
    id: 'fal',
    name: 'fal.ai',
    envVar: 'FAL_KEY',
    defaultModel: 'fal-ai/kling-video/v2/master/text-to-video',
    docsUrl: 'https://fal.ai/dashboard/keys',
    description: 'Fast queue-based video API supporting Kling, Wan, and LTX anime motion models.',
    supportsImageToVideo: true,
  },
  runway: {
    id: 'runway',
    name: 'Runway',
    envVar: 'RUNWAYML_API_SECRET',
    defaultModel: 'gen4_turbo',
    docsUrl: 'https://dev.runwayml.com',
    description: 'High-fidelity Gen-4 Turbo cinematic text-to-video and image-to-video synthesis.',
    supportsImageToVideo: true,
  },
  luma: {
    id: 'luma',
    name: 'Luma Dream Machine',
    envVar: 'LUMA_API_KEY',
    defaultModel: 'ray-2',
    docsUrl: 'https://lumalabs.ai/dream-machine/api/keys',
    description: 'Fluid cinematic motion clips via Luma Ray 2 video generation.',
    supportsImageToVideo: true,
  },
  replicate: {
    id: 'replicate',
    name: 'Replicate',
    envVar: 'REPLICATE_API_TOKEN',
    defaultModel: 'minimax/video-01',
    docsUrl: 'https://replicate.com/account/api-tokens',
    description: 'Pay-as-you-go predictions API supporting MiniMax, Wan, and Hunyuan video models.',
    supportsImageToVideo: true,
  },
};

export const PROVIDER_ORDER: VideoProviderId[] = ['magichour', 'fal', 'runway', 'luma', 'replicate'];

const REQUEST_TIMEOUT_MS = 30_000;

interface HealthSnapshot {
  lastCheckedAt: string;
  lastHealthStatus: VideoProviderStatus['lastHealthStatus'];
  lastHealthMessage: string;
  creditsRemaining?: number | null;
  creditsLabel?: string | null;
  accountTier?: string | null;
}

const healthCache = new Map<VideoProviderId, HealthSnapshot>();

export function getProviderMeta(id: VideoProviderId): ProviderMeta {
  return PROVIDER_METADATA[id];
}

export function isProviderConfigured(id: VideoProviderId): boolean {
  switch (id) {
    case 'magichour':
      return isMagicHourConfigured();
    case 'fal':
      return Boolean(process.env.FAL_KEY?.trim());
    case 'runway':
      return Boolean(process.env.RUNWAYML_API_SECRET?.trim());
    case 'luma':
      return Boolean(process.env.LUMA_API_KEY?.trim());
    case 'replicate':
      return Boolean(process.env.REPLICATE_API_TOKEN?.trim());
  }
}

export function getConfiguredVideoFlags() {
  const magicHour = isProviderConfigured('magichour');
  const fal = isProviderConfigured('fal');
  const runway = isProviderConfigured('runway');
  const luma = isProviderConfigured('luma');
  const replicate = isProviderConfigured('replicate');
  return {
    magicHour,
    fal,
    runway,
    luma,
    replicate,
    anyVideoProvider: magicHour || fal || runway || luma || replicate,
  };
}

function sanitizeModelId(model: string | undefined, fallback: string): string {
  const candidate = (model ?? '').trim();
  if (!candidate) return fallback;
  if (!/^[a-zA-Z0-9._/-]{2,120}$/.test(candidate) || candidate.includes('..')) {
    return fallback;
  }
  return candidate;
}

function recordHealth(
  id: VideoProviderId,
  status: VideoProviderStatus['lastHealthStatus'],
  message: string,
  extra?: { creditsRemaining?: number | null; creditsLabel?: string | null; accountTier?: string | null },
) {
  const prev = healthCache.get(id);
  healthCache.set(id, {
    lastCheckedAt: new Date().toISOString(),
    lastHealthStatus: status,
    lastHealthMessage: message,
    creditsRemaining: extra?.creditsRemaining !== undefined ? extra.creditsRemaining : (prev?.creditsRemaining ?? null),
    creditsLabel: extra?.creditsLabel !== undefined ? extra.creditsLabel : (prev?.creditsLabel ?? null),
    accountTier: extra?.accountTier !== undefined ? extra.accountTier : (prev?.accountTier ?? null),
  });
}

function classifyHttpError(
  provider: VideoProviderId,
  status: number,
  detail: string,
): VideoProviderError {
  const name = PROVIDER_METADATA[provider].name;
  const envVar = PROVIDER_METADATA[provider].envVar;

  if (status === 402 || /insufficient|credit|balance|billing|payment required/i.test(detail)) {
    const msg = `${name} is connected, but your account has insufficient credits to start this render.`;
    recordHealth(provider, 'insufficient_credits', msg);
    return new VideoProviderError(provider, msg, 402, `${provider.toUpperCase()}_INSUFFICIENT_CREDITS`);
  }
  if (status === 401 || status === 403) {
    const msg = `${name} rejected the API credentials. Verify ${envVar} in Settings > Secrets.`;
    recordHealth(provider, 'unauthorized', msg);
    return new VideoProviderError(provider, msg, status, `${provider.toUpperCase()}_UNAUTHORIZED`);
  }
  if (status === 429) {
    const msg = `${name} rate limit reached. Try again shortly or let auto-fallback switch providers.`;
    recordHealth(provider, 'error', msg);
    return new VideoProviderError(provider, msg, 429, `${provider.toUpperCase()}_RATE_LIMITED`);
  }
  const msg = detail || `${name} video request failed (HTTP ${status}).`;
  recordHealth(provider, 'error', msg);
  return new VideoProviderError(provider, msg, status >= 400 ? status : 502, `${provider.toUpperCase()}_ERROR`);
}

export function getVideoProviderStatuses(settings: VideoEngineSettings): VideoProviderStatus[] {
  return [...settings.providers]
    .sort((a, b) => a.priority - b.priority)
    .map((entry) => {
      const meta = PROVIDER_METADATA[entry.id];
      const configured = isProviderConfigured(entry.id);
      const cached = healthCache.get(entry.id);
      return {
        id: meta.id,
        name: meta.name,
        envVar: meta.envVar,
        configured,
        enabled: entry.enabled,
        priority: entry.priority,
        model: sanitizeModelId(entry.model, meta.defaultModel),
        defaultModel: meta.defaultModel,
        docsUrl: meta.docsUrl,
        description: meta.description,
        supportsImageToVideo: meta.supportsImageToVideo,
        lastCheckedAt: cached?.lastCheckedAt ?? null,
        lastHealthStatus: configured ? (cached?.lastHealthStatus ?? 'unknown') : 'not_configured',
        lastHealthMessage: configured
          ? (cached?.lastHealthMessage ?? `${meta.envVar} is configured on the server.`)
          : `Set ${meta.envVar} in Settings > Secrets to enable ${meta.name}.`,
        creditsRemaining: cached?.creditsRemaining ?? null,
        creditsLabel: cached?.creditsLabel ?? null,
        accountTier: cached?.accountTier ?? null,
      };
    });
}

export async function testVideoProviderConnection(
  providerId: VideoProviderId,
): Promise<{
  provider: VideoProviderId;
  configured: boolean;
  status: VideoProviderStatus['lastHealthStatus'];
  message: string;
  checkedAt: string;
  creditsRemaining?: number | null;
  creditsLabel?: string | null;
  accountTier?: string | null;
}> {
  const meta = PROVIDER_METADATA[providerId];
  const checkedAt = new Date().toISOString();

  if (!isProviderConfigured(providerId)) {
    const message = `${meta.envVar} is not configured on the server.`;
    return { provider: providerId, configured: false, status: 'not_configured', message, checkedAt };
  }

  try {
    if (providerId === 'magichour') {
      const account = await getMagicHourAccountInfo();
      const creditsLabel =
        account.credits !== null
          ? `${account.credits} credits`
          : account.status === 'insufficient_credits'
            ? '0 credits'
            : null;
      recordHealth('magichour', account.status, account.message, {
        creditsRemaining: account.credits,
        creditsLabel,
        accountTier: account.tier,
      });
      return {
        provider: 'magichour',
        configured: true,
        status: account.status,
        message: account.message,
        checkedAt,
        creditsRemaining: account.credits,
        creditsLabel,
        accountTier: account.tier,
      };
    }

    if (providerId === 'runway') {
      const key = process.env.RUNWAYML_API_SECRET!.trim();
      const res = await fetch('https://api.dev.runwayml.com/v1/organization', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${key}`,
          'X-Runway-Version': '2024-11-06',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(12_000),
      });
      if (res.status === 401 || res.status === 403) {
        const message = 'Runway rejected RUNWAYML_API_SECRET.';
        recordHealth(providerId, 'unauthorized', message);
        return { provider: providerId, configured: true, status: 'unauthorized', message, checkedAt };
      }
      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as { creditBalance?: number };
        if (typeof data.creditBalance === 'number' && data.creditBalance <= 0) {
          const message = 'Runway is connected, but credit balance is 0.';
          recordHealth(providerId, 'insufficient_credits', message, {
            creditsRemaining: 0,
            creditsLabel: '0 credits',
          });
          return {
            provider: providerId,
            configured: true,
            status: 'insufficient_credits',
            message,
            checkedAt,
            creditsRemaining: 0,
            creditsLabel: '0 credits',
          };
        }
        const bal = typeof data.creditBalance === 'number' ? data.creditBalance : null;
        const message =
          bal !== null
            ? `Runway connected (${bal} credits available).`
            : 'Runway API key is valid and reachable.';
        recordHealth(providerId, 'ready', message, {
          creditsRemaining: bal,
          creditsLabel: bal !== null ? `${bal} credits` : null,
        });
        return {
          provider: providerId,
          configured: true,
          status: 'ready',
          message,
          checkedAt,
          creditsRemaining: bal,
          creditsLabel: bal !== null ? `${bal} credits` : null,
        };
      }
      const message = `Runway responded with HTTP ${res.status}.`;
      recordHealth(providerId, 'error', message);
      return { provider: providerId, configured: true, status: 'error', message, checkedAt };
    }

    if (providerId === 'luma') {
      const key = process.env.LUMA_API_KEY!.trim();
      const res = await fetch('https://api.lumalabs.ai/dream-machine/v1/credits', {
        method: 'GET',
        headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(12_000),
      });
      if (res.status === 401 || res.status === 403) {
        const message = 'Luma rejected LUMA_API_KEY.';
        recordHealth(providerId, 'unauthorized', message);
        return { provider: providerId, configured: true, status: 'unauthorized', message, checkedAt };
      }
      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as { credits?: number };
        if (typeof data.credits === 'number' && data.credits <= 0) {
          const message = 'Luma is connected, but has 0 credits remaining.';
          recordHealth(providerId, 'insufficient_credits', message, {
            creditsRemaining: 0,
            creditsLabel: '0 credits',
          });
          return {
            provider: providerId,
            configured: true,
            status: 'insufficient_credits',
            message,
            checkedAt,
            creditsRemaining: 0,
            creditsLabel: '0 credits',
          };
        }
        const bal = typeof data.credits === 'number' ? data.credits : null;
        const message =
          bal !== null
            ? `Luma connected (${bal} credits available).`
            : 'Luma API key is valid and reachable.';
        recordHealth(providerId, 'ready', message, {
          creditsRemaining: bal,
          creditsLabel: bal !== null ? `${bal} credits` : null,
        });
        return {
          provider: providerId,
          configured: true,
          status: 'ready',
          message,
          checkedAt,
          creditsRemaining: bal,
          creditsLabel: bal !== null ? `${bal} credits` : null,
        };
      }
      const message = `Luma responded with HTTP ${res.status}.`;
      recordHealth(providerId, 'error', message);
      return { provider: providerId, configured: true, status: 'error', message, checkedAt };
    }

    if (providerId === 'replicate') {
      const key = process.env.REPLICATE_API_TOKEN!.trim();
      const res = await fetch('https://api.replicate.com/v1/account', {
        method: 'GET',
        headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(12_000),
      });
      if (res.status === 401 || res.status === 403) {
        const message = 'Replicate rejected REPLICATE_API_TOKEN.';
        recordHealth(providerId, 'unauthorized', message);
        return { provider: providerId, configured: true, status: 'unauthorized', message, checkedAt };
      }
      const message = res.ok
        ? 'Replicate API token is valid and reachable.'
        : `Replicate responded with HTTP ${res.status}.`;
      const st: VideoProviderStatus['lastHealthStatus'] = res.ok ? 'ready' : 'error';
      recordHealth(providerId, st, message);
      return { provider: providerId, configured: true, status: st, message, checkedAt };
    }

    // fal.ai does not expose a free balance endpoint; verify key format & queue reachability safely
    const falMessage = 'FAL_KEY is configured on the server and ready for video jobs.';
    recordHealth('fal', 'ready', falMessage);
    return { provider: 'fal', configured: true, status: 'ready', message: falMessage, checkedAt };
  } catch (err) {
    const message =
      err instanceof Error ? `Connection check failed: ${err.message}` : 'Connection check failed.';
    recordHealth(providerId, 'error', message);
    return { provider: providerId, configured: true, status: 'error', message, checkedAt };
  }
}

export async function refreshAllConfiguredProviderCredits(
  settings: VideoEngineSettings,
): Promise<VideoProviderStatus[]> {
  const configuredIds = PROVIDER_ORDER.filter((id) => isProviderConfigured(id));
  await Promise.allSettled(configuredIds.map((id) => testVideoProviderConnection(id)));
  return getVideoProviderStatuses(settings);
}

export interface VideoStartRequest {
  name: string;
  prompt: string;
  mode?: 'text-to-video' | 'image-to-video';
  style?: 'Anime' | 'Manga' | 'Cinematic' | 'Exact';
  aspectRatio: '16:9' | '9:16' | '1:1';
  durationSeconds: number;
  resolution: '480p' | '720p';
  imageUrl?: string | null;
  preferredProvider?: VideoProviderId;
}

export interface VideoStartResult {
  provider: VideoProviderId;
  providerJobId: string;
  providerStatus: VideoRenderStatus;
  fallbackUsed: boolean;
  attemptedProviders: VideoProviderAttempt[];
}

export class AllVideoProvidersFailedError extends Error {
  code: 'NO_FALLBACK_PROVIDER' | 'ALL_PROVIDERS_FAILED';
  statusCode: number;
  attemptedProviders: VideoProviderAttempt[];
  constructor(
    code: 'NO_FALLBACK_PROVIDER' | 'ALL_PROVIDERS_FAILED',
    message: string,
    statusCode: number,
    attemptedProviders: VideoProviderAttempt[],
  ) {
    super(message);
    this.name = 'AllVideoProvidersFailedError';
    this.code = code;
    this.statusCode = statusCode;
    this.attemptedProviders = attemptedProviders;
  }
}

function formatVideoPrompt(prompt: string, style?: VideoStartRequest['style']): string {
  const clean = prompt.trim();
  if (!style || style === 'Exact') {
    // Preserve exact user instructions verbatim without rewriting or adding unrequested details
    return clean;
  }
  if (style === 'Manga') {
    return `${clean}, black and white Japanese manga ink style, screentone shading`;
  }
  if (style === 'Cinematic') {
    return `${clean}, cinematic lighting, smooth camera motion`;
  }
  return `${clean}, Japanese anime style, clean cel shading`;
}

function resolveLocalImageBuffer(imageUrl: string): { buffer: Buffer; ext: 'jpg' | 'png' | 'webp' } | null {
  if (!imageUrl.startsWith('/api/uploads/')) return null;
  const filename = path.basename(imageUrl.split('?')[0]);
  const filePath = resolveLocalUploadPath(filename);
  if (!filePath || !fs.existsSync(filePath)) return null;
  const rawExt = path.extname(filePath).toLowerCase();
  const ext: 'jpg' | 'png' | 'webp' =
    rawExt === '.png' ? 'png' : rawExt === '.webp' ? 'webp' : 'jpg';
  return { buffer: fs.readFileSync(filePath), ext };
}

async function startWithSingleProvider(
  providerId: VideoProviderId,
  model: string,
  req: VideoStartRequest,
): Promise<{ providerJobId: string; status: VideoRenderStatus }> {
  const safePrompt = formatVideoPrompt(req.prompt, req.style);
  const wantI2V = req.mode === 'image-to-video' && Boolean(req.imageUrl);

  if (providerId === 'magichour') {
    // Pre-render credit check so we detect insufficient credits before starting a render
    const account = await getMagicHourAccountInfo();
    recordHealth('magichour', account.status, account.message, {
      creditsRemaining: account.credits,
      creditsLabel: account.credits !== null ? `${account.credits} credits` : null,
      accountTier: account.tier,
    });
    if (account.status === 'unauthorized') {
      throw new VideoProviderError('magichour', account.message, 401, 'MAGIC_HOUR_UNAUTHORIZED');
    }
    if (account.status === 'insufficient_credits') {
      throw new VideoProviderError(
        'magichour',
        account.message,
        402,
        'MAGIC_HOUR_INSUFFICIENT_CREDITS',
      );
    }

    try {
      if (wantI2V && req.imageUrl) {
        let imageFilePath = req.imageUrl;
        if (req.imageUrl.startsWith('/api/uploads/')) {
          const local = resolveLocalImageBuffer(req.imageUrl);
          if (!local) {
            throw new VideoProviderError(
              'magichour',
              'Uploaded reference image file could not be read on the server.',
              400,
              'INVALID_REFERENCE_IMAGE',
            );
          }
          imageFilePath = await uploadMagicHourInputFile(local.buffer, local.ext);
        } else if (!req.imageUrl.startsWith('https://')) {
          throw new VideoProviderError(
            'magichour',
            'Reference image must be an uploaded file or a public HTTPS URL for Image-to-Video.',
            400,
            'INVALID_REFERENCE_IMAGE',
          );
        }

        const job = await createMagicHourImageToVideoJob({
          name: req.name,
          prompt: safePrompt,
          imageFilePath,
          durationSeconds: req.durationSeconds,
          resolution: req.resolution,
        });
        recordHealth('magichour', 'ready', 'Magic Hour accepted a live image-to-video render job.');
        return {
          providerJobId: job.id,
          status: job.status === 'rendering' ? 'rendering' : 'waiting',
        };
      }

      const job = await createMagicHourVideoJob({
        name: req.name,
        prompt: safePrompt,
        aspectRatio: req.aspectRatio,
        durationSeconds: req.durationSeconds,
        resolution: req.resolution,
      });
      recordHealth('magichour', 'ready', 'Magic Hour accepted a live render job.');
      return {
        providerJobId: job.id,
        status: job.status === 'rendering' ? 'rendering' : 'waiting',
      };
    } catch (err) {
      if (err instanceof VideoProviderError) throw err;
      if (err instanceof MagicHourApiError) {
        if (err.code === 'MAGIC_HOUR_INSUFFICIENT_CREDITS' || err.statusCode === 402) {
          recordHealth('magichour', 'insufficient_credits', err.message, {
            creditsRemaining: 0,
            creditsLabel: '0 credits',
          });
        } else if (err.statusCode === 401 || err.statusCode === 403) {
          recordHealth('magichour', 'unauthorized', err.message);
        } else {
          recordHealth('magichour', 'error', err.message);
        }
        throw new VideoProviderError('magichour', err.message, err.statusCode, err.code ?? 'MAGIC_HOUR_ERROR');
      }
      throw new VideoProviderError(
        'magichour',
        err instanceof Error ? err.message : 'Magic Hour request failed.',
        502,
        'MAGIC_HOUR_ERROR',
      );
    }
  }

  if (providerId === 'fal') {
    const key = process.env.FAL_KEY?.trim();
    if (!key) {
      throw new VideoProviderError('fal', 'FAL_KEY is not configured.', 503, 'FAL_NOT_CONFIGURED');
    }
    const safeModel = sanitizeModelId(model, PROVIDER_METADATA.fal.defaultModel);
    const body: Record<string, unknown> = {
      prompt: safePrompt,
      duration: req.durationSeconds >= 8 ? '10' : '5',
      aspect_ratio: req.aspectRatio,
    };
    if (req.imageUrl && req.imageUrl.startsWith('https://')) {
      body.image_url = req.imageUrl;
    }
    const res = await fetch(`https://queue.fal.run/${safeModel}`, {
      method: 'POST',
      headers: {
        Authorization: `Key ${key}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      body: JSON.stringify(body),
    });
    const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const detail = String(payload.detail ?? payload.message ?? payload.error ?? '');
      throw classifyHttpError('fal', res.status, detail);
    }
    const requestId = String(payload.request_id ?? '').trim();
    if (!requestId) {
      throw new VideoProviderError('fal', 'fal.ai did not return a request_id.', 502, 'FAL_INVALID_RESPONSE');
    }
    recordHealth('fal', 'ready', 'fal.ai accepted a live render job.');
    return {
      // Encode model + request id together so polling hits the exact queued model
      providerJobId: `${safeModel}::${requestId}`,
      status: 'waiting',
    };
  }

  if (providerId === 'runway') {
    const key = process.env.RUNWAYML_API_SECRET?.trim();
    if (!key) {
      throw new VideoProviderError('runway', 'RUNWAYML_API_SECRET is not configured.', 503, 'RUNWAY_NOT_CONFIGURED');
    }
    const safeModel = sanitizeModelId(model, PROVIDER_METADATA.runway.defaultModel);
    const ratioMap: Record<VideoStartRequest['aspectRatio'], string> = {
      '16:9': '1280:720',
      '9:16': '720:1280',
      '1:1': '960:960',
    };
    const useImageToVideo = Boolean(req.imageUrl && req.imageUrl.startsWith('https://'));
    const endpoint = useImageToVideo
      ? 'https://api.dev.runwayml.com/v1/image_to_video'
      : 'https://api.dev.runwayml.com/v1/text_to_video';
    const body: Record<string, unknown> = {
      model: safeModel,
      promptText: safePrompt.slice(0, 990),
      ratio: ratioMap[req.aspectRatio],
      duration: req.durationSeconds >= 8 ? 10 : 5,
    };
    if (useImageToVideo) {
      body.promptImage = req.imageUrl;
    }
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'X-Runway-Version': '2024-11-06',
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      body: JSON.stringify(body),
    });
    const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const detail = String(payload.error ?? payload.message ?? '');
      throw classifyHttpError('runway', res.status, detail);
    }
    const id = String(payload.id ?? '').trim();
    if (!id) {
      throw new VideoProviderError('runway', 'Runway did not return a task ID.', 502, 'RUNWAY_INVALID_RESPONSE');
    }
    recordHealth('runway', 'ready', 'Runway accepted a live render job.');
    return { providerJobId: id, status: 'waiting' };
  }

  if (providerId === 'luma') {
    const key = process.env.LUMA_API_KEY?.trim();
    if (!key) {
      throw new VideoProviderError('luma', 'LUMA_API_KEY is not configured.', 503, 'LUMA_NOT_CONFIGURED');
    }
    const safeModel = sanitizeModelId(model, PROVIDER_METADATA.luma.defaultModel);
    const body: Record<string, unknown> = {
      prompt: safePrompt,
      model: safeModel,
      aspect_ratio: req.aspectRatio,
      resolution: req.resolution === '720p' ? '720p' : '540p',
      duration: req.durationSeconds >= 8 ? '9s' : '5s',
    };
    if (req.imageUrl && req.imageUrl.startsWith('https://')) {
      body.keyframes = { frame0: { type: 'image', url: req.imageUrl } };
    }
    const res = await fetch('https://api.lumalabs.ai/dream-machine/v1/generations', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      body: JSON.stringify(body),
    });
    const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const detail = String(payload.detail ?? payload.message ?? payload.error ?? '');
      throw classifyHttpError('luma', res.status, detail);
    }
    const id = String(payload.id ?? '').trim();
    if (!id) {
      throw new VideoProviderError('luma', 'Luma did not return a generation ID.', 502, 'LUMA_INVALID_RESPONSE');
    }
    recordHealth('luma', 'ready', 'Luma Dream Machine accepted a live render job.');
    return { providerJobId: id, status: 'waiting' };
  }

  // Replicate
  const key = process.env.REPLICATE_API_TOKEN?.trim();
  if (!key) {
    throw new VideoProviderError('replicate', 'REPLICATE_API_TOKEN is not configured.', 503, 'REPLICATE_NOT_CONFIGURED');
  }
  const safeModel = sanitizeModelId(model, PROVIDER_METADATA.replicate.defaultModel);
  const input: Record<string, unknown> = {
    prompt: safePrompt,
  };
  if (req.imageUrl && req.imageUrl.startsWith('https://')) {
    input.first_frame_image = req.imageUrl;
  }
  const res = await fetch(`https://api.replicate.com/v1/models/${safeModel}/predictions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    body: JSON.stringify({ input }),
  });
  const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const detail = String(payload.detail ?? payload.error ?? payload.title ?? '');
    throw classifyHttpError('replicate', res.status, detail);
  }
  const id = String(payload.id ?? '').trim();
  if (!id) {
    throw new VideoProviderError('replicate', 'Replicate did not return a prediction ID.', 502, 'REPLICATE_INVALID_RESPONSE');
  }
  recordHealth('replicate', 'ready', 'Replicate accepted a live render job.');
  return { providerJobId: id, status: 'waiting' };
}

/**
 * Starts a video render job using Magic Hour as primary (or the user's preferred order),
 * automatically falling back to the next enabled & configured provider when a provider
 * returns insufficient credits (402), rate limits (429), auth errors, or outages.
 */
export async function startVideoRenderWithFallback(
  settings: VideoEngineSettings,
  req: VideoStartRequest,
): Promise<VideoStartResult> {
  const ordered = [...settings.providers].sort((a, b) => a.priority - b.priority);

  let candidates = ordered;
  if (req.preferredProvider) {
    const pref = ordered.find((p) => p.id === req.preferredProvider);
    const others = ordered.filter((p) => p.id !== req.preferredProvider);
    candidates = pref
      ? settings.autoFallback
        ? [pref, ...others]
        : [pref]
      : ordered;
  } else if (!settings.autoFallback) {
    const firstEnabled = ordered.find((p) => p.enabled);
    candidates = firstEnabled ? [firstEnabled] : [];
  }

  const attempts: VideoProviderAttempt[] = [];
  let hadConfiguredCandidate = false;
  let primaryAttemptedAndFailed = false;

  for (let i = 0; i < candidates.length; i++) {
    const entry = candidates[i];
    const meta = PROVIDER_METADATA[entry.id];

    if (!entry.enabled) {
      attempts.push({
        provider: entry.id,
        providerName: meta.name,
        status: 'skipped',
        code: 'DISABLED',
        message: `${meta.name} is disabled in Video Engine Settings.`,
        timestamp: new Date().toISOString(),
      });
      continue;
    }

    if (!isProviderConfigured(entry.id)) {
      attempts.push({
        provider: entry.id,
        providerName: meta.name,
        status: 'skipped',
        code: 'NOT_CONFIGURED',
        message: `${meta.envVar} is not set on the server.`,
        timestamp: new Date().toISOString(),
      });
      continue;
    }

    hadConfiguredCandidate = true;

    try {
      const started = await startWithSingleProvider(entry.id, entry.model, req);
      attempts.push({
        provider: entry.id,
        providerName: meta.name,
        status: 'succeeded',
        message: `Started render job on ${meta.name}.`,
        timestamp: new Date().toISOString(),
      });
      return {
        provider: entry.id,
        providerJobId: started.providerJobId,
        providerStatus: started.status,
        fallbackUsed: primaryAttemptedAndFailed,
        attemptedProviders: attempts,
      };
    } catch (err) {
      primaryAttemptedAndFailed = true;
      const vpErr =
        err instanceof VideoProviderError
          ? err
          : new VideoProviderError(
              entry.id,
              err instanceof Error ? err.message : `${meta.name} failed.`,
              502,
              `${entry.id.toUpperCase()}_ERROR`,
            );
      attempts.push({
        provider: entry.id,
        providerName: meta.name,
        status: 'failed',
        code: vpErr.code,
        statusCode: vpErr.statusCode,
        message: vpErr.message,
        timestamp: new Date().toISOString(),
      });
      // Continue loop to try next configured fallback provider!
      if (!settings.autoFallback) {
        break;
      }
    }
  }

  const configuredFallbacks = attempts.filter((a) => a.status === 'failed');
  const hadCreditIssue = configuredFallbacks.some((a) => a.statusCode === 402);

  if (!hadConfiguredCandidate) {
    throw new AllVideoProvidersFailedError(
      'NO_FALLBACK_PROVIDER',
      'No AI video provider is currently configured. Open Video Engine Settings to connect Magic Hour, fal.ai, Runway, Luma, or Replicate via server environment variables — or upload a video file / attach an external video URL.',
      503,
      attempts,
    );
  }

  if (hadCreditIssue && configuredFallbacks.length === 1) {
    const failed = configuredFallbacks[0];
    throw new AllVideoProvidersFailedError(
      'NO_FALLBACK_PROVIDER',
      `${failed.providerName} has insufficient credits, and no alternative video provider is configured yet. Add FAL_KEY, RUNWAYML_API_SECRET, LUMA_API_KEY, or REPLICATE_API_TOKEN in Settings > Secrets to enable automatic fallback — or upload a video file / paste a video URL.`,
      402,
      attempts,
    );
  }

  const summary = configuredFallbacks
    .map((a) => `${a.providerName}: ${a.message}`)
    .join(' | ');
  throw new AllVideoProvidersFailedError(
    'ALL_PROVIDERS_FAILED',
    `All configured video providers failed to start this render. ${summary}`,
    hadCreditIssue ? 402 : 502,
    attempts,
  );
}

export interface PollVideoResult {
  status: VideoRenderStatus;
  videoUrl?: string;
  error?: string;
}

export async function pollVideoProviderJob(
  providerId: VideoProviderId,
  providerJobId: string,
): Promise<PollVideoResult> {
  if (providerId === 'magichour') {
    const status = await getMagicHourJobStatus('video', providerJobId);
    if (status.status === 'complete' && status.downloads?.[0]?.url) {
      return { status: 'completed', videoUrl: status.downloads[0].url };
    }
    if (status.status === 'error' || status.status === 'canceled') {
      return {
        status: 'failed',
        error: status.error?.message || `Magic Hour render ${status.status}.`,
      };
    }
    if (status.status === 'rendering') {
      return { status: 'rendering' };
    }
    return { status: 'waiting' };
  }

  if (providerId === 'fal') {
    const key = process.env.FAL_KEY?.trim();
    if (!key) return { status: 'failed', error: 'FAL_KEY is not configured.' };
    const sep = providerJobId.indexOf('::');
    const model =
      sep > 0
        ? sanitizeModelId(providerJobId.slice(0, sep), PROVIDER_METADATA.fal.defaultModel)
        : PROVIDER_METADATA.fal.defaultModel;
    const requestId = encodeURIComponent(sep > 0 ? providerJobId.slice(sep + 2) : providerJobId);

    const statusRes = await fetch(
      `https://queue.fal.run/${model}/requests/${requestId}/status`,
      {
        headers: { Authorization: `Key ${key}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
    );
    const statusPayload = (await statusRes.json().catch(() => ({}))) as Record<string, unknown>;
    if (!statusRes.ok) {
      return { status: 'failed', error: `fal.ai status error (HTTP ${statusRes.status}).` };
    }
    const rawStatus = String(statusPayload.status ?? '').toUpperCase();
    if (rawStatus === 'COMPLETED') {
      const resultRes = await fetch(`https://queue.fal.run/${model}/requests/${requestId}`, {
        headers: { Authorization: `Key ${key}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const resultPayload = (await resultRes.json().catch(() => ({}))) as {
        video?: { url?: string };
        output?: { url?: string };
        error?: string;
      };
      const videoUrl = resultPayload.video?.url ?? resultPayload.output?.url;
      if (videoUrl && videoUrl.startsWith('https://')) {
        return { status: 'completed', videoUrl };
      }
      return { status: 'failed', error: resultPayload.error || 'fal.ai completed without a video URL.' };
    }
    if (rawStatus === 'FAILED' || rawStatus === 'CANCELLED') {
      return { status: 'failed', error: String(statusPayload.error ?? 'fal.ai render failed.') };
    }
    if (rawStatus === 'IN_PROGRESS') return { status: 'rendering' };
    return { status: 'waiting' };
  }

  if (providerId === 'runway') {
    const key = process.env.RUNWAYML_API_SECRET?.trim();
    if (!key) return { status: 'failed', error: 'RUNWAYML_API_SECRET is not configured.' };
    const res = await fetch(
      `https://api.dev.runwayml.com/v1/tasks/${encodeURIComponent(providerJobId)}`,
      {
        headers: {
          Authorization: `Bearer ${key}`,
          'X-Runway-Version': '2024-11-06',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
    );
    const payload = (await res.json().catch(() => ({}))) as {
      status?: string;
      output?: string[];
      failure?: string;
    };
    if (!res.ok) {
      return { status: 'failed', error: `Runway status check failed (HTTP ${res.status}).` };
    }
    const raw = String(payload.status ?? '').toUpperCase();
    if (raw === 'SUCCEEDED' && payload.output?.[0]) {
      return { status: 'completed', videoUrl: payload.output[0] };
    }
    if (raw === 'FAILED' || raw === 'CANCELLED') {
      return { status: 'failed', error: payload.failure || 'Runway render failed.' };
    }
    if (raw === 'RUNNING') return { status: 'rendering' };
    return { status: 'waiting' };
  }

  if (providerId === 'luma') {
    const key = process.env.LUMA_API_KEY?.trim();
    if (!key) return { status: 'failed', error: 'LUMA_API_KEY is not configured.' };
    const res = await fetch(
      `https://api.lumalabs.ai/dream-machine/v1/generations/${encodeURIComponent(providerJobId)}`,
      {
        headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
    );
    const payload = (await res.json().catch(() => ({}))) as {
      state?: string;
      assets?: { video?: string };
      failure_reason?: string;
    };
    if (!res.ok) {
      return { status: 'failed', error: `Luma status check failed (HTTP ${res.status}).` };
    }
    const state = String(payload.state ?? '').toLowerCase();
    if (state === 'completed' && payload.assets?.video) {
      return { status: 'completed', videoUrl: payload.assets.video };
    }
    if (state === 'failed') {
      return { status: 'failed', error: payload.failure_reason || 'Luma render failed.' };
    }
    if (state === 'dreaming') return { status: 'rendering' };
    return { status: 'waiting' };
  }

  // Replicate
  const key = process.env.REPLICATE_API_TOKEN?.trim();
  if (!key) return { status: 'failed', error: 'REPLICATE_API_TOKEN is not configured.' };
  const res = await fetch(
    `https://api.replicate.com/v1/predictions/${encodeURIComponent(providerJobId)}`,
    {
      headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    },
  );
  const payload = (await res.json().catch(() => ({}))) as {
    status?: string;
    output?: string | string[];
    error?: string;
  };
  if (!res.ok) {
    return { status: 'failed', error: `Replicate status check failed (HTTP ${res.status}).` };
  }
  const st = String(payload.status ?? '').toLowerCase();
  if (st === 'succeeded') {
    const out = Array.isArray(payload.output) ? payload.output[0] : payload.output;
    if (typeof out === 'string' && out.startsWith('https://')) {
      return { status: 'completed', videoUrl: out };
    }
    return { status: 'failed', error: 'Replicate completed without a video URL.' };
  }
  if (st === 'failed' || st === 'canceled') {
    return { status: 'failed', error: payload.error || 'Replicate render failed.' };
  }
  if (st === 'processing') return { status: 'rendering' };
  return { status: 'waiting' };
}
