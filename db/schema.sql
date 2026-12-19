-- Anime Studio AI - Neon PostgreSQL Schema
-- Compatible with Neon Free Tier serverless Postgres (@neondatabase/serverless)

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
);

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
);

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
);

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
);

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
);

CREATE TABLE IF NOT EXISTS video_settings (
  id TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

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
);

CREATE INDEX IF NOT EXISTS idx_characters_project ON characters(project_id);
CREATE INDEX IF NOT EXISTS idx_episodes_project ON episodes(project_id);
CREATE INDEX IF NOT EXISTS idx_scenes_episode ON scenes(episode_id);
CREATE INDEX IF NOT EXISTS idx_scenes_project ON scenes(project_id);
CREATE INDEX IF NOT EXISTS idx_media_project ON media_assets(project_id);
CREATE INDEX IF NOT EXISTS idx_media_episode ON media_assets(episode_id);
CREATE INDEX IF NOT EXISTS idx_render_jobs_project ON render_jobs(project_id);
