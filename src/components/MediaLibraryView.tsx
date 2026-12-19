import { useMemo, useRef, useState } from 'react';
import {
  Download,
  Loader2,
  Maximize2,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AnimeCharacter,
  AnimeEpisode,
  AnimeProject,
  AnimeScene,
  MediaAsset,
} from '../types';
import {
  api,
  isAllowedMediaUrlInput,
  isValidImageFile,
  isValidVideoFile,
  readAndOptimizeImageFile,
  triggerAssetDownload,
} from '../lib/api';
import { MediaFrame } from './MediaFrame';
import { providerDisplayName } from './RenderStatusBadge';
import type { PreviewItem } from './PreviewModal';

interface MediaLibraryViewProps {
  project: AnimeProject;
  episodes: AnimeEpisode[];
  characters: AnimeCharacter[];
  scenes: AnimeScene[];
  mediaAssets: MediaAsset[];
  onMediaSaved: (asset: MediaAsset) => void;
  onMediaDeleted: (id: string) => void;
  onPreview: (item: PreviewItem) => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

interface GalleryEntry {
  id: string;
  managedAsset?: MediaAsset;
  episodeId: string | null;
  title: string;
  subtitle: string;
  prompt: string;
  url: string;
  type: 'image' | 'video';
}

export function MediaLibraryView({
  project,
  episodes,
  characters,
  scenes,
  mediaAssets,
  onMediaSaved,
  onMediaDeleted,
  onPreview,
  onNotify,
}: MediaLibraryViewProps) {
  const [filter, setFilter] = useState<'all' | 'image' | 'video'>('all');
  const [episodeFilter, setEpisodeFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);
  const [addMode, setAddMode] = useState<'url' | 'upload'>('upload');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newType, setNewType] = useState<'image' | 'video'>('image');
  const [newEpisodeId, setNewEpisodeId] = useState<string>('');
  const [newPrompt, setNewPrompt] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const orderedEpisodes = useMemo(
    () => [...episodes].sort((a, b) => a.episodeNumber - b.episodeNumber),
    [episodes],
  );

  const episodeLabel = (episodeId: string | null) => {
    if (!episodeId) return 'Series / General';
    const ep = orderedEpisodes.find((e) => e.id === episodeId);
    return ep ? `EP ${String(ep.episodeNumber).padStart(2, '0')} · ${ep.title}` : 'Unassigned';
  };

  const entries = useMemo<GalleryEntry[]>(() => {
    const list: GalleryEntry[] = [];
    const seenUrls = new Set<string>();

    // Persisted Media Vault assets first (editable, organizable, deletable)
    for (const asset of mediaAssets) {
      if (asset.projectId !== project.id) continue;
      seenUrls.add(asset.url);
      list.push({
        id: asset.id,
        managedAsset: asset,
        episodeId: asset.episodeId ?? null,
        title: asset.title || `${asset.targetType} ${asset.mediaType}`,
        subtitle: `${episodeLabel(asset.episodeId ?? null)} · ${providerDisplayName(asset.provider)}`,
        prompt: asset.prompt,
        url: asset.url,
        type: asset.mediaType,
      });
    }

    if (project.coverImageUrl && !seenUrls.has(project.coverImageUrl)) {
      seenUrls.add(project.coverImageUrl);
      list.push({
        id: `cover-${project.id}`,
        episodeId: null,
        title: `${project.title} Key Visual`,
        subtitle: 'Project Cover · Image',
        prompt: project.worldSetting,
        url: project.coverImageUrl,
        type: 'image',
      });
    }

    if (project.trailerVideoUrl && !seenUrls.has(project.trailerVideoUrl)) {
      seenUrls.add(project.trailerVideoUrl);
      list.push({
        id: `trailer-${project.id}`,
        episodeId: null,
        title: `${project.title} Teaser Video`,
        subtitle: 'Series Teaser · Video',
        prompt: project.logline,
        url: project.trailerVideoUrl,
        type: 'video',
      });
    }

    for (const char of characters) {
      if (char.imageUrl && !seenUrls.has(char.imageUrl)) {
        seenUrls.add(char.imageUrl);
        list.push({
          id: `char-${char.id}`,
          episodeId: null,
          title: char.name,
          subtitle: `Character Portrait · ${char.role}`,
          prompt: char.imagePrompt,
          url: char.imageUrl,
          type: 'image',
        });
      }
      if (char.videoUrl && !seenUrls.has(char.videoUrl)) {
        seenUrls.add(char.videoUrl);
        list.push({
          id: `char-vid-${char.id}`,
          episodeId: null,
          title: `${char.name} Motion Clip`,
          subtitle: `Character Video · ${char.role}`,
          prompt: char.imagePrompt,
          url: char.videoUrl,
          type: 'video',
        });
      }
    }

    for (const ep of orderedEpisodes) {
      if (ep.videoUrl && !seenUrls.has(ep.videoUrl)) {
        seenUrls.add(ep.videoUrl);
        list.push({
          id: `ep-vid-${ep.id}`,
          episodeId: ep.id,
          title: `EP ${String(ep.episodeNumber).padStart(2, '0')} · ${ep.title}`,
          subtitle: `${episodeLabel(ep.id)} · Episode Video`,
          prompt: ep.summary,
          url: ep.videoUrl,
          type: 'video',
        });
      }
    }

    for (const scn of scenes) {
      if (scn.imageUrl && !seenUrls.has(scn.imageUrl)) {
        seenUrls.add(scn.imageUrl);
        list.push({
          id: `scn-img-${scn.id}`,
          episodeId: scn.episodeId,
          title: `Scene ${scn.sceneNumber}: ${scn.title}`,
          subtitle: `${episodeLabel(scn.episodeId)} · Keyframe`,
          prompt: scn.imagePrompt,
          url: scn.imageUrl,
          type: 'image',
        });
      }
      if (scn.videoUrl && !seenUrls.has(scn.videoUrl)) {
        seenUrls.add(scn.videoUrl);
        list.push({
          id: `scn-vid-${scn.id}`,
          episodeId: scn.episodeId,
          title: `Scene ${scn.sceneNumber}: ${scn.title}`,
          subtitle: `${episodeLabel(scn.episodeId)} · Video Clip`,
          prompt: scn.videoPrompt,
          url: scn.videoUrl,
          type: 'video',
        });
      }
    }

    const q = search.trim().toLowerCase();
    return list.filter((item) => {
      const matchesType = filter === 'all' || item.type === filter;
      const matchesEp =
        episodeFilter === 'all' ||
        (episodeFilter === 'none' ? !item.episodeId : item.episodeId === episodeFilter);
      const matchesSearch =
        !q ||
        item.title.toLowerCase().includes(q) ||
        item.prompt.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q);
      return matchesType && matchesEp && matchesSearch;
    });
  }, [project, characters, scenes, mediaAssets, orderedEpisodes, filter, episodeFilter, search]);

  function handleSelectUploadFile(file: File | null | undefined) {
    if (!file) return;
    const isVideo =
      file.type.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(file.name || '');
    if (isVideo) {
      const check = isValidVideoFile(file);
      if (!check.ok) {
        onNotify(check.error ?? 'Invalid video file.', 'error');
        return;
      }
      setNewType('video');
    } else {
      const check = isValidImageFile(file);
      if (!check.ok) {
        onNotify(check.error ?? 'Invalid image file.', 'error');
        return;
      }
      setNewType('image');
    }
    setSelectedFile(file);
    if (!newTitle.trim()) {
      setNewTitle(file.name.replace(/\.[^/.]+$/, ''));
    }
  }

  async function handleAddMedia(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      let resolvedUrl = newUrl.trim();
      let storage: 'blob' | 'local' | 'external' = 'external';
      let provider: 'upload' | 'manual' = 'manual';

      if (addMode === 'upload') {
        if (!selectedFile) {
          onNotify('Choose an image (JPG/PNG/WEBP) or video (MP4/WebM/MOV) file to upload.', 'error');
          setSaving(false);
          return;
        }
        if (newType === 'video') {
          const uploaded = await api.uploadVideo(selectedFile, newEpisodeId ? 'episodes' : 'projects');
          resolvedUrl = uploaded.url;
          storage = uploaded.storage;
        } else {
          const optimized = await readAndOptimizeImageFile(selectedFile);
          const uploaded = await api.uploadImage({
            dataBase64: optimized,
            folder: 'projects',
          });
          resolvedUrl = uploaded.url;
          storage = uploaded.storage;
        }
        provider = 'upload';
      } else {
        if (!resolvedUrl || !isAllowedMediaUrlInput(resolvedUrl)) {
          onNotify('Enter a valid https://, http://, /src/assets/, or /api/uploads/ URL.', 'error');
          setSaving(false);
          return;
        }
      }

      const saved = await api.saveMediaAsset({
        projectId: project.id,
        episodeId: newEpisodeId || null,
        title: newTitle.trim() || 'Untitled Media',
        mediaType: newType,
        targetType: newEpisodeId ? 'episode' : 'project',
        targetId: newEpisodeId || project.id,
        url: resolvedUrl,
        prompt: newPrompt.trim(),
        provider,
        storage,
      });
      onMediaSaved(saved);
      setNewTitle('');
      setNewUrl('');
      setSelectedFile(null);
      setNewPrompt('');
      setNewEpisodeId('');
      setNewType('image');
      setShowAddModal(false);
      onNotify(
        addMode === 'upload'
          ? 'Uploaded file and saved to Media Vault.'
          : 'Added media asset to Media Vault.',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save media asset.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleAssignEpisode(asset: MediaAsset, episodeId: string) {
    try {
      const updated = await api.saveMediaAsset({
        ...asset,
        episodeId: episodeId || null,
      });
      onMediaSaved(updated);
      onNotify('Updated media episode assignment.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to organize media.', 'error');
    }
  }

  async function handleDeleteAsset(id: string) {
    try {
      await api.deleteMediaAsset(id);
      onMediaDeleted(id);
      setConfirmDeleteId(null);
      onNotify('Removed asset from Media Vault.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to remove asset.', 'error');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">Media Vault</h2>
          <p className="mt-0.5 text-sm text-[#8E96B2]">
            Preview, organize by episode, download, and manage artwork and clips for {project.title}.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowAddModal(true)}
          className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#6D28D9]"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Media
        </button>
      </div>

      {/* Filters Toolbar */}
      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#11131C] p-1">
            {(['all', 'image', 'video'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-medium capitalize transition-colors ${
                  filter === tab
                    ? 'bg-[#252A40] text-white'
                    : 'text-[#8E96B2] hover:text-white'
                }`}
              >
                {tab === 'all' ? 'All Media' : `${tab}s`}
              </button>
            ))}
          </div>

          <select
            value={episodeFilter}
            onChange={(e) => setEpisodeFilter(e.target.value)}
            aria-label="Filter media by episode"
            className="rounded-lg border border-white/[0.1] bg-[#11131C] px-3 py-2 text-xs text-white focus:border-[#7C3AED] focus:outline-none"
          >
            <option value="all">All Episodes</option>
            <option value="none">Series / General</option>
            {orderedEpisodes.map((ep) => (
              <option key={ep.id} value={ep.id}>
                EP {String(ep.episodeNumber).padStart(2, '0')} · {ep.title}
              </option>
            ))}
          </select>
        </div>

        <div className="relative w-full md:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6F7896]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search media..."
            className="w-full rounded-lg border border-white/[0.09] bg-[#11131C] py-2 pl-9 pr-3 text-sm text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
          />
        </div>
      </div>

      {entries.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/[0.12] bg-[#11131C]/50 px-6 py-16 text-center">
          <p className="font-display text-base font-semibold text-white">No media assets match</p>
          <p className="mt-1.5 text-sm text-[#8E96B2]">
            Generate character portraits or scene renders with Magic Hour, or add a media URL manually.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {entries.map((entry) => (
            <article
              key={entry.id}
              className="group flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#11131C] transition-colors hover:border-white/[0.18]"
            >
              <div className="relative">
                <MediaFrame
                  src={entry.type === 'image' ? entry.url : undefined}
                  videoSrc={entry.type === 'video' ? entry.url : undefined}
                  showVideo={entry.type === 'video'}
                  alt={entry.title}
                  aspectClass="aspect-video"
                />
                <div className="absolute right-2.5 top-2.5 flex gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onPreview({
                        title: entry.title,
                        subtitle: entry.subtitle,
                        prompt: entry.prompt,
                        url: entry.url,
                        type: entry.type,
                      })
                    }
                    aria-label={`Preview ${entry.title}`}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-black/60 text-white backdrop-blur-sm hover:bg-black/80"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      triggerAssetDownload(
                        entry.url,
                        `${entry.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${
                          entry.type === 'video' ? 'mp4' : 'jpg'
                        }`,
                      )
                    }
                    aria-label={`Download ${entry.title}`}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-black/60 text-white backdrop-blur-sm hover:bg-black/80"
                  >
                    <Download className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex flex-1 flex-col justify-between space-y-3 p-4">
                <div>
                  <h3 className="truncate font-display text-sm font-semibold text-white">
                    {entry.title}
                  </h3>
                  <p className="mt-0.5 truncate text-xs text-[#8E96B2]">{entry.subtitle}</p>
                </div>

                {entry.managedAsset && (
                  <div className="flex items-center justify-between gap-2 border-t border-white/[0.07] pt-3">
                    <select
                      value={entry.managedAsset.episodeId ?? ''}
                      onChange={(e) => handleAssignEpisode(entry.managedAsset!, e.target.value)}
                      aria-label={`Assign episode for ${entry.title}`}
                      className="min-w-0 flex-1 rounded-md border border-white/[0.09] bg-[#0B0D15] px-2 py-1 text-xs text-[#C7CDE6] focus:border-[#7C3AED] focus:outline-none"
                    >
                      <option value="">Series / General</option>
                      {orderedEpisodes.map((ep) => (
                        <option key={ep.id} value={ep.id}>
                          EP {String(ep.episodeNumber).padStart(2, '0')} · {ep.title}
                        </option>
                      ))}
                    </select>

                    {confirmDeleteId === entry.managedAsset.id ? (
                      <button
                        type="button"
                        onClick={() => handleDeleteAsset(entry.managedAsset!.id)}
                        className="whitespace-nowrap rounded-md bg-red-600 px-2 py-1 text-xs font-medium text-white hover:bg-red-500"
                      >
                        Confirm
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(entry.managedAsset!.id)}
                        aria-label={`Delete ${entry.title}`}
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#6F7896] hover:bg-red-500/15 hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Add Media Modal */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setShowAddModal(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Add media asset"
        >
          <form
            onSubmit={handleAddMedia}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg space-y-4 rounded-xl border border-white/[0.1] bg-[#11131C] p-6"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-white">Add Media Asset</h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                aria-label="Close modal"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#9CA3BD] hover:bg-white/[0.06] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1 rounded-lg border border-white/[0.08] bg-[#0B0D15] p-1">
              <button
                type="button"
                onClick={() => setAddMode('upload')}
                className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
                  addMode === 'upload'
                    ? 'bg-[#252A40] text-white'
                    : 'text-[#8E96B2] hover:text-white'
                }`}
              >
                Upload File
              </button>
              <button
                type="button"
                onClick={() => setAddMode('url')}
                className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
                  addMode === 'url'
                    ? 'bg-[#252A40] text-white'
                    : 'text-[#8E96B2] hover:text-white'
                }`}
              >
                External URL
              </button>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#A8B0C8]">Title</span>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g. Harbor Lantern Opening Clip"
                className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
              />
            </label>

            {addMode === 'upload' ? (
              <div className="space-y-1.5">
                <span className="text-xs font-medium text-[#A8B0C8]">
                  Image or Video File (JPG, PNG, WEBP, MP4, WebM, MOV)
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime,.jpg,.jpeg,.png,.webp,.mp4,.webm,.mov"
                  className="hidden"
                  onChange={(e) => {
                    handleSelectUploadFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-white/[0.2] bg-[#0B0D15] px-4 py-5 text-xs font-medium text-[#E8EAF3] transition-colors hover:border-[#7C3AED] hover:bg-[#131624]"
                >
                  <Upload className="h-4 w-4 text-[#9B8CFF]" />
                  <span>
                    {selectedFile
                      ? `${selectedFile.name} (${(selectedFile.size / (1024 * 1024)).toFixed(2)} MB)`
                      : 'Choose image or video from device'}
                  </span>
                </button>
              </div>
            ) : (
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[#A8B0C8]">Media URL</span>
                <input
                  type="text"
                  required
                  value={newUrl}
                  onChange={(e) => setNewUrl(e.target.value)}
                  placeholder="https://... or /src/assets/..."
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
                />
              </label>
            )}

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[#A8B0C8]">Type</span>
                <select
                  value={newType}
                  onChange={(e) => setNewType(e.target.value as 'image' | 'video')}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
                >
                  <option value="image">Image</option>
                  <option value="video">Video</option>
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[#A8B0C8]">Episode</span>
                <select
                  value={newEpisodeId}
                  onChange={(e) => setNewEpisodeId(e.target.value)}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
                >
                  <option value="">Series / General</option>
                  {orderedEpisodes.map((ep) => (
                    <option key={ep.id} value={ep.id}>
                      EP {String(ep.episodeNumber).padStart(2, '0')} · {ep.title}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#A8B0C8]">Notes / Prompt</span>
              <textarea
                rows={2}
                value={newPrompt}
                onChange={(e) => setNewPrompt(e.target.value)}
                placeholder="Optional description or generation prompt..."
                className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
              />
            </label>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="rounded-lg px-4 py-2 text-sm text-[#9CA3BD] hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-lg bg-[#7C3AED] px-4 py-2 text-sm font-medium text-white hover:bg-[#6D28D9] disabled:opacity-60"
              >
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                Save Media
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
