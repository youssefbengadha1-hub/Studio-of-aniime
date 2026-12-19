import { put } from '@vercel/blob';

const ALLOWED_MEDIA_HOST_SUFFIXES = [
  'magichour.ai',
  'public.blob.vercel-storage.com',
  'blob.vercel-storage.com',
  'r2.cloudflarestorage.com',
  'amazonaws.com',
  'cloudfront.net',
];

const MAX_MEDIA_BYTES = 50 * 1024 * 1024; // 50 MB safety cap

export function isVercelBlobEnabled(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim());
}

export function isAllowedRemoteMediaUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return ALLOWED_MEDIA_HOST_SUFFIXES.some(
      (suffix) => host === suffix || host.endsWith(`.${suffix}`),
    );
  } catch {
    return false;
  }
}

export async function persistMediaToVercelBlob(
  remoteUrl: string,
  filename: string,
): Promise<{ url: string; storage: 'blob' | 'external' }> {
  if (!isVercelBlobEnabled() || !isAllowedRemoteMediaUrl(remoteUrl)) {
    return { url: remoteUrl, storage: 'external' };
  }

  try {
    const response = await fetch(remoteUrl, {
      signal: AbortSignal.timeout(25_000),
    });
    if (!response.ok) {
      return { url: remoteUrl, storage: 'external' };
    }
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (!contentType.startsWith('image/') && !contentType.startsWith('video/')) {
      return { url: remoteUrl, storage: 'external' };
    }
    const contentLength = Number(response.headers.get('content-length') || 0);
    if (contentLength > MAX_MEDIA_BYTES) {
      return { url: remoteUrl, storage: 'external' };
    }
    const arrayBuffer = await response.arrayBuffer();
    if (arrayBuffer.byteLength > MAX_MEDIA_BYTES) {
      return { url: remoteUrl, storage: 'external' };
    }
    const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
    const blob = await put(`anime-studio/${Date.now()}-${safeName}`, arrayBuffer, {
      access: 'public',
      contentType,
      token: process.env.BLOB_READ_WRITE_TOKEN,
    });
    return { url: blob.url, storage: 'blob' };
  } catch (err) {
    console.error('Vercel Blob upload skipped due to error:', err);
    return { url: remoteUrl, storage: 'external' };
  }
}
