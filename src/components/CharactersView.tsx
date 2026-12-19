import { useMemo, useState } from 'react';
import {
  Download,
  Loader2,
  Maximize2,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { AnimeCharacter, AnimeProject } from '../types';
import { api, triggerAssetDownload } from '../lib/api';
import { MediaFrame } from './MediaFrame';
import type { PreviewItem } from './PreviewModal';

interface CharactersViewProps {
  project: AnimeProject;
  characters: AnimeCharacter[];
  onCharacterSaved: (character: AnimeCharacter) => void;
  onCharacterDeleted: (id: string) => void;
  onPreview: (item: PreviewItem) => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function CharactersView({
  project,
  characters,
  onCharacterSaved,
  onCharacterDeleted,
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
    setSaving(true);
    try {
      const saved = await api.saveCharacter({
        ...activeForm,
        projectId: project.id,
        name: activeForm.name.trim(),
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

  async function handleCreateBlank() {
    try {
      const created = await api.saveCharacter({
        projectId: project.id,
        name: 'New Character',
        role: 'Supporting',
        age: '18',
        personality: '',
        appearance: '',
        backstory: '',
        abilities: '',
        voiceNotes: '',
        imagePrompt: `Anime character portrait, ${project.stylePreset}, studio rim lighting.`,
        imageUrl: null,
      });
      onCharacterSaved(created);
      setSelectedId(created.id);
      setDraft(created);
      onNotify('Added blank character sheet.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not create character.', 'error');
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
      onNotify(err instanceof Error ? err.message : 'Portrait generation failed.', 'error');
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
              onClick={handleCreateBlank}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-white/[0.12] px-3.5 py-2.5 text-xs font-medium text-[#E8EAF3] transition-colors hover:bg-white/[0.06]"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Manually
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
                Generate your first protagonist with Gemini AI or add a sheet manually.
              </p>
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
        <section className="lg:col-span-7">
          {selected && activeForm ? (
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

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <label className="block space-y-1 sm:col-span-2">
                      <span className="text-xs text-[#8E96B2]">Name</span>
                      <input
                        type="text"
                        value={activeForm.name ?? ''}
                        onChange={(e) => updateField('name', e.target.value)}
                        className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs text-[#8E96B2]">Age</span>
                      <input
                        type="text"
                        value={activeForm.age ?? ''}
                        onChange={(e) => updateField('age', e.target.value)}
                        className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D15] px-3 py-2 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
                      />
                    </label>
                  </div>

                  <label className="block space-y-1">
                    <span className="text-xs text-[#8E96B2]">Role</span>
                    <input
                      type="text"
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
                  <span className="text-xs text-[#8E96B2]">Backstory</span>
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
          ) : (
            <div className="flex h-full min-h-[280px] flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.12] bg-[#11131C]/50 p-10 text-center">
              <p className="font-display text-base font-semibold text-white">
                Select or generate a character
              </p>
              <p className="mt-1.5 max-w-sm text-sm text-[#8E96B2]">
                Build your cast roster with Gemini AI descriptions and render portrait key visuals with Magic Hour.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
