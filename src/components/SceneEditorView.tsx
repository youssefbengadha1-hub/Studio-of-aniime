import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  Link2,
  Loader2,
  Maximize2,
  Plus,
  Redo2,
  RefreshCw,
  Save,
  Settings2,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  Check,
  X,
} from 'lucide-react';
import type {
  AnimeCharacter,
  AnimeEpisode,
  AnimeProject,
  AnimeScene,
  DialogueLine,
  MediaAsset,
  VideoProviderAttempt,
  VideoRenderJob,
  VideoRenderStatus,
} from '../types';
import {
  ApiError,
  api,
  isAllowedMediaUrlInput,
  isValidImageFile,
  isValidVideoFile,
  readAndOptimizeImageFile,
  triggerAssetDownload,
} from '../lib/api';
import { MediaFrame } from './MediaFrame';
import {
  RenderStatusBadge,
  normalizeLegacyRenderStatus,
  providerDisplayName,
} from './RenderStatusBadge';
import type { PreviewItem } from './PreviewModal';

interface SceneEditorViewProps {
  project: AnimeProject;
  episodes: AnimeEpisode[];
  characters: AnimeCharacter[];
  scenes: AnimeScene[];
  initialEpisodeId?: string | null;
  initialCommandPrompt?: string | null;
  autoOpenGenerateScene?: boolean;
  onConsumeInitial?: () => void;
  onSceneSaved: (scene: AnimeScene) => void;
  onSceneDeleted: (id: string) => void;
  onEpisodeCreated: (episode: AnimeEpisode) => void;
  onMediaSaved?: (asset: MediaAsset) => void;
  onRenderJobUpdated?: (job: VideoRenderJob) => void;
  onOpenVideoEngine?: () => void;
  onOpenDrawingStudio?: () => void;
  onOpenVideoGenerator?: (payload: {
    prompt: string;
    mode: 'text-to-video' | 'image-to-video';
    imageUrl?: string | null;
  }) => void;
  onPreview: (item: PreviewItem) => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function SceneEditorView({
  project,
  episodes,
  characters,
  scenes,
  initialEpisodeId,
  initialCommandPrompt,
  autoOpenGenerateScene,
  onConsumeInitial,
  onSceneSaved,
  onSceneDeleted,
  onEpisodeCreated,
  onMediaSaved,
  onRenderJobUpdated,
  onOpenVideoEngine,
  onOpenDrawingStudio,
  onOpenVideoGenerator,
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
  const [renderStatus, setRenderStatus] = useState<VideoRenderStatus | null>(null);
  const [renderProvider, setRenderProvider] = useState<string | null>(null);
  const [renderFallbackUsed, setRenderFallbackUsed] = useState(false);
  const [renderStatusText, setRenderStatusText] = useState<string>('');
  const [renderNotice, setRenderNotice] = useState<{
    type: 'image' | 'video';
    code?: string;
    message: string;
    attempts?: VideoProviderAttempt[];
  } | null>(null);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [manualMediaUrl, setManualMediaUrl] = useState('');
  const [attachingManualUrl, setAttachingManualUrl] = useState(false);
  const [saving, setSaving] = useState(false);
  const [creatingScene, setCreatingScene] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const videoFileInputRef = useRef<HTMLInputElement | null>(null);

  // Undo / Redo history stacks for the active scene editor
  const [undoStack, setUndoStack] = useState<Array<Partial<AnimeScene>>>([]);
  const [redoStack, setRedoStack] = useState<Array<Partial<AnimeScene>>>([]);

  // Dedicated Generate Scene workspace modal state
  const [showGenWorkspace, setShowGenWorkspace] = useState(false);
  const [genPrompt, setGenPrompt] = useState('');
  const [genExactMode, setGenExactMode] = useState(true);
  const [genRefImages, setGenRefImages] = useState<Array<{ url: string; label: string }>>([]);
  const [genUploadingRef, setGenUploadingRef] = useState(false);
  const [genReplaceIdx, setGenReplaceIdx] = useState<number | null>(null);
  const [genDraftPreview, setGenDraftPreview] = useState<{
    title: string;
    location: string;
    timeOfDay: string;
    description: string;
    cameraDirection: string;
    dialogue: Array<{ speaker: string; direction: string; line: string }>;
    imagePrompt: string;
    videoPrompt: string;
  } | null>(null);
  const genFileInputRef = useRef<HTMLInputElement | null>(null);
  const sceneRefInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadingSceneRef, setUploadingSceneRef] = useState(false);

  useEffect(() => {
    if (autoOpenGenerateScene || initialCommandPrompt) {
      if (initialCommandPrompt) setGenPrompt(initialCommandPrompt);
      if (autoOpenGenerateScene) {
        setGenDraftPreview(null);
        setShowGenWorkspace(true);
      }
      onConsumeInitial?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOpenGenerateScene, initialCommandPrompt]);

  useEffect(() => {
    setSelectedSceneId(null);
    setDraft(null);
    setUndoStack([]);
    setRedoStack([]);
    setRenderNotice(null);
    setRenderStatus(null);
    setRenderProvider(null);
    setRenderFallbackUsed(false);
    setManualMediaUrl('');
    setRenderStatusText('');
    setConfirmDeleteId(null);
  }, [project.id]);

  useEffect(() => {
    if (draft && selectedSceneId && draft.id === selectedSceneId) return;
    if (!episodeScenes.some((s) => s.id === selectedSceneId)) {
      setSelectedSceneId(episodeScenes[0]?.id ?? null);
      setDraft(null);
      setUndoStack([]);
      setRedoStack([]);
    }
  }, [episodeScenes, selectedSceneId, draft]);

  const selectedScene =
    episodeScenes.find((s) => s.id === selectedSceneId) ?? episodeScenes[0] ?? null;

  const form = draft && draft.id === selectedScene?.id ? draft : selectedScene;

  function pushUndoSnapshot(snapshot: Partial<AnimeScene>) {
    setUndoStack((prev) => [...prev.slice(-24), snapshot]);
    setRedoStack([]);
  }

  function patchForm<K extends keyof AnimeScene>(key: K, value: AnimeScene[K]) {
    if (!selectedScene) return;
    const current = form ?? selectedScene;
    pushUndoSnapshot({ ...current });
    setDraft({
      ...current,
      id: selectedScene.id,
      projectId: project.id,
      episodeId: selectedScene.episodeId,
      [key]: value,
    });
  }

  function handleUndo() {
    if (undoStack.length === 0 || !selectedScene) return;
    const previous = undoStack[undoStack.length - 1];
    const current = form ?? selectedScene;
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev.slice(-24), { ...current }]);
    setDraft({ ...previous, id: selectedScene.id });
  }

  function handleRedo() {
    if (redoStack.length === 0 || !selectedScene) return;
    const next = redoStack[redoStack.length - 1];
    const current = form ?? selectedScene;
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev.slice(-24), { ...current }]);
    setDraft({ ...next, id: selectedScene.id });
  }

  function toggleCharacterInScene(characterId: string) {
    if (!form) return;
    const current = form.characterIds ?? [];
    const next = current.includes(characterId)
      ? current.filter((id) => id !== characterId)
      : [...current, characterId];
    patchForm('characterIds', next);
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
    if (creatingScene) return;
    setCreatingScene(true);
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
        characterIds: [],
        imagePrompt: '',
        videoPrompt: '',
        mediaStatus: 'idle',
      });
      setSelectedEpisodeId(ep.id);
      setDraft(saved);
      setSelectedSceneId(saved.id);
      onSceneSaved(saved);
      onNotify(`Created Scene ${nextNum}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create scene.', 'error');
    } finally {
      setCreatingScene(false);
    }
  }

  function openGenerateWorkspace(prefill?: string) {
    setGenPrompt(prefill !== undefined ? prefill : aiPrompt);
    setGenDraftPreview(null);
    setGenReplaceIdx(null);
    setShowGenWorkspace(true);
  }

  async function handleGenWorkspaceFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    const isReplacing = genReplaceIdx !== null;
    const slotsLeft = isReplacing ? 1 : Math.max(0, 4 - genRefImages.length);
    if (slotsLeft === 0) {
      onNotify('You can attach up to 4 reference images per scene.', 'error');
      return;
    }
    const picked = Array.from(files).slice(0, slotsLeft);
    setGenUploadingRef(true);
    try {
      const uploadedItems: Array<{ url: string; label: string }> = [];
      for (const file of picked) {
        const valid = isValidImageFile(file);
        if (!valid.ok) {
          onNotify(valid.error ?? 'Unsupported image file.', 'error');
          continue;
        }
        const dataBase64 = await readAndOptimizeImageFile(file);
        const uploaded = await api.uploadImage({ dataBase64, folder: 'scenes' });
        uploadedItems.push({ url: uploaded.url, label: file.name });
      }
      if (uploadedItems.length > 0) {
        if (isReplacing && genReplaceIdx !== null) {
          setGenRefImages((prev) =>
            prev.map((item, idx) => (idx === genReplaceIdx ? uploadedItems[0] : item)),
          );
          onNotify('Reference image replaced.');
        } else {
          setGenRefImages((prev) => [...prev, ...uploadedItems].slice(0, 4));
          onNotify(
            `Uploaded ${uploadedItems.length} reference image${uploadedItems.length === 1 ? '' : 's'}.`,
          );
        }
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to upload reference image.', 'error');
    } finally {
      setGenUploadingRef(false);
      setGenReplaceIdx(null);
      if (genFileInputRef.current) genFileInputRef.current.value = '';
    }
  }

  async function handleGenerateSceneDraft() {
    const promptText = genPrompt.trim();
    if (promptText.length < 3) {
      onNotify('Describe the exact scene you want to generate.', 'error');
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
          appearance: c.appearance,
        })),
        prompt: promptText,
        exactMode: genExactMode,
        referenceImageUrls: genRefImages.map((r) => r.url),
      });
      setGenDraftPreview(generated);
      onNotify('Scene draft generated — review it below and approve before saving.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Scene generation failed.', 'error');
    } finally {
      setGeneratingScene(false);
    }
  }

  async function handleApproveSaveNewScene() {
    if (!genDraftPreview) return;
    setSaving(true);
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
        title: genDraftPreview.title,
        location: genDraftPreview.location,
        timeOfDay: genDraftPreview.timeOfDay,
        description: genDraftPreview.description,
        cameraDirection: genDraftPreview.cameraDirection,
        dialogue: genDraftPreview.dialogue.map((d, i) => ({
          id: `dlg_${Date.now()}_${i}`,
          ...d,
        })),
        characterIds: characters
          .filter((c) =>
            genDraftPreview.dialogue.some(
              (d) => d.speaker.trim().toLowerCase() === c.name.trim().toLowerCase(),
            ),
          )
          .map((c) => c.id),
        imagePrompt: genDraftPreview.imagePrompt,
        videoPrompt: genDraftPreview.videoPrompt,
        referenceImageUrls: genRefImages.map((r) => r.url),
        mediaStatus: 'idle',
      });
      onSceneSaved(saved);
      setSelectedSceneId(saved.id);
      setDraft(null);
      setUndoStack([]);
      setRedoStack([]);
      setAiPrompt('');
      setGenDraftPreview(null);
      setGenPrompt('');
      setGenRefImages([]);
      setShowGenWorkspace(false);
      onNotify(`Approved and saved Scene "${saved.title}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save scene.', 'error');
    } finally {
      setSaving(false);
    }
  }

  function handleApplyDraftToCurrentScene() {
    if (!genDraftPreview || !selectedScene) return;
    const current = form ?? selectedScene;
    pushUndoSnapshot({ ...current });
    const mergedRefs = Array.from(
      new Set([...(current.referenceImageUrls ?? []), ...genRefImages.map((r) => r.url)]),
    ).slice(0, 6);
    setDraft({
      ...current,
      id: selectedScene.id,
      projectId: project.id,
      episodeId: selectedScene.episodeId,
      title: genDraftPreview.title,
      location: genDraftPreview.location,
      timeOfDay: genDraftPreview.timeOfDay,
      description: genDraftPreview.description,
      cameraDirection: genDraftPreview.cameraDirection,
      dialogue: genDraftPreview.dialogue.map((d, i) => ({
        id: `dlg_${Date.now()}_${i}`,
        ...d,
      })),
      imagePrompt: genDraftPreview.imagePrompt,
      videoPrompt: genDraftPreview.videoPrompt,
      referenceImageUrls: mergedRefs,
    });
    setGenDraftPreview(null);
    setShowGenWorkspace(false);
    onNotify('Applied draft to editor. Click Save Scene to persist, or Undo to revert.');
  }

  async function handleUploadSceneReference(files: FileList | null) {
    if (!files || !selectedScene || !form) return;
    setUploadingSceneRef(true);
    try {
      const existing = form.referenceImageUrls ?? [];
      const added: string[] = [];
      for (const file of Array.from(files).slice(0, Math.max(0, 6 - existing.length))) {
        const valid = isValidImageFile(file);
        if (!valid.ok) {
          onNotify(valid.error ?? 'Unsupported image file.', 'error');
          continue;
        }
        const dataBase64 = await readAndOptimizeImageFile(file);
        const uploaded = await api.uploadImage({ dataBase64, folder: 'scenes' });
        added.push(uploaded.url);
      }
      if (added.length > 0) {
        patchForm('referenceImageUrls', [...existing, ...added]);
        onNotify('Reference image added. Click Save Scene to keep changes.');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to upload reference image.', 'error');
    } finally {
      setUploadingSceneRef(false);
      if (sceneRefInputRef.current) sceneRefInputRef.current.value = '';
    }
  }

  async function handleGenerateScene() {
    openGenerateWorkspace(aiPrompt);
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
        characterIds: form.characterIds ?? selectedScene.characterIds ?? [],
        referenceImageUrls: form.referenceImageUrls ?? selectedScene.referenceImageUrls ?? [],
        imageUrl:
          form.imageUrl !== undefined
            ? form.imageUrl?.trim() || null
            : selectedScene.imageUrl,
        videoUrl:
          form.videoUrl !== undefined
            ? form.videoUrl?.trim() || null
            : selectedScene.videoUrl,
        title: form.title.trim(),
      });
      onSceneSaved(saved);
      setDraft(null);
      setUndoStack([]);
      setRedoStack([]);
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
    setRenderStatus('waiting');
    setRenderProvider(null);
    setRenderFallbackUsed(false);
    setRenderStatusText(
      type === 'image'
        ? 'Submitting keyframe render job...'
        : 'Checking available video providers...',
    );
    setRenderNotice(null);
    setMediaTab(type);
    try {
      if (type === 'video') {
        const refImg =
          form.referenceImageUrls?.[0] ||
          selectedScene.referenceImageUrls?.[0] ||
          form.imageUrl ||
          selectedScene.imageUrl;
        const startRes = await api.startVideoJob({
          name: `${form.title || selectedScene.title} Clip`,
          prompt,
          mode: refImg ? 'image-to-video' : 'text-to-video',
          style: 'Exact',
          aspectRatio: '16:9',
          durationSeconds: 5,
          resolution: '480p',
          imageUrl: refImg || undefined,
          projectId: project.id,
          episodeId: selectedScene.episodeId,
          targetType: 'scene',
          targetId: selectedScene.id,
        });

        setRenderProvider(startRes.provider);
        setRenderFallbackUsed(startRes.fallbackUsed);
        setRenderStatus(startRes.status);
        onRenderJobUpdated?.(startRes.job);

        const label = providerDisplayName(startRes.provider);
        setRenderStatusText(
          startRes.fallbackUsed
            ? `Switched automatically to ${label} (${startRes.status})...`
            : `Queued with ${label} (${startRes.status})...`,
        );
        onNotify(
          startRes.fallbackUsed
            ? `Primary provider unavailable — switched to ${label}.`
            : `Animating video clip via ${label}...`,
        );

        for (let i = 0; i < 60; i++) {
          await new Promise((r) => setTimeout(r, 3500));
          const polled = await api.pollVideoJob(startRes.jobId);
          onRenderJobUpdated?.(polled.job);
          setRenderStatus(polled.status);
          if (polled.provider) setRenderProvider(polled.provider);

          if (polled.status === 'completed' && polled.url) {
            const updated: AnimeScene = {
              ...selectedScene,
              ...form,
              projectId: project.id,
              episodeId: selectedScene.episodeId,
              title: (form.title || selectedScene.title).trim(),
              videoUrl: polled.url,
              mediaStatus: 'complete',
              mediaJobId: startRes.jobId,
              updatedAt: new Date().toISOString(),
            };
            onSceneSaved(updated);
            if (polled.mediaAsset) onMediaSaved?.(polled.mediaAsset);
            setDraft(null);
            setRenderStatusText('');
            setRenderNotice(null);
            onNotify(
              `Animated video completed via ${providerDisplayName(polled.provider ?? startRes.provider)} and saved to Media Vault.`,
            );
            return;
          }
          if (polled.status === 'failed') {
            throw new Error(polled.error || 'Video render failed.');
          }
          setRenderStatusText(
            `${providerDisplayName(polled.provider ?? startRes.provider)}: ${polled.status}...`,
          );
        }
        throw new Error('Render timed out while waiting for the video provider.');
      }

      const startRes = await api.startImageJob({
        name: `${form.title || selectedScene.title} Frame`,
        prompt,
        aspectRatio: '16:9',
        resolution: '1k',
        projectId: project.id,
        targetType: 'scene',
        targetId: selectedScene.id,
      });

      setRenderProvider('magichour');
      setRenderStatus('waiting');
      setRenderStatusText(`Queued (${startRes.status})...`);
      onNotify('Rendering anime keyframe via Magic Hour...');

      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 3500));
        const status = await api.checkMediaStatus('image', startRes.jobId, {
          projectId: project.id,
          targetType: 'scene',
          targetId: selectedScene.id,
          prompt,
        });
        const norm = normalizeLegacyRenderStatus(status.status);
        if (norm) setRenderStatus(norm);

        if (status.status === 'complete' && status.url) {
          const updated = await api.saveScene({
            ...selectedScene,
            ...form,
            projectId: project.id,
            episodeId: selectedScene.episodeId,
            title: (form.title || selectedScene.title).trim(),
            imageUrl: status.url,
            mediaStatus: 'complete',
            mediaJobId: startRes.jobId,
          });
          onSceneSaved(updated);
          setDraft(null);
          setRenderStatus('completed');
          setRenderStatusText('');
          setRenderNotice(null);
          onNotify('Keyframe image rendered and saved.');
          return;
        }
        if (status.status === 'error' || status.status === 'canceled') {
          throw new Error(status.error || 'Magic Hour render failed.');
        }
        setRenderStatusText(`Status: ${status.status}...`);
      }
      throw new Error('Render timed out. Please retry or check job status.');
    } catch (err) {
      setRenderStatus('failed');
      const code = err instanceof ApiError ? err.code : undefined;
      const attempts = err instanceof ApiError ? err.attemptedProviders : undefined;
      const message = err instanceof Error ? err.message : 'Media generation failed.';
      if (err instanceof ApiError && err.job) {
        onRenderJobUpdated?.(err.job);
      }
      setRenderNotice({ type, code, message, attempts });
      if (code === 'MAGIC_HOUR_INSUFFICIENT_CREDITS' || code === 'NO_FALLBACK_PROVIDER') {
        onNotify(message, 'error');
      } else {
        onNotify(message, 'error');
      }
    } finally {
      setRenderingType(null);
      setRenderStatusText('');
    }
  }

  async function handleUploadSceneVideo(file: File | null | undefined) {
    if (!file || !selectedScene || !form) return;
    const validation = isValidVideoFile(file);
    if (!validation.ok) {
      const msg = validation.error ?? 'Unsupported video file.';
      setRenderNotice({ type: 'video', message: msg });
      onNotify(msg, 'error');
      return;
    }

    setUploadingVideo(true);
    setRenderNotice(null);
    setMediaTab('video');
    try {
      const uploaded = await api.uploadVideo(file, 'scenes');
      const attached = await api.attachVideoSource({
        projectId: project.id,
        targetType: 'scene',
        targetId: selectedScene.id,
        title: `Scene ${selectedScene.sceneNumber}: ${form.title || selectedScene.title}`,
        prompt: (form.videoPrompt || form.description || '').trim(),
        url: uploaded.url,
        source: 'upload',
        storage: uploaded.storage,
      });
      onSceneSaved({
        ...selectedScene,
        ...form,
        projectId: project.id,
        episodeId: selectedScene.episodeId,
        title: (form.title || selectedScene.title).trim(),
        videoUrl: uploaded.url,
        mediaStatus: 'complete',
        mediaJobId: attached.job.id,
        updatedAt: new Date().toISOString(),
      });
      onRenderJobUpdated?.(attached.job);
      onMediaSaved?.(attached.mediaAsset);
      setDraft(null);
      setRenderStatus('completed');
      setRenderProvider('upload');
      setRenderFallbackUsed(false);
      onNotify('Video uploaded, attached to scene, and saved to Media Vault.');
    } catch (err) {
      setRenderStatus('failed');
      const msg = err instanceof Error ? err.message : 'Video upload failed.';
      setRenderNotice({ type: 'video', message: msg });
      onNotify(msg, 'error');
    } finally {
      setUploadingVideo(false);
      if (videoFileInputRef.current) videoFileInputRef.current.value = '';
    }
  }

  async function handleCopyPrompt(type: 'image' | 'video') {
    if (!form) return;
    const text = (
      type === 'image'
        ? form.imagePrompt || form.description
        : form.videoPrompt || form.description
    )?.trim();
    if (!text) {
      onNotify('No prompt text available to copy.', 'error');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      onNotify(`Copied ${type === 'video' ? 'video motion' : 'image'} prompt to clipboard.`);
    } catch {
      onNotify('Could not copy automatically—select the prompt field below to copy it.', 'error');
    }
  }

  async function handleAttachManualMedia(type: 'image' | 'video') {
    if (!selectedScene || !form) return;
    const url = manualMediaUrl.trim();
    if (!url || !isAllowedMediaUrlInput(url)) {
      onNotify(
        'Enter a valid https://, http://, /src/assets/, or /api/uploads/ media URL.',
        'error',
      );
      return;
    }
    setAttachingManualUrl(true);
    try {
      const updated = await api.saveScene({
        ...selectedScene,
        ...form,
        projectId: project.id,
        episodeId: selectedScene.episodeId,
        characterIds: form.characterIds ?? selectedScene.characterIds ?? [],
        title: (form.title || selectedScene.title).trim(),
        ...(type === 'image' ? { imageUrl: url } : { videoUrl: url }),
        mediaStatus: 'complete',
      });
      onSceneSaved(updated);
      setDraft(null);
      setManualMediaUrl('');
      setRenderNotice(null);
      setMediaTab(type);
      onNotify(
        type === 'image'
          ? 'Attached keyframe image URL to this scene.'
          : 'Attached video clip URL to this scene.',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to attach media URL.', 'error');
    } finally {
      setAttachingManualUrl(false);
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
                      setRenderNotice(null);
                      setRenderStatus(normalizeLegacyRenderStatus(scene.mediaStatus));
                      setRenderProvider(null);
                      setRenderFallbackUsed(false);
                      setManualMediaUrl('');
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
                      disabled={renderingType !== null || uploadingVideo}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#3B82F6] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#2563EB] disabled:opacity-60"
                    >
                      {renderingType === 'video' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Film className="h-3.5 w-3.5" />
                      )}
                      {renderingType === 'video' ? 'Animating...' : 'Animate Video'}
                    </button>

                    <input
                      ref={videoFileInputRef}
                      type="file"
                      accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
                      className="hidden"
                      onChange={(e) => void handleUploadSceneVideo(e.target.files?.[0])}
                    />
                    <button
                      type="button"
                      onClick={() => videoFileInputRef.current?.click()}
                      disabled={renderingType !== null || uploadingVideo}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.12] px-3 py-1.5 text-xs font-medium text-[#E8EAF3] transition-colors hover:bg-white/[0.06] disabled:opacity-60"
                    >
                      {uploadingVideo ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      {uploadingVideo ? 'Uploading...' : 'Upload Video'}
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

                {(renderingType || renderStatus) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] bg-[#0D101B] px-5 py-2 text-xs">
                    <div className="flex items-center gap-2">
                      {renderStatus && (
                        <RenderStatusBadge
                          status={renderStatus}
                          provider={renderProvider}
                          fallbackUsed={renderFallbackUsed}
                        />
                      )}
                      {renderStatusText && (
                        <span className="text-[#BFDBFE]">{renderStatusText}</span>
                      )}
                    </div>
                    {onOpenVideoEngine && mediaTab === 'video' && (
                      <button
                        type="button"
                        onClick={onOpenVideoEngine}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#9B8CFF] hover:text-[#C4B5FD]"
                      >
                        <Settings2 className="h-3 w-3" />
                        Video Engine
                      </button>
                    )}
                  </div>
                )}

                {renderNotice && (() => {
                  const isProviderLimit =
                    renderNotice.code === 'MAGIC_HOUR_INSUFFICIENT_CREDITS' ||
                    renderNotice.code === 'MAGIC_HOUR_NOT_CONFIGURED' ||
                    renderNotice.code === 'MAGIC_HOUR_RATE_LIMITED' ||
                    renderNotice.code === 'MAGIC_HOUR_UNAUTHORIZED' ||
                    renderNotice.code === 'NO_FALLBACK_PROVIDER' ||
                    renderNotice.code === 'ALL_PROVIDERS_FAILED';
                  const targetLabel =
                    renderNotice.type === 'video' ? 'video clip' : 'keyframe image';
                  return (
                    <div
                      role="alert"
                      className={`space-y-3 border-b px-5 py-4 text-xs ${
                        isProviderLimit
                          ? 'border-amber-500/30 bg-[#1B160D] text-amber-100'
                          : 'border-red-500/25 bg-red-500/10 text-red-200'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                          <AlertTriangle
                            className={`mt-0.5 h-4 w-4 shrink-0 ${
                              isProviderLimit ? 'text-amber-400' : 'text-red-400'
                            }`}
                          />
                          <div className="space-y-1">
                            <p className="font-semibold text-white">
                              {renderNotice.code === 'NO_FALLBACK_PROVIDER'
                                ? 'No backup video provider is currently available'
                                : renderNotice.code === 'ALL_PROVIDERS_FAILED'
                                  ? 'All configured video providers failed'
                                  : renderNotice.code === 'MAGIC_HOUR_INSUFFICIENT_CREDITS'
                                    ? `Magic Hour has insufficient credits for ${targetLabel} rendering`
                                    : renderNotice.code === 'MAGIC_HOUR_NOT_CONFIGURED'
                                      ? 'Magic Hour API key is not configured'
                                      : `${renderNotice.type === 'video' ? 'Video' : 'Image'} render did not complete`}
                            </p>
                            <p className="leading-relaxed opacity-90">
                              {renderNotice.message}
                            </p>
                            {renderNotice.attempts && renderNotice.attempts.length > 0 && (
                              <ul className="space-y-0.5 pt-1 text-[11px] text-amber-200/85">
                                {renderNotice.attempts.map((a, idx) => (
                                  <li key={`${a.provider}-${idx}`}>
                                    {a.providerName}: {a.status} — {a.message}
                                  </li>
                                ))}
                              </ul>
                            )}
                            {isProviderLimit && (
                              <p className="text-[11px] opacity-80">
                                Story generation, characters, episodes, dialogue scripting, and uploaded media continue to work independently.
                              </p>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setRenderNotice(null)}
                          className="shrink-0 font-medium underline opacity-80 hover:opacity-100"
                        >
                          Dismiss
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pl-6">
                        {renderNotice.type === 'video' && (
                          <button
                            type="button"
                            onClick={() => videoFileInputRef.current?.click()}
                            disabled={uploadingVideo}
                            className="inline-flex items-center gap-1.5 rounded-md border border-amber-400/40 bg-amber-500/15 px-2.5 py-1.5 text-[11px] font-medium text-amber-100 hover:bg-amber-500/25 disabled:opacity-50"
                          >
                            <Upload className="h-3 w-3" />
                            Upload Video File
                          </button>
                        )}
                        {renderNotice.type === 'video' && onOpenVideoEngine && (
                          <button
                            type="button"
                            onClick={onOpenVideoEngine}
                            className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.15] bg-white/[0.06] px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-white/[0.12]"
                          >
                            <Settings2 className="h-3 w-3" />
                            Open Video Engine Settings
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleCopyPrompt(renderNotice.type)}
                          className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.15] bg-white/[0.06] px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-white/[0.12]"
                        >
                          <Copy className="h-3 w-3" />
                          Copy {renderNotice.type === 'video' ? 'Motion' : 'Image'} Prompt
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRenderMedia(renderNotice.type)}
                          disabled={renderingType !== null}
                          className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.15] bg-white/[0.06] px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-white/[0.12] disabled:opacity-50"
                        >
                          <RefreshCw className="h-3 w-3" />
                          Retry Render
                        </button>
                      </div>

                      {isProviderLimit && (
                        <div className="flex flex-col gap-2 pl-6 sm:flex-row sm:items-center">
                          <input
                            type="text"
                            value={manualMediaUrl}
                            onChange={(e) => setManualMediaUrl(e.target.value)}
                            placeholder={
                              renderNotice.type === 'video'
                                ? 'Fallback: paste an animated video URL (https://...mp4)'
                                : 'Fallback: paste a keyframe image URL (https://... or /src/assets/images/...)'
                            }
                            className="min-w-0 flex-1 rounded-md border border-white/[0.14] bg-[#0B0D15] px-3 py-1.5 font-mono text-[11px] text-white placeholder-[#7D86A6] focus:border-amber-400 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => void handleAttachManualMedia(renderNotice.type)}
                            disabled={attachingManualUrl}
                            className="inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-amber-500/20 px-3 py-1.5 text-[11px] font-medium text-amber-100 ring-1 ring-inset ring-amber-400/40 hover:bg-amber-500/30 disabled:opacity-60"
                          >
                            {attachingManualUrl ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Link2 className="h-3 w-3" />
                            )}
                            Attach {renderNotice.type === 'video' ? 'Video' : 'Image'} URL
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })()}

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
                      onClick={handleUndo}
                      disabled={undoStack.length === 0}
                      title="Undo last edit"
                      aria-label="Undo"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/[0.12] text-[#E8EAF3] transition-colors hover:bg-white/[0.06] disabled:opacity-35"
                    >
                      <Undo2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={handleRedo}
                      disabled={redoStack.length === 0}
                      title="Redo edit"
                      aria-label="Redo"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/[0.12] text-[#E8EAF3] transition-colors hover:bg-white/[0.06] disabled:opacity-35"
                    >
                      <Redo2 className="h-3.5 w-3.5" />
                    </button>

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

                {/* Reference Images Strip */}
                <div className="space-y-2 border-t border-white/[0.07] pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#A8B0C8]">
                      Visual Reference Images ({(form.referenceImageUrls ?? []).length})
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={sceneRefInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                        multiple
                        className="hidden"
                        onChange={(e) => void handleUploadSceneReference(e.target.files)}
                      />
                      <button
                        type="button"
                        onClick={() => sceneRefInputRef.current?.click()}
                        disabled={uploadingSceneRef}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] px-2.5 py-1 text-[11px] font-medium text-[#E8EAF3] hover:bg-white/[0.06] disabled:opacity-60"
                      >
                        {uploadingSceneRef ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Upload className="h-3 w-3" />
                        )}
                        Add Reference
                      </button>
                      {onOpenVideoGenerator && (
                        <button
                          type="button"
                          onClick={() => {
                            const refImg =
                              form.referenceImageUrls?.[0] ||
                              selectedScene.referenceImageUrls?.[0] ||
                              form.imageUrl ||
                              selectedScene.imageUrl;
                            onOpenVideoGenerator({
                              prompt: (form.videoPrompt || form.description || '').trim(),
                              mode: refImg ? 'image-to-video' : 'text-to-video',
                              imageUrl: refImg || null,
                            });
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#3B82F6]/20 px-2.5 py-1 text-[11px] font-medium text-[#BFDBFE] ring-1 ring-inset ring-[#3B82F6]/35 hover:bg-[#3B82F6]/30"
                        >
                          <Film className="h-3 w-3" />
                          Open in AI Video
                        </button>
                      )}
                    </div>
                  </div>
                  {(form.referenceImageUrls ?? []).length > 0 ? (
                    <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
                      {(form.referenceImageUrls ?? []).map((url, idx) => (
                        <div
                          key={`${url}-${idx}`}
                          className="group relative overflow-hidden rounded-lg border border-white/[0.1] bg-[#0B0D15]"
                        >
                          <img src={url} alt={`Reference ${idx + 1}`} className="aspect-square w-full object-cover" />
                          <button
                            type="button"
                            onClick={() =>
                              patchForm(
                                'referenceImageUrls',
                                (form.referenceImageUrls ?? []).filter((_, i) => i !== idx),
                              )
                            }
                            aria-label="Remove reference image"
                            className="absolute right-1 top-1 inline-flex h-6 w-6 items-center justify-center rounded-md bg-black/75 text-white hover:bg-red-600"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-[#6F7896]">
                      Attach character or environment images to keep visuals consistent when scripting or animating.
                    </p>
                  )}
                </div>

                {/* Characters in Scene */}
                <div className="space-y-2 border-t border-white/[0.07] pt-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#A8B0C8]">
                      Characters in Scene ({(form.characterIds ?? []).length})
                    </span>
                  </div>
                  {characters.length === 0 ? (
                    <p className="text-xs text-[#6F7896]">
                      No characters created for this project yet. Add characters in the Characters tab to tag them in scenes.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {characters.map((char) => {
                        const selected = (form.characterIds ?? []).includes(char.id);
                        return (
                          <button
                            key={char.id}
                            type="button"
                            onClick={() => toggleCharacterInScene(char.id)}
                            className={`inline-flex items-center gap-2 rounded-lg border py-1 pl-1.5 pr-3 text-xs font-medium transition-colors ${
                              selected
                                ? 'border-[#7C3AED]/70 bg-[#7C3AED]/20 text-white'
                                : 'border-white/[0.1] bg-[#0B0D15] text-[#9CA3BD] hover:border-white/[0.2] hover:text-white'
                            }`}
                          >
                            <div className="h-5 w-5 shrink-0 overflow-hidden rounded-md bg-[#181B28]">
                              {char.imageUrl ? (
                                <img
                                  src={char.imageUrl}
                                  alt=""
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center text-[10px] font-semibold text-[#9B8CFF]">
                                  {char.name.slice(0, 1).toUpperCase()}
                                </div>
                              )}
                            </div>
                            <span>{char.name}</span>
                            <span className="text-[10px] opacity-70">{char.role}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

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

                {/* Magic Hour Prompts & Direct Media URL Fallbacks */}
                <div className="grid grid-cols-1 gap-4 border-t border-white/[0.07] pt-5 lg:grid-cols-2">
                  <div className="space-y-3">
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
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[#8E96B2]">
                        Keyframe Image URL (manual fallback)
                      </span>
                      <input
                        type="text"
                        value={form.imageUrl ?? ''}
                        onChange={(e) =>
                          patchForm('imageUrl', e.target.value ? e.target.value : null)
                        }
                        placeholder="https://... or /src/assets/images/..."
                        className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-1.5 font-mono text-[11px] text-[#D8DEF5] placeholder-[#6F7896] focus:border-[#3B82F6] focus:outline-none"
                      />
                    </label>
                  </div>
                  <div className="space-y-3">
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
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[#8E96B2]">
                        Animated Video URL (manual fallback)
                      </span>
                      <input
                        type="text"
                        value={form.videoUrl ?? ''}
                        onChange={(e) =>
                          patchForm('videoUrl', e.target.value ? e.target.value : null)
                        }
                        placeholder="https://...mp4"
                        className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-1.5 font-mono text-[11px] text-[#D8DEF5] placeholder-[#6F7896] focus:border-[#3B82F6] focus:outline-none"
                      />
                    </label>
                  </div>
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
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleAddScene()}
                  disabled={creatingScene}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#7C3AED] px-4 py-2 text-sm font-medium text-white hover:bg-[#6D28D9] disabled:opacity-60"
                >
                  {creatingScene ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Plus className="h-4 w-4" />
                  )}
                  {creatingScene ? 'Creating Scene...' : 'Create First Scene'}
                </button>
                {onOpenDrawingStudio && (
                  <button
                    type="button"
                    onClick={onOpenDrawingStudio}
                    className="inline-flex items-center gap-2 rounded-lg border border-white/[0.14] px-4 py-2 text-sm font-medium text-[#E8EAF3] hover:bg-white/[0.06]"
                  >
                    Open Drawing Studio
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Dedicated Generate Scene Workspace Modal (with Multi-Reference Images & Explicit Approval) */}
      {showGenWorkspace && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Generate Scene Workspace"
        >
          <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-white/[0.12] bg-[#11131C] shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Generate Scene Workspace
                </h2>
                <p className="text-xs text-[#8E96B2]">
                  Describe your exact scene in Arabic, Tunisian Arabic, French, or English and attach reference images.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowGenWorkspace(false);
                  setGenDraftPreview(null);
                }}
                aria-label="Close generate scene workspace"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#9CA3BD] hover:bg-white/[0.08] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-5 overflow-y-auto p-5">
              {/* Exact Scene Prompt Textarea */}
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[#C7CDE6]">Exact Scene Description</span>
                <textarea
                  dir="auto"
                  rows={5}
                  value={genPrompt}
                  onChange={(e) => setGenPrompt(e.target.value)}
                  placeholder="Write your exact scene instructions here — characters, actions, dialogue, setting, mood..."
                  className="w-full rounded-xl border border-white/[0.12] bg-[#0B0D15] px-4 py-3 text-sm leading-relaxed text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
                />
              </label>

              {/* Multi-Reference Image Upload & Character Picker */}
              <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#0B0D15] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-white">
                      Reference Images ({genRefImages.length} / 4)
                    </p>
                    <p className="text-[11px] text-[#8E96B2]">
                      Preserves character appearance, clothing, hairstyle, and colors. JPG, PNG, or WEBP.
                    </p>
                  </div>
                  <input
                    ref={genFileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                    multiple={genReplaceIdx === null}
                    className="hidden"
                    onChange={(e) => void handleGenWorkspaceFiles(e.target.files)}
                  />
                  <button
                    type="button"
                    disabled={genUploadingRef || genRefImages.length >= 4}
                    onClick={() => {
                      setGenReplaceIdx(null);
                      genFileInputRef.current?.click();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#3B82F6] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#2563EB] disabled:opacity-50"
                  >
                    {genUploadingRef ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    Upload Images
                  </button>
                </div>

                {genRefImages.length > 0 && (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {genRefImages.map((img, idx) => (
                      <div
                        key={`${img.url}-${idx}`}
                        className="overflow-hidden rounded-lg border border-white/[0.1] bg-[#11131C]"
                      >
                        <img
                          src={img.url}
                          alt={img.label}
                          className="aspect-square w-full object-cover"
                        />
                        <div className="flex items-center justify-between gap-1 px-2 py-1.5 text-[10px]">
                          <button
                            type="button"
                            onClick={() => {
                              setGenReplaceIdx(idx);
                              genFileInputRef.current?.click();
                            }}
                            className="text-[#93C5FD] hover:underline"
                          >
                            Replace
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setGenRefImages((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="text-red-300 hover:underline"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {characters.some((c) => c.imageUrl) && (
                  <div className="border-t border-white/[0.07] pt-3">
                    <p className="mb-2 text-[11px] font-medium text-[#9CA3BD]">
                      Quick-attach Saved Character Portraits:
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {characters
                        .filter((c) => c.imageUrl)
                        .map((c) => {
                          const alreadyAdded = genRefImages.some((r) => r.url === c.imageUrl);
                          return (
                            <button
                              key={c.id}
                              type="button"
                              disabled={alreadyAdded || genRefImages.length >= 4}
                              onClick={() =>
                                setGenRefImages((prev) =>
                                  [...prev, { url: c.imageUrl!, label: c.name }].slice(0, 4),
                                )
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#11131C] py-1 pl-1 pr-2.5 text-[11px] text-white hover:border-[#7C3AED] disabled:opacity-45"
                            >
                              <img
                                src={c.imageUrl!}
                                alt=""
                                className="h-5 w-5 rounded object-cover"
                              />
                              <span>{c.name}</span>
                            </button>
                          );
                        })}
                    </div>
                  </div>
                )}
              </div>

              {/* Exact Mode Option */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#E8EAF3]">
                  <input
                    type="checkbox"
                    checked={genExactMode}
                    onChange={(e) => setGenExactMode(e.target.checked)}
                    className="h-4 w-4 accent-[#7C3AED]"
                  />
                  Exact Mode (follow my exact instructions without adding unrequested events)
                </label>

                <button
                  type="button"
                  onClick={() => void handleGenerateSceneDraft()}
                  disabled={generatingScene}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-medium text-white hover:bg-[#6D28D9] disabled:opacity-60"
                >
                  {generatingScene ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  {generatingScene ? 'Generating Draft...' : 'Generate Draft'}
                </button>
              </div>

              {/* Explicit Approval Preview Panel */}
              {genDraftPreview && (
                <div className="space-y-4 rounded-xl border border-[#7C3AED]/45 bg-[#151326] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-mono text-[10px] uppercase tracking-wider text-[#C4B5FD]">
                        Review Before Saving
                      </p>
                      <h3 className="font-display text-base font-semibold text-white">
                        {genDraftPreview.title}
                      </h3>
                      <p className="text-xs text-[#A8B0C8]">
                        {genDraftPreview.location} · {genDraftPreview.timeOfDay}
                      </p>
                    </div>
                  </div>

                  <p dir="auto" className="text-xs leading-relaxed text-[#E8EAF3]">
                    {genDraftPreview.description}
                  </p>

                  {genDraftPreview.dialogue.length > 0 && (
                    <div className="space-y-1.5 rounded-lg border border-white/[0.08] bg-[#0B0D15] p-3 text-xs">
                      {genDraftPreview.dialogue.map((d, i) => (
                        <p key={i} dir="auto" className="text-[#CBD5E1]">
                          <span className="font-semibold text-[#C4B5FD]">{d.speaker}</span>
                          {d.direction ? ` (${d.direction})` : ''}: &ldquo;{d.line}&rdquo;
                        </p>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleApproveSaveNewScene()}
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-medium text-white hover:bg-[#6D28D9] disabled:opacity-60"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Approve &amp; Save as New Scene
                    </button>
                    {selectedScene && (
                      <button
                        type="button"
                        onClick={handleApplyDraftToCurrentScene}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#3B82F6]/45 bg-[#3B82F6]/15 px-3.5 py-2 text-xs font-medium text-[#BFDBFE] hover:bg-[#3B82F6]/25"
                      >
                        Apply to Current Draft
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setGenDraftPreview(null)}
                      className="rounded-lg border border-white/[0.12] px-3 py-2 text-xs text-[#9CA3BD] hover:text-white"
                    >
                      Discard
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
