import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Download,
  Loader2,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  GENRE_OPTIONS,
  PROJECT_STATUSES,
  STYLE_PRESETS,
  type AnimeCharacter,
  type AnimeEpisode,
  type AnimeProject,
  type AnimeScene,
} from '../types';
import { api } from '../lib/api';
import { MediaFrame } from './MediaFrame';

interface ProjectsViewProps {
  projects: AnimeProject[];
  characters: AnimeCharacter[];
  episodes: AnimeEpisode[];
  scenes: AnimeScene[];
  activeProjectId: string | null;
  onSelectProject: (projectId: string, openTab?: 'story' | 'scenes') => void;
  onProjectSaved: (project: AnimeProject) => void;
  onProjectDeleted: (projectId: string) => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
  showCreateModal: boolean;
  onCloseCreateModal: () => void;
  onOpenCreateModal: () => void;
}

export function ProjectsView({
  projects,
  characters,
  episodes,
  scenes,
  activeProjectId,
  onSelectProject,
  onProjectSaved,
  onProjectDeleted,
  onNotify,
  showCreateModal,
  onCloseCreateModal,
  onOpenCreateModal,
}: ProjectsViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [editingProject, setEditingProject] = useState<AnimeProject | null>(null);

  // Create / Edit modal state
  const [createMode, setCreateMode] = useState<'ai' | 'manual'>('ai');
  const [prompt, setPrompt] = useState('');
  const [title, setTitle] = useState('');
  const [logline, setLogline] = useState('');
  const [genre, setGenre] = useState<string>(GENRE_OPTIONS[0]);
  const [stylePreset, setStylePreset] = useState<string>(STYLE_PRESETS[0]);
  const [statusValue, setStatusValue] = useState<AnimeProject['status']>('In Development');
  const [episodeCount, setEpisodeCount] = useState(12);
  const [synopsis, setSynopsis] = useState('');
  const [worldSetting, setWorldSetting] = useState('');
  const [locations, setLocations] = useState('');
  const [plotOutline, setPlotOutline] = useState('');
  const [themesText, setThemesText] = useState('');
  const [coverImageUrl, setCoverImageUrl] = useState('');
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);

  const modalOpen = showCreateModal || editingProject !== null;

  const filteredProjects = useMemo(() => {
    return projects.filter((p) => {
      const matchesStatus = statusFilter === 'All' || p.status === statusFilter;
      const q = search.trim().toLowerCase();
      const matchesSearch =
        !q ||
        p.title.toLowerCase().includes(q) ||
        p.genre.toLowerCase().includes(q) ||
        p.logline.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q);
      return matchesStatus && matchesSearch;
    });
  }, [projects, search, statusFilter]);

  const featured =
    projects.find((p) => p.id === activeProjectId) ?? projects[0] ?? null;

  const statsFor = (projectId: string) => ({
    characters: characters.filter((c) => c.projectId === projectId).length,
    episodes: episodes.filter((e) => e.projectId === projectId).length,
    scenes: scenes.filter((s) => s.projectId === projectId).length,
  });

  function resetForm() {
    setPrompt('');
    setTitle('');
    setLogline('');
    setSynopsis('');
    setWorldSetting('');
    setLocations('');
    setPlotOutline('');
    setThemesText('');
    setCoverImageUrl('');
    setGenre(GENRE_OPTIONS[0]);
    setStylePreset(STYLE_PRESETS[0]);
    setStatusValue('In Development');
    setEpisodeCount(12);
    setCreateMode('ai');
    setEditingProject(null);
  }

  function openEditModal(project: AnimeProject) {
    setEditingProject(project);
    setCreateMode('manual');
    setTitle(project.title);
    setLogline(project.logline);
    setGenre(project.genre);
    setStylePreset(project.stylePreset);
    setStatusValue(project.status);
    setEpisodeCount(project.episodeCount);
    setSynopsis(project.synopsis);
    setWorldSetting(project.worldSetting);
    setLocations(project.locations ?? '');
    setPlotOutline(project.plotOutline ?? '');
    setThemesText(project.themes.join(', '));
    setCoverImageUrl(project.coverImageUrl ?? '');
  }

  function closeModal() {
    resetForm();
    onCloseCreateModal();
  }

  async function handleGenerateStory() {
    if (prompt.trim().length < 5) {
      onNotify('Enter a short creative brief before generating a story.', 'error');
      return;
    }
    setGenerating(true);
    try {
      const result = await api.generateStory({
        prompt: prompt.trim(),
        genre,
        stylePreset,
        episodeCount,
      });
      setTitle(result.title);
      setLogline(result.logline);
      setSynopsis(result.synopsis);
      setWorldSetting(result.worldSetting);
      setThemesText(result.themes.join(', '));
      setEpisodeCount(result.episodeCount || episodeCount);
      onNotify('Generated original anime concept with Gemini AI.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Story generation failed.', 'error');
    } finally {
      setGenerating(false);
    }
  }

  async function handleSaveProject(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      onNotify('Give your anime project a title first.', 'error');
      return;
    }
    setSaving(true);
    try {
      const saved = await api.saveProject({
        ...(editingProject ? { id: editingProject.id, createdAt: editingProject.createdAt } : {}),
        title: title.trim(),
        logline: logline.trim(),
        genre,
        stylePreset,
        synopsis: synopsis.trim(),
        worldSetting: worldSetting.trim(),
        locations: locations.trim(),
        plotOutline: plotOutline.trim(),
        themes: themesText
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        episodeCount: Math.max(1, Number(episodeCount) || 12),
        status: statusValue,
        coverImageUrl: coverImageUrl.trim() || null,
      });
      onProjectSaved(saved);
      if (!editingProject) {
        onSelectProject(saved.id, 'story');
      }
      closeModal();
      onNotify(
        editingProject
          ? `Updated "${saved.title}".`
          : `Saved "${saved.title}" (${saved.id.slice(0, 12)}...).`,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save project.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(projectId: string) {
    try {
      await api.deleteProject(projectId);
      onProjectDeleted(projectId);
      setConfirmDeleteId(null);
      onNotify('Project removed.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  }

  return (
    <div className="space-y-8">
      {/* Featured Active Project Hero */}
      {featured && (
        <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#11131C]">
          <div className="grid grid-cols-1 items-stretch lg:grid-cols-12">
            <div className="flex flex-col justify-between p-6 lg:col-span-6 lg:p-8">
              <div>
                <p className="text-xs font-medium text-[#9B8CFF]">
                  Active Production · {featured.genre} · {featured.stylePreset}
                </p>
                <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-white [text-wrap:balance]">
                  {featured.title}
                </h1>
                <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#A8B0C8]">
                  {featured.logline || featured.synopsis || 'Open this project to develop its Story Bible, cast, and episode scenes.'}
                </p>
              </div>

              <div className="mt-6 space-y-5">
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-white/[0.07] pt-4 text-xs text-[#9CA3BD]">
                  <span>
                    <strong className="font-mono font-medium text-white tabular-nums">
                      {statsFor(featured.id).characters}
                    </strong>{' '}
                    characters
                  </span>
                  <span>
                    <strong className="font-mono font-medium text-white tabular-nums">
                      {statsFor(featured.id).episodes}
                    </strong>{' '}
                    episodes
                  </span>
                  <span>
                    <strong className="font-mono font-medium text-white tabular-nums">
                      {statsFor(featured.id).scenes}
                    </strong>{' '}
                    scenes
                  </span>
                  <span>{featured.status}</span>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onSelectProject(featured.id, 'scenes')}
                    className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#7C3AED] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#6D28D9]"
                  >
                    Open Scene Editor
                    <ArrowUpRight className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectProject(featured.id, 'story')}
                    className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-white/[0.12] bg-white/[0.03] px-4 py-2.5 text-sm font-medium text-[#E8EAF3] transition-colors hover:bg-white/[0.08]"
                  >
                    Edit Story Bible
                  </button>
                  <a
                    href={`/api/export/${encodeURIComponent(featured.id)}`}
                    className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-white/[0.08] px-3.5 py-2.5 text-sm font-medium text-[#9CA3BD] transition-colors hover:bg-white/[0.06] hover:text-white"
                  >
                    <Download className="h-4 w-4" />
                    Export JSON
                  </a>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6">
              <MediaFrame
                src={featured.coverImageUrl}
                alt={featured.title}
                aspectClass="aspect-video lg:h-full lg:aspect-auto"
                className="h-full min-h-[240px]"
              />
            </div>
          </div>
        </section>
      )}

      {/* Studio Summary Strip */}
      <section className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {[
          { label: 'Projects', value: projects.length },
          { label: 'Characters', value: characters.length },
          { label: 'Episodes', value: episodes.length },
          { label: 'Scenes', value: scenes.length },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-xl border border-white/[0.07] bg-[#11131C] px-5 py-4"
          >
            <p className="text-xs text-[#8E96B2]">{item.label}</p>
            <p className="mt-1 font-mono text-2xl font-medium text-white tabular-nums">
              {item.value}
            </p>
          </div>
        ))}
      </section>

      {/* Filter & Search Toolbar */}
      <section className="space-y-4">
        <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-white/[0.07] bg-[#11131C] p-1">
            {['All', ...PROJECT_STATUSES].map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  statusFilter === status
                    ? 'bg-[#252A40] text-white'
                    : 'text-[#8E96B2] hover:text-white'
                }`}
              >
                {status}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6F7896]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search projects..."
              className="w-full rounded-lg border border-white/[0.09] bg-[#11131C] py-2 pl-9 pr-3 text-sm text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
            />
          </div>
        </div>

        {/* Project Grid */}
        {filteredProjects.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.12] bg-[#11131C]/60 px-6 py-16 text-center">
            <p className="font-display text-base font-semibold text-white">
              No matching projects
            </p>
            <p className="mt-1.5 max-w-sm text-sm text-[#8E96B2]">
              Adjust your search filter or start a new original anime series with Gemini AI.
            </p>
            <button
              type="button"
              onClick={onOpenCreateModal}
              className="mt-5 inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#7C3AED] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#6D28D9]"
            >
              <Plus className="h-4 w-4" />
              New Project
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            {filteredProjects.map((project) => {
              const s = statsFor(project.id);
              const isSelected = project.id === activeProjectId;
              return (
                <article
                  key={project.id}
                  className={`group flex flex-col overflow-hidden rounded-xl border bg-[#11131C] transition-colors ${
                    isSelected
                      ? 'border-[#7C3AED]/60'
                      : 'border-white/[0.08] hover:border-white/[0.16]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectProject(project.id, 'story')}
                    className="block w-full text-left"
                  >
                    <MediaFrame
                      src={project.coverImageUrl}
                      alt={project.title}
                      aspectClass="aspect-video"
                    />
                  </button>

                  <div className="flex flex-1 flex-col justify-between p-5">
                    <div>
                      <p className="text-xs text-[#8E96B2]">
                        {project.genre} · {project.status}
                      </p>
                      <h2 className="mt-1.5 font-display text-lg font-semibold text-white">
                        {project.title}
                      </h2>
                      <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-[#9CA3BD]">
                        {project.logline || project.synopsis || 'Draft synopsis ready to write.'}
                      </p>
                    </div>

                    <div className="mt-5 flex items-center justify-between gap-2 border-t border-white/[0.07] pt-3.5">
                      <span className="truncate font-mono text-xs text-[#8E96B2] tabular-nums">
                        {s.characters} cast · {s.episodes} ep · {s.scenes} scn
                      </span>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {confirmDeleteId === project.id ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleDelete(project.id)}
                              className="whitespace-nowrap rounded-md bg-red-600/90 px-2.5 py-1 text-xs font-medium text-white hover:bg-red-500"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="whitespace-nowrap rounded-md px-2 py-1 text-xs text-[#9CA3BD] hover:text-white"
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(project)}
                              aria-label={`Edit ${project.title}`}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#9CA3BD] transition-colors hover:bg-white/[0.08] hover:text-white"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onSelectProject(project.id, 'story')}
                              className="whitespace-nowrap rounded-md bg-white/[0.05] px-2.5 py-1.5 text-xs font-medium text-[#E8EAF3] transition-colors hover:bg-[#3B82F6]/25 hover:text-white"
                            >
                              Open
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(project.id)}
                              aria-label={`Delete ${project.title}`}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#6F7896] transition-colors hover:bg-red-500/15 hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Create / Edit Project Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={closeModal}
          role="dialog"
          aria-modal="true"
          aria-label={editingProject ? 'Edit anime project' : 'Create anime project'}
        >
          <form
            onSubmit={handleSaveProject}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-white/[0.1] bg-[#11131C] p-6"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-xl font-semibold text-white">
                  {editingProject ? `Edit Project` : 'Create New Anime Project'}
                </h2>
                <p className="mt-1 text-sm text-[#8E96B2]">
                  {editingProject
                    ? `Project ID: ${editingProject.id}`
                    : 'Draft an original concept with Gemini AI or start from a blank Story Bible.'}
                </p>
              </div>
              {!editingProject && (
                <div className="flex shrink-0 items-center gap-1 rounded-lg border border-white/[0.08] bg-[#0A0C14] p-1">
                  <button
                    type="button"
                    onClick={() => setCreateMode('ai')}
                    className={`whitespace-nowrap rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                      createMode === 'ai' ? 'bg-[#7C3AED] text-white' : 'text-[#8E96B2] hover:text-white'
                    }`}
                  >
                    AI Assisted
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreateMode('manual')}
                    className={`whitespace-nowrap rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                      createMode === 'manual' ? 'bg-[#252A40] text-white' : 'text-[#8E96B2] hover:text-white'
                    }`}
                  >
                    Manual
                  </button>
                </div>
              )}
            </div>

            <div className="mt-6 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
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
                  <span className="text-xs font-medium text-[#A8B0C8]">Style Preset</span>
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

              {editingProject && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-[#A8B0C8]">Status</span>
                    <select
                      value={statusValue}
                      onChange={(e) => setStatusValue(e.target.value as AnimeProject['status'])}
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
                    <span className="text-xs font-medium text-[#A8B0C8]">Cover Image URL</span>
                    <input
                      type="text"
                      value={coverImageUrl}
                      onChange={(e) => setCoverImageUrl(e.target.value)}
                      placeholder="https://..."
                      className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
                    />
                  </label>
                </div>
              )}

              {!editingProject && createMode === 'ai' && (
                <div className="space-y-3 rounded-lg border border-[#7C3AED]/25 bg-[#161829] p-4">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-[#C4B5FD]">
                      Story Brief for Gemini AI
                    </span>
                    <textarea
                      rows={3}
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                      placeholder="Example: A courier delivering letters across submerged coastal trains discovers a passenger whose destinations haven't been built yet."
                      className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={handleGenerateStory}
                    disabled={generating}
                    className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#3B82F6] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#2563EB] disabled:opacity-60"
                  >
                    {generating ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    {generating ? 'Generating Story...' : 'Generate Story Concept'}
                  </button>
                </div>
              )}

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[#A8B0C8]">Series Title</span>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Enter original anime title"
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[#A8B0C8]">Logline</span>
                <input
                  type="text"
                  value={logline}
                  onChange={(e) => setLogline(e.target.value)}
                  placeholder="One-sentence hook for the series"
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[#A8B0C8]">Synopsis</span>
                <textarea
                  rows={3}
                  value={synopsis}
                  onChange={(e) => setSynopsis(e.target.value)}
                  placeholder="Overview of the central premise and conflict..."
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[#A8B0C8]">World Setting</span>
                <textarea
                  rows={2}
                  value={worldSetting}
                  onChange={(e) => setWorldSetting(e.target.value)}
                  placeholder="Architecture, atmosphere, mood, lighting..."
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[#A8B0C8]">
                  Themes (comma separated)
                </span>
                <input
                  type="text"
                  value={themesText}
                  onChange={(e) => setThemesText(e.target.value)}
                  placeholder="Memory, Loyalty, Solitude"
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
                />
              </label>
            </div>

            <div className="mt-6 flex items-center justify-end gap-3 border-t border-white/[0.08] pt-4">
              <button
                type="button"
                onClick={closeModal}
                className="whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium text-[#9CA3BD] transition-colors hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#7C3AED] px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-[#6D28D9] disabled:opacity-60"
              >
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                {editingProject ? 'Save Changes' : 'Save Project'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
