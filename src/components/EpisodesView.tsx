import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Download,
  Film,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  EPISODE_STATUSES,
  type AnimeCharacter,
  type AnimeEpisode,
  type AnimeProject,
  type AnimeScene,
  type MediaAsset,
  type VideoRenderJob,
} from '../types';
import { api, buildEpisodeScriptMarkdown, downloadTextFile } from '../lib/api';
import { VideoActionPanel } from './VideoActionPanel';
import type { PreviewItem } from './PreviewModal';

interface EpisodesViewProps {
  project: AnimeProject;
  episodes: AnimeEpisode[];
  characters: AnimeCharacter[];
  scenes: AnimeScene[];
  onEpisodeSaved: (episode: AnimeEpisode) => void;
  onEpisodeDeleted: (id: string) => void;
  onOpenEpisodeScenes: (episodeId: string) => void;
  onMediaSaved?: (asset: MediaAsset) => void;
  onRenderJobUpdated?: (job: VideoRenderJob) => void;
  onOpenVideoEngine?: () => void;
  onPreview: (item: PreviewItem) => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function EpisodesView({
  project,
  episodes,
  characters,
  scenes,
  onEpisodeSaved,
  onEpisodeDeleted,
  onOpenEpisodeScenes,
  onMediaSaved,
  onRenderJobUpdated,
  onOpenVideoEngine,
  onPreview,
  onNotify,
}: EpisodesViewProps) {
  const [aiPrompt, setAiPrompt] = useState('');
  const [batchCount, setBatchCount] = useState(3);
  const [generating, setGenerating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<Partial<AnimeEpisode> | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [videoOpenId, setVideoOpenId] = useState<string | null>(null);

  useEffect(() => {
    setEditingId(null);
    setEditDraft(null);
    setConfirmDeleteId(null);
    setVideoOpenId(null);
  }, [project.id]);

  const ordered = useMemo(
    () => [...episodes].sort((a, b) => a.episodeNumber - b.episodeNumber),
    [episodes],
  );

  async function handleReorder(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= ordered.length) return;
    const current = ordered[index];
    const swap = ordered[targetIndex];
    try {
      const [savedA, savedB] = await Promise.all([
        api.saveEpisode({ ...current, episodeNumber: swap.episodeNumber }),
        api.saveEpisode({ ...swap, episodeNumber: current.episodeNumber }),
      ]);
      onEpisodeSaved(savedA);
      onEpisodeSaved(savedB);
      onNotify(`Moved "${current.title}" to Episode ${swap.episodeNumber}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Reorder failed.', 'error');
    }
  }

  async function handleGenerateArc() {
    setGenerating(true);
    try {
      const result = await api.generateEpisodes({
        projectTitle: project.title,
        synopsis: project.synopsis,
        genre: project.genre,
        worldSetting: project.worldSetting,
        characters: characters.map((c) => ({ name: c.name, role: c.role })),
        existingCount: ordered.length,
        count: batchCount,
        prompt:
          aiPrompt.trim() ||
          `Plan the next ${batchCount} episodes escalating the central conflict and character relationships.`,
      });
      let nextNumber =
        ordered.length > 0 ? Math.max(...ordered.map((e) => e.episodeNumber)) + 1 : 1;
      for (const ep of result.episodes) {
        const saved = await api.saveEpisode({
          projectId: project.id,
          episodeNumber: nextNumber++,
          title: ep.title,
          arc: ep.arc,
          summary: ep.summary,
          runtimeMinutes: ep.runtimeMinutes || 24,
          status: 'Outline',
        });
        onEpisodeSaved(saved);
      }
      setAiPrompt('');
      onNotify(`Generated ${result.episodes.length} episode outlines with Gemini AI.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Episode generation failed.', 'error');
    } finally {
      setGenerating(false);
    }
  }

  async function handleAddEpisode() {
    const nextNumber =
      ordered.length > 0 ? Math.max(...ordered.map((e) => e.episodeNumber)) + 1 : 1;
    try {
      const saved = await api.saveEpisode({
        projectId: project.id,
        episodeNumber: nextNumber,
        title: `Episode ${nextNumber}`,
        arc: 'Arc I',
        summary: '',
        runtimeMinutes: 24,
        status: 'Outline',
      });
      onEpisodeSaved(saved);
      setEditingId(saved.id);
      setEditDraft(saved);
      onNotify(`Added Episode ${nextNumber}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create episode.', 'error');
    }
  }

  async function handleSaveEdit(ep: AnimeEpisode) {
    if (!editDraft || !editDraft.title?.trim()) return;
    try {
      const saved = await api.saveEpisode({
        ...ep,
        ...editDraft,
        projectId: project.id,
        title: editDraft.title.trim(),
      });
      onEpisodeSaved(saved);
      setEditingId(null);
      setEditDraft(null);
      onNotify(`Saved Episode ${saved.episodeNumber}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update episode.', 'error');
    }
  }

  async function handleStatusChange(ep: AnimeEpisode, status: AnimeEpisode['status']) {
    try {
      const saved = await api.saveEpisode({ ...ep, status });
      onEpisodeSaved(saved);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update status.', 'error');
    }
  }

  async function handleDelete(id: string) {
    try {
      await api.deleteEpisode(id);
      onEpisodeDeleted(id);
      setConfirmDeleteId(null);
      onNotify('Episode removed.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  }

  return (
    <div className="space-y-6">
      {/* Episode Arc Generator */}
      <section className="rounded-xl border border-white/[0.08] bg-[#11131C] p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <input
            type="text"
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            placeholder="Guide the next episode arc (optional — e.g. 'Introduce a rival archivist and reveal the canal's origin')"
            className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#0B0D15] px-4 py-2.5 text-sm text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
          />
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <select
              value={batchCount}
              onChange={(e) => setBatchCount(Number(e.target.value))}
              aria-label="Number of episodes to generate"
              className="rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2.5 text-xs font-medium text-white focus:border-[#7C3AED] focus:outline-none"
            >
              <option value={1}>1 Episode</option>
              <option value={2}>2 Episodes</option>
              <option value={3}>3 Episodes</option>
              <option value={4}>4 Episodes</option>
            </select>
            <button
              type="button"
              onClick={handleGenerateArc}
              disabled={generating}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#7C3AED] px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-[#6D28D9] disabled:opacity-60"
            >
              {generating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {generating ? 'Planning Arc...' : 'Generate Episodes'}
            </button>
            <button
              type="button"
              onClick={handleAddEpisode}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-white/[0.12] px-3.5 py-2.5 text-xs font-medium text-[#E8EAF3] transition-colors hover:bg-white/[0.06]"
            >
              <Plus className="h-3.5 w-3.5" />
              New Episode
            </button>
          </div>
        </div>
      </section>

      {/* Series Cast (uploaded & generated characters linked to this project) */}
      {characters.length > 0 && (
        <section className="rounded-xl border border-white/[0.08] bg-[#11131C] px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-3">
            <span className="shrink-0 text-xs font-medium text-[#8E96B2]">
              Project Cast ({characters.length}):
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {characters.map((c) => (
                <div
                  key={c.id}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/[0.08] bg-[#0B0D15] py-1 pl-1 pr-2.5 text-xs"
                >
                  <div className="h-6 w-6 shrink-0 overflow-hidden rounded-md bg-[#181B28]">
                    {c.imageUrl ? (
                      <img src={c.imageUrl} alt={c.name} className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[10px] font-semibold text-[#9B8CFF]">
                        {c.name.slice(0, 1).toUpperCase()}
                      </div>
                    )}
                  </div>
                  <span className="font-medium text-[#E8EAF3]">{c.name}</span>
                  {c.role && <span className="text-[11px] text-[#7D86A6]">{c.role}</span>}
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Episode List */}
      {ordered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/[0.12] bg-[#11131C]/50 px-6 py-16 text-center">
          <p className="font-display text-base font-semibold text-white">No episodes planned yet</p>
          <p className="mt-1.5 text-sm text-[#8E96B2]">
            Generate an opening episode arc with Gemini AI or create your first episode manually.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-white/[0.07] overflow-hidden rounded-xl border border-white/[0.08] bg-[#11131C]">
          {ordered.map((ep, idx) => {
            const epScenes = scenes.filter((s) => s.episodeId === ep.id);
            const isEditing = editingId === ep.id && editDraft;

            return (
              <div key={ep.id} className="p-5 transition-colors hover:bg-white/[0.015]">
                {isEditing ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                      <input
                        type="number"
                        min={1}
                        value={editDraft.episodeNumber ?? ep.episodeNumber}
                        onChange={(e) =>
                          setEditDraft({ ...editDraft, episodeNumber: Number(e.target.value) })
                        }
                        className="rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 font-mono text-sm text-white tabular-nums sm:col-span-2"
                      />
                      <input
                        type="text"
                        value={editDraft.title ?? ''}
                        onChange={(e) => setEditDraft({ ...editDraft, title: e.target.value })}
                        className="rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm font-medium text-white sm:col-span-5"
                      />
                      <input
                        type="text"
                        value={editDraft.arc ?? ''}
                        onChange={(e) => setEditDraft({ ...editDraft, arc: e.target.value })}
                        className="rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white sm:col-span-3"
                      />
                      <input
                        type="number"
                        min={1}
                        max={180}
                        value={editDraft.runtimeMinutes ?? ep.runtimeMinutes}
                        onChange={(e) =>
                          setEditDraft({ ...editDraft, runtimeMinutes: Number(e.target.value) })
                        }
                        className="rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 font-mono text-sm text-white tabular-nums sm:col-span-2"
                      />
                    </div>
                    <textarea
                      rows={2}
                      value={editDraft.summary ?? ''}
                      onChange={(e) => setEditDraft({ ...editDraft, summary: e.target.value })}
                      className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(null);
                          setEditDraft(null);
                        }}
                        className="rounded-lg px-3 py-1.5 text-xs text-[#9CA3BD] hover:text-white"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(ep)}
                        className="rounded-lg bg-[#7C3AED] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#6D28D9]"
                      >
                        Save Episode
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#8E96B2]">
                        <span className="font-mono font-medium text-[#9B8CFF] tabular-nums">
                          EP {String(ep.episodeNumber).padStart(2, '0')}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{ep.arc}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{ep.runtimeMinutes} min</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {epScenes.length} {epScenes.length === 1 ? 'scene' : 'scenes'}
                        </span>
                      </div>
                      <h3 className="font-display text-base font-semibold text-white">
                        {ep.title}
                      </h3>
                      <p className="max-w-3xl text-sm leading-relaxed text-[#9CA3BD]">
                        {ep.summary || 'Outline summary not written yet.'}
                      </p>
                      {(() => {
                        const epCharIds = new Set(
                          epScenes.flatMap((s) => s.characterIds ?? []),
                        );
                        const epCast = characters.filter((c) => epCharIds.has(c.id));
                        if (epCast.length === 0) return null;
                        return (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            {epCast.map((c) => (
                              <span
                                key={c.id}
                                className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-[#0B0D15] px-2 py-0.5 text-[11px] text-[#C7CDE6]"
                              >
                                {c.imageUrl && (
                                  <img
                                    src={c.imageUrl}
                                    alt=""
                                    className="h-3.5 w-3.5 rounded-sm object-cover"
                                  />
                                )}
                                {c.name}
                              </span>
                            ))}
                          </div>
                        );
                      })()}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleReorder(idx, -1)}
                          aria-label={`Move Episode ${ep.episodeNumber} up`}
                          className="inline-flex h-8 w-7 items-center justify-center rounded-md border border-white/[0.08] text-[#9CA3BD] hover:bg-white/[0.06] hover:text-white disabled:opacity-30"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === ordered.length - 1}
                          onClick={() => handleReorder(idx, 1)}
                          aria-label={`Move Episode ${ep.episodeNumber} down`}
                          className="inline-flex h-8 w-7 items-center justify-center rounded-md border border-white/[0.08] text-[#9CA3BD] hover:bg-white/[0.06] hover:text-white disabled:opacity-30"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <select
                        value={ep.status}
                        onChange={(e) =>
                          handleStatusChange(ep, e.target.value as AnimeEpisode['status'])
                        }
                        aria-label={`Status for Episode ${ep.episodeNumber}`}
                        className="rounded-lg border border-white/[0.1] bg-[#0B0D15] px-2.5 py-1.5 text-xs text-[#E8EAF3] focus:border-[#7C3AED] focus:outline-none"
                      >
                        {EPISODE_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(ep.id);
                          setEditDraft(ep);
                        }}
                        className="whitespace-nowrap rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs font-medium text-[#C7CDE6] hover:bg-white/[0.06] hover:text-white"
                      >
                        Edit
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const md = buildEpisodeScriptMarkdown(project, ep, epScenes);
                          downloadTextFile(
                            `${project.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-ep${ep.episodeNumber}.md`,
                            md,
                            'text/markdown;charset=utf-8',
                          );
                          onNotify(`Exported Episode ${ep.episodeNumber} script.`);
                        }}
                        aria-label={`Download Episode ${ep.episodeNumber} script`}
                        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs font-medium text-[#C7CDE6] hover:bg-white/[0.06] hover:text-white"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Script
                      </button>

                      <button
                        type="button"
                        onClick={() => setVideoOpenId((prev) => (prev === ep.id ? null : ep.id))}
                        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                          videoOpenId === ep.id || ep.videoUrl
                            ? 'border-[#3B82F6]/45 bg-[#3B82F6]/15 text-[#BFDBFE] hover:bg-[#3B82F6]/25'
                            : 'border-white/[0.1] text-[#C7CDE6] hover:bg-white/[0.06] hover:text-white'
                        }`}
                      >
                        <Film className="h-3.5 w-3.5" />
                        {ep.videoUrl ? 'Video Ready' : 'Video'}
                      </button>

                      <button
                        type="button"
                        onClick={() => onOpenEpisodeScenes(ep.id)}
                        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#3B82F6]/20 px-3 py-1.5 text-xs font-medium text-[#BFDBFE] hover:bg-[#3B82F6]/30"
                      >
                        Scenes
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>

                      {confirmDeleteId === ep.id ? (
                        <button
                          type="button"
                          onClick={() => handleDelete(ep.id)}
                          className="whitespace-nowrap rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-red-500"
                        >
                          Confirm
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(ep.id)}
                          aria-label={`Delete Episode ${ep.episodeNumber}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#6F7896] hover:bg-red-500/15 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {!isEditing && videoOpenId === ep.id && (
                  <div className="mt-4">
                    <VideoActionPanel
                      compact
                      projectId={project.id}
                      targetType="episode"
                      targetId={ep.id}
                      targetTitle={`EP ${String(ep.episodeNumber).padStart(2, '0')} · ${ep.title} Preview`}
                      prompt={
                        ep.summary.trim() ||
                        `${project.title} Episode ${ep.episodeNumber}: ${ep.title}, ${project.stylePreset}, dramatic anime trailer preview`
                      }
                      posterUrl={epScenes.find((s) => s.imageUrl)?.imageUrl ?? project.coverImageUrl}
                      videoUrl={ep.videoUrl}
                      imageRefUrl={epScenes.find((s) => s.imageUrl)?.imageUrl ?? project.coverImageUrl}
                      heading={`Episode ${ep.episodeNumber} Video Preview`}
                      description="Render an animated preview using auto-fallback providers, upload MP4/WebM/MOV, or attach an external URL."
                      uploadFolder="episodes"
                      onVideoAttached={(url, job, mediaAsset) => {
                        onEpisodeSaved({
                          ...ep,
                          videoUrl: url,
                          updatedAt: new Date().toISOString(),
                        });
                        onRenderJobUpdated?.(job);
                        if (mediaAsset) onMediaSaved?.(mediaAsset);
                      }}
                      onJobUpdated={onRenderJobUpdated}
                      onOpenVideoEngine={onOpenVideoEngine}
                      onPreview={onPreview}
                      onNotify={onNotify}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
