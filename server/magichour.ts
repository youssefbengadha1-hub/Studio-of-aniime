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

function mapMagicHourError(resStatus: number, payload: Record<string, unknown>, fallback: string): MagicHourApiError {
  const detail =
    (typeof payload.message === 'string' && payload.message) ||
    (typeof payload.error === 'string' && payload.error) ||
    fallback;

  if (resStatus === 401 || resStatus === 403) {
    return new MagicHourApiError(
      'Invalid MAGIC_HOUR_API_KEY. Please verify your key in Settings > Secrets or deployment environment variables.',
      resStatus,
      'MAGIC_HOUR_UNAUTHORIZED',
    );
  }
  if (resStatus === 402) {
    return new MagicHourApiError(
      'Magic Hour account has insufficient credits to start this render.',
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

export async function createMagicHourImageJob(input: {
  name: string;
  prompt: string;
  aspectRatio: '16:9' | '1:1' | '9:16' | '4:3' | '3:4';
  resolution?: '640px' | '1k' | '2k';
}): Promise<MagicHourJobResponse> {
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
        prompt: `${input.prompt}, high-budget Japanese anime illustration, clean cel-shaded lineart, cinematic lighting, no text, no watermark`,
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
        prompt: `${input.prompt}, smooth Japanese anime cinematography, fluid cel animation, atmospheric lighting, no subtitles, no watermark`,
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
