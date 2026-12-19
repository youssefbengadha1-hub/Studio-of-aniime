import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Clapperboard,
  Film,
  FolderKanban,
  Images,
  Menu,
  Palette,
  Plus,
  Settings2,
  Sparkles,
  Users,
  Video,
  X,
} from 'lucide-react';
import type {
  AnimeCharacter,
  AnimeEpisode,
  AnimeProject,
  AnimeScene,
  MediaAsset,
  StudioWorkspace,
  VideoRenderJob,
} from './types';
import { api } from './lib/api';
import { ProjectsView } from './components/ProjectsView';
import { StoryView } from './components/StoryView';
import { CharactersView } from './components/CharactersView';
import { EpisodesView } from './components/EpisodesView';
import { SceneEditorView } from './components/SceneEditorView';
import { DrawingStudioView } from './components/DrawingStudioView';
import { MediaLibraryView } from './components/MediaLibraryView';
import { VideoEngineView } from './components/VideoEngineView';
import { VideoGeneratorView } from './components/VideoGeneratorView';
import { SmartCommandBar, type SmartCommandAction } from './components/SmartCommandBar';
import { PreviewModal, type PreviewItem } from './components/PreviewModal';

type SectionId =
  | 'projects'
  | 'story'
  | 'characters'
  | 'episodes'
  | 'scenes'
  | 'drawing'
  | 'media'
  | 'video-studio'
  | 'video-engine';

const SECTION_PATHS: Record<SectionId, string> = {
  projects: '/projects',
  story: '/story-bible',
  characters: '/characters',
  episodes: '/episodes',
  scenes: '/scenes',
  drawing: '/drawing-studio',
  media: '/media-vault',
  'video-studio': '/video-studio',
  'video-engine': '/video-engine',
};

function parseLocationState(): { section: SectionId; projectId: string | null } {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(window.location.search);
  const projectId = params.get('project');

  let section: SectionId = 'projects';
  if (path === '/story-bible' || path === '/story') {
    section = 'story';
  } else if (path === '/characters') {
    section = 'characters';
  } else if (path === '/episodes') {
    section = 'episodes';
  } else if (path === '/scenes' || path === '/scene-editor') {
    section = 'scenes';
  } else if (path === '/drawing-studio' || path === '/drawing' || path === '/creation') {
    section = 'drawing';
  } else if (path === '/media-vault' || path === '/media') {
    section = 'media';
  } else if (path === '/video-studio' || path === '/video-generator' || path === '/ai-video') {
    section = 'video-studio';
  } else if (path === '/video-engine' || path === '/video-settings' || path === '/settings') {
    section = 'video-engine';
  }
  return { section, projectId };
}

const NAV_ITEMS: Array<{ id: SectionId; label: string; icon: typeof FolderKanban }> = [
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'story', label: 'Story Bible', icon: BookOpen },
  { id: 'characters', label: 'Characters', icon: Users },
  { id: 'episodes', label: 'Episodes', icon: Film },
  { id: 'scenes', label: 'Scene Editor', icon: Clapperboard },
  { id: 'drawing', label: 'Drawing Studio', icon: Palette },
  { id: 'video-studio', label: 'AI Video', icon: Video },
  { id: 'media', label: 'Media Vault', icon: Images },
  { id: 'video-engine', label: 'Video Engine', icon: Settings2 },
];

export default function App() {
  const [workspace, setWorkspace] = useState<StudioWorkspace>({
    projects: [],
    characters: [],
    episodes: [],
    scenes: [],
    mediaAssets: [],
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const initialLocation = useMemo(() => parseLocationState(), []);
  const [section, setSection] = useState<SectionId>(initialLocation.section);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(initialLocation.projectId);
  const [focusedEpisodeId, setFocusedEpisodeId] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [showCreateProjectModal, setShowCreateProjectModal] = useState(false);
  const [commandBarOpen, setCommandBarOpen] = useState(false);
  const [pendingSceneCommand, setPendingSceneCommand] = useState<{
    prompt: string;
    autoOpen: boolean;
  } | null>(null);
  const [pendingVideoCommand, setPendingVideoCommand] = useState<{
    prompt: string;
    mode?: 'text-to-video' | 'image-to-video';
    imageUrl?: string | null;
  } | null>(null);
  const [previewItem, setPreviewItem] = useState<PreviewItem | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);

  function handleSmartCommandDispatch(result: {
    action: SmartCommandAction;
    exactPrompt: string;
    language: 'ar' | 'ar-TN' | 'fr' | 'en' | 'other';
  }) {
    if (result.action === 'open_video_engine') {
      setSection('video-engine');
      return;
    }
    if (!activeProject) {
      setSection('projects');
      setShowCreateProjectModal(true);
      notify('Create a project first to use that workspace.', 'error');
      return;
    }
    switch (result.action) {
      case 'generate_scene':
        setPendingSceneCommand({ prompt: result.exactPrompt, autoOpen: true });
        setSection('scenes');
        break;
      case 'edit_scene':
        setSection('scenes');
        break;
      case 'create_character':
        setSection('characters');
        break;
      case 'generate_drawing':
        setSection('drawing');
        break;
      case 'create_episode':
        setSection('episodes');
        break;
      case 'generate_video':
        setPendingVideoCommand({ prompt: result.exactPrompt, mode: 'text-to-video' });
        setSection('video-studio');
        break;
      case 'open_story':
        setSection('story');
        break;
      case 'open_media':
        setSection('media');
        break;
      default:
        break;
    }
  }

  function notify(message: string, tone: 'success' | 'error' = 'success') {
    setToast({ message, tone });
    window.clearTimeout((window as unknown as { __studioToast?: number }).__studioToast);
    (window as unknown as { __studioToast?: number }).__studioToast = window.setTimeout(() => {
      setToast(null);
    }, 4500);
  }

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        setLoading(true);
        const res = await api.getWorkspace();
        if (cancelled) return;
        setWorkspace(res.workspace);
        setActiveProjectId((prev) =>
          prev && res.workspace.projects.some((p) => p.id === prev)
            ? prev
            : (res.workspace.projects[0]?.id ?? null),
        );
        setLoadError(null);
      } catch (err) {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Unable to load workspace.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    function handlePopState() {
      const next = parseLocationState();
      setSection(next.section);
      if (next.projectId) {
        setActiveProjectId(next.projectId);
      }
    }
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (loading) return;
    const targetPath = SECTION_PATHS[section];
    const params = new URLSearchParams(window.location.search);
    const resolvedProjectId =
      workspace.projects.find((p) => p.id === activeProjectId)?.id ??
      workspace.projects[0]?.id ??
      null;
    if (resolvedProjectId) {
      params.set('project', resolvedProjectId);
    } else {
      params.delete('project');
    }
    const query = params.toString();
    const nextUrl = query ? `${targetPath}?${query}` : targetPath;
    if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
      window.history.replaceState(null, '', nextUrl);
    }
  }, [loading, section, activeProjectId, workspace.projects]);

  const activeProject = useMemo(
    () =>
      workspace.projects.find((p) => p.id === activeProjectId) ??
      workspace.projects[0] ??
      null,
    [workspace.projects, activeProjectId],
  );

  const projectCharacters = useMemo(
    () => workspace.characters.filter((c) => c.projectId === activeProject?.id),
    [workspace.characters, activeProject?.id],
  );
  const projectEpisodes = useMemo(
    () => workspace.episodes.filter((e) => e.projectId === activeProject?.id),
    [workspace.episodes, activeProject?.id],
  );
  const projectScenes = useMemo(
    () => workspace.scenes.filter((s) => s.projectId === activeProject?.id),
    [workspace.scenes, activeProject?.id],
  );

  function upsertProject(project: AnimeProject) {
    setWorkspace((prev) => {
      const exists = prev.projects.some((p) => p.id === project.id);
      return {
        ...prev,
        projects: exists
          ? prev.projects.map((p) => (p.id === project.id ? project : p))
          : [project, ...prev.projects],
      };
    });
  }

  function removeProject(id: string) {
    setWorkspace((prev) => {
      const remaining = prev.projects.filter((p) => p.id !== id);
      if (activeProjectId === id) {
        setActiveProjectId(remaining[0]?.id ?? null);
      }
      return {
        ...prev,
        projects: remaining,
        characters: prev.characters.filter((c) => c.projectId !== id),
        episodes: prev.episodes.filter((e) => e.projectId !== id),
        scenes: prev.scenes.filter((s) => s.projectId !== id),
        mediaAssets: prev.mediaAssets.filter((m) => m.projectId !== id),
      };
    });
  }

  function upsertCharacter(character: AnimeCharacter) {
    setWorkspace((prev) => {
      const exists = prev.characters.some((c) => c.id === character.id);
      return {
        ...prev,
        characters: exists
          ? prev.characters.map((c) => (c.id === character.id ? character : c))
          : [...prev.characters, character],
      };
    });
  }

  function removeCharacter(id: string) {
    setWorkspace((prev) => ({
      ...prev,
      characters: prev.characters.filter((c) => c.id !== id),
    }));
  }

  function upsertEpisode(episode: AnimeEpisode) {
    setWorkspace((prev) => {
      const exists = prev.episodes.some((e) => e.id === episode.id);
      return {
        ...prev,
        episodes: exists
          ? prev.episodes.map((e) => (e.id === episode.id ? episode : e))
          : [...prev.episodes, episode],
      };
    });
  }

  function removeEpisode(id: string) {
    setWorkspace((prev) => ({
      ...prev,
      episodes: prev.episodes.filter((e) => e.id !== id),
      scenes: prev.scenes.filter((s) => s.episodeId !== id),
    }));
  }

  function upsertScene(scene: AnimeScene) {
    setWorkspace((prev) => {
      const exists = prev.scenes.some((s) => s.id === scene.id);
      return {
        ...prev,
        scenes: exists
          ? prev.scenes.map((s) => (s.id === scene.id ? scene : s))
          : [...prev.scenes, scene],
      };
    });
  }

  function removeScene(id: string) {
    setWorkspace((prev) => ({
      ...prev,
      scenes: prev.scenes.filter((s) => s.id !== id),
    }));
  }

  function upsertMediaAsset(asset: MediaAsset) {
    setWorkspace((prev) => {
      const exists = prev.mediaAssets.some((m) => m.id === asset.id);
      return {
        ...prev,
        mediaAssets: exists
          ? prev.mediaAssets.map((m) => (m.id === asset.id ? asset : m))
          : [asset, ...prev.mediaAssets],
      };
    });
  }

  function removeMediaAsset(id: string) {
    setWorkspace((prev) => ({
      ...prev,
      mediaAssets: prev.mediaAssets.filter((m) => m.id !== id),
    }));
  }

  function upsertRenderJob(job: VideoRenderJob) {
    setWorkspace((prev) => {
      const current = prev.renderJobs ?? [];
      const exists = current.some((j) => j.id === job.id);
      return {
        ...prev,
        renderJobs: exists
          ? current.map((j) => (j.id === job.id ? job : j))
          : [job, ...current],
      };
    });
  }

  function setRenderJobs(jobs: VideoRenderJob[]) {
    setWorkspace((prev) => ({
      ...prev,
      renderJobs: jobs,
    }));
  }

  const currentNavLabel = NAV_ITEMS.find((n) => n.id === section)?.label ?? 'Projects';

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="space-y-6">
        <div className="flex items-center justify-between px-2 pt-1">
          <button
            type="button"
            onClick={() => {
              setSection('projects');
              setMobileNavOpen(false);
            }}
            className="whitespace-nowrap font-display text-lg font-bold tracking-tight text-white"
          >
            Anime Studio AI
          </button>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#8E96B2] hover:bg-white/[0.06] hover:text-white lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Active Project Switcher */}
        {workspace.projects.length > 0 && (
          <div className="space-y-1.5 px-1">
            <label htmlFor="active-project-select" className="block px-1 text-[11px] font-medium text-[#7D86A6]">
              Active Series
            </label>
            <select
              id="active-project-select"
              value={activeProject?.id ?? ''}
              onChange={(e) => {
                setActiveProjectId(e.target.value);
                setFocusedEpisodeId(null);
              }}
              className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-xs font-medium text-white focus:border-[#7C3AED] focus:outline-none"
            >
              {workspace.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Primary Nav */}
        <nav className="space-y-1" aria-label="Studio navigation">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const isActive = section === id;
            const disabled = id !== 'projects' && id !== 'video-engine' && !activeProject;
            return (
              <button
                key={id}
                type="button"
                disabled={disabled}
                onClick={() => {
                  setSection(id);
                  setMobileNavOpen(false);
                }}
                className={`flex w-full items-center gap-3 whitespace-nowrap rounded-lg px-3 py-2.5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  isActive
                    ? 'bg-[#7C3AED]/20 text-white'
                    : 'text-[#9CA3BD] hover:bg-white/[0.05] hover:text-white'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive ? 'text-[#A78BFA]' : 'text-[#737C9C]'
                  }`}
                />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-white/[0.07] px-2 pt-4">
        <button
          type="button"
          onClick={() => {
            setShowCreateProjectModal(true);
            setMobileNavOpen(false);
          }}
          className="flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-[#7C3AED] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#6D28D9]"
        >
          <Plus className="h-4 w-4" />
          New Project
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#090A10] text-[#E8EAF3]">
      {/* Desktop Sidebar */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 border-r border-white/[0.07] bg-[#0D0F18] lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Studio menu"
        >
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-10 h-full w-64 border-r border-white/[0.08] bg-[#0D0F18]">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-6 border-b border-white/[0.07] bg-[#090A10]/90 px-5 py-3.5 backdrop-blur-md lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/[0.1] text-[#C7CDE6] hover:bg-white/[0.06] lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden truncate text-[#7D86A6] sm:inline">
                {activeProject ? activeProject.title : 'Workspace'}
              </span>
              {activeProject && (
                <span aria-hidden="true" className="hidden text-[#49506B] sm:inline">
                  /
                </span>
              )}
              <span className="truncate font-display font-semibold text-white">
                {currentNavLabel}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setCommandBarOpen(true)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.12] bg-[#11131C] px-3 py-2 text-xs font-medium text-[#E8EAF3] transition-colors hover:border-[#7C3AED]/60 hover:text-white"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#A78BFA]" />
              <span className="hidden sm:inline">Command</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSection('projects');
                setShowCreateProjectModal(true);
              }}
              className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[#3B82F6] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#2563EB]"
            >
              <Plus className="h-3.5 w-3.5" />
              New Project
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1360px] flex-1 px-5 py-6 lg:px-8 lg:py-8">
          {loadError ? (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-6 text-sm text-red-200">
              {loadError}
            </div>
          ) : loading ? (
            <div className="space-y-6">
              <div className="h-64 animate-pulse rounded-xl bg-[#11131C]" />
              <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-20 animate-pulse rounded-xl bg-[#11131C]" />
                ))}
              </div>
              <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="h-64 animate-pulse rounded-xl bg-[#11131C]" />
                ))}
              </div>
            </div>
          ) : section === 'projects' ? (
            <ProjectsView
              projects={workspace.projects}
              characters={workspace.characters}
              episodes={workspace.episodes}
              scenes={workspace.scenes}
              activeProjectId={activeProject?.id ?? null}
              onSelectProject={(projectId, openTab) => {
                if (projectId !== activeProjectId) {
                  setFocusedEpisodeId(null);
                }
                setActiveProjectId(projectId);
                if (openTab) setSection(openTab);
              }}
              onProjectSaved={upsertProject}
              onProjectDeleted={removeProject}
              onNotify={notify}
              showCreateModal={showCreateProjectModal}
              onOpenCreateModal={() => setShowCreateProjectModal(true)}
              onCloseCreateModal={() => setShowCreateProjectModal(false)}
            />
          ) : section === 'video-engine' ? (
            <VideoEngineView
              projectId={activeProject?.id ?? null}
              jobs={
                activeProject
                  ? (workspace.renderJobs ?? []).filter((j) => j.projectId === activeProject.id)
                  : (workspace.renderJobs ?? [])
              }
              onJobsChanged={setRenderJobs}
              onPreview={setPreviewItem}
              onNotify={notify}
            />
          ) : !activeProject ? (
            <div className="rounded-xl border border-dashed border-white/[0.12] bg-[#11131C]/60 p-12 text-center">
              <p className="font-display text-base font-semibold text-white">
                Create a project to get started
              </p>
              <button
                type="button"
                onClick={() => {
                  setSection('projects');
                  setShowCreateProjectModal(true);
                }}
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#7C3AED] px-4 py-2 text-sm font-medium text-white hover:bg-[#6D28D9]"
              >
                <Plus className="h-4 w-4" />
                New Project
              </button>
            </div>
          ) : section === 'story' ? (
            <StoryView
              project={activeProject}
              characters={projectCharacters}
              onProjectSaved={upsertProject}
              onMediaSaved={upsertMediaAsset}
              onRenderJobUpdated={upsertRenderJob}
              onOpenCharacters={() => setSection('characters')}
              onOpenVideoEngine={() => setSection('video-engine')}
              onPreview={setPreviewItem}
              onNotify={notify}
            />
          ) : section === 'characters' ? (
            <CharactersView
              project={activeProject}
              characters={projectCharacters}
              onCharacterSaved={upsertCharacter}
              onCharacterDeleted={removeCharacter}
              onMediaSaved={upsertMediaAsset}
              onRenderJobUpdated={upsertRenderJob}
              onOpenVideoEngine={() => setSection('video-engine')}
              onPreview={setPreviewItem}
              onNotify={notify}
            />
          ) : section === 'episodes' ? (
            <EpisodesView
              project={activeProject}
              episodes={projectEpisodes}
              characters={projectCharacters}
              scenes={projectScenes}
              onEpisodeSaved={upsertEpisode}
              onEpisodeDeleted={removeEpisode}
              onMediaSaved={upsertMediaAsset}
              onRenderJobUpdated={upsertRenderJob}
              onOpenVideoEngine={() => setSection('video-engine')}
              onOpenEpisodeScenes={(epId) => {
                setFocusedEpisodeId(epId);
                setSection('scenes');
              }}
              onPreview={setPreviewItem}
              onNotify={notify}
            />
          ) : section === 'scenes' ? (
            <SceneEditorView
              project={activeProject}
              episodes={projectEpisodes}
              characters={projectCharacters}
              scenes={projectScenes}
              initialEpisodeId={focusedEpisodeId}
              initialCommandPrompt={pendingSceneCommand?.prompt ?? null}
              autoOpenGenerateScene={pendingSceneCommand?.autoOpen ?? false}
              onConsumeInitial={() => setPendingSceneCommand(null)}
              onSceneSaved={upsertScene}
              onSceneDeleted={removeScene}
              onEpisodeCreated={upsertEpisode}
              onMediaSaved={upsertMediaAsset}
              onRenderJobUpdated={upsertRenderJob}
              onOpenDrawingStudio={() => setSection('drawing')}
              onOpenVideoEngine={() => setSection('video-engine')}
              onOpenVideoGenerator={(payload) => {
                setPendingVideoCommand(payload);
                setSection('video-studio');
              }}
              onPreview={setPreviewItem}
              onNotify={notify}
            />
          ) : section === 'video-studio' ? (
            <VideoGeneratorView
              project={activeProject}
              episodes={projectEpisodes}
              scenes={projectScenes}
              characters={projectCharacters}
              mediaAssets={workspace.mediaAssets}
              renderJobs={(workspace.renderJobs ?? []).filter((j) => j.projectId === activeProject.id)}
              initialPrompt={pendingVideoCommand?.prompt ?? null}
              initialMode={pendingVideoCommand?.mode ?? null}
              initialImageUrl={pendingVideoCommand?.imageUrl ?? null}
              onConsumeInitial={() => setPendingVideoCommand(null)}
              onMediaSaved={upsertMediaAsset}
              onRenderJobUpdated={upsertRenderJob}
              onOpenVideoEngine={() => setSection('video-engine')}
              onPreview={setPreviewItem}
              onNotify={notify}
            />
          ) : section === 'drawing' ? (
            <DrawingStudioView
              project={activeProject}
              characters={projectCharacters}
              episodes={projectEpisodes}
              scenes={projectScenes}
              mediaAssets={workspace.mediaAssets}
              onMediaSaved={upsertMediaAsset}
              onMediaDeleted={removeMediaAsset}
              onProjectSaved={upsertProject}
              onCharacterSaved={upsertCharacter}
              onSceneSaved={upsertScene}
              onNotify={notify}
            />
          ) : (
            <MediaLibraryView
              project={activeProject}
              episodes={projectEpisodes}
              characters={projectCharacters}
              scenes={projectScenes}
              mediaAssets={workspace.mediaAssets}
              onMediaSaved={upsertMediaAsset}
              onMediaDeleted={removeMediaAsset}
              onPreview={setPreviewItem}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {/* Multilingual Smart Command Bar */}
      <SmartCommandBar
        open={commandBarOpen}
        onClose={() => setCommandBarOpen(false)}
        onDispatch={handleSmartCommandDispatch}
      />

      {/* Preview Lightbox */}
      <PreviewModal item={previewItem} onClose={() => setPreviewItem(null)} />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 flex max-w-md items-center gap-3 rounded-xl border px-4 py-3 text-sm shadow-lg backdrop-blur-md ${
            toast.tone === 'error'
              ? 'border-red-500/40 bg-[#1B1116]/95 text-red-200'
              : 'border-[#7C3AED]/40 bg-[#141427]/95 text-[#E8EAF3]'
          }`}
        >
          <span className="flex-1 leading-snug">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="shrink-0 text-[#9CA3BD] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
