import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { put } from '@vercel/blob';

export const UPLOADS_DIR = path.resolve(process.cwd(), '.data', 'uploads');
const MAX_UPLOAD_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB max image upload

const MAX_UPLOAD_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MB max video upload

const ALLOWED_MEDIA_HOST_SUFFIXES = [
  'magichour.ai',
  'fal.media',
  'fal.run',
  'runwayml.com',
  'lumalabs.ai',
  'cdn-luma.com',
  'replicate.delivery',
  'public.blob.vercel-storage.com',
  'blob.vercel-storage.com',
  'r2.cloudflarestorage.com',
  'amazonaws.com',
  'cloudfront.net',
];

const MAX_MEDIA_BYTES = 60 * 1024 * 1024; // 60 MB safety cap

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

export interface VerifiedImageFormat {
  ext: '.jpg' | '.png' | '.webp';
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
}

export function detectAllowedImageFormat(buffer: Buffer): VerifiedImageFormat | null {
  if (buffer.length < 12) return null;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: '.jpg', mime: 'image/jpeg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { ext: '.png', mime: 'image/png' };
  }
  // WEBP: "RIFF"...."WEBP"
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: '.webp', mime: 'image/webp' };
  }
  return null;
}

export async function uploadImageBufferToStorage(
  buffer: Buffer,
  folder: 'characters' | 'scenes' | 'projects' = 'characters',
): Promise<{ url: string; storage: 'blob' | 'local'; mime: string }> {
  if (buffer.length === 0) {
    throw new Error('Uploaded image file is empty.');
  }
  if (buffer.length > MAX_UPLOAD_IMAGE_BYTES) {
    throw new Error('Image exceeds the 8 MB upload limit. Please select a smaller file.');
  }
  const format = detectAllowedImageFormat(buffer);
  if (!format) {
    throw new Error('Unsupported image format. Please upload a JPG, JPEG, PNG, or WEBP file.');
  }

  const filename = `${folder}-${randomUUID()}${format.ext}`;

  // Prefer permanent Vercel Blob storage when configured
  if (isVercelBlobEnabled()) {
    try {
      const blob = await put(`anime-studio/${folder}/${filename}`, buffer, {
        access: 'public',
        contentType: format.mime,
        token: process.env.BLOB_READ_WRITE_TOKEN,
      });
      if (blob.url && blob.url.startsWith('https://')) {
        return { url: blob.url, storage: 'blob', mime: format.mime };
      }
    } catch (err) {
      console.error('Vercel Blob direct image upload failed, falling back to local storage:', err);
    }
  }

  // Fallback: persistent local disk storage under .data/uploads
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
  const targetPath = path.resolve(UPLOADS_DIR, filename);
  if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Invalid upload target path.');
  }
  fs.writeFileSync(targetPath, buffer);
  return { url: `/api/uploads/${filename}`, storage: 'local', mime: format.mime };
}

export interface VerifiedVideoFormat {
  ext: '.mp4' | '.webm' | '.mov';
  mime: 'video/mp4' | 'video/webm' | 'video/quicktime';
}

export function detectAllowedVideoFormat(buffer: Buffer): VerifiedVideoFormat | null {
  if (buffer.length < 12) return null;
  // WebM / Matroska: 1A 45 DF A3
  if (
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3
  ) {
    return { ext: '.webm', mime: 'video/webm' };
  }
  // MP4 / MOV ISO Base Media File Format: "ftyp" at byte offset 4..8
  const boxType = buffer.subarray(4, 8).toString('ascii');
  if (boxType === 'ftyp') {
    const majorBrand = buffer.subarray(8, 12).toString('ascii');
    if (majorBrand === 'qt  ') {
      return { ext: '.mov', mime: 'video/quicktime' };
    }
    return { ext: '.mp4', mime: 'video/mp4' };
  }
  return null;
}

export async function uploadVideoBufferToStorage(
  buffer: Buffer,
  folder: 'scenes' | 'characters' | 'episodes' | 'projects' = 'scenes',
): Promise<{ url: string; storage: 'blob' | 'local'; mime: string }> {
  if (buffer.length === 0) {
    throw new Error('Uploaded video file is empty.');
  }
  if (buffer.length > MAX_UPLOAD_VIDEO_BYTES) {
    throw new Error('Video exceeds the 50 MB upload limit. Please select a smaller clip.');
  }
  const format = detectAllowedVideoFormat(buffer);
  if (!format) {
    throw new Error('Unsupported video format. Please upload an MP4, WebM, or MOV video file.');
  }

  const filename = `vid-${folder}-${randomUUID()}${format.ext}`;

  if (isVercelBlobEnabled()) {
    try {
      const blob = await put(`anime-studio/videos/${folder}/${filename}`, buffer, {
        access: 'public',
        contentType: format.mime,
        token: process.env.BLOB_READ_WRITE_TOKEN,
      });
      if (blob.url && blob.url.startsWith('https://')) {
        return { url: blob.url, storage: 'blob', mime: format.mime };
      }
    } catch (err) {
      console.error('Vercel Blob direct video upload failed, falling back to local storage:', err);
    }
  }

  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
  const targetPath = path.resolve(UPLOADS_DIR, filename);
  if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Invalid upload target path.');
  }
  fs.writeFileSync(targetPath, buffer);
  return { url: `/api/uploads/${filename}`, storage: 'local', mime: format.mime };
}

export function resolveLocalUploadPath(filename: string): string | null {
  if (!/^[a-zA-Z0-9_-]+\.(jpg|png|webp|mp4|webm|mov)$/.test(filename)) {
    return null;
  }
  const resolved = path.resolve(UPLOADS_DIR, filename);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    return null;
  }
  return resolved;
}
