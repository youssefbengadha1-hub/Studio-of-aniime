import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Download,
  Loader2,
  Maximize2,
  RefreshCw,
  Save,
  Sparkles,
} from 'lucide-react';
import {
  GENRE_OPTIONS,
  PROJECT_STATUSES,
  STYLE_PRESETS,
  type AnimeCharacter,
  type AnimeProject,
  type MediaAsset,
  type VideoRenderJob,
} from '../types';
import { ApiError, api } from '../lib/api';
import { MediaFrame } from './MediaFrame';
import { VideoActionPanel } from './VideoActionPanel';
import type { PreviewItem } from './PreviewModal';

interface StoryViewProps {
  project: AnimeProject;
  characters: AnimeCharacter[];
  onProjectSaved: (project: AnimeProject) => void;
  onMediaSaved?: (asset: MediaAsset) => void;
  onRenderJobUpdated?: (job: VideoRenderJob) => void;
  onOpenCharacters: () => void;
  onOpenVideoEngine?: () => void;
  onPreview: (item: PreviewItem) => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function StoryView({
  project,
  characters,
  onProjectSaved,
  onMediaSaved,
  onRenderJobUpdated,
  onOpenCharacters,
  onOpenVideoEngine,
  onPreview,
  onNotify,
}: StoryViewProps) {
  const [title, setTitle] = useState(project.title);
  const [logline, setLogline] = useState(project.logline);
  const [genre, setGenre] = useState(project.genre);
  const [stylePreset, setStylePreset] = useState(project.stylePreset);
  const [status, setStatus] = useState<AnimeProject['status']>(project.status);
  const [episodeCount, setEpisodeCount] = useState(project.episodeCount);
  const [synopsis, setSynopsis] = useState(project.synopsis);
  const [worldSetting, setWorldSetting] = useState(project.worldSetting);
  const [locations, setLocations] = useState(project.locations ?? '');
  const [plotOutline, setPlotOutline] = useState(project.plotOutline ?? '');
  const [themesText, setThemesText] = useState(project.themes.join(', '));
  const [aiBrief, setAiBrief] = useState('');
  const [saving, setSaving] = useState(false);
  const [generatingStory, setGeneratingStory] = useState(false);
  const [generatingCover, setGeneratingCover] = useState(false);

  useEffect(() => {
    setTitle(project.title);
    setLogline(project.logline);
    setGenre(project.genre);
    setStylePreset(project.stylePreset);
    setStatus(project.status);
    setEpisodeCount(project.episodeCount);
    setSynopsis(project.synopsis);
    setWorldSetting(project.worldSetting);
    setLocations(project.locations ?? '');
    setPlotOutline(project.plotOutline ?? '');
    setThemesText(project.themes.join(', '));
    setAiBrief('');
  }, [project]);

  async function handleSave(e?: React.FormEvent) {
    e?.preventDefault();
    if (!title.trim()) {
      onNotify('Project title cannot be empty.', 'error');
      return;
    }
    setSaving(true);
    try {
      const updated = await api.saveProject({
        ...project,
        title: title.trim(),
        logline: logline.trim(),
        genre,
        stylePreset,
        status,
        episodeCount: Math.max(1, Number(episodeCount) || 1),
        synopsis: synopsis.trim(),
        worldSetting: worldSetting.trim(),
        locations: locations.trim(),
        plotOutline: plotOutline.trim(),
        themes: themesText
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      });
      onProjectSaved(updated);
      onNotify('Story Bible saved.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save Story Bible.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleRegenerateStory() {
    const brief = aiBrief.trim() || `${title}. ${logline || synopsis}`.trim();
    if (brief.length < 4) {
      onNotify('Enter a direction prompt to regenerate your story.', 'error');
      return;
    }
    setGeneratingStory(true);
    try {
      const res = await api.generateStory({
        prompt: brief,
        genre,
        stylePreset,
        episodeCount,
      });
      setTitle(res.title);
      setLogline(res.logline);
      setSynopsis(res.synopsis);
      setWorldSetting(res.worldSetting);
      setThemesText(res.themes.join(', '));
      if (res.episodeCount) setEpisodeCount(res.episodeCount);
      onNotify('Story refined with Gemini AI. Save when ready.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gemini story generation failed.', 'error');
    } finally {
      setGeneratingStory(false);
    }
  }

  async function pollCoverJob(jobId: string, prompt: string) {
    const maxAttempts = 30;
    for (let i = 0; i < maxAttempts; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      const check = await api.checkMediaStatus('image', jobId, {
        projectId: project.id,
        targetType: 'project',
        targetId: project.id,
        prompt,
      });
      if (check.status === 'complete' && check.url) {
        const updated = await api.saveProject({
          ...project,
          title: title.trim() || project.title,
          logline,
          genre,
          stylePreset,
          status,
          episodeCount,
          synopsis,
          worldSetting,
          locations,
          plotOutline,
          themes: themesText
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
          coverImageUrl: check.url,
        });
        onProjectSaved(updated);
        onNotify('New series cover art rendered and saved.');
        return;
      }
      if (check.status === 'error' || check.status === 'canceled') {
        throw new Error(check.error || 'Cover art generation failed.');
      }
    }
    throw new Error('Cover generation timed out. Check Magic Hour dashboard for job status.');
  }

  async function handleGenerateCover() {
    const prompt = `${title}, ${stylePreset}, ${worldSetting || logline || synopsis}`.trim();
    if (prompt.length < 6) {
      onNotify('Add a world setting or synopsis first so Magic Hour knows what to paint.', 'error');
      return;
    }
    setGeneratingCover(true);
    try {
      const job = await api.startImageJob({
        name: `${title} Cover`,
        prompt,
        aspectRatio: '16:9',
        resolution: '1k',
        projectId: project.id,
        targetType: 'project',
        targetId: project.id,
      });
      onNotify('Rendering series cover art via Magic Hour...');
      await pollCoverJob(job.jobId, prompt);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'MAGIC_HOUR_INSUFFICIENT_CREDITS') {
        onNotify(
          'Magic Hour is connected, but has insufficient credits to render cover art. Add credits in Magic Hour or set a Cover Image URL in Projects > Edit.',
          'error',
        );
      } else {
        onNotify(err instanceof Error ? err.message : 'Cover generation failed.', 'error');
      }
    } finally {
      setGeneratingCover(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Main Story Bible Form */}
      <form
        onSubmit={handleSave}
        className="space-y-6 rounded-xl border border-white/[0.08] bg-[#11131C] p-6 xl:col-span-8"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.07] pb-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-white">Story Bible</h2>
            <p className="mt-0.5 text-sm text-[#8E96B2]">
              Manage story, characters, world setting, locations, and plot outline for this series.
            </p>
            <p className="mt-1 font-mono text-[11px] text-[#6F7896]">ID: {project.id}</p>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={`/api/export/${encodeURIComponent(project.id)}`}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-white/[0.1] px-3.5 py-2 text-xs font-medium text-[#C7CDE6] transition-colors hover:bg-white/[0.06] hover:text-white"
            >
              <Download className="h-3.5 w-3.5" />
              Export Bible
            </a>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#6D28D9] disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              Save Changes
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="block space-y-1.5 sm:col-span-2">
            <span className="text-xs font-medium text-[#A8B0C8]">Series Title</span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3.5 py-2.5 font-display text-base font-semibold text-white focus:border-[#7C3AED] focus:outline-none"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#A8B0C8]">Genre</span>
            <select
              value={genre}
              onChange={(e) => setGenre(e.target.value)}
              className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
            >
              {GENRE_OPTIONS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#A8B0C8]">Visual Style Preset</span>
            <select
              value={stylePreset}
              onChange={(e) => setStylePreset(e.target.value)}
              className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
            >
              {STYLE_PRESETS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#A8B0C8]">Production Status</span>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as AnimeProject['status'])}
              className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
            >
              {PROJECT_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#A8B0C8]">Planned Episodes</span>
            <input
              type="number"
              min={1}
              max={100}
              value={episodeCount}
              onChange={(e) => setEpisodeCount(Number(e.target.value))}
              className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 font-mono text-sm text-white tabular-nums focus:border-[#7C3AED] focus:outline-none"
            />
          </label>
        </div>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-[#A8B0C8]">Logline</span>
          <input
            type="text"
            value={logline}
            onChange={(e) => setLogline(e.target.value)}
            className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3.5 py-2.5 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
          />
        </label>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-[#A8B0C8]">Series Synopsis</span>
          <textarea
            rows={4}
            value={synopsis}
            onChange={(e) => setSynopsis(e.target.value)}
            className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3.5 py-2.5 text-sm leading-relaxed text-white focus:border-[#7C3AED] focus:outline-none"
          />
        </label>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-[#A8B0C8]">World Setting & Atmosphere</span>
          <textarea
            rows={3}
            value={worldSetting}
            onChange={(e) => setWorldSetting(e.target.value)}
            className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3.5 py-2.5 text-sm leading-relaxed text-white focus:border-[#7C3AED] focus:outline-none"
          />
        </label>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-[#A8B0C8]">Key Locations</span>
          <textarea
            rows={2}
            value={locations}
            onChange={(e) => setLocations(e.target.value)}
            placeholder="List main locations, districts, landmarks, or settings..."
            className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3.5 py-2.5 text-sm leading-relaxed text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
          />
        </label>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-[#A8B0C8]">Main Plot & Story Arcs</span>
          <textarea
            rows={3}
            value={plotOutline}
            onChange={(e) => setPlotOutline(e.target.value)}
            placeholder="Outline Act I, Act II, Act III or major season twists..."
            className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3.5 py-2.5 text-sm leading-relaxed text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
          />
        </label>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-[#A8B0C8]">Themes (comma separated)</span>
          <input
            type="text"
            value={themesText}
            onChange={(e) => setThemesText(e.target.value)}
            className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3.5 py-2.5 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
          />
        </label>
      </form>

      {/* Right Rail: Cover Preview + Cast Overview + Gemini Story Refiner */}
      <aside className="space-y-6 xl:col-span-4">
        <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#11131C]">
          <div className="relative">
            <MediaFrame
              src={project.coverImageUrl}
              alt={`${project.title} key visual`}
              aspectClass="aspect-video"
            />
            {project.coverImageUrl && (
              <button
                type="button"
                onClick={() =>
                  onPreview({
                    title: `${project.title} — Key Visual`,
                    subtitle: `${project.genre} · ${project.stylePreset}`,
                    prompt: project.worldSetting,
                    url: project.coverImageUrl!,
                    type: 'image',
                  })
                }
                aria-label="Preview key visual"
                className="absolute right-3 top-3 inline-flex h-8 w-8 items-center justify-center rounded-lg bg-black/60 text-white backdrop-blur-sm transition-colors hover:bg-black/80"
              >
                <Maximize2 className="h-4 w-4" />
              </button>
            )}
          </div>
          <div className="space-y-3 p-4">
            <div>
              <h3 className="font-display text-sm font-semibold text-white">
                Series Key Visual
              </h3>
              <p className="mt-0.5 text-xs text-[#8E96B2]">
                Render widescreen cover artwork using Magic Hour from your world setting.
              </p>
            </div>
            <button
              type="button"
              onClick={handleGenerateCover}
              disabled={generatingCover}
              className="inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-[#3B82F6]/40 bg-[#3B82F6]/15 px-4 py-2 text-xs font-medium text-[#BFDBFE] transition-colors hover:bg-[#3B82F6]/25 disabled:opacity-60"
            >
              {generatingCover ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              {generatingCover ? 'Rendering Cover...' : 'Generate Key Visual'}
            </button>
          </div>
        </div>

        {/* Series Teaser / Trailer Video */}
        <VideoActionPanel
          projectId={project.id}
          targetType="project"
          targetId={project.id}
          targetTitle={`${title || project.title} Teaser Trailer`}
          prompt={`${title || project.title}. ${logline || synopsis}. ${worldSetting}. ${stylePreset} anime teaser trailer.`.trim()}
          posterUrl={project.coverImageUrl}
          videoUrl={project.trailerVideoUrl ?? null}
          imageRefUrl={project.coverImageUrl}
          heading="Series Teaser Video"
          description="Render with auto-fallback providers, upload an MP4/WebM/MOV clip, or attach a video URL."
          uploadFolder="projects"
          onVideoAttached={(url, job, asset) => {
            onProjectSaved({ ...project, trailerVideoUrl: url, updatedAt: new Date().toISOString() });
            onRenderJobUpdated?.(job);
            if (asset) onMediaSaved?.(asset);
          }}
          onJobUpdated={onRenderJobUpdated}
          onOpenVideoEngine={onOpenVideoEngine}
          onPreview={onPreview}
          onNotify={onNotify}
        />

        {/* Connected Characters Overview */}
        <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#11131C] p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-semibold text-white">
              Characters ({characters.length})
            </h3>
            <button
              type="button"
              onClick={onOpenCharacters}
              className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-[#9B8CFF] hover:text-white"
            >
              Manage
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          {characters.length === 0 ? (
            <p className="text-xs text-[#8E96B2]">
              No characters added to this series yet.
            </p>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {characters.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={onOpenCharacters}
                  className="flex w-full items-center gap-3 py-2 text-left text-xs transition-colors hover:text-white"
                >
                  <div className="h-9 w-8 shrink-0 overflow-hidden rounded-md bg-[#0B0D15]">
                    {c.imageUrl ? (
                      <img
                        src={c.imageUrl}
                        alt={c.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[10px] font-semibold text-[#7D86A6]">
                        {c.name.slice(0, 1).toUpperCase()}
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-[#E8EAF3]">{c.name}</p>
                    <p className="truncate text-[11px] text-[#8E96B2]">
                      {c.role}
                      {c.gender ? ` · ${c.gender}` : ''}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-4 rounded-xl border border-white/[0.08] bg-[#11131C] p-5">
          <div>
            <h3 className="font-display text-sm font-semibold text-white">
              Gemini Story Generator
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[#8E96B2]">
              Describe a twist, setting shift, or tone adjustment to regenerate the title, logline, synopsis, and world setting.
            </p>
          </div>
          <textarea
            rows={4}
            value={aiBrief}
            onChange={(e) => setAiBrief(e.target.value)}
            placeholder="Example: Make the mystery darker with rival archivists competing to erase memories during summer storms."
            className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
          />
          <button
            type="button"
            onClick={handleRegenerateStory}
            disabled={generatingStory}
            className="inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-[#3B82F6] px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-[#2563EB] disabled:opacity-60"
          >
            {generatingStory ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {generatingStory ? 'Writing Concept...' : 'Regenerate Story Concept'}
          </button>
        </div>
      </aside>
    </div>
  );
}
