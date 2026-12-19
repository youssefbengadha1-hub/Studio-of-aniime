import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  ImagePlus,
  Loader2,
  Maximize2,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { AnimeCharacter, AnimeProject, MediaAsset, VideoRenderJob } from '../types';
import {
  ApiError,
  api,
  isAllowedMediaUrlInput,
  isValidImageFile,
  readAndOptimizeImageFile,
  triggerAssetDownload,
} from '../lib/api';
import { MediaFrame } from './MediaFrame';
import { VideoActionPanel } from './VideoActionPanel';
import type { PreviewItem } from './PreviewModal';

interface CharactersViewProps {
  project: AnimeProject;
  characters: AnimeCharacter[];
  onCharacterSaved: (character: AnimeCharacter) => void;
  onCharacterDeleted: (id: string) => void;
  onMediaSaved?: (asset: MediaAsset) => void;
  onRenderJobUpdated?: (job: VideoRenderJob) => void;
  onOpenVideoEngine?: () => void;
  onPreview: (item: PreviewItem) => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

interface NewCharacterFormState {
  name: string;
  role: string;
  age: string;
  gender: string;
  personality: string;
  appearance: string;
  description: string;
}

const EMPTY_NEW_CHAR: NewCharacterFormState = {
  name: '',
  role: 'Supporting',
  age: '',
  gender: '',
  personality: '',
  appearance: '',
  description: '',
};

export function CharactersView({
  project,
  characters,
  onCharacterSaved,
  onCharacterDeleted,
  onMediaSaved,
  onRenderJobUpdated,
  onOpenVideoEngine,
  onPreview,
  onNotify,
}: CharactersViewProps) {
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(characters[0]?.id ?? null);
  const [aiPrompt, setAiPrompt] = useState('');
  const [generatingChar, setGeneratingChar] = useState(false);
  const [generatingImageId, setGeneratingImageId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [portraitNotice, setPortraitNotice] = useState<{
    code?: string;
    message: string;
  } | null>(null);
  const [uploadingEditImage, setUploadingEditImage] = useState(false);

  // Add Character Modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [newForm, setNewForm] = useState<NewCharacterFormState>(EMPTY_NEW_CHAR);
  const [newImageFile, setNewImageFile] = useState<File | null>(null);
  const [newImagePreview, setNewImagePreview] = useState<string | null>(null);
  const [newImageError, setNewImageError] = useState<string | null>(null);
  const [creatingChar, setCreatingChar] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const modalFileInputRef = useRef<HTMLInputElement | null>(null);
  const editFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setSelectedId(null);
    setDraft(null);
    setConfirmDeleteId(null);
    setPortraitNotice(null);
    setShowAddModal(false);
    setNewForm(EMPTY_NEW_CHAR);
    setNewImageFile(null);
    setNewImagePreview(null);
    setNewImageError(null);
  }, [project.id]);

  const selected = useMemo(
    () => characters.find((c) => c.id === selectedId) ?? characters[0] ?? null,
    [characters, selectedId],
  );

  const [draft, setDraft] = useState<Partial<AnimeCharacter> | null>(null);

  const activeForm = draft && draft.id === selected?.id ? draft : selected;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return characters.filter(
      (c) =>
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.role.toLowerCase().includes(q) ||
        c.personality.toLowerCase().includes(q),
    );
  }, [characters, search]);

  function selectCharacter(c: AnimeCharacter) {
    setSelectedId(c.id);
    setDraft(null);
    setPortraitNotice(null);
  }

  function updateField<K extends keyof AnimeCharacter>(key: K, value: AnimeCharacter[K]) {
    if (!selected) return;
    setDraft({
      ...(activeForm ?? selected),
      id: selected.id,
      projectId: project.id,
      [key]: value,
    });
  }

  async function handleSaveDraft(e: React.FormEvent) {
    e.preventDefault();
    if (!activeForm || !activeForm.name?.trim()) {
      onNotify('Character name is required.', 'error');
      return;
    }
    const imageUrl = activeForm.imageUrl?.trim() ? activeForm.imageUrl.trim() : null;
    if (imageUrl && !isAllowedMediaUrlInput(imageUrl)) {
      onNotify(
        'Portrait Image URL must start with https://, http://, /src/assets/, or /api/uploads/.',
        'error',
      );
      return;
    }
    setSaving(true);
    try {
      const saved = await api.saveCharacter({
        ...activeForm,
        projectId: project.id,
        name: activeForm.name.trim(),
        gender: (activeForm.gender ?? '').trim(),
        imageUrl,
      });
      onCharacterSaved(saved);
      setDraft(null);
      onNotify(`Saved ${saved.name}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Save failed.', 'error');
    } finally {
      setSaving(false);
    }
  }

  function openAddModal() {
    setNewForm(EMPTY_NEW_CHAR);
    setNewImageFile(null);
    setNewImagePreview(null);
    setNewImageError(null);
    setShowAddModal(true);
  }

  function closeAddModal() {
    if (creatingChar) return;
    setShowAddModal(false);
    setNewImageError(null);
  }

  function handleSelectNewImage(file: File | null | undefined) {
    if (!file) return;
    const validation = isValidImageFile(file);
    if (!validation.ok) {
      setNewImageError(validation.error ?? 'Invalid image file.');
      return;
    }
    setNewImageError(null);
    setNewImageFile(file);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setNewImagePreview(reader.result);
      }
    };
    reader.onerror = () => {
      setNewImageError('Could not preview the selected image. Please try another file.');
    };
    reader.readAsDataURL(file);
  }

  async function recordCharacterMedia(
    character: AnimeCharacter,
    url: string,
    storage: 'blob' | 'local',
  ) {
    try {
      const asset = await api.saveMediaAsset({
        projectId: project.id,
        episodeId: null,
        title: `${character.name} Portrait`,
        targetType: 'character',
        targetId: character.id,
        mediaType: 'image',
        prompt: character.appearance || character.imagePrompt || `Uploaded portrait for ${character.name}`,
        provider: 'manual',
        url,
        storage,
      });
      onMediaSaved?.(asset);
    } catch {
      // Non-fatal: character image is already saved directly on the character record
    }
  }

  async function handleCreateCharacterSubmit(e: React.FormEvent) {
    e.preventDefault();
    const name = newForm.name.trim();
    if (!name) {
      setNewImageError('Character name is required.');
      return;
    }
    setCreatingChar(true);
    setNewImageError(null);
    try {
      let uploadedUrl: string | null = null;
      let uploadedStorage: 'blob' | 'local' | null = null;
      if (newImageFile) {
        const optimizedDataUrl = await readAndOptimizeImageFile(newImageFile);
        const uploaded = await api.uploadImage({
          dataBase64: optimizedDataUrl,
          folder: 'characters',
        });
        uploadedUrl = uploaded.url;
        uploadedStorage = uploaded.storage;
      }

      const created = await api.saveCharacter({
        projectId: project.id,
        name,
        role: newForm.role.trim() || 'Supporting',
        age: newForm.age.trim(),
        gender: newForm.gender.trim(),
        personality: newForm.personality.trim(),
        appearance: newForm.appearance.trim(),
        backstory: newForm.description.trim(),
        abilities: '',
        voiceNotes: '',
        imagePrompt:
          newForm.appearance.trim() ||
          `Anime character portrait of ${name}, ${project.stylePreset}, studio rim lighting.`,
        imageUrl: uploadedUrl,
        imageSource: uploadedStorage,
      });

      if (uploadedUrl && uploadedStorage) {
        await recordCharacterMedia(created, uploadedUrl, uploadedStorage);
      }

      onCharacterSaved(created);
      setSelectedId(created.id);
      setDraft(null);
      setShowAddModal(false);
      setNewForm(EMPTY_NEW_CHAR);
      setNewImageFile(null);
      setNewImagePreview(null);
      onNotify(
        uploadedUrl
          ? `Added ${created.name} with uploaded portrait.`
          : `Added ${created.name} to the character library.`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save character.';
      setNewImageError(msg);
      onNotify(msg, 'error');
    } finally {
      setCreatingChar(false);
    }
  }

  async function handleReplaceExistingImage(file: File | null | undefined) {
    if (!file || !selected) return;
    const validation = isValidImageFile(file);
    if (!validation.ok) {
      const msg = validation.error ?? 'Unsupported image file.';
      setPortraitNotice({ message: msg });
      onNotify(msg, 'error');
      return;
    }

    setUploadingEditImage(true);
    setPortraitNotice(null);
    try {
      const optimizedDataUrl = await readAndOptimizeImageFile(file);
      const uploaded = await api.uploadImage({
        dataBase64: optimizedDataUrl,
        folder: 'characters',
      });

      const currentValues = activeForm?.id === selected.id ? activeForm : selected;
      const saved = await api.saveCharacter({
        ...selected,
        ...currentValues,
        projectId: project.id,
        name: (currentValues.name || selected.name).trim(),
        gender: (currentValues.gender ?? selected.gender ?? '').trim(),
        imageUrl: uploaded.url,
        imageSource: uploaded.storage,
      });

      await recordCharacterMedia(saved, uploaded.url, uploaded.storage);
      onCharacterSaved(saved);
      setDraft(null);
      onNotify(`Updated portrait for ${saved.name}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Image upload failed.';
      setPortraitNotice({ message: msg });
      onNotify(msg, 'error');
    } finally {
      setUploadingEditImage(false);
      if (editFileInputRef.current) {
        editFileInputRef.current.value = '';
      }
    }
  }

  async function handleGenerateCharacter() {
    if (aiPrompt.trim().length < 3) {
      onNotify('Describe the character archetype or role first.', 'error');
      return;
    }
    setGeneratingChar(true);
    try {
      const generated = await api.generateCharacter({
        projectTitle: project.title,
        genre: project.genre,
        stylePreset: project.stylePreset,
        worldSetting: project.worldSetting,
        prompt: aiPrompt.trim(),
        existingNames: characters.map((c) => c.name),
      });
      const saved = await api.saveCharacter({
        projectId: project.id,
        ...generated,
        imageUrl: null,
        imageSource: null,
      });
      onCharacterSaved(saved);
      setSelectedId(saved.id);
      setDraft(null);
      setAiPrompt('');
      onNotify(`Generated character "${saved.name}" with Gemini AI.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Character generation failed.', 'error');
    } finally {
      setGeneratingChar(false);
    }
  }

  async function handleGeneratePortrait(target: AnimeCharacter) {
    const prompt =
      (activeForm?.id === target.id ? activeForm.imagePrompt : target.imagePrompt)?.trim() ||
      `${target.name}, ${target.appearance}, ${project.stylePreset}`;
    if (prompt.length < 6) {
      onNotify('Add appearance details or an image prompt before rendering.', 'error');
      return;
    }
    setGeneratingImageId(target.id);
    setPortraitNotice(null);
    try {
      const job = await api.startImageJob({
        name: `${target.name} Portrait`,
        prompt,
        aspectRatio: '3:4',
        resolution: '1k',
        projectId: project.id,
        targetType: 'character',
        targetId: target.id,
      });
      onNotify(`Queued portrait render for ${target.name} via Magic Hour.`);
      for (let i = 0; i < 30; i++) {
        await new Promise((r) => setTimeout(r, 3000));
        const status = await api.checkMediaStatus('image', job.jobId, {
          projectId: project.id,
          targetType: 'character',
          targetId: target.id,
          prompt,
        });
        if (status.status === 'complete' && status.url) {
          const updated = await api.saveCharacter({
            ...target,
            ...(activeForm?.id === target.id ? activeForm : {}),
            projectId: project.id,
            name: (activeForm?.id === target.id ? activeForm.name : target.name) || target.name,
            imageUrl: status.url,
            imageSource: 'magichour',
          });
          onCharacterSaved(updated);
          setDraft(null);
          onNotify(`Portrait ready for ${target.name}.`);
          return;
        }
        if (status.status === 'error' || status.status === 'canceled') {
          throw new Error(status.error || 'Magic Hour portrait render failed.');
        }
      }
      throw new Error('Portrait render timed out.');
    } catch (err) {
      const code = err instanceof ApiError ? err.code : undefined;
      const message = err instanceof Error ? err.message : 'Portrait generation failed.';
      setPortraitNotice({ code, message });
      onNotify(
        code === 'MAGIC_HOUR_INSUFFICIENT_CREDITS'
          ? 'Magic Hour is connected, but has insufficient credits to render this portrait. Add credits or paste a Portrait Image URL below.'
          : message,
        'error',
      );
    } finally {
      setGeneratingImageId(null);
    }
  }

  async function handleDelete(id: string) {
    try {
      await api.deleteCharacter(id);
      onCharacterDeleted(id);
      setConfirmDeleteId(null);
      if (selectedId === id) {
        const next = characters.find((c) => c.id !== id) ?? null;
        setSelectedId(next?.id ?? null);
        setDraft(null);
      }
      onNotify('Character deleted.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  }

  return (
    <div className="space-y-6">
      {/* AI Character Creation Bar */}
      <section className="rounded-xl border border-white/[0.08] bg-[#11131C] p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="min-w-0 flex-1">
            <label className="sr-only" htmlFor="char-ai-prompt">
              Character prompt for Gemini AI
            </label>
            <input
              id="char-ai-prompt"
              type="text"
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleGenerateCharacter();
                }
              }}
              placeholder="Describe a character to generate (e.g. 'Quiet train conductor who remembers vanished passengers and carries a brass stopwatch')"
              className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-4 py-2.5 text-sm text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
            />
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={handleGenerateCharacter}
              disabled={generatingChar}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#7C3AED] px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-[#6D28D9] disabled:opacity-60"
            >
              {generatingChar ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {generatingChar ? 'Generating...' : 'Generate Character'}
            </button>
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#3B82F6] px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-[#2563EB]"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Character
            </button>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Character Roster */}
        <section className="space-y-4 lg:col-span-5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6F7896]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter cast by name or role..."
              className="w-full rounded-lg border border-white/[0.09] bg-[#11131C] py-2 pl-9 pr-3 text-sm text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
            />
          </div>

          {filtered.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/[0.12] bg-[#11131C]/50 p-8 text-center">
              <p className="font-display text-sm font-semibold text-white">
                No characters yet
              </p>
              <p className="mt-1 text-xs text-[#8E96B2]">
                Upload a character image from your device or generate one with Gemini AI.
              </p>
              <button
                type="button"
                onClick={openAddModal}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#3B82F6] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#2563EB]"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Character
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
              {filtered.map((char) => {
                const active = selected?.id === char.id;
                return (
                  <button
                    key={char.id}
                    type="button"
                    onClick={() => selectCharacter(char)}
                    className={`flex items-center gap-4 rounded-xl border p-3 text-left transition-colors ${
                      active
                        ? 'border-[#7C3AED]/60 bg-[#171929]'
                        : 'border-white/[0.08] bg-[#11131C] hover:border-white/[0.16]'
                    }`}
                  >
                    <div className="h-20 w-16 shrink-0 overflow-hidden rounded-lg">
                      <MediaFrame
                        src={char.imageUrl}
                        alt={char.name}
                        aspectClass="h-full w-full"
                        label="Portrait"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate font-display text-sm font-semibold text-white">
                        {char.name}
                      </h3>
                      <p className="mt-0.5 text-xs text-[#9B8CFF]">
                        {char.role}
                        {char.age ? ` · Age ${char.age}` : ''}
                        {char.gender ? ` · ${char.gender}` : ''}
                      </p>
                      <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[#8E96B2]">
                        {char.personality || char.backstory || 'Add personality and backstory details.'}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Character Detail Editor */}
        <section className="space-y-5 lg:col-span-7">
          {selected && activeForm ? (
            <>
              <form
                onSubmit={handleSaveDraft}
                className="space-y-5 rounded-xl border border-white/[0.08] bg-[#11131C] p-6"
              >
              <div className="flex flex-col gap-5 sm:flex-row">
                <div className="w-full shrink-0 space-y-2.5 sm:w-44">
                  <div className="relative overflow-hidden rounded-lg border border-white/[0.08]">
                    <MediaFrame
                      src={selected.imageUrl}
                      alt={selected.name}
                      aspectClass="aspect-[3/4]"
                    />
                    {selected.imageUrl && (
                      <div className="absolute right-2 top-2 flex gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onPreview({
                              title: selected.name,
                              subtitle: `${selected.role} · ${project.title}`,
                              prompt: selected.imagePrompt,
                              url: selected.imageUrl!,
                              type: 'image',
                            })
                          }
                          aria-label="Preview character portrait"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-black/60 text-white hover:bg-black/80"
                        >
                          <Maximize2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            triggerAssetDownload(
                              selected.imageUrl!,
                              `${selected.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.jpg`,
                            )
                          }
                          aria-label="Download character portrait"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-black/60 text-white hover:bg-black/80"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                  <input
                    ref={editFileInputRef}
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={(e) => void handleReplaceExistingImage(e.target.files?.[0])}
                  />
                  <button
                    type="button"
                    onClick={() => editFileInputRef.current?.click()}
                    disabled={uploadingEditImage}
                    className="inline-flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#7C3AED] px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-[#6D28D9] disabled:opacity-60"
                  >
                    {uploadingEditImage ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    {uploadingEditImage
                      ? 'Uploading...'
                      : selected.imageUrl
                        ? 'Replace Image'
                        : 'Upload Image'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleGeneratePortrait(selected)}
                    disabled={generatingImageId === selected.id}
                    className="inline-flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#3B82F6]/40 bg-[#3B82F6]/15 px-3 py-2 text-xs font-medium text-[#BFDBFE] transition-colors hover:bg-[#3B82F6]/25 disabled:opacity-60"
                  >
                    {generatingImageId === selected.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    {generatingImageId === selected.id ? 'Rendering...' : 'Render Portrait'}
                  </button>
                </div>

                <div className="min-w-0 flex-1 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-display text-lg font-semibold text-white">
                      Character Sheet
                    </h2>
                    <div className="flex items-center gap-2">
                      {confirmDeleteId === selected.id ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleDelete(selected.id)}
                            className="whitespace-nowrap rounded-md bg-red-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-red-500"
                          >
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="whitespace-nowrap rounded-md px-2 py-1.5 text-xs text-[#9CA3BD] hover:text-white"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(selected.id)}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.08] px-2.5 py-1.5 text-xs text-[#9CA3BD] hover:border-red-500/40 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </button>
                      )}
                      <button
                        type="submit"
                        disabled={saving}
                        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#7C3AED] px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#6D28D9] disabled:opacity-60"
                      >
                        {saving ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Save className="h-3.5 w-3.5" />
                        )}
                        Save
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                    <label className="block space-y-1 sm:col-span-6">
                      <span className="text-xs text-[#8E96B2]">Name</span>
                      <input
                        type="text"
                        value={activeForm.name ?? ''}
                        onChange={(e) => updateField('name', e.target.value)}
                        className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
                      />
                    </label>
                    <label className="block space-y-1 sm:col-span-2">
                      <span className="text-xs text-[#8E96B2]">Age</span>
                      <input
                        type="text"
                        value={activeForm.age ?? ''}
                        onChange={(e) => updateField('age', e.target.value)}
                        className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
                      />
                    </label>
                    <label className="block space-y-1 sm:col-span-4">
                      <span className="text-xs text-[#8E96B2]">Gender</span>
                      <input
                        type="text"
                        list="gender-options"
                        value={activeForm.gender ?? ''}
                        onChange={(e) => updateField('gender', e.target.value)}
                        placeholder="e.g. Female, Male..."
                        className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
                      />
                    </label>
                  </div>

                  <label className="block space-y-1">
                    <span className="text-xs text-[#8E96B2]">Role</span>
                    <input
                      type="text"
                      list="role-options"
                      value={activeForm.role ?? ''}
                      onChange={(e) => updateField('role', e.target.value)}
                      className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs text-[#8E96B2]">Personality</span>
                    <textarea
                      rows={2}
                      value={activeForm.personality ?? ''}
                      onChange={(e) => updateField('personality', e.target.value)}
                      className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
                    />
                  </label>
                </div>
              </div>

              <div className="space-y-4 border-t border-white/[0.07] pt-4">
                <label className="block space-y-1">
                  <span className="text-xs text-[#8E96B2]">Appearance</span>
                  <textarea
                    rows={2}
                    value={activeForm.appearance ?? ''}
                    onChange={(e) => updateField('appearance', e.target.value)}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs text-[#8E96B2]">Description / Backstory</span>
                  <textarea
                    rows={3}
                    value={activeForm.backstory ?? ''}
                    onChange={(e) => updateField('backstory', e.target.value)}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
                  />
                </label>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="block space-y-1">
                    <span className="text-xs text-[#8E96B2]">Abilities / Signature Trait</span>
                    <textarea
                      rows={2}
                      value={activeForm.abilities ?? ''}
                      onChange={(e) => updateField('abilities', e.target.value)}
                      className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs text-[#8E96B2]">Voice Direction</span>
                    <textarea
                      rows={2}
                      value={activeForm.voiceNotes ?? ''}
                      onChange={(e) => updateField('voiceNotes', e.target.value)}
                      className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
                    />
                  </label>
                </div>

                {portraitNotice && (
                  <div
                    role="alert"
                    className={`flex items-start justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-xs ${
                      portraitNotice.code === 'MAGIC_HOUR_INSUFFICIENT_CREDITS' ||
                      portraitNotice.code === 'MAGIC_HOUR_NOT_CONFIGURED'
                        ? 'border-amber-500/30 bg-[#1B160D] text-amber-100'
                        : 'border-red-500/25 bg-red-500/10 text-red-200'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <AlertTriangle
                        className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                          portraitNotice.code === 'MAGIC_HOUR_INSUFFICIENT_CREDITS' ||
                          portraitNotice.code === 'MAGIC_HOUR_NOT_CONFIGURED'
                            ? 'text-amber-400'
                            : 'text-red-400'
                        }`}
                      />
                      <span>
                        {portraitNotice.message} You can still paste a portrait image URL in the field below and click Save.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPortraitNotice(null)}
                      className="shrink-0 font-medium underline opacity-80 hover:opacity-100"
                    >
                      Dismiss
                    </button>
                  </div>
                )}

                <label className="block space-y-1">
                  <span className="text-xs text-[#8E96B2]">Portrait Image URL (optional)</span>
                  <input
                    type="text"
                    value={activeForm.imageUrl ?? ''}
                    onChange={(e) =>
                      updateField('imageUrl', e.target.value ? e.target.value : null)
                    }
                    placeholder="https://... or /src/assets/images/..."
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 font-mono text-xs text-[#D8DEF5] placeholder-[#6F7896] focus:border-[#3B82F6] focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs text-[#8E96B2]">Magic Hour Portrait Prompt</span>
                  <textarea
                    rows={2}
                    value={activeForm.imagePrompt ?? ''}
                    onChange={(e) => updateField('imagePrompt', e.target.value)}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 font-mono text-xs leading-relaxed text-[#D8DEF5] focus:border-[#3B82F6] focus:outline-none"
                  />
                </label>
              </div>
              </form>

              <VideoActionPanel
                key={`char-video-${selected.id}`}
                projectId={project.id}
                targetType="character"
                targetId={selected.id}
                targetTitle={`${selected.name} Motion Clip`}
                prompt={
                  (
                    activeForm.imagePrompt ||
                    `${selected.name}, ${selected.appearance || selected.personality}, ${project.stylePreset}, expressive anime character motion, smooth camera drift`
                  ).trim()
                }
                posterUrl={selected.imageUrl}
                videoUrl={selected.videoUrl}
                imageRefUrl={selected.imageUrl}
                heading="Character Motion Clip"
                description="Animate this character with automatic provider fallback, upload an MP4/WebM/MOV clip, or attach a video URL."
                uploadFolder="characters"
                onVideoAttached={(url, job, mediaAsset) => {
                  onCharacterSaved({
                    ...selected,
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
            </>
          ) : (
            <div className="flex h-full min-h-[280px] flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.12] bg-[#11131C]/50 p-10 text-center">
              <p className="font-display text-base font-semibold text-white">
                Select or generate a character
              </p>
              <p className="mt-1.5 max-w-sm text-sm text-[#8E96B2]">
                Upload a character image from your device or generate one with Gemini AI descriptions.
              </p>
              <button
                type="button"
                onClick={openAddModal}
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#3B82F6] px-4 py-2 text-xs font-medium text-white hover:bg-[#2563EB]"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Character
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Shared Datalists */}
      <datalist id="gender-options">
        <option value="Female" />
        <option value="Male" />
        <option value="Non-Binary" />
        <option value="Other" />
        <option value="Unknown" />
      </datalist>
      <datalist id="role-options">
        <option value="Protagonist" />
        <option value="Deuteragonist" />
        <option value="Antagonist" />
        <option value="Supporting" />
        <option value="Mentor" />
      </datalist>

      {/* Add Character Modal (Mobile & Desktop Friendly) */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-character-title"
          onClick={closeAddModal}
        >
          <div
            className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/[0.12] bg-[#11131C] p-5 shadow-2xl sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-white/[0.08] pb-4">
              <div>
                <h2
                  id="add-character-title"
                  className="font-display text-lg font-semibold text-white"
                >
                  Add Character
                </h2>
                <p className="mt-0.5 text-xs text-[#8E96B2]">
                  Upload a portrait from your phone or computer (JPG, PNG, WEBP) and save to{' '}
                  <span className="text-[#C7CDE6]">{project.title}</span>.
                </p>
              </div>
              <button
                type="button"
                onClick={closeAddModal}
                disabled={creatingChar}
                aria-label="Close modal"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#8E96B2] hover:bg-white/[0.08] hover:text-white disabled:opacity-40"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateCharacterSubmit} className="mt-5 space-y-5">
              {/* Image Upload & Live Preview */}
              <div className="flex flex-col gap-4 sm:flex-row">
                <div className="w-full shrink-0 sm:w-44">
                  <input
                    ref={modalFileInputRef}
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={(e) => {
                      handleSelectNewImage(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragActive(true);
                    }}
                    onDragLeave={() => setDragActive(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragActive(false);
                      handleSelectNewImage(e.dataTransfer.files?.[0]);
                    }}
                    onClick={() => modalFileInputRef.current?.click()}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        modalFileInputRef.current?.click();
                      }
                    }}
                    className={`relative flex aspect-[3/4] w-full cursor-pointer flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed text-center transition-colors ${
                      dragActive
                        ? 'border-[#7C3AED] bg-[#7C3AED]/15'
                        : 'border-white/[0.18] bg-[#0B0D15] hover:border-[#7C3AED]/70'
                    }`}
                  >
                    {newImagePreview ? (
                      <img
                        src={newImagePreview}
                        alt="Character preview"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="space-y-2 p-4">
                        <ImagePlus className="mx-auto h-7 w-7 text-[#9B8CFF]" />
                        <p className="text-xs font-medium text-white">Tap to Upload Portrait</p>
                        <p className="text-[11px] leading-snug text-[#7D86A6]">
                          JPG, JPEG, PNG, or WEBP
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      onClick={() => modalFileInputRef.current?.click()}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/[0.12] px-2.5 py-2 text-xs font-medium text-[#E8EAF3] hover:bg-white/[0.06]"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {newImagePreview ? 'Change' : 'Choose File'}
                    </button>
                    {newImagePreview && (
                      <button
                        type="button"
                        onClick={() => {
                          setNewImageFile(null);
                          setNewImagePreview(null);
                          setNewImageError(null);
                        }}
                        className="rounded-lg border border-white/[0.12] px-2.5 py-2 text-xs text-[#9CA3BD] hover:border-red-500/40 hover:text-red-300"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>

                {/* Core Fields */}
                <div className="min-w-0 flex-1 space-y-3.5">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-[#C7CDE6]">
                      Character Name <span className="text-red-400">*</span>
                    </span>
                    <input
                      type="text"
                      required
                      value={newForm.name}
                      onChange={(e) => setNewForm({ ...newForm, name: e.target.value })}
                      placeholder="e.g. Akira Hoshino"
                      className="w-full rounded-lg border border-white/[0.12] bg-[#0B0D15] px-3 py-2 text-sm text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-[#C7CDE6]">Age</span>
                      <input
                        type="text"
                        value={newForm.age}
                        onChange={(e) => setNewForm({ ...newForm, age: e.target.value })}
                        placeholder="e.g. 17"
                        className="w-full rounded-lg border border-white/[0.12] bg-[#0B0D15] px-3 py-2 text-sm text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-[#C7CDE6]">Gender</span>
                      <input
                        type="text"
                        list="gender-options"
                        value={newForm.gender}
                        onChange={(e) => setNewForm({ ...newForm, gender: e.target.value })}
                        placeholder="e.g. Female"
                        className="w-full rounded-lg border border-white/[0.12] bg-[#0B0D15] px-3 py-2 text-sm text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
                      />
                    </label>
                  </div>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-[#C7CDE6]">Role</span>
                    <input
                      type="text"
                      list="role-options"
                      value={newForm.role}
                      onChange={(e) => setNewForm({ ...newForm, role: e.target.value })}
                      placeholder="Protagonist, Supporting, Antagonist..."
                      className="w-full rounded-lg border border-white/[0.12] bg-[#0B0D15] px-3 py-2 text-sm text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-[#C7CDE6]">Personality</span>
                    <textarea
                      rows={2}
                      value={newForm.personality}
                      onChange={(e) => setNewForm({ ...newForm, personality: e.target.value })}
                      placeholder="Traits, temperament, habits..."
                      className="w-full rounded-lg border border-white/[0.12] bg-[#0B0D15] px-3 py-2 text-sm text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
                    />
                  </label>
                </div>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#C7CDE6]">Appearance</span>
                <textarea
                  rows={2}
                  value={newForm.appearance}
                  onChange={(e) => setNewForm({ ...newForm, appearance: e.target.value })}
                  placeholder="Hair, eyes, outfit, distinguishing features..."
                  className="w-full rounded-lg border border-white/[0.12] bg-[#0B0D15] px-3 py-2 text-sm text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#C7CDE6]">Description / Backstory</span>
                <textarea
                  rows={3}
                  value={newForm.description}
                  onChange={(e) => setNewForm({ ...newForm, description: e.target.value })}
                  placeholder="Character history, motivation, and role in the story..."
                  className="w-full rounded-lg border border-white/[0.12] bg-[#0B0D15] px-3 py-2 text-sm text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
                />
              </label>

              {newImageError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200"
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                  <span>{newImageError}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-white/[0.08] pt-4">
                <button
                  type="button"
                  onClick={closeAddModal}
                  disabled={creatingChar}
                  className="rounded-lg border border-white/[0.12] px-4 py-2 text-xs font-medium text-[#C7CDE6] hover:bg-white/[0.06] disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingChar}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#7C3AED] px-5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#6D28D9] disabled:opacity-60"
                >
                  {creatingChar ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  {creatingChar ? 'Uploading & Saving...' : 'Save Character'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
