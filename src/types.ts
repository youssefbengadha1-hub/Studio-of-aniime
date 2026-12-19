export interface DialogueLine {
  id: string;
  speaker: string;
  direction?: string;
  line: string;
}

export interface AnimeProject {
  id: string;
  title: string;
  logline: string;
  genre: string;
  stylePreset: string;
  synopsis: string;
  worldSetting: string;
  themes: string[];
  coverImageUrl: string | null;
  episodeCount: number;
  status: 'In Development' | 'Pre-Production' | 'Storyboarding' | 'Completed';
  createdAt: string;
  updatedAt: string;
}

export interface AnimeCharacter {
  id: string;
  projectId: string;
  name: string;
  role: string;
  age: string;
  personality: string;
  appearance: string;
  backstory: string;
  abilities: string;
  voiceNotes: string;
  imagePrompt: string;
  imageUrl: string | null;
  imageSource: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AnimeEpisode {
  id: string;
  projectId: string;
  episodeNumber: number;
  title: string;
  arc: string;
  summary: string;
  runtimeMinutes: number;
  status: 'Outline' | 'Scripted' | 'Storyboarded' | 'Rendered';
  createdAt: string;
  updatedAt: string;
}

export interface AnimeScene {
  id: string;
  projectId: string;
  episodeId: string;
  sceneNumber: number;
  title: string;
  location: string;
  timeOfDay: string;
  description: string;
  cameraDirection: string;
  dialogue: DialogueLine[];
  imagePrompt: string;
  videoPrompt: string;
  imageUrl: string | null;
  videoUrl: string | null;
  mediaStatus: 'idle' | 'queued' | 'rendering' | 'complete' | 'error';
  mediaJobId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MediaAsset {
  id: string;
  projectId: string;
  targetType: 'character' | 'scene' | 'project';
  targetId: string;
  mediaType: 'image' | 'video';
  prompt: string;
  provider: 'magichour' | 'studio';
  providerJobId: string | null;
  url: string;
  storage: 'blob' | 'external' | 'local';
  createdAt: string;
}

export interface StudioWorkspace {
  projects: AnimeProject[];
  characters: AnimeCharacter[];
  episodes: AnimeEpisode[];
  scenes: AnimeScene[];
  mediaAssets: MediaAsset[];
}

export interface Capabilities {
  gemini: boolean;
  magicHour: boolean;
  neonDb: boolean;
  vercelBlob: boolean;
}

export const GENRE_OPTIONS = [
  'Cyberpunk Noir',
  'Dark Fantasy',
  'Sci-Fi Adventure',
  'Supernatural Mystery',
  'Slice of Life',
  'Mecha Drama',
  'Psychological Thriller',
  'Historical Action',
] as const;

export const STYLE_PRESETS = [
  'Cinematic Cel',
  'Prestige Theatrical',
  'Neo-Noir Rain',
  'Painterly Watercolor',
  'Shonen Dynamic',
  'Retro 90s OVA',
] as const;

export const PROJECT_STATUSES: AnimeProject['status'][] = [
  'In Development',
  'Pre-Production',
  'Storyboarding',
  'Completed',
];

export const EPISODE_STATUSES: AnimeEpisode['status'][] = [
  'Outline',
  'Scripted',
  'Storyboarded',
  'Rendered',
];
