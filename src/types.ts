export interface DialogueLine {
  id: string;
  speaker: string;
  direction?: string;
  line: string;
}

export type VideoProviderId = 'magichour' | 'fal' | 'runway' | 'luma' | 'replicate';

export type VideoRenderStatus = 'waiting' | 'rendering' | 'completed' | 'failed';

export interface VideoProviderAttempt {
  provider: VideoProviderId;
  providerName: string;
  status: 'succeeded' | 'skipped' | 'failed';
  code?: string;
  statusCode?: number;
  message?: string;
  timestamp: string;
}

export interface VideoProviderSettingsEntry {
  id: VideoProviderId;
  enabled: boolean;
  priority: number;
  model: string;
}

export interface VideoEngineSettings {
  autoFallback: boolean;
  defaultAspectRatio: '16:9' | '9:16' | '1:1';
  defaultDurationSeconds: 5 | 10;
  defaultResolution: '480p' | '720p';
  providers: VideoProviderSettingsEntry[];
  updatedAt: string;
}

export interface VideoProviderStatus {
  id: VideoProviderId;
  name: string;
  envVar: string;
  configured: boolean;
  enabled: boolean;
  priority: number;
  model: string;
  defaultModel: string;
  docsUrl: string;
  description: string;
  supportsImageToVideo: boolean;
  lastCheckedAt: string | null;
  lastHealthStatus: 'unknown' | 'ready' | 'insufficient_credits' | 'unauthorized' | 'error' | 'not_configured';
  lastHealthMessage: string | null;
  creditsRemaining?: number | null;
  creditsLabel?: string | null;
  accountTier?: string | null;
}

export interface VideoRenderJob {
  id: string;
  projectId: string;
  episodeId: string | null;
  targetType: 'project' | 'character' | 'episode' | 'scene';
  targetId: string;
  targetTitle: string;
  prompt: string;
  mode?: 'text-to-video' | 'image-to-video';
  videoStyle?: 'Anime' | 'Manga' | 'Cinematic' | 'Exact';
  imageRefUrl?: string | null;
  aspectRatio: '16:9' | '9:16' | '1:1';
  durationSeconds: number;
  resolution: '480p' | '720p';
  provider: VideoProviderId | 'upload' | 'external' | null;
  providerJobId: string | null;
  status: VideoRenderStatus;
  fallbackUsed: boolean;
  attemptedProviders: VideoProviderAttempt[];
  videoUrl: string | null;
  storage: 'blob' | 'local' | 'external' | null;
  errorMessage: string | null;
  errorCode: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AnimeProject {
  id: string;
  title: string;
  logline: string;
  genre: string;
  stylePreset: string;
  synopsis: string;
  worldSetting: string;
  locations: string;
  plotOutline: string;
  themes: string[];
  coverImageUrl: string | null;
  trailerVideoUrl?: string | null;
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
  gender: string;
  personality: string;
  appearance: string;
  backstory: string;
  abilities: string;
  voiceNotes: string;
  imagePrompt: string;
  imageUrl: string | null;
  videoUrl?: string | null;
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
  videoUrl?: string | null;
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
  characterIds: string[];
  dialogue: DialogueLine[];
  imagePrompt: string;
  videoPrompt: string;
  imageUrl: string | null;
  videoUrl: string | null;
  referenceImageUrls?: string[];
  mediaStatus: 'idle' | 'queued' | 'rendering' | 'complete' | 'error';
  mediaJobId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type MediaProvider =
  | 'magichour'
  | 'fal'
  | 'runway'
  | 'luma'
  | 'replicate'
  | 'upload'
  | 'studio'
  | 'manual';

export interface MediaAsset {
  id: string;
  projectId: string;
  episodeId: string | null;
  title: string;
  targetType: 'character' | 'scene' | 'project' | 'episode';
  targetId: string;
  mediaType: 'image' | 'video';
  prompt: string;
  provider: MediaProvider;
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
  videoSettings?: VideoEngineSettings;
  renderJobs?: VideoRenderJob[];
}

export interface Capabilities {
  gemini: boolean;
  magicHour: boolean;
  fal?: boolean;
  runway?: boolean;
  luma?: boolean;
  replicate?: boolean;
  anyVideoProvider?: boolean;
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
