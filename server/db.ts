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
} from '../src/types.ts';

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
      themes JSONB NOT NULL DEFAULT '[]'::jsonb,
      cover_image_url TEXT,
      episode_count INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'In Development',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS characters (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'Supporting',
      age TEXT NOT NULL DEFAULT '',
      personality TEXT NOT NULL DEFAULT '',
      appearance TEXT NOT NULL DEFAULT '',
      backstory TEXT NOT NULL DEFAULT '',
      abilities TEXT NOT NULL DEFAULT '',
      voice_notes TEXT NOT NULL DEFAULT '',
      image_prompt TEXT NOT NULL DEFAULT '',
      image_url TEXT,
      image_source TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS episodes (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      episode_number INTEGER NOT NULL DEFAULT 1,
      title TEXT NOT NULL,
      arc TEXT NOT NULL DEFAULT 'Arc 1',
      summary TEXT NOT NULL DEFAULT '',
      runtime_minutes INTEGER NOT NULL DEFAULT 24,
      status TEXT NOT NULL DEFAULT 'Outline',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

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

  await sql`
    CREATE TABLE IF NOT EXISTS media_assets (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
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

  const existing = await sql`SELECT COUNT(*)::int AS count FROM projects`;
  const count = Number((existing[0] as { count: number } | undefined)?.count ?? 0);
  if (count === 0) {
    const seed = createSeedWorkspace();
    for (const p of seed.projects) {
      await insertProjectNeon(p);
    }
    for (const c of seed.characters) {
      await insertCharacterNeon(c);
    }
    for (const e of seed.episodes) {
      await insertEpisodeNeon(e);
    }
    for (const s of seed.scenes) {
      await insertSceneNeon(s);
    }
    for (const m of seed.mediaAssets) {
      await insertMediaAssetNeon(m);
    }
  }

  neonInitialized = true;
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
    return parsed;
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
    themes: Array.isArray(r.themes) ? r.themes.map(String) : [],
    coverImageUrl: r.cover_image_url ? String(r.cover_image_url) : null,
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
    personality: String(r.personality ?? ''),
    appearance: String(r.appearance ?? ''),
    backstory: String(r.backstory ?? ''),
    abilities: String(r.abilities ?? ''),
    voiceNotes: String(r.voice_notes ?? ''),
    imagePrompt: String(r.image_prompt ?? ''),
    imageUrl: r.image_url ? String(r.image_url) : null,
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
    dialogue: Array.isArray(r.dialogue) ? (r.dialogue as DialogueLine[]) : [],
    imagePrompt: String(r.image_prompt ?? ''),
    videoPrompt: String(r.video_prompt ?? ''),
    imageUrl: r.image_url ? String(r.image_url) : null,
    videoUrl: r.video_url ? String(r.video_url) : null,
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

async function insertProjectNeon(p: AnimeProject): Promise<void> {
  const sql = getSql();
  await sql`
    INSERT INTO projects (
      id, title, logline, genre, style_preset, synopsis, world_setting, themes,
      cover_image_url, episode_count, status, created_at, updated_at
    ) VALUES (
      ${p.id}, ${p.title}, ${p.logline}, ${p.genre}, ${p.stylePreset}, ${p.synopsis},
      ${p.worldSetting}, ${JSON.stringify(p.themes)}::jsonb, ${p.coverImageUrl},
      ${p.episodeCount}, ${p.status}, ${p.createdAt}, ${p.updatedAt}
    )
    ON CONFLICT (id) DO NOTHING
  `;
}

async function insertCharacterNeon(c: AnimeCharacter): Promise<void> {
  const sql = getSql();
  await sql`
    INSERT INTO characters (
      id, project_id, name, role, age, personality, appearance, backstory,
      abilities, voice_notes, image_prompt, image_url, image_source, created_at, updated_at
    ) VALUES (
      ${c.id}, ${c.projectId}, ${c.name}, ${c.role}, ${c.age}, ${c.personality},
      ${c.appearance}, ${c.backstory}, ${c.abilities}, ${c.voiceNotes}, ${c.imagePrompt},
      ${c.imageUrl}, ${c.imageSource}, ${c.createdAt}, ${c.updatedAt}
    )
    ON CONFLICT (id) DO NOTHING
  `;
}

async function insertEpisodeNeon(e: AnimeEpisode): Promise<void> {
  const sql = getSql();
  await sql`
    INSERT INTO episodes (
      id, project_id, episode_number, title, arc, summary, runtime_minutes, status, created_at, updated_at
    ) VALUES (
      ${e.id}, ${e.projectId}, ${e.episodeNumber}, ${e.title}, ${e.arc},
      ${e.summary}, ${e.runtimeMinutes}, ${e.status}, ${e.createdAt}, ${e.updatedAt}
    )
    ON CONFLICT (id) DO NOTHING
  `;
}

async function insertSceneNeon(s: AnimeScene): Promise<void> {
  const sql = getSql();
  await sql`
    INSERT INTO scenes (
      id, project_id, episode_id, scene_number, title, location, time_of_day,
      description, camera_direction, dialogue, image_prompt, video_prompt,
      image_url, video_url, media_status, media_job_id, created_at, updated_at
    ) VALUES (
      ${s.id}, ${s.projectId}, ${s.episodeId}, ${s.sceneNumber}, ${s.title},
      ${s.location}, ${s.timeOfDay}, ${s.description}, ${s.cameraDirection},
      ${JSON.stringify(s.dialogue)}::jsonb, ${s.imagePrompt}, ${s.videoPrompt},
      ${s.imageUrl}, ${s.videoUrl}, ${s.mediaStatus}, ${s.mediaJobId}, ${s.createdAt}, ${s.updatedAt}
    )
    ON CONFLICT (id) DO NOTHING
  `;
}

async function insertMediaAssetNeon(m: MediaAsset): Promise<void> {
  const sql = getSql();
  await sql`
    INSERT INTO media_assets (
      id, project_id, target_type, target_id, media_type, prompt, provider, provider_job_id, url, storage, created_at
    ) VALUES (
      ${m.id}, ${m.projectId}, ${m.targetType}, ${m.targetId}, ${m.mediaType},
      ${m.prompt}, ${m.provider}, ${m.providerJobId}, ${m.url}, ${m.storage}, ${m.createdAt}
    )
    ON CONFLICT (id) DO NOTHING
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
      const [projects, characters, episodes, scenes, mediaAssets] = await Promise.all([
        sql`SELECT * FROM projects ORDER BY updated_at DESC`,
        sql`SELECT * FROM characters ORDER BY created_at ASC`,
        sql`SELECT * FROM episodes ORDER BY episode_number ASC, created_at ASC`,
        sql`SELECT * FROM scenes ORDER BY scene_number ASC, created_at ASC`,
        sql`SELECT * FROM media_assets ORDER BY created_at DESC`,
      ]);
      return {
        projects: projects.map((r) => mapProjectRow(r as Record<string, unknown>)),
        characters: characters.map((r) => mapCharacterRow(r as Record<string, unknown>)),
        episodes: episodes.map((r) => mapEpisodeRow(r as Record<string, unknown>)),
        scenes: scenes.map((r) => mapSceneRow(r as Record<string, unknown>)),
        mediaAssets: mediaAssets.map((r) => mapMediaRow(r as Record<string, unknown>)),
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
          id, title, logline, genre, style_preset, synopsis, world_setting, themes,
          cover_image_url, episode_count, status, created_at, updated_at
        ) VALUES (
          ${project.id}, ${project.title}, ${project.logline}, ${project.genre}, ${project.stylePreset},
          ${project.synopsis}, ${project.worldSetting}, ${JSON.stringify(project.themes)}::jsonb,
          ${project.coverImageUrl}, ${project.episodeCount}, ${project.status},
          ${project.createdAt}, ${project.updatedAt}
        )
        ON CONFLICT (id) DO UPDATE SET
          title = EXCLUDED.title,
          logline = EXCLUDED.logline,
          genre = EXCLUDED.genre,
          style_preset = EXCLUDED.style_preset,
          synopsis = EXCLUDED.synopsis,
          world_setting = EXCLUDED.world_setting,
          themes = EXCLUDED.themes,
          cover_image_url = EXCLUDED.cover_image_url,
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
          id, project_id, name, role, age, personality, appearance, backstory,
          abilities, voice_notes, image_prompt, image_url, image_source, created_at, updated_at
        ) VALUES (
          ${character.id}, ${character.projectId}, ${character.name}, ${character.role},
          ${character.age}, ${character.personality}, ${character.appearance}, ${character.backstory},
          ${character.abilities}, ${character.voiceNotes}, ${character.imagePrompt},
          ${character.imageUrl}, ${character.imageSource}, ${character.createdAt}, ${character.updatedAt}
        )
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          role = EXCLUDED.role,
          age = EXCLUDED.age,
          personality = EXCLUDED.personality,
          appearance = EXCLUDED.appearance,
          backstory = EXCLUDED.backstory,
          abilities = EXCLUDED.abilities,
          voice_notes = EXCLUDED.voice_notes,
          image_prompt = EXCLUDED.image_prompt,
          image_url = EXCLUDED.image_url,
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
          id, project_id, episode_number, title, arc, summary, runtime_minutes, status, created_at, updated_at
        ) VALUES (
          ${episode.id}, ${episode.projectId}, ${episode.episodeNumber}, ${episode.title},
          ${episode.arc}, ${episode.summary}, ${episode.runtimeMinutes}, ${episode.status},
          ${episode.createdAt}, ${episode.updatedAt}
        )
        ON CONFLICT (id) DO UPDATE SET
          episode_number = EXCLUDED.episode_number,
          title = EXCLUDED.title,
          arc = EXCLUDED.arc,
          summary = EXCLUDED.summary,
          runtime_minutes = EXCLUDED.runtime_minutes,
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
          description, camera_direction, dialogue, image_prompt, video_prompt,
          image_url, video_url, media_status, media_job_id, created_at, updated_at
        ) VALUES (
          ${scene.id}, ${scene.projectId}, ${scene.episodeId}, ${scene.sceneNumber},
          ${scene.title}, ${scene.location}, ${scene.timeOfDay}, ${scene.description},
          ${scene.cameraDirection}, ${JSON.stringify(scene.dialogue)}::jsonb,
          ${scene.imagePrompt}, ${scene.videoPrompt}, ${scene.imageUrl}, ${scene.videoUrl},
          ${scene.mediaStatus}, ${scene.mediaJobId}, ${scene.createdAt}, ${scene.updatedAt}
        )
        ON CONFLICT (id) DO UPDATE SET
          episode_id = EXCLUDED.episode_id,
          scene_number = EXCLUDED.scene_number,
          title = EXCLUDED.title,
          location = EXCLUDED.location,
          time_of_day = EXCLUDED.time_of_day,
          description = EXCLUDED.description,
          camera_direction = EXCLUDED.camera_direction,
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
    store.mediaAssets.unshift(asset);
    writeLocalStore(store);
    return asset;
  },
};
