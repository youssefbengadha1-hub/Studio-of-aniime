import type {
  AnimeCharacter,
  AnimeEpisode,
  AnimeProject,
  AnimeScene,
  Capabilities,
  MediaAsset,
  StudioWorkspace,
  VideoEngineSettings,
  VideoProviderAttempt,
  VideoProviderId,
  VideoProviderStatus,
  VideoRenderJob,
  VideoRenderStatus,
} from '../types';

export class ApiError extends Error {
  status: number;
  code?: string;
  attemptedProviders?: VideoProviderAttempt[];
  job?: VideoRenderJob;
  constructor(
    message: string,
    status: number,
    code?: string,
    attemptedProviders?: VideoProviderAttempt[],
    job?: VideoRenderJob,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.attemptedProviders = attemptedProviders;
    this.job = job;
  }
}

async function requestJson<T>(
  url: string,
  options?: RequestInit,
  timeoutMs = 60_000,
): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        'Content-Type': 'application/json',
        ...(options?.headers ?? {}),
      },
      signal: controller.signal,
      ...options,
    });

    const rawText = await res.text();
    let data: Record<string, unknown> = {};
    if (rawText) {
      try {
        data = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        data = {};
      }
    }

    if (!res.ok) {
      const msg =
        (typeof data.error === 'string' && data.error) ||
        (res.status === 504
          ? 'The request timed out while waiting for the API. Please try again.'
          : `Request failed with status ${res.status}.`);
      const code = typeof data.code === 'string' ? data.code : undefined;
      const attemptedProviders = Array.isArray(data.attemptedProviders)
        ? (data.attemptedProviders as VideoProviderAttempt[])
        : undefined;
      const job = data.job && typeof data.job === 'object' ? (data.job as VideoRenderJob) : undefined;
      throw new ApiError(msg, res.status, code, attemptedProviders, job);
    }
    return data as T;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Request timed out. Please check your connection and try again.');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

export const api = {
  getWorkspace(): Promise<{ workspace: StudioWorkspace; capabilities: Capabilities }> {
    return requestJson('/api/workspace');
  },

  saveProject(project: Partial<AnimeProject> & { title: string }): Promise<AnimeProject> {
    if (project.id) {
      return requestJson(`/api/projects/${encodeURIComponent(project.id)}`, {
        method: 'PUT',
        body: JSON.stringify(project),
      });
    }
    return requestJson('/api/projects', {
      method: 'POST',
      body: JSON.stringify(project),
    });
  },

  deleteProject(id: string): Promise<{ ok: boolean }> {
    return requestJson(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  saveCharacter(
    character: Partial<AnimeCharacter> & { projectId: string; name: string },
  ): Promise<AnimeCharacter> {
    if (character.id) {
      return requestJson(`/api/characters/${encodeURIComponent(character.id)}`, {
        method: 'PUT',
        body: JSON.stringify(character),
      });
    }
    return requestJson('/api/characters', {
      method: 'POST',
      body: JSON.stringify(character),
    });
  },

  deleteCharacter(id: string): Promise<{ ok: boolean }> {
    return requestJson(`/api/characters/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  saveEpisode(
    episode: Partial<AnimeEpisode> & { projectId: string; title: string },
  ): Promise<AnimeEpisode> {
    if (episode.id) {
      return requestJson(`/api/episodes/${encodeURIComponent(episode.id)}`, {
        method: 'PUT',
        body: JSON.stringify(episode),
      });
    }
    return requestJson('/api/episodes', {
      method: 'POST',
      body: JSON.stringify(episode),
    });
  },

  deleteEpisode(id: string): Promise<{ ok: boolean }> {
    return requestJson(`/api/episodes/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  saveScene(
    scene: Partial<AnimeScene> & { projectId: string; episodeId: string; title: string },
  ): Promise<AnimeScene> {
    if (scene.id) {
      return requestJson(`/api/scenes/${encodeURIComponent(scene.id)}`, {
        method: 'PUT',
        body: JSON.stringify(scene),
      });
    }
    return requestJson('/api/scenes', {
      method: 'POST',
      body: JSON.stringify(scene),
    });
  },

  deleteScene(id: string): Promise<{ ok: boolean }> {
    return requestJson(`/api/scenes/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  saveMediaAsset(
    asset: Partial<MediaAsset> & { projectId: string; url: string },
  ): Promise<MediaAsset> {
    if (asset.id) {
      return requestJson(`/api/media/assets/${encodeURIComponent(asset.id)}`, {
        method: 'PUT',
        body: JSON.stringify(asset),
      });
    }
    return requestJson('/api/media/assets', {
      method: 'POST',
      body: JSON.stringify(asset),
    });
  },

  deleteMediaAsset(id: string): Promise<{ ok: boolean }> {
    return requestJson(`/api/media/assets/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  generateStory(payload: {
    prompt: string;
    genre: string;
    stylePreset: string;
    episodeCount?: number;
  }): Promise<{
    title: string;
    logline: string;
    synopsis: string;
    worldSetting: string;
    themes: string[];
    episodeCount: number;
  }> {
    return requestJson('/api/gemini/story', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  generateCharacter(payload: {
    projectTitle: string;
    genre: string;
    stylePreset: string;
    worldSetting: string;
    prompt: string;
    existingNames: string[];
  }): Promise<{
    name: string;
    role: string;
    age: string;
    personality: string;
    appearance: string;
    backstory: string;
    abilities: string;
    voiceNotes: string;
    imagePrompt: string;
  }> {
    return requestJson('/api/gemini/character', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  generateEpisodes(payload: {
    projectTitle: string;
    synopsis: string;
    genre: string;
    worldSetting: string;
    characters: Array<{ name: string; role: string }>;
    existingCount: number;
    count: number;
    prompt: string;
  }): Promise<{
    episodes: Array<{
      title: string;
      arc: string;
      summary: string;
      runtimeMinutes: number;
    }>;
  }> {
    return requestJson('/api/gemini/episodes', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  generateScene(payload: {
    projectTitle: string;
    genre: string;
    stylePreset: string;
    episodeTitle: string;
    episodeSummary: string;
    characters: Array<{
      name: string;
      role: string;
      personality: string;
      appearance?: string;
    }>;
    prompt: string;
    exactMode?: boolean;
    referenceImageUrls?: string[];
  }): Promise<{
    title: string;
    location: string;
    timeOfDay: string;
    description: string;
    cameraDirection: string;
    dialogue: Array<{ speaker: string; direction: string; line: string }>;
    imagePrompt: string;
    videoPrompt: string;
  }> {
    return requestJson('/api/gemini/scene', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  interpretCommand(command: string): Promise<{
    action:
      | 'generate_scene'
      | 'create_character'
      | 'generate_drawing'
      | 'create_episode'
      | 'generate_video'
      | 'edit_scene'
      | 'open_story'
      | 'open_media'
      | 'open_video_engine'
      | 'clarify';
    exactPrompt: string;
    language: 'ar' | 'ar-TN' | 'fr' | 'en' | 'other';
    clarificationQuestion: string | null;
  }> {
    return requestJson('/api/gemini/command', {
      method: 'POST',
      body: JSON.stringify({ command }),
    });
  },

  startImageJob(payload: {
    name: string;
    prompt: string;
    aspectRatio: '16:9' | '1:1' | '9:16' | '4:3' | '3:4';
    resolution?: '640px' | '1k' | '2k';
    projectId: string;
    targetType: 'character' | 'scene' | 'project';
    targetId: string;
  }): Promise<{ jobId: string; status: string }> {
    return requestJson('/api/media/image', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  startVideoJob(payload: {
    name: string;
    prompt: string;
    mode?: 'text-to-video' | 'image-to-video';
    style?: 'Anime' | 'Manga' | 'Cinematic' | 'Exact';
    aspectRatio?: '16:9' | '9:16' | '1:1';
    durationSeconds?: number;
    resolution?: '480p' | '720p';
    imageUrl?: string | null;
    preferredProvider?: VideoProviderId;
    projectId: string;
    episodeId?: string | null;
    targetType: 'scene' | 'project' | 'character' | 'episode';
    targetId: string;
  }): Promise<{
    jobId: string;
    provider: VideoProviderId;
    status: VideoRenderStatus;
    fallbackUsed: boolean;
    attemptedProviders: VideoProviderAttempt[];
    job: VideoRenderJob;
  }> {
    return requestJson('/api/media/video', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  pollVideoJob(jobId: string): Promise<{
    status: VideoRenderStatus;
    url?: string;
    storage?: 'blob' | 'local' | 'external';
    provider?: VideoProviderId;
    fallbackUsed?: boolean;
    error?: string;
    job: VideoRenderJob;
    mediaAsset?: MediaAsset;
  }> {
    return requestJson(`/api/video-jobs/${encodeURIComponent(jobId)}`);
  },

  listVideoJobs(projectId?: string): Promise<VideoRenderJob[]> {
    const qs = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
    return requestJson(`/api/video-jobs${qs}`);
  },

  attachVideoSource(payload: {
    projectId: string;
    targetType: 'project' | 'character' | 'episode' | 'scene';
    targetId: string;
    title?: string;
    prompt?: string;
    url: string;
    source: 'upload' | 'external';
    storage: 'blob' | 'local' | 'external';
  }): Promise<{ job: VideoRenderJob; mediaAsset: MediaAsset }> {
    return requestJson('/api/video-jobs/attach', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getVideoEngineSettings(): Promise<{
    settings: VideoEngineSettings;
    providers: VideoProviderStatus[];
    capabilities: Capabilities;
  }> {
    return requestJson('/api/video-engine/settings');
  },

  saveVideoEngineSettings(settings: Omit<VideoEngineSettings, 'updatedAt'>): Promise<{
    settings: VideoEngineSettings;
    providers: VideoProviderStatus[];
    capabilities: Capabilities;
  }> {
    return requestJson('/api/video-engine/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    });
  },

  testVideoProvider(providerId: VideoProviderId): Promise<{
    provider: VideoProviderId;
    configured: boolean;
    status: VideoProviderStatus['lastHealthStatus'];
    message: string;
    checkedAt: string;
    creditsRemaining?: number | null;
    creditsLabel?: string | null;
    accountTier?: string | null;
  }> {
    return requestJson(`/api/video-engine/test/${encodeURIComponent(providerId)}`, {
      method: 'POST',
    });
  },

  getVideoCredits(): Promise<{
    providers: VideoProviderStatus[];
    capabilities: Capabilities;
    checkedAt: string;
  }> {
    return requestJson('/api/video-engine/credits');
  },

  uploadImage(payload: {
    dataBase64: string;
    folder?: 'characters' | 'scenes' | 'projects';
  }): Promise<{ url: string; storage: 'blob' | 'local'; mime: string }> {
    return requestJson(
      '/api/uploads/image',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      90_000,
    );
  },

  async uploadVideo(
    file: File,
    folder: 'scenes' | 'characters' | 'episodes' | 'projects' = 'scenes',
  ): Promise<{ url: string; storage: 'blob' | 'local'; mime: string }> {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 180_000);
    try {
      const contentType =
        file.type === 'video/webm' || file.type === 'video/quicktime' || file.type === 'video/mp4'
          ? file.type
          : 'application/octet-stream';
      const res = await fetch(`/api/uploads/video?folder=${encodeURIComponent(folder)}`, {
        method: 'POST',
        headers: { 'Content-Type': contentType },
        body: file,
        signal: controller.signal,
      });
      const text = await res.text();
      let data: Record<string, unknown> = {};
      if (text) {
        try {
          data = JSON.parse(text) as Record<string, unknown>;
        } catch {
          data = {};
        }
      }
      if (!res.ok) {
        throw new ApiError(
          typeof data.error === 'string' ? data.error : `Video upload failed (${res.status}).`,
          res.status,
        );
      }
      return data as { url: string; storage: 'blob' | 'local'; mime: string };
    } finally {
      window.clearTimeout(timer);
    }
  },

  checkMediaStatus(
    type: 'image' | 'video',
    jobId: string,
    meta: { projectId: string; targetType: string; targetId: string; prompt: string },
  ): Promise<{ status: string; url?: string; storage?: string; error?: string }> {
    const qs = new URLSearchParams(meta).toString();
    return requestJson(`/api/media/status/${type}/${encodeURIComponent(jobId)}?${qs}`);
  },
};

export const ALLOWED_IMAGE_EXTENSIONS = /\.(jpe?g|png|webp)$/i;
export const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
export const MAX_IMAGE_FILE_BYTES = 8 * 1024 * 1024;

export function isValidImageFile(file: File): { ok: boolean; error?: string } {
  const mime = (file.type || '').toLowerCase();
  const hasAllowedMime = mime ? ALLOWED_IMAGE_MIME_TYPES.has(mime) : false;
  const hasAllowedExt = ALLOWED_IMAGE_EXTENSIONS.test(file.name || '');
  if (!hasAllowedMime && !hasAllowedExt) {
    return {
      ok: false,
      error: 'Unsupported file type. Please choose a JPG, JPEG, PNG, or WEBP image.',
    };
  }
  if (file.size === 0) {
    return { ok: false, error: 'Selected image file is empty.' };
  }
  if (file.size > MAX_IMAGE_FILE_BYTES * 2) {
    return {
      ok: false,
      error: 'Image is too large (max 16 MB before optimization). Please choose a smaller image.',
    };
  }
  return { ok: true };
}

export const ALLOWED_VIDEO_EXTENSIONS = /\.(mp4|webm|mov)$/i;
export const ALLOWED_VIDEO_MIME_TYPES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);
export const MAX_VIDEO_FILE_BYTES = 50 * 1024 * 1024;

export function isValidVideoFile(file: File): { ok: boolean; error?: string } {
  const mime = (file.type || '').toLowerCase();
  const hasAllowedMime = mime ? ALLOWED_VIDEO_MIME_TYPES.has(mime) : false;
  const hasAllowedExt = ALLOWED_VIDEO_EXTENSIONS.test(file.name || '');
  if (!hasAllowedMime && !hasAllowedExt) {
    return {
      ok: false,
      error: 'Unsupported video type. Please choose an MP4, WebM, or MOV file.',
    };
  }
  if (file.size === 0) {
    return { ok: false, error: 'Selected video file is empty.' };
  }
  if (file.size > MAX_VIDEO_FILE_BYTES) {
    return {
      ok: false,
      error: 'Video exceeds the 50 MB upload limit. Please select a smaller clip.',
    };
  }
  return { ok: true };
}

export function isAllowedMediaUrlInput(url: string): boolean {
  return (
    url.startsWith('https://') ||
    url.startsWith('http://') ||
    url.startsWith('/src/assets/') ||
    url.startsWith('/api/uploads/')
  );
}

/**
 * Reads a user-selected JPG/JPEG/PNG/WEBP File into a base64 data URL.
 * Large camera photos from Android/iPhone are resized to max 1600px so uploads stay fast and reliable.
 */
export async function readAndOptimizeImageFile(file: File): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read the selected image file.'));
    };
    reader.onerror = () => reject(new Error('Failed to read image file from device.'));
    reader.readAsDataURL(file);
  });

  // Keep files <= 2.5 MB unmodified when possible for maximum fidelity
  if (file.size <= 2.5 * 1024 * 1024) {
    return rawDataUrl;
  }

  // Downscale large high-MP mobile camera images safely using Canvas
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image for resizing.'));
      el.src = rawDataUrl;
    });

    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return rawDataUrl;
    ctx.drawImage(img, 0, 0, width, height);

    const outMime = file.type === 'image/png' ? 'image/png' : 'image/webp';
    const optimized = canvas.toDataURL(outMime, 0.88);
    if (optimized && optimized.startsWith('data:image/')) {
      return optimized;
    }
    return rawDataUrl;
  } catch {
    return rawDataUrl;
  }
}

export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function buildEpisodeScriptMarkdown(
  project: AnimeProject,
  episode: AnimeEpisode,
  scenes: AnimeScene[],
): string {
  const ordered = [...scenes].sort((a, b) => a.sceneNumber - b.sceneNumber);
  const lines: string[] = [
    `# ${project.title}`,
    `## Episode ${episode.episodeNumber}: ${episode.title}`,
    `Arc: ${episode.arc} | Runtime: ${episode.runtimeMinutes} min | Status: ${episode.status}`,
    '',
    episode.summary,
    '',
    '---',
    '',
  ];

  for (const scene of ordered) {
    lines.push(`### Scene ${scene.sceneNumber}: ${scene.title}`);
    lines.push(`Location: ${scene.location} · ${scene.timeOfDay}`);
    if (scene.cameraDirection) lines.push(`Camera: ${scene.cameraDirection}`);
    lines.push('');
    lines.push(scene.description);
    lines.push('');
    if (scene.dialogue.length > 0) {
      lines.push('**Dialogue**');
      for (const d of scene.dialogue) {
        const dir = d.direction ? ` (${d.direction})` : '';
        lines.push(`- **${d.speaker}**${dir}: "${d.line}"`);
      }
      lines.push('');
    }
    if (scene.imagePrompt) lines.push(`Image Prompt: ${scene.imagePrompt}`);
    if (scene.videoPrompt) lines.push(`Video Prompt: ${scene.videoPrompt}`);
    lines.push('');
    lines.push('---');
    lines.push('');
  }

  return lines.join('\n');
}

export function triggerAssetDownload(url: string, filename: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  a.remove();
}
