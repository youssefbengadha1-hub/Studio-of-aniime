import type {
  AnimeCharacter,
  AnimeEpisode,
  AnimeProject,
  AnimeScene,
  Capabilities,
  StudioWorkspace,
} from '../types';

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
      throw new Error(msg);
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
    characters: Array<{ name: string; role: string; personality: string }>;
    prompt: string;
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
    aspectRatio: '16:9' | '9:16' | '1:1';
    durationSeconds?: number;
    resolution?: '480p' | '720p';
    projectId: string;
    targetType: 'scene' | 'project';
    targetId: string;
  }): Promise<{ jobId: string; status: string }> {
    return requestJson('/api/media/video', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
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
