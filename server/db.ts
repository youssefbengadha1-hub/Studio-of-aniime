import fs from 'fs';
import path from 'path';
import { neon } from '@neondatabase/serverless';
import { createSeedWorkspace } from './seed.ts';
import type {
  AnimeCharacter,
  AnimeEpisode,
  AnimeProject,
  AnimeScene,
  DialogueLine,
  MediaAsset,
  StudioWorkspace,
  VideoEngineSettings,
  VideoRenderJob,
} from '../src/types.ts';

export function getDefaultVideoSettings(): VideoEngineSettings {
  return {
    autoFallback: true,
    defaultAspectRatio: '16:9',
    defaultDurationSeconds: 5,
    defaultResolution: '480p',
    providers: [
      { id: 'magichour', enabled: true, priority: 1, model: 'text-to-video' },
      { id: 'fal', enabled: true, priority: 2, model: 'fal-ai/kling-video/v2/master/text-to-video' },
      { id: 'runway', enabled: true, priority: 3, model: 'gen4_turbo' },
      { id: 'luma', enabled: true, priority: 4, model: 'ray-2' },
      { id: 'replicate', enabled: true, priority: 5, model: 'minimax/video-01' },
    ],
    updatedAt: new Date().toISOString(),
  };
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_PATH = path.resolve(DATA_DIR, 'studio-store.json');

function isNeonConfigured(): boolean {
  const url = process.env.DATABASE_URL?.trim();
  return Boolean(url && (url.startsWith('postgres://') || url.startsWith('postgresql://')));
}

let neonInitialized = false;

function getSql() {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error('DATABASE_URL is not configured.');
  }
  return neon(url);
}

async function ensureNeonSchema(): Promise<void> {
  if (neonInitialized || !isNeonConfigured()) return;
  const sql = getSql();

  await sql`
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      logline TEXT NOT NULL DEFAULT '',
      genre TEXT NOT NULL DEFAULT 'Dark Fantasy',
      style_preset TEXT NOT NULL DEFAULT 'Cinematic Cel',
      synopsis TEXT NOT NULL DEFAULT '',
      world_setting TEXT NOT NULL DEFAULT '',
      locations TEXT NOT NULL DEFAULT '',
      plot_outline TEXT NOT NULL DEFAULT '',
      themes JSONB NOT NULL DEFAULT '[]'::jsonb,
      cover_image_url TEXT,
      trailer_video_url TEXT,
      episode_count INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'In Development',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`ALTER TABLE projects ADD COLUMN IF NOT EXISTS locations TEXT NOT NULL DEFAULT ''`;
  await sql`ALTER TABLE projects ADD COLUMN IF NOT EXISTS plot_outline TEXT NOT NULL DEFAULT ''`;
  await sql`ALTER TABLE projects ADD COLUMN IF NOT EXISTS trailer_video_url TEXT`;

  await sql`
    CREATE TABLE IF NOT EXISTS characters (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'Supporting',
      age TEXT NOT NULL DEFAULT '',
      gender TEXT NOT NULL DEFAULT '',
      personality TEXT NOT NULL DEFAULT '',
      appearance TEXT NOT NULL DEFAULT '',
      backstory TEXT NOT NULL DEFAULT '',
      abilities TEXT NOT NULL DEFAULT '',
      voice_notes TEXT NOT NULL DEFAULT '',
      image_prompt TEXT NOT NULL DEFAULT '',
      image_url TEXT,
      video_url TEXT,
      image_source TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`ALTER TABLE characters ADD COLUMN IF NOT EXISTS gender TEXT NOT NULL DEFAULT ''`;
  await sql`ALTER TABLE characters ADD COLUMN IF NOT EXISTS video_url TEXT`;

  await sql`
    CREATE TABLE IF NOT EXISTS episodes (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      episode_number INTEGER NOT NULL DEFAULT 1,
      title TEXT NOT NULL,
      arc TEXT NOT NULL DEFAULT 'Arc 1',
      summary TEXT NOT NULL DEFAULT '',
      runtime_minutes INTEGER NOT NULL DEFAULT 24,
      video_url TEXT,
      status TEXT NOT NULL DEFAULT 'Outline',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`ALTER TABLE episodes ADD COLUMN IF NOT EXISTS video_url TEXT`;

  await sql`
    CREATE TABLE IF NOT EXISTS scenes (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE,
      scene_number INTEGER NOT NULL DEFAULT 1,
      title TEXT NOT NULL,
      location TEXT NOT NULL DEFAULT '',
      time_of_day TEXT NOT NULL DEFAULT 'Twilight',
      description TEXT NOT NULL DEFAULT '',
      camera_direction TEXT NOT NULL DEFAULT '',
      character_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
      dialogue JSONB NOT NULL DEFAULT '[]'::jsonb,
      image_prompt TEXT NOT NULL DEFAULT '',
      video_prompt TEXT NOT NULL DEFAULT '',
      image_url TEXT,
      video_url TEXT,
      media_status TEXT NOT NULL DEFAULT 'idle',
      media_job_id TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`ALTER TABLE scenes ADD COLUMN IF NOT EXISTS character_ids JSONB NOT NULL DEFAULT '[]'::jsonb`;
  await sql`ALTER TABLE scenes ADD COLUMN IF NOT EXISTS reference_image_urls JSONB NOT NULL DEFAULT '[]'::jsonb`;

  await sql`
    CREATE TABLE IF NOT EXISTS media_assets (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      episode_id TEXT,
      title TEXT NOT NULL DEFAULT '',
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      media_type TEXT NOT NULL,
      prompt TEXT NOT NULL DEFAULT '',
      provider TEXT NOT NULL DEFAULT 'magichour',
      provider_job_id TEXT,
      url TEXT NOT NULL,
      storage TEXT NOT NULL DEFAULT 'external',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`ALTER TABLE media_assets ADD COLUMN IF NOT EXISTS episode_id TEXT`;
  await sql`ALTER TABLE media_assets ADD COLUMN IF NOT EXISTS title TEXT NOT NULL DEFAULT ''`;

  await sql`
    CREATE TABLE IF NOT EXISTS video_settings (
      id TEXT PRIMARY KEY,
      payload JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS render_jobs (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      episode_id TEXT,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      target_title TEXT NOT NULL DEFAULT '',
      prompt TEXT NOT NULL DEFAULT '',
      aspect_ratio TEXT NOT NULL DEFAULT '16:9',
      duration_seconds INTEGER NOT NULL DEFAULT 5,
      resolution TEXT NOT NULL DEFAULT '480p',
      provider TEXT,
      provider_job_id TEXT,
      status TEXT NOT NULL DEFAULT 'waiting',
      fallback_used BOOLEAN NOT NULL DEFAULT FALSE,
      attempted_providers JSONB NOT NULL DEFAULT '[]'::jsonb,
      video_url TEXT,
      storage TEXT,
      error_message TEXT,
      error_code TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  const existing = await sql`SELECT COUNT(*)::int AS count FROM projects`;
  const count = Number((existing[0] as { count: number } | undefined)?.count ?? 0);
  if (count === 0) {
    const seed = createSeedWorkspace();
    for (const p of seed.projects) await insertProjectNeon(p);
    for (const c of seed.characters) await insertCharacterNeon(c);
    for (const e of seed.episodes) await insertEpisodeNeon(e);
    for (const s of seed.scenes) await insertSceneNeon(s);
    for (const m of seed.mediaAssets) await insertMediaAssetNeon(m);
  }

  neonInitialized = true;
}

function normalizeVideoSettings(raw?: Partial<VideoEngineSettings>): VideoEngineSettings {
  const defaults = getDefaultVideoSettings();
  if (!raw) return defaults;
  const byId = new Map((raw.providers ?? []).map((p) => [p.id, p]));
  const providers = defaults.providers.map((d) => {
    const saved = byId.get(d.id);
    return saved
      ? {
          id: d.id,
          enabled: typeof saved.enabled === 'boolean' ? saved.enabled : d.enabled,
          priority: Number.isFinite(saved.priority) ? saved.priority : d.priority,
          model: typeof saved.model === 'string' && saved.model.trim() ? saved.model.trim() : d.model,
        }
      : d;
  });
  providers.sort((a, b) => a.priority - b.priority);
  return {
    autoFallback: typeof raw.autoFallback === 'boolean' ? raw.autoFallback : defaults.autoFallback,
    defaultAspectRatio: raw.defaultAspectRatio ?? defaults.defaultAspectRatio,
    defaultDurationSeconds: raw.defaultDurationSeconds === 10 ? 10 : 5,
    defaultResolution: raw.defaultResolution === '720p' ? '720p' : '480p',
    providers: providers.map((p, idx) => ({ ...p, priority: idx + 1 })),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : defaults.updatedAt,
  };
}

function normalizeWorkspace(raw: StudioWorkspace): StudioWorkspace {
  return {
    projects: (raw.projects ?? []).map((p) => ({
      ...p,
      locations: typeof p.locations === 'string' ? p.locations : '',
      plotOutline: typeof p.plotOutline === 'string' ? p.plotOutline : '',
      trailerVideoUrl: p.trailerVideoUrl ?? null,
      themes: Array.isArray(p.themes) ? p.themes.map(String) : [],
    })),
    characters: (raw.characters ?? []).map((c) => ({
      ...c,
      gender: typeof c.gender === 'string' ? c.gender : '',
      videoUrl: c.videoUrl ?? null,
    })),
    episodes: (raw.episodes ?? []).map((e) => ({
      ...e,
      videoUrl: e.videoUrl ?? null,
    })),
    scenes: (raw.scenes ?? []).map((s) => ({
      ...s,
      characterIds: Array.isArray(s.characterIds) ? s.characterIds.map(String) : [],
      referenceImageUrls: Array.isArray(s.referenceImageUrls)
        ? s.referenceImageUrls.map(String)
        : [],
      dialogue: Array.isArray(s.dialogue) ? s.dialogue : [],
    })),
    mediaAssets: (raw.mediaAssets ?? []).map((m) => ({
      ...m,
      episodeId: m.episodeId ?? null,
      title: typeof m.title === 'string' ? m.title : '',
    })),
    videoSettings: normalizeVideoSettings(raw.videoSettings),
    renderJobs: Array.isArray(raw.renderJobs) ? raw.renderJobs : [],
  };
}

function readLocalStore(): StudioWorkspace {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(STORE_PATH)) {
      const seed = createSeedWorkspace();
      fs.writeFileSync(STORE_PATH, JSON.stringify(seed, null, 2), 'utf8');
      return seed;
    }
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as StudioWorkspace;
    if (!Array.isArray(parsed.projects)) {
      const seed = createSeedWorkspace();
      fs.writeFileSync(STORE_PATH, JSON.stringify(seed, null, 2), 'utf8');
      return seed;
    }
    return normalizeWorkspace(parsed);
  } catch (err) {
    console.error('Failed to read local store, reinitializing seed:', err);
    const seed = createSeedWorkspace();
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(STORE_PATH, JSON.stringify(seed, null, 2), 'utf8');
    } catch {
      // Ignore write failures in read-only environments
    }
    return seed;
  }
}

function writeLocalStore(data: StudioWorkspace): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

function toIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return new Date().toISOString();
}

function mapProjectRow(r: Record<string, unknown>): AnimeProject {
  return {
    id: String(r.id),
    title: String(r.title),
    logline: String(r.logline ?? ''),
    genre: String(r.genre ?? 'Dark Fantasy'),
    stylePreset: String(r.style_preset ?? 'Cinematic Cel'),
    synopsis: String(r.synopsis ?? ''),
    worldSetting: String(r.world_setting ?? ''),
    locations: String(r.locations ?? ''),
    plotOutline: String(r.plot_outline ?? ''),
    themes: Array.isArray(r.themes) ? r.themes.map(String) : [],
    coverImageUrl: r.cover_image_url ? String(r.cover_image_url) : null,
    trailerVideoUrl: r.trailer_video_url ? String(r.trailer_video_url) : null,
    episodeCount: Number(r.episode_count ?? 1),
    status: (r.status as AnimeProject['status']) ?? 'In Development',
    createdAt: toIso(r.created_at),
    updatedAt: toIso(r.updated_at),
  };
}

function mapCharacterRow(r: Record<string, unknown>): AnimeCharacter {
  return {
    id: String(r.id),
    projectId: String(r.project_id),
    name: String(r.name),
    role: String(r.role ?? 'Supporting'),
    age: String(r.age ?? ''),
    gender: String(r.gender ?? ''),
    personality: String(r.personality ?? ''),
    appearance: String(r.appearance ?? ''),
    backstory: String(r.backstory ?? ''),
    abilities: String(r.abilities ?? ''),
    voiceNotes: String(r.voice_notes ?? ''),
    imagePrompt: String(r.image_prompt ?? ''),
    imageUrl: r.image_url ? String(r.image_url) : null,
    videoUrl: r.video_url ? String(r.video_url) : null,
    imageSource: r.image_source ? String(r.image_source) : null,
    createdAt: toIso(r.created_at),
    updatedAt: toIso(r.updated_at),
  };
}

function mapEpisodeRow(r: Record<string, unknown>): AnimeEpisode {
  return {
    id: String(r.id),
    projectId: String(r.project_id),
    episodeNumber: Number(r.episode_number ?? 1),
    title: String(r.title),
    arc: String(r.arc ?? 'Arc I'),
    summary: String(r.summary ?? ''),
    runtimeMinutes: Number(r.runtime_minutes ?? 24),
    videoUrl: r.video_url ? String(r.video_url) : null,
    status: (r.status as AnimeEpisode['status']) ?? 'Outline',
    createdAt: toIso(r.created_at),
    updatedAt: toIso(r.updated_at),
  };
}

function mapSceneRow(r: Record<string, unknown>): AnimeScene {
  return {
    id: String(r.id),
    projectId: String(r.project_id),
    episodeId: String(r.episode_id),
    sceneNumber: Number(r.scene_number ?? 1),
    title: String(r.title),
    location: String(r.location ?? ''),
    timeOfDay: String(r.time_of_day ?? 'Twilight'),
    description: String(r.description ?? ''),
    cameraDirection: String(r.camera_direction ?? ''),
    characterIds: Array.isArray(r.character_ids) ? r.character_ids.map(String) : [],
    dialogue: Array.isArray(r.dialogue) ? (r.dialogue as DialogueLine[]) : [],
    imagePrompt: String(r.image_prompt ?? ''),
    videoPrompt: String(r.video_prompt ?? ''),
    imageUrl: r.image_url ? String(r.image_url) : null,
    videoUrl: r.video_url ? String(r.video_url) : null,
    referenceImageUrls: Array.isArray(r.reference_image_urls)
      ? r.reference_image_urls.map(String)
      : [],
    mediaStatus: (r.media_status as AnimeScene['mediaStatus']) ?? 'idle',
    mediaJobId: r.media_job_id ? String(r.media_job_id) : null,
    createdAt: toIso(r.created_at),
    updatedAt: toIso(r.updated_at),
  };
}

function mapMediaRow(r: Record<string, unknown>): MediaAsset {
  return {
    id: String(r.id),
    projectId: String(r.project_id),
    episodeId: r.episode_id ? String(r.episode_id) : null,
    title: String(r.title ?? ''),
    targetType: r.target_type as MediaAsset['targetType'],
    targetId: String(r.target_id),
    mediaType: r.media_type as MediaAsset['mediaType'],
    prompt: String(r.prompt ?? ''),
    provider: (r.provider as MediaAsset['provider']) ?? 'magichour',
    providerJobId: r.provider_job_id ? String(r.provider_job_id) : null,
    url: String(r.url),
    storage: (r.storage as MediaAsset['storage']) ?? 'external',
    createdAt: toIso(r.created_at),
  };
}

function mapRenderJobRow(r: Record<string, unknown>): VideoRenderJob {
  return {
    id: String(r.id),
    projectId: String(r.project_id),
    episodeId: r.episode_id ? String(r.episode_id) : null,
    targetType: r.target_type as VideoRenderJob['targetType'],
    targetId: String(r.target_id),
    targetTitle: String(r.target_title ?? ''),
    prompt: String(r.prompt ?? ''),
    aspectRatio: (r.aspect_ratio as VideoRenderJob['aspectRatio']) ?? '16:9',
    durationSeconds: Number(r.duration_seconds ?? 5),
    resolution: (r.resolution as VideoRenderJob['resolution']) ?? '480p',
    provider: r.provider ? (String(r.provider) as VideoRenderJob['provider']) : null,
    providerJobId: r.provider_job_id ? String(r.provider_job_id) : null,
    status: (r.status as VideoRenderJob['status']) ?? 'waiting',
    fallbackUsed: Boolean(r.fallback_used),
    attemptedProviders: Array.isArray(r.attempted_providers)
      ? (r.attempted_providers as VideoRenderJob['attemptedProviders'])
      : [],
    videoUrl: r.video_url ? String(r.video_url) : null,
    storage: r.storage ? (String(r.storage) as VideoRenderJob['storage']) : null,
    errorMessage: r.error_message ? String(r.error_message) : null,
    errorCode: r.error_code ? String(r.error_code) : null,
    createdAt: toIso(r.created_at),
    updatedAt: toIso(r.updated_at),
  };
}

async function insertProjectNeon(p: AnimeProject): Promise<void> {
  const sql = getSql();
  await sql`
    INSERT INTO projects (
      id, title, logline, genre, style_preset, synopsis, world_setting, locations, plot_outline,
      themes, cover_image_url, trailer_video_url, episode_count, status, created_at, updated_at
    ) VALUES (
      ${p.id}, ${p.title}, ${p.logline}, ${p.genre}, ${p.stylePreset}, ${p.synopsis},
      ${p.worldSetting}, ${p.locations}, ${p.plotOutline}, ${JSON.stringify(p.themes)}::jsonb,
      ${p.coverImageUrl}, ${p.trailerVideoUrl ?? null}, ${p.episodeCount}, ${p.status}, ${p.createdAt}, ${p.updatedAt}
    )
    ON CONFLICT (id) DO NOTHING
  `;
}

async function insertCharacterNeon(c: AnimeCharacter): Promise<void> {
  const sql = getSql();
  await sql`
    INSERT INTO characters (
      id, project_id, name, role, age, gender, personality, appearance, backstory,
      abilities, voice_notes, image_prompt, image_url, video_url, image_source, created_at, updated_at
    ) VALUES (
      ${c.id}, ${c.projectId}, ${c.name}, ${c.role}, ${c.age}, ${c.gender}, ${c.personality},
      ${c.appearance}, ${c.backstory}, ${c.abilities}, ${c.voiceNotes}, ${c.imagePrompt},
      ${c.imageUrl}, ${c.videoUrl ?? null}, ${c.imageSource}, ${c.createdAt}, ${c.updatedAt}
    )
    ON CONFLICT (id) DO NOTHING
  `;
}

async function insertEpisodeNeon(e: AnimeEpisode): Promise<void> {
  const sql = getSql();
  await sql`
    INSERT INTO episodes (
      id, project_id, episode_number, title, arc, summary, runtime_minutes, video_url, status, created_at, updated_at
    ) VALUES (
      ${e.id}, ${e.projectId}, ${e.episodeNumber}, ${e.title}, ${e.arc},
      ${e.summary}, ${e.runtimeMinutes}, ${e.videoUrl ?? null}, ${e.status}, ${e.createdAt}, ${e.updatedAt}
    )
    ON CONFLICT (id) DO NOTHING
  `;
}

async function insertSceneNeon(s: AnimeScene): Promise<void> {
  const sql = getSql();
  await sql`
    INSERT INTO scenes (
      id, project_id, episode_id, scene_number, title, location, time_of_day,
      description, camera_direction, character_ids, reference_image_urls, dialogue, image_prompt, video_prompt,
      image_url, video_url, media_status, media_job_id, created_at, updated_at
    ) VALUES (
      ${s.id}, ${s.projectId}, ${s.episodeId}, ${s.sceneNumber}, ${s.title},
      ${s.location}, ${s.timeOfDay}, ${s.description}, ${s.cameraDirection},
      ${JSON.stringify(s.characterIds)}::jsonb, ${JSON.stringify(s.referenceImageUrls ?? [])}::jsonb,
      ${JSON.stringify(s.dialogue)}::jsonb,
      ${s.imagePrompt}, ${s.videoPrompt}, ${s.imageUrl}, ${s.videoUrl},
      ${s.mediaStatus}, ${s.mediaJobId}, ${s.createdAt}, ${s.updatedAt}
    )
    ON CONFLICT (id) DO NOTHING
  `;
}

async function insertMediaAssetNeon(m: MediaAsset): Promise<void> {
  const sql = getSql();
  await sql`
    INSERT INTO media_assets (
      id, project_id, episode_id, title, target_type, target_id, media_type, prompt,
      provider, provider_job_id, url, storage, created_at
    ) VALUES (
      ${m.id}, ${m.projectId}, ${m.episodeId}, ${m.title}, ${m.targetType}, ${m.targetId},
      ${m.mediaType}, ${m.prompt}, ${m.provider}, ${m.providerJobId}, ${m.url}, ${m.storage},
      ${m.createdAt}
    )
    ON CONFLICT (id) DO UPDATE SET
      episode_id = EXCLUDED.episode_id,
      title = EXCLUDED.title,
      prompt = EXCLUDED.prompt,
      url = EXCLUDED.url
  `;
}

export const db = {
  isNeonEnabled(): boolean {
    return isNeonConfigured();
  },

  async getWorkspace(): Promise<StudioWorkspace> {
    if (isNeonConfigured()) {
      await ensureNeonSchema();
      const sql = getSql();
      const [projects, characters, episodes, scenes, mediaAssets, settingsRows, jobRows] =
        await Promise.all([
          sql`SELECT * FROM projects ORDER BY updated_at DESC`,
          sql`SELECT * FROM characters ORDER BY created_at ASC`,
          sql`SELECT * FROM episodes ORDER BY episode_number ASC, created_at ASC`,
          sql`SELECT * FROM scenes ORDER BY scene_number ASC, created_at ASC`,
          sql`SELECT * FROM media_assets ORDER BY created_at DESC`,
          sql`SELECT payload FROM video_settings WHERE id = 'default' LIMIT 1`,
          sql`SELECT * FROM render_jobs ORDER BY created_at DESC LIMIT 100`,
        ]);
      const rawSettings = (settingsRows[0] as { payload?: Partial<VideoEngineSettings> } | undefined)?.payload;
      return {
        projects: projects.map((r) => mapProjectRow(r as Record<string, unknown>)),
        characters: characters.map((r) => mapCharacterRow(r as Record<string, unknown>)),
        episodes: episodes.map((r) => mapEpisodeRow(r as Record<string, unknown>)),
        scenes: scenes.map((r) => mapSceneRow(r as Record<string, unknown>)),
        mediaAssets: mediaAssets.map((r) => mapMediaRow(r as Record<string, unknown>)),
        videoSettings: normalizeVideoSettings(rawSettings),
        renderJobs: jobRows.map((r) => mapRenderJobRow(r as Record<string, unknown>)),
      };
    }
    return readLocalStore();
  },

  async saveProject(project: AnimeProject): Promise<AnimeProject> {
    if (isNeonConfigured()) {
      await ensureNeonSchema();
      const sql = getSql();
      await sql`
        INSERT INTO projects (
          id, title, logline, genre, style_preset, synopsis, world_setting, locations, plot_outline,
          themes, cover_image_url, trailer_video_url, episode_count, status, created_at, updated_at
        ) VALUES (
          ${project.id}, ${project.title}, ${project.logline}, ${project.genre}, ${project.stylePreset},
          ${project.synopsis}, ${project.worldSetting}, ${project.locations}, ${project.plotOutline},
          ${JSON.stringify(project.themes)}::jsonb, ${project.coverImageUrl}, ${project.trailerVideoUrl ?? null},
          ${project.episodeCount}, ${project.status}, ${project.createdAt}, ${project.updatedAt}
        )
        ON CONFLICT (id) DO UPDATE SET
          title = EXCLUDED.title,
          logline = EXCLUDED.logline,
          genre = EXCLUDED.genre,
          style_preset = EXCLUDED.style_preset,
          synopsis = EXCLUDED.synopsis,
          world_setting = EXCLUDED.world_setting,
          locations = EXCLUDED.locations,
          plot_outline = EXCLUDED.plot_outline,
          themes = EXCLUDED.themes,
          cover_image_url = EXCLUDED.cover_image_url,
          trailer_video_url = EXCLUDED.trailer_video_url,
          episode_count = EXCLUDED.episode_count,
          status = EXCLUDED.status,
          updated_at = EXCLUDED.updated_at
      `;
      return project;
    }

    const store = readLocalStore();
    const idx = store.projects.findIndex((p) => p.id === project.id);
    if (idx >= 0) store.projects[idx] = project;
    else store.projects.unshift(project);
    writeLocalStore(store);
    return project;
  },

  async deleteProject(id: string): Promise<void> {
    if (isNeonConfigured()) {
      await ensureNeonSchema();
      const sql = getSql();
      await sql`DELETE FROM projects WHERE id = ${id}`;
      return;
    }
    const store = readLocalStore();
    store.projects = store.projects.filter((p) => p.id !== id);
    store.characters = store.characters.filter((c) => c.projectId !== id);
    store.episodes = store.episodes.filter((e) => e.projectId !== id);
    store.scenes = store.scenes.filter((s) => s.projectId !== id);
    store.mediaAssets = store.mediaAssets.filter((m) => m.projectId !== id);
    writeLocalStore(store);
  },

  async saveCharacter(character: AnimeCharacter): Promise<AnimeCharacter> {
    if (isNeonConfigured()) {
      await ensureNeonSchema();
      const sql = getSql();
      await sql`
        INSERT INTO characters (
          id, project_id, name, role, age, gender, personality, appearance, backstory,
          abilities, voice_notes, image_prompt, image_url, video_url, image_source, created_at, updated_at
        ) VALUES (
          ${character.id}, ${character.projectId}, ${character.name}, ${character.role},
          ${character.age}, ${character.gender}, ${character.personality}, ${character.appearance}, ${character.backstory},
          ${character.abilities}, ${character.voiceNotes}, ${character.imagePrompt},
          ${character.imageUrl}, ${character.videoUrl ?? null}, ${character.imageSource}, ${character.createdAt}, ${character.updatedAt}
        )
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          role = EXCLUDED.role,
          age = EXCLUDED.age,
          gender = EXCLUDED.gender,
          personality = EXCLUDED.personality,
          appearance = EXCLUDED.appearance,
          backstory = EXCLUDED.backstory,
          abilities = EXCLUDED.abilities,
          voice_notes = EXCLUDED.voice_notes,
          image_prompt = EXCLUDED.image_prompt,
          image_url = EXCLUDED.image_url,
          video_url = EXCLUDED.video_url,
          image_source = EXCLUDED.image_source,
          updated_at = EXCLUDED.updated_at
      `;
      return character;
    }
    const store = readLocalStore();
    const idx = store.characters.findIndex((c) => c.id === character.id);
    if (idx >= 0) store.characters[idx] = character;
    else store.characters.push(character);
    writeLocalStore(store);
    return character;
  },

  async deleteCharacter(id: string): Promise<void> {
    if (isNeonConfigured()) {
      await ensureNeonSchema();
      const sql = getSql();
      await sql`DELETE FROM characters WHERE id = ${id}`;
      return;
    }
    const store = readLocalStore();
    store.characters = store.characters.filter((c) => c.id !== id);
    writeLocalStore(store);
  },

  async saveEpisode(episode: AnimeEpisode): Promise<AnimeEpisode> {
    if (isNeonConfigured()) {
      await ensureNeonSchema();
      const sql = getSql();
      await sql`
        INSERT INTO episodes (
          id, project_id, episode_number, title, arc, summary, runtime_minutes, video_url, status, created_at, updated_at
        ) VALUES (
          ${episode.id}, ${episode.projectId}, ${episode.episodeNumber}, ${episode.title},
          ${episode.arc}, ${episode.summary}, ${episode.runtimeMinutes}, ${episode.videoUrl ?? null}, ${episode.status},
          ${episode.createdAt}, ${episode.updatedAt}
        )
        ON CONFLICT (id) DO UPDATE SET
          episode_number = EXCLUDED.episode_number,
          title = EXCLUDED.title,
          arc = EXCLUDED.arc,
          summary = EXCLUDED.summary,
          runtime_minutes = EXCLUDED.runtime_minutes,
          video_url = EXCLUDED.video_url,
          status = EXCLUDED.status,
          updated_at = EXCLUDED.updated_at
      `;
      return episode;
    }
    const store = readLocalStore();
    const idx = store.episodes.findIndex((e) => e.id === episode.id);
    if (idx >= 0) store.episodes[idx] = episode;
    else store.episodes.push(episode);
    writeLocalStore(store);
    return episode;
  },

  async deleteEpisode(id: string): Promise<void> {
    if (isNeonConfigured()) {
      await ensureNeonSchema();
      const sql = getSql();
      await sql`DELETE FROM episodes WHERE id = ${id}`;
      return;
    }
    const store = readLocalStore();
    store.episodes = store.episodes.filter((e) => e.id !== id);
    store.scenes = store.scenes.filter((s) => s.episodeId !== id);
    writeLocalStore(store);
  },

  async saveScene(scene: AnimeScene): Promise<AnimeScene> {
    if (isNeonConfigured()) {
      await ensureNeonSchema();
      const sql = getSql();
      await sql`
        INSERT INTO scenes (
          id, project_id, episode_id, scene_number, title, location, time_of_day,
          description, camera_direction, character_ids, reference_image_urls, dialogue, image_prompt, video_prompt,
          image_url, video_url, media_status, media_job_id, created_at, updated_at
        ) VALUES (
          ${scene.id}, ${scene.projectId}, ${scene.episodeId}, ${scene.sceneNumber},
          ${scene.title}, ${scene.location}, ${scene.timeOfDay}, ${scene.description},
          ${scene.cameraDirection}, ${JSON.stringify(scene.characterIds)}::jsonb,
          ${JSON.stringify(scene.referenceImageUrls ?? [])}::jsonb,
          ${JSON.stringify(scene.dialogue)}::jsonb, ${scene.imagePrompt}, ${scene.videoPrompt},
          ${scene.imageUrl}, ${scene.videoUrl}, ${scene.mediaStatus}, ${scene.mediaJobId},
          ${scene.createdAt}, ${scene.updatedAt}
        )
        ON CONFLICT (id) DO UPDATE SET
          episode_id = EXCLUDED.episode_id,
          scene_number = EXCLUDED.scene_number,
          title = EXCLUDED.title,
          location = EXCLUDED.location,
          time_of_day = EXCLUDED.time_of_day,
          description = EXCLUDED.description,
          camera_direction = EXCLUDED.camera_direction,
          character_ids = EXCLUDED.character_ids,
          reference_image_urls = EXCLUDED.reference_image_urls,
          dialogue = EXCLUDED.dialogue,
          image_prompt = EXCLUDED.image_prompt,
          video_prompt = EXCLUDED.video_prompt,
          image_url = EXCLUDED.image_url,
          video_url = EXCLUDED.video_url,
          media_status = EXCLUDED.media_status,
          media_job_id = EXCLUDED.media_job_id,
          updated_at = EXCLUDED.updated_at
      `;
      return scene;
    }
    const store = readLocalStore();
    const idx = store.scenes.findIndex((s) => s.id === scene.id);
    if (idx >= 0) store.scenes[idx] = scene;
    else store.scenes.push(scene);
    writeLocalStore(store);
    return scene;
  },

  async deleteScene(id: string): Promise<void> {
    if (isNeonConfigured()) {
      await ensureNeonSchema();
      const sql = getSql();
      await sql`DELETE FROM scenes WHERE id = ${id}`;
      return;
    }
    const store = readLocalStore();
    store.scenes = store.scenes.filter((s) => s.id !== id);
    writeLocalStore(store);
  },

  async saveMediaAsset(asset: MediaAsset): Promise<MediaAsset> {
    if (isNeonConfigured()) {
      await ensureNeonSchema();
      await insertMediaAssetNeon(asset);
      return asset;
    }
    const store = readLocalStore();
    const idx = store.mediaAssets.findIndex((m) => m.id === asset.id);
    if (idx >= 0) store.mediaAssets[idx] = asset;
    else store.mediaAssets.unshift(asset);
    writeLocalStore(store);
    return asset;
  },

  async deleteMediaAsset(id: string): Promise<void> {
    if (isNeonConfigured()) {
      await ensureNeonSchema();
      const sql = getSql();
      await sql`DELETE FROM media_assets WHERE id = ${id}`;
      return;
    }
    const store = readLocalStore();
    store.mediaAssets = store.mediaAssets.filter((m) => m.id !== id);
    writeLocalStore(store);
  },

  async getVideoSettings(): Promise<VideoEngineSettings> {
    if (isNeonConfigured()) {
      await ensureNeonSchema();
      const sql = getSql();
      const rows = await sql`SELECT payload FROM video_settings WHERE id = 'default' LIMIT 1`;
      const raw = (rows[0] as { payload?: Partial<VideoEngineSettings> } | undefined)?.payload;
      return normalizeVideoSettings(raw);
    }
    const store = readLocalStore();
    return normalizeVideoSettings(store.videoSettings);
  },

  async saveVideoSettings(settings: VideoEngineSettings): Promise<VideoEngineSettings> {
    const normalized = normalizeVideoSettings({
      ...settings,
      updatedAt: new Date().toISOString(),
    });
    if (isNeonConfigured()) {
      await ensureNeonSchema();
      const sql = getSql();
      await sql`
        INSERT INTO video_settings (id, payload, updated_at)
        VALUES ('default', ${JSON.stringify(normalized)}::jsonb, ${normalized.updatedAt})
        ON CONFLICT (id) DO UPDATE SET
          payload = EXCLUDED.payload,
          updated_at = EXCLUDED.updated_at
      `;
      return normalized;
    }
    const store = readLocalStore();
    store.videoSettings = normalized;
    writeLocalStore(store);
    return normalized;
  },

  async getRenderJobs(projectId?: string): Promise<VideoRenderJob[]> {
    if (isNeonConfigured()) {
      await ensureNeonSchema();
      const sql = getSql();
      const rows = projectId
        ? await sql`SELECT * FROM render_jobs WHERE project_id = ${projectId} ORDER BY created_at DESC LIMIT 100`
        : await sql`SELECT * FROM render_jobs ORDER BY created_at DESC LIMIT 100`;
      return rows.map((r) => mapRenderJobRow(r as Record<string, unknown>));
    }
    const store = readLocalStore();
    const list = Array.isArray(store.renderJobs) ? store.renderJobs : [];
    return projectId ? list.filter((j) => j.projectId === projectId) : list;
  },

  async saveRenderJob(job: VideoRenderJob): Promise<VideoRenderJob> {
    if (isNeonConfigured()) {
      await ensureNeonSchema();
      const sql = getSql();
      await sql`
        INSERT INTO render_jobs (
          id, project_id, episode_id, target_type, target_id, target_title, prompt,
          aspect_ratio, duration_seconds, resolution, provider, provider_job_id,
          status, fallback_used, attempted_providers, video_url, storage,
          error_message, error_code, created_at, updated_at
        ) VALUES (
          ${job.id}, ${job.projectId}, ${job.episodeId}, ${job.targetType}, ${job.targetId},
          ${job.targetTitle}, ${job.prompt}, ${job.aspectRatio}, ${job.durationSeconds},
          ${job.resolution}, ${job.provider}, ${job.providerJobId}, ${job.status},
          ${job.fallbackUsed}, ${JSON.stringify(job.attemptedProviders)}::jsonb,
          ${job.videoUrl}, ${job.storage}, ${job.errorMessage}, ${job.errorCode},
          ${job.createdAt}, ${job.updatedAt}
        )
        ON CONFLICT (id) DO UPDATE SET
          provider = EXCLUDED.provider,
          provider_job_id = EXCLUDED.provider_job_id,
          status = EXCLUDED.status,
          fallback_used = EXCLUDED.fallback_used,
          attempted_providers = EXCLUDED.attempted_providers,
          video_url = EXCLUDED.video_url,
          storage = EXCLUDED.storage,
          error_message = EXCLUDED.error_message,
          error_code = EXCLUDED.error_code,
          updated_at = EXCLUDED.updated_at
      `;
      return job;
    }
    const store = readLocalStore();
    const list = Array.isArray(store.renderJobs) ? [...store.renderJobs] : [];
    const idx = list.findIndex((j) => j.id === job.id);
    if (idx >= 0) list[idx] = job;
    else list.unshift(job);
    store.renderJobs = list.slice(0, 150);
    writeLocalStore(store);
    return job;
  },
};
