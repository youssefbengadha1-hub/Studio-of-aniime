import { useEffect, useMemo, useState } from 'react';
import {
  Download,
  Film,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  AnimeCharacter,
  AnimeEpisode,
  AnimeProject,
  AnimeScene,
  DialogueLine,
} from '../types';
import { api, triggerAssetDownload } from '../lib/api';
import { MediaFrame } from './MediaFrame';
import type { PreviewItem } from './PreviewModal';

interface SceneEditorViewProps {
  project: AnimeProject;
  episodes: AnimeEpisode[];
  characters: AnimeCharacter[];
  scenes: AnimeScene[];
  initialEpisodeId?: string | null;
  onSceneSaved: (scene: AnimeScene) => void;
  onSceneDeleted: (id: string) => void;
  onEpisodeCreated: (episode: AnimeEpisode) => void;
  onPreview: (item: PreviewItem) => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function SceneEditorView({
  project,
  episodes,
  characters,
  scenes,
  initialEpisodeId,
  onSceneSaved,
  onSceneDeleted,
  onEpisodeCreated,
  onPreview,
  onNotify,
}: SceneEditorViewProps) {
  const orderedEpisodes = useMemo(
    () => [...episodes].sort((a, b) => a.episodeNumber - b.episodeNumber),
    [episodes],
  );

  const [selectedEpisodeId, setSelectedEpisodeId] = useState<string>(
    initialEpisodeId || orderedEpisodes[0]?.id || '',
  );

  useEffect(() => {
    if (initialEpisodeId && orderedEpisodes.some((e) => e.id === initialEpisodeId)) {
      setSelectedEpisodeId(initialEpisodeId);
    } else if (!orderedEpisodes.some((e) => e.id === selectedEpisodeId)) {
      setSelectedEpisodeId(orderedEpisodes[0]?.id || '');
    }
  }, [initialEpisodeId, orderedEpisodes, selectedEpisodeId]);

  const activeEpisode =
    orderedEpisodes.find((e) => e.id === selectedEpisodeId) ?? orderedEpisodes[0] ?? null;

  const episodeScenes = useMemo(
    () =>
      scenes
        .filter((s) => s.episodeId === activeEpisode?.id)
        .sort((a, b) => a.sceneNumber - b.sceneNumber),
    [scenes, activeEpisode],
  );

  const [selectedSceneId, setSelectedSceneId] = useState<string | null>(
    episodeScenes[0]?.id ?? null,
  );
  const [draft, setDraft] = useState<Partial<AnimeScene> | null>(null);
  const [mediaTab, setMediaTab] = useState<'image' | 'video'>('image');
  const [aiPrompt, setAiPrompt] = useState('');
  const [generatingScene, setGeneratingScene] = useState(false);
  const [renderingType, setRenderingType] = useState<'image' | 'video' | null>(null);
  const [renderStatusText, setRenderStatusText] = useState<string>('');
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (!episodeScenes.some((s) => s.id === selectedSceneId)) {
      setSelectedSceneId(episodeScenes[0]?.id ?? null);
      setDraft(null);
    }
  }, [episodeScenes, selectedSceneId]);

  const selectedScene =
    episodeScenes.find((s) => s.id === selectedSceneId) ?? episodeScenes[0] ?? null;

  const form = draft && draft.id === selectedScene?.id ? draft : selectedScene;

  function patchForm<K extends keyof AnimeScene>(key: K, value: AnimeScene[K]) {
    if (!selectedScene) return;
    setDraft({
      ...(form ?? selectedScene),
      id: selectedScene.id,
      projectId: project.id,
      episodeId: selectedScene.episodeId,
      [key]: value,
    });
  }

  function addDialogueLine() {
    if (!form) return;
    const next: DialogueLine = {
      id: `dlg_${Date.now()}`,
      speaker: characters[0]?.name ?? 'Narrator',
      direction: '',
      line: '',
    };
    patchForm('dialogue', [...(form.dialogue ?? []), next]);
  }

  function updateDialogueLine(idx: number, update: Partial<DialogueLine>) {
    if (!form) return;
    const copy = [...(form.dialogue ?? [])];
    copy[idx] = { ...copy[idx], ...update };
    patchForm('dialogue', copy);
  }

  function removeDialogueLine(idx: number) {
    if (!form) return;
    patchForm(
      'dialogue',
      (form.dialogue ?? []).filter((_, i) => i !== idx),
    );
  }

  async function ensureEpisode(): Promise<AnimeEpisode> {
    if (activeEpisode) return activeEpisode;
    const created = await api.saveEpisode({
      projectId: project.id,
      episodeNumber: 1,
      title: 'Episode 1',
      arc: 'Arc I',
      summary: project.logline || 'Opening episode.',
      runtimeMinutes: 24,
      status: 'Outline',
    });
    onEpisodeCreated(created);
    setSelectedEpisodeId(created.id);
    return created;
  }

  async function handleAddScene() {
    try {
      const ep = await ensureEpisode();
      const nextNum =
        episodeScenes.length > 0
          ? Math.max(...episodeScenes.map((s) => s.sceneNumber)) + 1
          : 1;
      const saved = await api.saveScene({
        projectId: project.id,
        episodeId: ep.id,
        sceneNumber: nextNum,
        title: `Scene ${nextNum}`,
        location: '',
        timeOfDay: 'Twilight',
        description: '',
        cameraDirection: '',
        dialogue: [],
        imagePrompt: '',
        videoPrompt: '',
        mediaStatus: 'idle',
      });
      onSceneSaved(saved);
      setSelectedSceneId(saved.id);
      setDraft(saved);
      onNotify(`Created Scene ${nextNum}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create scene.', 'error');
    }
  }

  async function handleGenerateScene() {
    if (aiPrompt.trim().length < 4) {
      onNotify('Enter a scene idea first (setting, mood, or conflict).', 'error');
      return;
    }
    setGeneratingScene(true);
    try {
      const ep = await ensureEpisode();
      const generated = await api.generateScene({
        projectTitle: project.title,
        genre: project.genre,
        stylePreset: project.stylePreset,
        episodeTitle: ep.title,
        episodeSummary: ep.summary || project.synopsis,
        characters: characters.map((c) => ({
          name: c.name,
          role: c.role,
          personality: c.personality,
        })),
        prompt: aiPrompt.trim(),
      });
      const nextNum =
        episodeScenes.length > 0
          ? Math.max(...episodeScenes.map((s) => s.sceneNumber)) + 1
          : 1;
      const saved = await api.saveScene({
        projectId: project.id,
        episodeId: ep.id,
        sceneNumber: nextNum,
        title: generated.title,
        location: generated.location,
        timeOfDay: generated.timeOfDay,
        description: generated.description,
        cameraDirection: generated.cameraDirection,
        dialogue: generated.dialogue.map((d, i) => ({
          id: `dlg_${Date.now()}_${i}`,
          ...d,
        })),
        imagePrompt: generated.imagePrompt,
        videoPrompt: generated.videoPrompt,
        mediaStatus: 'idle',
      });
      onSceneSaved(saved);
      setSelectedSceneId(saved.id);
      setDraft(null);
      setAiPrompt('');
      onNotify(`Generated scene "${saved.title}" with dialogue.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Scene generation failed.', 'error');
    } finally {
      setGeneratingScene(false);
    }
  }

  async function handleRegenerateCurrentScene() {
    if (!selectedScene || !activeEpisode) return;
    setGeneratingScene(true);
    try {
      const generated = await api.generateScene({
        projectTitle: project.title,
        genre: project.genre,
        stylePreset: project.stylePreset,
        episodeTitle: activeEpisode.title,
        episodeSummary: activeEpisode.summary || project.synopsis,
        characters: characters.map((c) => ({
          name: c.name,
          role: c.role,
          personality: c.personality,
        })),
        prompt: `Reimagine this scene with sharper tension and vivid visuals: ${form?.title || selectedScene.title}. ${form?.description || selectedScene.description}`,
      });
      setDraft({
        ...(form ?? selectedScene),
        id: selectedScene.id,
        projectId: project.id,
        episodeId: selectedScene.episodeId,
        title: generated.title,
        location: generated.location,
        timeOfDay: generated.timeOfDay,
        description: generated.description,
        cameraDirection: generated.cameraDirection,
        dialogue: generated.dialogue.map((d, i) => ({
          id: `dlg_${Date.now()}_${i}`,
          ...d,
        })),
        imagePrompt: generated.imagePrompt,
        videoPrompt: generated.videoPrompt,
      });
      onNotify('Scene script regenerated. Click Save Scene to keep changes.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Regeneration failed.', 'error');
    } finally {
      setGeneratingScene(false);
    }
  }

  async function handleSaveScene() {
    if (!form || !selectedScene || !form.title?.trim()) {
      onNotify('Scene title cannot be empty.', 'error');
      return;
    }
    setSaving(true);
    try {
      const saved = await api.saveScene({
        ...selectedScene,
        ...form,
        projectId: project.id,
        episodeId: selectedScene.episodeId,
        title: form.title.trim(),
      });
      onSceneSaved(saved);
      setDraft(null);
      onNotify(`Saved Scene ${saved.sceneNumber}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save scene.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleRenderMedia(type: 'image' | 'video') {
    if (!selectedScene || !form) return;
    const prompt =
      type === 'image'
        ? (form.imagePrompt || form.description || '').trim()
        : (form.videoPrompt || form.description || '').trim();
    if (prompt.length < 6) {
      onNotify(
        `Add a ${type === 'image' ? 'visual image prompt' : 'video motion prompt'} first.`,
        'error',
      );
      return;
    }

    setRenderingType(type);
    setRenderStatusText('Submitting render job...');
    setInlineError(null);
    setMediaTab(type);
    try {
      const startRes =
        type === 'image'
          ? await api.startImageJob({
              name: `${form.title || selectedScene.title} Frame`,
              prompt,
              aspectRatio: '16:9',
              resolution: '1k',
              projectId: project.id,
              targetType: 'scene',
              targetId: selectedScene.id,
            })
          : await api.startVideoJob({
              name: `${form.title || selectedScene.title} Clip`,
              prompt,
              aspectRatio: '16:9',
              durationSeconds: 5,
              resolution: '480p',
              projectId: project.id,
              targetType: 'scene',
              targetId: selectedScene.id,
            });

      setRenderStatusText(`Queued (${startRes.status})...`);
      onNotify(
        type === 'image'
          ? 'Rendering anime keyframe via Magic Hour...'
          : 'Animating video clip via Magic Hour...',
      );

      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 3500));
        const status = await api.checkMediaStatus(type, startRes.jobId, {
          projectId: project.id,
          targetType: 'scene',
          targetId: selectedScene.id,
          prompt,
        });
        if (status.status === 'complete' && status.url) {
          const updated = await api.saveScene({
            ...selectedScene,
            ...form,
            projectId: project.id,
            episodeId: selectedScene.episodeId,
            title: (form.title || selectedScene.title).trim(),
            ...(type === 'image' ? { imageUrl: status.url } : { videoUrl: status.url }),
            mediaStatus: 'complete',
            mediaJobId: startRes.jobId,
          });
          onSceneSaved(updated);
          setDraft(null);
          setRenderStatusText('');
          onNotify(
            type === 'image'
              ? 'Keyframe image rendered and saved.'
              : 'Animated video clip rendered and saved.',
          );
          return;
        }
        if (status.status === 'error' || status.status === 'canceled') {
          throw new Error(status.error || 'Magic Hour render failed.');
        }
        setRenderStatusText(`Status: ${status.status}...`);
      }
      throw new Error('Render timed out. Please retry or check job status.');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Media generation failed.';
      setInlineError(message);
      onNotify(message, 'error');
    } finally {
      setRenderingType(null);
      setRenderStatusText('');
    }
  }

  async function handleDeleteScene(id: string) {
    try {
      await api.deleteScene(id);
      onSceneDeleted(id);
      setConfirmDeleteId(null);
      setDraft(null);
      onNotify('Scene deleted.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  }

  return (
    <div className="space-y-6">
      {/* Episode Picker & Gemini Scene Generator Bar */}
      <section className="rounded-xl border border-white/[0.08] bg-[#11131C] p-5">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
          <div className="flex shrink-0 items-center gap-2">
            <select
              value={activeEpisode?.id ?? ''}
              onChange={(e) => {
                setSelectedEpisodeId(e.target.value);
                setDraft(null);
              }}
              aria-label="Select episode"
              className="max-w-[260px] rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2.5 text-sm font-medium text-white focus:border-[#7C3AED] focus:outline-none"
            >
              {orderedEpisodes.length === 0 && (
                <option value="">No episodes yet</option>
              )}
              {orderedEpisodes.map((ep) => (
                <option key={ep.id} value={ep.id}>
                  EP {String(ep.episodeNumber).padStart(2, '0')} · {ep.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleAddScene}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.12] px-3 py-2.5 text-xs font-medium text-[#E8EAF3] transition-colors hover:bg-white/[0.06]"
            >
              <Plus className="h-3.5 w-3.5" />
              Blank Scene
            </button>
          </div>

          <div className="flex min-w-0 flex-1 items-center gap-2">
            <input
              type="text"
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleGenerateScene();
                }
              }}
              placeholder="Describe a new scene to script (e.g. 'Midnight confrontation inside a flooded subway platform lit by amber warning lamps')"
              className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3.5 py-2.5 text-sm text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
            />
            <button
              type="button"
              onClick={handleGenerateScene}
              disabled={generatingScene}
              className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[#7C3AED] px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-[#6D28D9] disabled:opacity-60"
            >
              {generatingScene ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {generatingScene ? 'Scripting...' : 'Generate Scene'}
            </button>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Scene Rail */}
        <aside className="space-y-2.5 xl:col-span-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-xs font-medium text-[#8E96B2]">
              Storyboard Scenes ({episodeScenes.length})
            </h2>
          </div>

          {episodeScenes.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/[0.12] bg-[#11131C]/50 p-6 text-center">
              <p className="text-sm font-medium text-white">No scenes yet</p>
              <p className="mt-1 text-xs text-[#8E96B2]">
                Generate a scripted scene with dialogue above or add a blank frame.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {episodeScenes.map((scene) => {
                const isActive = selectedScene?.id === scene.id;
                return (
                  <button
                    key={scene.id}
                    type="button"
                    onClick={() => {
                      setSelectedSceneId(scene.id);
                      setDraft(null);
                    }}
                    className={`w-full overflow-hidden rounded-xl border text-left transition-colors ${
                      isActive
                        ? 'border-[#7C3AED]/70 bg-[#171929]'
                        : 'border-white/[0.08] bg-[#11131C] hover:border-white/[0.16]'
                    }`}
                  >
                    <MediaFrame
                      src={scene.imageUrl}
                      alt={scene.title}
                      aspectClass="aspect-video"
                      label={`Scene ${scene.sceneNumber}`}
                    />
                    <div className="p-3">
                      <p className="font-mono text-[11px] text-[#9B8CFF] tabular-nums">
                        SCN {String(scene.sceneNumber).padStart(2, '0')} · {scene.timeOfDay}
                      </p>
                      <p className="mt-0.5 truncate text-sm font-medium text-white">
                        {scene.title}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-[#8E96B2]">
                        {scene.dialogue.length} dialogue {scene.dialogue.length === 1 ? 'line' : 'lines'}
                        {scene.videoUrl ? ' · Animated' : ''}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </aside>

        {/* Main Scene Editor & Monitor */}
        <section className="space-y-6 xl:col-span-9">
          {selectedScene && form ? (
            <>
              {/* Visual Preview & Magic Hour Controls */}
              <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#11131C]">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] px-5 py-3">
                  <div className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#0B0D15] p-1">
                    <button
                      type="button"
                      onClick={() => setMediaTab('image')}
                      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                        mediaTab === 'image'
                          ? 'bg-[#252A40] text-white'
                          : 'text-[#8E96B2] hover:text-white'
                      }`}
                    >
                      <ImageIcon className="h-3.5 w-3.5" />
                      Keyframe Image
                    </button>
                    <button
                      type="button"
                      onClick={() => setMediaTab('video')}
                      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                        mediaTab === 'video'
                          ? 'bg-[#252A40] text-white'
                          : 'text-[#8E96B2] hover:text-white'
                      }`}
                    >
                      <Film className="h-3.5 w-3.5" />
                      Animated Clip
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleRenderMedia('image')}
                      disabled={renderingType !== null}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#3B82F6]/40 bg-[#3B82F6]/15 px-3 py-1.5 text-xs font-medium text-[#BFDBFE] transition-colors hover:bg-[#3B82F6]/25 disabled:opacity-60"
                    >
                      {renderingType === 'image' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ImageIcon className="h-3.5 w-3.5" />
                      )}
                      {renderingType === 'image' ? 'Rendering...' : 'Generate Image'}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleRenderMedia('video')}
                      disabled={renderingType !== null}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#3B82F6] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#2563EB] disabled:opacity-60"
                    >
                      {renderingType === 'video' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Film className="h-3.5 w-3.5" />
                      )}
                      {renderingType === 'video' ? 'Animating...' : 'Animate Video'}
                    </button>

                    {(mediaTab === 'image' ? selectedScene.imageUrl : selectedScene.videoUrl) && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            const url =
                              mediaTab === 'image'
                                ? selectedScene.imageUrl!
                                : selectedScene.videoUrl!;
                            onPreview({
                              title: `Scene ${selectedScene.sceneNumber}: ${selectedScene.title}`,
                              subtitle: `${selectedScene.location} · ${selectedScene.timeOfDay}`,
                              prompt:
                                mediaTab === 'image'
                                  ? selectedScene.imagePrompt
                                  : selectedScene.videoPrompt,
                              url,
                              type: mediaTab,
                            });
                          }}
                          aria-label="Expand preview"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.1] text-[#C7CDE6] hover:bg-white/[0.08] hover:text-white"
                        >
                          <Maximize2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const url =
                              mediaTab === 'image'
                                ? selectedScene.imageUrl!
                                : selectedScene.videoUrl!;
                            const ext = mediaTab === 'video' ? 'mp4' : 'jpg';
                            triggerAssetDownload(
                              url,
                              `scene-${selectedScene.sceneNumber}-${selectedScene.title
                                .toLowerCase()
                                .replace(/[^a-z0-9]+/g, '-')}.${ext}`,
                            );
                          }}
                          aria-label="Download media"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.1] text-[#C7CDE6] hover:bg-white/[0.08] hover:text-white"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {renderingType && renderStatusText && (
                  <div className="flex items-center gap-2 border-b border-[#3B82F6]/20 bg-[#3B82F6]/10 px-5 py-2 text-xs text-[#BFDBFE]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                    <span>{renderStatusText}</span>
                  </div>
                )}

                {inlineError && (
                  <div className="flex items-center justify-between gap-3 border-b border-red-500/25 bg-red-500/10 px-5 py-2.5 text-xs text-red-200">
                    <span>{inlineError}</span>
                    <button
                      type="button"
                      onClick={() => setInlineError(null)}
                      className="shrink-0 font-medium text-red-100 underline hover:text-white"
                    >
                      Dismiss
                    </button>
                  </div>
                )}

                <MediaFrame
                  src={selectedScene.imageUrl}
                  videoSrc={selectedScene.videoUrl}
                  showVideo={mediaTab === 'video'}
                  alt={selectedScene.title}
                  aspectClass="aspect-video max-h-[420px] w-full"
                  label={
                    mediaTab === 'video'
                      ? 'Click "Animate Video" to render an animated clip with Magic Hour'
                      : 'Click "Generate Image" to render a keyframe with Magic Hour'
                  }
                />
              </div>

              {/* Script, Dialogue & Prompt Editor */}
              <div className="space-y-6 rounded-xl border border-white/[0.08] bg-[#11131C] p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-4">
                  <div>
                    <p className="font-mono text-xs text-[#9B8CFF] tabular-nums">
                      Scene {String(form.sceneNumber ?? selectedScene.sceneNumber).padStart(2, '0')}
                    </p>
                    <h3 className="font-display text-lg font-semibold text-white">
                      {form.title || 'Untitled Scene'}
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleRegenerateCurrentScene}
                      disabled={generatingScene}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.12] px-3 py-2 text-xs font-medium text-[#E8EAF3] transition-colors hover:bg-white/[0.06] disabled:opacity-60"
                    >
                      {generatingScene ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" />
                      )}
                      Regenerate Script
                    </button>

                    {confirmDeleteId === selectedScene.id ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleDeleteScene(selectedScene.id)}
                          className="whitespace-nowrap rounded-lg bg-red-600 px-3 py-2 text-xs font-medium text-white hover:bg-red-500"
                        >
                          Confirm Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="whitespace-nowrap rounded-lg px-2 py-2 text-xs text-[#9CA3BD] hover:text-white"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(selectedScene.id)}
                        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.08] px-3 py-2 text-xs text-[#9CA3BD] hover:border-red-500/40 hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleSaveScene}
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#6D28D9] disabled:opacity-60"
                    >
                      {saving ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Save className="h-3.5 w-3.5" />
                      )}
                      Save Scene
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                  <label className="block space-y-1.5 sm:col-span-6">
                    <span className="text-xs font-medium text-[#A8B0C8]">Scene Title</span>
                    <input
                      type="text"
                      value={form.title ?? ''}
                      onChange={(e) => patchForm('title', e.target.value)}
                      className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1.5 sm:col-span-4">
                    <span className="text-xs font-medium text-[#A8B0C8]">Location</span>
                    <input
                      type="text"
                      value={form.location ?? ''}
                      onChange={(e) => patchForm('location', e.target.value)}
                      className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1.5 sm:col-span-2">
                    <span className="text-xs font-medium text-[#A8B0C8]">Time / Light</span>
                    <input
                      type="text"
                      value={form.timeOfDay ?? ''}
                      onChange={(e) => patchForm('timeOfDay', e.target.value)}
                      className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
                    />
                  </label>
                </div>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-[#A8B0C8]">Action & Visual Description</span>
                  <textarea
                    rows={3}
                    value={form.description ?? ''}
                    onChange={(e) => patchForm('description', e.target.value)}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3.5 py-2.5 text-sm leading-relaxed text-white focus:border-[#7C3AED] focus:outline-none"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-[#A8B0C8]">Camera Direction</span>
                  <input
                    type="text"
                    value={form.cameraDirection ?? ''}
                    onChange={(e) => patchForm('cameraDirection', e.target.value)}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3.5 py-2 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
                  />
                </label>

                {/* Dialogue Editor */}
                <div className="space-y-3 border-t border-white/[0.07] pt-5">
                  <div className="flex items-center justify-between">
                    <h4 className="font-display text-sm font-semibold text-white">
                      Dialogue Script
                    </h4>
                    <button
                      type="button"
                      onClick={addDialogueLine}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.12] px-3 py-1.5 text-xs font-medium text-[#E8EAF3] hover:bg-white/[0.06]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Line
                    </button>
                  </div>

                  {(form.dialogue ?? []).length === 0 ? (
                    <p className="rounded-lg border border-dashed border-white/[0.1] py-5 text-center text-xs text-[#8E96B2]">
                      No dialogue lines yet. Add a line or generate this scene with Gemini AI.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {(form.dialogue ?? []).map((entry, idx) => (
                        <div
                          key={entry.id}
                          className="grid grid-cols-1 gap-2 rounded-lg border border-white/[0.07] bg-[#0D0F18] p-3 sm:grid-cols-12"
                        >
                          <input
                            type="text"
                            list="cast-speakers"
                            value={entry.speaker}
                            onChange={(e) =>
                              updateDialogueLine(idx, { speaker: e.target.value })
                            }
                            placeholder="Speaker"
                            className="rounded-md border border-white/[0.1] bg-[#141724] px-2.5 py-1.5 text-xs font-medium text-[#C4B5FD] focus:border-[#7C3AED] focus:outline-none sm:col-span-3"
                          />
                          <input
                            type="text"
                            value={entry.direction ?? ''}
                            onChange={(e) =>
                              updateDialogueLine(idx, { direction: e.target.value })
                            }
                            placeholder="Stage direction (optional)"
                            className="rounded-md border border-white/[0.1] bg-[#141724] px-2.5 py-1.5 text-xs text-[#9CA3BD] focus:border-[#7C3AED] focus:outline-none sm:col-span-3"
                          />
                          <div className="flex items-start gap-2 sm:col-span-6">
                            <input
                              type="text"
                              value={entry.line}
                              onChange={(e) =>
                                updateDialogueLine(idx, { line: e.target.value })
                              }
                              placeholder="Spoken line..."
                              className="w-full rounded-md border border-white/[0.1] bg-[#141724] px-2.5 py-1.5 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => removeDialogueLine(idx)}
                              aria-label="Remove dialogue line"
                              className="mt-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#6F7896] hover:bg-red-500/15 hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                      <datalist id="cast-speakers">
                        {characters.map((c) => (
                          <option key={c.id} value={c.name} />
                        ))}
                        <option value="Narrator" />
                      </datalist>
                    </div>
                  )}
                </div>

                {/* Magic Hour Prompts */}
                <div className="grid grid-cols-1 gap-4 border-t border-white/[0.07] pt-5 lg:grid-cols-2">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-[#A8B0C8]">
                      Image Prompt (Magic Hour)
                    </span>
                    <textarea
                      rows={3}
                      value={form.imagePrompt ?? ''}
                      onChange={(e) => patchForm('imagePrompt', e.target.value)}
                      className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 font-mono text-xs leading-relaxed text-[#D8DEF5] focus:border-[#3B82F6] focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-[#A8B0C8]">
                      Video Motion Prompt (Magic Hour)
                    </span>
                    <textarea
                      rows={3}
                      value={form.videoPrompt ?? ''}
                      onChange={(e) => patchForm('videoPrompt', e.target.value)}
                      className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 font-mono text-xs leading-relaxed text-[#D8DEF5] focus:border-[#3B82F6] focus:outline-none"
                    />
                  </label>
                </div>
              </div>
            </>
          ) : (
            <div className="flex min-h-[380px] flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.12] bg-[#11131C]/50 p-10 text-center">
              <p className="font-display text-base font-semibold text-white">
                Ready to storyboard
              </p>
              <p className="mt-1.5 max-w-md text-sm text-[#8E96B2]">
                Describe a scene in the bar above to generate full action descriptions, camera notes, dialogue, and media prompts with Gemini AI.
              </p>
              <button
                type="button"
                onClick={handleAddScene}
                className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#7C3AED] px-4 py-2 text-sm font-medium text-white hover:bg-[#6D28D9]"
              >
                <Plus className="h-4 w-4" />
                Create First Scene
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
