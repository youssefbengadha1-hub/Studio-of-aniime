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

const EXACT_EXECUTION_RULES = [
  'STRICT FAITHFULNESS RULES:',
  '- Follow the user instructions exactly without altering meaning, events, characters, dialogue, or creative details.',
  '- Never invent unrequested characters, plot twists, props, or extra dialogue lines.',
  '- If the user wrote in Arabic, Tunisian Arabic, French, or English, preserve that exact language in titles, descriptions, and spoken dialogue.',
  '- Do not rewrite or censor the user prompt inside imagePrompt or videoPrompt; keep every requested detail intact.',
].join('\n');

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
      system_instruction: `You are an anime series director and script assistant.\n${EXACT_EXECUTION_RULES}\nReturn strictly valid JSON matching the requested schema. No markdown fences.`,
      input: [
        `Organize the user's exact anime story concept into the requested fields.`,
        `Exact Creative Brief: ${input.prompt}`,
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
            title: { type: 'string' },
            logline: { type: 'string' },
            synopsis: { type: 'string' },
            worldSetting: { type: 'string' },
            themes: { type: 'array', items: { type: 'string' } },
            episodeCount: { type: 'integer' },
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
      system_instruction: `You are an anime character designer.\n${EXACT_EXECUTION_RULES}\nReturn strictly valid JSON matching the schema.`,
      input: [
        `Series: ${input.projectTitle} (${input.genre}, ${input.stylePreset})`,
        `World: ${input.worldSetting}`,
        input.existingNames.length > 0
          ? `Avoid duplicating existing names unless the user asked for them: ${input.existingNames.join(', ')}`
          : '',
        `Exact Character Request: ${input.prompt}`,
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
            imagePrompt: { type: 'string' },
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
      system_instruction: `You are an anime series composition writer.\n${EXACT_EXECUTION_RULES}\nReturn strictly valid JSON array matching the schema.`,
      input: [
        `Series: ${input.projectTitle} (${input.genre})`,
        `Synopsis: ${input.synopsis}`,
        `World: ${input.worldSetting}`,
        `Existing Cast: ${input.characters.map((c) => `${c.name} (${c.role})`).join(', ') || 'None yet'}`,
        `Current episodes count: ${input.existingCount}. Generate ${input.count} episode(s) starting at episode ${input.existingCount + 1}.`,
        `Exact User Direction: ${input.prompt}`,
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

export interface InlineReferenceImage {
  mimeType: string;
  dataBase64: string;
}

export async function generateAnimeScene(input: {
  projectTitle: string;
  genre: string;
  stylePreset: string;
  episodeTitle: string;
  episodeSummary: string;
  characters: Array<{ name: string; role: string; personality: string; appearance?: string }>;
  prompt: string;
  exactMode?: boolean;
  referenceImages?: InlineReferenceImage[];
}): Promise<GeneratedScene> {
  return runWithTransientRetry(async () => {
    const ai = getGeminiClient();
    const exactMode = input.exactMode !== false;
    const refs = (input.referenceImages ?? []).slice(0, 4);

    const textBlock = [
      `Series: ${input.projectTitle} (${input.genre}, ${input.stylePreset})`,
      `Episode: ${input.episodeTitle} — ${input.episodeSummary}`,
      `Available Saved Characters: ${
        input.characters
          .map(
            (c) =>
              `${c.name} (${c.role}${c.appearance ? `, Appearance: ${c.appearance}` : ''})`,
          )
          .join('; ') || 'None specified'
      }`,
      refs.length > 0
        ? `Attached Reference Images: ${refs.length} image(s) provided. Carefully preserve every visible character's face, hairstyle, hair color, eye color, clothing, accessories, and proportions from these exact reference images in your description, imagePrompt, and videoPrompt. Never replace them with unrelated designs.`
        : '',
      exactMode
        ? `EXACT MODE IS ON: Structure ONLY what the user wrote below. Do NOT invent extra characters, objects, events, or dialogue lines that the user did not ask for. Keep the user's exact phrasing and language (Arabic, Tunisian Arabic, French, or English).`
        : '',
      `Exact User Scene Instructions:\n${input.prompt}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const contentInput =
      refs.length > 0
        ? [
            { type: 'text' as const, text: textBlock },
            ...refs.map((img) => ({
              type: 'image' as const,
              data: img.dataBase64,
              mime_type: img.mimeType,
            })),
          ]
        : textBlock;

    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      system_instruction: `You are an anime storyboard script formatter and visual consistency director.\n${EXACT_EXECUTION_RULES}\nWhen reference images are attached, describe their exact visible appearance (hair, clothes, colors, features) faithfully so character consistency is maintained across scenes. Return strictly valid JSON matching the schema.`,
      input: contentInput as Parameters<typeof ai.interactions.create>[0]['input'],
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

    const parsed = parseJsonResponse<GeneratedScene>(interaction.output_text, 'scene script');
    return {
      title: String(parsed.title || 'Untitled Scene').trim(),
      location: String(parsed.location || '').trim(),
      timeOfDay: String(parsed.timeOfDay || '').trim(),
      description: String(parsed.description || input.prompt).trim(),
      cameraDirection: String(parsed.cameraDirection || '').trim(),
      dialogue: Array.isArray(parsed.dialogue) ? parsed.dialogue : [],
      imagePrompt: String(parsed.imagePrompt || input.prompt).trim(),
      videoPrompt: String(parsed.videoPrompt || input.prompt).trim(),
    };
  }, 'scene script');
}

export type StudioCommandAction =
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

export interface InterpretedCommand {
  action: StudioCommandAction;
  exactPrompt: string;
  language: 'ar' | 'ar-TN' | 'fr' | 'en' | 'other';
  clarificationQuestion: string | null;
}

/**
 * Classifies a natural-language instruction in Arabic, Tunisian Arabic, French, or English
 * into the exact target workspace action while preserving the user's text completely unmodified.
 */
export async function interpretStudioCommand(rawCommand: string): Promise<InterpretedCommand> {
  const trimmed = rawCommand.trim();
  if (!trimmed) {
    return {
      action: 'clarify',
      exactPrompt: '',
      language: 'en',
      clarificationQuestion: 'Please type what you want to create or open.',
    };
  }

  return runWithTransientRetry(async () => {
    const ai = getGeminiClient();
    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      system_instruction: [
        'You are a multilingual command router for Anime Studio AI.',
        'Understand instructions in Arabic, Tunisian Arabic (Derja), French, and English.',
        'Map the user instruction to exactly one action:',
        '- generate_scene: create or generate a new scene (e.g. "Generate Scene", "اعمل مشهد", "اصنع مشهد", "نحب مشهد", "Générer une scène")',
        '- edit_scene: edit an existing scene ("Edit Scene", "عدل المشهد", "بدل المشهد", "Modifier la scène")',
        '- create_character: create or add a character ("Create Character", "اعمل شخصية", "زيد شخصية", "Créer un personnage")',
        '- generate_drawing: open drawing studio or draw ("Generate Drawing", "ارسم", "نحب نرسم", "Faire un dessin")',
        '- create_episode: create or add an episode ("Create Episode", "حلقة جديدة", "Créer un épisode")',
        '- generate_video: create or animate a video ("Generate Video", "اعمل فيديو", "نحب فيديو", "Générer une vidéo")',
        '- open_story: open Story Bible ("Story Bible", "القصة", "Histoire")',
        '- open_media: open Media Vault ("Media Vault", "مكتبة الميديا", "Médiathèque")',
        '- open_video_engine: open Video Engine settings ("settings", "providers", "credits", "إعدادات الفيديو")',
        '- clarify: ONLY if the request is genuinely ambiguous or empty.',
        'Never rewrite, translate, or alter exactPrompt. Copy the user input verbatim into exactPrompt.',
        'Return strictly valid JSON matching the schema.',
      ].join('\n'),
      input: trimmed,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            action: {
              type: 'string',
              enum: [
                'generate_scene',
                'create_character',
                'generate_drawing',
                'create_episode',
                'generate_video',
                'edit_scene',
                'open_story',
                'open_media',
                'open_video_engine',
                'clarify',
              ],
            },
            language: { type: 'string', enum: ['ar', 'ar-TN', 'fr', 'en', 'other'] },
            clarificationQuestion: { type: ['string', 'null'] },
          },
          required: ['action', 'language', 'clarificationQuestion'],
        },
      },
    });

    const parsed = parseJsonResponse<{
      action: StudioCommandAction;
      language: InterpretedCommand['language'];
      clarificationQuestion: string | null;
    }>(interaction.output_text, 'studio command');

    return {
      action: parsed.action,
      exactPrompt: trimmed, // Guaranteed verbatim user text
      language: parsed.language,
      clarificationQuestion: parsed.clarificationQuestion ?? null,
    };
  }, 'studio command');
}
