import { useMemo, useState } from 'react';
import { Download, Maximize2 } from 'lucide-react';
import type { AnimeCharacter, AnimeProject, AnimeScene, MediaAsset } from '../types';
import { triggerAssetDownload } from '../lib/api';
import { MediaFrame } from './MediaFrame';
import type { PreviewItem } from './PreviewModal';

interface MediaLibraryViewProps {
  project: AnimeProject;
  characters: AnimeCharacter[];
  scenes: AnimeScene[];
  mediaAssets: MediaAsset[];
  onPreview: (item: PreviewItem) => void;
}

interface GalleryEntry {
  id: string;
  title: string;
  subtitle: string;
  prompt: string;
  url: string;
  type: 'image' | 'video';
}

export function MediaLibraryView({
  project,
  characters,
  scenes,
  mediaAssets,
  onPreview,
}: MediaLibraryViewProps) {
  const [filter, setFilter] = useState<'all' | 'image' | 'video'>('all');

  const entries = useMemo<GalleryEntry[]>(() => {
    const map = new Map<string, GalleryEntry>();

    if (project.coverImageUrl) {
      map.set(project.coverImageUrl, {
        id: `cover-${project.id}`,
        title: `${project.title} Key Visual`,
        subtitle: 'Project Cover · Image',
        prompt: project.worldSetting,
        url: project.coverImageUrl,
        type: 'image',
      });
    }

    for (const char of characters) {
      if (char.imageUrl && !map.has(char.imageUrl)) {
        map.set(char.imageUrl, {
          id: `char-${char.id}`,
          title: char.name,
          subtitle: `Character Portrait · ${char.role}`,
          prompt: char.imagePrompt,
          url: char.imageUrl,
          type: 'image',
        });
      }
    }

    for (const scn of scenes) {
      if (scn.imageUrl && !map.has(scn.imageUrl)) {
        map.set(scn.imageUrl, {
          id: `scn-img-${scn.id}`,
          title: `Scene ${scn.sceneNumber}: ${scn.title}`,
          subtitle: `Keyframe · ${scn.location}`,
          prompt: scn.imagePrompt,
          url: scn.imageUrl,
          type: 'image',
        });
      }
      if (scn.videoUrl && !map.has(scn.videoUrl)) {
        map.set(scn.videoUrl, {
          id: `scn-vid-${scn.id}`,
          title: `Scene ${scn.sceneNumber}: ${scn.title}`,
          subtitle: 'Animated Clip · Video',
          prompt: scn.videoPrompt,
          url: scn.videoUrl,
          type: 'video',
        });
      }
    }

    for (const asset of mediaAssets) {
      if (asset.projectId === project.id && !map.has(asset.url)) {
        map.set(asset.url, {
          id: asset.id,
          title: `${asset.targetType} ${asset.mediaType}`,
          subtitle: asset.storage === 'blob' ? 'Stored in Vercel Blob' : 'Generated Asset',
          prompt: asset.prompt,
          url: asset.url,
          type: asset.mediaType,
        });
      }
    }

    const list = Array.from(map.values());
    return filter === 'all' ? list : list.filter((item) => item.type === filter);
  }, [project, characters, scenes, mediaAssets, filter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">Media Vault</h2>
          <p className="mt-0.5 text-sm text-[#8E96B2]">
            Preview and download all rendered anime stills and animated clips for {project.title}.
          </p>
        </div>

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
      </div>

      {entries.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/[0.12] bg-[#11131C]/50 px-6 py-16 text-center">
          <p className="font-display text-base font-semibold text-white">No media assets yet</p>
          <p className="mt-1.5 text-sm text-[#8E96B2]">
            Generate character portraits or scene keyframes and animated clips with Magic Hour to build your vault.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {entries.map((entry) => (
            <article
              key={entry.id}
              className="group overflow-hidden rounded-xl border border-white/[0.08] bg-[#11131C] transition-colors hover:border-white/[0.18]"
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
              <div className="p-4">
                <h3 className="truncate font-display text-sm font-semibold text-white">
                  {entry.title}
                </h3>
                <p className="mt-0.5 text-xs text-[#8E96B2]">{entry.subtitle}</p>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
