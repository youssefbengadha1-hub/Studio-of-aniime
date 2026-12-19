import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Brush,
  Download,
  Eraser,
  ImagePlus,
  Loader2,
  Plus,
  Redo2,
  Save,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import type {
  AnimeCharacter,
  AnimeEpisode,
  AnimeProject,
  AnimeScene,
  MediaAsset,
} from '../types';
import {
  ApiError,
  api,
  isValidImageFile,
  readAndOptimizeImageFile,
  triggerAssetDownload,
} from '../lib/api';

type DrawingStyle = 'Anime' | 'Manga' | 'Cartoon' | 'Realistic';

const DRAWING_STYLES: Array<{ id: DrawingStyle; promptHint: string }> = [
  {
    id: 'Anime',
    promptHint: 'modern Japanese anime illustration, clean cel shading, expressive lineart, cinematic lighting',
  },
  {
    id: 'Manga',
    promptHint: 'black and white Japanese manga ink illustration, crisp screentone shading, dynamic brushwork',
  },
  {
    id: 'Cartoon',
    promptHint: 'stylized vibrant 2D cartoon illustration, bold clean outlines, lively color shapes',
  },
  {
    id: 'Realistic',
    promptHint: 'highly detailed digital concept painting, realistic lighting and textures, cinematic composition',
  },
];

const SWATCH_COLORS = [
  '#FFFFFF',
  '#0F172A',
  '#7C3AED',
  '#3B82F6',
  '#06B6D4',
  '#F43F5E',
  '#F59E0B',
  '#10B981',
  '#E2E8F0',
  '#475569',
];

const CANVAS_WIDTH = 1280;
const CANVAS_HEIGHT = 720;

interface DrawingStudioViewProps {
  project: AnimeProject;
  characters: AnimeCharacter[];
  episodes: AnimeEpisode[];
  scenes: AnimeScene[];
  mediaAssets: MediaAsset[];
  onMediaSaved: (asset: MediaAsset) => void;
  onMediaDeleted: (id: string) => void;
  onProjectSaved: (project: AnimeProject) => void;
  onCharacterSaved: (character: AnimeCharacter) => void;
  onSceneSaved: (scene: AnimeScene) => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function DrawingStudioView({
  project,
  characters,
  episodes,
  scenes,
  mediaAssets,
  onMediaSaved,
  onMediaDeleted,
  onProjectSaved,
  onCharacterSaved,
  onSceneSaved,
  onNotify,
}: DrawingStudioViewProps) {
  const savedDrawings = useMemo(
    () =>
      mediaAssets.filter(
        (m) =>
          m.projectId === project.id &&
          m.mediaType === 'image' &&
          (m.provider === 'studio' || m.targetType === 'project' || m.targetType === 'scene' || m.targetType === 'character'),
      ),
    [mediaAssets, project.id],
  );

  // Start inside workspace immediately if project already has drawings or once user clicks "Create First"
  const [workspaceOpen, setWorkspaceOpen] = useState(true);
  const [activeDrawingId, setActiveDrawingId] = useState<string | null>(null);
  const [title, setTitle] = useState('Untitled Drawing');
  const [prompt, setPrompt] = useState('');
  const [style, setStyle] = useState<DrawingStyle>('Anime');
  const [episodeId, setEpisodeId] = useState<string>('');
  const [tool, setTool] = useState<'brush' | 'eraser'>('brush');
  const [brushColor, setBrushColor] = useState('#7C3AED');
  const [brushSize, setBrushSize] = useState(6);
  const [canvasBg, setCanvasBg] = useState<'#0F111A' | '#FFFFFF' | '#1E293B'>('#0F111A');

  const [saving, setSaving] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [aiNotice, setAiNotice] = useState<{ code?: string; message: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [assignCharId, setAssignCharId] = useState<string>('');
  const [assignSceneId, setAssignSceneId] = useState<string>('');
  const [historyTick, setHistoryTick] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isDrawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const historyRef = useRef<string[]>([]);
  const historyIndexRef = useRef(-1);

  // Reset cleanly on project change
  useEffect(() => {
    setActiveDrawingId(null);
    setTitle('Untitled Drawing');
    setPrompt('');
    setEpisodeId('');
    setAiNotice(null);
    setConfirmDeleteId(null);
    setAssignCharId(characters[0]?.id ?? '');
    setAssignSceneId(scenes[0]?.id ?? '');
  }, [project.id]);

  // Keep assign dropdown defaults populated when characters/scenes load
  useEffect(() => {
    if (!assignCharId && characters.length > 0) setAssignCharId(characters[0].id);
  }, [characters, assignCharId]);

  useEffect(() => {
    if (!assignSceneId && scenes.length > 0) setAssignSceneId(scenes[0].id);
  }, [scenes, assignSceneId]);

  // Default empty-state view when a brand-new project has 0 drawings, letting "Create First" open it
  const studioAssetsOnly = useMemo(
    () =>
      mediaAssets.filter(
        (m) => m.projectId === project.id && m.mediaType === 'image' && m.provider === 'studio',
      ),
    [mediaAssets, project.id],
  );

  function pushSnapshot() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const snap = canvas.toDataURL('image/png');
      const next = historyRef.current.slice(0, historyIndexRef.current + 1);
      next.push(snap);
      if (next.length > 25) next.shift();
      historyRef.current = next;
      historyIndexRef.current = next.length - 1;
      setHistoryTick((t) => t + 1);
    } catch {
      // Canvas tainted by cross-origin image; skip undo snapshot gracefully
    }
  }

  function fillBackground(color: string) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
  }

  function initBlankCanvas(bg: string = canvasBg) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = CANVAS_WIDTH;
    canvas.height = CANVAS_HEIGHT;
    fillBackground(bg);
    historyRef.current = [];
    historyIndexRef.current = -1;
    pushSnapshot();
  }

  useEffect(() => {
    if (workspaceOpen && canvasRef.current && historyRef.current.length === 0) {
      initBlankCanvas(canvasBg);
    }
  }, [workspaceOpen]);

  function drawDataUrlToCanvas(url: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      if (/^https?:\/\//i.test(url)) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => {
        const canvas = canvasRef.current;
        if (!canvas) {
          reject(new Error('Canvas not ready.'));
          return;
        }
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable.'));
          return;
        }
        fillBackground(canvasBg);
        const scale = Math.min(canvas.width / img.naturalWidth, canvas.height / img.naturalHeight);
        const drawW = img.naturalWidth * scale;
        const drawH = img.naturalHeight * scale;
        const offsetX = (canvas.width - drawW) / 2;
        const offsetY = (canvas.height - drawH) / 2;
        ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
        pushSnapshot();
        resolve();
      };
      img.onerror = () => reject(new Error('Could not load image onto canvas.'));
      img.src = url;
    });
  }

  function startNewDrawing() {
    setWorkspaceOpen(true);
    setActiveDrawingId(null);
    setTitle(`Drawing ${studioAssetsOnly.length + 1}`);
    setPrompt('');
    setAiNotice(null);
    requestAnimationFrame(() => initBlankCanvas(canvasBg));
  }

  function restoreSnapshot(index: number) {
    const snap = historyRef.current[index];
    const canvas = canvasRef.current;
    if (!snap || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const img = new Image();
    img.onload = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    };
    img.src = snap;
    historyIndexRef.current = index;
    setHistoryTick((t) => t + 1);
  }

  function handleUndo() {
    if (historyIndexRef.current > 0) {
      restoreSnapshot(historyIndexRef.current - 1);
    }
  }

  function handleRedo() {
    if (historyIndexRef.current < historyRef.current.length - 1) {
      restoreSnapshot(historyIndexRef.current + 1);
    }
  }

  function getCanvasCoords(e: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / Math.max(1, rect.width);
    const scaleY = canvas.height / Math.max(1, rect.height);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const point = getCanvasCoords(e);
    isDrawingRef.current = true;
    lastPointRef.current = point;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = tool === 'eraser' ? canvasBg : brushColor;
    ctx.fillStyle = tool === 'eraser' ? canvasBg : brushColor;
    ctx.lineWidth = brushSize;
    ctx.beginPath();
    ctx.arc(point.x, point.y, Math.max(1, brushSize / 2), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!isDrawingRef.current || !lastPointRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const next = getCanvasCoords(e);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = tool === 'eraser' ? canvasBg : brushColor;
    ctx.lineWidth = brushSize;
    ctx.beginPath();
    ctx.moveTo(lastPointRef.current.x, lastPointRef.current.y);
    ctx.lineTo(next.x, next.y);
    ctx.stroke();
    ctx.restore();
    lastPointRef.current = next;
  }

  function handlePointerUp(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    lastPointRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer already released
    }
    pushSnapshot();
  }

  async function handleUploadImage(file: File | null | undefined) {
    if (!file) return;
    const validation = isValidImageFile(file);
    if (!validation.ok) {
      onNotify(validation.error ?? 'Unsupported image file.', 'error');
      return;
    }
    try {
      const dataUrl = await readAndOptimizeImageFile(file);
      setWorkspaceOpen(true);
      await new Promise((r) => requestAnimationFrame(r));
      await drawDataUrlToCanvas(dataUrl);
      if (title === 'Untitled Drawing') {
        setTitle(file.name.replace(/\.[^.]+$/, '').slice(0, 60) || 'Uploaded Drawing');
      }
      onNotify('Image loaded onto the canvas. You can draw on it or click Save Drawing.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load image.', 'error');
    }
  }

  async function handleGenerateWithAi() {
    const trimmed = prompt.trim();
    if (trimmed.length < 4) {
      onNotify('Enter a prompt describing what you want to draw first.', 'error');
      return;
    }
    const styleConfig = DRAWING_STYLES.find((s) => s.id === style) ?? DRAWING_STYLES[0];
    const fullPrompt = `${trimmed}, ${styleConfig.promptHint}`;

    setGenerating(true);
    setAiNotice(null);
    try {
      const job = await api.startImageJob({
        name: title.trim() || `${style} Drawing`,
        prompt: fullPrompt,
        aspectRatio: '16:9',
        resolution: '1k',
        projectId: project.id,
        targetType: 'project',
        targetId: project.id,
      });
      onNotify(`Generating ${style} artwork via Magic Hour...`);

      for (let i = 0; i < 30; i++) {
        await new Promise((r) => setTimeout(r, 3000));
        const status = await api.checkMediaStatus('image', job.jobId, {
          projectId: project.id,
          targetType: 'project',
          targetId: project.id,
          prompt: fullPrompt,
        });
        if (status.status === 'complete' && status.url) {
          await drawDataUrlToCanvas(status.url).catch(() => {
            // Even if remote CORS restricts canvas import, asset is already saved in Media Vault
          });
          onNotify(`Generated ${style} artwork and saved to Media Vault.`);
          return;
        }
        if (status.status === 'error' || status.status === 'canceled') {
          throw new Error(status.error || 'Magic Hour image generation failed.');
        }
      }
      throw new Error('Image generation timed out. Please try again.');
    } catch (err) {
      const code = err instanceof ApiError ? err.code : undefined;
      const message = err instanceof Error ? err.message : 'AI image generation failed.';
      setAiNotice({ code, message });
      onNotify(
        code === 'MAGIC_HOUR_INSUFFICIENT_CREDITS'
          ? 'Magic Hour is connected, but has insufficient credits. Draw on the canvas or upload an image from your device instead.'
          : message,
        'error',
      );
    } finally {
      setGenerating(false);
    }
  }

  async function handleSaveDrawing() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const cleanTitle = title.trim() || 'Untitled Drawing';
    setSaving(true);
    try {
      let dataUrl: string;
      try {
        dataUrl = canvas.toDataURL('image/png');
      } catch {
        throw new Error('Cannot export canvas because an external cross-origin image was loaded.');
      }

      const uploaded = await api.uploadImage({
        dataBase64: dataUrl,
        folder: 'scenes',
      });

      const saved = await api.saveMediaAsset({
        ...(activeDrawingId ? { id: activeDrawingId } : {}),
        projectId: project.id,
        episodeId: episodeId || null,
        title: cleanTitle,
        targetType: 'project',
        targetId: project.id,
        mediaType: 'image',
        prompt: prompt.trim() || `${style} drawing`,
        provider: 'studio',
        url: uploaded.url,
        storage: uploaded.storage,
      });

      onMediaSaved(saved);
      setActiveDrawingId(saved.id);
      onNotify(`Saved "${saved.title}" to Media Vault.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save drawing.', 'error');
    } finally {
      setSaving(false);
    }
  }

  function handleDownloadCanvas() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const dataUrl = canvas.toDataURL('image/png');
      const slug = (title.trim() || 'drawing').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      triggerAssetDownload(dataUrl, `${slug}.png`);
    } catch {
      onNotify('Could not export canvas image.', 'error');
    }
  }

  async function handleDeleteDrawing(id: string) {
    try {
      await api.deleteMediaAsset(id);
      onMediaDeleted(id);
      setConfirmDeleteId(null);
      if (activeDrawingId === id) {
        setActiveDrawingId(null);
      }
      onNotify('Drawing deleted from Media Vault.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  }

  async function handleLoadSavedDrawing(asset: MediaAsset) {
    setWorkspaceOpen(true);
    setActiveDrawingId(asset.id);
    setTitle(asset.title || 'Saved Drawing');
    setPrompt(asset.prompt || '');
    setEpisodeId(asset.episodeId ?? '');
    await new Promise((r) => requestAnimationFrame(r));
    try {
      await drawDataUrlToCanvas(asset.url);
      onNotify(`Loaded "${asset.title || 'drawing'}" onto canvas.`);
    } catch {
      onNotify('Could not load that image into the editable canvas.', 'error');
    }
  }

  async function handleAssignToCover(asset: MediaAsset) {
    try {
      const updated = await api.saveProject({
        ...project,
        coverImageUrl: asset.url,
      });
      onProjectSaved(updated);
      onNotify(`Set "${asset.title || 'drawing'}" as Story cover art.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update cover art.', 'error');
    }
  }

  async function handleAssignToCharacter(asset: MediaAsset) {
    const target = characters.find((c) => c.id === assignCharId);
    if (!target) {
      onNotify('Create or select a character first.', 'error');
      return;
    }
    try {
      const updated = await api.saveCharacter({
        ...target,
        projectId: project.id,
        imageUrl: asset.url,
        imageSource: asset.storage,
      });
      onCharacterSaved(updated);
      onNotify(`Assigned "${asset.title || 'drawing'}" to ${updated.name}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not assign to character.', 'error');
    }
  }

  async function handleAssignToScene(asset: MediaAsset) {
    const target = scenes.find((s) => s.id === assignSceneId);
    if (!target) {
      onNotify('Create or select a scene first.', 'error');
      return;
    }
    try {
      const updated = await api.saveScene({
        ...target,
        projectId: project.id,
        imageUrl: asset.url,
        mediaStatus: 'complete',
      });
      onSceneSaved(updated);
      onNotify(`Assigned "${asset.title || 'drawing'}" to Scene ${updated.sceneNumber}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not assign to scene.', 'error');
    }
  }

  const canUndo = historyTick >= 0 && historyIndexRef.current > 0;
  const canRedo = historyTick >= 0 && historyIndexRef.current < historyRef.current.length - 1;
  const activeAsset = activeDrawingId
    ? mediaAssets.find((m) => m.id === activeDrawingId) ?? null
    : null;

  return (
    <div className="space-y-6">
      {/* Header Controls */}
      <section className="flex flex-col gap-3 rounded-xl border border-white/[0.08] bg-[#11131C] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">Drawing Studio</h2>
          <p className="mt-0.5 text-xs text-[#8E96B2]">
            Sketch from scratch, upload reference art, or generate artwork by style — saved directly to Media Vault.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
            className="sr-only"
            onChange={(e) => {
              void handleUploadImage(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-white/[0.12] px-3.5 py-2 text-xs font-medium text-[#E8EAF3] hover:bg-white/[0.06]"
          >
            <Upload className="h-3.5 w-3.5" />
            Upload Image
          </button>
          <button
            type="button"
            onClick={startNewDrawing}
            className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-medium text-white hover:bg-[#6D28D9]"
          >
            <Plus className="h-3.5 w-3.5" />
            {studioAssetsOnly.length === 0 ? 'Create First' : 'New Drawing'}
          </button>
        </div>
      </section>

      {/* Main Creation Workspace */}
      {workspaceOpen ? (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* Canvas & Tools */}
          <section className="space-y-4 rounded-xl border border-white/[0.08] bg-[#11131C] p-4 sm:p-5 xl:col-span-8">
            {/* Title + Actions */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Drawing title..."
                className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3.5 py-2 text-sm font-medium text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadCanvas}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] px-3 py-2 text-xs font-medium text-[#E8EAF3] hover:bg-white/[0.06]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </button>
                {activeDrawingId && (
                  confirmDeleteId === activeDrawingId ? (
                    <button
                      type="button"
                      onClick={() => void handleDeleteDrawing(activeDrawingId)}
                      className="rounded-lg bg-red-600 px-3 py-2 text-xs font-medium text-white hover:bg-red-500"
                    >
                      Confirm Delete
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(activeDrawingId)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-3 py-2 text-xs text-[#9CA3BD] hover:border-red-500/40 hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  )
                )}
                <button
                  type="button"
                  onClick={() => void handleSaveDrawing()}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#3B82F6] px-4 py-2 text-xs font-medium text-white hover:bg-[#2563EB] disabled:opacity-60"
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  {saving ? 'Saving...' : activeDrawingId ? 'Update Drawing' : 'Save Drawing'}
                </button>
              </div>
            </div>

            {/* Drawing Toolbar */}
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-white/[0.07] bg-[#0B0D15] px-3 py-2.5">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setTool('brush')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium ${
                    tool === 'brush'
                      ? 'bg-[#7C3AED] text-white'
                      : 'text-[#9CA3BD] hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  <Brush className="h-3.5 w-3.5" />
                  Brush
                </button>
                <button
                  type="button"
                  onClick={() => setTool('eraser')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium ${
                    tool === 'eraser'
                      ? 'bg-[#7C3AED] text-white'
                      : 'text-[#9CA3BD] hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  <Eraser className="h-3.5 w-3.5" />
                  Eraser
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                {SWATCH_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Select color ${hex}`}
                    onClick={() => {
                      setBrushColor(hex);
                      setTool('brush');
                    }}
                    className={`h-5 w-5 rounded-full border transition-transform ${
                      brushColor.toLowerCase() === hex.toLowerCase() && tool === 'brush'
                        ? 'scale-110 border-white'
                        : 'border-white/25'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
                <input
                  type="color"
                  aria-label="Custom brush color"
                  value={brushColor}
                  onChange={(e) => {
                    setBrushColor(e.target.value);
                    setTool('brush');
                  }}
                  className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-[#9CA3BD]">
                <span>Size</span>
                <input
                  type="range"
                  min={1}
                  max={48}
                  value={brushSize}
                  onChange={(e) => setBrushSize(Number(e.target.value))}
                  className="w-20 accent-[#7C3AED]"
                />
                <span className="w-6 font-mono text-[11px] text-white tabular-nums">
                  {brushSize}
                </span>
              </label>

              <div className="ml-auto flex items-center gap-1.5">
                <select
                  value={canvasBg}
                  aria-label="Canvas background"
                  onChange={(e) => {
                    const bg = e.target.value as '#0F111A' | '#FFFFFF' | '#1E293B';
                    setCanvasBg(bg);
                    fillBackground(bg);
                    pushSnapshot();
                  }}
                  className="rounded-md border border-white/[0.1] bg-[#141724] px-2 py-1 text-[11px] text-[#E8EAF3]"
                >
                  <option value="#0F111A">Dark</option>
                  <option value="#1E293B">Slate</option>
                  <option value="#FFFFFF">White</option>
                </select>
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={!canUndo}
                  aria-label="Undo"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.1] text-[#C7CDE6] hover:bg-white/[0.06] disabled:opacity-35"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleRedo}
                  disabled={!canRedo}
                  aria-label="Redo"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.1] text-[#C7CDE6] hover:bg-white/[0.06] disabled:opacity-35"
                >
                  <Redo2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    fillBackground(canvasBg);
                    pushSnapshot();
                  }}
                  className="rounded-md border border-white/[0.1] px-2.5 py-1 text-[11px] text-[#C7CDE6] hover:bg-white/[0.06]"
                >
                  Clear
                </button>
              </div>
            </div>

            {/* Interactive Pointer Canvas */}
            <div className="overflow-hidden rounded-xl border border-white/[0.1] bg-[#0B0D15]">
              <canvas
                ref={canvasRef}
                width={CANVAS_WIDTH}
                height={CANVAS_HEIGHT}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className="block aspect-video w-full cursor-crosshair touch-none select-none"
              />
            </div>

            <p className="text-[11px] text-[#6F7896]">
              Works with mouse, finger touch, and stylus on Android, iPhone, and desktop. Drawings save permanently to Media Vault.
            </p>
          </section>

          {/* Prompt, Style, AI Generation & Quick Assign */}
          <aside className="space-y-5 xl:col-span-4">
            <div className="space-y-4 rounded-xl border border-white/[0.08] bg-[#11131C] p-5">
              <div>
                <h3 className="font-display text-sm font-semibold text-white">
                  Style &amp; AI Generation
                </h3>
                <p className="mt-0.5 text-xs text-[#8E96B2]">
                  Describe what to draw and pick a style to generate via Magic Hour.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {DRAWING_STYLES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setStyle(s.id)}
                    className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                      style === s.id
                        ? 'border-[#7C3AED] bg-[#7C3AED]/20 text-white'
                        : 'border-white/[0.1] bg-[#0B0D15] text-[#9CA3BD] hover:text-white'
                    }`}
                  >
                    {s.id}
                  </button>
                ))}
              </div>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[#A8B0C8]">Drawing Prompt</span>
                <textarea
                  rows={3}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder={`Describe your ${style.toLowerCase()} artwork (e.g. 'Young samurai standing beneath glowing violet torii gates in rain')`}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white placeholder-[#6F7896] focus:border-[#7C3AED] focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs text-[#8E96B2]">Link to Episode (optional)</span>
                <select
                  value={episodeId}
                  onChange={(e) => setEpisodeId(e.target.value)}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-xs text-white focus:border-[#7C3AED] focus:outline-none"
                >
                  <option value="">Series / General</option>
                  {episodes.map((ep) => (
                    <option key={ep.id} value={ep.id}>
                      EP {String(ep.episodeNumber).padStart(2, '0')} · {ep.title}
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                onClick={() => void handleGenerateWithAi()}
                disabled={generating}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#7C3AED] px-4 py-2.5 text-xs font-medium text-white hover:bg-[#6D28D9] disabled:opacity-60"
              >
                {generating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {generating ? 'Generating Artwork...' : `Generate ${style} Image`}
              </button>

              {aiNotice && (
                <div
                  role="alert"
                  className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs ${
                    aiNotice.code === 'MAGIC_HOUR_INSUFFICIENT_CREDITS' ||
                    aiNotice.code === 'MAGIC_HOUR_NOT_CONFIGURED'
                      ? 'border-amber-500/30 bg-[#1B160D] text-amber-100'
                      : 'border-red-500/25 bg-red-500/10 text-red-200'
                  }`}
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <span>
                    {aiNotice.message} You can keep drawing on the canvas or upload an image from your device.
                  </span>
                </div>
              )}
            </div>

            {/* Use Active Saved Drawing Across App */}
            {activeAsset && (
              <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#11131C] p-5">
                <h3 className="font-display text-sm font-semibold text-white">
                  Use This Drawing
                </h3>

                <button
                  type="button"
                  onClick={() => void handleAssignToCover(activeAsset)}
                  className="w-full rounded-lg border border-white/[0.12] px-3 py-2 text-xs font-medium text-[#E8EAF3] hover:bg-white/[0.06]"
                >
                  Set as Story Bible Cover Art
                </button>

                {characters.length > 0 && (
                  <div className="flex gap-2">
                    <select
                      value={assignCharId}
                      onChange={(e) => setAssignCharId(e.target.value)}
                      className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#0B0D15] px-2.5 py-2 text-xs text-white"
                    >
                      {characters.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => void handleAssignToCharacter(activeAsset)}
                      className="shrink-0 rounded-lg border border-[#7C3AED]/40 bg-[#7C3AED]/20 px-3 py-2 text-xs font-medium text-white hover:bg-[#7C3AED]/30"
                    >
                      Use in Cast
                    </button>
                  </div>
                )}

                {scenes.length > 0 && (
                  <div className="flex gap-2">
                    <select
                      value={assignSceneId}
                      onChange={(e) => setAssignSceneId(e.target.value)}
                      className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#0B0D15] px-2.5 py-2 text-xs text-white"
                    >
                      {scenes.map((s) => (
                        <option key={s.id} value={s.id}>
                          SCN {s.sceneNumber}: {s.title}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => void handleAssignToScene(activeAsset)}
                      className="shrink-0 rounded-lg border border-[#3B82F6]/40 bg-[#3B82F6]/20 px-3 py-2 text-xs font-medium text-white hover:bg-[#3B82F6]/30"
                    >
                      Use in Scene
                    </button>
                  </div>
                )}
              </div>
            )}
          </aside>
        </div>
      ) : (
        <div className="flex min-h-[300px] flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.12] bg-[#11131C]/50 p-10 text-center">
          <ImagePlus className="h-9 w-9 text-[#9B8CFF]" />
          <p className="mt-3 font-display text-base font-semibold text-white">
            Start Your First Drawing
          </p>
          <p className="mt-1 max-w-md text-sm text-[#8E96B2]">
            Open the drawing canvas to sketch from scratch, upload reference art, or generate Anime, Manga, Cartoon, and Realistic images.
          </p>
          <button
            type="button"
            onClick={startNewDrawing}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#7C3AED] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#6D28D9]"
          >
            <Plus className="h-4 w-4" />
            Create First
          </button>
        </div>
      )}

      {/* Saved Project Drawings (synced with Media Vault) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold text-white">
            Saved Drawings &amp; Artwork ({savedDrawings.length})
          </h3>
        </div>
        {savedDrawings.length === 0 ? (
          <p className="rounded-xl border border-dashed border-white/[0.1] p-6 text-center text-xs text-[#8E96B2]">
            Save a drawing above and it will appear here and inside Media Vault, ready to use in Characters, Story Bible, and Scene Editor.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {savedDrawings.map((asset) => {
              const isSelected = activeDrawingId === asset.id;
              return (
                <article
                  key={asset.id}
                  className={`overflow-hidden rounded-xl border bg-[#11131C] transition-colors ${
                    isSelected ? 'border-[#7C3AED]' : 'border-white/[0.08]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void handleLoadSavedDrawing(asset)}
                    className="block aspect-video w-full overflow-hidden bg-[#0B0D15]"
                  >
                    <img
                      src={asset.url}
                      alt={asset.title || 'Saved artwork'}
                      className="h-full w-full object-cover transition-transform hover:scale-[1.03]"
                    />
                  </button>
                  <div className="space-y-2 p-3">
                    <p className="truncate text-xs font-semibold text-white">
                      {asset.title || 'Untitled Artwork'}
                    </p>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleLoadSavedDrawing(asset)}
                        className="flex-1 rounded-md border border-white/[0.1] px-2 py-1 text-[11px] font-medium text-[#E8EAF3] hover:bg-white/[0.06]"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          triggerAssetDownload(
                            asset.url,
                            `${(asset.title || 'drawing').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`,
                          )
                        }
                        aria-label={`Download ${asset.title}`}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-white/[0.1] text-[#C7CDE6] hover:bg-white/[0.06]"
                      >
                        <Download className="h-3 w-3" />
                      </button>
                      {confirmDeleteId === asset.id ? (
                        <button
                          type="button"
                          onClick={() => void handleDeleteDrawing(asset.id)}
                          className="rounded-md bg-red-600 px-2 py-1 text-[10px] font-medium text-white hover:bg-red-500"
                        >
                          Confirm
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(asset.id)}
                          aria-label={`Delete ${asset.title}`}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[#6F7896] hover:bg-red-500/15 hover:text-red-400"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
