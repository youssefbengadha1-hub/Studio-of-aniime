import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import { db } from './server/db.ts';
import { isVercelBlobEnabled, persistMediaToVercelBlob } from './server/blob.ts';
import {
  GeminiApiError,
  generateAnimeCharacter,
  generateAnimeEpisodes,
  generateAnimeScene,
  generateAnimeStory,
  isGeminiConfigured,
} from './server/gemini.ts';
import {
  MagicHourApiError,
  createMagicHourImageJob,
  createMagicHourVideoJob,
  getMagicHourJobStatus,
  isMagicHourConfigured,
} from './server/magichour.ts';
import type {
  AnimeCharacter,
  AnimeEpisode,
  AnimeProject,
  AnimeScene,
  MediaAsset,
} from './src/types.ts';

const app = express();
app.disable('x-powered-by');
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
        val.startsWith('https://') ||
        val.startsWith('http://')
      );
    },
    { message: 'Invalid media URL scheme.' },
  );

const projectSchema = z.object({
  id: z.string().min(1).max(120).optional(),
  title: z.string().min(1).max(140),
  logline: z.string().max(400).default(''),
  genre: z.string().min(1).max(60).default('Dark Fantasy'),
  stylePreset: z.string().min(1).max(60).default('Cinematic Cel'),
  synopsis: z.string().max(4000).default(''),
  worldSetting: z.string().max(2000).default(''),
  themes: z.array(z.string().max(80)).max(10).default([]),
  coverImageUrl: safeMediaUrlSchema,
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
  personality: z.string().max(2000).default(''),
  appearance: z.string().max(2000).default(''),
  backstory: z.string().max(3000).default(''),
  abilities: z.string().max(1000).default(''),
  voiceNotes: z.string().max(600).default(''),
  imagePrompt: z.string().max(2000).default(''),
  imageUrl: safeMediaUrlSchema,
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
  dialogue: z.array(dialogueLineSchema).max(60).default([]),
  imagePrompt: z.string().max(2000).default(''),
  videoPrompt: z.string().max(2000).default(''),
  imageUrl: safeMediaUrlSchema,
  videoUrl: safeMediaUrlSchema,
  mediaStatus: z.enum(['idle', 'queued', 'rendering', 'complete', 'error']).default('idle'),
  mediaJobId: z.string().max(160).nullable().optional(),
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
  return fallback;
}

// Safe integration readiness endpoint (boolean flags only, never exposes keys)
app.get('/api/health/integrations', (_req, res) => {
  res.json({
    gemini: isGeminiConfigured(),
    magicHour: isMagicHourConfigured(),
    neonDb: db.isNeonEnabled(),
    vercelBlob: isVercelBlobEnabled(),
  });
});

app.get('/api/workspace', async (_req, res) => {
  try {
    const workspace = await db.getWorkspace();
    res.json({
      workspace,
      capabilities: {
        gemini: isGeminiConfigured(),
        magicHour: isMagicHourConfigured(),
        neonDb: db.isNeonEnabled(),
        vercelBlob: isVercelBlobEnabled(),
      },
    });
  } catch (err) {
    console.error('Error loading workspace:', err);
    res.status(500).json({ error: 'Failed to load studio workspace.' });
  }
});

// Projects CRUD
app.post('/api/projects', async (req, res) => {
  try {
    const parsed = projectSchema.parse(req.body);
    const now = new Date().toISOString();
    const project: AnimeProject = {
      id: parsed.id ?? `proj_${randomUUID().slice(0, 12)}`,
      title: parsed.title.trim(),
      logline: parsed.logline.trim(),
      genre: parsed.genre,
      stylePreset: parsed.stylePreset,
      synopsis: parsed.synopsis.trim(),
      worldSetting: parsed.worldSetting.trim(),
      themes: parsed.themes,
      coverImageUrl: parsed.coverImageUrl ?? null,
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
      themes: parsed.themes,
      coverImageUrl: parsed.coverImageUrl ?? null,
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
      id: parsed.id ?? `char_${randomUUID().slice(0, 12)}`,
      projectId: parsed.projectId,
      name: parsed.name.trim(),
      role: parsed.role.trim(),
      age: parsed.age.trim(),
      personality: parsed.personality.trim(),
      appearance: parsed.appearance.trim(),
      backstory: parsed.backstory.trim(),
      abilities: parsed.abilities.trim(),
      voiceNotes: parsed.voiceNotes.trim(),
      imagePrompt: parsed.imagePrompt.trim(),
      imageUrl: parsed.imageUrl ?? null,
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
      personality: parsed.personality.trim(),
      appearance: parsed.appearance.trim(),
      backstory: parsed.backstory.trim(),
      abilities: parsed.abilities.trim(),
      voiceNotes: parsed.voiceNotes.trim(),
      imagePrompt: parsed.imagePrompt.trim(),
      imageUrl: parsed.imageUrl ?? null,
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
      id: parsed.id ?? `ep_${randomUUID().slice(0, 12)}`,
      projectId: parsed.projectId,
      episodeNumber: parsed.episodeNumber,
      title: parsed.title.trim(),
      arc: parsed.arc.trim(),
      summary: parsed.summary.trim(),
      runtimeMinutes: parsed.runtimeMinutes,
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
      id: parsed.id ?? `scn_${randomUUID().slice(0, 12)}`,
      projectId: parsed.projectId,
      episodeId: parsed.episodeId,
      sceneNumber: parsed.sceneNumber,
      title: parsed.title.trim(),
      location: parsed.location.trim(),
      timeOfDay: parsed.timeOfDay.trim(),
      description: parsed.description.trim(),
      cameraDirection: parsed.cameraDirection.trim(),
      dialogue: parsed.dialogue,
      imagePrompt: parsed.imagePrompt.trim(),
      videoPrompt: parsed.videoPrompt.trim(),
      imageUrl: parsed.imageUrl ?? null,
      videoUrl: parsed.videoUrl ?? null,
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
      dialogue: parsed.dialogue,
      imagePrompt: parsed.imagePrompt.trim(),
      videoPrompt: parsed.videoPrompt.trim(),
      imageUrl: parsed.imageUrl ?? null,
      videoUrl: parsed.videoUrl ?? null,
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
          }),
        )
        .max(20)
        .default([]),
      prompt: z.string().min(3).max(1500),
    });
    const input = schema.parse(req.body);
    const scene = await generateAnimeScene(input);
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

app.post('/api/media/video', async (req, res) => {
  try {
    const schema = z.object({
      name: z.string().min(1).max(100),
      prompt: z.string().min(3).max(2000),
      aspectRatio: z.enum(['16:9', '9:16', '1:1']).default('16:9'),
      durationSeconds: z.number().int().min(3).max(10).default(5),
      resolution: z.enum(['480p', '720p']).default('480p'),
      projectId: z.string().min(1).max(120),
      targetType: z.enum(['scene', 'project']),
      targetId: z.string().min(1).max(120),
    });
    const input = schema.parse(req.body);
    if (!isMagicHourConfigured()) {
      res.status(503).json({
        error:
          'Magic Hour video animation requires the MAGIC_HOUR_API_KEY server environment variable. Add it in Settings > Secrets or your deployment environment variables to generate animated clips.',
        code: 'MAGIC_HOUR_NOT_CONFIGURED',
      });
      return;
    }

    const job = await createMagicHourVideoJob({
      name: input.name,
      prompt: input.prompt,
      aspectRatio: input.aspectRatio,
      durationSeconds: input.durationSeconds,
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
      mediaType: 'video',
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
        const asset: MediaAsset = {
          id: `med_${randomUUID().slice(0, 12)}`,
          projectId,
          targetType: targetType as MediaAsset['targetType'],
          targetId,
          mediaType: type,
          prompt,
          provider: 'magichour',
          providerJobId: jobId,
          url: persisted.url,
          storage: persisted.storage,
          createdAt: new Date().toISOString(),
        };
        await db.saveMediaAsset(asset);

        // Mirror completed URL directly on the owning record so progress persists even if tab closes
        const ws = await db.getWorkspace();
        const now = new Date().toISOString();
        if (targetType === 'scene') {
          const target = ws.scenes.find((s) => s.id === targetId);
          if (target) {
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
            await db.saveProject({
              ...target,
              coverImageUrl: persisted.url,
              updatedAt: now,
            });
          }
        }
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
