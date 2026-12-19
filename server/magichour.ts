import { randomUUID } from 'crypto';

const MAGIC_HOUR_BASE = 'https://api.magichour.ai/v1';
const REQUEST_TIMEOUT_MS = 30_000;

export class MagicHourApiError extends Error {
  statusCode: number;
  code?: string;
  constructor(message: string, statusCode = 500, code?: string) {
    super(message);
    this.name = 'MagicHourApiError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function isMagicHourConfigured(): boolean {
  return Boolean(process.env.MAGIC_HOUR_API_KEY?.trim());
}

function getHeaders(includeIdempotency = false): HeadersInit {
  const apiKey = process.env.MAGIC_HOUR_API_KEY?.trim();
  if (!apiKey) {
    throw new MagicHourApiError(
      'MAGIC_HOUR_API_KEY is not configured in environment variables.',
      503,
      'MAGIC_HOUR_NOT_CONFIGURED',
    );
  }
  return {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...(includeIdempotency ? { 'Idempotency-Key': randomUUID() } : {}),
  };
}

function mapMagicHourError(
  resStatus: number,
  payload: Record<string, unknown>,
  fallback: string,
): MagicHourApiError {
  const detail =
    (typeof payload.message === 'string' && payload.message) ||
    (typeof payload.error === 'string' && payload.error) ||
    fallback;

  if (resStatus === 401 || resStatus === 403) {
    return new MagicHourApiError(
      'Invalid or unauthorized MAGIC_HOUR_API_KEY. Verify your key and permissions in Settings > Secrets.',
      resStatus,
      'MAGIC_HOUR_UNAUTHORIZED',
    );
  }
  if (resStatus === 402 || /insufficient|credit|balance/i.test(detail)) {
    return new MagicHourApiError(
      'Magic Hour is connected, but your account has insufficient credits to start this render. Add credits in Magic Hour or configure a backup video provider in Video Engine Settings.',
      402,
      'MAGIC_HOUR_INSUFFICIENT_CREDITS',
    );
  }
  if (resStatus === 429) {
    return new MagicHourApiError(
      'Magic Hour rate limit reached. Please wait a moment and try again.',
      429,
      'MAGIC_HOUR_RATE_LIMITED',
    );
  }
  return new MagicHourApiError(detail, resStatus >= 400 ? resStatus : 502);
}

export interface MagicHourAccountInfo {
  ok: boolean;
  credits: number | null;
  tier: string | null;
  status: 'ready' | 'insufficient_credits' | 'unauthorized' | 'error';
  message: string;
}

/**
 * Checks Magic Hour authentication, permissions, and available credit balance via GET /v1/account
 * without spending any credits or exposing API keys.
 */
export async function getMagicHourAccountInfo(): Promise<MagicHourAccountInfo> {
  if (!isMagicHourConfigured()) {
    return {
      ok: false,
      credits: null,
      tier: null,
      status: 'error',
      message: 'MAGIC_HOUR_API_KEY is not configured.',
    };
  }
  try {
    const res = await fetch(`${MAGIC_HOUR_BASE}/account`, {
      method: 'GET',
      headers: getHeaders(false),
      signal: AbortSignal.timeout(12_000),
    });
    const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        credits: null,
        tier: null,
        status: 'unauthorized',
        message: 'Magic Hour rejected MAGIC_HOUR_API_KEY. Verify key permissions in Settings > Secrets.',
      };
    }

    if (res.status === 402) {
      return {
        ok: false,
        credits: 0,
        tier: null,
        status: 'insufficient_credits',
        message: 'Magic Hour account reports 0 available credits.',
      };
    }

    if (res.ok) {
      const rawCredits =
        typeof payload.credits === 'number'
          ? payload.credits
          : typeof payload.credit_balance === 'number'
            ? payload.credit_balance
            : typeof payload.available_credits === 'number'
              ? payload.available_credits
              : typeof payload.balance === 'number'
                ? payload.balance
                : null;
      const tier =
        typeof payload.tier === 'string'
          ? payload.tier
          : typeof payload.plan === 'string'
            ? payload.plan
            : null;

      if (rawCredits !== null && rawCredits <= 0) {
        return {
          ok: true,
          credits: rawCredits,
          tier,
          status: 'insufficient_credits',
          message: `Magic Hour is connected${tier ? ` (${tier})` : ''}, but your account has ${rawCredits} credits remaining.`,
        };
      }
      return {
        ok: true,
        credits: rawCredits,
        tier,
        status: 'ready',
        message:
          rawCredits !== null
            ? `Magic Hour connected (${rawCredits} credits available${tier ? ` · ${tier}` : ''}).`
            : `Magic Hour API key is valid and reachable${tier ? ` (${tier})` : ''}.`,
      };
    }

    // Fallback check if /v1/account isn't enabled on this key scope
    const fallbackRes = await fetch(`${MAGIC_HOUR_BASE}/video-projects?limit=1`, {
      method: 'GET',
      headers: getHeaders(false),
      signal: AbortSignal.timeout(10_000),
    });
    if (fallbackRes.status === 401 || fallbackRes.status === 403) {
      return {
        ok: false,
        credits: null,
        tier: null,
        status: 'unauthorized',
        message: 'Magic Hour rejected MAGIC_HOUR_API_KEY.',
      };
    }
    if (fallbackRes.ok) {
      return {
        ok: true,
        credits: null,
        tier: null,
        status: 'ready',
        message: 'Magic Hour API key is valid, but credit balance is not returned by this account endpoint.',
      };
    }
    return {
      ok: false,
      credits: null,
      tier: null,
      status: 'error',
      message: `Magic Hour account check responded with HTTP ${res.status}.`,
    };
  } catch (err) {
    return {
      ok: false,
      credits: null,
      tier: null,
      status: 'error',
      message: err instanceof Error ? `Magic Hour check failed: ${err.message}` : 'Magic Hour check failed.',
    };
  }
}

export interface MagicHourJobResponse {
  id: string;
  status: string;
  credits_charged?: number;
}

export interface MagicHourProjectStatus {
  id: string;
  status: 'queued' | 'rendering' | 'complete' | 'error' | 'canceled' | string;
  downloads?: Array<{ url: string; expires_at?: string }>;
  error?: { code?: string; message?: string };
}

/**
 * Uploads a local image buffer directly to Magic Hour storage via POST /v1/files/upload-url
 * so mobile/desktop uploaded character images can be used in Image-to-Video without public hosting.
 */
export async function uploadMagicHourInputFile(
  buffer: Buffer,
  extension: 'jpg' | 'png' | 'webp',
): Promise<string> {
  const mime =
    extension === 'png' ? 'image/png' : extension === 'webp' ? 'image/webp' : 'image/jpeg';

  const urlRes = await fetch(`${MAGIC_HOUR_BASE}/files/upload-urls`, {
    method: 'POST',
    headers: getHeaders(false),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    body: JSON.stringify({
      items: [
        {
          type: 'image',
          extension,
        },
      ],
    }),
  });
  const urlPayload = (await urlRes.json().catch(() => ({}))) as {
    items?: Array<{ upload_url?: string; file_path?: string }>;
    message?: string;
    error?: string;
  };
  if (!urlRes.ok) {
    throw mapMagicHourError(
      urlRes.status,
      urlPayload as Record<string, unknown>,
      `Magic Hour file upload initialization failed (${urlRes.status}).`,
    );
  }
  const item = urlPayload.items?.[0];
  if (!item?.upload_url || !item.file_path) {
    throw new MagicHourApiError('Magic Hour did not return an upload URL for the reference image.', 502);
  }

  const putRes = await fetch(item.upload_url, {
    method: 'PUT',
    headers: { 'Content-Type': mime },
    body: new Uint8Array(buffer),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!putRes.ok) {
    throw new MagicHourApiError(`Failed to upload reference image to Magic Hour (HTTP ${putRes.status}).`, 502);
  }
  return item.file_path;
}

export async function createMagicHourImageJob(input: {
  name: string;
  prompt: string;
  aspectRatio: '16:9' | '1:1' | '9:16' | '4:3' | '3:4';
  resolution?: '640px' | '1k' | '2k';
  exactPrompt?: boolean;
}): Promise<MagicHourJobResponse> {
  const promptText = input.exactPrompt
    ? input.prompt.trim()
    : `${input.prompt.trim()}, clean cel-shaded lineart, cinematic lighting, no text, no watermark`;

  const res = await fetch(`${MAGIC_HOUR_BASE}/ai-image-generator`, {
    method: 'POST',
    headers: getHeaders(true),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    body: JSON.stringify({
      name: input.name.slice(0, 80),
      image_count: 1,
      aspect_ratio: input.aspectRatio,
      resolution: input.resolution ?? '1k',
      style: {
        prompt: promptText,
      },
    }),
  });

  const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw mapMagicHourError(res.status, payload, `Magic Hour image request failed (${res.status}).`);
  }

  const id = String(payload.id ?? '').trim();
  if (!id) {
    throw new MagicHourApiError('Magic Hour did not return a job ID for the image render.', 502);
  }

  return {
    id,
    status: String(payload.status ?? 'queued'),
    credits_charged: typeof payload.credits_charged === 'number' ? payload.credits_charged : undefined,
  };
}

export async function createMagicHourVideoJob(input: {
  name: string;
  prompt: string;
  aspectRatio: '16:9' | '9:16' | '1:1';
  durationSeconds?: number;
  resolution?: '480p' | '720p';
}): Promise<MagicHourJobResponse> {
  const res = await fetch(`${MAGIC_HOUR_BASE}/text-to-video`, {
    method: 'POST',
    headers: getHeaders(true),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    body: JSON.stringify({
      name: input.name.slice(0, 80),
      end_seconds: input.durationSeconds ?? 5,
      aspect_ratio: input.aspectRatio,
      resolution: input.resolution ?? '480p',
      style: {
        prompt: input.prompt.trim(),
      },
    }),
  });

  const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw mapMagicHourError(res.status, payload, `Magic Hour video request failed (${res.status}).`);
  }

  const id = String(payload.id ?? '').trim();
  if (!id) {
    throw new MagicHourApiError('Magic Hour did not return a job ID for the video render.', 502);
  }

  return {
    id,
    status: String(payload.status ?? 'queued'),
    credits_charged: typeof payload.credits_charged === 'number' ? payload.credits_charged : undefined,
  };
}

export async function createMagicHourImageToVideoJob(input: {
  name: string;
  prompt: string;
  imageFilePath: string;
  durationSeconds?: number;
  resolution?: '480p' | '720p';
}): Promise<MagicHourJobResponse> {
  const res = await fetch(`${MAGIC_HOUR_BASE}/image-to-video`, {
    method: 'POST',
    headers: getHeaders(true),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    body: JSON.stringify({
      name: input.name.slice(0, 80),
      end_seconds: input.durationSeconds ?? 5,
      resolution: input.resolution ?? '720p',
      assets: {
        image_file_path: input.imageFilePath,
      },
      style: {
        prompt: input.prompt.trim(),
        high_quality: true,
      },
    }),
  });

  const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw mapMagicHourError(
      res.status,
      payload,
      `Magic Hour image-to-video request failed (${res.status}).`,
    );
  }

  const id = String(payload.id ?? '').trim();
  if (!id) {
    throw new MagicHourApiError(
      'Magic Hour did not return a job ID for the image-to-video render.',
      502,
    );
  }

  return {
    id,
    status: String(payload.status ?? 'queued'),
    credits_charged: typeof payload.credits_charged === 'number' ? payload.credits_charged : undefined,
  };
}

export async function getMagicHourJobStatus(
  type: 'image' | 'video',
  jobId: string,
): Promise<MagicHourProjectStatus> {
  const segment = type === 'image' ? 'image-projects' : 'video-projects';
  const safeId = encodeURIComponent(jobId);
  const res = await fetch(`${MAGIC_HOUR_BASE}/${segment}/${safeId}`, {
    method: 'GET',
    headers: getHeaders(false),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw mapMagicHourError(res.status, payload, `Magic Hour status check failed (${res.status}).`);
  }

  return payload as unknown as MagicHourProjectStatus;
}
