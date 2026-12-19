import { GoogleGenAI } from '@google/genai';

const MODEL_NAME = 'gemini-helium';

export class GeminiApiError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 500) {
    super(message);
    this.name = 'GeminiApiError';
    this.statusCode = statusCode;
  }
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new GeminiApiError(
      'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to enable AI generation.',
      503,
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

function normalizeGeminiError(err: unknown, contextLabel: string): GeminiApiError {
  if (err instanceof GeminiApiError) return err;
  const rawMessage = err instanceof Error ? err.message : String(err);
  const lower = rawMessage.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return new GeminiApiError(
      'Gemini API rejected the key. Please verify GEMINI_API_KEY in Settings > Secrets.',
      403,
    );
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return new GeminiApiError(
      'Gemini API rate limit or quota reached. Please wait a moment and try again.',
      429,
    );
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return new GeminiApiError(
      `Gemini model unavailable while generating ${contextLabel}.`,
      404,
    );
  }
  return new GeminiApiError(
    rawMessage || `Failed to generate ${contextLabel} with Gemini AI.`,
    500,
  );
}

async function runWithTransientRetry<T>(
  operation: () => Promise<T>,
  contextLabel: string,
): Promise<T> {
  const maxAttempts = 2;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (err) {
      const normalized = normalizeGeminiError(err, contextLabel);
      const isTransient = normalized.statusCode >= 500;
      if (!isTransient || attempt === maxAttempts) {
        throw normalized;
      }
      await new Promise((r) => setTimeout(r, 700 * attempt));
    }
  }
  throw new GeminiApiError(`Failed to generate ${contextLabel}.`, 500);
}

function parseJsonResponse<T>(text: string | undefined, fallbackLabel: string): T {
  const raw = (text ?? '').trim();
  if (!raw) {
    throw new GeminiApiError(`Gemini returned an empty response for ${fallbackLabel}.`, 502);
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) {
      try {
        return JSON.parse(fenced[1].trim()) as T;
      } catch {
        throw new GeminiApiError(
          `Could not parse structured response returned for ${fallbackLabel}.`,
          502,
        );
      }
    }
    throw new GeminiApiError(
      `Could not parse structured response returned for ${fallbackLabel}.`,
      502,
    );
  }
}

export interface GeneratedStory {
  title: string;
  logline: string;
  synopsis: string;
  worldSetting: string;
  themes: string[];
  episodeCount: number;
}

export async function generateAnimeStory(input: {
  prompt: string;
  genre: string;
  stylePreset: string;
  episodeCount?: number;
}): Promise<GeneratedStory> {
  return runWithTransientRetry(async () => {
    const ai = getGeminiClient();
    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      system_instruction:
        'You are a veteran Japanese anime series director and head writer. Craft original, atmospheric, emotionally resonant anime concepts with vivid visual settings, strong central conflicts, and grounded themes. Return strictly valid JSON matching the requested schema. No markdown fences.',
      input: [
        `Create an original anime series concept.`,
        `Creative Brief: ${input.prompt}`,
        `Genre: ${input.genre}`,
        `Visual Style Preset: ${input.stylePreset}`,
        `Target Episodes: ${input.episodeCount ?? 12}`,
      ].join('\n'),
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string', description: 'Evocative original anime series title.' },
            logline: { type: 'string', description: 'One concise compelling hook sentence.' },
            synopsis: { type: 'string', description: '3-5 sentence series overview.' },
            worldSetting: { type: 'string', description: 'Rich visual world and atmosphere.' },
            themes: {
              type: 'array',
              items: { type: 'string' },
              description: '3 to 4 concise themes.',
            },
            episodeCount: { type: 'integer', description: 'Planned season episode count.' },
          },
          required: ['title', 'logline', 'synopsis', 'worldSetting', 'themes', 'episodeCount'],
        },
      },
    });

    const parsed = parseJsonResponse<GeneratedStory>(interaction.output_text, 'story concept');
    return {
      title: String(parsed.title || '').trim(),
      logline: String(parsed.logline || '').trim(),
      synopsis: String(parsed.synopsis || '').trim(),
      worldSetting: String(parsed.worldSetting || '').trim(),
      themes: Array.isArray(parsed.themes) ? parsed.themes.map(String).slice(0, 8) : [],
      episodeCount: Math.min(100, Math.max(1, Math.round(Number(parsed.episodeCount) || 12))),
    };
  }, 'story concept');
}

export interface GeneratedCharacter {
  name: string;
  role: string;
  age: string;
  personality: string;
  appearance: string;
  backstory: string;
  abilities: string;
  voiceNotes: string;
  imagePrompt: string;
}

export async function generateAnimeCharacter(input: {
  projectTitle: string;
  genre: string;
  stylePreset: string;
  worldSetting: string;
  prompt: string;
  existingNames: string[];
}): Promise<GeneratedCharacter> {
  return runWithTransientRetry(async () => {
    const ai = getGeminiClient();
    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      system_instruction:
        'You are an anime character designer and narrative lead. Create original, memorable characters with distinctive silhouettes, layered personalities, grounded flaws, and rich image generation prompts suitable for high-budget anime key visuals. Return strictly valid JSON matching the schema.',
      input: [
        `Series: ${input.projectTitle} (${input.genre}, ${input.stylePreset})`,
        `World: ${input.worldSetting}`,
        input.existingNames.length > 0
          ? `Avoid duplicating existing names: ${input.existingNames.join(', ')}`
          : '',
        `Character Direction: ${input.prompt}`,
      ]
        .filter(Boolean)
        .join('\n'),
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            role: { type: 'string' },
            age: { type: 'string' },
            personality: { type: 'string' },
            appearance: { type: 'string' },
            backstory: { type: 'string' },
            abilities: { type: 'string' },
            voiceNotes: { type: 'string' },
            imagePrompt: {
              type: 'string',
              description:
                'Detailed visual prompt for generating a waist-up anime character portrait with lighting, palette, clothing, and expression.',
            },
          },
          required: [
            'name',
            'role',
            'age',
            'personality',
            'appearance',
            'backstory',
            'abilities',
            'voiceNotes',
            'imagePrompt',
          ],
        },
      },
    });

    return parseJsonResponse<GeneratedCharacter>(interaction.output_text, 'character profile');
  }, 'character profile');
}

export interface GeneratedEpisode {
  title: string;
  arc: string;
  summary: string;
  runtimeMinutes: number;
}

export async function generateAnimeEpisodes(input: {
  projectTitle: string;
  synopsis: string;
  genre: string;
  worldSetting: string;
  characters: Array<{ name: string; role: string }>;
  existingCount: number;
  count: number;
  prompt: string;
}): Promise<GeneratedEpisode[]> {
  return runWithTransientRetry(async () => {
    const ai = getGeminiClient();
    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      system_instruction:
        'You are an anime series composition writer. Plan cohesive, escalating episode arcs that advance character relationships and central mysteries with strong cliffhangers. Return strictly valid JSON array matching the schema.',
      input: [
        `Series: ${input.projectTitle} (${input.genre})`,
        `Synopsis: ${input.synopsis}`,
        `World: ${input.worldSetting}`,
        `Main Cast: ${input.characters.map((c) => `${c.name} (${c.role})`).join(', ') || 'Original ensemble'}`,
        `Current episodes count: ${input.existingCount}. Generate ${input.count} new episode(s) starting at episode ${input.existingCount + 1}.`,
        `Direction: ${input.prompt}`,
      ].join('\n'),
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              arc: { type: 'string' },
              summary: { type: 'string' },
              runtimeMinutes: { type: 'integer' },
            },
            required: ['title', 'arc', 'summary', 'runtimeMinutes'],
          },
        },
      },
    });

    const parsed = parseJsonResponse<GeneratedEpisode[]>(interaction.output_text, 'episode plan');
    return parsed.map((ep) => ({
      title: String(ep.title || 'Untitled Episode').trim(),
      arc: String(ep.arc || 'Arc I').trim(),
      summary: String(ep.summary || '').trim(),
      runtimeMinutes: Math.min(180, Math.max(1, Math.round(Number(ep.runtimeMinutes) || 24))),
    }));
  }, 'episode plan');
}

export interface GeneratedScene {
  title: string;
  location: string;
  timeOfDay: string;
  description: string;
  cameraDirection: string;
  dialogue: Array<{ speaker: string; direction: string; line: string }>;
  imagePrompt: string;
  videoPrompt: string;
}

export async function generateAnimeScene(input: {
  projectTitle: string;
  genre: string;
  stylePreset: string;
  episodeTitle: string;
  episodeSummary: string;
  characters: Array<{ name: string; role: string; personality: string }>;
  prompt: string;
}): Promise<GeneratedScene> {
  return runWithTransientRetry(async () => {
    const ai = getGeminiClient();
    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      system_instruction:
        'You are an anime storyboard artist and screenwriter. Write cinematic, visual anime scenes with vivid staging, camera direction, expressive natural dialogue, a detailed still-image prompt, and a concise motion prompt for image-to-video/text-to-video generation. Return strictly valid JSON matching the schema.',
      input: [
        `Series: ${input.projectTitle} (${input.genre}, ${input.stylePreset})`,
        `Episode: ${input.episodeTitle} — ${input.episodeSummary}`,
        `Available Characters: ${
          input.characters.map((c) => `${c.name} (${c.role}: ${c.personality})`).join('; ') ||
          'Original characters'
        }`,
        `Scene Prompt: ${input.prompt}`,
        `Write 3 to 5 lines of crisp, natural dialogue.`,
      ].join('\n'),
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            location: { type: 'string' },
            timeOfDay: { type: 'string' },
            description: { type: 'string' },
            cameraDirection: { type: 'string' },
            dialogue: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  speaker: { type: 'string' },
                  direction: { type: 'string' },
                  line: { type: 'string' },
                },
                required: ['speaker', 'direction', 'line'],
              },
            },
            imagePrompt: { type: 'string' },
            videoPrompt: { type: 'string' },
          },
          required: [
            'title',
            'location',
            'timeOfDay',
            'description',
            'cameraDirection',
            'dialogue',
            'imagePrompt',
            'videoPrompt',
          ],
        },
      },
    });

    return parseJsonResponse<GeneratedScene>(interaction.output_text, 'scene script');
  }, 'scene script');
}
