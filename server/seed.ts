import type { StudioWorkspace } from '../src/types.ts';

const NOW = '2026-12-19T06:00:00.000Z';

export function createSeedWorkspace(): StudioWorkspace {
  return {
    projects: [
      {
        id: 'proj_eclipse_aoyama',
        title: 'Eclipse of Aoyama',
        logline:
          'Beneath rain-slicked shrine bridges, a quiet archivist discovers that Tokyo’s missing hour holds memories stolen from the living.',
        genre: 'Cyberpunk Noir',
        stylePreset: 'Neo-Noir Rain',
        synopsis:
          'Every night at 2:17 AM, rain pauses over Aoyama Canal and the city briefly splits into two overlapping timelines. Ren Takahashi, a disgraced memory restorer, partners with celestial cartographer Sora Minami after they recover an unrecorded lantern reel showing the district five seconds before it vanished. Together they navigate sunken transit vaults, shrine syndicates, and quiet human confessions to reconstruct the truth behind the Eclipse.',
        worldSetting:
          'Near-future twilight Tokyo where lacquered wooden torii gates bridge suspended rail canals and violet sodium reflections glow across wet basalt streets.',
        locations:
          'Aoyama Shrine Canal Bridge · Observatory Rooftop Deck · Flooded Canal Four Subway Vault · Meguro Glass Reel Workshop',
        plotOutline:
          'Act I: Ren recovers an impossible lantern reel and meets Sora during the 2:17 AM splice. Act II: Rival archivists trap the pair inside the sunken transit network as missing memories resurface across the ward. Act III: Choosing whether to restore the erased hour or protect those who moved on.',
        themes: ['Memory & Identity', 'Quiet Duty', 'Urban Solitude', 'Second Chances'],
        coverImageUrl: '/src/assets/images/anime_project_cyber_1797692378124.jpg',
        episodeCount: 12,
        status: 'Storyboarding',
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: 'proj_skyward_archipelago',
        title: 'Skyward Archipelagos',
        logline:
          'Two young bridge-keepers cross drifting slate islands above the twilight clouds to relight the aurora beacons before winter silence falls.',
        genre: 'Dark Fantasy',
        stylePreset: 'Prestige Theatrical',
        synopsis:
          'A millennium after the sea turned into clouds, humanity dwells on stone citadels tethered by arched skybridges. When the northern aurora ribbon begins to thin, apprentices are sent across forgotten spans to recover lost astrolabe plates. Each crossing reveals that the ancient architects did not build the bridges to unite the islands, but to keep something vast asleep beneath the mist.',
        worldSetting:
          'Floating basalt citadels linked by weathered Romanesque viaducts drifting through luminous sapphire cloud strata and lilac night auroras.',
        locations:
          'Northern Aurora Citadel · Third Viaduct Arch · Sunken Cloud Harbor · Astrolabe Spire',
        plotOutline:
          'Act I: Winter storms dim the outer beacons and dispatch two apprentices across the viaduct. Act II: Discovery of cracked astrolabe plates hiding the true purpose of the bridges. Act III: Relighting the high meridian before the cloud sea rises.',
        themes: ['Wonder & Scale', 'Legacy', 'Stewardship', 'Hope'],
        coverImageUrl: '/src/assets/images/anime_project_astral_1797692378196.jpg',
        episodeCount: 8,
        status: 'In Development',
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    characters: [
      {
        id: 'char_ren_takahashi',
        projectId: 'proj_eclipse_aoyama',
        name: 'Ren Takahashi',
        role: 'Protagonist',
        age: '19',
        gender: 'Male',
        personality:
          'Composed, observant, and dryly compassionate. Speaks softly to hide stubborn resolve and refuses to abandon incomplete promises.',
        appearance:
          'Tousled silver-white hair, sharp indigo eyes, tailored dark charcoal high-collar coat with slate blue inner trim and faint silver pin at the lapel.',
        backstory:
          'Formerly apprenticed to his grandfather’s archival workshop near Meguro River, Ren lost three winters of his own memory during the First Blackout. He now traces fractured glass reels to piece together who he promised to meet at dawn.',
        abilities:
          'Chrono-Resonance: hears faint audio echoes trapped in wet stone and glass when rain hits the street.',
        voiceNotes: 'Measured baritone, crisp diction, subtle pauses before emotional honesty.',
        imagePrompt:
          'Prestige anime character portrait, young male protagonist with tousled silver-white hair, sharp indigo eyes, tailored dark charcoal high-collar jacket with slate blue trim, violet rim lighting on deep midnight backdrop, crisp studio cel-shading.',
        imageUrl: '/src/assets/images/anime_char_ren_1797692379199.jpg',
        imageSource: 'studio',
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: 'char_sora_minami',
        projectId: 'proj_eclipse_aoyama',
        name: 'Sora Minami',
        role: 'Deuteragonist / Strategist',
        age: '18',
        gender: 'Female',
        personality:
          'Incisive, unsentimental on the surface, fiercely loyal underneath. Measures danger in constellations and transit schedules.',
        appearance:
          'Dark plum-violet bobbed hair, keen sapphire eyes, crisp dark navy academy coat with ornate silver geometric clasp and charcoal gloves.',
        backstory:
          'Raised inside the observatory tower overlooking Shibuya’s flooded basin, Sora mapped every anomaly during the missing hour. She recruited Ren because his hearing picks up harmonic shifts her brass instruments miss.',
        abilities:
          'Astral Folding: unfolds geometric star charts that project accurate 3D drift lines through fog and timeline overlaps.',
        voiceNotes: 'Clear alto, brisk analytical cadence that softens during rooftop scenes.',
        imagePrompt:
          'Prestige anime character portrait, young female strategist with dark plum-violet bobbed hair, keen sapphire eyes, dark navy academy coat with silver clasp, holding glowing blue geometric star map, soft cobalt rim lighting, deep obsidian backdrop.',
        imageUrl: '/src/assets/images/anime_char_sora_1797692378664.jpg',
        imageSource: 'studio',
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    episodes: [
      {
        id: 'ep_eclipse_01',
        projectId: 'proj_eclipse_aoyama',
        episodeNumber: 1,
        title: 'The Still Minute Over Canal Four',
        arc: 'Arc I · Rain Glass',
        summary:
          'On a rain-soaked night, Ren repairs a cracked lantern reel and hears an impossible voice calling from the closed shrine bridge. Sora intercepts him on the observatory rooftop just as the city lights shift cobalt.',
        runtimeMinutes: 24,
        status: 'Storyboarded',
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: 'ep_eclipse_02',
        projectId: 'proj_eclipse_aoyama',
        episodeNumber: 2,
        title: 'Paper Lanterns at Low Tide',
        arc: 'Arc I · Rain Glass',
        summary:
          'Following Sora’s star map beneath the elevated rail line, the pair uncover a hidden workshop selling bottled memories to insomniac commuters.',
        runtimeMinutes: 24,
        status: 'Scripted',
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: 'ep_skyward_01',
        projectId: 'proj_skyward_archipelago',
        episodeNumber: 1,
        title: 'Where the Arches Meet the Aurora',
        arc: 'Arc I · Thin Light',
        summary:
          'A winter gale weakens the third viaduct lamp, sending two untested keepers across the cloud chasm before moonset.',
        runtimeMinutes: 26,
        status: 'Outline',
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    scenes: [
      {
        id: 'scn_eclipse_01_01',
        projectId: 'proj_eclipse_aoyama',
        episodeId: 'ep_eclipse_01',
        sceneNumber: 1,
        title: 'Bridge Beneath the Torii',
        location: 'Aoyama Shrine Canal Bridge',
        timeOfDay: 'Midnight Rain',
        description:
          'Rain streaks down over a glistening stone footbridge beneath a weathered torii gate. Paper lanterns cast amber pools against neon violet and cobalt reflections across the wet cobblestones. A lone hooded figure pauses midway, watching the elevated train glide silently through mist.',
        cameraDirection:
          'Slow forward dolly at knee height, wide 24mm anamorphic lens, shallow reflections filling lower third.',
        characterIds: ['char_ren_takahashi', 'char_sora_minami'],
        dialogue: [
          {
            id: 'dlg_1',
            speaker: 'Ren Takahashi',
            direction: 'voiceover, quiet over rain',
            line: 'Every clock in the ward ticks past two-seventeen. Only the puddles remember where the minute went.',
          },
          {
            id: 'dlg_2',
            speaker: 'Sora Minami',
            direction: 'off-screen, footsteps echoing',
            line: 'You’re standing in the splice again, archivist. Don’t look down at the water until the bell fades.',
          },
        ],
        imagePrompt:
          'High-budget modern Japanese anime cinematic film still, rain-soaked elevated shrine bridge over twilight Tokyo canal, violet and cobalt reflections on wet stone, warm paper lanterns, lone figure in dark cloak under umbrella, crisp cel shading.',
        videoPrompt:
          'Slow cinematic push-in across rain-soaked anime shrine bridge at night, gentle ripples in violet and blue puddles, distant elevated train moving smoothly across misty skyline, drifting lantern light.',
        imageUrl: '/src/assets/images/anime_project_cyber_1797692378124.jpg',
        videoUrl: null,
        mediaStatus: 'complete',
        mediaJobId: null,
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: 'scn_eclipse_01_02',
        projectId: 'proj_eclipse_aoyama',
        episodeId: 'ep_eclipse_01',
        sceneNumber: 2,
        title: 'Confession Above the Skyline',
        location: 'Observatory Rooftop Deck',
        timeOfDay: 'Twilight',
        description:
          'Two figures stand across from each other along a chain-link rooftop railing overlooking Tokyo as dusk deepens into cobalt blue and lavender. Wind carries cherry blossom petals diagonally between them while distant tower beacons blink softly.',
        cameraDirection:
          'Symmetric wide side profile framed between rooftop stairwell walls; hold steady for 4 seconds as wind sweeps left-to-right.',
        characterIds: ['char_ren_takahashi', 'char_sora_minami'],
        dialogue: [
          {
            id: 'dlg_3',
            speaker: 'Ren Takahashi',
            direction: 'eyes fixed on the horizon tower',
            line: 'If this map is right, the person who erased my memories left the door unlocked on purpose.',
          },
          {
            id: 'dlg_4',
            speaker: 'Sora Minami',
            direction: 'wind catches her coat sleeve',
            line: 'Then stop trying to remember the lock. Help me find out who is waiting on the other side.',
          },
        ],
        imagePrompt:
          'Cinematic widescreen anime rooftop at twilight overlooking sprawling Tokyo skyline in deep cobalt blue and muted violet, two characters standing apart by the railing, windblown cherry blossom petals, crisp theatrical framing.',
        videoPrompt:
          'Steady wide anime rooftop shot at twilight, windblown cherry blossom petals drifting horizontally across blue-violet skyline, coat and hair swaying gently, glowing distant city tower.',
        imageUrl: '/src/assets/images/anime_scene_rooftop_1797692379461.jpg',
        videoUrl: null,
        mediaStatus: 'complete',
        mediaJobId: null,
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    mediaAssets: [
      {
        id: 'med_seed_1',
        projectId: 'proj_eclipse_aoyama',
        episodeId: 'ep_eclipse_01',
        title: 'Bridge Beneath the Torii',
        targetType: 'scene',
        targetId: 'scn_eclipse_01_01',
        mediaType: 'image',
        prompt: 'Rain-soaked shrine bridge over twilight Tokyo canal',
        provider: 'studio',
        providerJobId: null,
        url: '/src/assets/images/anime_project_cyber_1797692378124.jpg',
        storage: 'local',
        createdAt: NOW,
      },
      {
        id: 'med_seed_2',
        projectId: 'proj_eclipse_aoyama',
        episodeId: 'ep_eclipse_01',
        title: 'Confession Above the Skyline',
        targetType: 'scene',
        targetId: 'scn_eclipse_01_02',
        mediaType: 'image',
        prompt: 'Two characters facing off across a twilight observatory rooftop',
        provider: 'studio',
        providerJobId: null,
        url: '/src/assets/images/anime_scene_rooftop_1797692379461.jpg',
        storage: 'local',
        createdAt: NOW,
      },
    ],
  };
}
