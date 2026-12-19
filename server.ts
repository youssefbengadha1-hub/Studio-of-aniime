import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import { db } from './server/db.ts';
import {
  isVercelBlobEnabled,
  persistMediaToVercelBlob,
  resolveLocalUploadPath,
  uploadImageBufferToStorage,
  uploadVideoBufferToStorage,
} from './server/blob.ts';
import {
  AllVideoProvidersFailedError,
  PROVIDER_ORDER,
  getConfiguredVideoFlags,
  getVideoProviderStatuses,
  pollVideoProviderJob,
  refreshAllConfiguredProviderCredits,
  startVideoRenderWithFallback,
  testVideoProviderConnection,
} from './server/videoEngine.ts';
import {
  GeminiApiError,
  generateAnimeCharacter,
  generateAnimeEpisodes,
  generateAnimeScene,
  generateAnimeStory,
  interpretStudioCommand,
  isGeminiConfigured,
  type InlineReferenceImage,
} from './server/gemini.ts';
import {
  MagicHourApiError,
  createMagicHourImageJob,
  getMagicHourJobStatus,
  isMagicHourConfigured,
} from './server/magichour.ts';
import type {
  AnimeCharacter,
  AnimeEpisode,
  AnimeProject,
  AnimeScene,
  MediaAsset,
  VideoEngineSettings,
  VideoProviderId,
  VideoRenderJob,
} from './src/types.ts';

const app = express();
app.disable('x-powered-by');

// Dedicated body limit for direct image uploads (registered before global 2mb JSON limit)
app.post('/api/uploads/image', express.json({ limit: '12mb' }), async (req, res) => {
  try {
    const schema = z.object({
      dataBase64: z.string().min(16).max(11_500_000),
      folder: z.enum(['characters', 'scenes', 'projects']).default('characters'),
    });
    const parsed = schema.parse(req.body);
    const cleaned = parsed.dataBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
    if (!/^[A-Za-z0-9+/=\r\n]+$/.test(cleaned)) {
      res.status(400).json({ error: 'Invalid base64 image data.' });
      return;
    }
    const buffer = Buffer.from(cleaned, 'base64');
    const uploaded = await uploadImageBufferToStorage(buffer, parsed.folder);
    res.status(201).json(uploaded);
  } catch (err) {
    res.status(getErrorStatus(err, 400)).json({ error: formatErrorMessage(err) });
  }
});

// Dedicated raw binary body parser for video uploads (registered before global JSON parser)
app.post(
  '/api/uploads/video',
  express.raw({
    type: ['video/mp4', 'video/webm', 'video/quicktime', 'application/octet-stream'],
    limit: '50mb',
  }),
  async (req, res) => {
    try {
      const folderParam = typeof req.query.folder === 'string' ? req.query.folder : 'scenes';
      const folder = ['scenes', 'characters', 'episodes', 'projects'].includes(folderParam)
        ? (folderParam as 'scenes' | 'characters' | 'episodes' | 'projects')
        : 'scenes';
      const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const uploaded = await uploadVideoBufferToStorage(buffer, folder);
      res.status(201).json(uploaded);
    } catch (err) {
      res.status(getErrorStatus(err, 400)).json({ error: formatErrorMessage(err) });
    }
  },
);

// Serve locally persisted image & video uploads with HTTP Range support for mobile/desktop video seeking
app.get('/api/uploads/:filename', (req, res) => {
  const filePath = resolveLocalUploadPath(req.params.filename);
  if (!filePath || !fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Uploaded file not found.' });
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const mime =
    ext === '.png'
      ? 'image/png'
      : ext === '.webp'
        ? 'image/webp'
        : ext === '.mp4'
          ? 'video/mp4'
          : ext === '.webm'
            ? 'video/webm'
            : ext === '.mov'
              ? 'video/quicktime'
              : 'image/jpeg';

  res.setHeader('Content-Type', mime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');

  if (mime.startsWith('video/')) {
    const stat = fs.statSync(filePath);
    const total = stat.size;
    const range = req.headers.range;
    res.setHeader('Accept-Ranges', 'bytes');

    if (range) {
      const match = /bytes=(\d*)-(\d*)/.exec(range);
      if (!match) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }
      const start = match[1] ? Number.parseInt(match[1], 10) : 0;
      const end = match[2] ? Math.min(Number.parseInt(match[2], 10), total - 1) : total - 1;
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', String(end - start + 1));
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }

    res.setHeader('Content-Length', String(total));
    fs.createReadStream(filePath).pipe(res);
    return;
  }

  res.sendFile(filePath);
});

app.use(express.json({ limit: '2mb' }));

const safeMediaUrlSchema = z
  .string()
  .nullable()
  .optional()
  .refine(
    (val) => {
      if (!val) return true;
      return (
        val.startsWith('/src/assets/') ||
        val.startsWith('/api/uploads/') ||
        val.startsWith('https://') ||
        val.startsWith('http://')
      );
    },
    { message: 'Media URL must start with https://, http://, /src/assets/, or /api/uploads/.' },
  );

const requiredSafeMediaUrlSchema = z
  .string()
  .min(1)
  .max(2048)
  .refine(
    (val) =>
      val.startsWith('/src/assets/') ||
      val.startsWith('/api/uploads/') ||
      val.startsWith('https://') ||
      val.startsWith('http://'),
    { message: 'Media URL must start with https://, http://, /src/assets/, or /api/uploads/.' },
  );

const projectSchema = z.object({
  id: z.string().min(1).max(120).optional(),
  title: z.string().min(1).max(140),
  logline: z.string().max(400).default(''),
  genre: z.string().min(1).max(60).default('Dark Fantasy'),
  stylePreset: z.string().min(1).max(60).default('Cinematic Cel'),
  synopsis: z.string().max(4000).default(''),
  worldSetting: z.string().max(2000).default(''),
  locations: z.string().max(2000).default(''),
  plotOutline: z.string().max(4000).default(''),
  themes: z.array(z.string().max(80)).max(10).default([]),
  coverImageUrl: safeMediaUrlSchema,
  trailerVideoUrl: safeMediaUrlSchema,
  episodeCount: z.number().int().min(1).max(100).default(12),
  status: z
    .enum(['In Development', 'Pre-Production', 'Storyboarding', 'Completed'])
    .default('In Development'),
  createdAt: z.string().optional(),
});

const characterSchema = z.object({
  id: z.string().min(1).max(120).optional(),
  projectId: z.string().min(1).max(120),
  name: z.string().min(1).max(120),
  role: z.string().max(100).default('Supporting'),
  age: z.string().max(40).default(''),
  gender: z.string().max(60).default(''),
  personality: z.string().max(2000).default(''),
  appearance: z.string().max(2000).default(''),
  backstory: z.string().max(3000).default(''),
  abilities: z.string().max(1000).default(''),
  voiceNotes: z.string().max(600).default(''),
  imagePrompt: z.string().max(2000).default(''),
  imageUrl: safeMediaUrlSchema,
  videoUrl: safeMediaUrlSchema,
  imageSource: z.string().max(60).nullable().optional(),
  createdAt: z.string().optional(),
});

const episodeSchema = z.object({
  id: z.string().min(1).max(120).optional(),
  projectId: z.string().min(1).max(120),
  episodeNumber: z.number().int().min(1).max(999).default(1),
  title: z.string().min(1).max(160),
  arc: z.string().max(120).default('Arc I'),
  summary: z.string().max(3000).default(''),
  runtimeMinutes: z.number().int().min(1).max(180).default(24),
  videoUrl: safeMediaUrlSchema,
  status: z.enum(['Outline', 'Scripted', 'Storyboarded', 'Rendered']).default('Outline'),
  createdAt: z.string().optional(),
});

const dialogueLineSchema = z.object({
  id: z.string().min(1).max(120),
  speaker: z.string().max(120),
  direction: z.string().max(240).optional(),
  line: z.string().max(1500),
});

const sceneSchema = z.object({
  id: z.string().min(1).max(120).optional(),
  projectId: z.string().min(1).max(120),
  episodeId: z.string().min(1).max(120),
  sceneNumber: z.number().int().min(1).max(999).default(1),
  title: z.string().min(1).max(160),
  location: z.string().max(200).default(''),
  timeOfDay: z.string().max(80).default('Twilight'),
  description: z.string().max(4000).default(''),
  cameraDirection: z.string().max(1000).default(''),
  characterIds: z.array(z.string().max(120)).max(30).default([]),
  dialogue: z.array(dialogueLineSchema).max(60).default([]),
  imagePrompt: z.string().max(2000).default(''),
  videoPrompt: z.string().max(2000).default(''),
  imageUrl: safeMediaUrlSchema,
  videoUrl: safeMediaUrlSchema,
  referenceImageUrls: z.array(requiredSafeMediaUrlSchema).max(6).default([]),
  mediaStatus: z.enum(['idle', 'queued', 'rendering', 'complete', 'error']).default('idle'),
  mediaJobId: z.string().max(160).nullable().optional(),
  createdAt: z.string().optional(),
});

const mediaAssetSchema = z.object({
  id: z.string().min(1).max(120).optional(),
  projectId: z.string().min(1).max(120),
  episodeId: z.string().max(120).nullable().optional(),
  title: z.string().max(160).default(''),
  targetType: z.enum(['character', 'scene', 'project', 'episode']).default('project'),
  targetId: z.string().max(120).default(''),
  mediaType: z.enum(['image', 'video']).default('image'),
  prompt: z.string().max(2000).default(''),
  provider: z
    .enum(['magichour', 'fal', 'runway', 'luma', 'replicate', 'upload', 'studio', 'manual'])
    .default('manual'),
  providerJobId: z.string().max(160).nullable().optional(),
  url: requiredSafeMediaUrlSchema,
  storage: z.enum(['blob', 'external', 'local']).default('external'),
  createdAt: z.string().optional(),
});

function formatErrorMessage(err: unknown): string {
  if (err instanceof z.ZodError) {
    return err.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ');
  }
  if (err instanceof Error) return err.message;
  return 'An unexpected server error occurred.';
}

function getErrorStatus(err: unknown, fallback = 500): number {
  if (err instanceof z.ZodError) return 400;
  if (err instanceof GeminiApiError) return err.statusCode;
  if (err instanceof MagicHourApiError) return err.statusCode;
  if (err instanceof AllVideoProvidersFailedError) return err.statusCode;
  return fallback;
}

// Safe integration readiness endpoint (boolean flags only, never exposes keys)
app.get('/api/health/integrations', (_req, res) => {
  const videoFlags = getConfiguredVideoFlags();
  res.json({
    gemini: isGeminiConfigured(),
    ...videoFlags,
    neonDb: db.isNeonEnabled(),
    vercelBlob: isVercelBlobEnabled(),
  });
});

app.get('/api/workspace', async (_req, res) => {
  try {
    const workspace = await db.getWorkspace();
    const videoFlags = getConfiguredVideoFlags();
    res.json({
      workspace,
      capabilities: {
        gemini: isGeminiConfigured(),
        ...videoFlags,
        neonDb: db.isNeonEnabled(),
        vercelBlob: isVercelBlobEnabled(),
      },
    });
  } catch (err) {
    console.error('Error loading workspace:', err);
    res.status(500).json({ error: 'Failed to load studio workspace.' });
  }
});

// REST GET Collection Endpoints (prevents 404 / HTML fallback on direct API requests)
app.get('/api/projects', async (_req, res) => {
  try {
    const ws = await db.getWorkspace();
    res.json(ws.projects);
  } catch (err) {
    res.status(500).json({ error: formatErrorMessage(err) });
  }
});

app.get('/api/projects/:id', async (req, res) => {
  try {
    const ws = await db.getWorkspace();
    const project = ws.projects.find((p) => p.id === req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    res.json({
      project,
      characters: ws.characters.filter((c) => c.projectId === project.id),
      episodes: ws.episodes.filter((e) => e.projectId === project.id),
      scenes: ws.scenes.filter((s) => s.projectId === project.id),
      mediaAssets: ws.mediaAssets.filter((m) => m.projectId === project.id),
    });
  } catch (err) {
    res.status(500).json({ error: formatErrorMessage(err) });
  }
});

app.get('/api/characters', async (req, res) => {
  try {
    const ws = await db.getWorkspace();
    const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : '';
    const list = projectId
      ? ws.characters.filter((c) => c.projectId === projectId)
      : ws.characters;
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: formatErrorMessage(err) });
  }
});

app.get('/api/episodes', async (req, res) => {
  try {
    const ws = await db.getWorkspace();
    const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : '';
    const list = projectId
      ? ws.episodes.filter((e) => e.projectId === projectId)
      : ws.episodes;
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: formatErrorMessage(err) });
  }
});

app.get('/api/scenes', async (req, res) => {
  try {
    const ws = await db.getWorkspace();
    const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : '';
    const episodeId = typeof req.query.episodeId === 'string' ? req.query.episodeId : '';
    let list = ws.scenes;
    if (projectId) list = list.filter((s) => s.projectId === projectId);
    if (episodeId) list = list.filter((s) => s.episodeId === episodeId);
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: formatErrorMessage(err) });
  }
});

app.get('/api/media', async (req, res) => {
  try {
    const ws = await db.getWorkspace();
    const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : '';
    const episodeId = typeof req.query.episodeId === 'string' ? req.query.episodeId : '';
    let list = ws.mediaAssets;
    if (projectId) list = list.filter((m) => m.projectId === projectId);
    if (episodeId) list = list.filter((m) => m.episodeId === episodeId);
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: formatErrorMessage(err) });
  }
});

// Projects CRUD
app.post('/api/projects', async (req, res) => {
  try {
    const parsed = projectSchema.parse(req.body);
    const now = new Date().toISOString();
    const project: AnimeProject = {
      id: parsed.id ?? `proj_${randomUUID()}`,
      title: parsed.title.trim(),
      logline: parsed.logline.trim(),
      genre: parsed.genre,
      stylePreset: parsed.stylePreset,
      synopsis: parsed.synopsis.trim(),
      worldSetting: parsed.worldSetting.trim(),
      locations: parsed.locations.trim(),
      plotOutline: parsed.plotOutline.trim(),
      themes: parsed.themes,
      coverImageUrl: parsed.coverImageUrl ?? null,
      trailerVideoUrl: parsed.trailerVideoUrl ?? null,
      episodeCount: parsed.episodeCount,
      status: parsed.status,
      createdAt: parsed.createdAt ?? now,
      updatedAt: now,
    };
    await db.saveProject(project);
    res.status(201).json(project);
  } catch (err) {
    res.status(getErrorStatus(err, 400)).json({ error: formatErrorMessage(err) });
  }
});

app.put('/api/projects/:id', async (req, res) => {
  try {
    const parsed = projectSchema.parse({ ...req.body, id: req.params.id });
    const now = new Date().toISOString();
    const project: AnimeProject = {
      id: req.params.id,
      title: parsed.title.trim(),
      logline: parsed.logline.trim(),
      genre: parsed.genre,
      stylePreset: parsed.stylePreset,
      synopsis: parsed.synopsis.trim(),
      worldSetting: parsed.worldSetting.trim(),
      locations: parsed.locations.trim(),
      plotOutline: parsed.plotOutline.trim(),
      themes: parsed.themes,
      coverImageUrl: parsed.coverImageUrl ?? null,
      trailerVideoUrl: parsed.trailerVideoUrl ?? null,
      episodeCount: parsed.episodeCount,
      status: parsed.status,
      createdAt: parsed.createdAt ?? now,
      updatedAt: now,
    };
    await db.saveProject(project);
    res.json(project);
  } catch (err) {
    res.status(getErrorStatus(err, 400)).json({ error: formatErrorMessage(err) });
  }
});

app.delete('/api/projects/:id', async (req, res) => {
  try {
    await db.deleteProject(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: formatErrorMessage(err) });
  }
});

// Characters CRUD
app.post('/api/characters', async (req, res) => {
  try {
    const parsed = characterSchema.parse(req.body);
    const now = new Date().toISOString();
    const character: AnimeCharacter = {
      id: parsed.id ?? `char_${randomUUID()}`,
      projectId: parsed.projectId,
      name: parsed.name.trim(),
      role: parsed.role.trim(),
      age: parsed.age.trim(),
      gender: parsed.gender.trim(),
      personality: parsed.personality.trim(),
      appearance: parsed.appearance.trim(),
      backstory: parsed.backstory.trim(),
      abilities: parsed.abilities.trim(),
      voiceNotes: parsed.voiceNotes.trim(),
      imagePrompt: parsed.imagePrompt.trim(),
      imageUrl: parsed.imageUrl ?? null,
      videoUrl: parsed.videoUrl ?? null,
      imageSource: parsed.imageSource ?? null,
      createdAt: parsed.createdAt ?? now,
      updatedAt: now,
    };
    await db.saveCharacter(character);
    res.status(201).json(character);
  } catch (err) {
    res.status(getErrorStatus(err, 400)).json({ error: formatErrorMessage(err) });
  }
});

app.put('/api/characters/:id', async (req, res) => {
  try {
    const parsed = characterSchema.parse({ ...req.body, id: req.params.id });
    const now = new Date().toISOString();
    const character: AnimeCharacter = {
      id: req.params.id,
      projectId: parsed.projectId,
      name: parsed.name.trim(),
      role: parsed.role.trim(),
      age: parsed.age.trim(),
      gender: parsed.gender.trim(),
      personality: parsed.personality.trim(),
      appearance: parsed.appearance.trim(),
      backstory: parsed.backstory.trim(),
      abilities: parsed.abilities.trim(),
      voiceNotes: parsed.voiceNotes.trim(),
      imagePrompt: parsed.imagePrompt.trim(),
      imageUrl: parsed.imageUrl ?? null,
      videoUrl: parsed.videoUrl ?? null,
      imageSource: parsed.imageSource ?? null,
      createdAt: parsed.createdAt ?? now,
      updatedAt: now,
    };
    await db.saveCharacter(character);
    res.json(character);
  } catch (err) {
    res.status(getErrorStatus(err, 400)).json({ error: formatErrorMessage(err) });
  }
});

app.delete('/api/characters/:id', async (req, res) => {
  try {
    await db.deleteCharacter(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: formatErrorMessage(err) });
  }
});

// Episodes CRUD
app.post('/api/episodes', async (req, res) => {
  try {
    const parsed = episodeSchema.parse(req.body);
    const now = new Date().toISOString();
    const episode: AnimeEpisode = {
      id: parsed.id ?? `ep_${randomUUID()}`,
      projectId: parsed.projectId,
      episodeNumber: parsed.episodeNumber,
      title: parsed.title.trim(),
      arc: parsed.arc.trim(),
      summary: parsed.summary.trim(),
      runtimeMinutes: parsed.runtimeMinutes,
      videoUrl: parsed.videoUrl ?? null,
      status: parsed.status,
      createdAt: parsed.createdAt ?? now,
      updatedAt: now,
    };
    await db.saveEpisode(episode);
    res.status(201).json(episode);
  } catch (err) {
    res.status(getErrorStatus(err, 400)).json({ error: formatErrorMessage(err) });
  }
});

app.put('/api/episodes/:id', async (req, res) => {
  try {
    const parsed = episodeSchema.parse({ ...req.body, id: req.params.id });
    const now = new Date().toISOString();
    const episode: AnimeEpisode = {
      id: req.params.id,
      projectId: parsed.projectId,
      episodeNumber: parsed.episodeNumber,
      title: parsed.title.trim(),
      arc: parsed.arc.trim(),
      summary: parsed.summary.trim(),
      runtimeMinutes: parsed.runtimeMinutes,
      videoUrl: parsed.videoUrl ?? null,
      status: parsed.status,
      createdAt: parsed.createdAt ?? now,
      updatedAt: now,
    };
    await db.saveEpisode(episode);
    res.json(episode);
  } catch (err) {
    res.status(getErrorStatus(err, 400)).json({ error: formatErrorMessage(err) });
  }
});

app.delete('/api/episodes/:id', async (req, res) => {
  try {
    await db.deleteEpisode(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: formatErrorMessage(err) });
  }
});

// Scenes CRUD
app.post('/api/scenes', async (req, res) => {
  try {
    const parsed = sceneSchema.parse(req.body);
    const now = new Date().toISOString();
    const scene: AnimeScene = {
      id: parsed.id ?? `scn_${randomUUID()}`,
      projectId: parsed.projectId,
      episodeId: parsed.episodeId,
      sceneNumber: parsed.sceneNumber,
      title: parsed.title.trim(),
      location: parsed.location.trim(),
      timeOfDay: parsed.timeOfDay.trim(),
      description: parsed.description.trim(),
      cameraDirection: parsed.cameraDirection.trim(),
      characterIds: parsed.characterIds,
      dialogue: parsed.dialogue,
      imagePrompt: parsed.imagePrompt.trim(),
      videoPrompt: parsed.videoPrompt.trim(),
      imageUrl: parsed.imageUrl ?? null,
      videoUrl: parsed.videoUrl ?? null,
      referenceImageUrls: parsed.referenceImageUrls,
      mediaStatus: parsed.mediaStatus,
      mediaJobId: parsed.mediaJobId ?? null,
      createdAt: parsed.createdAt ?? now,
      updatedAt: now,
    };
    await db.saveScene(scene);
    res.status(201).json(scene);
  } catch (err) {
    res.status(getErrorStatus(err, 400)).json({ error: formatErrorMessage(err) });
  }
});

app.put('/api/scenes/:id', async (req, res) => {
  try {
    const parsed = sceneSchema.parse({ ...req.body, id: req.params.id });
    const now = new Date().toISOString();
    const scene: AnimeScene = {
      id: req.params.id,
      projectId: parsed.projectId,
      episodeId: parsed.episodeId,
      sceneNumber: parsed.sceneNumber,
      title: parsed.title.trim(),
      location: parsed.location.trim(),
      timeOfDay: parsed.timeOfDay.trim(),
      description: parsed.description.trim(),
      cameraDirection: parsed.cameraDirection.trim(),
      characterIds: parsed.characterIds,
      dialogue: parsed.dialogue,
      imagePrompt: parsed.imagePrompt.trim(),
      videoPrompt: parsed.videoPrompt.trim(),
      imageUrl: parsed.imageUrl ?? null,
      videoUrl: parsed.videoUrl ?? null,
      referenceImageUrls: parsed.referenceImageUrls,
      mediaStatus: parsed.mediaStatus,
      mediaJobId: parsed.mediaJobId ?? null,
      createdAt: parsed.createdAt ?? now,
      updatedAt: now,
    };
    await db.saveScene(scene);
    res.json(scene);
  } catch (err) {
    res.status(getErrorStatus(err, 400)).json({ error: formatErrorMessage(err) });
  }
});

app.delete('/api/scenes/:id', async (req, res) => {
  try {
    await db.deleteScene(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: formatErrorMessage(err) });
  }
});

// Media Vault CRUD
app.post('/api/media/assets', async (req, res) => {
  try {
    const parsed = mediaAssetSchema.parse(req.body);
    const asset: MediaAsset = {
      id: parsed.id ?? `med_${randomUUID()}`,
      projectId: parsed.projectId,
      episodeId: parsed.episodeId ?? null,
      title: parsed.title.trim() || 'Untitled Media',
      targetType: parsed.targetType,
      targetId: parsed.targetId || parsed.projectId,
      mediaType: parsed.mediaType,
      prompt: parsed.prompt.trim(),
      provider: parsed.provider,
      providerJobId: parsed.providerJobId ?? null,
      url: parsed.url,
      storage: parsed.storage,
      createdAt: parsed.createdAt ?? new Date().toISOString(),
    };
    await db.saveMediaAsset(asset);
    res.status(201).json(asset);
  } catch (err) {
    res.status(getErrorStatus(err, 400)).json({ error: formatErrorMessage(err) });
  }
});

app.put('/api/media/assets/:id', async (req, res) => {
  try {
    const parsed = mediaAssetSchema.parse({ ...req.body, id: req.params.id });
    const asset: MediaAsset = {
      id: req.params.id,
      projectId: parsed.projectId,
      episodeId: parsed.episodeId ?? null,
      title: parsed.title.trim() || 'Untitled Media',
      targetType: parsed.targetType,
      targetId: parsed.targetId || parsed.projectId,
      mediaType: parsed.mediaType,
      prompt: parsed.prompt.trim(),
      provider: parsed.provider,
      providerJobId: parsed.providerJobId ?? null,
      url: parsed.url,
      storage: parsed.storage,
      createdAt: parsed.createdAt ?? new Date().toISOString(),
    };
    await db.saveMediaAsset(asset);
    res.json(asset);
  } catch (err) {
    res.status(getErrorStatus(err, 400)).json({ error: formatErrorMessage(err) });
  }
});

app.delete('/api/media/assets/:id', async (req, res) => {
  try {
    await db.deleteMediaAsset(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: formatErrorMessage(err) });
  }
});

// Gemini AI Generation Endpoints
app.post('/api/gemini/story', async (req, res) => {
  try {
    const schema = z.object({
      prompt: z.string().min(3).max(1500),
      genre: z.string().min(1).max(60),
      stylePreset: z.string().min(1).max(60),
      episodeCount: z.number().int().min(1).max(50).optional(),
    });
    const input = schema.parse(req.body);
    const story = await generateAnimeStory(input);
    res.json(story);
  } catch (err) {
    res.status(getErrorStatus(err)).json({ error: formatErrorMessage(err) });
  }
});

app.post('/api/gemini/character', async (req, res) => {
  try {
    const schema = z.object({
      projectTitle: z.string().min(1).max(140),
      genre: z.string().max(60).default('Dark Fantasy'),
      stylePreset: z.string().max(60).default('Cinematic Cel'),
      worldSetting: z.string().max(2000).default(''),
      prompt: z.string().min(3).max(1500),
      existingNames: z.array(z.string().max(120)).max(50).default([]),
    });
    const input = schema.parse(req.body);
    const character = await generateAnimeCharacter(input);
    res.json(character);
  } catch (err) {
    res.status(getErrorStatus(err)).json({ error: formatErrorMessage(err) });
  }
});

app.post('/api/gemini/episodes', async (req, res) => {
  try {
    const schema = z.object({
      projectTitle: z.string().min(1).max(140),
      synopsis: z.string().max(4000).default(''),
      genre: z.string().max(60).default('Dark Fantasy'),
      worldSetting: z.string().max(2000).default(''),
      characters: z
        .array(z.object({ name: z.string().max(120), role: z.string().max(120) }))
        .max(30)
        .default([]),
      existingCount: z.number().int().min(0).max(200).default(0),
      count: z.number().int().min(1).max(6).default(3),
      prompt: z.string().min(2).max(1500),
    });
    const input = schema.parse(req.body);
    const episodes = await generateAnimeEpisodes(input);
    res.json({ episodes });
  } catch (err) {
    res.status(getErrorStatus(err)).json({ error: formatErrorMessage(err) });
  }
});

app.post('/api/gemini/command', async (req, res) => {
  try {
    const schema = z.object({
      command: z.string().min(1).max(1500),
    });
    const { command } = schema.parse(req.body);
    const result = await interpretStudioCommand(command);
    res.json(result);
  } catch (err) {
    res.status(getErrorStatus(err)).json({ error: formatErrorMessage(err) });
  }
});

app.post('/api/gemini/scene', async (req, res) => {
  try {
    const schema = z.object({
      projectTitle: z.string().min(1).max(140),
      genre: z.string().max(60).default('Dark Fantasy'),
      stylePreset: z.string().max(60).default('Cinematic Cel'),
      episodeTitle: z.string().max(160).default('Episode'),
      episodeSummary: z.string().max(3000).default(''),
      characters: z
        .array(
          z.object({
            name: z.string().max(120),
            role: z.string().max(120),
            personality: z.string().max(1000),
            appearance: z.string().max(1000).optional(),
          }),
        )
        .max(20)
        .default([]),
      prompt: z.string().min(2).max(4000),
      exactMode: z.boolean().default(true),
      referenceImageUrls: z.array(requiredSafeMediaUrlSchema).max(4).default([]),
    });
    const input = schema.parse(req.body);

    // Load local uploaded reference images safely so Gemini preserves character appearance/outfit/hair
    const referenceImages: InlineReferenceImage[] = [];
    for (const refUrl of input.referenceImageUrls) {
      if (refUrl.startsWith('/api/uploads/')) {
        const filename = path.basename(refUrl.split('?')[0]);
        const filePath = resolveLocalUploadPath(filename);
        if (filePath && fs.existsSync(filePath)) {
          const stat = fs.statSync(filePath);
          if (stat.size > 0 && stat.size <= 5 * 1024 * 1024) {
            const ext = path.extname(filePath).toLowerCase();
            const mimeType =
              ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
            referenceImages.push({
              mimeType,
              dataBase64: fs.readFileSync(filePath).toString('base64'),
            });
          }
        }
      }
    }

    const scene = await generateAnimeScene({
      ...input,
      referenceImages,
    });
    res.json(scene);
  } catch (err) {
    res.status(getErrorStatus(err)).json({ error: formatErrorMessage(err) });
  }
});

// Magic Hour Media Generation Endpoints
app.post('/api/media/image', async (req, res) => {
  try {
    const schema = z.object({
      name: z.string().min(1).max(100),
      prompt: z.string().min(3).max(2000),
      aspectRatio: z.enum(['16:9', '1:1', '9:16', '4:3', '3:4']).default('16:9'),
      resolution: z.enum(['640px', '1k', '2k']).default('1k'),
      projectId: z.string().min(1).max(120),
      targetType: z.enum(['character', 'scene', 'project']),
      targetId: z.string().min(1).max(120),
    });
    const input = schema.parse(req.body);
    if (!isMagicHourConfigured()) {
      res.status(503).json({
        error:
          'Magic Hour image generation requires the MAGIC_HOUR_API_KEY server environment variable. Add it in Settings > Secrets or your deployment environment variables to render live images.',
        code: 'MAGIC_HOUR_NOT_CONFIGURED',
      });
      return;
    }

    const job = await createMagicHourImageJob({
      name: input.name,
      prompt: input.prompt,
      aspectRatio: input.aspectRatio,
      resolution: input.resolution,
    });

    if (input.targetType === 'scene') {
      const ws = await db.getWorkspace();
      const targetScene = ws.scenes.find((s) => s.id === input.targetId);
      if (targetScene) {
        await db.saveScene({
          ...targetScene,
          mediaStatus: 'queued',
          mediaJobId: job.id,
          updatedAt: new Date().toISOString(),
        });
      }
    }

    res.status(202).json({
      jobId: job.id,
      status: job.status,
      mediaType: 'image',
      targetType: input.targetType,
      targetId: input.targetId,
    });
  } catch (err) {
    res.status(getErrorStatus(err)).json({
      error: formatErrorMessage(err),
      ...(err instanceof MagicHourApiError && err.code ? { code: err.code } : {}),
    });
  }
});

// Video Engine Settings & Health Checks (server-side env vars only, never exposes keys)
app.get('/api/video-engine/settings', async (_req, res) => {
  try {
    const settings = await db.getVideoSettings();
    const providers = getVideoProviderStatuses(settings);
    const capabilities = getConfiguredVideoFlags();
    res.json({ settings, providers, capabilities });
  } catch (err) {
    res.status(500).json({ error: formatErrorMessage(err) });
  }
});

app.put('/api/video-engine/settings', async (req, res) => {
  try {
    const schema = z.object({
      autoFallback: z.boolean().default(true),
      defaultAspectRatio: z.enum(['16:9', '9:16', '1:1']).default('16:9'),
      defaultDurationSeconds: z.union([z.literal(5), z.literal(10)]).default(5),
      defaultResolution: z.enum(['480p', '720p']).default('480p'),
      providers: z
        .array(
          z.object({
            id: z.enum(['magichour', 'fal', 'runway', 'luma', 'replicate']),
            enabled: z.boolean(),
            priority: z.number().int().min(1).max(20),
            model: z.string().max(120).default(''),
          }),
        )
        .min(1)
        .max(10),
    });
    const parsed = schema.parse(req.body);
    const saved = await db.saveVideoSettings({
      ...parsed,
      updatedAt: new Date().toISOString(),
    } as VideoEngineSettings);
    const providers = getVideoProviderStatuses(saved);
    const capabilities = getConfiguredVideoFlags();
    res.json({ settings: saved, providers, capabilities });
  } catch (err) {
    res.status(getErrorStatus(err, 400)).json({ error: formatErrorMessage(err) });
  }
});

app.post('/api/video-engine/test/:providerId', async (req, res) => {
  try {
    const providerId = req.params.providerId as VideoProviderId;
    if (!PROVIDER_ORDER.includes(providerId)) {
      res.status(400).json({ error: 'Unknown video provider.' });
      return;
    }
    const result = await testVideoProviderConnection(providerId);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: formatErrorMessage(err) });
  }
});

// Pre-render live credit check across all configured video providers (no secrets exposed)
app.get('/api/video-engine/credits', async (_req, res) => {
  try {
    const settings = await db.getVideoSettings();
    const providers = await refreshAllConfiguredProviderCredits(settings);
    const capabilities = getConfiguredVideoFlags();
    res.json({ providers, capabilities, checkedAt: new Date().toISOString() });
  } catch (err) {
    res.status(500).json({ error: formatErrorMessage(err) });
  }
});

app.get('/api/video-jobs', async (req, res) => {
  try {
    const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
    const jobs = await db.getRenderJobs(projectId);
    res.json(jobs);
  } catch (err) {
    res.status(500).json({ error: formatErrorMessage(err) });
  }
});

async function attachCompletedVideoToTarget(params: {
  projectId: string;
  targetType: 'project' | 'character' | 'episode' | 'scene';
  targetId: string;
  videoUrl: string;
  prompt: string;
  provider: MediaAsset['provider'];
  providerJobId: string | null;
  storage: 'blob' | 'local' | 'external';
  title?: string;
}): Promise<{ asset: MediaAsset; resolvedEpisodeId: string | null; resolvedTitle: string }> {
  const ws = await db.getWorkspace();
  const now = new Date().toISOString();
  let resolvedEpisodeId: string | null = null;
  let resolvedTitle = params.title?.trim() || `${params.targetType} video`;

  if (params.targetType === 'scene') {
    const target = ws.scenes.find((s) => s.id === params.targetId);
    if (target) {
      resolvedEpisodeId = target.episodeId;
      resolvedTitle = params.title?.trim() || `Scene ${target.sceneNumber}: ${target.title}`;
      await db.saveScene({
        ...target,
        videoUrl: params.videoUrl,
        mediaStatus: 'complete',
        mediaJobId: params.providerJobId,
        updatedAt: now,
      });
    }
  } else if (params.targetType === 'episode') {
    const target = ws.episodes.find((e) => e.id === params.targetId);
    if (target) {
      resolvedEpisodeId = target.id;
      resolvedTitle = params.title?.trim() || `Episode ${target.episodeNumber}: ${target.title} Preview`;
      await db.saveEpisode({
        ...target,
        videoUrl: params.videoUrl,
        updatedAt: now,
      });
    }
  } else if (params.targetType === 'character') {
    const target = ws.characters.find((c) => c.id === params.targetId);
    if (target) {
      resolvedTitle = params.title?.trim() || `${target.name} Motion Clip`;
      await db.saveCharacter({
        ...target,
        videoUrl: params.videoUrl,
        updatedAt: now,
      });
    }
  } else if (params.targetType === 'project') {
    const target = ws.projects.find((p) => p.id === params.targetId);
    if (target) {
      resolvedTitle = params.title?.trim() || `${target.title} Teaser Trailer`;
      await db.saveProject({
        ...target,
        trailerVideoUrl: params.videoUrl,
        updatedAt: now,
      });
    }
  }

  const asset: MediaAsset = {
    id: `med_${randomUUID()}`,
    projectId: params.projectId,
    episodeId: resolvedEpisodeId,
    title: resolvedTitle,
    targetType: params.targetType,
    targetId: params.targetId,
    mediaType: 'video',
    prompt: params.prompt,
    provider: params.provider,
    providerJobId: params.providerJobId,
    url: params.videoUrl,
    storage: params.storage,
    createdAt: now,
  };
  await db.saveMediaAsset(asset);
  return { asset, resolvedEpisodeId, resolvedTitle };
}

// Attach an uploaded or external video URL directly to a Project, Character, Episode, or Scene
app.post('/api/video-jobs/attach', async (req, res) => {
  try {
    const schema = z.object({
      projectId: z.string().min(1).max(120),
      targetType: z.enum(['project', 'character', 'episode', 'scene']),
      targetId: z.string().min(1).max(120),
      title: z.string().max(160).optional(),
      prompt: z.string().max(2000).default(''),
      url: requiredSafeMediaUrlSchema,
      source: z.enum(['upload', 'external']).default('external'),
      storage: z.enum(['blob', 'local', 'external']).default('external'),
    });
    const input = schema.parse(req.body);
    const attached = await attachCompletedVideoToTarget({
      projectId: input.projectId,
      targetType: input.targetType,
      targetId: input.targetId,
      videoUrl: input.url,
      prompt: input.prompt,
      provider: input.source === 'upload' ? 'upload' : 'manual',
      providerJobId: null,
      storage: input.storage,
      title: input.title,
    });
    const now = new Date().toISOString();
    const job: VideoRenderJob = {
      id: `vjob_${randomUUID()}`,
      projectId: input.projectId,
      episodeId: attached.resolvedEpisodeId,
      targetType: input.targetType,
      targetId: input.targetId,
      targetTitle: attached.resolvedTitle,
      prompt: input.prompt || (input.source === 'upload' ? 'Uploaded video clip' : 'External video URL'),
      aspectRatio: '16:9',
      durationSeconds: 0,
      resolution: '720p',
      provider: input.source,
      providerJobId: null,
      status: 'completed',
      fallbackUsed: false,
      attemptedProviders: [],
      videoUrl: input.url,
      storage: input.storage,
      errorMessage: null,
      errorCode: null,
      createdAt: now,
      updatedAt: now,
    };
    await db.saveRenderJob(job);
    res.status(201).json({ job, mediaAsset: attached.asset });
  } catch (err) {
    res.status(getErrorStatus(err, 400)).json({ error: formatErrorMessage(err) });
  }
});

// Unified Video Render Endpoint with Automatic Multi-Provider Fallback (Text-to-Video & Image-to-Video)
app.post('/api/media/video', async (req, res) => {
  const schema = z.object({
    name: z.string().min(1).max(120),
    prompt: z.string().min(3).max(4000),
    mode: z.enum(['text-to-video', 'image-to-video']).default('text-to-video'),
    style: z.enum(['Anime', 'Manga', 'Cinematic', 'Exact']).default('Exact'),
    aspectRatio: z.enum(['16:9', '9:16', '1:1']).optional(),
    durationSeconds: z.number().int().min(3).max(10).optional(),
    resolution: z.enum(['480p', '720p']).optional(),
    imageUrl: safeMediaUrlSchema,
    preferredProvider: z.enum(['magichour', 'fal', 'runway', 'luma', 'replicate']).optional(),
    projectId: z.string().min(1).max(120),
    episodeId: z.string().max(120).nullable().optional(),
    targetType: z.enum(['scene', 'project', 'character', 'episode']),
    targetId: z.string().min(1).max(120),
  });

  let input: z.infer<typeof schema>;
  try {
    input = schema.parse(req.body);
  } catch (err) {
    res.status(400).json({ error: formatErrorMessage(err) });
    return;
  }

  const now = new Date().toISOString();
  const settings = await db.getVideoSettings();
  const aspectRatio = input.aspectRatio ?? settings.defaultAspectRatio;
  const durationSeconds = input.durationSeconds ?? settings.defaultDurationSeconds;
  const resolution = input.resolution ?? settings.defaultResolution;
  const jobId = `vjob_${randomUUID()}`;

  // Resolve episodeId for scenes/episodes
  let resolvedEpisodeId: string | null = input.episodeId ?? null;
  if (!resolvedEpisodeId && input.targetType === 'episode') {
    resolvedEpisodeId = input.targetId;
  } else if (!resolvedEpisodeId && input.targetType === 'scene') {
    const ws = await db.getWorkspace();
    resolvedEpisodeId = ws.scenes.find((s) => s.id === input.targetId)?.episodeId ?? null;
  }

  try {
    const started = await startVideoRenderWithFallback(settings, {
      name: input.name,
      prompt: input.prompt,
      mode: input.mode,
      style: input.style,
      aspectRatio,
      durationSeconds,
      resolution,
      imageUrl: input.imageUrl ?? null,
      preferredProvider: input.preferredProvider,
    });

    const job: VideoRenderJob = {
      id: jobId,
      projectId: input.projectId,
      episodeId: resolvedEpisodeId,
      targetType: input.targetType,
      targetId: input.targetId,
      targetTitle: input.name,
      prompt: input.prompt,
      mode: input.mode,
      videoStyle: input.style,
      imageRefUrl: input.imageUrl ?? null,
      aspectRatio,
      durationSeconds,
      resolution,
      provider: started.provider,
      providerJobId: started.providerJobId,
      status: started.providerStatus,
      fallbackUsed: started.fallbackUsed,
      attemptedProviders: started.attemptedProviders,
      videoUrl: null,
      storage: null,
      errorMessage: null,
      errorCode: null,
      createdAt: now,
      updatedAt: now,
    };
    await db.saveRenderJob(job);

    if (input.targetType === 'scene') {
      const ws = await db.getWorkspace();
      const targetScene = ws.scenes.find((s) => s.id === input.targetId);
      if (targetScene) {
        await db.saveScene({
          ...targetScene,
          mediaStatus: started.providerStatus === 'rendering' ? 'rendering' : 'queued',
          mediaJobId: job.id,
          updatedAt: now,
        });
      }
    }

    res.status(202).json({
      jobId: job.id,
      provider: started.provider,
      status: job.status,
      fallbackUsed: started.fallbackUsed,
      attemptedProviders: started.attemptedProviders,
      mediaType: 'video',
      targetType: input.targetType,
      targetId: input.targetId,
      job,
    });
  } catch (err) {
    const isAllFailed = err instanceof AllVideoProvidersFailedError;
    const errorCode = isAllFailed ? err.code : 'VIDEO_RENDER_ERROR';
    const errorMessage = formatErrorMessage(err);
    const attemptedProviders = isAllFailed ? err.attemptedProviders : [];
    const statusCode = isAllFailed ? err.statusCode : 502;

    const failedJob: VideoRenderJob = {
      id: jobId,
      projectId: input.projectId,
      episodeId: resolvedEpisodeId,
      targetType: input.targetType,
      targetId: input.targetId,
      targetTitle: input.name,
      prompt: input.prompt,
      mode: input.mode,
      videoStyle: input.style,
      imageRefUrl: input.imageUrl ?? null,
      aspectRatio,
      durationSeconds,
      resolution,
      provider: null,
      providerJobId: null,
      status: 'failed',
      fallbackUsed: false,
      attemptedProviders,
      videoUrl: null,
      storage: null,
      errorMessage,
      errorCode,
      createdAt: now,
      updatedAt: now,
    };
    await db.saveRenderJob(failedJob);

    if (input.targetType === 'scene') {
      const ws = await db.getWorkspace();
      const targetScene = ws.scenes.find((s) => s.id === input.targetId);
      if (targetScene) {
        await db.saveScene({
          ...targetScene,
          mediaStatus: 'error',
          mediaJobId: failedJob.id,
          updatedAt: now,
        });
      }
    }

    res.status(statusCode).json({
      error: errorMessage,
      code: errorCode,
      attemptedProviders,
      job: failedJob,
    });
  }
});

// Unified Video Job Polling Endpoint (supports Magic Hour, fal.ai, Runway, Luma, and Replicate)
app.get('/api/video-jobs/:jobId', async (req, res) => {
  try {
    const jobs = await db.getRenderJobs();
    const job = jobs.find((j) => j.id === req.params.jobId);
    if (!job) {
      res.status(404).json({ error: 'Video render job not found.' });
      return;
    }

    if (job.status === 'completed' || job.status === 'failed') {
      res.json({ job, status: job.status, url: job.videoUrl ?? undefined, error: job.errorMessage ?? undefined });
      return;
    }

    if (
      !job.provider ||
      job.provider === 'upload' ||
      job.provider === 'external' ||
      !job.providerJobId
    ) {
      res.json({ job, status: job.status });
      return;
    }

    const polled = await pollVideoProviderJob(job.provider, job.providerJobId);
    const now = new Date().toISOString();

    if (polled.status === 'completed' && polled.videoUrl) {
      const persisted = await persistMediaToVercelBlob(
        polled.videoUrl,
        `${job.targetType}-${job.targetId}-${job.id}.mp4`,
      );

      const attached = await attachCompletedVideoToTarget({
        projectId: job.projectId,
        targetType: job.targetType,
        targetId: job.targetId,
        videoUrl: persisted.url,
        prompt: job.prompt,
        provider: job.provider,
        providerJobId: job.providerJobId,
        storage: persisted.storage,
        title: job.targetTitle,
      });

      const completedJob: VideoRenderJob = {
        ...job,
        status: 'completed',
        videoUrl: persisted.url,
        storage: persisted.storage,
        errorMessage: null,
        errorCode: null,
        updatedAt: now,
      };
      await db.saveRenderJob(completedJob);

      res.json({
        status: 'completed',
        url: persisted.url,
        storage: persisted.storage,
        provider: job.provider,
        fallbackUsed: job.fallbackUsed,
        job: completedJob,
        mediaAsset: attached.asset,
      });
      return;
    }

    if (polled.status === 'failed') {
      const failedJob: VideoRenderJob = {
        ...job,
        status: 'failed',
        errorMessage: polled.error || 'Video provider failed to complete the render.',
        errorCode: 'PROVIDER_JOB_FAILED',
        updatedAt: now,
      };
      await db.saveRenderJob(failedJob);

      if (job.targetType === 'scene') {
        const ws = await db.getWorkspace();
        const target = ws.scenes.find((s) => s.id === job.targetId);
        if (target) {
          await db.saveScene({ ...target, mediaStatus: 'error', updatedAt: now });
        }
      }

      res.json({
        status: 'failed',
        error: failedJob.errorMessage,
        job: failedJob,
      });
      return;
    }

    const updatedJob: VideoRenderJob = {
      ...job,
      status: polled.status,
      updatedAt: now,
    };
    await db.saveRenderJob(updatedJob);

    if (job.targetType === 'scene' && polled.status === 'rendering') {
      const ws = await db.getWorkspace();
      const target = ws.scenes.find((s) => s.id === job.targetId);
      if (target && target.mediaStatus !== 'rendering') {
        await db.saveScene({ ...target, mediaStatus: 'rendering', updatedAt: now });
      }
    }

    res.json({
      status: polled.status,
      provider: job.provider,
      fallbackUsed: job.fallbackUsed,
      job: updatedJob,
    });
  } catch (err) {
    res.status(getErrorStatus(err)).json({ error: formatErrorMessage(err) });
  }
});

app.get('/api/media/status/:type/:jobId', async (req, res) => {
  try {
    const type = req.params.type === 'video' ? 'video' : 'image';
    const jobId = req.params.jobId;
    if (!isMagicHourConfigured()) {
      res.status(503).json({
        error: 'MAGIC_HOUR_API_KEY is not configured.',
        code: 'MAGIC_HOUR_NOT_CONFIGURED',
      });
      return;
    }
    const status = await getMagicHourJobStatus(type, jobId);
    const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : '';
    const targetType = typeof req.query.targetType === 'string' ? req.query.targetType : '';
    const targetId = typeof req.query.targetId === 'string' ? req.query.targetId : '';
    const prompt = typeof req.query.prompt === 'string' ? req.query.prompt : '';

    if (status.status === 'complete' && status.downloads?.[0]?.url) {
      const ext = type === 'video' ? 'mp4' : 'png';
      const persisted = await persistMediaToVercelBlob(
        status.downloads[0].url,
        `${targetType || 'asset'}-${targetId || jobId}.${ext}`,
      );

      if (projectId && targetType && targetId) {
        const ws = await db.getWorkspace();
        const now = new Date().toISOString();
        let resolvedEpisodeId: string | null = null;
        let resolvedTitle = `${targetType} ${type}`;

        if (targetType === 'scene') {
          const target = ws.scenes.find((s) => s.id === targetId);
          if (target) {
            resolvedEpisodeId = target.episodeId;
            resolvedTitle = `Scene ${target.sceneNumber}: ${target.title}`;
            await db.saveScene({
              ...target,
              ...(type === 'image' ? { imageUrl: persisted.url } : { videoUrl: persisted.url }),
              mediaStatus: 'complete',
              mediaJobId: jobId,
              updatedAt: now,
            });
          }
        } else if (targetType === 'character' && type === 'image') {
          const target = ws.characters.find((c) => c.id === targetId);
          if (target) {
            resolvedTitle = target.name;
            await db.saveCharacter({
              ...target,
              imageUrl: persisted.url,
              imageSource: 'magichour',
              updatedAt: now,
            });
          }
        } else if (targetType === 'project' && type === 'image') {
          const target = ws.projects.find((p) => p.id === targetId);
          if (target) {
            resolvedTitle = `${target.title} Key Visual`;
            await db.saveProject({
              ...target,
              coverImageUrl: persisted.url,
              updatedAt: now,
            });
          }
        }

        const asset: MediaAsset = {
          id: `med_${randomUUID()}`,
          projectId,
          episodeId: resolvedEpisodeId,
          title: resolvedTitle,
          targetType: targetType as MediaAsset['targetType'],
          targetId,
          mediaType: type,
          prompt,
          provider: 'magichour',
          providerJobId: jobId,
          url: persisted.url,
          storage: persisted.storage,
          createdAt: now,
        };
        await db.saveMediaAsset(asset);
      }

      res.json({
        status: 'complete',
        url: persisted.url,
        storage: persisted.storage,
      });
      return;
    }

    res.json({
      status: status.status,
      error: status.error?.message,
    });
  } catch (err) {
    res.status(getErrorStatus(err)).json({
      error: formatErrorMessage(err),
      ...(err instanceof MagicHourApiError && err.code ? { code: err.code } : {}),
    });
  }
});

// Export complete project bible as JSON download
app.get('/api/export/:projectId', async (req, res) => {
  try {
    const workspace = await db.getWorkspace();
    const project = workspace.projects.find((p) => p.id === req.params.projectId);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const payload = {
      exportedAt: new Date().toISOString(),
      project,
      characters: workspace.characters.filter((c) => c.projectId === project.id),
      episodes: workspace.episodes.filter((e) => e.projectId === project.id),
      scenes: workspace.scenes.filter((s) => s.projectId === project.id),
      mediaAssets: workspace.mediaAssets.filter((m) => m.projectId === project.id),
    };
    const safeFilename = project.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${safeFilename || 'anime-project'}-bible.json"`,
    );
    res.send(JSON.stringify(payload, null, 2));
  } catch (err) {
    res.status(500).json({ error: formatErrorMessage(err) });
  }
});

// Explicit JSON 404 handler for unknown API routes (never fall through to HTML)
app.all('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Anime Studio AI server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
