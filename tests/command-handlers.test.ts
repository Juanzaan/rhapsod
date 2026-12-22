import { describe, expect, it, vi, type Mock } from "vitest";

import { NoticeRegistry } from "../src/application/notices/notice-registry.js";
import { SkipVotes } from "../src/application/skip-votes.js";
import { parseChatCommand } from "../src/commands/chat-command.js";
import {
  dispatchCommand,
  type CommandContext,
  type CommandSender,
} from "../src/commands/command-handlers.js";
import { searchStations } from "../src/media/radio-directory.js";
import {
  resolveTuneInStream,
  resolveTuneInUrl,
  searchTuneInStations,
} from "../src/media/tunein.js";

vi.mock("../src/media/radio-directory.js", () => ({
  searchStations: vi.fn((): Promise<unknown[]> => Promise.resolve([])),
}));
vi.mock("../src/media/tunein.js", () => ({
  resolveTuneInStream: vi.fn((): Promise<string | undefined> =>
    Promise.resolve(undefined),
  ),
  resolveTuneInUrl: vi.fn((): Promise<string | undefined> =>
    Promise.resolve(undefined),
  ),
  searchTuneInStations: vi.fn((): Promise<unknown[]> => Promise.resolve([])),
}));

function makeHarness(
  overrides: {
    adminUids?: ReadonlySet<string>;
    current?: unknown;
    hasStartedPlaying?: boolean;
    listenerUids?: readonly string[];
    voteSkip?: boolean;
  } = {},
) {
  const playback = {
    enqueue: vi.fn(() => ({
      id: "x",
      requestedBy: "user",
      source: "s",
      title: "Track",
    })),
    enqueueAppleMusicCollection: vi.fn(
      (): { added: { id: string }[]; remaining?: number } => ({ added: [] }),
    ),
    enqueuePlaylist: vi.fn(() => ({ added: [] })),
    enqueueSpotifyCollection: vi.fn(() => ({ added: [] })),
    enqueueMusicLink: vi.fn(() => ({ added: [] })),
    enqueueNext: vi.fn(() => ({
      id: "x",
      requestedBy: "user",
      source: "s",
      title: "Track",
    })),
    enqueueSearch: vi.fn(() => ({
      id: "x",
      requestedBy: "user",
      source: "s",
      title: "Track",
    })),
    enqueueSearchIndex: vi.fn(() => ({
      id: "x",
      requestedBy: "user",
      source: "s",
      title: "Track",
    })),
    enqueueSoundcloudSearch: vi.fn(() => ({
      id: "soundcloud:1",
      requestedBy: "user",
      source: "https://soundcloud.com/artist/track",
      title: "Artist - Track",
    })),
    pause: vi.fn(),
    resume: vi.fn(),
    skip: vi.fn(),
    jumpTo: vi.fn(),
    autoplayEnabled: false,
    setAutoplay: vi.fn(),
    stop: vi.fn(),
    replayPrevious: vi.fn(() => ({
      id: "x",
      requestedBy: "user",
      source: "s",
      title: "Track",
    })),
    seek: vi.fn(),
    queue: vi.fn(
      (): Array<{
        durationSeconds?: number;
        requestedBy: string;
        requestedByUid?: string;
        title: string;
      }> => [],
    ),
    history: vi.fn(() => []),
    moveQueued: vi.fn(),
    removeQueuedRange: vi.fn(() => []),
    clearQueued: vi.fn(() => 0),
    shuffleQueued: vi.fn(() => 0),
    setLoopMode: vi.fn(),
    setVolume: vi.fn(),
    getLyrics: vi.fn(() => undefined),
    savePlaylist: vi.fn(() => 0),
    loadPlaylist: vi.fn(() => 0),
    listPlaylists: vi.fn(() => []),
    showPlaylist: vi.fn(() => undefined),
    deletePlaylist: vi.fn(() => false),
    resolvePlaylistTracks: vi.fn(() =>
      Promise.resolve({ source: "video", tracks: [] }),
    ),
    addPlaylistTracks: vi.fn(() => ({
      added: 0,
      created: true,
      skipped: 0,
      total: 0,
      truncated: false,
    })),
    removePlaylistTrack: vi.fn(() => ({ status: "removed", total: 0 })),
    renamePlaylist: vi.fn(() => ({ status: "renamed" })),
    getPlaylistInfo: vi.fn(() => undefined),
    audioHealth: undefined,
    current: overrides.current,
    playbackPositionMs: 0,
    loopMode: "off",
    tracksPlayed: 0,
    volume: 50,
  };
  const connection = {
    sendChannelMessage: vi.fn(() => undefined),
    listChannels: vi.fn(() => []),
    listClients: vi.fn(() => []),
    getServerInfo: vi.fn(() => ({})),
    getChannelInfo: vi.fn(() => ({ channel_name: "X" })),
    moveToChannel: vi.fn(() => undefined),
    listConnectedClientUids: vi.fn((): Promise<readonly string[]> =>
      Promise.resolve([]),
    ),
    listChannelListenerUids: vi.fn((): Promise<readonly string[] | undefined> =>
      Promise.resolve(overrides.listenerUids),
    ),
  };
  const metrics = {
    formatStats: vi.fn(() => "stats"),
    formatDiag: vi.fn(() => "diag"),
  };
  const telemetry = {
    recordBotMovedBy: vi.fn(),
    snapshot: vi.fn(() => []),
  };
  const radioTitles = {
    get: vi.fn((): Promise<string | undefined> => Promise.resolve(undefined)),
    peek: vi.fn((): string | undefined => undefined),
  };
  const listeningHistory = {
    topArtists: vi.fn((): unknown[] => []),
    topTracks: vi.fn((): unknown[] => []),
    userSummary: vi.fn(
      (): {
        completes: number;
        plays: number;
        skips: number;
        topArtist?: string;
      } => ({ completes: 0, plays: 0, skips: 0 }),
    ),
  };
  const preferences = {
    addFavorite: vi.fn((_uid: unknown, track: Record<string, unknown>) => ({
      addedAt: 0,
      ...track,
    })),
    listFavorites: vi.fn((): unknown[] => []),
    removeFavorite: vi.fn((): unknown => undefined),
    getPreferredSource: vi.fn((): string => "auto"),
    setPreferredSource: vi.fn((_uid: unknown, source: string) => source),
    flush: vi.fn(() => Promise.resolve()),
  };
  const ytDlpExecutor = {
    metrics: vi.fn(() => ({ active: 0, queued: 0, totalRuns: 0 })),
  };
  const commandRateLimiter = {
    acquire: vi.fn(() => ({ allowed: true, retryAfterMs: 0 })),
  };
  const config = {
    RHAPSOD_TS3_NICKNAME: "Bot",
    RHAPSOD_VOTE_SKIP: overrides.voteSkip ?? false,
    RHAPSOD_SKIP_NON_MUSIC: false,
    RHAPSOD_SONG_CACHE_MB: 0,
  };
  const ctx = {
    playback,
    connection,
    config,
    metrics,
    telemetry,
    preferences,
    radioTitles,
    listeningHistory,
    ytDlpExecutor,
    commandRateLimiter,
    skipVotes: new SkipVotes(),
    encoder: {},
    adminUids: overrides.adminUids ?? new Set(),
    moveGroupIds: new Set(),
    adminGroupIds: new Set(),
    seniorGroupIds: new Set(),
    adminChannelIds: new Set(),
    seniorChannelIds: new Set(),
    verbose: false,
    hasStartedPlaying: overrides.hasStartedPlaying ?? false,
  } as unknown as CommandContext;
  const sender: CommandSender = { name: "user", uid: "uid-1", groups: [] };
  const send = vi.fn(() => Promise.resolve());
  return {
    ctx,
    playback,
    connection,
    metrics,
    telemetry,
    preferences,
    radioTitles,
    listeningHistory,
    send,
    sender,
    commandRateLimiter,
  };
}

describe("dispatchCommand", () => {
  it("routes every command without throwing and sends exactly once per dispatch", async () => {
    const cases: Array<[string, string]> = [
      ["play", "!play duki rockstar"],
      ["playnext", "!playnext duki rockstar"],
      ["search", "!yt duki rockstar"],
      ["pause", "!pause"],
      ["previous", "!previous"],
      ["resume", "!resume"],
      ["seek", "!seek 30"],
      ["queue", "!queue"],
      ["history", "!history"],
      ["move", "!move 1 2"],
      ["remove", "!remove 1"],
      ["clear", "!clear"],
      ["channel-move", "!channel-move 123"],
      ["shuffle", "!shuffle"],
      ["now-playing", "!now-playing"],
      ["skip", "!skip"],
      ["jump", "!jump 2"],
      ["jump-alias", "!j 2"],
      ["autoplay", "!autoplay"],
      ["autoplay-on", "!autoplay on"],
      ["autoplay-off", "!autoplay off"],
      ["stats", "!stats"],
      ["claim", "!claim abcde-fghjk"],
      ["diag", "!diag"],
      ["debug-server", "!debug-server"],
      ["chart", "!chart"],
      ["avisos", "!avisos"],
      ["stop", "!stop"],
      ["test-tone", "!test-tone"],
      ["help", "!help"],
      ["help-command", "!help skip"],
      ["loop", "!loop off"],
      ["volume", "!volume 50"],
      ["lyrics", "!lyrics"],
      ["playlist", "!playlist"],
      ["fav", "!fav"],
      ["favs", "!favs"],
      ["unfav", "!unfav 1"],
      ["favplay", "!favplay 1"],
      ["favplay-alias", "!fp 1"],
      ["fuente", "!fuente"],
      ["fuente-set", "!fuente soundcloud"],
      ["radio", "!radio jazz"],
      ["radio-alias", "!rb jazz"],
      ["tops", "!tops"],
      ["tops-alias", "!top 3"],
      ["mystats", "!mystats"],
    ];
    const { ctx, send, sender } = makeHarness({ current: { title: "X" } });
    for (const [name, input] of cases) {
      send.mockClear();
      const command = parseChatCommand(input);
      expect(command, `${input} should parse`).toBeDefined();
      await expect(
        dispatchCommand(ctx, command!, sender, send),
      ).resolves.toBeUndefined();
      expect(send, `${name} should send a response`).toHaveBeenCalled();
    }
  });

  it("makes the sender admin with the pending claim code", async () => {
    const { ctx, send, sender } = makeHarness();
    const claim = vi.fn(() =>
      Promise.resolve({ status: "claimed" as const, persisted: true }),
    );
    const withClaim = {
      ...ctx,
      adminClaim: { claim },
    } as unknown as CommandContext;
    await dispatchCommand(
      withClaim,
      parseChatCommand("!claim abcde-fghjk")!,
      sender,
      send,
    );
    expect(claim).toHaveBeenCalledWith("uid-1", "abcde-fghjk");
    expect(send).toHaveBeenCalledWith("Listo, ahora sos admin de Rhapsod.");
  });

  it("tells the sender how to finish a claim that could not be saved", async () => {
    const { ctx, send, sender } = makeHarness();
    const claim = vi.fn(() =>
      Promise.resolve({ status: "claimed" as const, persisted: false }),
    );
    const withClaim = {
      ...ctx,
      adminClaim: { claim },
    } as unknown as CommandContext;
    await dispatchCommand(
      withClaim,
      parseChatCommand("!claim x")!,
      sender,
      send,
    );
    expect(send).toHaveBeenCalledWith(
      expect.stringContaining("Agregá uid-1 a RHAPSOD_ADMIN_UIDS"),
    );
  });

  it("refuses !claim once the bot has an admin", async () => {
    const { ctx, send, sender } = makeHarness();
    await dispatchCommand(ctx, parseChatCommand("!claim x")!, sender, send);
    expect(send).toHaveBeenCalledWith(
      "Rhapsod ya tiene admin; !claim solo sirve en una instalación nueva.",
    );
  });

  it("names the WARP fix in !stats when YouTube blocks the server address", async () => {
    const { ctx, send, sender } = makeHarness();
    const blocked = {
      ...ctx,
      youtubeAuthHealthy: false,
      youtubeAuthFailure: "soft-block",
    } as CommandContext;
    await dispatchCommand(blocked, parseChatCommand("!stats")!, sender, send);
    expect(send).toHaveBeenCalledWith(
      expect.stringContaining("RHAPSOD_WITH_WARP=1"),
    );
  });

  it("routes a command to exactly one handler (no double execution)", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    const command = parseChatCommand("!pause")!;
    await dispatchCommand(ctx, command, sender, send);
    expect(playback.pause).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith("Reproducción pausada.");
  });

  it("routes aliases through the parser to the right handler", async () => {
    const { ctx, metrics, send, sender } = makeHarness();
    const command = parseChatCommand("!st")!;
    expect(command.name).toBe("stats");
    await dispatchCommand(ctx, command, sender, send);
    expect(metrics.formatStats).toHaveBeenCalledTimes(1);
  });

  it("sets hasStartedPlaying to false on stop", async () => {
    const { ctx, send, sender } = makeHarness({ hasStartedPlaying: true });
    const command = parseChatCommand("!stop")!;
    await dispatchCommand(ctx, command, sender, send);
    expect(ctx.hasStartedPlaying).toBe(false);
  });

  it("enqueues a free-text play through playback.enqueue", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    const command = parseChatCommand("!play duki rockstar")!;
    await dispatchCommand(ctx, command, sender, send);
    expect(playback.enqueue).toHaveBeenCalledWith(
      "duki rockstar",
      "user",
      "uid-1",
    );
    expect(send).toHaveBeenCalledWith("En cola: Track (búsqueda)");
  });

  it("routes Apple Music links through playback.enqueue", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    const command = parseChatCommand(
      "!play https://music.apple.com/us/album/titulo/123?i=456",
    )!;
    await dispatchCommand(ctx, command, sender, send);
    expect(playback.enqueue).toHaveBeenCalledWith(
      "https://music.apple.com/us/album/titulo/123?i=456",
      "user",
      "uid-1",
    );
    expect(playback.enqueueMusicLink).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith("En cola: Track");
  });
  it("keeps Amazon Music links on the music-link path", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    const command = parseChatCommand(
      "!play https://music.amazon.com/albums/B0ABC123",
    )!;
    await dispatchCommand(ctx, command, sender, send);
    expect(playback.enqueueMusicLink).toHaveBeenCalledWith(
      "https://music.amazon.com/albums/B0ABC123",
      "user",
      "uid-1",
    );
    expect(playback.enqueue).not.toHaveBeenCalled();
  });

  it("expands Apple Music playlists through the collection path", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    playback.enqueueAppleMusicCollection.mockReturnValue({
      added: [{ id: "x" }, { id: "y" }],
    });
    const command = parseChatCommand(
      "!play https://music.apple.com/pe/playlist/pl.u-123",
    )!;
    await dispatchCommand(ctx, command, sender, send);
    expect(playback.enqueueAppleMusicCollection).toHaveBeenCalledWith(
      "https://music.apple.com/pe/playlist/pl.u-123",
      "user",
      "uid-1",
    );
    expect(playback.enqueue).not.toHaveBeenCalled();
    expect(playback.enqueueMusicLink).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith("Se agregaron 2 canciones a la cola.");
  });

  it("denies admin-only commands to non-admin senders", async () => {
    const { ctx, metrics, send, sender } = makeHarness();
    const diag = parseChatCommand("!diag")!;
    await dispatchCommand(ctx, diag, sender, send);
    expect(metrics.formatDiag).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith(
      "Solo los administradores pueden usar este comando.",
    );
  });

  it("allows admin-only commands for admin senders", async () => {
    const { ctx, metrics, send, sender } = makeHarness({
      adminUids: new Set(["uid-1"]),
    });
    const diag = parseChatCommand("!diag")!;
    await dispatchCommand(ctx, diag, sender, send);
    expect(metrics.formatDiag).toHaveBeenCalledTimes(1);
  });

  it("lists open notices and ignores one by its number, for admins only", async () => {
    const { ctx, send, sender } = makeHarness({
      adminUids: new Set(["uid-1"]),
    });
    const registry = new NoticeRegistry();
    registry.report({
      detector: "ts3.no-talk-power",
      severity: "error",
      titleEs: "El bot no puede hablar en su canal",
      detailEs: "Dar talk power al bot.",
    });
    const withNotices = { ...ctx, notices: registry } as CommandContext;
    await dispatchCommand(
      withNotices,
      parseChatCommand("!avisos")!,
      sender,
      send,
    );
    expect(send).toHaveBeenLastCalledWith(
      expect.stringContaining(
        "1. [Error] El bot no puede hablar en su canal. Dar talk power al bot.",
      ),
    );
    await dispatchCommand(
      withNotices,
      parseChatCommand("!avisos ignorar 2")!,
      sender,
      send,
    );
    expect(send).toHaveBeenLastCalledWith(
      "No hay un aviso abierto con el número 2.",
    );
    await dispatchCommand(
      withNotices,
      parseChatCommand("!notices ignorar 1")!,
      sender,
      send,
    );
    expect(registry.list()[0]?.state).toBe("ignored");

    const outsider = { ...sender, uid: "uid-2" };
    await dispatchCommand(
      withNotices,
      parseChatCommand("!avisos")!,
      outsider,
      send,
    );
    expect(send).toHaveBeenLastCalledWith(
      "Solo los administradores pueden usar este comando.",
    );
  });

  it("rejects malformed !avisos arguments", () => {
    expect(() => parseChatCommand("!avisos borrar 1")).toThrow(
      "Uso: !avisos o !avisos ignorar <n>.",
    );
    expect(() => parseChatCommand("!avisos ignorar x")).toThrow();
  });

  it("skips running the test tone while music is playing", async () => {
    const { ctx, playback, commandRateLimiter, send, sender } = makeHarness({
      current: { title: "X" },
    });
    const tone = parseChatCommand("!test-tone")!;
    await dispatchCommand(ctx, tone, sender, send);
    expect(commandRateLimiter.acquire).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith(
      "No puedo reproducir el tono mientras hay música. Probá con !stop o esperá a que termine la pista.",
    );
    expect(playback.skip).not.toHaveBeenCalled();
  });

  it("explains a single command with !help <command>", async () => {
    const { ctx, send, sender } = makeHarness();
    await dispatchCommand(ctx, parseChatCommand("!help s")!, sender, send);
    expect(send).toHaveBeenCalledWith(expect.stringMatching(/^!skip/));
    expect(send).toHaveBeenCalledWith(expect.stringContaining("Alias: !s"));
  });

  it("shows playlist help when !playlist has no arguments", async () => {
    const { ctx, send, sender } = makeHarness();
    const command = parseChatCommand("!playlist")!;
    await dispatchCommand(ctx, command, sender, send);
    expect(send).toHaveBeenCalledWith(
      "Usá: !playlist save|load|list|show|delete|add|remove|rename|info <nombre>",
    );
  });

  it("saves the queue with !playlist save", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    (playback.savePlaylist as Mock).mockReturnValueOnce(15);
    const command = parseChatCommand("!playlist save fiesta")!;
    await dispatchCommand(ctx, command, sender, send);
    expect(playback.savePlaylist).toHaveBeenCalledWith("fiesta", "uid-1");
    expect(send).toHaveBeenCalledWith(
      'Playlist "fiesta" guardada (15 pistas).',
    );
  });

  it("loads a playlist with !playlist load", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    (playback.loadPlaylist as Mock).mockReturnValueOnce(10);
    const command = parseChatCommand("!pl load fiesta")!;
    await dispatchCommand(ctx, command, sender, send);
    expect(playback.loadPlaylist).toHaveBeenCalledWith(
      "fiesta",
      "user",
      "uid-1",
    );
    expect(send).toHaveBeenCalledWith('Cargando "fiesta" (10 pistas).');
  });

  it("reports an empty playlist list", async () => {
    const { ctx, send, sender } = makeHarness();
    const command = parseChatCommand("!playlist list")!;
    await dispatchCommand(ctx, command, sender, send);
    expect(send).toHaveBeenCalledWith("No tenés playlists guardadas.");
  });

  it("paginates !playlist list", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    (playback.listPlaylists as Mock).mockReturnValueOnce(
      Array.from({ length: 12 }, (_, i) => ({
        createdAt: i,
        name: `pl${i}`,
        trackCount: i + 1,
      })),
    );
    const command = parseChatCommand("!playlist list 2")!;
    await dispatchCommand(ctx, command, sender, send);
    expect(send).toHaveBeenCalledWith(expect.stringContaining("página 2/2"));
    expect(send).toHaveBeenCalledWith(expect.stringContaining("11. pl10"));
    expect(send).toHaveBeenCalledWith(expect.stringContaining("12. pl11"));
  });

  it("shows a playlist with !playlist show", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    (playback.showPlaylist as Mock).mockReturnValueOnce({
      createdAt: 1,
      name: "fiesta",
      tracks: [{ id: "a", source: "u", title: "Track a" }],
    });
    const command = parseChatCommand("!playlist show fiesta")!;
    await dispatchCommand(ctx, command, sender, send);
    expect(send).toHaveBeenCalledWith(
      'Playlist "fiesta" (página 1/1):\n1. Track a',
    );
  });

  it("reports a missing playlist on !playlist show", async () => {
    const { ctx, send, sender } = makeHarness();
    const command = parseChatCommand("!playlist show nada")!;
    await dispatchCommand(ctx, command, sender, send);
    expect(send).toHaveBeenCalledWith('No encontré la playlist "nada".');
  });

  it("deletes a playlist as its owner", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    (playback.deletePlaylist as Mock).mockReturnValueOnce(true);
    const command = parseChatCommand("!playlist delete fiesta")!;
    await dispatchCommand(ctx, command, sender, send);
    expect(playback.deletePlaylist).toHaveBeenCalledWith(
      "fiesta",
      "uid-1",
      false,
    );
    expect(send).toHaveBeenCalledWith('Playlist "fiesta" eliminada.');
  });

  it("lets admins delete any playlist", async () => {
    const { ctx, playback, send, sender } = makeHarness({
      adminUids: new Set(["uid-1"]),
    });
    (playback.deletePlaylist as Mock).mockReturnValueOnce(true);
    const command = parseChatCommand("!playlist delete fiesta")!;
    await dispatchCommand(ctx, command, sender, send);
    expect(playback.deletePlaylist).toHaveBeenCalledWith(
      "fiesta",
      "uid-1",
      true,
    );
  });

  it("adds tracks to an existing playlist with !playlist add", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    (playback.showPlaylist as Mock).mockReturnValueOnce({
      createdAt: 1,
      name: "fiesta",
      tracks: [],
    });
    (playback.resolvePlaylistTracks as Mock).mockResolvedValueOnce({
      source: "playlist",
      tracks: [
        { id: "a", source: "u", title: "A" },
        { id: "b", source: "u", title: "B" },
      ],
    });
    (playback.addPlaylistTracks as Mock).mockReturnValueOnce({
      added: 2,
      created: false,
      skipped: 0,
      total: 2,
      truncated: false,
    });
    const command = parseChatCommand(
      "!playlist add fiesta https://www.youtube.com/playlist?list=PL1",
    )!;
    await dispatchCommand(ctx, command, sender, send);
    expect(send).toHaveBeenCalledWith(
      'Agregando 2 pistas de la playlist a "fiesta"...',
    );
    expect(send).toHaveBeenCalledWith(
      'Playlist "fiesta" actualizada. Tiene 2 pistas.',
    );
    expect(playback.addPlaylistTracks).toHaveBeenCalledWith(
      "fiesta",
      [
        { id: "a", source: "u", title: "A" },
        { id: "b", source: "u", title: "B" },
      ],
      "uid-1",
    );
  });

  it("reports duplicates and the limit in !playlist add", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    (playback.showPlaylist as Mock).mockReturnValueOnce(undefined);
    (playback.resolvePlaylistTracks as Mock).mockResolvedValueOnce({
      source: "video",
      tracks: [{ id: "a", source: "u", title: "A" }],
    });
    (playback.addPlaylistTracks as Mock).mockReturnValueOnce({
      added: 0,
      created: true,
      skipped: 1,
      total: 1,
      truncated: false,
    });
    const command = parseChatCommand(
      "!playlist add fiesta https://www.youtube.com/watch?v=a",
    )!;
    await dispatchCommand(ctx, command, sender, send);
    expect(send).toHaveBeenCalledWith(
      'Playlist "fiesta" creada. Agregando 1 pistas...',
    );
    expect(send).toHaveBeenCalledWith(
      'Playlist "fiesta" creada. Tiene 1 pistas (1 duplicada(s) saltada(s)).',
    );
  });

  it("reports an empty URL resolution in !playlist add", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    (playback.resolvePlaylistTracks as Mock).mockResolvedValueOnce({
      source: "playlist",
      tracks: [],
    });
    const command = parseChatCommand(
      "!playlist add fiesta https://www.youtube.com/playlist?list=PL1",
    )!;
    await dispatchCommand(ctx, command, sender, send);
    expect(send).toHaveBeenCalledWith("No encontré pistas en esa URL.");
  });

  it("removes a track with !playlist remove", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    (playback.removePlaylistTrack as Mock).mockReturnValueOnce({
      status: "removed",
      total: 2,
    });
    const command = parseChatCommand("!playlist remove fiesta 1")!;
    await dispatchCommand(ctx, command, sender, send);
    expect(playback.removePlaylistTrack).toHaveBeenCalledWith(
      "fiesta",
      1,
      "uid-1",
      false,
    );
    expect(send).toHaveBeenCalledWith(
      'Track eliminado de "fiesta". Tiene 2 pistas.',
    );
  });

  it("reports an invalid index in !playlist remove", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    (playback.removePlaylistTrack as Mock).mockReturnValueOnce({
      status: "invalid-index",
      total: 1,
    });
    const command = parseChatCommand("!playlist remove fiesta 9")!;
    await dispatchCommand(ctx, command, sender, send);
    expect(send).toHaveBeenCalledWith(
      'Índice inválido. La playlist "fiesta" tiene 1 pistas.',
    );
  });

  it("renames a playlist with !playlist rename", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    (playback.renamePlaylist as Mock).mockReturnValueOnce({
      status: "renamed",
    });
    const command = parseChatCommand("!playlist rename fiesta partido")!;
    await dispatchCommand(ctx, command, sender, send);
    expect(playback.renamePlaylist).toHaveBeenCalledWith(
      "fiesta",
      "partido",
      "uid-1",
      false,
    );
    expect(send).toHaveBeenCalledWith(
      'Playlist "fiesta" renombrada a "partido".',
    );
  });

  it("reports an existing name in !playlist rename", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    (playback.renamePlaylist as Mock).mockReturnValueOnce({
      status: "name-exists",
      name: "partido",
    });
    const command = parseChatCommand("!playlist rename fiesta partido")!;
    await dispatchCommand(ctx, command, sender, send);
    expect(send).toHaveBeenCalledWith(
      'Ya existe una playlist llamada "partido".',
    );
  });

  it("shows playlist info with !playlist info", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    (playback.getPlaylistInfo as Mock).mockReturnValueOnce({
      createdAt: new Date(2024, 0, 15).getTime(),
      name: "fiesta",
      totalDurationSeconds: 5610,
      trackCount: 3,
    });
    const command = parseChatCommand("!playlist info fiesta")!;
    await dispatchCommand(ctx, command, sender, send);
    expect(send).toHaveBeenCalledWith(
      'Playlist "fiesta": 3 pistas, duración total ~1h 34m. Creada el 15/01/2024.',
    );
  });
});

describe("dispatchCommand error handling", () => {
  it("lets the parser reject unknown commands before dispatch", () => {
    expect(() => parseChatCommand("!definitely-not-a-command")).toThrow(
      /No reconozco ese comando/,
    );
  });

  it("propagates handler errors so the caller can translate them", async () => {
    const { ctx, send, sender } = makeHarness();
    const playback = ctx.playback as unknown as {
      enqueue: ReturnType<typeof vi.fn>;
    };
    playback.enqueue.mockRejectedValueOnce(new Error("boom"));
    const command = parseChatCommand("!play duki rockstar")!;
    await expect(dispatchCommand(ctx, command, sender, send)).rejects.toThrow(
      "boom",
    );
  });
});

describe("favorites and skip ownership", () => {
  it("saves the current track with !fav", async () => {
    const { ctx, preferences, send, sender } = makeHarness({
      current: {
        id: "abc",
        requestedBy: "user",
        requestedByUid: "uid-1",
        source: "https://youtu.be/abc",
        title: "Duki - Rockstar",
      },
    });
    await dispatchCommand(ctx, parseChatCommand("!fav")!, sender, send);

    expect(preferences.addFavorite).toHaveBeenCalledWith("uid-1", {
      id: "abc",
      source: "https://youtu.be/abc",
      title: "Duki - Rockstar",
    });
    expect(preferences.flush).toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith(
      "Guardada en tus favoritos: Duki - Rockstar",
    );
  });

  it("refuses !fav with nothing playing", async () => {
    const { ctx, preferences, send, sender } = makeHarness();
    await dispatchCommand(ctx, parseChatCommand("!fav")!, sender, send);

    expect(preferences.addFavorite).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith(
      "No hay nada sonando para guardar en favoritos.",
    );
  });

  it("lists favorites with !favs", async () => {
    const { ctx, preferences, send, sender } = makeHarness();
    preferences.listFavorites.mockReturnValue([
      { id: "a", source: "s-a", title: "First" },
      { id: "b", source: "s-b", title: "Second" },
    ]);
    await dispatchCommand(ctx, parseChatCommand("!favs")!, sender, send);

    expect(preferences.listFavorites).toHaveBeenCalledWith("uid-1");
    expect(send).toHaveBeenCalledWith("Tus favoritos:\n1. First\n2. Second");
  });

  it("reports an empty favorites list", async () => {
    const { ctx, send, sender } = makeHarness();
    await dispatchCommand(ctx, parseChatCommand("!favs")!, sender, send);

    expect(send).toHaveBeenCalledWith(
      "Todavía no tenés favoritos. Guardá la canción actual con !fav.",
    );
  });

  it("removes a favorite with !unfav", async () => {
    const { ctx, preferences, send, sender } = makeHarness();
    preferences.removeFavorite.mockReturnValue({ id: "a", title: "First" });
    await dispatchCommand(ctx, parseChatCommand("!unfav 1")!, sender, send);

    expect(preferences.removeFavorite).toHaveBeenCalledWith("uid-1", 1);
    expect(send).toHaveBeenCalledWith("Quitada de tus favoritos: First");
  });

  it("reports a missing favorite on !unfav", async () => {
    const { ctx, send, sender } = makeHarness();
    await dispatchCommand(ctx, parseChatCommand("!unfav 9")!, sender, send);

    expect(send).toHaveBeenCalledWith(
      "No existe ese favorito. Mirá tu lista con !favs.",
    );
  });

  it("enqueues a favorite with !favplay", async () => {
    const { ctx, playback, preferences, send, sender } = makeHarness();
    preferences.listFavorites.mockReturnValue([
      { id: "a", source: "https://youtu.be/a", title: "First" },
    ]);
    await dispatchCommand(ctx, parseChatCommand("!favplay 1")!, sender, send);

    expect(playback.enqueue).toHaveBeenCalledWith(
      "https://youtu.be/a",
      "user",
      "uid-1",
    );
    expect(send).toHaveBeenCalledWith("Agregada a la cola: Track");
  });

  it("reports a missing favorite on !favplay", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    await dispatchCommand(ctx, parseChatCommand("!favplay 3")!, sender, send);

    expect(playback.enqueue).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith(
      "No existe ese favorito. Mirá tu lista con !favs.",
    );
  });

  it("lets the requester skip their own track", async () => {
    const { ctx, playback, send, sender } = makeHarness({
      current: { requestedBy: "user", requestedByUid: "uid-1", title: "X" },
    });
    await dispatchCommand(ctx, parseChatCommand("!skip")!, sender, send);

    expect(playback.skip).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith("Pista saltada.");
  });

  it("blocks strangers from skipping someone else's track", async () => {
    const { ctx, playback, send, sender } = makeHarness({
      current: { requestedBy: "other", requestedByUid: "uid-9", title: "X" },
    });
    await dispatchCommand(ctx, parseChatCommand("!skip")!, sender, send);

    expect(playback.skip).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith(
      "Solo quien pidió la canción (o un admin) puede saltarla.",
    );
  });

  it("keeps the ownership rule when vote skip is off", async () => {
    const { ctx, connection, playback, send, sender } = makeHarness({
      current: { requestedBy: "other", requestedByUid: "uid-9", title: "X" },
      listenerUids: ["uid-1", "uid-9"],
    });
    await dispatchCommand(ctx, parseChatCommand("!skip")!, sender, send);

    expect(connection.listChannelListenerUids).not.toHaveBeenCalled();
    expect(playback.skip).not.toHaveBeenCalled();
  });

  it("skips someone else's track once most listeners vote", async () => {
    const current = {
      requestedBy: "other",
      requestedByUid: "uid-9",
      title: "X",
    };
    const { ctx, playback, send, sender } = makeHarness({
      current,
      listenerUids: ["uid-1", "uid-2", "uid-3", "uid-9"],
      voteSkip: true,
    });
    await dispatchCommand(ctx, parseChatCommand("!skip")!, sender, send);
    await dispatchCommand(ctx, parseChatCommand("!skip")!, sender, send);
    expect(playback.skip).not.toHaveBeenCalled();
    expect(send).toHaveBeenLastCalledWith("Voto para saltar registrado (1/3).");

    const second = { groups: [], name: "dos", uid: "uid-2" };
    await dispatchCommand(ctx, parseChatCommand("!skip")!, second, send);
    expect(playback.skip).not.toHaveBeenCalled();

    const third = { groups: [], name: "tres", uid: "uid-3" };
    await dispatchCommand(ctx, parseChatCommand("!skip")!, third, send);
    expect(playback.skip).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenLastCalledWith(
      "Votación aprobada (3/3): pista saltada.",
    );
  });

  it("only counts votes from the bot's channel", async () => {
    const { ctx, playback, send, sender } = makeHarness({
      current: { requestedBy: "other", requestedByUid: "uid-9", title: "X" },
      listenerUids: ["uid-9"],
      voteSkip: true,
    });
    await dispatchCommand(ctx, parseChatCommand("!skip")!, sender, send);

    expect(playback.skip).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith(
      "Para votar tenés que estar en el canal del bot.",
    );
  });

  it("falls back to the ownership rule when listeners cannot be read", async () => {
    const { ctx, playback, send, sender } = makeHarness({
      current: { requestedBy: "other", requestedByUid: "uid-9", title: "X" },
      voteSkip: true,
    });
    await dispatchCommand(ctx, parseChatCommand("!skip")!, sender, send);

    expect(playback.skip).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith(
      "Solo quien pidió la canción (o un admin) puede saltarla.",
    );
  });

  it("lets admins skip anyone's track", async () => {
    const { ctx, playback, send, sender } = makeHarness({
      adminUids: new Set(["uid-1"]),
      current: { requestedBy: "other", requestedByUid: "uid-9", title: "X" },
    });
    await dispatchCommand(ctx, parseChatCommand("!skip")!, sender, send);

    expect(playback.skip).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith("Pista saltada.");
  });

  it("keeps skipping with nothing playing", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    await dispatchCommand(ctx, parseChatCommand("!skip")!, sender, send);

    expect(playback.skip).toHaveBeenCalledTimes(1);
  });

  it("blocks strangers from stopping someone else's track", async () => {
    // !stop wiped the current track and the whole queue with no check,
    // while !skip on the same track was refused.
    const { ctx, playback, send, sender } = makeHarness({
      current: { requestedBy: "other", requestedByUid: "uid-9", title: "X" },
    });
    await dispatchCommand(ctx, parseChatCommand("!stop")!, sender, send);

    expect(playback.stop).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith(
      "Hay pistas de otros usuarios en reproducción o en cola: solo un admin puede detener todo.",
    );
  });

  it("lets the requester stop when everything is theirs or autoplay", async () => {
    const { ctx, playback, send, sender } = makeHarness({
      current: { requestedBy: "user", requestedByUid: "uid-1", title: "X" },
    });
    playback.queue.mockReturnValue([
      { requestedBy: "Autoplay", requestedByUid: "autoplay", title: "Y" },
    ]);
    await dispatchCommand(ctx, parseChatCommand("!stop")!, sender, send);

    expect(playback.stop).toHaveBeenCalledTimes(1);
  });

  it("blocks strangers from clearing a queue with someone else's tracks", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    playback.queue.mockReturnValue([
      { requestedBy: "user", requestedByUid: "uid-1", title: "Mine" },
      { requestedBy: "other", requestedByUid: "uid-9", title: "Theirs" },
    ]);
    await dispatchCommand(ctx, parseChatCommand("!clear")!, sender, send);

    expect(playback.clearQueued).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith(
      "La cola tiene pistas de otros usuarios: solo un admin puede vaciarla. Usá !remove para quitar las tuyas.",
    );
  });

  it("treats tracks of users who left the server as communal", async () => {
    const { connection, ctx, playback, send, sender } = makeHarness({
      current: { requestedBy: "gone", requestedByUid: "uid-9", title: "X" },
    });
    playback.queue.mockReturnValue([
      { requestedBy: "gone", requestedByUid: "uid-9", title: "Y" },
    ]);
    connection.listConnectedClientUids.mockResolvedValue(["uid-1"]);

    await dispatchCommand(ctx, parseChatCommand("!stop")!, sender, send);
    expect(playback.stop).toHaveBeenCalledTimes(1);

    await dispatchCommand(ctx, parseChatCommand("!skip")!, sender, send);
    expect(playback.skip).toHaveBeenCalledTimes(1);
  });

  it("keeps a connected user's tracks protected", async () => {
    const { connection, ctx, playback, sender, send } = makeHarness();
    playback.queue.mockReturnValue([
      { requestedBy: "other", requestedByUid: "uid-9", title: "Theirs" },
    ]);
    connection.listConnectedClientUids.mockResolvedValue(["uid-1", "uid-9"]);
    await dispatchCommand(ctx, parseChatCommand("!clear")!, sender, send);

    expect(playback.clearQueued).not.toHaveBeenCalled();
  });

  it("stays strict when the connected list is unavailable", async () => {
    const { connection, ctx, playback, sender, send } = makeHarness();
    playback.queue.mockReturnValue([
      { requestedBy: "other", requestedByUid: "uid-9", title: "Theirs" },
    ]);
    connection.listConnectedClientUids.mockResolvedValue([]);
    await dispatchCommand(ctx, parseChatCommand("!clear")!, sender, send);

    expect(playback.clearQueued).not.toHaveBeenCalled();
  });

  it("does not query the server when the sender owns every track", async () => {
    const { connection, ctx, playback, sender, send } = makeHarness();
    playback.queue.mockReturnValue([
      { requestedBy: "user", requestedByUid: "uid-1", title: "Mine" },
    ]);
    await dispatchCommand(ctx, parseChatCommand("!clear")!, sender, send);

    expect(playback.clearQueued).toHaveBeenCalledTimes(1);
    expect(connection.listConnectedClientUids).not.toHaveBeenCalled();
  });

  it("lets admins clear anyone's tracks", async () => {
    const { ctx, playback, sender, send } = makeHarness({
      adminUids: new Set(["uid-1"]),
    });
    playback.queue.mockReturnValue([
      { requestedBy: "other", requestedByUid: "uid-9", title: "Theirs" },
    ]);
    await dispatchCommand(ctx, parseChatCommand("!clear")!, sender, send);

    expect(playback.clearQueued).toHaveBeenCalledTimes(1);
  });
});

describe("now-playing live titles", () => {
  it("shows the on-air title for live streams", async () => {
    const { ctx, radioTitles, send, sender } = makeHarness({
      current: {
        requestedBy: "user",
        source: "https://ice.example/stream",
        title: "Radio: ice.example",
      },
    });
    radioTitles.get.mockResolvedValue("Live Artist - Live Song");
    await dispatchCommand(ctx, parseChatCommand("!np")!, sender, send);

    expect(radioTitles.get).toHaveBeenCalledWith("https://ice.example/stream");
    expect(send).toHaveBeenCalledWith(
      "Reproduciendo: Live Artist - Live Song (duración desconocida - por user)",
    );
  });

  it("falls back to the station title without metadata", async () => {
    const { ctx, radioTitles, send, sender } = makeHarness({
      current: {
        requestedBy: "user",
        source: "https://ice.example/stream",
        title: "Radio: ice.example",
      },
    });
    await dispatchCommand(ctx, parseChatCommand("!np")!, sender, send);

    expect(radioTitles.get).toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith(
      "Reproduciendo: Radio: ice.example (duración desconocida - por user)",
    );
  });

  it("skips the lookup for tracks with a known duration", async () => {
    const { ctx, radioTitles, send, sender } = makeHarness({
      current: {
        durationSeconds: 180,
        requestedBy: "user",
        source: "https://youtu.be/abc",
        title: "Duki - Rockstar",
      },
    });
    await dispatchCommand(ctx, parseChatCommand("!np")!, sender, send);

    expect(radioTitles.get).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith(
      "Reproduciendo: Duki - Rockstar (3:00 - por user)",
    );
  });
});

describe("preferred source routing", () => {
  it("shows the preferred source with !fuente", async () => {
    const { ctx, preferences, send, sender } = makeHarness();
    preferences.getPreferredSource.mockReturnValue("soundcloud");
    await dispatchCommand(ctx, parseChatCommand("!fuente")!, sender, send);

    expect(send).toHaveBeenCalledWith(
      "Tu fuente preferida es: soundcloud. Cambiala con !fuente [youtube|soundcloud|auto].",
    );
  });

  it("sets the preferred source with !fuente <source>", async () => {
    const { ctx, preferences, send, sender } = makeHarness();
    await dispatchCommand(
      ctx,
      parseChatCommand("!fuente soundcloud")!,
      sender,
      send,
    );

    expect(preferences.setPreferredSource).toHaveBeenCalledWith(
      "uid-1",
      "soundcloud",
    );
    expect(preferences.flush).toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith(
      "Fuente preferida: soundcloud. Tus búsquedas con !play y !yt van ahí.",
    );
  });

  it("routes free-text !play to SoundCloud when preferred", async () => {
    const { ctx, playback, preferences, send, sender } = makeHarness();
    preferences.getPreferredSource.mockReturnValue("soundcloud");
    await dispatchCommand(
      ctx,
      parseChatCommand("!play duki rockstar")!,
      sender,
      send,
    );

    expect(playback.enqueueSoundcloudSearch).toHaveBeenCalledWith(
      "duki rockstar",
      "user",
      "uid-1",
    );
    expect(playback.enqueue).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith("En cola (SoundCloud): Artist - Track");
  });

  it("routes !yt to SoundCloud when preferred", async () => {
    const { ctx, playback, preferences, send, sender } = makeHarness();
    preferences.getPreferredSource.mockReturnValue("soundcloud");
    await dispatchCommand(
      ctx,
      parseChatCommand("!yt duki rockstar")!,
      sender,
      send,
    );

    expect(playback.enqueueSoundcloudSearch).toHaveBeenCalledWith(
      "duki rockstar",
      "user",
      "uid-1",
    );
    expect(playback.enqueueSearch).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith("En cola (SoundCloud): Artist - Track");
  });

  it("keeps links on their provider regardless of preference", async () => {
    const { ctx, playback, preferences, send, sender } = makeHarness();
    preferences.getPreferredSource.mockReturnValue("soundcloud");
    await dispatchCommand(
      ctx,
      parseChatCommand("!play https://youtu.be/abc")!,
      sender,
      send,
    );

    expect(playback.enqueueSoundcloudSearch).not.toHaveBeenCalled();
    expect(playback.enqueue).toHaveBeenCalled();
  });
});

describe("autoplay command", () => {
  it("shows the current autoplay state", async () => {
    const { ctx, send, sender } = makeHarness();
    await dispatchCommand(ctx, parseChatCommand("!autoplay")!, sender, send);

    expect(send).toHaveBeenCalledWith(
      "Autoplay desactivado. Prendelo con !autoplay on.",
    );
  });

  it("toggles autoplay", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    await dispatchCommand(ctx, parseChatCommand("!autoplay on")!, sender, send);

    expect(playback.setAutoplay).toHaveBeenCalledWith(true);
    expect(send).toHaveBeenCalledWith(
      "Autoplay activado: cuando se vacíe la cola sigo con temas parecidos.",
    );

    await dispatchCommand(
      ctx,
      parseChatCommand("!autoplay off")!,
      sender,
      send,
    );
    expect(playback.setAutoplay).toHaveBeenCalledWith(false);
    expect(send).toHaveBeenCalledWith("Autoplay desactivado.");
  });

  it("lets anyone skip communal autoplay tracks", async () => {
    const { ctx, playback, send, sender } = makeHarness({
      current: {
        requestedBy: "Autoplay",
        requestedByUid: "autoplay",
        title: "Mix Pick",
      },
    });
    await dispatchCommand(ctx, parseChatCommand("!skip")!, sender, send);

    expect(playback.skip).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith("Pista saltada.");
  });
});

describe("jump and queue ETA", () => {
  const queued = [
    { requestedBy: "user", requestedByUid: "uid-1", title: "One" },
    {
      durationSeconds: 180,
      requestedBy: "user",
      requestedByUid: "uid-1",
      title: "Two",
    },
    {
      durationSeconds: 240,
      requestedBy: "other",
      requestedByUid: "uid-9",
      title: "Three",
    },
  ];

  it("jumps to a queue position the sender owns", async () => {
    const { ctx, playback, send, sender } = makeHarness({
      current: { requestedBy: "user", requestedByUid: "uid-1", title: "Now" },
    });
    playback.queue.mockReturnValue(queued.slice(0, 2));
    await dispatchCommand(ctx, parseChatCommand("!jump 2")!, sender, send);

    expect(playback.jumpTo).toHaveBeenCalledWith(2);
    expect(send).toHaveBeenCalledWith("Saltando a la posición 2: Two.");
  });

  it("blocks jumping over other users' tracks", async () => {
    const { ctx, playback, send, sender } = makeHarness({
      current: { requestedBy: "user", requestedByUid: "uid-1", title: "Now" },
    });
    playback.queue.mockReturnValue([
      { requestedBy: "other", requestedByUid: "uid-9", title: "Theirs" },
      { requestedBy: "user", requestedByUid: "uid-1", title: "Mine" },
    ]);
    await dispatchCommand(ctx, parseChatCommand("!jump 2")!, sender, send);

    expect(playback.jumpTo).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith(
      "Solo quien pidió las pistas (o un admin) puede saltar hasta ahí.",
    );
  });

  it("reports missing positions", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    playback.queue.mockReturnValue(queued.slice(0, 1));
    await dispatchCommand(ctx, parseChatCommand("!jump 5")!, sender, send);

    expect(playback.jumpTo).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith("No existe esa posición en la cola.");
  });

  it("appends the remaining time to the queue", async () => {
    const { ctx, send, sender } = makeHarness();
    const playback = ctx.playback as unknown as {
      queue: ReturnType<typeof vi.fn>;
    };
    playback.queue.mockReturnValue(queued);
    await dispatchCommand(ctx, parseChatCommand("!queue")!, sender, send);

    expect(send).toHaveBeenCalledWith(
      "Cola de reproducción (página 1/1):\n" +
        "1. One (duración desconocida - por user)\n" +
        "2. Two (3:00 - por user)\n" +
        "3. Three (4:00 - por other)\n" +
        "Faltan ~7m (1 sin duración conocida).",
    );
  });
});

describe("autoplay command", () => {
  it("shows the current autoplay state", async () => {
    const { ctx, send, sender } = makeHarness();
    await dispatchCommand(ctx, parseChatCommand("!autoplay")!, sender, send);

    expect(send).toHaveBeenCalledWith(
      "Autoplay desactivado. Prendelo con !autoplay on.",
    );
  });

  it("toggles autoplay", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    await dispatchCommand(ctx, parseChatCommand("!autoplay on")!, sender, send);

    expect(playback.setAutoplay).toHaveBeenCalledWith(true);
    expect(send).toHaveBeenCalledWith(
      "Autoplay activado: cuando se vacíe la cola sigo con temas parecidos.",
    );

    await dispatchCommand(
      ctx,
      parseChatCommand("!autoplay off")!,
      sender,
      send,
    );
    expect(playback.setAutoplay).toHaveBeenCalledWith(false);
    expect(send).toHaveBeenCalledWith("Autoplay desactivado.");
  });

  it("lets anyone skip communal autoplay tracks", async () => {
    const { ctx, playback, send, sender } = makeHarness({
      current: {
        requestedBy: "Autoplay",
        requestedByUid: "autoplay",
        title: "Mix Pick",
      },
    });
    await dispatchCommand(ctx, parseChatCommand("!skip")!, sender, send);

    expect(playback.skip).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith("Pista saltada.");
  });
});

describe("radio directory", () => {
  it("tunes the top https station", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    vi.mocked(searchStations).mockResolvedValue([
      {
        bitrate: 128,
        name: "Groove Salad",
        url: "https://ice.example/groovesalad",
        votes: 100,
      },
    ]);
    await dispatchCommand(
      ctx,
      parseChatCommand("!radio groove")!,
      sender,
      send,
    );

    expect(playback.enqueue).toHaveBeenCalledWith(
      "https://ice.example/groovesalad",
      "user",
      "uid-1",
    );
    expect(send).toHaveBeenCalledWith("Sintonizando: Groove Salad (128 kbps).");
  });

  it("skips non-https stations", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    vi.mocked(searchStations).mockResolvedValue([
      { name: "Plain", url: "http://ice.example/plain", votes: 999 },
      { name: "Secure", url: "https://ice.example/secure", votes: 1 },
    ]);
    await dispatchCommand(ctx, parseChatCommand("!rb jazz")!, sender, send);

    expect(playback.enqueue).toHaveBeenCalledWith(
      "https://ice.example/secure",
      "user",
      "uid-1",
    );
    expect(send).toHaveBeenCalledWith("Sintonizando: Secure.");
  });

  it("reports unknown stations", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    vi.mocked(searchStations).mockResolvedValue([]);
    vi.mocked(searchTuneInStations).mockResolvedValue([]);
    await dispatchCommand(ctx, parseChatCommand("!radio zzz")!, sender, send);

    expect(playback.enqueue).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith(
      'No encontré emisoras para "zzz". Probá con otro nombre, género o link de TuneIn.',
    );
  });

  it("falls back to TuneIn when the directory misses", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    vi.mocked(searchStations).mockResolvedValue([]);
    vi.mocked(searchTuneInStations).mockResolvedValue([
      { bitrate: 256, id: "s270143", name: "JFK Radio" },
    ]);
    vi.mocked(resolveTuneInStream).mockResolvedValue(
      "https://stream.example/jfk",
    );
    await dispatchCommand(ctx, parseChatCommand("!radio jfk")!, sender, send);

    expect(searchTuneInStations).toHaveBeenCalledWith("jfk");
    expect(resolveTuneInStream).toHaveBeenCalledWith("s270143");
    expect(playback.enqueue).toHaveBeenCalledWith(
      "https://stream.example/jfk",
      "user",
      "uid-1",
    );
    expect(send).toHaveBeenCalledWith("Sintonizando: JFK Radio (256 kbps).");
  });

  it("skips TuneIn when the directory hits", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    vi.mocked(searchStations).mockResolvedValue([
      { name: "Direct", url: "https://ice.example/direct", votes: 10 },
    ]);
    vi.mocked(searchTuneInStations).mockClear();
    await dispatchCommand(
      ctx,
      parseChatCommand("!radio direct")!,
      sender,
      send,
    );

    expect(playback.enqueue).toHaveBeenCalledWith(
      "https://ice.example/direct",
      "user",
      "uid-1",
    );
    expect(searchTuneInStations).not.toHaveBeenCalled();
  });

  it("reports when TuneIn has no playable stream", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    vi.mocked(searchStations).mockResolvedValue([]);
    vi.mocked(searchTuneInStations).mockResolvedValue([
      { id: "s9", name: "No Stream" },
    ]);
    vi.mocked(resolveTuneInStream).mockResolvedValue(undefined);
    await dispatchCommand(ctx, parseChatCommand("!radio zzz")!, sender, send);

    expect(playback.enqueue).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith(
      'No encontré emisoras para "zzz". Probá con otro nombre, género o link de TuneIn.',
    );
  });

  it("tunes a pasted TuneIn short link without searching", async () => {
    const { ctx, playback, send, sender } = makeHarness();
    vi.mocked(searchStations).mockClear();
    vi.mocked(searchTuneInStations).mockClear();
    vi.mocked(resolveTuneInUrl).mockResolvedValueOnce(
      "https://stream.example/jfk",
    );
    await dispatchCommand(
      ctx,
      parseChatCommand("!radio http://tun.in/sfrnd")!,
      sender,
      send,
    );

    expect(playback.enqueue).toHaveBeenCalledWith(
      "https://stream.example/jfk",
      "user",
      "uid-1",
    );
    expect(send).toHaveBeenCalledWith("Sintonizando: http://tun.in/sfrnd.");
    expect(searchStations).not.toHaveBeenCalled();
    expect(searchTuneInStations).not.toHaveBeenCalled();
  });
});

describe("listening stats", () => {
  it("shows the global tops", async () => {
    const { ctx, listeningHistory, send, sender } = makeHarness();
    listeningHistory.topTracks.mockReturnValue([
      { plays: 3, title: "Duki - Rockstar" },
      { plays: 1, title: "Beto - Cumbia" },
    ]);
    await dispatchCommand(ctx, parseChatCommand("!tops")!, sender, send);

    expect(listeningHistory.topTracks).toHaveBeenCalledWith(5);
    expect(send).toHaveBeenCalledWith(
      "Top global:\n1. Duki - Rockstar (3 reproducciones)\n2. Beto - Cumbia (1 reproducción)",
    );
  });

  it("caps the tops page", async () => {
    const { ctx, listeningHistory, send, sender } = makeHarness();
    await dispatchCommand(ctx, parseChatCommand("!tops 50")!, sender, send);

    expect(listeningHistory.topTracks).toHaveBeenCalledWith(10);
  });

  it("reports empty tops", async () => {
    const { ctx, send, sender } = makeHarness();
    await dispatchCommand(ctx, parseChatCommand("!tops")!, sender, send);

    expect(send).toHaveBeenCalledWith(
      "Todavía no hay reproducciones registradas.",
    );
  });

  it("shows personal stats", async () => {
    const { ctx, listeningHistory, preferences, send, sender } = makeHarness();
    listeningHistory.userSummary.mockReturnValue({
      completes: 8,
      plays: 10,
      skips: 2,
      topArtist: "Duki",
    });
    preferences.listFavorites.mockReturnValue([
      { id: "a", title: "Fav" },
      { id: "b", title: "Fav 2" },
    ]);
    await dispatchCommand(ctx, parseChatCommand("!mystats")!, sender, send);

    expect(listeningHistory.userSummary).toHaveBeenCalledWith("uid-1");
    expect(send).toHaveBeenCalledWith(
      "Tus números: 10 reproducciones (8 completadas, 2 saltadas).\nArtista top: Duki.\nFavoritos: 2.",
    );
  });

  it("reports empty personal stats", async () => {
    const { ctx, send, sender } = makeHarness();
    await dispatchCommand(ctx, parseChatCommand("!mystats")!, sender, send);

    expect(send).toHaveBeenCalledWith(
      "Todavía no tenés reproducciones ni favoritos.",
    );
  });
});

describe("seek", () => {
  it("moves from the current position and reports where it landed", async () => {
    const harness = makeHarness({ current: { id: "a", title: "Song" } });
    const seek = vi.fn((seconds: number) => Math.floor(seconds));
    const playback = Object.assign(harness.ctx.playback, { seek });
    Object.defineProperty(playback, "playbackPositionMs", { value: 65_400 });
    const send = vi.fn(() => Promise.resolve());

    await dispatchCommand(
      harness.ctx,
      parseChatCommand("!seek +30")!,
      { name: "user", uid: "u" } as CommandSender,
      send,
    );

    expect(seek).toHaveBeenCalledWith(95.4);
    expect(send).toHaveBeenCalledWith("Reproduciendo desde 1:35…");
  });
});
