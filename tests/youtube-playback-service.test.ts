import { afterAll, describe, expect, it, vi, type Mock } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  audioUrlExpiresAt,
  volumeToGain,
  YoutubePlaybackService,
} from "../src/application/youtube-playback-service.js";
import type { PlaybackSongCache } from "../src/application/song-cache.js";
import type { YoutubePlaybackResolver } from "../src/application/youtube-playback-service.js";
import type {
  PlaylistExpansion,
  YoutubeTrackMetadata,
} from "../src/media/youtube/yt-dlp.js";
import { SoundCloudDrmError } from "../src/media/soundcloud/public-api.js";
import type { AlternativeSourceResolver } from "../src/media/song-link.js";
import type { FfmpegPlaybackSession } from "../src/audio/ffmpeg-player.js";
import { LoudnessProfiler } from "../src/audio/loudness-profiler.js";
import type { SpotifyResolver } from "../src/media/spotify/api.js";
import type { LyricsResolver } from "../src/media/lyrics.js";
import type { AppleMusicResolver } from "../src/media/apple-music.js";
import type { AudioPlayer } from "../src/audio/audio-player.js";
import type { RhapsodOpusEncoder } from "../src/audio/opus-encoder.js";
import type { DirectUrlResolver } from "../src/media/direct-url.js";
import type { SerializedQueueTrack } from "../src/domain/state-store.js";
import type { PlaybackState } from "../src/domain/state-store.js";
import { AudioUrlCache } from "../src/application/audio-url-cache.js";
import { PlaylistStore } from "../src/application/playlist-store.js";
import type { RedirectResolver } from "../src/media/redirect-resolver.js";
import type { NonMusicSegmentSource } from "../src/media/youtube/non-music-segments.js";

interface TimingCall {
  readonly stage: string;
  readonly cacheHit?: boolean;
  readonly durationMs?: number;
  readonly prefetchStatus?: string;
  readonly segmentsWaitMs?: number;
  readonly urlWaitMs?: number;
}

function setup(
  options: {
    createPlayback?: () => FfmpegPlaybackSession;
    directUrlResolver?: boolean;
    framesSent?: number;
    lyricsResolver?: boolean;
    maxQueueTracks?: number;
    maxTracksPerUser?: number;
    metrics?: {
      bufferedBytes: number;
      firstFrameDelayMs?: number;
      lastAudioFrameAt?: number;
      framesSent: number;
      maxBufferedBytes: number;
      rebufferEvents: number;
      underruns: number;
    };
    loudnessProfiler?: LoudnessProfiler;
    nonMusicSegments?: NonMusicSegmentSource;
    songCache?: PlaybackSongCache;
    prewarmNext?: boolean;
    restoredState?: {
      autoplay?: boolean;
      loopMode?: "off" | "queue" | "track";
      queue?: readonly SerializedQueueTrack[];
      volumePercent?: number;
    };
    soundcloudResolver?: boolean;
    spotifyResolver?: boolean;
    stateStore?: boolean;
    playlistStore?: PlaylistStore;
    redirectResolver?: RedirectResolver;
    tuneInStreamUrl?: (url: string) => Promise<string | undefined>;
    appleMusicResolver?: AppleMusicResolver;
    audioUrlCache?: AudioUrlCache;
    proxyUrl?: string;
    autoplayProfile?: {
      artistScores(): ReadonlyMap<string, number>;
      tasteProfile(uid: string): {
        artistScores: ReadonlyMap<string, number>;
        tokenScores: ReadonlyMap<string, number>;
      };
      recentArtists(limit: number): readonly string[];
      recentSeeds?(limit: number): readonly {
        artist?: string;
        id: string;
        title: string;
      }[];
      lastRequesterUid?(): string | undefined;
      classicSeeds?(limit: number): readonly {
        artist?: string;
        id: string;
        score: number;
        title: string;
      }[];
      channelArtistSeeds?(limit: number): readonly {
        artist?: string;
        id: string;
        title: string;
      }[];
      hasHeard?(id: string): boolean;
    };
    autoplayTimeoutMs?: number;
    relatedVideoId?: (seedVideoId: string) => Promise<string | undefined>;
  } = {},
) {
  const stopSession = vi.fn();
  const playbackResolvers: Array<() => void> = [];
  const sessionSetVolumeMocks: Mock<(gain: number) => void>[] = [];
  const createPlayback =
    options.createPlayback ??
    vi.fn((): FfmpegPlaybackSession => {
      const setVolume = vi.fn<(gain: number) => void>();
      sessionSetVolumeMocks.push(setVolume);
      return {
        done: new Promise<void>((resolve) => playbackResolvers.push(resolve)),
        player: {
          metrics: options.metrics ?? {
            bufferedBytes: 0,
            framesSent: options.framesSent ?? 1,
            maxBufferedBytes: 3_840,
            rebufferEvents: 0,
            underruns: 0,
          },
          setVolume,
        } as unknown as AudioPlayer,
        stop: stopSession,
      };
    });
  const resolver = {
    getAudioUrl: vi.fn(() => Promise.resolve("https://media.example/audio")),
    getAudioUrlFromUrl: vi.fn(() =>
      Promise.resolve("https://media.example/audio"),
    ),
    getTrack: vi.fn((resource: { id: string }): Promise<YoutubeTrackMetadata> =>
      Promise.resolve({
        audioUrl: `https://media.example/${resource.id}`,
        id: resource.id,
        title: `Track ${resource.id}`,
        webpageUrl: `https://www.youtube.com/watch?v=${resource.id}`,
      }),
    ),
    getTrackFromUrl: vi.fn((url: string): Promise<YoutubeTrackMetadata> =>
      Promise.resolve({
        audioUrl: "https://media.example/soundcloud-track",
        id: "soundcloud-track",
        title: "SoundCloud Track",
        webpageUrl: url,
      }),
    ),
    search: vi.fn((query: string): Promise<YoutubeTrackMetadata> =>
      Promise.resolve({
        audioUrl: "https://media.example/search-result",
        id: "search-result",
        title: `Search ${query}`,
        webpageUrl: "https://www.youtube.com/watch?v=search-result",
      }),
    ),
    searchMany: vi.fn((query: string): Promise<YoutubeTrackMetadata[]> =>
      Promise.resolve([
        {
          audioUrl: "https://media.example/search-result",
          id: "search-result",
          title: `Search ${query}`,
          webpageUrl: "https://www.youtube.com/watch?v=search-result",
        },
        {
          audioUrl: "https://media.example/search-result-2",
          id: "search-result-2",
          title: `Search ${query} 2`,
          webpageUrl: "https://www.youtube.com/watch?v=search-result-2",
        },
      ]),
    ),
    expandPlaylist: vi.fn<YoutubePlaybackResolver["expandPlaylist"]>(() =>
      Promise.resolve({ tracks: [] }),
    ),
    invalidateAudioUrl: vi.fn(() => Promise.resolve(true)),
  };
  const encoder: RhapsodOpusEncoder = {
    close: vi.fn(),
    encode: vi.fn(),
    pcmFrameBytes: 3_840,
  };
  const alternativeResolver = {
    findAlternative: vi.fn<AlternativeSourceResolver["findAlternative"]>(() =>
      Promise.resolve({
        provider: "youtube" as const,
        url: "https://youtu.be/fallback",
      }),
    ),
  };
  const soundcloudResolver = {
    getAudioUrl: vi.fn(() =>
      Promise.resolve("https://media.example/soundcloud-api"),
    ),
    getTrack: vi.fn<() => Promise<YoutubeTrackMetadata>>(() =>
      Promise.reject(
        new Error("No se pudo conectar con SoundCloud. Probá de nuevo."),
      ),
    ),
    searchTracks: vi.fn(() =>
      Promise.resolve([
        {
          artist: "Duki",
          durationSeconds: 180,
          id: "soundcloud:99",
          title: "Rockstar",
          url: "https://soundcloud.com/duki/rockstar",
        },
      ]),
    ),
    match: vi.fn((input: string) => input.includes("soundcloud.com")),
    name: "soundcloud",
  };
  const onPlaybackError = vi.fn();
  const onPlaybackFinished = vi.fn();
  const onPlaybackStarted = vi.fn();
  const onTiming = vi.fn<(timing: TimingCall) => void>();
  const spotifyResolver = options.spotifyResolver
    ? {
        expandAlbum: vi.fn<SpotifyResolver["expandAlbum"]>(() =>
          Promise.resolve({ tracks: [], total: 0 }),
        ),
        expandPlaylist: vi.fn<SpotifyResolver["expandPlaylist"]>(() =>
          Promise.resolve({ tracks: [], total: 0 }),
        ),
        getTrack: vi.fn(() =>
          Promise.resolve({
            artist: "Duki",
            durationSeconds: 180,
            id: "abc123",
            title: "Rockstar",
          }),
        ),
        name: "spotify",
      }
    : undefined;
  const directUrlResolverMocks = {
    getAudioUrl: vi.fn((url: string) => Promise.resolve(url)),
    getTrack: vi.fn(() =>
      Promise.resolve({
        id: "direct-1",
        title: "Radio: ice1.somafm.com",
        webpageUrl: "https://ice1.somafm.com/groovesalad-128-mp3",
      }),
    ),
    match: vi.fn(() => Promise.resolve(true)),
  };
  const directUrlResolver: DirectUrlResolver = {
    ...directUrlResolverMocks,
    name: "direct-url",
  };
  const directUrlResolverMock = options.directUrlResolver
    ? directUrlResolver
    : undefined;
  const lyricsResolver = options.lyricsResolver
    ? {
        search: vi.fn<LyricsResolver["search"]>(() =>
          Promise.resolve({
            plainLyrics: "Letra de prueba",
            title: "Rockstar",
          }),
        ),
      }
    : undefined;
  const stateStore = options.stateStore
    ? {
        load: vi.fn(
          () =>
            options.restoredState ?? {
              loopMode: "track" as const,
              volumePercent: 30,
            },
        ),
        save: vi.fn<(state: PlaybackState) => void>(),
        flush: vi.fn(() => Promise.resolve()),
      }
    : undefined;
  const createPcmStreamMock: Mock | undefined = options.prewarmNext
    ? vi.fn((): unknown => ({
        process: {
          exitCode: null,
          signalCode: null,
          kill: () => true,
          on: () => undefined,
          once: () => undefined,
          stderr: { on: () => undefined },
          stdout: { pipe: () => undefined, unpipe: () => undefined },
        },
        stop: vi.fn(),
        stream: {
          on: () => undefined,
          once: () => undefined,
          pipe: () => undefined,
          destroy: () => undefined,
        },
      }))
    : undefined;
  const service = new YoutubePlaybackService({
    createPlayback,
    ...(createPcmStreamMock === undefined
      ? {}
      : { createPcmStream: createPcmStreamMock as never }),
    encoder,
    onPlaybackError,
    onPlaybackFinished,
    onPlaybackStarted,
    onTiming,
    output: { sendVoiceFrame: vi.fn() },
    resolver,
    alternativeResolver,
    ...(options.soundcloudResolver ? { soundcloudResolver } : {}),
    ...(directUrlResolverMock
      ? { directUrlResolver: directUrlResolverMock }
      : {}),
    ...(spotifyResolver ? { spotifyResolver } : {}),
    ...(lyricsResolver ? { lyricsResolver } : {}),
    ...(stateStore ? { stateStore } : {}),
    ...(options.playlistStore ? { playlistStore: options.playlistStore } : {}),
    ...(options.redirectResolver
      ? { redirectResolver: options.redirectResolver }
      : {}),
    ...(options.tuneInStreamUrl
      ? { tuneInStreamUrl: options.tuneInStreamUrl }
      : {}),
    ...(options.appleMusicResolver
      ? { appleMusicResolver: options.appleMusicResolver }
      : {}),
    ...(options.audioUrlCache ? { audioUrlCache: options.audioUrlCache } : {}),
    ...(options.maxQueueTracks
      ? { maxQueueTracks: options.maxQueueTracks }
      : {}),
    ...(options.maxTracksPerUser
      ? { maxTracksPerUser: options.maxTracksPerUser }
      : {}),
    ...(options.prewarmNext ? { prewarmNext: true } : {}),
    ...(options.loudnessProfiler
      ? { loudnessProfiler: options.loudnessProfiler }
      : {}),
    ...(options.proxyUrl === undefined ? {} : { proxyUrl: options.proxyUrl }),
    ...(options.nonMusicSegments
      ? { nonMusicSegments: options.nonMusicSegments }
      : {}),
    ...(options.songCache ? { songCache: options.songCache } : {}),
    ...(options.autoplayProfile
      ? {
          autoplayProfile: {
            recentSeeds: () => [] as const,
            lastRequesterUid: () => undefined,
            ...options.autoplayProfile,
          },
        }
      : {}),
    ...(options.autoplayTimeoutMs === undefined
      ? {}
      : { autoplayTimeoutMs: options.autoplayTimeoutMs }),
    // Autoplay now plans while the last queued track plays; without a stub
    // that plan would reach the real innertube endpoint.
    relatedVideoId:
      options.relatedVideoId ?? (() => Promise.resolve(undefined)),
  });
  return {
    alternativeResolver,
    createPlayback,
    createPcmStreamMock,
    directUrlResolverMocks,
    lyricsResolver,
    onPlaybackError,
    onPlaybackFinished,
    onPlaybackStarted,
    onTiming,
    playbackResolvers,
    resolver,
    service,
    sessionSetVolumeMocks,
    soundcloudResolver,
    spotifyResolver,
    stateStore,
    stopSession,
  };
}

// Every finished play that started reports its latency indicators.
const PLAY_KPIS: unknown = expect.objectContaining({
  coldStart: expect.any(Boolean) as unknown,
  prewarmed: expect.any(Boolean) as unknown,
});

describe("audioUrlExpiresAt", () => {
  it("parses the query-style expire parameter", () => {
    const expiresAt = audioUrlExpiresAt(
      "https://rr5.example/videoplayback?expire=2000000000&ei=x",
    );
    expect(expiresAt).toBe(2_000_000_000_000 - 60_000);
  });

  it("parses the path-style expire segment of manifest URLs", () => {
    const expiresAt = audioUrlExpiresAt(
      "https://manifest.example/api/manifest/hls_playlist/expire/2000000000/ei/x",
    );
    expect(expiresAt).toBe(2_000_000_000_000 - 60_000);
  });

  it("falls back to an hour TTL without an expire value", () => {
    // URLs without an expire parameter (SoundCloud CDN, direct streams)
    // typically outlive the old 10-minute fallback by far.
    const before = Date.now();
    const expiresAt = audioUrlExpiresAt("https://media.example/audio");
    expect(expiresAt).toBeGreaterThan(before);
    expect(expiresAt).toBeLessThan(before + 61 * 60_000);
  });
});

describe("YoutubePlaybackService", () => {
  it("queues the first resolved YouTube search result", async () => {
    const { resolver, service } = setup();

    const track = await service.enqueueSearch("duki rockstar", "user-1");

    expect(resolver.search).toHaveBeenCalledWith(
      "duki rockstar",
      undefined,
      "duki",
    );
    expect(track).toMatchObject({
      id: "search-result",
      requestedBy: "user-1",
      title: "Search duki rockstar",
    });
  });

  it("queues a ranked search result by one-based index", async () => {
    const { resolver, service } = setup();

    const track = await service.enqueueSearchIndex(
      "duki rockstar",
      2,
      "user-1",
    );

    expect(resolver.searchMany).toHaveBeenCalledWith(
      "duki rockstar",
      undefined,
      5,
      "duki",
    );
    expect(track).toMatchObject({
      id: "search-result-2",
      title: "Search duki rockstar 2",
    });
  });

  it("rejects an out-of-range search index", async () => {
    const { service } = setup();

    await expect(
      service.enqueueSearchIndex("duki rockstar", 9, "user-1"),
    ).rejects.toThrow("No hay resultado 9");
  });

  it("returns lyrics for the current track, parsed from its title", async () => {
    const { lyricsResolver, resolver, service } = setup({
      lyricsResolver: true,
    });
    resolver.getTrack.mockResolvedValueOnce({
      audioUrl: "https://media.example/lyrics-track",
      id: "lyrics-track",
      title: "Duki - Rockstar (Official Video)",
      webpageUrl: "https://www.youtube.com/watch?v=lyrics-track",
    });

    await service.enqueue("https://youtu.be/lyrics-track", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    const lyrics = await service.getLyrics();

    expect(lyricsResolver!.search).toHaveBeenCalledWith("Duki", "Rockstar");
    expect(lyrics).toMatchObject({ plainLyrics: "Letra de prueba" });
  });

  it("returns undefined for lyrics when nothing is playing", async () => {
    const { lyricsResolver, service } = setup({ lyricsResolver: true });

    expect(await service.getLyrics()).toBeUndefined();
    expect(lyricsResolver!.search).not.toHaveBeenCalled();
  });

  it("returns undefined for lyrics when the resolver has none", async () => {
    const { lyricsResolver, service } = setup({ lyricsResolver: true });
    lyricsResolver!.search.mockResolvedValueOnce(undefined);
    await service.enqueue("https://youtu.be/abc123", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    expect(await service.getLyrics()).toBeUndefined();
  });

  it("returns undefined for lyrics when no lyrics resolver is configured", async () => {
    const { service } = setup();
    await service.enqueue("https://youtu.be/abc123", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    expect(await service.getLyrics()).toBeUndefined();
  });

  it("resolves metadata, queues a track, and resolves audio at playback time", async () => {
    const { createPlayback, onPlaybackStarted, resolver, service } = setup();

    const track = await service.enqueue("https://youtu.be/abc123", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    expect(track.title).toBe("Track abc123");
    expect(service.current).toEqual(track);
    expect(resolver.getAudioUrlFromUrl).not.toHaveBeenCalled();
    expect(createPlayback).toHaveBeenCalledWith(
      "https://media.example/abc123",
      expect.anything(),
      expect.anything(),
      expect.anything(),
    );
    expect(onPlaybackStarted).toHaveBeenCalledWith(track);
  });

  it("reports prefetchStatus in-flight while the prefetch promise is pending", async () => {
    const { createPlayback, onTiming, resolver, service } = setup();
    resolver.getTrack.mockResolvedValueOnce({
      id: "abc123",
      title: "Track abc123",
      webpageUrl: "https://www.youtube.com/watch?v=abc123",
    });
    let resolveAudio!: (url: string) => void;
    const pending = new Promise<string>((resolve) => {
      resolveAudio = resolve;
    });
    resolver.getAudioUrlFromUrl.mockReturnValue(pending);

    await service.enqueue("https://youtu.be/abc123", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    const audioUrlCalls = () =>
      onTiming.mock.calls
        .map((call) => call[0])
        .filter((timing) => timing.stage === "audio-url");
    expect(resolver.getAudioUrlFromUrl).toHaveBeenCalled();
    expect(audioUrlCalls()).toHaveLength(0);

    resolveAudio("https://media.example/audio");
    await new Promise((resolve) => setImmediate(resolve));

    expect(createPlayback).toHaveBeenCalled();
    const timing = audioUrlCalls().at(-1);
    expect(timing?.cacheHit).toBe(true);
    expect(timing?.prefetchStatus).toBe("in-flight");
  });

  it("reports prefetchStatus hit when the prefetch resolves before playback", async () => {
    const { onTiming, playbackResolvers, resolver, service } = setup();
    resolver.getTrack.mockResolvedValueOnce({
      id: "abc123",
      title: "Track abc123",
      webpageUrl: "https://www.youtube.com/watch?v=abc123",
    });
    let resolveAudio!: (url: string) => void;
    resolver.getAudioUrlFromUrl.mockReturnValueOnce(
      new Promise<string>((resolve) => {
        resolveAudio = resolve;
      }),
    );

    await service.enqueue("https://youtu.be/abc123", "user-1");
    await new Promise((resolve) => setImmediate(resolve));
    resolveAudio("https://media.example/audio");
    await new Promise((resolve) => setImmediate(resolve));
    playbackResolvers.shift()?.();

    service.seek(0);
    await new Promise((resolve) => setImmediate(resolve));

    const audioUrlTimings = onTiming.mock.calls
      .map((call) => call[0])
      .filter((timing) => timing.stage === "audio-url");
    expect(audioUrlTimings.at(-1)?.cacheHit).toBe(true);
    expect(audioUrlTimings.at(-1)?.prefetchStatus).toBe("hit");
  });

  it("reports the audio URL wait apart from the SponsorBlock wait", async () => {
    const { onTiming, service } = setup({
      nonMusicSegments: {
        boundsFor: () =>
          new Promise((resolve) => setTimeout(() => resolve(undefined), 60)),
      },
    });

    await service.enqueue("https://youtu.be/abc123", "user-1");
    await new Promise((resolve) => setTimeout(resolve, 100));

    const timing = onTiming.mock.calls
      .map((call) => call[0])
      .find((call) => call.stage === "audio-url");
    expect(timing?.segmentsWaitMs).toBeGreaterThanOrEqual(50);
    expect(timing?.urlWaitMs).toBeLessThan(50);
    expect(timing?.durationMs).toBeGreaterThanOrEqual(50);
  });

  it("leaves the SponsorBlock wait out when no lookup is configured", async () => {
    const { onTiming, service } = setup();

    await service.enqueue("https://youtu.be/abc123", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    const timing = onTiming.mock.calls
      .map((call) => call[0])
      .find((call) => call.stage === "audio-url");
    expect(timing?.urlWaitMs).toBeGreaterThanOrEqual(0);
    expect(timing).not.toHaveProperty("segmentsWaitMs");
  });

  it("reports prefetchStatus not-applicable for inline-cached audio URLs", async () => {
    const { onTiming, service } = setup();

    await service.enqueue("https://youtu.be/abc123", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    const timing = onTiming.mock.calls.at(-1)?.[0] as {
      prefetchStatus?: string;
    };
    expect(timing.prefetchStatus).toBe("not-applicable");
  });

  it("queues and plays a SoundCloud track through the shared resolver", async () => {
    const { resolver, service } = setup();

    const track = await service.enqueue(
      "https://soundcloud.com/artist/track",
      "user-1",
    );

    expect(resolver.getTrackFromUrl).toHaveBeenCalledWith(
      "https://soundcloud.com/artist/track",
    );
    expect(track).toMatchObject({
      id: "soundcloud-track",
      source: "https://soundcloud.com/artist/track",
      title: "SoundCloud Track",
    });
  });

  it("falls back to YouTube when SoundCloud reports DRM", async () => {
    const { resolver, service } = setup();
    resolver.getTrackFromUrl
      .mockRejectedValueOnce(new Error("This video is DRM protected"))
      .mockResolvedValueOnce({
        id: "fallback",
        title: "Fallback Track",
        webpageUrl: "https://www.youtube.com/watch?v=fallback",
      });

    const track = await service.enqueue(
      "https://soundcloud.com/artist/track",
      "user-1",
    );

    expect(resolver.getTrackFromUrl).toHaveBeenNthCalledWith(
      2,
      "https://youtu.be/fallback",
    );
    expect(track).toMatchObject({
      alternativeProvider: "youtube",
      title: "Fallback Track",
    });
  });

  it("falls back to yt-dlp when the public SoundCloud API is unavailable", async () => {
    const { resolver, service } = setup({ soundcloudResolver: true });

    const track = await service.enqueue(
      "https://soundcloud.com/artist/track",
      "user-1",
    );

    expect(resolver.getTrackFromUrl).toHaveBeenCalledWith(
      "https://soundcloud.com/artist/track",
    );
    expect(track.title).toBe("SoundCloud Track");
  });

  it("enqueues the top SoundCloud result for preferred-source search", async () => {
    const { service, soundcloudResolver } = setup({
      soundcloudResolver: true,
    });

    const track = await service.enqueueSoundcloudSearch(
      "duki rockstar",
      "user-1",
      "uid-1",
    );

    expect(soundcloudResolver.searchTracks).toHaveBeenCalledWith(
      "duki rockstar",
      5,
    );
    expect(track).toMatchObject({
      id: "soundcloud:99",
      requestedBy: "user-1",
      requestedByUid: "uid-1",
      source: "https://soundcloud.com/duki/rockstar",
      title: "Duki - Rockstar",
    });
  });

  it("reports an empty SoundCloud search instead of guessing", async () => {
    const { service, soundcloudResolver } = setup({
      soundcloudResolver: true,
    });
    soundcloudResolver.searchTracks.mockResolvedValueOnce([]);

    await expect(
      service.enqueueSoundcloudSearch("zzz no existe", "user-1"),
    ).rejects.toThrow("No encontré esa búsqueda en SoundCloud");
  });

  it("advances to the next track when playback completes", async () => {
    const { onPlaybackFinished, playbackResolvers, resolver, service } =
      setup();
    resolver.getTrack.mockImplementation((resource: { id: string }) =>
      Promise.resolve({
        ...(resource.id === "first"
          ? { audioUrl: "https://media.example/first" }
          : {}),
        id: resource.id,
        title: `Track ${resource.id}`,
        webpageUrl: `https://www.youtube.com/watch?v=${resource.id}`,
      }),
    );
    await service.enqueue("https://youtu.be/first", "user-1");
    await service.enqueue("https://youtu.be/second", "user-2");
    await new Promise((resolve) => setImmediate(resolve));

    expect(resolver.getAudioUrlFromUrl).toHaveBeenCalledWith(
      "https://www.youtube.com/watch?v=second",
      expect.any(AbortSignal),
    );

    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));

    expect(service.current?.id).toBe("second");
    expect(onPlaybackFinished).toHaveBeenCalledWith(
      expect.objectContaining({ id: "first" }),
      expect.anything(),
      "completed",
      PLAY_KPIS,
    );
  });

  it("jumps to a queue position, dropping the tracks in between", async () => {
    const { onPlaybackFinished, playbackResolvers, service } = setup();
    await service.enqueue("https://youtu.be/first", "user-1");
    await service.enqueue("https://youtu.be/second", "user-1");
    await service.enqueue("https://youtu.be/third", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    service.jumpTo(2);
    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));

    expect(service.current?.id).toBe("third");
    expect(service.queue()).toHaveLength(0);
    expect(onPlaybackFinished).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: "first" }),
      expect.anything(),
      "skipped",
      PLAY_KPIS,
    );
  });

  it("rejects jumps outside the queue", () => {
    const { service } = setup();
    expect(() => service.jumpTo(0)).toThrow("Usá: !jump <posición>");
    expect(() => service.jumpTo(2)).toThrow(
      "No existe esa posición en la cola.",
    );
  });

  it("picks an autoplay track from the mix using the profile", async () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0.99);
    try {
      const { resolver, service } = setup({
        autoplayProfile: {
          artistScores: () => new Map(),
          tasteProfile: (uid: string) => ({
            artistScores: uid === "uid-1" ? new Map([["duki", 5]]) : new Map(),
            tokenScores: new Map<string, number>(),
          }),
          recentArtists: () => [],
        },
      });
      await service.enqueue("https://youtu.be/seedvideo11", "user-1", "uid-1");
      await new Promise((resolve) => setImmediate(resolve));
      resolver.expandPlaylist.mockResolvedValueOnce({
        tracks: [
          {
            id: "mix11111111",
            title: "Unknown - Mix One",
            webpageUrl: "https://www.youtube.com/watch?v=mix11111111",
          },
          {
            id: "mix22222222",
            title: "Duki - Mix Two",
            webpageUrl: "https://www.youtube.com/watch?v=mix22222222",
          },
        ],
      });

      const pick = await service.resolveAutoplayTrack();

      expect(resolver.expandPlaylist).toHaveBeenCalledWith(
        { id: "RDseedvideo11", type: "playlist" },
        25,
      );
      expect(pick).toMatchObject({
        id: "mix22222222",
        requestedBy: "Autoplay",
        requestedByUid: "autoplay",
        source: "https://www.youtube.com/watch?v=mix22222222",
        title: "Duki - Mix Two",
      });
    } finally {
      random.mockRestore();
    }
  });

  it("brings back a channel classic when the similar bucket has no seed", async () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    try {
      const { resolver, service } = setup({
        autoplayProfile: {
          artistScores: () => new Map(),
          tasteProfile: () => ({
            artistScores: new Map(),
            tokenScores: new Map<string, number>(),
          }),
          recentArtists: () => [],
          classicSeeds: () => [
            { artist: "Soda", id: "classicAAAA", score: 9, title: "Soda - A" },
          ],
          channelArtistSeeds: () => [],
          hasHeard: () => true,
        },
      });
      resolver.getTrack.mockResolvedValueOnce({
        durationSeconds: 245,
        id: "classicAAAA",
        title: "Soda - A",
        webpageUrl: "https://www.youtube.com/watch?v=classicAAAA",
      });

      const pick = await service.resolveAutoplayTrack();

      // Metadata is re-read so a deleted video is skipped and the duration
      // keeps the track out of live-radio handling.
      expect(resolver.getTrack).toHaveBeenCalledWith({
        id: "classicAAAA",
        type: "video",
      });
      expect(pick).toMatchObject({
        durationSeconds: 245,
        id: "classicAAAA",
        requestedByUid: "autoplay",
        source: "https://www.youtube.com/watch?v=classicAAAA",
      });
    } finally {
      random.mockRestore();
    }
  });

  it("discovers tracks the channel never heard from its favorite artists", async () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0.99);
    try {
      const { resolver, service } = setup({
        autoplayProfile: {
          artistScores: () => new Map([["soda", 4]]),
          tasteProfile: () => ({
            artistScores: new Map(),
            tokenScores: new Map<string, number>(),
          }),
          recentArtists: () => [],
          classicSeeds: () => [],
          channelArtistSeeds: () => [
            { artist: "Soda", id: "sodaseedsoD", title: "Soda - Seed" },
          ],
          hasHeard: (id: string) => id === "heardheardH",
        },
      });
      resolver.expandPlaylist.mockResolvedValueOnce({
        tracks: [
          {
            id: "heardheardH",
            title: "Soda - Already Heard",
            webpageUrl: "https://www.youtube.com/watch?v=heardheardH",
          },
          {
            id: "newnewnewnN",
            title: "Soda - New One",
            webpageUrl: "https://www.youtube.com/watch?v=newnewnewnN",
          },
        ],
      });

      const pick = await service.resolveAutoplayTrack();

      expect(resolver.expandPlaylist).toHaveBeenCalledWith(
        { id: "RDsodaseedsoD", type: "playlist" },
        25,
      );
      expect(pick?.id).toBe("newnewnewnN");
    } finally {
      random.mockRestore();
    }
  });

  it("reuses a fetched mix instead of calling yt-dlp every turn", async () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0.99);
    try {
      const { resolver, service } = setup({
        autoplayProfile: {
          artistScores: () => new Map(),
          tasteProfile: () => ({
            artistScores: new Map(),
            tokenScores: new Map<string, number>(),
          }),
          recentArtists: () => [],
        },
      });
      await service.enqueue("https://youtu.be/seedvideo11", "user-1", "uid-1");
      await new Promise((resolve) => setImmediate(resolve));
      resolver.expandPlaylist.mockResolvedValue({
        tracks: ["mixAAAAAAAA", "mixBBBBBBBB", "mixCCCCCCCC"].map((id) => ({
          id,
          title: `Artist ${id} - Song`,
          webpageUrl: `https://www.youtube.com/watch?v=${id}`,
        })),
      });

      await service.resolveAutoplayTrack();
      await service.resolveAutoplayTrack();

      expect(resolver.expandPlaylist).toHaveBeenCalledTimes(1);
    } finally {
      random.mockRestore();
    }
  });

  it("returns undefined without playable seeds", async () => {
    const { resolver, service } = setup();

    await expect(service.resolveAutoplayTrack()).resolves.toBeUndefined();
    expect(resolver.expandPlaylist).not.toHaveBeenCalled();
  });

  it("seeds autoplay from persisted listening history after a restart", async () => {
    // A fresh process has no in-memory history; the persisted store must
    // still drive the rotation instead of leaving autoplay silent.
    const random = vi.spyOn(Math, "random").mockReturnValue(0.99);
    try {
      const tasteProfile = vi.fn(() => ({
        artistScores: new Map<string, number>(),
        tokenScores: new Map<string, number>(),
      }));
      const { resolver, service } = setup({
        autoplayProfile: {
          artistScores: () => new Map(),
          tasteProfile,
          recentArtists: () => [],
          recentSeeds: () => [
            {
              artist: "Duki",
              id: "oldvideo111",
              title: "Duki - Old Choice",
            },
          ],
          lastRequesterUid: () => "uid-9",
        },
      });
      resolver.expandPlaylist.mockResolvedValueOnce({
        tracks: [
          {
            id: "mix11111111",
            title: "Duki - Mix One",
            webpageUrl: "https://www.youtube.com/watch?v=mix11111111",
          },
        ],
      });

      const pick = await service.resolveAutoplayTrack();

      expect(resolver.expandPlaylist).toHaveBeenCalledWith(
        { id: "RDoldvideo111", type: "playlist" },
        25,
      );
      expect(pick).toMatchObject({
        id: "mix11111111",
        requestedBy: "Autoplay",
        title: "Duki - Mix One",
      });
      expect(tasteProfile).toHaveBeenCalledWith("uid-9");
    } finally {
      random.mockRestore();
    }
  });

  it("falls back to the related video when the mix is empty", async () => {
    const { resolver, service } = setup({
      relatedVideoId: () => Promise.resolve("rel11111111"),
    });
    await service.enqueue("https://youtu.be/seedvideo11", "user-1", "uid-1");
    await new Promise((resolve) => setImmediate(resolve));
    resolver.expandPlaylist.mockResolvedValueOnce({ tracks: [] });
    resolver.getTrackFromUrl.mockResolvedValueOnce({
      audioUrl: "https://media.example/rel",
      id: "rel11111111",
      title: "Related Song",
      webpageUrl: "https://www.youtube.com/watch?v=rel11111111",
    });

    const pick = await service.resolveAutoplayTrack();

    expect(pick).toMatchObject({
      requestedBy: "Autoplay",
      title: "Related Song",
    });
  });

  it("continues with an autoplay pick when the queue empties", async () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0.99);
    try {
      const { playbackResolvers, resolver, service } = setup({
        autoplayProfile: {
          artistScores: () => new Map(),
          tasteProfile: () => ({
            artistScores: new Map<string, number>(),
            tokenScores: new Map<string, number>(),
          }),
          recentArtists: () => [],
        },
      });
      service.setAutoplay(true);
      resolver.expandPlaylist.mockResolvedValue({
        tracks: [
          {
            id: "mix11111111",
            title: "Mix One",
            webpageUrl: "https://www.youtube.com/watch?v=mix11111111",
          },
        ],
      });
      await service.enqueue("https://youtu.be/seedvideo11", "user-1", "uid-1");
      await new Promise((resolve) => setImmediate(resolve));
      playbackResolvers[0]?.();
      await new Promise((resolve) => setImmediate(resolve));
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(service.current?.requestedBy).toBe("Autoplay");
      expect(service.current?.id).toBe("mix11111111");
    } finally {
      random.mockRestore();
    }
  });

  it("picks and prepares the autoplay track while the last queued one plays", async () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0.99);
    try {
      const { onPlaybackFinished, playbackResolvers, resolver, service } =
        setup({
          autoplayProfile: {
            artistScores: () => new Map(),
            tasteProfile: () => ({
              artistScores: new Map<string, number>(),
              tokenScores: new Map<string, number>(),
            }),
            recentArtists: () => [],
          },
        });
      resolver.expandPlaylist.mockResolvedValue({
        tracks: [
          {
            id: "mix11111111",
            title: "Mix One",
            webpageUrl: "https://www.youtube.com/watch?v=mix11111111",
          },
        ],
      });
      service.setAutoplay(true);
      await new Promise((resolve) => setImmediate(resolve));
      const plan = vi.spyOn(service, "planAutoplayTrack");
      await service.enqueue("https://youtu.be/seedvideo11", "user-1", "uid-1");
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(service.current?.id).toBe("seedvideo11");
      expect(plan).toHaveBeenCalledTimes(1);
      expect(resolver.getAudioUrlFromUrl).toHaveBeenCalledWith(
        "https://www.youtube.com/watch?v=mix11111111",
        expect.anything(),
      );

      playbackResolvers[0]?.();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(service.current?.id).toBe("mix11111111");
      // The mix track plans its own successor; the handoff used the plan.
      expect(plan).toHaveBeenCalledTimes(2);

      playbackResolvers[1]?.();
      await new Promise((resolve) => setImmediate(resolve));
      const kpis = (
        onPlaybackFinished.mock.calls.find(
          (call) => (call[0] as { id: string }).id === "mix11111111",
        ) as unknown[] | undefined
      )?.[3] as { autoplayPickMs?: number } | undefined;
      expect(kpis?.autoplayPickMs).toBeLessThan(10);
    } finally {
      random.mockRestore();
    }
  });

  it("prewarms the planned autoplay track like a queued one", async () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0.99);
    try {
      const { createPcmStreamMock, resolver, service } = setup({
        autoplayProfile: {
          artistScores: () => new Map(),
          tasteProfile: () => ({
            artistScores: new Map<string, number>(),
            tokenScores: new Map<string, number>(),
          }),
          recentArtists: () => [],
        },
        framesSent: 4000,
        prewarmNext: true,
      });
      resolver.expandPlaylist.mockResolvedValue({
        tracks: [
          {
            durationSeconds: 200,
            id: "mix11111111",
            title: "Mix One",
            webpageUrl: "https://www.youtube.com/watch?v=mix11111111",
          },
        ],
      });
      service.setAutoplay(true);
      await new Promise((resolve) => setImmediate(resolve));
      await service.enqueue("https://youtu.be/seedvideo11", "user-1", "uid-1");
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(createPcmStreamMock).toHaveBeenCalledTimes(1);
    } finally {
      random.mockRestore();
    }
  });

  it("picks again when the track the plan was made during is skipped", async () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0.99);
    try {
      const { playbackResolvers, resolver, service } = setup({
        autoplayProfile: {
          artistScores: () => new Map(),
          tasteProfile: () => ({
            artistScores: new Map<string, number>(),
            tokenScores: new Map<string, number>(),
          }),
          recentArtists: () => [],
        },
      });
      resolver.expandPlaylist.mockResolvedValue({
        tracks: [
          {
            id: "mix11111111",
            title: "Mix One",
            webpageUrl: "https://www.youtube.com/watch?v=mix11111111",
          },
        ],
      });
      service.setAutoplay(true);
      await new Promise((resolve) => setImmediate(resolve));
      const plan = vi.spyOn(service, "planAutoplayTrack");
      await service.enqueue("https://youtu.be/seedvideo11", "user-1", "uid-1");
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(plan).toHaveBeenCalledTimes(1);

      service.skip();
      playbackResolvers[0]?.();
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(service.current?.id).toBe("mix11111111");
      // Seed plan, the fresh pick after the skip, and the mix's own plan.
      expect(plan).toHaveBeenCalledTimes(3);
    } finally {
      random.mockRestore();
    }
  });

  it("leaves the autoplay rotation alone until a plan is committed", async () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    try {
      const { resolver, service } = setup({
        autoplayProfile: {
          artistScores: () => new Map(),
          tasteProfile: () => ({
            artistScores: new Map(),
            tokenScores: new Map<string, number>(),
          }),
          recentArtists: () => [],
          recentSeeds: () => [{ id: "seedvideo11", title: "Seed - Song" }],
          classicSeeds: () => [
            { artist: "Soda", id: "classicAAAA", score: 9, title: "Soda - A" },
          ],
          channelArtistSeeds: () => [],
          hasHeard: () => true,
        },
      });
      resolver.expandPlaylist.mockResolvedValue({
        tracks: [
          {
            id: "mix11111111",
            title: "Mix - One",
            webpageUrl: "https://www.youtube.com/watch?v=mix11111111",
          },
        ],
      });

      const first = await service.planAutoplayTrack();
      const unused = await service.planAutoplayTrack();
      expect(first?.track.id).toBe("mix11111111");
      expect(unused?.track.id).toBe("mix11111111");

      unused?.commit();
      const next = await service.planAutoplayTrack();
      expect(next?.track.id).toBe("classicAAAA");
    } finally {
      random.mockRestore();
    }
  });

  it("reports how long autoplay took to pick the next track", async () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0.99);
    try {
      const { onPlaybackFinished, playbackResolvers, resolver, service } =
        setup({
          autoplayProfile: {
            artistScores: () => new Map(),
            tasteProfile: () => ({
              artistScores: new Map<string, number>(),
              tokenScores: new Map<string, number>(),
            }),
            recentArtists: () => [],
          },
          // No first frame, so nothing is planned ahead: this measures the
          // cold pick after the queue runs dry.
          metrics: {
            bufferedBytes: 0,
            firstFrameDelayMs: 40,
            framesSent: 0,
            maxBufferedBytes: 3_840,
            rebufferEvents: 0,
            underruns: 0,
          },
        });
      service.setAutoplay(true);
      await service.enqueue("https://youtu.be/seedvideo11", "user-1", "uid-1");
      await new Promise((resolve) => setImmediate(resolve));
      resolver.expandPlaylist.mockImplementation(
        () =>
          new Promise((resolve) =>
            setTimeout(
              () =>
                resolve({
                  tracks: [
                    {
                      id: "mix11111111",
                      title: "Mix One",
                      webpageUrl: "https://www.youtube.com/watch?v=mix11111111",
                    },
                  ],
                }),
              40,
            ),
          ),
      );
      playbackResolvers[0]?.();
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(service.current?.id).toBe("mix11111111");
      playbackResolvers[1]?.();
      await new Promise((resolve) => setImmediate(resolve));

      const kpisFor = (id: string): Record<string, unknown> | undefined =>
        (
          onPlaybackFinished.mock.calls.find(
            (call) => (call[0] as { id: string }).id === id,
          ) as unknown[] | undefined
        )?.[3] as Record<string, unknown> | undefined;
      expect(kpisFor("seedvideo11")).not.toHaveProperty("autoplayPickMs");
      expect(kpisFor("mix11111111")?.autoplayPickMs).toBeGreaterThanOrEqual(30);
    } finally {
      random.mockRestore();
    }
  });

  it("follows the remembered taste when autoplay picks keep playing", async () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0.99);
    try {
      const tasteProfile = vi.fn(
        (): {
          artistScores: ReadonlyMap<string, number>;
          tokenScores: ReadonlyMap<string, number>;
        } => ({
          artistScores: new Map([["duki", 5]]),
          tokenScores: new Map(),
        }),
      );
      const { playbackResolvers, resolver, service } = setup({
        autoplayProfile: {
          artistScores: () => new Map(),
          tasteProfile,
          recentArtists: () => [],
        },
        relatedVideoId: () => Promise.resolve(undefined),
      });
      service.setAutoplay(true);
      resolver.expandPlaylist.mockResolvedValue({
        tracks: [
          {
            id: "mix11111111",
            title: "Duki - Mix",
            webpageUrl: "https://www.youtube.com/watch?v=mix11111111",
          },
        ],
      });
      await service.enqueue("https://youtu.be/seedvideo11", "user-7", "uid-7");
      await new Promise((resolve) => setImmediate(resolve));
      playbackResolvers[0]?.();
      await new Promise((resolve) => setImmediate(resolve));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(service.current?.requestedByUid).toBe("autoplay");

      await service.resolveAutoplayTrack();
      expect(tasteProfile).toHaveBeenLastCalledWith("uid-7");
    } finally {
      random.mockRestore();
    }
  });

  it("stays parked after stop even with autoplay on", async () => {
    const { playbackResolvers, resolver, service } = setup({
      autoplayProfile: {
        artistScores: () => new Map(),
        tasteProfile: () => ({
          artistScores: new Map<string, number>(),
          tokenScores: new Map<string, number>(),
        }),
        recentArtists: () => [],
      },
    });
    service.setAutoplay(true);
    await service.enqueue("https://youtu.be/seedvideo11", "user-1", "uid-1");
    await new Promise((resolve) => setImmediate(resolve));
    resolver.expandPlaylist.mockResolvedValue({
      tracks: [
        {
          id: "mix11111111",
          title: "Mix One",
          webpageUrl: "https://www.youtube.com/watch?v=mix11111111",
        },
      ],
    });
    service.stop();
    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(service.current).toBeUndefined();
    expect(service.playerState).toBe("idle");
  });

  it("parks when the autoplay provider wedges past the watchdog", async () => {
    const { playbackResolvers, resolver, service } = setup({
      autoplayProfile: {
        artistScores: () => new Map(),
        tasteProfile: () => ({
          artistScores: new Map<string, number>(),
          tokenScores: new Map<string, number>(),
        }),
        recentArtists: () => [],
      },
      autoplayTimeoutMs: 60,
      relatedVideoId: () => new Promise<undefined>(() => {}),
    });
    service.setAutoplay(true);
    await service.enqueue("https://youtu.be/seedvideo11", "user-1", "uid-1");
    await new Promise((resolve) => setImmediate(resolve));
    resolver.expandPlaylist.mockReturnValue(new Promise(() => {}));
    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setTimeout(resolve, 150));

    expect(service.current).toBeUndefined();
    expect(service.playerState).toBe("idle");
  });

  it("restores and persists the autoplay flag", () => {
    const restored = setup({
      restoredState: { autoplay: true },
      stateStore: true,
    });
    expect(restored.service.autoplayEnabled).toBe(true);

    const { service, stateStore } = setup({ stateStore: true });
    expect(service.autoplayEnabled).toBe(false);
    service.setAutoplay(true);
    expect(service.autoplayEnabled).toBe(true);
    expect(stateStore!.save).toHaveBeenCalledWith(
      expect.objectContaining({ autoplay: true }),
    );
    service.setAutoplay(false);
    expect(stateStore!.save).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ autoplay: true }),
    );
  });

  it("reports skipped and stopped sessions separately", async () => {
    const { onPlaybackFinished, playbackResolvers, service } = setup();
    await service.enqueue("https://youtu.be/first", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    service.skip();
    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));
    expect(onPlaybackFinished).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: "first" }),
      expect.anything(),
      "skipped",
      PLAY_KPIS,
    );

    await service.enqueue("https://youtu.be/second", "user-1");
    await new Promise((resolve) => setImmediate(resolve));
    service.stop();
    playbackResolvers[1]?.();
    await new Promise((resolve) => setImmediate(resolve));
    expect(onPlaybackFinished).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: "second" }),
      expect.anything(),
      "stopped",
      PLAY_KPIS,
    );
  });

  it("coalesces rapid skips into one chain without playing skipped tracks", async () => {
    const {
      createPlayback,
      onPlaybackFinished,
      playbackResolvers,
      resolver,
      service,
    } = setup();
    resolver.getTrack.mockImplementation((resource: { id: string }) =>
      Promise.resolve({
        ...(resource.id === "first"
          ? { audioUrl: "https://media.example/first" }
          : {}),
        id: resource.id,
        title: `Track ${resource.id}`,
        webpageUrl: `https://www.youtube.com/watch?v=${resource.id}`,
      }),
    );
    for (const id of ["first", "second", "third", "fourth"]) {
      await service.enqueue(`https://youtu.be/${id}`, "user-1");
    }
    await new Promise((resolve) => setImmediate(resolve));

    expect(service.current?.id).toBe("first");
    expect(createPlayback).toHaveBeenCalledTimes(1);

    service.skip();
    service.skip();
    service.skip();
    service.skip();
    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));

    expect(createPlayback).toHaveBeenCalledTimes(1);
    expect(service.current).toBeUndefined();
    expect(service.queue()).toHaveLength(0);
    expect(onPlaybackFinished).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: "first" }),
      expect.anything(),
      "skipped",
      PLAY_KPIS,
    );
  });

  it("skips tracks queued behind a mid-resolution skip exactly once", async () => {
    const { createPlayback, resolver, service } = setup();
    const deferred: Array<() => void> = [];
    resolver.getTrack.mockImplementation((resource: { id: string }) =>
      Promise.resolve({
        id: resource.id,
        title: `Track ${resource.id}`,
        webpageUrl: `https://www.youtube.com/watch?v=${resource.id}`,
      }),
    );
    resolver.getAudioUrlFromUrl.mockImplementation(
      ((url: string) =>
        new Promise<string>((resolve) => {
          deferred.push(() => resolve(`https://media.example/${url}`));
        })) as unknown as () => Promise<string>,
    );

    await service.enqueue("https://youtu.be/first", "user-1");
    await service.enqueue("https://youtu.be/second", "user-1");
    await service.enqueue("https://youtu.be/third", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    expect(service.current?.id).toBe("first");
    expect(deferred).toHaveLength(1);

    service.skip();
    deferred[0]?.();
    await new Promise((resolve) => setImmediate(resolve));
    deferred[1]?.();
    await new Promise((resolve) => setImmediate(resolve));

    expect(service.current?.id).toBe("second");
    expect(createPlayback).toHaveBeenCalledTimes(1);
    expect(resolver.getAudioUrlFromUrl).toHaveBeenCalledTimes(3);
  });

  it("prefetches the next track only after the first frame is sent", async () => {
    const metrics = {
      bufferedBytes: 0,
      framesSent: 0,
      maxBufferedBytes: 0,
      rebufferEvents: 0,
      underruns: 0,
    };
    const { playbackResolvers, resolver, service } = setup({
      createPlayback: () => {
        const setVolume = vi.fn<(gain: number) => void>();
        return {
          done: new Promise<void>((resolve) => playbackResolvers.push(resolve)),
          player: {
            metrics,
            setVolume,
          } as unknown as AudioPlayer,
          stop: vi.fn(),
        };
      },
    });
    resolver.getTrack.mockImplementation((resource: { id: string }) =>
      Promise.resolve({
        ...(resource.id === "first"
          ? { audioUrl: "https://media.example/first" }
          : {}),
        id: resource.id,
        title: `Track ${resource.id}`,
        webpageUrl: `https://www.youtube.com/watch?v=${resource.id}`,
      }),
    );

    await service.enqueue("https://youtu.be/first", "user-1");
    await service.enqueue("https://youtu.be/second", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    expect(service.current?.id).toBe("first");
    expect(resolver.getAudioUrlFromUrl).not.toHaveBeenCalled();

    metrics.framesSent = 1;
    await new Promise((resolve) => setTimeout(resolve, 150));

    expect(resolver.getAudioUrlFromUrl).toHaveBeenCalledWith(
      "https://www.youtube.com/watch?v=second",
      expect.any(AbortSignal),
    );
  });

  it("prefetches several tracks ahead so rapid skips stay responsive", async () => {
    const metrics = {
      bufferedBytes: 0,
      framesSent: 0,
      maxBufferedBytes: 0,
      rebufferEvents: 0,
      underruns: 0,
    };
    const { playbackResolvers, resolver, service } = setup({
      createPlayback: () => {
        const setVolume = vi.fn<(gain: number) => void>();
        return {
          done: new Promise<void>((resolve) => playbackResolvers.push(resolve)),
          player: {
            metrics,
            setVolume,
          } as unknown as AudioPlayer,
          stop: vi.fn(),
        };
      },
    });
    resolver.getTrack.mockImplementation((resource: { id: string }) =>
      Promise.resolve({
        ...(resource.id === "first"
          ? { audioUrl: "https://media.example/first" }
          : {}),
        id: resource.id,
        title: `Track ${resource.id}`,
        webpageUrl: `https://www.youtube.com/watch?v=${resource.id}`,
      }),
    );

    await service.enqueue("https://youtu.be/first", "user-1");
    await service.enqueue("https://youtu.be/second", "user-1");
    await service.enqueue("https://youtu.be/third", "user-1");
    await service.enqueue("https://youtu.be/fourth", "user-1");
    await service.enqueue("https://youtu.be/fifth", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    expect(service.current?.id).toBe("first");

    metrics.framesSent = 1;
    await new Promise((resolve) => setTimeout(resolve, 150));

    expect(resolver.getAudioUrlFromUrl).toHaveBeenCalledWith(
      "https://www.youtube.com/watch?v=second",
      expect.any(AbortSignal),
    );
    expect(resolver.getAudioUrlFromUrl).toHaveBeenCalledWith(
      "https://www.youtube.com/watch?v=third",
      expect.any(AbortSignal),
    );
    expect(resolver.getAudioUrlFromUrl).toHaveBeenCalledWith(
      "https://www.youtube.com/watch?v=fourth",
      expect.any(AbortSignal),
    );
    expect(resolver.getAudioUrlFromUrl).toHaveBeenCalledWith(
      "https://www.youtube.com/watch?v=fifth",
      expect.any(AbortSignal),
    );
  });

  it("does not start a new session when the queue empties from rapid skips", async () => {
    const { createPlayback, playbackResolvers, resolver, service } = setup();
    resolver.getTrack.mockImplementation((resource: { id: string }) =>
      Promise.resolve({
        ...(resource.id === "first"
          ? { audioUrl: "https://media.example/first" }
          : {}),
        id: resource.id,
        title: `Track ${resource.id}`,
        webpageUrl: `https://www.youtube.com/watch?v=${resource.id}`,
      }),
    );
    await service.enqueue("https://youtu.be/first", "user-1");
    await service.enqueue("https://youtu.be/second", "user-1");
    await new Promise((resolve) => setImmediate(resolve));
    expect(createPlayback).toHaveBeenCalledTimes(1);

    service.skip();
    service.skip();
    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));

    expect(service.current).toBeUndefined();
    expect(createPlayback).toHaveBeenCalledTimes(1);
    expect(resolver.getAudioUrlFromUrl).toHaveBeenCalledTimes(1);
  });

  it("falls back to resolving playback when prefetched audio fails", async () => {
    const { playbackResolvers, resolver, service } = setup();
    resolver.getTrack.mockImplementation((resource: { id: string }) =>
      Promise.resolve({
        ...(resource.id === "first"
          ? { audioUrl: "https://media.example/first" }
          : {}),
        id: resource.id,
        title: `Track ${resource.id}`,
        webpageUrl: `https://www.youtube.com/watch?v=${resource.id}`,
      }),
    );
    resolver.getAudioUrlFromUrl
      .mockRejectedValueOnce(new Error("prefetch failed"))
      .mockResolvedValueOnce("https://media.example/fallback");

    await service.enqueue("https://youtu.be/first", "user-1");
    await service.enqueue("https://youtu.be/second", "user-2");
    await new Promise((resolve) => setImmediate(resolve));
    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));

    expect(resolver.getAudioUrlFromUrl).toHaveBeenCalledTimes(2);
    expect(service.current?.id).toBe("second");
  });

  it("stops the active session and clears the queue", async () => {
    const { service, stopSession } = setup();
    await service.enqueue("https://youtu.be/first", "user-1");
    await service.enqueue("https://youtu.be/second", "user-2");
    await new Promise((resolve) => setImmediate(resolve));

    service.stop();

    expect(stopSession).toHaveBeenCalled();
    expect(service.current).toBeUndefined();
    expect(service.queue()).toEqual([]);
  });

  it("queues a single track from a music service link", async () => {
    const { alternativeResolver, resolver, service } = setup();
    alternativeResolver.findAlternative.mockResolvedValue({
      provider: "youtube",
      url: "https://youtu.be/fallback",
    });

    const result = await service.enqueueMusicLink(
      "https://music.apple.com/us/album/titulo/123?i=456",
      "user-1",
    );

    expect(resolver.getTrack).toHaveBeenCalledWith({
      id: "fallback",
      type: "video",
    });
    expect(result.added).toHaveLength(1);
    expect(result.added[0]).toMatchObject({
      id: "fallback",
      requestedBy: "user-1",
    });
  });

  it("expands a music service link that resolves to a YouTube playlist", async () => {
    const { alternativeResolver, resolver, service } = setup();
    alternativeResolver.findAlternative.mockResolvedValue({
      provider: "youtube",
      url: "https://www.youtube.com/playlist?list=PLabc123",
    });
    resolver.expandPlaylist.mockResolvedValue({
      tracks: [
        {
          id: "t1",
          title: "Track 1",
          webpageUrl: "https://www.youtube.com/watch?v=t1",
        },
        {
          id: "t2",
          title: "Track 2",
          webpageUrl: "https://www.youtube.com/watch?v=t2",
        },
      ],
      total: 2,
    });

    const result = await service.enqueueMusicLink(
      "https://music.amazon.com/albums/B0ABC123",
      "user-1",
    );

    expect(result.added).toHaveLength(2);
    expect(result.remaining).toBe(0);
  });

  it("plays a SoundCloud alternative when the music service link has no YouTube match", async () => {
    const { alternativeResolver, service, soundcloudResolver } = setup({
      soundcloudResolver: true,
    });
    alternativeResolver.findAlternative.mockResolvedValue({
      provider: "soundcloud",
      url: "https://soundcloud.com/artist/track",
    });
    soundcloudResolver.getTrack.mockResolvedValue({
      audioUrl: "https://media.example/soundcloud-api",
      id: "sc-track",
      title: "SoundCloud Track",
      webpageUrl: "https://soundcloud.com/artist/track",
    });

    const result = await service.enqueueMusicLink(
      "https://music.apple.com/us/album/titulo/123?i=456",
      "user-1",
    );

    expect(soundcloudResolver.getTrack).toHaveBeenCalledWith(
      "https://soundcloud.com/artist/track",
    );
    expect(result.added[0]).toMatchObject({ id: "sc-track" });
  });

  it("rejects music service links with no resolvable alternative", async () => {
    const { alternativeResolver, service } = setup();
    alternativeResolver.findAlternative.mockResolvedValue(undefined);

    await expect(
      service.enqueueMusicLink(
        "https://music.apple.com/us/album/x/1?i=2",
        "user-1",
      ),
    ).rejects.toThrow("No pude encontrar ese link en YouTube o SoundCloud");
  });

  it("resolves Apple Music and Amazon Music links through the main enqueue path", async () => {
    const appleMusicResolver = {
      getPlaylist: () => Promise.resolve({ tracks: [] }),
      getTrack: vi.fn(() =>
        Promise.resolve({
          artist: "Rick Astley",
          durationSeconds: 215,
          id: "456",
          title: "Never Gonna Give You Up",
        }),
      ),
    };
    const { resolver, service } = setup({ appleMusicResolver });

    const appleTrack = await service.enqueue(
      "https://music.apple.com/us/album/titulo/123?i=456",
      "user-1",
    );
    expect(appleMusicResolver.getTrack).toHaveBeenCalledWith(
      "https://music.apple.com/us/album/titulo/123?i=456",
    );
    expect(resolver.search).toHaveBeenCalledWith(
      "Rick Astley Never Gonna Give You Up",
      215,
      "Never Gonna Give You Up",
    );
    expect(appleTrack).toMatchObject({
      id: "search-result",
      requestedBy: "user-1",
    });

    const { service: amazonService } = setup();
    const amazonTrack = await amazonService.enqueue(
      "https://music.amazon.com/albums/B0ABC123?trackAsin=B0XYZ",
      "user-2",
    );
    expect(amazonTrack.id).toBe("fallback");
  });

  it("rejects Apple Music links without a configured resolver", async () => {
    const { service } = setup();

    await expect(
      service.enqueue(
        "https://music.apple.com/us/album/titulo/123?i=456",
        "user-1",
      ),
    ).rejects.toThrow("resolución de links de Apple Music");
  });

  it("expands Apple Music playlists with lazy YouTube searches", async () => {
    const appleMusicResolver = {
      getPlaylist: vi.fn(() =>
        Promise.resolve({
          name: "Party",
          tracks: [
            { artist: "A", durationSeconds: 180, id: "111", title: "One" },
            { artist: "B", id: "222", title: "Two" },
          ],
        }),
      ),
      getTrack: () => Promise.reject(new Error("unused")),
    };
    const { service } = setup({ appleMusicResolver });

    const result = await service.enqueueAppleMusicCollection(
      "https://music.apple.com/pe/playlist/pl.u-123",
      "user-1",
    );

    expect(appleMusicResolver.getPlaylist).toHaveBeenCalledWith(
      "https://music.apple.com/pe/playlist/pl.u-123",
    );
    expect(result.added).toHaveLength(2);
    expect(result.added[0]).toMatchObject({
      id: "apple:111",
      requestedBy: "user-1",
      searchQuery: "A One",
      title: "A - One",
    });
    expect(result.added[1]).toMatchObject({
      id: "apple:222",
      searchQuery: "B Two",
    });
    expect(result.remaining).toBeUndefined();
  });

  it("routes Apple Music playlists to the collection path", async () => {
    const { service } = setup({
      appleMusicResolver: {
        getPlaylist: () => Promise.resolve({ tracks: [] }),
        getTrack: () => Promise.reject(new Error("unused")),
      },
    });

    await expect(
      service.enqueue("https://music.apple.com/pe/playlist/pl.u-123", "user-1"),
    ).rejects.toThrow("se expanden con !play");
  });

  it("applies the volume to the active and future sessions", async () => {
    const { service, sessionSetVolumeMocks } = setup();
    await service.enqueue("https://youtu.be/first", "user-1");
    await new Promise((resolve) => setImmediate(resolve));
    expect(sessionSetVolumeMocks[0]).toHaveBeenCalledWith(volumeToGain(50));

    service.setVolume(30);
    expect(sessionSetVolumeMocks[0]).toHaveBeenLastCalledWith(
      expect.closeTo(0.0398, 4),
    );
    expect(service.volume).toBe(30);
  });

  it("maps the volume percent with a perceptual gain curve", () => {
    expect(volumeToGain(100)).toBe(1);
    expect(volumeToGain(50)).toBeCloseTo(0.1, 5);
    expect(volumeToGain(0)).toBeCloseTo(0.01, 5);
  });

  it("re-enqueues the finished track in track loop mode", async () => {
    const { createPlayback, playbackResolvers, service } = setup();
    service.setLoopMode("track");
    await service.enqueue("https://youtu.be/first", "user-1");
    await new Promise((resolve) => setImmediate(resolve));
    expect(createPlayback).toHaveBeenCalledTimes(1);

    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));

    expect(createPlayback).toHaveBeenCalledTimes(2);
    expect(createPlayback).toHaveBeenNthCalledWith(
      2,
      "https://media.example/audio",
      expect.anything(),
      expect.anything(),
      expect.anything(),
    );
    expect(service.current?.id).toBe("first");
  });

  it("replays the queue from the beginning in queue loop mode", async () => {
    const { createPlayback, playbackResolvers, service } = setup();
    await service.enqueue("https://youtu.be/first", "user-1");
    await service.enqueue("https://youtu.be/second", "user-2");
    await new Promise((resolve) => setImmediate(resolve));
    service.setLoopMode("queue");
    expect(service.loopMode).toBe("queue");

    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));
    playbackResolvers[1]?.();
    await new Promise((resolve) => setImmediate(resolve));

    expect(createPlayback).toHaveBeenCalledTimes(3);
    expect(createPlayback).toHaveBeenNthCalledWith(
      3,
      "https://media.example/audio",
      expect.anything(),
      expect.anything(),
      expect.anything(),
    );
  });

  it("does not loop the finished track after a skip", async () => {
    const { createPlayback, playbackResolvers, service } = setup();
    service.setLoopMode("track");
    await service.enqueue("https://youtu.be/first", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    service.skip();
    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));

    expect(createPlayback).toHaveBeenCalledTimes(1);
    expect(service.current).toBeUndefined();
  });

  it("disables looping when the queue is cleared or stopped", async () => {
    const { playbackResolvers, service } = setup();
    service.setLoopMode("queue");
    await service.enqueue("https://youtu.be/first", "user-1");
    await new Promise((resolve) => setImmediate(resolve));
    service.clearQueued();

    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));

    expect(service.loopMode).toBe("off");
    expect(service.current).toBeUndefined();
  });

  it("exposes idle panel state before playback starts", () => {
    const { service } = setup();
    expect(service.playerState).toBe("idle");
    expect(service.playbackPositionMs).toBe(0);
    expect(service.volume).toBe(50);
    expect(service.loopMode).toBe("off");
    expect(service.tracksPlayed).toBe(0);
  });

  it("passes proxyUrl to the prewarm stream when configured", async () => {
    const { createPcmStreamMock, resolver, service } = setup({
      framesSent: 4000,
      prewarmNext: true,
      proxyUrl: "http://127.0.0.1:40000",
    });
    resolver.getTrack.mockImplementation((resource: { id: string }) =>
      Promise.resolve({
        durationSeconds: 120,
        id: resource.id,
        title: `Track ${resource.id}`,
        webpageUrl: `https://www.youtube.com/watch?v=${resource.id}`,
      }),
    );

    await service.enqueue("https://youtu.be/first", "user-1");
    await service.enqueue("https://youtu.be/second", "user-1");
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(createPcmStreamMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ proxyUrl: "http://127.0.0.1:40000" }),
    );
  });

  it("removes queued tracks without stopping the current track", async () => {
    const { service } = setup();
    await service.enqueue("https://youtu.be/first", "user-1");
    await service.enqueue("https://youtu.be/second", "user-2");
    await new Promise((resolve) => setImmediate(resolve));

    expect(service.removeQueued(1)?.id).toBe("second");
    expect(service.queue()).toEqual([]);
    expect(service.current?.id).toBe("first");
  });

  it("shuffles only the pending tracks", async () => {
    const { service } = setup();
    await service.enqueue("https://youtu.be/first", "user-1");
    await service.enqueue("https://youtu.be/second", "user-2");
    await service.enqueue("https://youtu.be/third", "user-3");
    await new Promise((resolve) => setImmediate(resolve));

    expect(service.shuffleQueued()).toBe(2);
    expect(service.current?.id).toBe("first");
    expect(service.queue()).toHaveLength(2);
  });

  it("carries the track duration into the queue", async () => {
    const { resolver, service } = setup();
    resolver.getTrack.mockResolvedValueOnce({
      durationSeconds: 120,
      id: "first",
      title: "Track first",
      webpageUrl: "https://www.youtube.com/watch?v=first",
    });

    const track = await service.enqueue("https://youtu.be/first", "user-1");

    expect(track.durationSeconds).toBe(120);
  });

  it("reports playback failures without blocking the chain", async () => {
    const { onPlaybackError, resolver, service } = setup();
    resolver.getTrack.mockResolvedValueOnce({
      id: "failed",
      title: "Track failed",
      webpageUrl: "https://www.youtube.com/watch?v=failed",
    });
    resolver.getAudioUrlFromUrl.mockRejectedValueOnce(
      new Error("audio unavailable"),
    );

    await service.enqueue("https://youtu.be/failed", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    expect(onPlaybackError).toHaveBeenCalledWith(
      expect.objectContaining({ id: "failed" }),
      expect.objectContaining({ message: "audio unavailable" }),
    );
  });

  it("rejects unsupported providers before queueing", async () => {
    const { service } = setup();

    await expect(
      service.enqueue("https://open.spotify.com/track/abc123", "user-1"),
    ).rejects.toThrow("Spotify no está configurado en este bot");
  });

  it("resolves Spotify tracks through a YouTube search", async () => {
    const { resolver, service, spotifyResolver } = setup({
      spotifyResolver: true,
    });

    const track = await service.enqueue(
      "https://open.spotify.com/track/abc123",
      "user-1",
    );

    expect(spotifyResolver!.getTrack).toHaveBeenCalledWith({
      id: "abc123",
      type: "track",
    });
    expect(resolver.search).toHaveBeenCalledWith(
      "Duki Rockstar",
      180,
      "Rockstar",
    );
    expect(track).toMatchObject({
      alternativeProvider: "spotify",
      id: "search-result",
      requestedBy: "user-1",
    });
  });

  it("skips Spotify tracks that are already queued and keeps going", async () => {
    const { service, spotifyResolver } = setup({ spotifyResolver: true });
    const tracks = [
      { artist: "A", durationSeconds: 180, id: "s1", title: "One" },
      { artist: "B", durationSeconds: 181, id: "s2", title: "Two" },
      { artist: "C", durationSeconds: 182, id: "s3", title: "Three" },
    ];
    spotifyResolver!.expandPlaylist.mockResolvedValueOnce({ tracks });
    await service.enqueueSpotifyCollection(
      { id: "p1", type: "playlist" },
      "user-1",
    );
    const queuedBefore = service.queue().length;
    spotifyResolver!.expandPlaylist.mockResolvedValueOnce({
      tracks: [
        ...tracks,
        { artist: "D", durationSeconds: 183, id: "s4", title: "Four" },
      ],
    });

    const result = await service.enqueueSpotifyCollection(
      { id: "p2", type: "playlist" },
      "user-1",
    );

    // s1 is playing, so only s2 and s3 hit the queue's duplicate check.
    expect(result.added.map((track) => track.id)).toEqual(["s1", "s4"]);
    expect(service.queue().length).toBe(queuedBefore + result.added.length);
  });

  it("rejects Spotify collections through the single-track path", async () => {
    const { service } = setup({ spotifyResolver: true });

    await expect(
      service.enqueue("https://open.spotify.com/playlist/abc123", "user-1"),
    ).rejects.toThrow("se expanden con !play");
    await expect(
      service.enqueue("https://open.spotify.com/album/abc123", "user-1"),
    ).rejects.toThrow("se expanden con !play");
  });

  it("enqueues Spotify playlist tracks immediately and resolves them lazily", async () => {
    const { createPlayback, resolver, service, spotifyResolver } = setup({
      spotifyResolver: true,
    });
    spotifyResolver!.expandPlaylist.mockResolvedValueOnce({
      tracks: [
        {
          artist: "Duki",
          durationSeconds: 180,
          id: "t1",
          title: "Rockstar",
        },
        {
          artist: "Kanye West",
          durationSeconds: 271,
          id: "t2",
          title: "Ghost Town",
        },
      ],
      total: 25,
    });

    const result = await service.enqueueSpotifyCollection(
      { id: "p1", type: "playlist" },
      "user-1",
    );

    expect(result.added).toHaveLength(2);
    expect(result.remaining).toBe(23);
    expect(resolver.search).toHaveBeenCalledTimes(1);
    expect(resolver.search).toHaveBeenCalledWith(
      "Duki Rockstar",
      180,
      "Rockstar",
    );
    expect(result.added[0]).toMatchObject({
      alternativeProvider: "spotify",
      id: "t1",
      requestedBy: "user-1",
      searchQuery: "Duki Rockstar",
      source: "https://open.spotify.com/track/t1",
      title: "Rockstar",
    });
    expect(result.added[1]).toMatchObject({
      id: "t2",
      searchQuery: "Kanye West Ghost Town",
      title: "Ghost Town",
    });
    expect(service.queue()).toHaveLength(1);

    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(resolver.search).toHaveBeenCalledWith(
      "Duki Rockstar",
      180,
      "Rockstar",
    );
    expect(resolver.search).toHaveBeenCalledWith(
      "Kanye West Ghost Town",
      271,
      "Ghost Town",
    );
    expect(createPlayback).toHaveBeenCalledTimes(1);
  });

  it("clears the queue after an instant Spotify expansion", async () => {
    const { createPlayback, resolver, service, spotifyResolver } = setup({
      spotifyResolver: true,
    });
    let releaseSearch: (() => void) | undefined;
    resolver.search.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseSearch = () =>
            resolve({
              audioUrl: "https://media.example/one",
              id: "yt-one",
              title: "One",
              webpageUrl: "https://www.youtube.com/watch?v=one",
            });
        }),
    );
    resolver.search.mockResolvedValue({
      audioUrl: "https://media.example/two",
      id: "yt-two",
      title: "Two",
      webpageUrl: "https://www.youtube.com/watch?v=two",
    });
    spotifyResolver!.expandPlaylist.mockResolvedValueOnce({
      tracks: [
        { artist: "A", durationSeconds: 100, id: "x1", title: "One" },
        { artist: "B", durationSeconds: 200, id: "x2", title: "Two" },
        { artist: "C", durationSeconds: 300, id: "x3", title: "Three" },
      ],
    });

    const result = await service.enqueueSpotifyCollection(
      { id: "p1", type: "playlist" },
      "user-1",
    );

    expect(result.added).toHaveLength(3);
    await new Promise((resolve) => setImmediate(resolve));
    expect(releaseSearch).toBeDefined();

    service.clearQueued();
    releaseSearch?.();

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(service.queue()).toHaveLength(0);
    expect(service.current).toBeUndefined();
    expect(createPlayback).not.toHaveBeenCalled();
  });

  it("reports a playback creation failure and drains the queue", async () => {
    const { onPlaybackError, service } = setup({
      createPlayback: () => {
        throw new Error("ffmpeg binary missing");
      },
    });

    await service.enqueue("https://youtu.be/first", "user-1");
    await service.enqueue("https://youtu.be/second", "user-1");
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(onPlaybackError).toHaveBeenCalledTimes(2);
    expect(
      onPlaybackError.mock.calls.map(([, error]) => (error as Error).message),
    ).toEqual(["ffmpeg binary missing", "ffmpeg binary missing"]);
    expect(service.current).toBeUndefined();
    expect(service.queue()).toHaveLength(0);
  });

  it("skips Spotify tracks with no reliable YouTube match", async () => {
    const {
      createPlayback,
      onPlaybackError,
      resolver,
      service,
      spotifyResolver,
    } = setup({ spotifyResolver: true });
    resolver.search.mockRejectedValueOnce(new Error("no match"));
    spotifyResolver!.expandPlaylist.mockResolvedValueOnce({
      tracks: [
        { artist: "A", durationSeconds: 100, id: "x1", title: "One" },
        { artist: "B", durationSeconds: 200, id: "x2", title: "Two" },
      ],
    });

    const result = await service.enqueueSpotifyCollection(
      { id: "p1", type: "playlist" },
      "user-1",
    );

    expect(result.added).toHaveLength(2);

    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(service.current?.title).toBe("Two");
    expect(service.queue()).toHaveLength(0);
    expect(createPlayback).toHaveBeenCalledTimes(1);
    expect(onPlaybackError).toHaveBeenCalledTimes(1);
  });

  it("expands Spotify albums through the album endpoint", async () => {
    const { service, spotifyResolver } = setup({ spotifyResolver: true });

    const result = await service.enqueueSpotifyCollection(
      { id: "a1", type: "album" },
      "user-1",
    );

    expect(spotifyResolver!.expandAlbum).toHaveBeenCalledWith(
      { id: "a1", type: "album" },
      100,
    );
    expect(result.added).toEqual([]);
    expect(result.remaining).toBe(0);
  });

  it("falls back to a YouTube search when given plain text", async () => {
    const { resolver, service } = setup();

    const track = await service.enqueue("duki rockstar", "user-1");

    expect(resolver.search).toHaveBeenCalledWith(
      "duki rockstar",
      undefined,
      "duki",
    );
    expect(track).toMatchObject({
      id: "search-result",
      requestedBy: "user-1",
      title: "Search duki rockstar",
    });
  });

  it("rejects explicit local file inputs", async () => {
    const { service } = setup();

    await expect(
      service.enqueue("file:/tmp/song.mp3", "user-1"),
    ).rejects.toThrow("Los archivos locales no están soportados");
  });

  it("rejects unrecognized generic URLs", async () => {
    const { service } = setup();

    await expect(
      service.enqueue("https://example.com/some-page", "user-1"),
    ).rejects.toThrow("No reconozco ese link");
  });

  it("falls back to the next ranked candidate when audio is unavailable", async () => {
    const { createPlayback, onPlaybackError, resolver, service } = setup();
    resolver.getTrack.mockResolvedValueOnce({
      fallbackSources: ["https://www.youtube.com/watch?v=second"],
      id: "best",
      title: "Track best",
      webpageUrl: "https://www.youtube.com/watch?v=best",
    });
    resolver.getAudioUrlFromUrl
      .mockRejectedValueOnce(new Error("Requested format is not available"))
      .mockResolvedValueOnce("https://media.example/second-audio");

    await service.enqueue("https://youtu.be/best", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    expect(resolver.getAudioUrlFromUrl).toHaveBeenNthCalledWith(
      1,
      "https://www.youtube.com/watch?v=best",
      expect.any(AbortSignal),
    );
    expect(resolver.getAudioUrlFromUrl).toHaveBeenNthCalledWith(
      2,
      "https://www.youtube.com/watch?v=second",
      expect.any(AbortSignal),
    );
    expect(createPlayback).toHaveBeenCalledWith(
      "https://media.example/second-audio",
      expect.anything(),
      expect.anything(),
      expect.anything(),
    );
    expect(onPlaybackError).not.toHaveBeenCalled();
  });

  it("searches for another upload when YouTube reports the video unavailable", async () => {
    const { createPlayback, onPlaybackError, resolver, service } = setup();
    resolver.getTrack.mockResolvedValueOnce({
      durationSeconds: 200,
      id: "blocked",
      title: "Bartender",
      webpageUrl: "https://www.youtube.com/watch?v=blocked",
    });
    resolver.search.mockResolvedValueOnce({
      fallbackSources: ["https://www.youtube.com/watch?v=other"],
      id: "blocked",
      title: "Bartender",
      webpageUrl: "https://www.youtube.com/watch?v=blocked",
    });
    resolver.getAudioUrlFromUrl
      .mockRejectedValueOnce(
        new Error("ERROR: [youtube] blocked: Video unavailable"),
      )
      .mockResolvedValueOnce("https://media.example/other-audio");

    await service.enqueue("https://youtu.be/blocked", "user-1");
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(resolver.search).toHaveBeenCalledWith("Bartender", 200, "Bartender");
    expect(resolver.getAudioUrlFromUrl).toHaveBeenCalledTimes(2);
    expect(resolver.getAudioUrlFromUrl).toHaveBeenLastCalledWith(
      "https://www.youtube.com/watch?v=other",
      expect.any(AbortSignal),
    );
    expect(createPlayback).toHaveBeenCalledWith(
      "https://media.example/other-audio",
      expect.anything(),
      expect.anything(),
      expect.anything(),
    );
    expect(onPlaybackError).not.toHaveBeenCalled();
  });

  it("does not search for another upload on other resolution errors", async () => {
    const { onPlaybackError, resolver, service } = setup();
    resolver.getTrack.mockResolvedValueOnce({
      id: "best",
      title: "Track best",
      webpageUrl: "https://www.youtube.com/watch?v=best",
    });
    resolver.getAudioUrlFromUrl.mockRejectedValueOnce(
      new Error("Requested format is not available"),
    );

    await service.enqueue("https://youtu.be/best", "user-1");
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(resolver.search).not.toHaveBeenCalled();
    expect(onPlaybackError).toHaveBeenCalledTimes(1);
  });

  it("resolves fallback candidates in parallel when the winner has no audio", async () => {
    const { createPlayback, onPlaybackError, resolver, service } = setup();
    resolver.getTrack.mockResolvedValueOnce({
      fallbackSources: [
        "https://www.youtube.com/watch?v=second",
        "https://www.youtube.com/watch?v=third",
      ],
      id: "best",
      title: "Track best",
      webpageUrl: "https://www.youtube.com/watch?v=best",
    });
    resolver.getAudioUrlFromUrl
      .mockRejectedValueOnce(new Error("Requested format is not available"))
      .mockResolvedValueOnce("https://media.example/second-audio")
      .mockRejectedValueOnce(new Error("Requested format is not available"));

    await service.enqueue("https://youtu.be/best", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    expect(resolver.getAudioUrlFromUrl).toHaveBeenCalledWith(
      "https://www.youtube.com/watch?v=best",
      expect.any(AbortSignal),
    );
    expect(resolver.getAudioUrlFromUrl).toHaveBeenCalledWith(
      "https://www.youtube.com/watch?v=second",
      expect.any(AbortSignal),
    );
    expect(resolver.getAudioUrlFromUrl).toHaveBeenCalledWith(
      "https://www.youtube.com/watch?v=third",
      expect.any(AbortSignal),
    );
    expect(createPlayback).toHaveBeenCalledWith(
      "https://media.example/second-audio",
      expect.anything(),
      expect.anything(),
      expect.anything(),
    );
    expect(onPlaybackError).not.toHaveBeenCalled();
  });

  it("uses the first successful fallback without waiting for slower candidates", async () => {
    const { createPlayback, resolver, service } = setup();
    resolver.getTrack.mockResolvedValueOnce({
      fallbackSources: [
        "https://www.youtube.com/watch?v=second",
        "https://www.youtube.com/watch?v=third",
      ],
      id: "best",
      title: "Track best",
      webpageUrl: "https://www.youtube.com/watch?v=best",
    });
    let resolveWinner!: (url: string) => void;
    const slow = new Promise<string>(() => undefined);
    resolver.getAudioUrlFromUrl
      .mockRejectedValueOnce(new Error("Requested format is not available"))
      .mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            resolveWinner = resolve;
          }),
      )
      .mockImplementationOnce(() => slow);

    await service.enqueue("https://youtu.be/best", "user-1");
    await new Promise((resolve) => setImmediate(resolve));
    resolveWinner("https://media.example/second-audio");
    await new Promise((resolve) => setImmediate(resolve));

    expect(createPlayback).toHaveBeenCalledWith(
      "https://media.example/second-audio",
      expect.anything(),
      expect.anything(),
      expect.anything(),
    );
  });

  it("reports a clear message when YouTube requires authentication", async () => {
    const { onPlaybackError, resolver, service } = setup();
    resolver.getTrack.mockImplementation((resource: { id: string }) =>
      Promise.resolve({
        id: resource.id,
        title: `Track ${resource.id}`,
        webpageUrl: `https://www.youtube.com/watch?v=${resource.id}`,
      }),
    );
    resolver.getAudioUrlFromUrl.mockRejectedValue(
      new Error(
        "Sign in to confirm you're not a bot. Use --cookies-from-browser or --cookies for the authentication.",
      ),
    );

    await service.enqueue("https://youtu.be/auth-fail", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    expect(onPlaybackError).toHaveBeenCalledWith(
      expect.objectContaining({ id: "auth-fail" }),
      expect.objectContaining({
        message:
          "YouTube pidió autenticación: probablemente las cookies del bot estén vencidas.",
      }),
    );
  });

  it("reports the failure when every candidate has no playable audio", async () => {
    const { onPlaybackError, resolver, service } = setup();
    resolver.getTrack.mockResolvedValueOnce({
      fallbackSources: ["https://www.youtube.com/watch?v=second"],
      id: "best",
      title: "Track best",
      webpageUrl: "https://www.youtube.com/watch?v=best",
    });
    resolver.getAudioUrlFromUrl.mockRejectedValue(
      new Error("Requested format is not available"),
    );

    await service.enqueue("https://youtu.be/best", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    expect(onPlaybackError).toHaveBeenCalledWith(
      expect.objectContaining({ id: "best" }),
      expect.objectContaining({
        message: "Requested format is not available",
      }),
    );
  });

  it("searches YouTube by metadata when SoundCloud is DRM without a SongLink match", async () => {
    const { alternativeResolver, resolver, service } = setup();
    alternativeResolver.findAlternative.mockResolvedValueOnce(undefined);
    resolver.getTrackFromUrl.mockRejectedValueOnce(
      new SoundCloudDrmError({
        artist: "Kanye West",
        durationSeconds: 224,
        title: "OK (feat. Don Toliver)",
      }),
    );
    resolver.search.mockResolvedValueOnce({
      id: "yt-fallback",
      title: "Kanye West - OK (Official Audio)",
      webpageUrl: "https://www.youtube.com/watch?v=yt-fallback",
    });

    const track = await service.enqueue(
      "https://on.soundcloud.com/0Tbj4O1F7XxfV6DDjQ",
      "user-1",
    );

    expect(resolver.search).toHaveBeenCalledWith(
      "Kanye West OK (feat. Don Toliver)",
      224,
      "OK (feat. Don Toliver)",
    );
    expect(track).toMatchObject({
      alternativeProvider: "youtube",
      id: "yt-fallback",
      title: "Kanye West - OK (Official Audio)",
    });
  });

  it("keeps the DRM error when metadata search finds no reliable match", async () => {
    const { alternativeResolver, resolver, service } = setup();
    alternativeResolver.findAlternative.mockResolvedValueOnce(undefined);
    resolver.getTrackFromUrl.mockRejectedValueOnce(
      new SoundCloudDrmError({
        artist: "Kanye West",
        title: "OK (feat. Don Toliver)",
      }),
    );
    resolver.search.mockRejectedValueOnce(
      new Error("No encontré una coincidencia confiable en YouTube"),
    );

    await expect(
      service.enqueue("https://on.soundcloud.com/0Tbj4O1F7XxfV6DDjQ", "user-1"),
    ).rejects.toThrow("DRM protected");
  });

  it("enqueues a YouTube playlist up to the limit and reports the remainder", async () => {
    const { resolver, service } = setup();
    resolver.expandPlaylist.mockResolvedValueOnce({
      total: 5,
      tracks: [1, 2, 3].map((index) => ({
        id: `p${index}`,
        title: `Playlist Track ${index}`,
        webpageUrl: `https://www.youtube.com/watch?v=p${index}`,
      })),
    });

    const result = await service.enqueuePlaylist(
      { id: "PL1", type: "playlist" },
      "user-1",
    );

    expect(resolver.expandPlaylist).toHaveBeenCalledWith(
      { id: "PL1", type: "playlist" },
      100,
    );
    expect(result).toMatchObject({
      added: [
        expect.objectContaining({
          id: "p1",
          requestedBy: "user-1",
          title: "Playlist Track 1",
        }),
        expect.objectContaining({ id: "p2" }),
        expect.objectContaining({ id: "p3" }),
      ],
      remaining: 2,
    });
    expect(service.current?.id).toBe("p1");
    expect(service.queue()).toHaveLength(2);
  });

  it("does not enqueue a playlist that finishes after stop", async () => {
    const { resolver, service } = setup();
    let resolveExpansion!: (expansion: PlaylistExpansion) => void;
    resolver.expandPlaylist.mockImplementationOnce(
      () =>
        new Promise<PlaylistExpansion>((resolve) => {
          resolveExpansion = resolve;
        }),
    );

    const pending = service.enqueuePlaylist(
      { id: "PL-cancelled", type: "playlist" },
      "user-1",
    );
    service.stop();
    resolveExpansion({
      tracks: [
        {
          id: "late",
          title: "Late track",
          webpageUrl: "https://www.youtube.com/watch?v=late",
        },
      ],
      total: 1,
    });

    await expect(pending).resolves.toEqual({ added: [], remaining: 1 });
    expect(service.queue()).toHaveLength(0);
  });

  it("truncates a playlist beyond the configured limit", async () => {
    const { resolver, service } = setup({ maxTracksPerUser: 200 });
    resolver.expandPlaylist.mockResolvedValueOnce({
      total: 105,
      tracks: Array.from({ length: 105 }, (_, index) => ({
        id: `p${index + 1}`,
        title: `Playlist Track ${index + 1}`,
        webpageUrl: `https://www.youtube.com/watch?v=p${index + 1}`,
      })),
    });

    const result = await service.enqueuePlaylist(
      { id: "PL2", type: "playlist" },
      "user-1",
    );

    expect(result.added).toHaveLength(100);
    expect(result.remaining).toBe(5);
  });

  it("enqueues exactly 100 playlist tracks when the limit is met", async () => {
    const { resolver, service } = setup({ maxTracksPerUser: 200 });
    resolver.expandPlaylist.mockResolvedValueOnce({
      total: 100,
      tracks: Array.from({ length: 100 }, (_, index) => ({
        id: `p${index + 1}`,
        title: `Playlist Track ${index + 1}`,
        webpageUrl: `https://www.youtube.com/watch?v=p${index + 1}`,
      })),
    });

    const result = await service.enqueuePlaylist(
      { id: "PL100", type: "playlist" },
      "user-1",
    );

    expect(result.added).toHaveLength(100);
    expect(result.remaining).toBe(0);
    expect(service.queue()).toHaveLength(99);
  });

  it("truncates a playlist of 101 tracks to 100 with remaining 1", async () => {
    const { resolver, service } = setup({ maxTracksPerUser: 200 });
    resolver.expandPlaylist.mockResolvedValueOnce({
      total: 101,
      tracks: Array.from({ length: 101 }, (_, index) => ({
        id: `p${index + 1}`,
        title: `Playlist Track ${index + 1}`,
        webpageUrl: `https://www.youtube.com/watch?v=p${index + 1}`,
      })),
    });

    const result = await service.enqueuePlaylist(
      { id: "PL101", type: "playlist" },
      "user-1",
    );

    expect(result.added).toHaveLength(100);
    expect(result.remaining).toBe(1);
    expect(service.queue()).toHaveLength(99);
  });

  it("skips duplicate tracks while expanding a playlist", async () => {
    const { resolver, service } = setup();
    resolver.expandPlaylist.mockResolvedValueOnce({
      total: 3,
      tracks: [
        {
          id: "dup",
          title: "Duplicate Track",
          webpageUrl: "https://www.youtube.com/watch?v=dup",
        },
        {
          id: "dup",
          title: "Duplicate Track",
          webpageUrl: "https://www.youtube.com/watch?v=dup",
        },
        {
          id: "fresh",
          title: "Fresh Track",
          webpageUrl: "https://www.youtube.com/watch?v=fresh",
        },
      ],
    });

    const result = await service.enqueuePlaylist(
      { id: "PL3", type: "playlist" },
      "user-1",
    );

    expect(result.added.map((track) => track.id)).toEqual(["dup", "fresh"]);
    expect(result.remaining).toBe(0);
    expect(service.queue()).toHaveLength(1);
  });

  it("rejects expanding a video resource as a playlist", async () => {
    const { service } = setup();

    await expect(
      service.enqueuePlaylist({ id: "v1", type: "video" }, "user-1"),
    ).rejects.toThrow(
      "Solo se pueden expandir playlists de YouTube con !play.",
    );
  });

  it("restores volume and loop mode from the state store", () => {
    const { service, stateStore } = setup({ stateStore: true });

    expect(service.volume).toBe(30);
    expect(service.loopMode).toBe("track");
    expect(stateStore!.load).toHaveBeenCalled();
  });

  it("persists volume and loop changes to the state store", () => {
    const { service, stateStore } = setup({ stateStore: true });

    service.setVolume(55);
    service.setLoopMode("queue");

    expect(stateStore!.save).toHaveBeenCalledWith({
      loopMode: "queue",
      queue: [],
      volumePercent: 55,
    });
  });

  it("persists the loop reset when the queue is cleared or playback stops", () => {
    const { service, stateStore } = setup({ stateStore: true });

    service.setLoopMode("queue");
    service.clearQueued();
    expect(stateStore!.save).toHaveBeenLastCalledWith({
      loopMode: "off",
      queue: [],
      volumePercent: 30,
    });

    service.setLoopMode("track");
    service.stop();
    expect(stateStore!.save).toHaveBeenLastCalledWith({
      loopMode: "off",
      queue: [],
      volumePercent: 30,
    });
  });

  it("suppresses persistence during graceful shutdown stop", () => {
    const { service, stateStore } = setup({ stateStore: true });

    service.stop(false);

    expect(stateStore!.save).not.toHaveBeenCalled();
  });

  it("persists the queue with the current track at the head", async () => {
    const { service, stateStore } = setup({ stateStore: true });

    await service.enqueue("https://youtu.be/a", "user-1");
    await service.enqueue("https://youtu.be/b", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    expect(stateStore!.save).toHaveBeenLastCalledWith({
      loopMode: "track",
      queue: [
        {
          id: "a",
          requestedBy: "user-1",
          source: "https://www.youtube.com/watch?v=a",
          title: "Track a",
        },
        {
          id: "b",
          requestedBy: "user-1",
          source: "https://www.youtube.com/watch?v=b",
          title: "Track b",
        },
      ],
      volumePercent: 30,
    });
  });

  it("restores queued tracks only for users still connected", async () => {
    const { createPlayback, service } = setup({
      restoredState: {
        queue: [
          {
            id: "a",
            requestedBy: "user-1",
            requestedByUid: "uid-1",
            source: "https://www.youtube.com/watch?v=a",
            title: "Track a",
          },
          {
            id: "b",
            requestedBy: "user-2",
            requestedByUid: "uid-2",
            source: "https://www.youtube.com/watch?v=b",
            title: "Track b",
          },
        ],
      },
      stateStore: true,
    });

    expect(service.restoreQueuedTracks(["uid-2", "bot-uid"])).toBe(1);
    expect(service.current?.id).toBe("b");
    expect(service.queue()).toHaveLength(0);

    await new Promise((resolve) => setImmediate(resolve));
    expect(createPlayback).toHaveBeenCalled();
  });

  it("clears the persisted queue when nobody is connected", () => {
    const { createPlayback, service } = setup({
      restoredState: {
        queue: [
          {
            id: "a",
            requestedBy: "user-1",
            requestedByUid: "uid-1",
            source: "https://www.youtube.com/watch?v=a",
            title: "Track a",
          },
        ],
      },
      stateStore: true,
    });

    expect(service.restoreQueuedTracks(["bot-uid"])).toBe(0);
    expect(service.queue()).toHaveLength(0);
    expect(createPlayback).not.toHaveBeenCalled();
  });

  it("restores at most maxQueueTracks entries", () => {
    const { service } = setup({
      maxQueueTracks: 2,
      restoredState: {
        queue: [
          {
            id: "a",
            requestedBy: "user-1",
            requestedByUid: "uid-1",
            source: "https://www.youtube.com/watch?v=a",
            title: "Track a",
          },
          {
            id: "b",
            requestedBy: "user-1",
            requestedByUid: "uid-1",
            source: "https://www.youtube.com/watch?v=b",
            title: "Track b",
          },
          {
            id: "c",
            requestedBy: "user-1",
            requestedByUid: "uid-1",
            source: "https://www.youtube.com/watch?v=c",
            title: "Track c",
          },
        ],
      },
      stateStore: true,
    });

    expect(service.restoreQueuedTracks(["uid-1"])).toBe(2);
    expect(service.current?.id).toBe("a");
    expect(service.queue()).toHaveLength(1);
  });

  it("drops persisted entries without requestedByUid", () => {
    const { service } = setup({
      restoredState: {
        queue: [
          {
            id: "a",
            requestedBy: "user-1",
            source: "https://www.youtube.com/watch?v=a",
            title: "Track a",
          },
          {
            id: "b",
            requestedBy: "user-1",
            requestedByUid: "uid-1",
            source: "https://www.youtube.com/watch?v=b",
            title: "Track b",
          },
        ],
      },
      stateStore: true,
    });

    expect(service.restoreQueuedTracks(["uid-1"])).toBe(1);
    expect(service.current?.id).toBe("b");
    expect(service.queue()).toHaveLength(0);
  });

  it("restores duration when present in the persisted entry", () => {
    const { service } = setup({
      restoredState: {
        queue: [
          {
            durationSeconds: 42,
            id: "a",
            requestedBy: "user-1",
            requestedByUid: "uid-1",
            source: "https://www.youtube.com/watch?v=a",
            title: "Track a",
          },
        ],
      },
      stateStore: true,
    });

    expect(service.restoreQueuedTracks(["uid-1"])).toBe(1);
    expect(service.current?.durationSeconds).toBe(42);
  });

  it("counts every track that actually starts playing", async () => {
    const { playbackResolvers, service } = setup();

    await service.enqueue("https://youtu.be/a", "user-1");
    await service.enqueue("https://youtu.be/b", "user-1");
    await new Promise((resolve) => setImmediate(resolve));
    expect(service.tracksPlayed).toBe(1);

    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));
    expect(service.tracksPlayed).toBe(2);
    expect(service.current?.id).toBe("b");

    playbackResolvers[1]?.();
    await new Promise((resolve) => setImmediate(resolve));
    expect(service.current).toBeUndefined();
  });

  it("promotes playnext ahead of the pending queue", async () => {
    const { service } = setup();

    await service.enqueue("https://youtu.be/a", "user-1");
    await service.enqueue("https://youtu.be/b", "user-1");
    const promoted = await service.enqueueNext("https://youtu.be/c", "user-2");

    expect(promoted.id).toBe("c");
    expect(service.queue().map((track) => track.id)).toEqual(["c", "b"]);
  });

  it("moves and removes ranges from the pending queue", async () => {
    const { service } = setup();

    await service.enqueue("https://youtu.be/a", "user-1");
    await service.enqueue("https://youtu.be/b", "user-1");
    await service.enqueue("https://youtu.be/c", "user-1");
    await service.enqueue("https://youtu.be/d", "user-1");

    expect(service.moveQueued(3, 1)?.id).toBe("d");
    expect(service.queue().map((track) => track.id)).toEqual(["d", "b", "c"]);
    expect(service.removeQueuedRange(2, 3).map((track) => track.id)).toEqual([
      "b",
      "c",
    ]);
    expect(service.queue().map((track) => track.id)).toEqual(["d"]);
  });

  it("records most recently started tracks in history order", async () => {
    const { playbackResolvers, service } = setup();

    await service.enqueue("https://youtu.be/a", "alice");
    await service.enqueue("https://youtu.be/b", "bob");
    await new Promise((resolve) => setImmediate(resolve));
    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));

    expect(service.history().map((track) => track.id)).toEqual(["b", "a"]);
    expect(service.history()[0]?.requestedBy).toBe("bob");
  });

  it("rejects enqueues beyond the total queue cap", async () => {
    const { service } = setup({ maxQueueTracks: 1 });

    await service.enqueue("https://youtu.be/a", "user-1");
    await service.enqueue("https://youtu.be/b", "user-1");

    await expect(
      service.enqueue("https://youtu.be/c", "user-1"),
    ).rejects.toThrow("La cola está llena");
  });

  it("rejects enqueues beyond the per-user cap counting the current track", async () => {
    const { service } = setup({ maxTracksPerUser: 1 });

    await service.enqueue("https://youtu.be/a", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    await expect(
      service.enqueue("https://youtu.be/b", "user-1"),
    ).rejects.toThrow("Límite de 1 pistas por usuario");
    await expect(
      service.enqueue("https://youtu.be/x", "user-2"),
    ).resolves.toMatchObject({ id: "x" });
  });

  it("counts per-user cap by UID, not display name", async () => {
    const { service } = setup({ maxTracksPerUser: 1 });

    await service.enqueue("https://youtu.be/a", "user-1", "uid-1");
    await new Promise((resolve) => setImmediate(resolve));

    await expect(
      service.enqueue("https://youtu.be/b", "user-1-renamed", "uid-1"),
    ).rejects.toThrow("Límite de 1 pistas por usuario");
  });

  it("halts a playlist expansion when the queue cap is hit", async () => {
    const { resolver, service } = setup({ maxQueueTracks: 1 });
    resolver.expandPlaylist.mockResolvedValueOnce({
      total: 5,
      tracks: Array.from({ length: 5 }, (_, index) => ({
        id: `p${index + 1}`,
        title: `Playlist Track ${index + 1}`,
        webpageUrl: `https://www.youtube.com/watch?v=p${index + 1}`,
      })),
    });

    const result = await service.enqueuePlaylist(
      { id: "PL3", type: "playlist" },
      "user-1",
    );

    expect(result.added).toHaveLength(2);
    expect(result.remaining).toBe(3);
  });

  it("rejects concurrent playlist expansions", async () => {
    const { resolver, service } = setup();
    let releaseFirst!: () => void;
    resolver.expandPlaylist.mockReturnValueOnce(
      new Promise((resolve) => {
        releaseFirst = () =>
          resolve({
            tracks: [
              {
                id: "p1",
                title: "Playlist Track",
                webpageUrl: "https://www.youtube.com/watch?v=p1",
              },
            ],
          });
      }),
    );

    const first = service.enqueuePlaylist(
      { id: "PL4", type: "playlist" },
      "user-1",
    );
    await expect(
      service.enqueuePlaylist({ id: "PL5", type: "playlist" }, "user-2"),
    ).rejects.toThrow("Ya hay una playlist");
    releaseFirst();
    await expect(first).resolves.toMatchObject({ added: [{ id: "p1" }] });
  });

  it("enqueues direct audio URLs through the direct URL resolver", async () => {
    const { directUrlResolverMocks, service } = setup({
      directUrlResolver: true,
    });

    const track = await service.enqueue(
      "https://cdn.example.test/audio.mp3",
      "user-1",
    );

    expect(directUrlResolverMocks.getTrack).toHaveBeenCalledWith(
      "https://cdn.example.test/audio.mp3",
    );
    expect(track).toMatchObject({
      requestedBy: "user-1",
      title: "Radio: ice1.somafm.com",
    });
  });

  it("rejects URLs the direct URL resolver does not match", async () => {
    const { directUrlResolverMocks, service } = setup({
      directUrlResolver: true,
    });
    directUrlResolverMocks.match.mockResolvedValue(false);

    await expect(
      service.enqueue("https://cdn.example.test/page.html", "user-1"),
    ).rejects.toThrow("No reconozco ese link");
  });

  it("resolves TuneIn page links to their stream", async () => {
    const tuneInStreamUrl = vi.fn(() =>
      Promise.resolve("https://stream.example/jfk"),
    );
    const { directUrlResolverMocks, service } = setup({
      directUrlResolver: true,
      tuneInStreamUrl,
    });
    directUrlResolverMocks.match.mockResolvedValueOnce(false);

    const track = await service.enqueue(
      "https://tunein.com/radio/JFK-Radio-s270143/",
      "user-1",
    );

    expect(tuneInStreamUrl).toHaveBeenCalledWith(
      "https://tunein.com/radio/JFK-Radio-s270143/",
    );
    expect(directUrlResolverMocks.getTrack).toHaveBeenCalledWith(
      "https://stream.example/jfk",
    );
    expect(track).toMatchObject({
      requestedBy: "user-1",
      title: "Radio: ice1.somafm.com",
    });
  });

  it("plays direct URLs without calling yt-dlp", async () => {
    const { createPlayback, directUrlResolverMocks, resolver, service } = setup(
      { directUrlResolver: true },
    );

    await service.enqueue("https://cdn.example.test/audio.mp3", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    expect(resolver.getAudioUrlFromUrl).not.toHaveBeenCalled();
    expect(directUrlResolverMocks.getAudioUrl).toHaveBeenCalledWith(
      "https://ice1.somafm.com/groovesalad-128-mp3",
    );
    expect(createPlayback).toHaveBeenCalled();
  });

  it("skips loudness normalization for live radio streams", async () => {
    // Endless streams have no measured profile, so they used to play through
    // dynamic single-pass loudnorm: audible gain-riding on a pre-mastered
    // broadcast chain. Finite tracks keep their target.
    const { createPlayback, service } = setup({
      directUrlResolver: true,
      loudnessProfiler: new LoudnessProfiler({ targetLufs: -16 }),
    });

    await service.enqueue("https://cdn.example.test/audio.mp3", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    const radioOptions = (createPlayback as Mock).mock.calls.at(-1)?.[3] as
      Record<string, unknown> | undefined;
    expect(radioOptions).not.toHaveProperty("loudnessTargetLufs");
    expect(radioOptions).not.toHaveProperty("loudnessProfile");
  });

  it("keeps loudness normalization for finite tracks", async () => {
    const { createPlayback, resolver, service } = setup({
      loudnessProfiler: new LoudnessProfiler({ targetLufs: -16 }),
    });
    resolver.getTrack.mockResolvedValueOnce({
      durationSeconds: 180,
      id: "finite123",
      title: "Finite Track",
      webpageUrl: "https://www.youtube.com/watch?v=finite123",
    });

    await service.enqueue("https://youtu.be/finite123", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    const options = (createPlayback as Mock).mock.calls.at(-1)?.[3] as
      Record<string, unknown> | undefined;
    expect(options).toMatchObject({ loudnessTargetLufs: -16 });
  });

  it("reuses a persisted audio URL without calling yt-dlp", async () => {
    const cache = AudioUrlCache.memoryOnly();
    cache.set(
      "https://www.youtube.com/watch?v=cached",
      "https://media.example/cached",
      Date.now() + 10 * 60_000,
    );
    const { resolver, service } = setup({ audioUrlCache: cache });
    resolver.getTrack.mockImplementation((resource: { id: string }) =>
      Promise.resolve({
        id: resource.id,
        title: `Track ${resource.id}`,
        webpageUrl: `https://www.youtube.com/watch?v=${resource.id}`,
      }),
    );

    await service.enqueue("https://youtu.be/cached", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    expect(resolver.getAudioUrlFromUrl).not.toHaveBeenCalled();
    expect(service.current?.id).toBe("cached");
  });

  it("persists SoundCloud audio URLs so restarts skip re-resolution", async () => {
    // SoundCloud resolutions used to skip the persistent cache entirely, so
    // every repeat play after a restart paid the full resolution again.
    const cache = AudioUrlCache.memoryOnly();
    const { service, soundcloudResolver } = setup({
      audioUrlCache: cache,
      soundcloudResolver: true,
    });
    // The default SoundCloud mock rejects getTrack (API down); this test
    // needs the happy path. No inline audioUrl: real SoundCloud metadata does
    // not carry one, so audio resolution goes through getAudioUrl later.
    soundcloudResolver.getTrack.mockImplementation((url?: string) =>
      Promise.resolve({
        id: "soundcloud-track",
        title: "SoundCloud Track",
        webpageUrl: url ?? "https://soundcloud.com/artist/track",
      }),
    );

    await service.enqueue("https://soundcloud.com/artist/track", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    expect(soundcloudResolver.getAudioUrl).toHaveBeenCalledTimes(1);
    const persisted = cache.get("https://soundcloud.com/artist/track");
    expect(persisted?.url).toBe("https://media.example/soundcloud-api");
    expect(persisted?.expiresAt).toBeGreaterThan(Date.now() + 30 * 60_000);
  });

  it("rejects seek when nothing is playing", () => {
    const { service } = setup();

    expect(() => service.seek(30)).toThrow("No hay nada reproduciéndose");
  });

  it("seeks within the current track and keeps it at the head", async () => {
    const { createPlayback, playbackResolvers, resolver, service } = setup();
    resolver.getTrack.mockResolvedValueOnce({
      audioUrl: "https://media.example/audio",
      durationSeconds: 100,
      id: "a",
      title: "Track a",
      webpageUrl: "https://www.youtube.com/watch?v=a",
    });

    await service.enqueue("https://youtu.be/a", "user-1");
    await new Promise((resolve) => setImmediate(resolve));
    expect(createPlayback).toHaveBeenCalledTimes(1);

    service.seek(150);
    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));

    expect(createPlayback).toHaveBeenCalledTimes(2);
    expect(createPlayback).toHaveBeenLastCalledWith(
      "https://media.example/audio",
      expect.anything(),
      expect.anything(),
      expect.objectContaining({
        seekSeconds: 99,
      }),
    );
    expect(service.current?.id).toBe("a");
    expect(service.queue()).toHaveLength(0);
  });

  it("seeks without a known duration passes the raw offset", async () => {
    const { createPlayback, playbackResolvers, service } = setup();

    await service.enqueue("https://youtu.be/a", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    service.seek(500);
    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));

    expect(createPlayback).toHaveBeenLastCalledWith(
      "https://media.example/a",
      expect.anything(),
      expect.anything(),
      expect.objectContaining({
        seekSeconds: 500,
      }),
    );
  });

  it("treats a seek as the same play and keeps !previous on the prior track", async () => {
    const {
      onPlaybackFinished,
      onPlaybackStarted,
      playbackResolvers,
      resolver,
      service,
    } = setup({ framesSent: 500 });
    resolver.getTrack.mockResolvedValue({
      audioUrl: "https://media.example/audio",
      durationSeconds: 300,
      id: "a",
      title: "Track a",
      webpageUrl: "https://www.youtube.com/watch?v=a",
    });
    await service.enqueue("https://youtu.be/a", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    service.seek(90);
    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));

    expect(onPlaybackStarted).toHaveBeenCalledTimes(1);
    expect(onPlaybackFinished).not.toHaveBeenCalled();
    expect(service.tracksPlayed).toBe(1);
    expect(service.history()).toHaveLength(1);
    // Position continues from the seek target: 90s + 500 frames * 20ms.
    expect(service.playbackPositionMs).toBe(100_000);
  });

  it("reports a restarted play as skipped when skipped before it resumes", async () => {
    const { onPlaybackFinished, playbackResolvers, service } = setup();
    await service.enqueue("https://youtu.be/a", "user-1");
    await service.enqueue("https://youtu.be/b", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    service.seek(10);
    service.skip();
    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));

    expect(onPlaybackFinished).toHaveBeenCalledTimes(1);
    expect(onPlaybackFinished.mock.calls[0]?.[2]).toBe("skipped");
  });

  describe("YoutubePlaybackService playlists", () => {
    const directory = mkdtempSync(join(tmpdir(), "rhapsod-pl-svc-"));
    afterAll(() => {
      rmSync(directory, { force: true, recursive: true });
    });
    let counter = 0;
    function freshStore(): PlaylistStore {
      return new PlaylistStore(join(directory, `pl-${counter++}.json`));
    }
    function track(id: string) {
      return {
        id,
        source: `https://www.youtube.com/watch?v=${id}`,
        title: `Track ${id}`,
      };
    }

    it("throws when saving an empty queue", () => {
      const { service } = setup({ playlistStore: freshStore() });
      expect(() => service.savePlaylist("fiesta", "uid-1")).toThrow(
        /cola está vacía/,
      );
    });

    it("saves the pending queue as a playlist", async () => {
      const store = freshStore();
      const { service } = setup({ playlistStore: store });
      await service.enqueue("https://youtu.be/a", "user-1");
      await service.enqueue("https://youtu.be/b", "user-1");
      await service.enqueue("https://youtu.be/c", "user-1");
      await new Promise((resolve) => setImmediate(resolve));

      const count = service.savePlaylist("Fiesta", "uid-1");
      expect(count).toBe(2); // b and c pending; a is playing
      expect(store.load("uid-1", "fiesta")?.tracks).toHaveLength(2);
    });

    it("loads a playlist into the queue", () => {
      const store = freshStore();
      store.save("uid-1", "fiesta", [track("b"), track("c")]);
      const { service } = setup({ playlistStore: store });

      const count = service.loadPlaylist("fiesta", "user-1", "uid-1");
      expect(count).toBe(2);
      expect(service.current?.id).toBe("b");
      expect(service.queue()).toHaveLength(1);
    });

    it("lists and shows only the caller's playlists", () => {
      const store = freshStore();
      store.save("uid-1", "fiesta", [track("a")]);
      store.save("uid-2", "otra", [track("a")]);
      const { service } = setup({ playlistStore: store });

      expect(service.listPlaylists("uid-1").map((p) => p.name)).toEqual([
        "fiesta",
      ]);
      expect(service.showPlaylist("fiesta", "uid-1")).toBeDefined();
      expect(service.showPlaylist("otra", "uid-1")).toBeUndefined();
    });

    it("deletes own playlists and allows admin cross-user deletion", () => {
      const store = freshStore();
      store.save("uid-2", "fiesta", [track("a")]);
      const { service } = setup({ playlistStore: store });

      expect(service.deletePlaylist("fiesta", "uid-1", false)).toBe(false);
      expect(service.deletePlaylist("fiesta", "uid-1", true)).toBe(true);
      expect(store.load("uid-2", "fiesta")).toBeUndefined();
    });

    it("stops loading when the queue limit is reached", () => {
      const store = freshStore();
      store.save("uid-1", "fiesta", [track("a"), track("b"), track("c")]);
      const { service } = setup({ playlistStore: store, maxQueueTracks: 1 });

      const count = service.loadPlaylist("fiesta", "user-1", "uid-1");
      expect(count).toBe(2); // one playing, one queued; the third is rejected
      expect(service.queue()).toHaveLength(1);
    });

    it("resolves a YouTube playlist URL into tracks", async () => {
      const { resolver, service } = setup();
      (resolver.expandPlaylist as Mock).mockResolvedValueOnce({
        total: 2,
        tracks: [
          {
            durationSeconds: 210,
            id: "a",
            title: "Track a",
            webpageUrl: "https://www.youtube.com/watch?v=a",
          },
          {
            id: "b",
            title: "Track b",
            webpageUrl: "https://www.youtube.com/watch?v=b",
          },
        ],
      });
      const result = await service.resolvePlaylistTracks(
        "https://www.youtube.com/playlist?list=PL123",
      );
      expect(resolver.expandPlaylist).toHaveBeenCalledWith(
        { id: "PL123", type: "playlist" },
        200,
      );
      expect(result.source).toBe("playlist");
      expect(result.tracks).toHaveLength(2);
      expect(result.tracks[0]).toMatchObject({
        durationSeconds: 210,
        id: "a",
        source: "https://www.youtube.com/watch?v=a",
        title: "Track a",
      });
      expect(result.tracks[1]?.durationSeconds).toBeUndefined();
    });

    it("resolves a single YouTube video URL into one track", async () => {
      const { resolver, service } = setup();
      (resolver.getTrackFromUrl as Mock).mockResolvedValueOnce({
        id: "abc",
        title: "Single",
        webpageUrl: "https://www.youtube.com/watch?v=abc",
      });
      const result = await service.resolvePlaylistTracks(
        "https://www.youtube.com/watch?v=abc",
      );
      expect(result.source).toBe("video");
      expect(result.tracks).toHaveLength(1);
      expect(result.tracks[0]).toMatchObject({
        id: "abc",
        source: "https://www.youtube.com/watch?v=abc",
        title: "Single",
      });
    });

    it("rejects non-YouTube URLs when adding tracks", async () => {
      const { service } = setup();
      await expect(
        service.resolvePlaylistTracks("https://open.spotify.com/track/abc"),
      ).rejects.toThrow(/Solo se soportan URLs de YouTube/);
      await expect(
        service.resolvePlaylistTracks("duki rockstar"),
      ).rejects.toThrow(/Solo se soportan URLs de YouTube/);
    });

    it("adds resolved tracks through the playlist store", () => {
      const store = freshStore();
      const { service } = setup({ playlistStore: store });
      const result = service.addPlaylistTracks(
        "fiesta",
        [track("a"), track("b")],
        "uid-1",
      );
      expect(result).toMatchObject({ added: 2, created: true, total: 2 });
      expect(store.load("uid-1", "fiesta")?.tracks).toHaveLength(2);
    });

    it("removes, renames and inspects playlists through the store", () => {
      const store = freshStore();
      store.save("uid-1", "fiesta", [track("a"), track("b")]);
      const { service } = setup({ playlistStore: store });

      expect(service.removePlaylistTrack("fiesta", 2, "uid-1", false)).toEqual({
        status: "removed",
        total: 1,
      });
      expect(
        service.renamePlaylist("fiesta", "partido", "uid-1", false),
      ).toEqual({ status: "renamed" });
      const info = service.getPlaylistInfo("partido", "uid-1");
      expect(info?.trackCount).toBe(1);
      expect(service.getPlaylistInfo("partido", "other")).toBeUndefined();
    });
  });

  describe("YoutubePlaybackService redirect re-routing", () => {
    it("re-routes an unrecognized URL through the redirect resolver", async () => {
      const resolve = vi.fn(() =>
        Promise.resolve("https://www.youtube.com/watch?v=abc"),
      );
      const redirectResolver = { resolve } as unknown as RedirectResolver;
      const { resolver, service } = setup({ redirectResolver });

      await service.enqueue("https://spotify.link/abc", "user-1");
      await new Promise((resolveTick) => setImmediate(resolveTick));

      expect(resolve).toHaveBeenCalledWith("https://spotify.link/abc");
      expect(resolver.getTrack).toHaveBeenCalledWith({
        id: "abc",
        type: "video",
      });
      expect(service.current?.id).toBe("abc");
    });

    it("still fails when the redirect target is not recognized", async () => {
      const resolve = vi.fn(() =>
        Promise.resolve("https://somepage.example/thing"),
      );
      const redirectResolver = { resolve } as unknown as RedirectResolver;
      const { service } = setup({ redirectResolver });

      await expect(
        service.enqueue("https://bit.ly/xyz", "user-1"),
      ).rejects.toThrow(/No reconozco ese link/);
    });
  });

  it("replays the previous track at the front while playing", async () => {
    const { createPlayback, playbackResolvers, service } = setup();

    await service.enqueue("https://youtu.be/a", "user-1");
    await new Promise((resolve) => setImmediate(resolve));
    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));
    await service.enqueue("https://youtu.be/b", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    const replayed = service.replayPrevious();

    expect(replayed.id).toBe("a");
    expect(service.queue()[0]?.id).toBe("a");
    expect(createPlayback).toHaveBeenCalledTimes(2);
  });

  it("replays the last finished track when idle", async () => {
    const { createPlayback, playbackResolvers, service } = setup();

    await service.enqueue("https://youtu.be/a", "user-1");
    await new Promise((resolve) => setImmediate(resolve));
    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));
    service.stop();
    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));

    const replayed = service.replayPrevious();
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));

    expect(replayed.id).toBe("a");
    expect(service.current?.id).toBe("a");
    expect(createPlayback).toHaveBeenCalledTimes(2);
  });

  it("rejects replay when there is no history", () => {
    const { service } = setup();

    expect(() => service.replayPrevious()).toThrow(
      "No hay ninguna canción anterior",
    );
  });

  it("does not break the chain when an observability callback throws", async () => {
    const {
      createPlayback,
      onPlaybackError,
      onPlaybackFinished,
      onPlaybackStarted,
      onTiming,
      playbackResolvers,
      resolver,
      service,
    } = setup();
    onPlaybackStarted.mockImplementation(() => {
      throw new Error("metrics broken");
    });
    onTiming.mockImplementation(() => {
      throw new Error("metrics broken");
    });
    onPlaybackFinished.mockImplementation(() => {
      throw new Error("metrics broken");
    });
    onPlaybackError.mockImplementation(() => {
      throw new Error("metrics broken");
    });
    resolver.getTrack.mockImplementation((resource: { id: string }) =>
      Promise.resolve({
        ...(resource.id === "first"
          ? { audioUrl: "https://media.example/first" }
          : {}),
        id: resource.id,
        title: `Track ${resource.id}`,
        webpageUrl: `https://www.youtube.com/watch?v=${resource.id}`,
      }),
    );
    await service.enqueue("https://youtu.be/first", "user-1");
    await service.enqueue("https://youtu.be/second", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    expect(service.current?.id).toBe("first");
    expect(createPlayback).toHaveBeenCalledTimes(1);

    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));

    expect(service.current?.id).toBe("second");
    expect(createPlayback).toHaveBeenCalledTimes(2);
  });

  it("does not apply a stale seek to the next track after a failed seek", async () => {
    const { createPlayback, playbackResolvers, resolver, service } = setup();
    resolver.getTrack.mockImplementation((resource: { id: string }) =>
      Promise.resolve({
        id: resource.id,
        title: `Track ${resource.id}`,
        webpageUrl: `https://www.youtube.com/watch?v=${resource.id}`,
      }),
    );
    resolver.getAudioUrlFromUrl.mockImplementation(() =>
      Promise.resolve("https://media.example/audio?expire=1000000000"),
    );
    await service.enqueue("https://youtu.be/first", "user-1");
    await service.enqueue("https://youtu.be/second", "user-1");
    await new Promise((resolve) => setImmediate(resolve));
    expect(service.current?.id).toBe("first");

    service.seek(30);
    resolver.getAudioUrlFromUrl.mockRejectedValueOnce(
      new Error("audio unavailable"),
    );
    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));

    expect(service.current?.id).toBe("second");
    const lastOptions = (createPlayback as Mock).mock.calls.at(-1)?.[3] as {
      seekSeconds?: number;
    };
    expect(lastOptions?.seekSeconds).toBeUndefined();
  });

  it("expands a SoundCloud set link through the music link path", async () => {
    const { alternativeResolver, service } = setup();
    alternativeResolver.findAlternative.mockResolvedValue({
      provider: "youtube",
      url: "https://youtu.be/fallback",
    });

    const track = await service.enqueue(
      "https://soundcloud.com/artist/sets/mix",
      "user-1",
    );

    expect(alternativeResolver.findAlternative).toHaveBeenCalledWith(
      "https://soundcloud.com/artist/sets/mix",
    );
    expect(track).toMatchObject({ id: "fallback" });
  });

  it("prewarms the next track after the midpoint and reuses its stream", async () => {
    // Real sessions start with framesSent 0 and flip once the prebuffer
    // drains; the mock must do the same or the prewarm trigger's stability
    // poll (the production path) never runs in tests.
    const metrics = {
      bufferedBytes: 0,
      framesSent: 0,
      maxBufferedBytes: 3_840,
      rebufferEvents: 0,
      underruns: 0,
    };
    const { createPlayback, playbackResolvers, resolver, service } = setup({
      metrics,
      prewarmNext: true,
    });
    resolver.getTrack.mockImplementation((resource: { id: string }) =>
      Promise.resolve({
        durationSeconds: 120,
        ...(resource.id === "first"
          ? { audioUrl: "https://media.example/first" }
          : {}),
        id: resource.id,
        title: `Track ${resource.id}`,
        webpageUrl: `https://www.youtube.com/watch?v=${resource.id}`,
      }),
    );

    await service.enqueue("https://youtu.be/first", "user-1");
    await service.enqueue("https://youtu.be/second", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    expect(service.current?.id).toBe("first");
    expect(createPlayback).toHaveBeenCalledTimes(1);

    // First frame arrives before the stability poll's first 100ms tick: the
    // poll fires, and the prewarm check runs with playedMs already past the
    // 60s midpoint of the 120s track, arming the warm stream immediately.
    metrics.framesSent = Math.ceil(65_000 / 20);
    await new Promise((resolve) => setTimeout(resolve, 180));

    const next = service.queue()[0];
    expect(next?.id).toBe("second");
    expect(createPlayback).toHaveBeenCalledTimes(1);

    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(service.current?.id).toBe("second");
    expect(createPlayback).toHaveBeenCalledTimes(2);
    expect((createPlayback as Mock).mock.calls.at(-1)?.[3]).toHaveProperty(
      "stream",
    );
  });

  it("reports start delay and handoff gap per play", async () => {
    const { onPlaybackFinished, playbackResolvers, service } = setup({
      metrics: {
        bufferedBytes: 0,
        firstFrameDelayMs: 40,
        framesSent: 1,
        maxBufferedBytes: 3_840,
        rebufferEvents: 0,
        underruns: 0,
      },
    });
    await service.enqueue("https://youtu.be/first", "user-1");
    await service.enqueue("https://youtu.be/second", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));
    playbackResolvers[1]?.();
    await new Promise((resolve) => setImmediate(resolve));

    const kpisFor = (id: string): Record<string, unknown> | undefined =>
      (
        onPlaybackFinished.mock.calls.find(
          (call) => (call[0] as { id: string }).id === id,
        ) as unknown[] | undefined
      )?.[3] as Record<string, unknown> | undefined;
    const first = kpisFor("first");
    const second = kpisFor("second");
    expect(first).toMatchObject({ coldStart: true, prewarmed: false });
    expect(first?.startDelayMs).toBeGreaterThanOrEqual(40);
    expect(first).not.toHaveProperty("handoffGapMs");
    expect(second).toMatchObject({ coldStart: false, prewarmed: false });
    expect(second?.handoffGapMs).toBeGreaterThanOrEqual(40);

    // After the driver sat idle, the next play is a cold start again.
    await service.enqueue("https://youtu.be/third", "user-1");
    await new Promise((resolve) => setImmediate(resolve));
    playbackResolvers[2]?.();
    await new Promise((resolve) => setImmediate(resolve));
    expect(kpisFor("third")).toMatchObject({ coldStart: true });
    expect(kpisFor("third")).not.toHaveProperty("handoffGapMs");
  });

  it("reports the silence between tracks and the wait from command to audio", async () => {
    const lastAudioFrameAt = Date.now() - 500;
    const { onPlaybackFinished, playbackResolvers, service } = setup({
      metrics: {
        bufferedBytes: 0,
        firstFrameDelayMs: 40,
        framesSent: 1,
        lastAudioFrameAt,
        maxBufferedBytes: 3_840,
        rebufferEvents: 0,
        underruns: 0,
      },
    });
    const requestedAt = Date.now();
    await service.enqueue("https://youtu.be/first", "user-1");
    await service.enqueue("https://youtu.be/second", "user-1");
    await new Promise((resolve) => setImmediate(resolve));
    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));
    playbackResolvers[1]?.();
    await new Promise((resolve) => setImmediate(resolve));

    const kpisFor = (id: string): Record<string, number> | undefined =>
      (
        onPlaybackFinished.mock.calls.find(
          (call) => (call[0] as { id: string }).id === id,
        ) as unknown[] | undefined
      )?.[3] as Record<string, number> | undefined;
    const first = kpisFor("first");
    const second = kpisFor("second");
    // Measured from the first play's last audio frame, not from when its
    // session was torn down.
    expect(second?.interTrackGapMs).toBeGreaterThanOrEqual(540);
    expect(first).not.toHaveProperty("interTrackGapMs");
    // Only the cold start measures from the command.
    expect(first?.commandToFirstAudioMs).toBeGreaterThanOrEqual(40);
    expect(first?.commandToFirstAudioMs).toBeLessThan(
      Date.now() - requestedAt + 40 + 1,
    );
    expect(second).not.toHaveProperty("commandToFirstAudioMs");
  });

  it("counts the first play after !stop as a cold start", async () => {
    const { onPlaybackFinished, playbackResolvers, service } = setup({
      metrics: {
        bufferedBytes: 0,
        firstFrameDelayMs: 40,
        framesSent: 1,
        maxBufferedBytes: 3_840,
        rebufferEvents: 0,
        underruns: 0,
      },
    });
    await service.enqueue("https://youtu.be/first", "user-1");
    await new Promise((resolve) => setImmediate(resolve));
    service.stop();
    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));

    await service.enqueue("https://youtu.be/second", "user-1");
    await new Promise((resolve) => setImmediate(resolve));
    playbackResolvers[1]?.();
    await new Promise((resolve) => setImmediate(resolve));

    const call = onPlaybackFinished.mock.calls.find(
      (entry) => (entry[0] as { id: string }).id === "second",
    ) as unknown[] | undefined;
    expect(call?.[3]).toMatchObject({ coldStart: true });
    expect(call?.[3]).not.toHaveProperty("handoffGapMs");
  });

  it("starts and ends a track at the music bounds of its video", async () => {
    const boundsFor = vi.fn<NonMusicSegmentSource["boundsFor"]>((track) =>
      Promise.resolve(
        track.id === "first"
          ? { endSeconds: 200, startSeconds: 12 }
          : undefined,
      ),
    );
    const { createPlayback, resolver, service } = setup({
      nonMusicSegments: { boundsFor },
    });
    resolver.getTrack.mockImplementation((resource: { id: string }) =>
      Promise.resolve({
        durationSeconds: 240,
        id: resource.id,
        title: `Track ${resource.id}`,
        webpageUrl: `https://www.youtube.com/watch?v=${resource.id}`,
      }),
    );

    await service.enqueue("https://youtu.be/first", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    expect(service.current?.id).toBe("first");
    expect((createPlayback as Mock).mock.calls.at(-1)?.[3]).toMatchObject({
      endSeconds: 200,
      seekSeconds: 12,
    });
  });

  it("keeps the music end when a seek restarts the track", async () => {
    const { createPlayback, playbackResolvers, resolver, service } = setup({
      nonMusicSegments: {
        boundsFor: () => Promise.resolve({ endSeconds: 200, startSeconds: 12 }),
      },
    });
    resolver.getTrack.mockImplementation((resource: { id: string }) =>
      Promise.resolve({
        durationSeconds: 240,
        id: resource.id,
        title: `Track ${resource.id}`,
        webpageUrl: `https://www.youtube.com/watch?v=${resource.id}`,
      }),
    );
    await service.enqueue("https://youtu.be/first", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    service.seek(30);
    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));

    expect(service.current?.id).toBe("first");
    expect((createPlayback as Mock).mock.calls.at(-1)?.[3]).toMatchObject({
      endSeconds: 200,
      seekSeconds: 30,
    });
  });

  it("plays the whole track when the segment lookup fails", async () => {
    const { createPlayback, resolver, service } = setup({
      nonMusicSegments: {
        boundsFor: () => Promise.reject(new Error("lookup down")),
      },
    });
    resolver.getTrack.mockImplementation((resource: { id: string }) =>
      Promise.resolve({
        durationSeconds: 240,
        id: resource.id,
        title: `Track ${resource.id}`,
        webpageUrl: `https://www.youtube.com/watch?v=${resource.id}`,
      }),
    );

    await service.enqueue("https://youtu.be/first", "user-1");
    await new Promise((resolve) => setImmediate(resolve));

    expect(service.current?.id).toBe("first");
    const options = (createPlayback as Mock).mock.calls.at(-1)?.[3] as {
      endSeconds?: number;
      seekSeconds?: number;
    };
    expect(options.seekSeconds).toBeUndefined();
    expect(options.endSeconds).toBeUndefined();
  });

  it("spawns the prewarmed stream at the next track's music bounds", async () => {
    const metrics = {
      bufferedBytes: 0,
      framesSent: 0,
      maxBufferedBytes: 3_840,
      rebufferEvents: 0,
      underruns: 0,
    };
    const { createPcmStreamMock, resolver, service } = setup({
      metrics,
      nonMusicSegments: {
        boundsFor: (track) =>
          Promise.resolve(
            track.id === "second"
              ? { endSeconds: 110, startSeconds: 8 }
              : undefined,
          ),
      },
      prewarmNext: true,
    });
    resolver.getTrack.mockImplementation((resource: { id: string }) =>
      Promise.resolve({
        durationSeconds: 120,
        id: resource.id,
        title: `Track ${resource.id}`,
        webpageUrl: `https://www.youtube.com/watch?v=${resource.id}`,
      }),
    );
    await service.enqueue("https://youtu.be/first", "user-1");
    await service.enqueue("https://youtu.be/second", "user-1");
    await new Promise((resolve) => setImmediate(resolve));
    metrics.framesSent = Math.ceil(65_000 / 20);
    await new Promise((resolve) => setTimeout(resolve, 180));

    expect(createPcmStreamMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ endSeconds: 110, seekSeconds: 8 }),
    );
  });

  it("prewarms at the midpoint of the trimmed track, not of the video", async () => {
    const metrics = {
      bufferedBytes: 0,
      framesSent: 0,
      maxBufferedBytes: 3_840,
      rebufferEvents: 0,
      underruns: 0,
    };
    const { createPcmStreamMock, resolver, service } = setup({
      metrics,
      nonMusicSegments: {
        boundsFor: (track) =>
          Promise.resolve(
            track.id === "first"
              ? { endSeconds: 100, startSeconds: 10 }
              : undefined,
          ),
      },
      prewarmNext: true,
    });
    resolver.getTrack.mockImplementation((resource: { id: string }) =>
      Promise.resolve({
        durationSeconds: 240,
        id: resource.id,
        title: `Track ${resource.id}`,
        webpageUrl: `https://www.youtube.com/watch?v=${resource.id}`,
      }),
    );
    await service.enqueue("https://youtu.be/first", "user-1");
    await service.enqueue("https://youtu.be/second", "user-1");
    await new Promise((resolve) => setImmediate(resolve));
    // 50 s into a play that runs from 10 s to 100 s: past its midpoint, but
    // short of half the 240 s video.
    metrics.framesSent = Math.ceil(50_000 / 20);
    await new Promise((resolve) => setTimeout(resolve, 180));

    expect(createPcmStreamMock).toHaveBeenCalled();
  });

  it("marks a play started from the prewarmed stream", async () => {
    const metrics = {
      bufferedBytes: 0,
      framesSent: 0,
      maxBufferedBytes: 3_840,
      rebufferEvents: 0,
      underruns: 0,
    };
    const { onPlaybackFinished, playbackResolvers, resolver, service } = setup({
      metrics,
      prewarmNext: true,
    });
    resolver.getTrack.mockImplementation((resource: { id: string }) =>
      Promise.resolve({
        durationSeconds: 120,
        id: resource.id,
        title: `Track ${resource.id}`,
        webpageUrl: `https://www.youtube.com/watch?v=${resource.id}`,
      }),
    );
    await service.enqueue("https://youtu.be/first", "user-1");
    await service.enqueue("https://youtu.be/second", "user-1");
    await new Promise((resolve) => setImmediate(resolve));
    metrics.framesSent = Math.ceil(65_000 / 20);
    await new Promise((resolve) => setTimeout(resolve, 180));
    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setTimeout(resolve, 50));
    playbackResolvers[1]?.();
    await new Promise((resolve) => setImmediate(resolve));

    const call = onPlaybackFinished.mock.calls.find(
      (entry) => (entry[0] as { id: string }).id === "second",
    ) as unknown[] | undefined;
    expect(call?.[3]).toMatchObject({ coldStart: false, prewarmed: true });
  });

  it("does not prewarm before the midpoint", async () => {
    const metrics = {
      bufferedBytes: 0,
      framesSent: 0,
      maxBufferedBytes: 3_840,
      rebufferEvents: 0,
      underruns: 0,
    };
    const { createPlayback, playbackResolvers, resolver, service } = setup({
      metrics,
      prewarmNext: true,
    });
    resolver.getTrack.mockImplementation((resource: { id: string }) =>
      Promise.resolve({
        durationSeconds: 120,
        id: resource.id,
        title: `Track ${resource.id}`,
        webpageUrl: `https://www.youtube.com/watch?v=${resource.id}`,
      }),
    );

    await service.enqueue("https://youtu.be/first", "user-1");
    await service.enqueue("https://youtu.be/second", "user-1");
    await new Promise((resolve) => setImmediate(resolve));
    // First frame only: 20s into a 120s track, far from the midpoint.
    metrics.framesSent = Math.ceil(20_000 / 20);
    await new Promise((resolve) => setTimeout(resolve, 60));

    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(service.current?.id).toBe("second");
    expect(createPlayback).toHaveBeenCalledTimes(2);
    expect((createPlayback as Mock).mock.calls.at(-1)?.[3]).not.toHaveProperty(
      "stream",
    );
  });

  it("does not prewarm the next track when disabled", async () => {
    const { createPlayback, playbackResolvers, resolver, service } = setup({
      framesSent: 4000,
    });
    resolver.getTrack.mockImplementation((resource: { id: string }) =>
      Promise.resolve({
        durationSeconds: 120,
        id: resource.id,
        title: `Track ${resource.id}`,
        webpageUrl: `https://www.youtube.com/watch?v=${resource.id}`,
      }),
    );

    await service.enqueue("https://youtu.be/first", "user-1");
    await service.enqueue("https://youtu.be/second", "user-1");
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setTimeout(resolve, 50));

    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(service.current?.id).toBe("second");
    expect(createPlayback).toHaveBeenCalledTimes(2);
  });

  it("keeps the warm stream through a skip when it matches the next head", async () => {
    // A skip is the moment the prewarmed stream pays off most; it used to be
    // discarded unconditionally even when the next track was exactly the one
    // that had been prewarmed.
    const metrics = {
      bufferedBytes: 0,
      framesSent: 0,
      maxBufferedBytes: 3_840,
      rebufferEvents: 0,
      underruns: 0,
    };
    const { createPlayback, playbackResolvers, resolver, service } = setup({
      metrics,
      prewarmNext: true,
    });
    resolver.getTrack.mockImplementation((resource: { id: string }) =>
      Promise.resolve({
        durationSeconds: 120,
        ...(resource.id === "first"
          ? { audioUrl: "https://media.example/first" }
          : {}),
        id: resource.id,
        title: `Track ${resource.id}`,
        webpageUrl: `https://www.youtube.com/watch?v=${resource.id}`,
      }),
    );

    await service.enqueue("https://youtu.be/first", "user-1");
    await service.enqueue("https://youtu.be/second", "user-1");
    await new Promise((resolve) => setImmediate(resolve));
    metrics.framesSent = Math.ceil(65_000 / 20);
    await new Promise((resolve) => setTimeout(resolve, 180));
    expect(createPlayback).toHaveBeenCalledTimes(1);

    service.skip();
    await new Promise((resolve) => setImmediate(resolve));
    // The skip stops the session; resolve its done promise so the serialized
    // chain moves on to the next track (the mock stop() does not do that).
    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(service.current?.id).toBe("second");
    expect(createPlayback).toHaveBeenCalledTimes(2);
    expect((createPlayback as Mock).mock.calls.at(-1)?.[3]).toHaveProperty(
      "stream",
    );
  });

  it("measures the next track early enough for its first play to use the profile", async () => {
    // The profile used to be measured only when the warm stream was built,
    // and read back in the same tick: every first play fell back to
    // single-pass loudnorm. Measuring from the prefetch gives the sample
    // until the current track's midpoint to finish.
    const metrics = {
      bufferedBytes: 0,
      framesSent: 0,
      maxBufferedBytes: 3_840,
      rebufferEvents: 0,
      underruns: 0,
    };
    const execFile = vi.fn(
      () =>
        new Promise<{ stderr: string; stdout: string }>((resolve) =>
          setTimeout(
            () =>
              resolve({
                stderr:
                  '{"input_i":"-9.50","input_tp":"-0.20","input_lra":"6.10","input_thresh":"-19.80"}',
                stdout: "",
              }),
            5,
          ),
        ),
    );
    const { createPcmStreamMock, resolver, service } = setup({
      metrics,
      prewarmNext: true,
      loudnessProfiler: new LoudnessProfiler({ execFile, targetLufs: -16 }),
    });
    resolver.getTrack.mockImplementation((resource: { id: string }) =>
      Promise.resolve({
        durationSeconds: 120,
        ...(resource.id === "first"
          ? { audioUrl: "https://media.example/first" }
          : {}),
        id: resource.id,
        title: `Track ${resource.id}`,
        webpageUrl: `https://www.youtube.com/watch?v=${resource.id}`,
      }),
    );

    await service.enqueue("https://youtu.be/first", "user-1");
    await new Promise((resolve) => setImmediate(resolve));
    expect(execFile).not.toHaveBeenCalled();
    metrics.framesSent = 1;
    await service.enqueue("https://youtu.be/second", "user-1");
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(execFile).toHaveBeenCalledTimes(1);
    metrics.framesSent = Math.ceil(65_000 / 20);
    await new Promise((resolve) => setTimeout(resolve, 180));

    expect(createPcmStreamMock).toHaveBeenCalled();
    const options = createPcmStreamMock?.mock.calls.at(-1)?.[1] as
      Record<string, unknown> | undefined;
    expect(options).toMatchObject({
      loudnessProfile: { measuredI: -9.5 },
      loudnessTargetLufs: -16,
    });
  });

  it("measures the next track from its music start when the intro is trimmed", async () => {
    // The prefetch measurement runs before the warm stream and caches the
    // profile, so without the bounds here a spoken intro was always measured.
    const metrics = {
      bufferedBytes: 0,
      framesSent: 0,
      maxBufferedBytes: 3_840,
      rebufferEvents: 0,
      underruns: 0,
    };
    const execFile = vi.fn(() =>
      Promise.resolve({
        stderr:
          '{"input_i":"-9.50","input_tp":"-0.20","input_lra":"6.10","input_thresh":"-19.80"}',
        stdout: "",
      }),
    );
    const { resolver, service } = setup({
      metrics,
      prewarmNext: true,
      loudnessProfiler: new LoudnessProfiler({ execFile, targetLufs: -16 }),
      nonMusicSegments: {
        boundsFor: (track) =>
          Promise.resolve(
            track.source.includes("second")
              ? { endSeconds: 110, startSeconds: 12 }
              : undefined,
          ),
      },
    });
    resolver.getTrack.mockImplementation((resource: { id: string }) =>
      Promise.resolve({
        durationSeconds: 120,
        ...(resource.id === "first"
          ? { audioUrl: "https://media.example/first" }
          : {}),
        id: resource.id,
        title: `Track ${resource.id}`,
        webpageUrl: `https://www.youtube.com/watch?v=${resource.id}`,
      }),
    );

    await service.enqueue("https://youtu.be/first", "user-1");
    await new Promise((resolve) => setImmediate(resolve));
    metrics.framesSent = 1;
    await service.enqueue("https://youtu.be/second", "user-1");
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(execFile).toHaveBeenCalledTimes(1);
    const args =
      ((execFile.mock.calls[0] as unknown[] | undefined)?.[1] as
        string[] | undefined) ?? [];
    expect(args.slice(0, args.indexOf("-i"))).toEqual(
      expect.arrayContaining(["-ss", "12"]),
    );
  });

  it("bakes loudness options into the prewarm stream", async () => {
    // Warm-started tracks must sound identical to cold-started ones; the
    // prewarm stream used to omit loudness entirely.
    const metrics = {
      bufferedBytes: 0,
      framesSent: 0,
      maxBufferedBytes: 3_840,
      rebufferEvents: 0,
      underruns: 0,
    };
    const { createPcmStreamMock, resolver, service } = setup({
      metrics,
      prewarmNext: true,
      loudnessProfiler: new LoudnessProfiler({ targetLufs: -16 }),
    });
    resolver.getTrack.mockImplementation((resource: { id: string }) =>
      Promise.resolve({
        durationSeconds: 120,
        ...(resource.id === "first"
          ? { audioUrl: "https://media.example/first" }
          : {}),
        id: resource.id,
        title: `Track ${resource.id}`,
        webpageUrl: `https://www.youtube.com/watch?v=${resource.id}`,
      }),
    );

    await service.enqueue("https://youtu.be/first", "user-1");
    await service.enqueue("https://youtu.be/second", "user-1");
    await new Promise((resolve) => setImmediate(resolve));
    metrics.framesSent = Math.ceil(65_000 / 20);
    await new Promise((resolve) => setTimeout(resolve, 180));

    expect(createPcmStreamMock).toHaveBeenCalled();
    const options = createPcmStreamMock?.mock.calls.at(-1)?.[1] as
      Record<string, unknown> | undefined;
    expect(options).toMatchObject({ loudnessTargetLufs: -16 });
  });

  it("awaits the daemon invalidate before re-resolving a 403'd track", async () => {
    // Fire-and-forget invalidation raced the requeued track's re-resolve to
    // the daemon: the daemon could serve the same dead URL again, burning
    // seconds of dead air and a retry budget on a URL already known bad.
    const events: string[] = [];
    let failFirstWith403 = true;
    const metrics = {
      bufferedBytes: 0,
      framesSent: 0,
      maxBufferedBytes: 3_840,
      rebufferEvents: 0,
      underruns: 0,
    };
    const playbackResolvers: Array<() => void> = [];
    const createPlayback = vi.fn((): FfmpegPlaybackSession => ({
      done: failFirstWith403
        ? new Promise<void>((_, reject) => {
            failFirstWith403 = false;
            reject(
              new Error("FFmpeg exited with code 1: HTTP error 403 Forbidden"),
            );
          })
        : new Promise<void>((resolve) => playbackResolvers.push(resolve)),
      player: {
        metrics,
        setVolume: vi.fn(),
      } as unknown as AudioPlayer,
      stop: vi.fn(),
    }));
    const { resolver, service } = setup({ createPlayback });
    (resolver.invalidateAudioUrl as Mock).mockImplementation(() => {
      events.push("invalidate-start");
      return new Promise<boolean>((resolve) => {
        setTimeout(() => {
          events.push("invalidate-end");
          resolve(true);
        }, 40);
      });
    });
    resolver.getAudioUrlFromUrl.mockImplementation(() => {
      events.push("resolve");
      return Promise.resolve("https://media.example/fresh");
    });
    resolver.getTrack.mockImplementation((resource: { id: string }) =>
      Promise.resolve({
        ...(resource.id === "first"
          ? { audioUrl: "https://media.example/stale-403" }
          : {}),
        durationSeconds: 120,
        id: resource.id,
        title: `Track ${resource.id}`,
        webpageUrl: `https://www.youtube.com/watch?v=${resource.id}`,
      }),
    );

    await service.enqueue("https://youtu.be/first", "user-1");
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setTimeout(resolve, 120));

    // The invalidate must complete before the requeued track re-resolves.
    const invalidateStart = events.indexOf("invalidate-start");
    const invalidateEnd = events.indexOf("invalidate-end");
    const resolveAfter = events.indexOf("resolve", invalidateEnd);
    expect(invalidateStart).toBeGreaterThanOrEqual(0);
    expect(invalidateEnd).toBeGreaterThan(invalidateStart);
    expect(resolveAfter).toBeGreaterThan(invalidateEnd);
    expect(service.current?.id).toBe("first");
  });

  it("resumes a 403'd track where it stopped, silently, as the same play", async () => {
    // The retry used to restart the track from the top, post an error to
    // the channel and announce "Reproduciendo" again.
    let failFirstWith403 = true;
    const createPlayback = vi.fn((): FfmpegPlaybackSession => {
      const failing = failFirstWith403;
      failFirstWith403 = false;
      return {
        done: failing
          ? Promise.reject(
              new Error(
                "FFmpeg exited with code 1: Server returned 403 Forbidden",
              ),
            )
          : new Promise<void>(() => {}),
        player: {
          metrics: {
            bufferedBytes: 0,
            framesSent: failing ? 1_500 : 0,
            maxBufferedBytes: 3_840,
            rebufferEvents: 0,
            underruns: 0,
          },
          setVolume: vi.fn(),
        } as unknown as AudioPlayer,
        stop: vi.fn(),
      };
    });
    const {
      onPlaybackError,
      onPlaybackFinished,
      onPlaybackStarted,
      resolver,
      service,
    } = setup({ createPlayback });
    resolver.getTrack.mockResolvedValue({
      audioUrl: "https://media.example/audio",
      durationSeconds: 200,
      id: "first",
      title: "Track first",
      webpageUrl: "https://www.youtube.com/watch?v=first",
    });

    await service.enqueue("https://youtu.be/first", "user-1");
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(createPlayback).toHaveBeenCalledTimes(2);
    const retryOptions = (
      createPlayback.mock.calls[1] as unknown[] | undefined
    )?.[3] as { seekSeconds?: number } | undefined;
    expect(retryOptions?.seekSeconds).toBe(30);
    expect(onPlaybackStarted).toHaveBeenCalledTimes(1);
    expect(onPlaybackFinished).not.toHaveBeenCalled();
    expect(onPlaybackError).not.toHaveBeenCalled();
    expect(service.tracksPlayed).toBe(1);
  });

  function stallingPlayback(
    stalls: number,
    message = "Audio source stalled for 5000ms",
    framesSent = 2_000,
  ) {
    let remaining = stalls;
    return vi.fn((): FfmpegPlaybackSession => {
      const failing = remaining > 0;
      remaining--;
      return {
        done: failing
          ? Promise.reject(new Error(message))
          : new Promise<void>(() => {}),
        player: {
          metrics: {
            bufferedBytes: 0,
            framesSent: failing ? framesSent : 0,
            maxBufferedBytes: 3_840,
            rebufferEvents: 1,
            underruns: 250,
          },
          setVolume: vi.fn(),
        } as unknown as AudioPlayer,
        stop: vi.fn(),
      };
    });
  }

  it("resumes a stream that stalls mid-song instead of skipping it", async () => {
    // Regression: a stall ended the track as an error, posted "No pude
    // reproducir" and skipped to the next one.
    const createPlayback = stallingPlayback(1);
    const {
      onPlaybackError,
      onPlaybackFinished,
      onPlaybackStarted,
      resolver,
      service,
    } = setup({ createPlayback });
    resolver.getTrack.mockResolvedValue({
      audioUrl: "https://media.example/audio",
      durationSeconds: 200,
      id: "first",
      title: "Track first",
      webpageUrl: "https://www.youtube.com/watch?v=first",
    });

    await service.enqueue("https://youtu.be/first", "user-1");
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(createPlayback).toHaveBeenCalledTimes(2);
    const resumeOptions = (
      createPlayback.mock.calls[1] as unknown[] | undefined
    )?.[3] as { seekSeconds?: number } | undefined;
    // 2000 frames sent, 250 of them silence while starved: 35 s of music.
    expect(resumeOptions?.seekSeconds).toBe(35);
    expect(onPlaybackStarted).toHaveBeenCalledTimes(1);
    expect(onPlaybackFinished).not.toHaveBeenCalled();
    expect(onPlaybackError).not.toHaveBeenCalled();
    // The daemon cache is only invalidated for a 403, not for a stall.
    expect(resolver.invalidateAudioUrl).not.toHaveBeenCalled();
  });

  it("resumes a song whose ffmpeg dies mid-play instead of skipping it", async () => {
    // Regression: once ffmpeg's own reconnects ran out (outage longer than a
    // few seconds, a 5xx on reconnect) it exited, and the song ended as an
    // error and skipped to the next one.
    const createPlayback = stallingPlayback(
      1,
      "FFmpeg exited with code 1: Connection reset by peer",
    );
    const {
      onPlaybackError,
      onPlaybackFinished,
      onPlaybackStarted,
      resolver,
      service,
    } = setup({ createPlayback });
    resolver.getTrack.mockResolvedValue({
      audioUrl: "https://media.example/audio",
      durationSeconds: 200,
      id: "first",
      title: "Track first",
      webpageUrl: "https://www.youtube.com/watch?v=first",
    });

    await service.enqueue("https://youtu.be/first", "user-1");
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(createPlayback).toHaveBeenCalledTimes(2);
    const resumeOptions = (
      createPlayback.mock.calls[1] as unknown[] | undefined
    )?.[3] as { seekSeconds?: number } | undefined;
    // 2000 frames sent, 250 of them silence while starved: 35 s of music.
    expect(resumeOptions?.seekSeconds).toBe(35);
    expect(onPlaybackStarted).toHaveBeenCalledTimes(1);
    expect(onPlaybackFinished).not.toHaveBeenCalled();
    expect(onPlaybackError).not.toHaveBeenCalled();
  });

  it("does not resume an ffmpeg failure before the first frame", async () => {
    const createPlayback = stallingPlayback(
      1,
      "FFmpeg exited with code 1: Invalid data found when processing input",
      0,
    );
    const { onPlaybackError, resolver, service } = setup({ createPlayback });
    resolver.getTrack.mockResolvedValue({
      audioUrl: "https://media.example/audio",
      durationSeconds: 200,
      id: "first",
      title: "Track first",
      webpageUrl: "https://www.youtube.com/watch?v=first",
    });

    await service.enqueue("https://youtu.be/first", "user-1");
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(createPlayback).toHaveBeenCalledTimes(1);
    expect(onPlaybackError).toHaveBeenCalledTimes(1);
  });

  it("gives up after a second stall in the same play", async () => {
    const createPlayback = stallingPlayback(2);
    const { onPlaybackError, onPlaybackFinished, resolver, service } = setup({
      createPlayback,
    });
    resolver.getTrack.mockResolvedValue({
      audioUrl: "https://media.example/audio",
      durationSeconds: 200,
      id: "first",
      title: "Track first",
      webpageUrl: "https://www.youtube.com/watch?v=first",
    });

    await service.enqueue("https://youtu.be/first", "user-1");
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(createPlayback).toHaveBeenCalledTimes(2);
    expect(onPlaybackError).toHaveBeenCalledTimes(1);
    expect(onPlaybackFinished).toHaveBeenCalledWith(
      expect.objectContaining({ id: "first" }),
      expect.anything(),
      "error",
      PLAY_KPIS,
    );
  });
});

describe("driver state machine", () => {
  it("reports buffering while resolving and plays the next track after a wedged resolution", async () => {
    // A resolution that never settles used to wedge the driver loop forever:
    // chainActive stayed claimed and nothing played until restart. The
    // watchdog bounds it; the chain must survive and move on.
    vi.useFakeTimers();
    try {
      const { onPlaybackError, resolver, service } = setup();
      resolver.getTrack.mockImplementation((resource: { id: string }) =>
        Promise.resolve({
          id: resource.id,
          title: `Track ${resource.id}`,
          webpageUrl: `https://www.youtube.com/watch?v=${resource.id}`,
        }),
      );
      resolver.getAudioUrlFromUrl.mockImplementation((url?: string) =>
        url !== undefined && url.includes("v=first")
          ? new Promise<string>(() => {})
          : Promise.resolve("https://media.example/audio"),
      );

      await service.enqueue("https://youtu.be/first", "user-1");
      await service.enqueue("https://youtu.be/second", "user-1");
      await vi.advanceTimersByTimeAsync(0);

      expect(service.driverState).toBe("resolving");
      expect(service.playerState).toBe("buffering");

      await vi.advanceTimersByTimeAsync(90_000);
      await vi.advanceTimersByTimeAsync(0);

      expect(onPlaybackError).toHaveBeenCalledTimes(1);
      const [failedTrack, failure] = onPlaybackError.mock.calls[0] as [
        { id: string },
        Error,
      ];
      expect(failedTrack.id).toBe("first");
      expect(failure.message).toMatch(/timed out/);
      // The chain survived: the wedged track was dropped and the next one
      // resolved normally and started playing.
      expect(service.current?.id).toBe("second");
      expect(service.driverState).toBe("playing");
    } finally {
      vi.useRealTimers();
    }
  });

  it("parks idle with no session when the queue drains", async () => {
    const { playbackResolvers, resolver, service } = setup();
    resolver.getTrack.mockImplementation((resource: { id: string }) =>
      Promise.resolve({
        ...(resource.id === "first"
          ? { audioUrl: "https://media.example/first" }
          : {}),
        id: resource.id,
        title: `Track ${resource.id}`,
        webpageUrl: `https://www.youtube.com/watch?v=${resource.id}`,
      }),
    );

    await service.enqueue("https://youtu.be/first", "user-1");
    await new Promise((resolve) => setImmediate(resolve));
    expect(service.driverState).toBe("playing");
    expect(service.playerState).toBe("idle");

    playbackResolvers[0]?.();
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(service.current).toBeUndefined();
    expect(service.driverState).toBe("idle");
    expect(service.playerState).toBe("idle");
  });
});

describe("song cache", () => {
  const profile = {
    measuredI: -9,
    measuredLra: 5,
    measuredThresh: -19,
    measuredTp: 0,
  };
  const metadata = {
    durationSeconds: 200,
    id: "aaaaaaaaaaa",
    title: "Song",
    webpageUrl: "https://www.youtube.com/watch?v=aaaaaaaaaaa",
  };
  const cacheWith = (
    find: PlaybackSongCache["find"],
  ): PlaybackSongCache & { save: Mock; discard: Mock } => ({
    discard: vi.fn(),
    find,
    has: (source) => find(source) !== undefined,
    save: vi.fn(() => Promise.resolve(true)),
    setBounds: vi.fn(),
  });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

  it("plays the stored copy without resolving a URL", async () => {
    const songCache = cacheWith(() => ({ path: "/songs/a.mka", profile }));
    const { createPlayback, resolver, service } = setup({
      loudnessProfiler: new LoudnessProfiler(),
      songCache,
    });
    resolver.getTrack.mockResolvedValue(metadata);
    await service.enqueue(metadata.webpageUrl, "user-1");
    await settle();

    expect(resolver.getAudioUrlFromUrl).not.toHaveBeenCalled();
    expect((createPlayback as Mock).mock.calls[0]?.[3]).toMatchObject({
      localFile: "/songs/a.mka",
      loudnessProfile: profile,
    });
    expect(songCache.save).not.toHaveBeenCalled();
  });

  it("stores a song that played from the network", async () => {
    const songCache = cacheWith(() => undefined);
    const { resolver, service } = setup({ songCache });
    resolver.getTrack.mockResolvedValue(metadata);
    await service.enqueue(metadata.webpageUrl, "user-1");
    await settle();

    expect(songCache.save).toHaveBeenCalledTimes(1);
    expect(songCache.save.mock.calls[0]?.[1]).toBe(
      "https://media.example/audio",
    );
  });

  it("falls back to the network when the copy does not play", async () => {
    let stored = true;
    const songCache = cacheWith(() =>
      stored ? { path: "/songs/a.mka" } : undefined,
    );
    songCache.discard.mockImplementation(() => (stored = false));
    let first = true;
    const createPlayback = vi.fn((): FfmpegPlaybackSession => {
      const broken = first;
      first = false;
      return {
        done: broken
          ? Promise.reject(new Error("FFmpeg exited with code 183: Invalid"))
          : new Promise<void>(() => {}),
        player: {
          metrics: {
            bufferedBytes: 0,
            framesSent: 0,
            maxBufferedBytes: 0,
            rebufferEvents: 0,
            underruns: 0,
          },
          setVolume: vi.fn(),
        } as unknown as AudioPlayer,
        stop: vi.fn(),
      };
    });
    const { onPlaybackError, resolver, service } = setup({
      createPlayback,
      songCache,
    });
    resolver.getTrack.mockResolvedValue(metadata);
    await service.enqueue(metadata.webpageUrl, "user-1");
    await settle();

    expect(songCache.discard).toHaveBeenCalledTimes(1);
    expect(createPlayback).toHaveBeenCalledTimes(2);
    expect((createPlayback as Mock).mock.calls[1]?.[3]).not.toHaveProperty(
      "localFile",
    );
    expect(onPlaybackError).not.toHaveBeenCalled();
  });
});

describe("prepare", () => {
  const metadata = {
    durationSeconds: 200,
    id: "aaaaaaaaaaa",
    title: "Song",
    webpageUrl: "https://www.youtube.com/watch?v=aaaaaaaaaaa",
  };

  it("resolves a typed song once and queues nothing", async () => {
    const { createPlayback, resolver, service } = setup({});
    resolver.search.mockResolvedValue(metadata);
    await service.prepare("some song");
    expect(service.queue()).toHaveLength(0);
    expect(createPlayback as Mock).not.toHaveBeenCalled();

    await service.enqueue("some song", "user-1");
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(createPlayback as Mock).toHaveBeenCalledTimes(1);
    expect(resolver.getAudioUrlFromUrl).toHaveBeenCalledTimes(1);
  });

  it("tries again on the request when preparing failed", async () => {
    const { createPlayback, resolver, service } = setup({});
    resolver.getTrack.mockResolvedValue(metadata);
    resolver.getAudioUrlFromUrl.mockRejectedValueOnce(new Error("refused"));
    await service.prepare(metadata.webpageUrl);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await service.enqueue(metadata.webpageUrl, "user-1");
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(createPlayback as Mock).toHaveBeenCalledTimes(1);
  });

  it("ignores links it cannot prepare", async () => {
    const { resolver, service } = setup({});
    await service.prepare("https://open.spotify.com/track/abc");
    expect(resolver.search).not.toHaveBeenCalled();
    expect(resolver.getTrack).not.toHaveBeenCalled();
  });
});
